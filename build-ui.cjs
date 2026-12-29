// Build a self-contained page without any npm dependencies.
const fs=require("node:fs"),path=require("node:path"),crypto=require("node:crypto");
const read=file=>fs.readFileSync(path.join(__dirname,file),"utf8").replace(/\r\n/g,"\n");
const scripts=["ledger","poster","app"].map(name=>read("ui/"+name+".js")).join("\n");
const digest=crypto.createHash("sha256").update(scripts).digest("base64");
const html=read("ui/index.html")
  .replace("__SCRIPT_HASH__",digest)
  .replace("/* THEME */",()=>read("ui/theme.css"))
  .replace("/* SCRIPTS */",()=>scripts);
fs.mkdirSync(path.join(__dirname,"out"),{recursive:true});
fs.writeFileSync(path.join(__dirname,"out/index.html"),html);
console.log("Built local interface ("+Buffer.byteLength(html)+" bytes).");
