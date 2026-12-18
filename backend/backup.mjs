import {DatabaseSync,backup} from "node:sqlite";
import {resolve,dirname} from "node:path";
import {mkdirSync,existsSync,chmodSync} from "node:fs";
const src=resolve(process.env.DATA_DIR||"/app/data","smeta.sqlite3");
const dest=process.argv[2]&&resolve(process.argv[2]);if(!dest||existsSync(dest)||!existsSync(src))throw Error("Provide a new backup file path and ensure database exists");
mkdirSync(dirname(dest),{recursive:true,mode:0o700});
process.umask(0o077);
const sql=new DatabaseSync(src,{readOnly:true});try{await backup(sql,dest);chmodSync(dest,0o600)}finally{sql.close()}
console.log("SQLite backup created");
