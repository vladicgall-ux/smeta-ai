import http from "node:http";
import {DatabaseSync} from "node:sqlite";
import {createReadStream,existsSync,mkdirSync,readFileSync,statSync} from "node:fs";
import {join,resolve,extname,sep} from "node:path";
import {isIP} from "node:net";
import {Readable} from "node:stream";
import worker from "./worker.mjs";
const origin=new URL(process.env.PUBLIC_ORIGIN||"");
if(origin.protocol!=="https:"||origin.pathname!=="/"||origin.username||origin.password||origin.search||origin.hash)throw Error("PUBLIC_ORIGIN must be the exact HTTPS origin");
const pepper=process.env.AUTH_PEPPER;
if(!pepper||pepper.length<32)throw Error("AUTH_PEPPER required and at least 32 characters");
const dataDir=resolve(process.env.DATA_DIR||"/app/data");
mkdirSync(dataDir,{recursive:true,mode:0o700});
const dbPath=join(dataDir,"smeta.sqlite3");
if(existsSync(dbPath)&&!statSync(dbPath).isFile())throw Error("invalid database path");
const sql=new DatabaseSync(dbPath);
sql.exec("PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000; PRAGMA synchronous=FULL;");
sql.exec("CREATE TABLE IF NOT EXISTS runtime_info (key TEXT PRIMARY KEY, value TEXT NOT NULL)");
const marker=sql.prepare("SELECT value FROM runtime_info WHERE key='runtime'").get();
if(marker?.value!=="node-pbkdf2-600k-v1"){
  if(marker||sql.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='users'").get())throw Error("Database belongs to another or unknown runtime; refusing to alter it");
  sql.exec("BEGIN IMMEDIATE");
  try{sql.exec(readFileSync(new URL("./migrations/0001_init.sql",import.meta.url),"utf8"));sql.prepare("INSERT INTO runtime_info(key,value) VALUES('runtime','node-pbkdf2-600k-v1')").run();sql.exec("COMMIT")}catch(e){sql.exec("ROLLBACK");throw e}
}
function statement(s,args=[]){return {bind:(...v)=>statement(s,v),first:async()=>sql.prepare(s).get(...args)||null,run:async()=>({meta:{changes:Number(sql.prepare(s).run(...args).changes)}}),syncRun:()=>sql.prepare(s).run(...args)}}
const DB={prepare:statement,async batch(stmts){sql.exec("BEGIN IMMEDIATE");try{const results=stmts.map(s=>s.syncRun());sql.exec("COMMIT");return results}catch(e){sql.exec("ROLLBACK");throw e}}};
const dist=resolve(process.env.STATIC_DIR||new URL("./dist/",import.meta.url).pathname);
const mime={".html":"text/html; charset=utf-8",".css":"text/css; charset=utf-8",".js":"text/javascript; charset=utf-8",".svg":"image/svg+xml",".png":"image/png",".jpg":"image/jpeg",".webp":"image/webp",".ico":"image/x-icon",".woff2":"font/woff2"};
const ASSETS={async fetch(req){
 const p=new URL(req.url).pathname;
 if(!["GET","HEAD"].includes(req.method))return new Response("Not allowed",{status:405});
 const rel=p==="/"?"index.html":p.slice(1),path=resolve(dist,rel);
 if(!path.startsWith(dist+sep)||!(["index.html","style.css","app.js"].includes(rel)||(/^assets\/[A-Za-z0-9._/-]+$/.test(rel)&&!rel.split("/").some(part=>part===".."||part.startsWith(".")))))return new Response("Not found",{status:404});
 const type=mime[extname(path)];if(!type||!existsSync(path)||!statSync(path).isFile())return new Response("Not found",{status:404});
 return new Response(req.method==="HEAD"?null:Readable.toWeb(createReadStream(path)),{headers:{"Content-Type":type,"Cache-Control":"no-cache"}});
}};
const env={DB,ASSETS,AUTH_PEPPER:pepper,AUTH_ITERATIONS:600000};
if(process.env.ENABLE_EXTERNAL_TRANSCRIBE==="true"&&process.env.GROQ_API_KEY)env.GROQ_API_KEY=process.env.GROQ_API_KEY;
const trustedProxies=new Set((process.env.TRUSTED_PROXY_IPS||"").split(",").map(x=>x.trim()).filter(x=>isIP(x)));
function clientIP(req){let ip=req.socket.remoteAddress||"unknown";if(ip.startsWith("::ffff:"))ip=ip.slice(7);if(!trustedProxies.has(ip))return ip;
 // Only trust the exact proxy IP and its explicitly overwritten single header.
 let h=req.headers["x-smeta-client-ip"];if(typeof h!=="string"||!isIP(h))return ip;return h}
const security={"Strict-Transport-Security":"max-age=31536000","X-Content-Type-Options":"nosniff","X-Frame-Options":"DENY","Referrer-Policy":"no-referrer","Permissions-Policy":"microphone=(self), camera=()"};
const server=http.createServer(async(req,res)=>{
 for(const [k,v] of Object.entries(security))res.setHeader(k,v);
 try{
  if(!req.url?.startsWith("/")||req.url.startsWith("//")){res.writeHead(400);return res.end()}
  const u=new URL(req.url,origin.origin);if(u.origin!==origin.origin){res.writeHead(400);return res.end()}
  const headers=new Headers();
  // Never pass a request-supplied forwarding or Cloudflare header.
  for(const key of ["origin","cookie","content-type","content-length","sec-fetch-site"]){const v=req.headers[key];if(typeof v==="string")headers.set(key,v)}
  headers.set("CF-Connecting-IP",clientIP(req));
  const hasBody=!["GET","HEAD"].includes(req.method);
  const request=new Request(u,{method:req.method,headers,...(hasBody?{body:Readable.toWeb(req),duplex:"half"}:{})});
  const response=await worker.fetch(request,env);
  res.writeHead(response.status,Object.fromEntries(response.headers));
  if(!response.body)return res.end();Readable.fromWeb(response.body).on("error",()=>res.destroy()).pipe(res);
 }catch(e){if(!res.headersSent)res.writeHead(500,{"Content-Type":"application/json","Cache-Control":"no-store"});res.end('{"error":"Ошибка сервера."}')}
});
server.requestTimeout=30000;server.headersTimeout=10000;server.keepAliveTimeout=5000;
await worker.scheduled(null,env);const timer=setInterval(()=>worker.scheduled(null,env).catch(()=>{}),3600000);timer.unref();
server.listen(Number(process.env.PORT||8080),process.env.HOST||"0.0.0.0",()=>console.log("Smeta API ready"));
for(const sig of ["SIGINT","SIGTERM"])process.on(sig,()=>server.close(()=>{clearInterval(timer);sql.close();process.exit(0)}));
