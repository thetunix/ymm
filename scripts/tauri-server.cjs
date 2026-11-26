"use strict";
// Start the existing API without Electron. The parent only accepts our own readiness file.
const fs=require("node:fs");
const path=require("node:path");
const ready=process.env.YMM_READY_FILE;
const parent=Number(process.env.YMM_PARENT_PID);
if(!ready||!parent)throw new Error("Missing desktop parent");
process.env.YMM_RUST_DESKTOP="1";
process.env.YMM_HOST="127.0.0.1";
process.env.YMM_PORT="18770";
const {server}=require("../src/router");
server.on("error",err=>{console.error(err);process.exit(1);});
server.listen(18770,"127.0.0.1",()=>fs.writeFileSync(ready,"ready",{flag:"wx"}));
setInterval(()=>{try{process.kill(parent,0);}catch{process.exit(0);}},5000).unref();
