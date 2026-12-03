import {atlas} from "./atlas.js?v=evidence-2";
const $=id=>document.getElementById(id);
let views=[],demo=[],selected=-1,question="",session,simulation,panorama=false;
let sessionId=null,displayed=null;
let snapshot=false;
$("snapshot").onclick=()=>{snapshot=true;$("topic").value="AI 会取代程序员吗";$("gapCondition").value="线上事故由谁承担责任";$("ask").requestSubmit();};
function putView(v){
  const i=views.findIndex(old=>old.source.id && old.source.id===v.source.id);
  if(i<0){views.push(v);globe.add(v);}
  else{views[i]=v;globe.update(i,v);}
}
const globe=atlas(document.querySelector("canvas"),$("labels"),openDetail);
const api="./api/perspectives", storeKey="herdthink.saved.v1";
function memories(){try{const rows=JSON.parse(localStorage.getItem(storeKey));return Array.isArray(rows)?rows:[];}catch{return [];}}
function reset(){
  session?.abort();simulation?.abort();session=null;views=[];selected=-1;displayed=null;panorama=false;
  snapshot=false;$("snapshot").hidden=false;
  $("suggestions").replaceChildren();$("suggest").disabled=false;
  sessionId=null;$("gapOpen").hidden=true;$("gap").close();$("gapResults").replaceChildren();$("gapState").textContent="";$("gapCondition").value="";$("gapForm").querySelector("button").disabled=false;
  document.body.classList.remove("reading");globe.loading(false);globe.reset(true);demo.forEach(v=>globe.add(v));
  for(const id of ["controls","heading","detail","restart"])$(id).hidden=true;
  $("intro").hidden=false;$("status").textContent="";$("foot").textContent="等待输入议题";$("stance").value=0;$("topic").focus();
}
fetch("./sources.json").then(r=>r.json()).then(data=>{
  demo=Object.values(data.topics).flat().map(s=>({label:s.angle,preview:s.summary,source:s}));
  if(!session){globe.reset(true);demo.forEach(v=>globe.add(v));}
}).catch(()=>{});
function tune(){
  const score=Number($("stance").value),view=globe.tune(score/100,panorama);
  $("world").textContent=panorama?"全景绽放 · "+views.length+" 个视角":view?(view.worldName||view.label)+" · "+(score>0?"+":"")+score+"%":"立场待判定";
  $("focusMode").setAttribute("aria-pressed",String(!panorama));$("bloom").setAttribute("aria-pressed",String(panorama));
}
$("stance").oninput=()=>{panorama=false;tune();};
$("focusMode").onclick=()=>{panorama=false;tune();};$("bloom").onclick=()=>{panorama=true;tune();};
$("filter").onclick=()=>{$("filter").setAttribute("aria-pressed",String(document.body.classList.toggle("filtered")));};
$("hot").onclick=e=>{if(e.target.tagName==="BUTTON"){$("topic").value=e.target.textContent;$("ask").requestSubmit();}};
$("restart").onclick=reset;
$("ask").onsubmit=async e=>{
  e.preventDefault();question=$("topic").value.trim();if(!question)return;
  const controller=new AbortController();session=controller;globe.reset();globe.loading(true);
  $("snapshot").hidden=true;
  $("intro").hidden=true;$("heading").hidden=$("restart").hidden=false;$("heading").querySelector("h2").textContent=question;
  $("status").textContent="正在读取来源…";$("foot").textContent="正在寻找可引用的材料";let notice="";
  function event(data){
    if(session!==controller)return;
    if(data.error)throw Error(data.error);
    if(data.status)$("status").textContent=data.status;
    if(data.notice)notice=data.notice;
    if(data.sessionId)sessionId=data.sessionId;
    if(data.sourceCard)putView(data.sourceCard);
    if(data.view){putView(data.view);$("status").textContent="正在构建观点星环 · "+views.length;}
  }
  try{
    const res=await fetch(api,{method:"POST",signal:controller.signal,headers:{"Content-Type":"application/json",Accept:"text/event-stream"},body:JSON.stringify({topic:question,snapshot,web:!snapshot&&$("web").checked})});
    if(res.headers.get("content-type")?.includes("text/event-stream")){
      let buffer="";const reader=res.body.getReader(),decoder=new TextDecoder();
      while(true){const {value,done}=await reader.read();if(done)break;buffer+=decoder.decode(value,{stream:true});let cut;
        while((cut=buffer.indexOf("\n\n"))>=0){const line=buffer.slice(0,cut);buffer=buffer.slice(cut+2);if(line.startsWith("data: "))event(JSON.parse(line.slice(6)));}
      }
    }else{const data=await res.json();event(data);for(const v of data.sourceCards||[])event({sourceCard:v});for(const v of data.views||[])event({view:v});}
    if(session!==controller)return;
    if(!views.length)throw Error("暂未找到可核实的回答，请换个问法。");
    $("status").textContent="";$("controls").hidden=false;$("gapOpen").hidden=!sessionId;tune();$("foot").textContent=notice||views.length+" 个来源视角 · 拖动旋转 / 滚轮缩放";
  }catch(err){if(session===controller){const wasWeb=$("web").checked;reset();$("status").textContent=err.message+(wasWeb?" 可再次提交重试。":" 可重试，或勾选公开网页后再提交。");}}
  finally{if(session===controller)globe.loading(false);}
};
function openDetail(i){
  simulation?.abort();selected=i;const v=views[i];if(!v)return;displayed=v;
  document.body.classList.add("reading");$("detail").hidden=false;$("back").focus();
  $("context").textContent=(v.worldName||"来源视角")+(Number.isFinite(v.stanceScore)?" · 支持度 "+Math.round(v.stanceScore*100)+"%":"");
  $("detail").querySelector("h1").textContent=v.label;$("story").textContent=v.story?"AI 视角解读 · "+v.story:"以下为检索材料中的原文片段。";
  $("detail").querySelector("blockquote").textContent=v.quote;
  const citation=$("citation"),p=citation.querySelector("p"),text=v.source.text||"",offset=text.indexOf(v.quote);
  citation.open=false;citation.hidden=offset<0||!v.quote;p.replaceChildren();
  if(!citation.hidden){const highlight=document.createElement("mark");highlight.textContent=v.quote;p.append(text.slice(0,offset),highlight,text.slice(offset+v.quote.length));}
  const link=$("source");link.removeAttribute("href");try{const u=new URL(v.source.url);if(u.protocol==="https:")link.href=u.href;}catch{}
  link.textContent=[v.source.author, v.source.authorBadge,link.hasAttribute("href")?new URL(link.href).hostname+" 原文 ↗":"检索摘要"].filter(Boolean).join(" · ");
  $("condition").value="";$("out").textContent="";$("simulate").querySelector("button").disabled=false;
  $("prompts").replaceChildren();for(const prompt of (Array.isArray(v.whatIfPrompts)&&v.whatIfPrompts.length?v.whatIfPrompts:["如果经济压力减轻","如果时间更充裕"]).slice(0,2)){
    const b=document.createElement("button");b.textContent=prompt;b.onclick=()=>{$("condition").value=prompt;$("simulate").requestSubmit();};$("prompts").append(b);
  }
  $("save").textContent=memories().some(r=>r.question===question&&r.quote===v.quote)?"已纳入我的认知":"这个观点拓宽了我的盲区";
}
$("back").onclick=()=>{simulation?.abort();$("detail").hidden=true;document.body.classList.remove("reading");$("labels").children[selected]?.focus();};
document.addEventListener("keydown",e=>{if(e.key==="Escape"&&!$("radar").open&&!$("detail").hidden)$("back").click();});
$("simulate").onsubmit=async e=>{
  e.preventDefault();simulation?.abort();const ctrl=new AbortController();simulation=ctrl;const button=$("simulate").querySelector("button");
  button.disabled=true;$("out").textContent="正在推演…";
  try{const res=await fetch(api,{method:"POST",signal:ctrl.signal,headers:{"Content-Type":"application/json"},body:JSON.stringify({topic:question,condition:$("condition").value.trim(),...(sessionId?{sessionId,sourceId:views[selected].source.id}:{evidence:views[selected].source.text})})});
    const data=await res.json();if(!res.ok)throw Error(data.error||"推演失败");
    $("out").textContent="AI 模拟 · ";const result=String(data.simulation);
    for(let i=0;i<result.length;i+=8){if(ctrl.signal.aborted)return;$("out").textContent+=result.slice(i,i+8);await new Promise(r=>setTimeout(r,18));}
    if(!ctrl.signal.aborted&&data.quote)$("out").textContent+="\n材料依据：“"+data.quote+"”";
    if(!ctrl.signal.aborted&&Number.isFinite(data.newStanceScore)){$("stance").value=Math.round(data.newStanceScore*100);panorama=false;tune();$("out").textContent+="（光谱落点 "+$("stance").value+"%）";}
  }catch(err){if(!ctrl.signal.aborted)$("out").textContent=err.message;}finally{if(!ctrl.signal.aborted)button.disabled=false;}
};
$("save").onclick=()=>{const v=displayed,items=memories();if(!v)return;if(!items.some(r=>r.question===question&&r.quote===v.quote))items.push({question,label:v.label,quote:v.quote});
  try{localStorage.setItem(storeKey,JSON.stringify(items));$("save").textContent="已纳入我的认知";$("memory").animate([{opacity:.35},{opacity:1}],450);}catch{$("save").textContent="浏览器存储不可用";}};
