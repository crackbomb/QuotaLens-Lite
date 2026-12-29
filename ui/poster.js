"use strict";

// Render from aggregate fields, never from a window screenshot or HTML.
function paintPoster(canvas,r,source,hide){
  const g=canvas.getContext("2d");
  const fg="#f6fbef",dim="#a2bcb1",mint="#baf790",deep="#102c26";
  function label(text,x,y,size,color=fg,weight=500,align="left",maxWidth=925){
    const stack='-apple-system, BlinkMacSystemFont, "Segoe UI", "Microsoft YaHei UI", "PingFang SC", sans-serif';
    g.font=weight+" "+size+"px "+stack;
    const width=g.measureText(text).width;
    if(width>maxWidth)g.font=weight+" "+Math.floor(size*maxWidth/width)+"px "+stack;
    g.fillStyle=color;g.textAlign=align;g.fillText(text,x,y);
  }
  function box(x,y,w,h,rad,color){
    const z=Math.min(w/2,h/2,rad);
    g.beginPath();g.moveTo(x+z,y);g.arcTo(x+w,y,x+w,y+h,z);
    g.arcTo(x+w,y+h,x,y+h,z);g.arcTo(x,y+h,x,y,z);g.arcTo(x,y,x+w,y,z);
    g.fillStyle=color;g.fill();
  }
  const bg=g.createLinearGradient(0,0,900,1320);
  bg.addColorStop(0,"#183e36");bg.addColorStop(.5,"#102b25");bg.addColorStop(1,"#0b231e");
  g.fillStyle=bg;g.fillRect(0,0,1080,1350);
  // A small rising bar mark echoes the desktop app icon.
  box(73,66,66,66,19,mint);
  [16,26,38].forEach((h,i)=>box(88+i*14,118-h,8,h,4,deep));
  label("QuotaLens",159,114,43,fg,720);
  label("Lite",391,114,39,mint,520);
  label("CODEX   /   USAGE",1005,111,26,dim,600,"right");
  g.save();
  g.lineWidth=2;
  for(let i=0;i<20;i++){
    g.beginPath();g.ellipse(1030,64,102+i*18,250+i*9,.70,0,Math.PI*2);
    g.strokeStyle="rgba(186,247,144,.085)";g.stroke();
  }
  g.restore();
  label(hide?"我的 Codex 用量":"我的 Codex API 等值",75,250,42,fg,650);
  label(spanText(r.range),76,308,31,dim);
  const value=hide?compact(r.tokens):money(r.usd);
  label(value,66,507,174,mint,760,"left",935);
  const coverage=r.priced<r.tokens?" · 计价覆盖 "+percent(r.priced/r.tokens):"";
  label(hide?"TOKENS  /  "+num(r.tokens):"USD  ·  按公开单价估算，非实际扣款"+coverage,76,575,31,fg);
  const points=Ledger.bars(r,36);
  const max=Math.max(...points.map(p=>p.tokens));
  label("Token 用量趋势",75,688,29,dim);
  label(source,1004,688,27,dim,500,"right");
  for(let j=0;j<4;j++){g.fillStyle="rgba(255,255,255,.085)";g.fillRect(76,740+j*68,928,1.5);}
  const step=928/points.length,bar=Math.min(62,step*.7);
  points.forEach((p,i)=>{
    const h=Math.max(3,p.tokens/max*204);
    box(76+step*i+(step-bar)/2,945-h,bar,h,Math.min(6,bar/2),p.tokens===max?mint:p.tokens?"#62caaa":"#325349");
  });
  label(shortDay(r.range.from),76,991,26,dim);
  label(shortDay(r.range.to),1004,991,26,dim,500,"right");
  box(72,1047,936,171,32,"#f1f6e8");
  const items=hide?[[num(r.calls),"用量记录"],[num(r.days),"活跃天数"],[compact(r.output),"输出 Tokens"]]:
    [[compact(r.tokens),"总 Tokens"],[num(r.days),"活跃天数"],[num(r.calls),"用量记录"]];
  items.forEach(([v,title],i)=>{
    if(i){g.fillStyle="#d5dfd3";g.fillRect(72+i*312,1091,2,83);}
    label(v,228+i*312,1130,51,deep,730,"center",272);
    label(title,228+i*312,1176,26,"#50665e",500,"center");
  });
  label(hide?"本地记录汇总 · 仅供参考":"文本 API 价格折算 · 与订阅额度分开统计",76,1293,25,dim);
  label("QuotaLens Lite",1005,1293,25,dim,600,"right");
}
