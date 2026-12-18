import {mkdir,copyFile,rm,cp,access} from "node:fs/promises";
const dest=new URL("./dist/",import.meta.url);
await rm(dest,{recursive:true,force:true}); await mkdir(dest,{recursive:true});
for(const f of ["index.html","style.css","app.js"])await copyFile(new URL("../"+f,import.meta.url),new URL(f,dest));
try{await access(new URL("../assets/",import.meta.url));await cp(new URL("../assets/",import.meta.url),new URL("assets/",dest),{recursive:true})}catch(e){if(e.code!=="ENOENT")throw e}
