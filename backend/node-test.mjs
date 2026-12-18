import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {mkdtempSync,rmSync,readFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
const data=mkdtempSync(join(tmpdir(),"smeta-http-test-")),port=18891, origin="https://test.invalid";
const start=()=>new Promise((resolve,reject)=>{const p=spawn(process.execPath,[new URL("./node-server.mjs",import.meta.url).pathname],{env:{...process.env,PUBLIC_ORIGIN:origin,AUTH_PEPPER:"test-only-credential-never-used-in-production",DATA_DIR:data,PORT:String(port),HOST:"127.0.0.1",ENABLE_EXTERNAL_TRANSCRIBE:"false"},stdio:["ignore","pipe","pipe"]});let timer=setTimeout(()=>{p.kill();reject(Error("server start timeout"))},5000);p.stdout.on("data",b=>{if(b.toString().includes("ready")){clearTimeout(timer);resolve(p)}});p.stderr.on("data",b=>process.stderr.write(b));p.on("exit",code=>{clearTimeout(timer);reject(Error("server exited "+code))})});
const stop=p=>new Promise(resolve=>{p.once("exit",resolve);p.kill("SIGTERM")});
const req=async(method,path,body,cookie="",requestOrigin=origin)=>{const h={Origin:requestOrigin,Cookie:cookie};if(body!==undefined)h["Content-Type"]="application/json";const r=await fetch("http://127.0.0.1:"+port+path,{method,headers:h,body:body===undefined?undefined:JSON.stringify(body)});return {status:r.status,result:await r.json(),cookie:r.headers.get("set-cookie")?.split(";")[0],headers:r.headers}};
let p;
try{
p=await start();
const page=await fetch("http://127.0.0.1:"+port+"/");assert.equal(page.status,200);assert.equal((await fetch("http://127.0.0.1:"+port+"/worker.mjs")).status,404);
const a=await req("POST","/api/auth/register",{email:"a@example.invalid",password:"long-test-password"});assert.equal(a.status,200);assert.ok(a.cookie);assert.match(a.headers.get("set-cookie"),/Secure; HttpOnly; SameSite=Strict/);
const b=await req("POST","/api/auth/register",{email:"b@example.invalid",password:"long-test-password"});assert.equal(b.status,200);
assert.equal((await req("PUT","/api/workspace",{workspace:{a:1},revision:0},a.cookie)).status,200);
assert.equal((await req("GET","/api/workspace",undefined,b.cookie)).result.workspace,null);
assert.equal((await req("PUT","/api/workspace",{workspace:{},revision:1},a.cookie,"https://wrong.invalid")).status,403);
assert.equal((await req("POST","/api/transcribe",undefined,a.cookie)).status,503);
assert.equal((await req("PUT","/api/workspace",{workspace:{},revision:0},a.cookie)).status,409);
await stop(p);p=null;p=await start();
assert.deepEqual((await req("GET","/api/workspace",undefined,a.cookie)).result.workspace,{a:1});
assert.equal((await req("POST","/api/auth/login",{email:"a@example.invalid",password:"long-test-password"})).status,200);
assert.equal((await req("POST","/api/auth/logout",{},a.cookie)).status,200);
assert.equal((await req("GET","/api/auth/me",undefined,a.cookie)).result.user,null);
console.log("HTTP test passed: secure cookies, static allowlist, auth, user isolation, CSRF, conflict, unavailable external speech, persistence across restart, logout.");
}catch(e){console.error(e);process.exitCode=1}finally{if(p)await stop(p);rmSync(data,{recursive:true,force:true})}
