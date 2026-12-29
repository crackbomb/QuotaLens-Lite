"use strict";

// Public text API prices, USD per million tokens. See the README for sources.
// Each tuple is [uncached input, cache hit, output]. Tiers 's' and 'f' enable long rates.
const Ledger = (() => {
  const rates = new Map();
  function rate(model, standard, fast, tier="") {
    rates.set(model, {standard,fast,long:tier.includes("s"),fastLong:tier.includes("f")});
  }
  rate("gpt-6.3-astra", [8,.4,40], [16,.8,80], "sf");
  rate("gpt-6.2-astra", [8,.4,40], [16,.8,80], "sf");
  rate("gpt-6.2-sol", [2,.1,10], [4,.2,20], "sf");
  rate("gpt-6.1-terra", [1,.05,5], [2,.1,10], "sf");
  rate("gpt-6.1-sol", [2,.1,10], [4,.2,20], "sf");
  rate("gpt-6-luna", [.1,.01,.5], [.2,.02,1], "sf");
  rate("gpt-6-astra", [10,1,50], [20,2,100], "sf");
  rate("gpt-6-sol", [2,.2,10], [4,.4,20], "sf");
  rate("gpt-5.6-sol", [5,.5,30], [8,.8,40], "sf");
  rate("gpt-5.6-terra", [2,.2,12], [4,.4,24], "sf");
  rate("gpt-5.6-luna", [.2,.02,1.2], [.4,.04,2.4], "sf");
  rate("gpt-5.5", [5,.5,30], [12.5,1.25,75], "s");
  rate("gpt-5.4", [2.5,.25,15], [5,.5,30], "s");
  rate("gpt-5.4-mini", [.75,.075,4.5], [1.5,.15,9]);
  rate("gpt-5.4-nano", [.2,.02,1.25]);
  rate("gpt-5.3-codex", [1.75,.175,14]);
  rate("gpt-5.2-codex", [1.75,.175,14]);
  rate("gpt-5.2", [1.75,.175,14], [3.5,.35,28]);
  rate("gpt-5.1-codex-max", [1.25,.125,10]);
  rate("gpt-5.1-codex-mini", [.25,.025,2]);
  rate("gpt-5.1-codex", [1.25,.125,10], [2.5,.25,20]);
  rate("gpt-5.1", [1.25,.125,10], [2.5,.25,20]);
  rate("gpt-5-codex", [1.25,.125,10], [2.5,.25,20]);
  rate("gpt-5", [1.25,.125,10], [2.5,.25,20]);
  rate("gpt-5-mini", [.25,.025,2], [.45,.045,3.6]);
  rate("gpt-5-nano", [.05,.005,.4]);
  rate("gpt-4.1", [2,.5,8]);
  rate("gpt-4o", [2.5,1.25,10]);
  rate("o4-mini", [1.1,.275,4.4]);
  rate("o3", [2,.5,8]);
  rate("codex-mini-latest", [1.5,.375,6]);

  const dayMs=86400000;
  const dayIndex=key=>Date.parse(key+"T00:00:00Z")/dayMs;
  const iso=index=>new Date(index*dayMs).toISOString().slice(0,10);
  function today(date=new Date()){
    return iso(Date.UTC(date.getFullYear(),date.getMonth(),date.getDate())/dayMs);
  }
  function validDay(s){
    if(typeof s!=="string"||!/^20\d\d-\d\d-\d\d$/.test(s))return false;
    const d=dayIndex(s);
    return Number.isInteger(d) && iso(d)===s;
  }
  // The parser and import dialog use the same compact schema. Rebuild every
  // row from named fields. Never trust prices, text labels or IDs from a file.
  const fields=["input","cached","output","write","persistent","calls","approximate"];
  const count=x=>Number.isSafeInteger(x)&&x>=0;
  const known=name=>rates.has(name)||name==="unknown"||name==="gpt-5.3-codex-spark";
  const idOf=r=>[r.date,r.model,r.speed,r.long].join("/");
  function check(ok){if(!ok)throw new Error("Invalid usage summary");}
  function validate(report){
    check(report?.schema===1 && count(report.scannedAt) && report.scannedAt>0 && report.scannedAt<4102444800
      && count(report.files) && count(report.errors) && Array.isArray(report.rows) && report.rows.length<=50000);
    const seen=new Set();
    let total=0, calls=0;
    const rows=report.rows.map(r=>{
      check(r && validDay(r.date) && known(r.model) && ["standard","fast","unknown"].includes(r.speed) &&
        typeof r.long==="boolean" && fields.every(key=>count(r[key])));
      const tokens=r.input+r.output;
      total+=tokens; calls+=r.calls;
      check(count(total) && count(calls) && r.calls>0 && r.calls<=tokens && r.cached+r.write<=r.input &&
        (!r.long || r.input>=272001*r.calls) &&
        r.persistent<=tokens && r.approximate<=tokens);
      const id=idOf(r);
      check(!seen.has(id)); seen.add(id);
      const row={date:r.date,model:r.model,speed:r.speed,long:r.long};
      for(const key of fields)row[key]=r[key];
      return row;
    });
    rows.sort((a,b)=>idOf(a).localeCompare(idOf(b),"en"));
    return {schema:1,scannedAt:report.scannedAt,files:report.files,errors:report.errors,rows};
  }

  const format="quotalens-lite/1";
  function exportSummary(local){
    const {scannedAt,errors,rows}=validate(local);
    return JSON.stringify({format,scannedAt,errors,rows});
  }
  function importSummary(text,local){
    check(typeof text==="string" && text.length<=8*1024*1024);
    const doc=JSON.parse(text);
    check(doc?.format===format);
    const other=validate({schema:1,scannedAt:doc.scannedAt,errors:doc.errors,files:0,rows:doc.rows});
    check(other.rows.length>0);
    if(local && sameUsage(local,other))throw new Error("same");
    return other;
  }
  function sameUsage(left,right){
    return !!left && !!right && JSON.stringify(left.rows)===JSON.stringify(right.rows);
  }
  function price(row){
    const table=rates.get(row.model);
    if(!table)return {usd:null, premium:0, fallback:false};
    const large=table.long&&row.long;
    const value=([i,c,o])=>(((row.input-row.cached+.25*row.write)*i+row.cached*c)*(large?2:1)
      +row.output*o*(large?1.5:1))/1e6;
    const standard=value(table.standard);
    const isFast=row.speed==="fast";
    const useFast=isFast&&table.fast&&(!large||table.fastLong);
    const usd=useFast?value(table.fast):standard;
    return {usd,premium:usd-standard,fallback:isFast&&!useFast};
  }
  function interval(rows,period,end=today(),custom){
    const last=dayIndex(end);
    let start;
    if(period==="custom"&&validDay(custom?.from)&&validDay(custom?.to)&&custom.from<=custom.to)
      return {from:custom.from,to:custom.to};
    if(period==="month")start=end.slice(0,7)+"-01";
    else if(period==="year")start=end.slice(0,4)+"-01-01";
    else if(["1","7","30","90"].includes(period))start=iso(last-Number(period)+1);
    else {
      start=rows.reduce((s,r)=>r.date<s?r.date:s,end);
      if(rows.length)end=rows.reduce((s,r)=>r.date>s?r.date:s,rows[0].date);
    }
    return {from:start,to:end};
  }
  function empty(){
    return {tokens:0,cached:0,plain:0,output:0,unclassified:0,fast:0,standard:0,unknown:0,persistent:0,
      approximate:0,calls:0,priced:0,usd:null,premium:0,fallback:0};
  }
  function add(t,r,q){
    const n=r.input+r.output;
    t.tokens+=n;
    t[r.speed]+=n;
    t.calls+=r.calls;
    if(r.model==="unknown"&&r.approximate===n&&r.output===0&&r.cached===0)t.unclassified+=n;
    else {t.cached+=r.cached;t.plain+=r.input-r.cached;t.output+=r.output;}
    t.persistent+=r.persistent;
    t.approximate+=r.approximate;
    if(q.usd!=null){
      t.usd=(t.usd??0)+q.usd;t.priced+=n;
      t.premium+=q.premium;
      if(q.fallback)t.fallback+=n;
    }
  }
  function aggregate(rows,range){
    const all=empty(),byModel=new Map(),byDay=new Map();
    for(const row of rows){
      if(row.date<range.from||row.date>range.to)continue;
      if(!byModel.has(row.model))byModel.set(row.model,{...empty(),model:row.model});
      if(!byDay.has(row.date))byDay.set(row.date,{...empty(),date:row.date});
      const q=price(row);
      add(all,row,q);add(byModel.get(row.model),row,q);add(byDay.get(row.date),row,q);
    }
    const models=[...byModel.values()].sort((a,b)=>(b.usd??-1)-(a.usd??-1)||b.tokens-a.tokens);
    return {...all,range,models,byDay,days:byDay.size};
  }
  function bars(report,max=42){
    const start=dayIndex(report.range.from), end=dayIndex(report.range.to);
    const stride=Math.max(1,Math.ceil((end-start+1)/max));
    const points=[];
    for(let i=start;i<=end;i+=stride){
      const last=Math.min(end,i+stride-1);
      let usd=null,tokens=0,priced=0;
      for(let j=i;j<=last;j++){
        const day=report.byDay.get(iso(j));
        if(!day)continue;
        tokens+=day.tokens;priced+=day.priced;
        if(day.usd!=null)usd=(usd??0)+day.usd;
      }
      points.push({from:iso(i),to:iso(last),tokens,usd,priced});
    }
    return points;
  }
  return {rates,today,validate,price,interval,aggregate,bars,exportSummary,importSummary,sameUsage,validDay};
})();
if(typeof module!=="undefined")module.exports=Ledger;
