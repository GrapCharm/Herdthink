import {atlas} from "./atlas.js?v=card-orbit-2";
const $=id=>document.getElementById(id);
let views=[],demo=[],selected=-1,question="",session,simulation,panorama=false;
const globe=atlas(document.querySelector("canvas"),$("labels"),openDetail);
const api="./api/perspectives", storeKey="herdthink.saved.v1";
function memories(){try{const rows=JSON.parse(localStorage.getItem(storeKey));return Array.isArray(rows)?rows:[];}catch{return [];}}
function reset(){
  session?.abort();simulation?.abort();session=null;views=[];selected=-1;panorama=false;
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
  $("world").textContent=panorama?"全景绽放 · "+views.length+" 个视角":(view?.worldName||view?.label||"立场待判定")+" · "+(score>0?"+":"")+score+"%";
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
  $("intro").hidden=true;$("heading").hidden=$("restart").hidden=false;$("heading").querySelector("h2").textContent=question;
  $("status").textContent="正在检索知乎回答…";$("foot").textContent="正在连接知乎";let notice="";
  function event(data){
    if(data.error)throw Error(data.error);
    if(data.status)$("status").textContent=data.status;
    if(data.notice)notice=data.notice;
    if(data.view){views.push(data.view);globe.add(data.view);$("status").textContent="正在构建观点星环 · "+views.length;}
  }
  try{
    const res=await fetch(api,{method:"POST",signal:controller.signal,headers:{"Content-Type":"application/json",Accept:"text/event-stream"},body:JSON.stringify({topic:question})});
    if(res.headers.get("content-type")?.includes("text/event-stream")){
      let buffer="";const reader=res.body.getReader(),decoder=new TextDecoder();
      while(true){const {value,done}=await reader.read();if(done)break;buffer+=decoder.decode(value,{stream:true});let cut;
        while((cut=buffer.indexOf("\n\n"))>=0){const line=buffer.slice(0,cut);buffer=buffer.slice(cut+2);if(line.startsWith("data: "))event(JSON.parse(line.slice(6)));}
      }
    }else{const data=await res.json();event(data);for(const v of data.views||[])event({view:v});}
    if(!views.length)throw Error("暂未找到可核实的回答，请换个问法。");
    $("status").textContent="";$("controls").hidden=false;tune();$("foot").textContent=notice||views.length+" 个来源视角 · 拖动旋转 / 滚轮缩放";
  }catch(err){if(session===controller){reset();$("status").textContent=err.message;}}
  finally{if(session===controller)globe.loading(false);}
};
function openDetail(i){
  simulation?.abort();selected=i;const v=views[i];if(!v)return;
  document.body.classList.add("reading");$("detail").hidden=false;$("back").focus();
  $("context").textContent=(v.worldName||"知乎视角")+(Number.isFinite(v.stanceScore)?" · 支持度 "+Math.round(v.stanceScore*100)+"%":"");
  $("detail").querySelector("h1").textContent=v.label;$("story").textContent="AI 视角解读 · "+v.story;
  $("detail").querySelector("blockquote").textContent=v.quote;
  const link=$("source");link.removeAttribute("href");try{const u=new URL(v.source.url);if(u.protocol==="https:")link.href=u.href;}catch{}
  link.textContent=[v.source.author, v.source.authorBadge,link.hasAttribute("href")?"知乎原文 ↗":"知乎搜索摘要"].filter(Boolean).join(" · ");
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
  try{const res=await fetch(api,{method:"POST",signal:ctrl.signal,headers:{"Content-Type":"application/json"},body:JSON.stringify({topic:question,condition:$("condition").value.trim(),evidence:views[selected].source.text})});
    const data=await res.json();if(!res.ok)throw Error(data.error||"推演失败");
    $("out").textContent="AI 模拟 · ";const result=String(data.simulation);
    for(let i=0;i<result.length;i+=8){if(ctrl.signal.aborted)return;$("out").textContent+=result.slice(i,i+8);await new Promise(r=>setTimeout(r,18));}
    if(!ctrl.signal.aborted&&Number.isFinite(data.newStanceScore)){$("stance").value=Math.round(data.newStanceScore*100);panorama=false;tune();$("out").textContent+="（光谱落点 "+$("stance").value+"%）";}
  }catch(err){if(!ctrl.signal.aborted)$("out").textContent=err.message;}finally{if(!ctrl.signal.aborted)button.disabled=false;}
};
$("save").onclick=()=>{const v=views[selected],items=memories();if(!items.some(r=>r.question===question&&r.quote===v.quote))items.push({question,label:v.label,quote:v.quote});
  try{localStorage.setItem(storeKey,JSON.stringify(items));$("save").textContent="已纳入我的认知";$("memory").animate([{opacity:.35},{opacity:1}],450);}catch{$("save").textContent="浏览器存储不可用";}};
$("memory").onclick=()=>{const rows=memories();$("memories").textContent=rows.length?"":"尚未收藏视角。探索时可在卡片详情中保存。";for(const r of rows.reverse()){const p=document.createElement("p");p.textContent=r.question+" · "+r.label;const q=document.createElement("blockquote");q.textContent=r.quote;$("memories").append(p,q);}$("radar").showModal();};
$("closeRadar").onclick=()=>$("radar").close();