let comparison;
$("memory").onclick=()=>{
  comparison?.abort();$("comparison").textContent="";
  const rows=memories().reverse();$("compare").hidden=rows.length<2;$("compare").disabled=false;
  $("memories").textContent=rows.length?"":"尚未收藏视角。探索时可在卡片详情中保存。";
  for(const [i,r] of rows.entries()){
    const label=document.createElement("label"),box=document.createElement("input");
    box.type="checkbox";box.value=i;label.append(box,r.question+" · "+r.label);
    const q=document.createElement("blockquote");q.textContent=r.quote;$("memories").append(label,q);
  }
  $("compare").onclick=async ()=>{
    const items=Array.from($("memories").querySelectorAll(":checked"),box=>({question:rows[box.value].question,quote:rows[box.value].quote}));
    if(items.length<2||items.length>6){$("comparison").textContent="请选择 2 至 6 条摘录。";return;}
    const ctrl=new AbortController();comparison=ctrl;$("compare").disabled=true;$("comparison").textContent="正在比较所选摘录…";
    try{const response=await fetch(api,{method:"POST",signal:ctrl.signal,headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"compare",items})});
      const result=await response.json();if(!response.ok)throw Error(result.error);
      $("comparison").textContent=result.findings.map(f=>f.explanation+"\n《"+items[f.index].question+"》："+f.quote).join("\n\n")||"所选材料缺少可核查的共同依据。";
    }catch(err){if(!ctrl.signal.aborted)$("comparison").textContent=err.message;}finally{if(!ctrl.signal.aborted)$("compare").disabled=false;}
  };$("radar").showModal();
};
$("radar").onclose=()=>comparison?.abort();
$("closeRadar").onclick=()=>$("radar").close();
$("gapOpen").onclick=()=>$("gap").showModal();
$("gapClose").onclick=()=>$("gap").close();
$("suggest").onclick=async ()=>{
  const run=session,box=$("suggestions");$("suggest").disabled=true;box.textContent="正在阅读原有材料，寻找值得核查的条件…";
  try{
    const res=await fetch(api,{method:"POST",signal:run.signal,headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"suggest",topic:question,sessionId})}),data=await res.json();
    if(run!==session)return;if(!res.ok)throw Error(data.error);box.textContent=data.suggestions.length?"候选条件，尚未判定是否缺少证据。":"现有材料不足以提出具体条件，可以直接输入。";
    for(const row of data.suggestions){
      const p=document.createElement("p"),b=document.createElement("button"),a=document.createElement("a");b.textContent=row.condition;a.href=row.url;a.target="_blank";a.rel="noopener noreferrer";a.textContent="线索来源 ↗";
      b.onclick=()=>{$("gapCondition").value=row.condition;$("gapCondition").focus();};p.append(b," 原文线索：“"+row.quote+"” ",a);box.append(p);
    }
  }catch(err){if(session===run)box.textContent=err.message;}finally{if(session===run)$("suggest").disabled=false;}
};
$("gapForm").onsubmit=async e=>{
  e.preventDefault();const run=session,button=$("gapForm").querySelector("button");
  if(button.disabled)return;button.disabled=true;$("gapResults").replaceChildren();
  $("suggestions").replaceChildren();
  $("gapState").textContent="正在逐条核查当前来源；覆盖不足时将定向检索一次…";
  try{
    const res=await fetch(api,{method:"POST",signal:run.signal,headers:{"Content-Type":"application/json"},body:JSON.stringify({topic:question,condition:$("gapCondition").value.trim(),sessionId,action:"investigate"})});
    const data=await res.json();if(run!==session)return;if(!res.ok)throw Error(data.error||"补搜失败");
    $("gapState").textContent=(snapshot?"来源为保存的知乎检索快照。":"")+"原有 "+data.total+" 份来源中，"+data.before.length+" 份直接讨论该条件。"+(data.query?(snapshot?"快照内核查「":"定向检索「")+data.query+"」。":"")+(data.query&&data.completed?"排除 "+data.duplicates+" 份重复来源，新增 "+data.added.length+" 份可核验原文。":"")+data.reason;
    for(const [heading,items] of [["新增原文",data.added],["原有依据",data.before]]){
      if(!items.length)continue;const title=document.createElement("h3");title.textContent=heading;$("gapResults").append(title);
      for(const v of items){
        if(heading==="新增原文"){v.label="补搜 · "+v.label;putView(v);}
        const q=document.createElement("blockquote");q.textContent=v.quote;const a=document.createElement("a");a.href=v.source.url;a.target="_blank";a.rel="noopener noreferrer";a.textContent=(v.source.author||a.hostname)+" · 查看原文 ↗";$("gapResults").append(q,a);
      }
    }
  }catch(err){if(run===session)$("gapState").textContent=err.message;}finally{if(run===session)button.disabled=false;}
};
