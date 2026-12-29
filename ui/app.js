"use strict";
const $=id=>document.getElementById(id);
const paths={
  devices:"M3 4h12v11H3z M7 15v4 M4 19h7 M17 8h5v12h-5z",
  down:"m6 9 6 6 6-6", right:"m9 6 6 6-6 6",
  share:"M12 16V3m-5 5 5-5 5 5 M5 12H4v8h16v-8h-1",
  refresh:"M20 11a8 8 0 0 0-14-4L4 9 M4 4v5h5 M4 13a8 8 0 0 0 14 4l2-2 M20 20v-5h-5",
  close:"M6 6l12 12M6 18 18 6", calendar:"M4 5h16v16H4z M4 10h16 M8 3v4 M16 3v4",
  lock:"M6 10h12a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2Z M8 10V7a4 4 0 0 1 8 0v3 M12 14v3",
  external:"M13 4h7v7M20 4l-9 9M8 5H4v15h15v-5",
  info:"M22 12A10 10 0 1 1 2 12a10 10 0 0 1 20 0M12 11v5M12 7v.6",
  copy:"M9 9h12v12H9z M15 5V3H3v12h2",
  save:"M12 3v12m-5-5 5 5 5-5 M4 16v5h16v-5",
  open:"M3 17V5h6l2 3h9v3 M3 20h15l4-8H7z",
  tick:"M4 12l5 5L20 6",bolt:"M14 2 4 14h7l-1 8 10-13h-7z",
  bin:"M4 6h16 M9 6V3h6v3 M6 6l1 15h10l1-15 M10 10v7 M14 10v7",
  local:"M3 4h18v13H3z M9 21h6 M12 17v4"
};
function icon(name,size=17){
  return `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[name]}"/></svg>`;
}
document.querySelectorAll("[data-icon]").forEach(n=>n.outerHTML=icon(n.dataset.icon,n.dataset.icon==="down"?13:17));
const num=x=>x.toLocaleString("en-US");
const money=x=>x==null?"—":x>0&&x<.01?"<$0.01":"$"+x.toLocaleString("en-US",{minimumFractionDigits:2,maximumFractionDigits:2});
const compact=x=>x>=1e9?(x/1e9).toFixed(2)+"B":x>=1e6?(x/1e6).toFixed(2)+"M":x>=1e3?(x/1e3).toFixed(1)+"K":num(x);
const percent=x=>(x>0&&x<.001?"<0.1":x<1&&x>.999?">99.9":String(+(x*100).toFixed(1)))+"%";
const nameOf=m=>m==="unknown"?"模型未知":m.replace(/^gpt-/,"GPT-").replace(/-(astra|sol|luna|terra|codex|max|mini|nano|spark)(?=-|$)/g,(_,s)=>" "+s[0].toUpperCase()+s.slice(1));
const stamp=s=>{const d=new Date(s*1000);return Ledger.today(d).slice(5).replace("-","/")+" "+d.toTimeString().slice(0,5);};
const shortDay=s=>s.slice(5).replace("-","/");
const spanText=({from,to})=>from===to?from.replaceAll("-","."):from.replaceAll("-",".")+" – "+to.replaceAll("-",".");
const palette=["#137964","#7e77d7","#cb8545","#357ba5","#ba6485","#679043"];
const periods=[["1","今天"],["7","近 7 天"],["30","近 30 天"],["month","本月"],["year","今年"],["all","全部"]];
let local=null,remote=null,source="local",period="all",custom=null,metric="usd",report=null;
let loading=false,failed=false,toastTimer,points=[],sharing=null;
const sourceName=()=>({local:"本机",remote:"另一台",both:"两台合计"})[source];
function pickRows(){
  const mine=local?.rows||[],theirs=remote?.rows||[];
  return source==="local"?mine:source==="remote"?theirs:mine.concat(theirs);
}
function notify(msg){
  clearTimeout(toastTimer);
  $("toast").textContent=msg;$("toast").hidden=false;
  toastTimer=setTimeout(()=>{$("toast").hidden=true;},3500);
}
function send(type,body={}){
  const bridge=window.webkit?.messageHandlers?.lens||window.chrome?.webview;
  if(!bridge){window.lensReceive({type:"error",action:type});return;}
  bridge.postMessage(JSON.stringify({type,...body}));
}
function scan(){
  if(loading)return;
  loading=true;$("refresh").disabled=true;$("refresh").classList.add("busy");
  $("readtime").textContent="正在读取本机记录…";
  send("scan");
}
function scanDone(){
  loading=false;$("refresh").disabled=false;$("refresh").classList.remove("busy");
}
function message(text){
  if($("modal").open)$("feedback").textContent=text;
  else notify(text);
}
window.lensReceive=function(reply){
  if(reply.type==="result"){
    scanDone();
    try{
      const previous=local;
      local=Ledger.validate(reply.data);failed=false;
      if(Ledger.sameUsage(local,remote)){remote=null;source="local";}
      if(previous)notify("本机记录已刷新");
    }catch{failed=true;}
    render();
  }else if(reply.type==="imported"){
    try{
      remote=Ledger.importSummary(reply.json,local);
      source="remote";
      $("modal").close();render();
      notify("已载入另一台设备的汇总。可切换查看两台合计。");
    }catch(e){message(e.message==="same"?"这份汇总与本机完全相同，已跳过。":"无法读取，请选择由 QuotaLens Lite 导出的用量汇总。");}
  }else if(reply.type==="done"){
    message(({saveCard:"战报已保存",copyCard:"已复制图片，直接粘贴到聊天就好",updates:"已交给浏览器打开 GitHub 发布页",saveSummary:"已导出本机汇总"})[reply.action]||"已完成");
  }else if(reply.type==="error"){
    if(reply.action==="scan"||loading&&!reply.action){scanDone();failed=true;render();}
    else message("这次操作没有完成，请重试。");
  }
};
function groupButton(action,value,label,active){
  return `<button data-action="${action}" data-value="${value}" aria-pressed="${active===value}">${label}</button>`;
}
function render(){
  const rows=pickRows(),range=Ledger.interval(rows,period,Ledger.today(),custom);
  report=Ledger.aggregate(rows,range);
  const r=report;
  if(r.tokens&&!r.priced)metric="tokens";
  $("dates").textContent=rows.length?spanText(range):"本地会话统计";
  $("source").textContent=sourceName();
  $("sources").innerHTML=remote?`<div class="multi row"><div class="segments">${[["local","本机"],["remote","另一台"],["both","两台合计"]].map(([k,label])=>groupButton("source",k,label,source)).join("")}</div>
      <span>另一台设备截至 ${stamp(remote.scannedAt)} · ${source==="both"?"两份记录直接相加，需确认没有重叠":"仅本次打开有效"}</span><span class="grow"></span><button class="text" data-action="clear">${icon("close",15)}移除</button></div>`:"";
  $("periods").innerHTML=periods.map(([key,label])=>groupButton("period",key,label,period)).join("")+
      `<button data-action="dates" aria-label="自选日期" title="自选日期" aria-pressed="${period==="custom"}">${icon("calendar",16)}</button>`;
  const warnings=[];
  if(failed)warnings.push(local?"本机读取失败，暂时显示上次结果":"无法读取本机记录，请刷新重试");
  if(local?.errors&&source!=="remote")warnings.push("本机有 "+num(local.errors)+" 处记录读取异常");
  if(remote?.errors&&source!=="local")warnings.push("导入的设备有部分记录读取异常");
  $("notice").innerHTML=warnings.length?`<div class="notice">${icon("info")}${warnings.join(" · ")}，统计可能偏低。</div>`:"";
  $("readtime").textContent=local?"读取于 "+stamp(local.scannedAt):"";
  $("share").disabled=!r.tokens;
  document.body.dataset.state=failed&&!local?"error":r.tokens?"ready":"empty";
  if(!r.tokens){
    const empty=!rows.length, anyFiles=!!local?.files;
    const title=empty?(failed?"暂时无法读取":anyFiles?"还没找到可统计的用量":"这台电脑还没有 Codex 记录"):"这段时间没有用量";
    const note=empty?"在这台电脑上完成一次 Codex 任务，再点刷新。也可以导入另一台设备的汇总。":"试试查看全部记录，或选择其他日期。";
    $("report").innerHTML=`<section class="empty"><div class="empty-symbol">${icon("local",34)}</div><h2>${title}</h2><p>${note}</p>
      <div class="row">${empty?'<button data-action="privacy">读取说明</button><button class="primary" data-action="devices">导入汇总</button>':'<button class="primary" data-action="period" data-value="all">查看全部</button>'}</div></section>`;
    return;
  }
  $("report").innerHTML=hero(r)+`<div class="columns">${modelTable(r)}${details(r)}</div>`;
  drawChart();
}
function hero(r){
  const priced=r.priced===r.tokens?"已计价全部 Token":r.priced?"计价覆盖 "+percent(r.priced/r.tokens):"暂时没有匹配到单价";
  const total=money(r.usd);
  return `<section class="hero"><div class="lead">
    <div class="row eyebrow"><span class="spark"></span> API 等值估算 <span class="currency">USD</span>
      <button class="help" data-action="pricing" aria-label="查看计价说明">${icon("info",16)}</button></div>
    <div id="amount" class="${total.length>12?"tiny":total.length>9?"smaller":""}" title="${total}">${total}</div>
    <div class="hint">${priced} · 非实际扣款</div>
    <div class="kpis">
      <div title="${num(r.tokens)} Tokens"><b>${compact(r.tokens)}</b><span>总 Tokens</span></div>
      <div><b>${num(r.days)}</b><span>活跃天数</span></div>
      <div title="去重后的本地用量记录，含可识别的子任务"><b>${num(r.calls)}</b><span>用量记录</span></div>
    </div>
  </div><div class="trend">
    <div class="row"><h2>用量趋势</h2><span id="grain"></span><div class="grow"></div>
    <div class="segments chart-switch">${groupButton("metric","usd","金额",metric)}${groupButton("metric","tokens","Tokens",metric)}</div></div>
    <div class="plot"><div id="chart" role="group" aria-label="用量趋势图"></div><div id="tip" hidden></div></div>
    <div id="axis"></div>
  </div></section>`;
}
function drawChart(){
  const chart=$("chart");
  if(!chart)return;
  points=Ledger.bars(report,42);
  const max=Math.max(0,...points.map(p=>p[metric]??0));
  const peak=points.findIndex(p=>p[metric]===max);
  const stride=1+Math.round((Date.parse(points[0].to)-Date.parse(points[0].from))/86400000);
  $("grain").textContent=stride>1?stride+" 天一组":"按天";
  chart.innerHTML=points.map((p,i)=>{
    const x=p[metric],height=max&&x?Math.max(2,94*x/max):0;
    const label=spanText(p)+"，"+(metric==="usd"?money(x):num(p.tokens)+" Tokens");
    return `<button class="bar${i===peak&&max?" peak":""}" data-bin="${i}" aria-label="${label}" tabindex="${i===0?0:-1}"><i style="height:${height}%"></i></button>`;
  }).join("");
  const labels=Math.min(5,points.length);
  $("axis").innerHTML=Array.from({length:labels},(_,n)=>{
    const i=labels===1?0:Math.round(n*(points.length-1)/(labels-1));
    return "<span>"+shortDay(n===labels-1?points[i].to:points[i].from)+"</span>";
  }).join("");
  function show(btn){
    const p=points[+btn.dataset.bin],tip=$("tip");
    const label=p.tokens===0?"无用量":p.usd==null?"未计价":money(p.usd);
    tip.innerHTML=`<span>${spanText(p)}</span><b>${label}</b>${num(p.tokens)} Tokens`;
    tip.hidden=false;
    const mid=btn.getBoundingClientRect().left-chart.getBoundingClientRect().left+btn.offsetWidth/2;
    tip.style.left=Math.max(0,Math.min(chart.clientWidth-tip.offsetWidth,mid-tip.offsetWidth/2))+"px";
  }
  chart.onmouseover=chart.onfocusin=e=>{const btn=e.target.closest(".bar");if(btn)show(btn);};
  chart.onmouseleave=chart.onfocusout=()=>{$("tip").hidden=true;};
  chart.onkeydown=e=>{
    if(e.key!=="ArrowLeft"&&e.key!=="ArrowRight")return;
    e.preventDefault();
    const next=e.key==="ArrowLeft"?e.target.previousElementSibling:e.target.nextElementSibling;
    if(next){e.target.tabIndex=-1;next.tabIndex=0;next.focus();}
  };
}
function modelTable(r){
  const width=m=>r.usd?(m.usd||0)/r.usd:m.tokens/r.tokens;
  return `<section class="box models">
   <div class="row"><h2>模型明细</h2><span class="badge">${r.models.length}</span><span class="grow"></span><button class="text" data-action="pricing">查看单价 ${icon("right",14)}</button></div>
   <div class="track" aria-label="${r.usd?"模型费用占比":"模型用量占比"}">${r.models.map((m,i)=>width(m)?`<i title="${nameOf(m.model)} · ${percent(width(m))}" style="width:${width(m)*100}%;background:${palette[i%palette.length]}"></i>`:"").join("")}</div>
   <div class="model-row labels"><span>模型</span><span>Tokens</span><span>API 等值</span></div>
   ${r.models.map((m,i)=>`<details><summary class="model-row"><div><i class="spot" style="background:${palette[i%palette.length]}"></i><b>${nameOf(m.model)}</b>${icon("down",13)}</div>
       <span title="${num(m.tokens)}">${compact(m.tokens)}</span><strong>${m.usd==null?"未计价":money(m.usd)}</strong></summary>
     <div class="model-more"><div>共 ${num(m.tokens)} Tokens · ${num(m.calls)} 条记录</div><div>标准 ${compact(m.standard)}　快速 ${compact(m.fast)}　速度未知 ${compact(m.unknown)}</div>
       <div>其中持续模式 ${compact(m.persistent)} Tokens${m.premium>0?" · 已含快速加价 "+money(m.premium):""}</div></div></details>`).join("")}
    ${r.priced<r.tokens?`<p class="note warn">${compact(r.tokens-r.priced)} Tokens 缺少模型或公开单价，未计入金额。</p>`:""}
  </section>`;
}
function details(r){
  const parts=[["普通输入",r.plain,"#137964"],["缓存命中",r.cached,"#98cf67"],["输出",r.output,"#8078d8"]];
  if(r.unclassified)parts.push(["未拆分",r.unclassified,"#acb8ae"]);
  const notes=[];
  if(r.unknown)notes.push(compact(r.unknown)+" Tokens 速度未知");
  if(r.fallback)notes.push(compact(r.fallback)+" 快速 Tokens 缺单价");
  return `<section class="box breakdown"><h2>用量拆解</h2>
    <div class="track">${parts.map(([label,n,col])=>n?`<i style="width:${n*100/r.tokens}%;background:${col}" title="${label} · ${percent(n/r.tokens)}"></i>`:"").join("")}</div>
    <div class="parts">${parts.map(([label,n,col])=>`<div title="${num(n)} Tokens"><span><i class="spot" style="background:${col}"></i>${label}</span><b>${compact(n)}</b></div>`).join("")}</div>
    <div class="mode-grid">
      <div><span>标准</span><b>${compact(r.standard)}</b></div>
      <div><span>快速</span><b>${compact(r.fast)}</b></div>
      <div><span>速度未知</span><b>${compact(r.unknown)}</b></div>
    </div>
    ${r.premium>0?`<div class="row bonus">${icon("bolt",14)}估值已含快速加价<strong>${money(r.premium)}</strong></div>`:""}
    ${r.persistent?`<p class="note">其中持续模式 ${compact(r.persistent)} Tokens，已计入总量。</p>`:""}
    ${notes.length?`<p class="note">${notes.join("，")}，有标准价时按标准估算。</p>`:""}
    ${r.approximate?`<p class="note">含 ${compact(r.approximate)} Tokens 由累计差值或缺失字段推算。</p>`:""}
  </section>`;
}

