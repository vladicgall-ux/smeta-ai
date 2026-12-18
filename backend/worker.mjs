const ENC = new TextEncoder();
const DAY = 86400;
const COOKIE="__Host-smeta_session", SESSION_SECONDS=7*DAY, MAX_WORKSPACE=512*1024, MAX_AUDIO=5*1024*1024;
const ERR=(status,message)=>Object.assign(new Error(message),{status,publicMessage:message});
const json=(data,status=200,extra={})=>new Response(JSON.stringify(data),{status,headers:{"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store","X-Content-Type-Options":"nosniff",...extra}});
const now=()=>Math.floor(Date.now()/1000);
const b64=bytes=>btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/g,"");
const ub64=s=>Uint8Array.from(atob(s.replace(/-/g,"+").replace(/_/g,"/").padEnd(Math.ceil(s.length/4)*4,"=")),c=>c.charCodeAt(0));
const rand=(n=32)=>b64(crypto.getRandomValues(new Uint8Array(n)));
async function digest(s){return b64(await crypto.subtle.digest("SHA-256",ENC.encode(s)))}
async function derive(password,salt,pepper="",iterations=100000){
  const k=await crypto.subtle.importKey("raw",ENC.encode(password+"\0"+pepper),"PBKDF2",false,["deriveBits"]);
  return b64(await crypto.subtle.deriveBits({name:"PBKDF2",salt:ub64(salt),iterations,hash:"SHA-256"},k,256));
}
function equal(a,b){if(typeof a!=="string"||typeof b!=="string")return false;let d=a.length^b.length;for(let i=0;i<Math.max(a.length,b.length);i++)d|=(a.charCodeAt(i)||0)^(b.charCodeAt(i)||0);return d===0}
function cookie(token,t=SESSION_SECONDS){return COOKIE+"="+token+"; Path=/; Max-Age="+t+"; Secure; HttpOnly; SameSite=Strict"}
function token(req){const cs=req.headers.get("Cookie")||"";return cs.split(";").map(x=>x.trim()).find(x=>x.startsWith(COOKIE+"="))?.slice(COOKIE.length+1)||""}
async function user(req,env){const t=token(req);if(!/^[A-Za-z0-9_-]{43}$/.test(t))return null;return env.DB.prepare("SELECT u.id,u.email FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires_at>?").bind(await digest(t),now()).first()}
async function required(req,env){const u=await user(req,env);if(!u)throw ERR(401,"Войдите в аккаунт.");return u}
async function limited(env,key,limit,windowSec){const slot=Math.floor(now()/windowSec),row=await env.DB.prepare("INSERT INTO limits(k, slot, n, expires_at) VALUES(?,?,1,?) ON CONFLICT(k,slot) DO UPDATE SET n=n+1 RETURNING n").bind(key,slot,(slot+1)*windowSec).first();if(row.n>limit)throw ERR(429,"Слишком много попыток. Попробуйте позже.")}
async function readBytes(req,max){const len=req.headers.get("Content-Length");if(len!==null&&(!/^\d+$/.test(len)||Number(len)>max))throw ERR(413,"Данные слишком большие.");if(!req.body)throw ERR(400,"Нет данных.");const chunks=[],r=req.body.getReader();let total=0;try{for(;;){const {done,value}=await r.read();if(done)break;total+=value.byteLength;if(total>max){await r.cancel();throw ERR(413,"Данные слишком большие.")}chunks.push(value)}}finally{r.releaseLock()}const buf=new Uint8Array(total);let off=0;for(const c of chunks){buf.set(c,off);off+=c.byteLength}return buf}
async function body(req,max=4096){if(!(req.headers.get("Content-Type")||"").toLowerCase().startsWith("application/json"))throw ERR(415,"Требуется JSON.");try{return JSON.parse(new TextDecoder().decode(await readBytes(req,max)))}catch(e){if(e.status)throw e;throw ERR(400,"Некорректные данные.")}}
function creds(b){const email=typeof b?.email==="string"?b.email.trim().toLowerCase():"",pw=b?.password;if(email.length>254||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||typeof pw!=="string"||pw.length<12||pw.length>128)throw ERR(400,"Введите email и пароль от 12 до 128 символов.");return {email,pw}}
async function makeSession(env,u,req){const old=token(req);if(/^[A-Za-z0-9_-]{43}$/.test(old))await env.DB.prepare("DELETE FROM sessions WHERE token_hash=?").bind(await digest(old)).run();const t=rand();await env.DB.prepare("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES (?,?,?)").bind(await digest(t),u.id,now()+SESSION_SECONDS).run();return json({user:u},200,{"Set-Cookie":cookie(t)})}
function okWorkspace(w){return !!w&&typeof w==="object"&&!Array.isArray(w)}
async function handle(req,env){
  const u=new URL(req.url),p=u.pathname,m=req.method;
  if(!p.startsWith("/api/"))return env.ASSETS.fetch(req);
  if(!["GET","POST","PUT"].includes(m))throw ERR(405,"Метод не поддерживается.");
  if(m!=="GET"&&req.headers.get("Origin")!==u.origin)throw ERR(403,"Запрос должен исходить с сайта.");
  if(req.headers.get("Sec-Fetch-Site")==="cross-site")throw ERR(403,"Запрос должен исходить с сайта.");
  if(p==="/api/auth/me"&&m==="GET")return json({user:await user(req,env)});
  if((p==="/api/auth/register"||p==="/api/auth/login")&&m==="POST"){
    if(typeof env.AUTH_PEPPER!=="string"||env.AUTH_PEPPER.length<32)throw ERR(503,"Регистрация и вход пока не настроены.");
    const ip=req.headers.get("CF-Connecting-IP")||"local";
    await limited(env,"auth-ip:"+await digest(ip),15,900);
    const {email,pw}=creds(await body(req));
    await limited(env,"auth-email:"+await digest(email),6,900);
    if(p.endsWith("/register")){
      const id=rand(16),salt=rand(16),hash=await derive(pw,salt,env.AUTH_PEPPER||"",env.AUTH_ITERATIONS||100000);
      const res=await env.DB.prepare("INSERT INTO users(id,email,salt,hash,created_at) VALUES(?,?,?,?,?) ON CONFLICT(email) DO NOTHING").bind(id,email,salt,hash,now()).run();
      if(res.meta.changes!==1)throw ERR(409,"Эта регистрация невозможна. Попробуйте войти.");
      return makeSession(env,{id,email},req);
    }
    const u=await env.DB.prepare("SELECT id,email,salt,hash FROM users WHERE email=?").bind(email).first();
    const actual=await derive(pw,u?.salt||"AAAAAAAAAAAAAAAAAAAAAA",env.AUTH_PEPPER||"",env.AUTH_ITERATIONS||100000);
    if(!u||!equal(actual,u.hash))throw ERR(401,"Неверный email или пароль.");
    return makeSession(env,{id:u.id,email:u.email},req);
  }
  if(p==="/api/auth/logout"&&m==="POST"){
    const t=token(req);if(/^[A-Za-z0-9_-]{43}$/.test(t))await env.DB.prepare("DELETE FROM sessions WHERE token_hash=?").bind(await digest(t)).run();
    return json({ok:true},200,{"Set-Cookie":cookie("",0)});
  }
  if(p==="/api/workspace"&&(m==="GET"||m==="PUT")){
    const u=await required(req,env);
    if(m==="GET"){
      const row=await env.DB.prepare("SELECT data,revision FROM workspaces WHERE user_id=?").bind(u.id).first();
      return json(row?{workspace:JSON.parse(row.data),revision:row.revision}:{workspace:null,revision:0});
    }
    await limited(env,"workspace:"+u.id,120,3600);
    const b=await body(req,MAX_WORKSPACE);
    if(!okWorkspace(b?.workspace)||!Number.isSafeInteger(b.revision)||b.revision<0)throw ERR(400,"Неверный формат рабочего пространства.");
    const r=b.revision===0?await env.DB.prepare("INSERT INTO workspaces(user_id,data,revision,updated_at) VALUES(?,?,1,?) ON CONFLICT(user_id) DO NOTHING").bind(u.id,JSON.stringify(b.workspace),now()).run():await env.DB.prepare("UPDATE workspaces SET data=?,revision=revision+1,updated_at=? WHERE user_id=? AND revision=?").bind(JSON.stringify(b.workspace),now(),u.id,b.revision).run();
    if(r.meta.changes!==1)throw ERR(409,"Смета изменена на другом устройстве. Обновите страницу.");
    return json({ok:true,revision:b.revision+1});
  }
  if(p==="/api/transcribe"&&m==="POST"){
    const u=await required(req,env);
    if(!env.GROQ_API_KEY)throw ERR(503,"Серверная диктовка пока не подключена. Используйте диктовку клавиатуры.");
    await limited(env,"speech:"+u.id,10,DAY);
    await limited(env,"speech-global",50,DAY);
    const ct=req.headers.get("Content-Type")||"";
    if(!ct.toLowerCase().startsWith("multipart/form-data;"))throw ERR(415,"Загрузите аудиофайл.");
    let f;try{f=await new Response(await readBytes(req,MAX_AUDIO+32768),{headers:{"Content-Type":ct}}).formData()}catch(e){if(e.status)throw e;throw ERR(400,"Некорректная запись.")}
    if(f.get("consent")!=="true")throw ERR(400,"Необходимо согласие на обработку записи сервисом распознавания.");
    const file=f.get("file");
    const allowed={"audio/webm":"webm","audio/ogg":"ogg","audio/wav":"wav","audio/x-wav":"wav","audio/mp4":"m4a","audio/x-m4a":"m4a","audio/mpeg":"mp3","audio/flac":"flac","video/mp4":"mp4","video/webm":"webm"};
    if(!(file instanceof File)||!file.size||file.size>MAX_AUDIO||!allowed[file.type.split(";")[0]])throw ERR(400,"Выберите аудиофайл до 5 МБ: M4A, MP3, WAV, OGG, WEBM или FLAC.");
    const payload=new FormData();payload.set("file",file,"audio."+allowed[file.type.split(";")[0]]);payload.set("model","whisper-large-v3-turbo");payload.set("language","ru");payload.set("response_format","json");
    let r;try{r=await fetch("https://api.groq.com/openai/v1/audio/transcriptions",{method:"POST",headers:{Authorization:"Bearer "+env.GROQ_API_KEY},body:payload,signal:AbortSignal.timeout(25000)})}catch{throw ERR(503,"Сервис распознавания временно недоступен.")}
    if(!r.ok)throw ERR(r.status===429?429:503,"Распознавание временно недоступно.");
    const result=await r.json();if(typeof result.text!=="string")throw ERR(502,"Не удалось распознать речь.");
    return json({text:result.text.slice(0,20000)});
  }
  throw ERR(404,"Не найдено.");
}
export default {async fetch(req,env){try{return await handle(req,env)}catch(e){return json({error:e.publicMessage||"Ошибка сервера."},e.status||500)}},async scheduled(event,env){await env.DB.batch([env.DB.prepare("DELETE FROM limits WHERE expires_at<=?").bind(now()),env.DB.prepare("DELETE FROM sessions WHERE expires_at<=?").bind(now())])}};