function modal(title,content,style=""){
  $("modal").className=style;
  $("panel").innerHTML=`<div class="dialog-title row"><h2 id="modal-title">${title}</h2><div class="grow"></div><button class="quiet square" aria-label="关闭" data-action="close">${icon("close",20)}</button></div>
    <div class="dialog-body">${content}<div id="feedback" role="status"></div></div>`;
  if(!$("modal").open)$("modal").showModal();
  $("modal").scrollTop=0;
}
function devices(){
  const enabled=!!local?.rows.length;
  modal("两台设备，分别查看",`<p>默认只统计本机。如需查看另一台电脑，把那台电脑导出的汇总文件传过来，再导入这里。</p>
    <div class="choice"><span class="tile">${icon("local",21)}</span><div><b>本机用量</b><p>导出所有日期的模型、用量与速度统计。</p></div><button class="growless" data-action="saveSummary" ${enabled?"":"disabled"}>导出汇总</button></div>
    <div class="choice"><span class="tile">${icon("devices",21)}</span><div><b>另一台电脑</b><p>${remote?"已导入 "+stamp(remote.scannedAt)+" 的汇总，重导会替换。":"选择 QuotaLens Lite 的 JSON 汇总文件。"}</p></div><button class="primary growless" data-action="openSummary">导入汇总</button></div>
    <p class="muted">文件没有对话和账号信息，但会显示用量与活跃日期，请只传给信任的人。导入后可切换本机、另一台和合计。退出即清除导入内容，文件不会自动同步。</p>
    ${remote?'<button class="text" data-action="clear">移除已导入的汇总</button>':""}`);
}
function pricing(){
  const active=new Set((report?.models||[]).map(m=>m.model));
  const prices=[...Ledger.rates].sort(([a],[b])=>Number(active.has(b))-Number(active.has(a)));
  const triple=rate=>rate?rate.join(" / "):"—";
  modal("估价与单价",`<p>用本机 Codex 的文本 Token 记录，按 2026-12-29 内置 API 价格折算。金额以美元显示，不能用来判断订阅扣款、套餐剩余或已领 API 赠额。</p>
    <div class="formula">普通输入 × 输入价 ＋ 缓存命中 × 缓存价 ＋ 输出 × 输出价</div>
    <p>命中从输入扣除后单算。推理已含在输出中。已知缓存写入按 30 分钟档加收 25%。支持长上下文分档的模型，单次输入含命中超过 272,000 时，整次输入及命中按 2 倍、输出按 1.5 倍估算。</p>
    <p>识别到快速模式时使用对应单价。速度未知、没有快速报价或快速不支持长档时沿用标准价。持续模式与速度可能重叠，不另加价。没有模型或单价的记录只计用量。</p>
    <h3>每百万 Tokens 单价 · 美元</h3><p class="muted">输入 / 命中 / 输出。当前记录使用的模型排在前面。† 表示有长上下文分档。</p>
    <div class="rates"><div><span>模型</span><span>标准</span><span>快速</span></div>
      ${prices.map(([m,t])=>`<div class="${active.has(m)?"relevant":""}"><b>${nameOf(m)}</b><span>${triple(t.standard)}${t.long?" †":""}</span><span>${triple(t.fast)}${t.fastLong?" †":""}</span></div>`).join("")}
    </div>
    <p class="muted">旧日志可能只有累计量。工具、图片、语音、折扣以及实际缓存保留时长不在估算内。价格来源及更新日期见开源仓库。</p>`,"wide");
}
function privacy(){
  modal("数据留在本机",`<h3>只读本地记录</h3><p>读取 Codex 数据目录中的 sessions 和 archived_sessions，支持普通和压缩的本地会话日志。使用时刻、模型、模式、用量和去重所需的标识，跳过对话与工具内容。</p>
   <p>默认目录为用户主目录下的 .codex，设置了 CODEX_HOME 时以该目录为准。不会登录或查询账户，不读取密钥、凭据、诊断数据库，也不接触套餐余额。</p>
   <h3>你决定分享什么</h3><p>统计时不需要联网。战报只展示预览里的汇总信息。用量文件只在你点导出时生成，含每天的模型和数量。点「检查更新」才会交给浏览器打开 GitHub。</p>
   <p class="muted">同一目录中多个账号的用量会放在一起。已删除的日志、其他设备及网页端活动不会自动出现在这里。</p>`);
}
function datePicker(){
  const r=custom||report.range;
  modal("自选日期",`<div class="date-fields"><label>开始日期<input type="date" id="from" value="${r.from}"></label><label>结束日期<input type="date" id="to" value="${r.to}"></label></div>
   <div class="row dialog-actions"><button data-action="close">取消</button><button class="primary" data-action="applyRange">查看用量</button></div>`);
}
function drawShare(){
  const canvas=$("poster");
  if(!canvas)return;
  paintPoster(canvas,sharing.report,sharing.source,$("hideMoney").checked);
}
function share(){
  if(!report?.tokens)return;
  sharing={report,source:sourceName()};
  modal("分享用量战报",`<div class="poster-view">
     <canvas width="1080" height="1350" id="poster" aria-label="战报预览"></canvas>
     <div class="print-options"><h3>只分享这张图</h3><p>没有账号、设备名称、对话或项目路径。图片只会复制到剪贴板或保存到你选择的位置。</p>
       <label class="hide-cash"><input id="hideMoney" type="checkbox" ${report.usd==null?"checked disabled":""}>只展示用量，隐藏金额</label>
       <button class="primary" data-action="copyCard">${icon("copy")}复制图片</button>
       <button data-action="saveCard">${icon("save")}保存 PNG</button>
     </div></div>`,"sharing");
  $("hideMoney").onchange=drawShare;
  drawShare();
}
document.addEventListener("click",e=>{
  const button=e.target.closest("button[data-action]");
  if(!button||button.disabled)return;
  const {action,value}=button.dataset;
  switch(action){
    case "refresh":scan();break;
    case "pricing":pricing();break;
    case "privacy":privacy();break;
    case "devices":devices();break;
    case "dates":if(report)datePicker();break;
    case "applyRange":{
      const from=$("from").value,to=$("to").value;
      if(!Ledger.validDay(from)||!Ledger.validDay(to)||from>to){message("请选择有效的起止日期。");break;}
      custom={from,to};period="custom";$("modal").close();render();break;
    }
    case "clear":remote=null;source="local";$("modal").close();render();break;
    case "source":source=value;render();break;
    case "period":period=value;render();break;
    case "metric":metric=value;render();break;
    case "close":$("modal").close();break;
    case "share":share();break;
    case "saveCard":case "copyCard":send(action,{png:$("poster").toDataURL("image/png").split(",")[1]});break;
    case "saveSummary":send(action,{json:Ledger.exportSummary(local)});break;
    case "openSummary":case "updates":send(action);break;
  }
});
$("modal").addEventListener("close",()=>{if(!$("modal").open){sharing=null;$("panel").replaceChildren();}});
$("modal").addEventListener("click",event=>{if(event.target===$("modal"))$("modal").close();});
document.addEventListener("keydown",event=>{
  if((event.key==="F5"||(event.metaKey||event.ctrlKey)&&event.key.toLowerCase()==="r")&&!$("modal").open){
    event.preventDefault();if(!event.repeat)scan();
  }
});
scan();
