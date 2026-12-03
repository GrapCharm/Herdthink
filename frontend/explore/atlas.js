export function atlas(canvas, layer, select) {
  const ctx=canvas.getContext("2d"), tau=Math.PI*2;
  const reduced=matchMedia("(prefers-reduced-motion: reduce)").matches;
  let nodes=[], yaw=0, pitch=.08, zoom=1, target=null, drag=null, hovered=false;
  let preview=true, bloom=false, score=0, loading=false, prior=0;
  let expansion=0;
  // Sample the luminous ribbon once so its grains stay attached as it rotates.
  const ribbon=Array.from({length:1850},(_,i)=>{
    const t=i/1850, scatter=Math.sin(i*78.233)*Math.cos(i*19.137);
    return {angle:t*tau*3.6+scatter*.39, radius:.06+t*.56+scatter*.055,
      height:1.45*t-.82+.045*Math.sin(i*8.17)};
  });
  function draw(now){
    const dt=Math.min(50,now-prior);prior=now;
    const w=canvas.clientWidth,h=canvas.clientHeight,d=Math.min(devicePixelRatio,2);
    if(canvas.width!==Math.round(w*d)||canvas.height!==Math.round(h*d)){canvas.width=Math.round(w*d);canvas.height=Math.round(h*d);}
    ctx.setTransform(d,0,0,d,0,0);ctx.clearRect(0,0,w,h);
    if(target!==null){const delta=Math.atan2(Math.sin(target-yaw),Math.cos(target-yaw));yaw+=delta*(reduced?1:.1);if(Math.abs(delta)<.005)target=null;}
    else if(!reduced&&!hovered&&!drag&&!layer.contains(document.activeElement))yaw+=dt*(loading?.00055:.000065);
    expansion+=(Number(bloom)-expansion)*(reduced?1:Math.min(1,dt*.006));
    const narrow=w<650;
    const cx=w*(preview?(narrow?.58:.72):.5),cy=h*(preview?(narrow?.23:.48):.44);
    const r=Math.max(1,Math.min(w*(preview?.38:.34),h*(preview?.35:.27))*zoom*(1+expansion*.24));
    for(let i=1;i<140;i++){ctx.fillStyle=i%7?"#bccdf15c":"#deecff";ctx.fillRect((i*.618034%1)*w,(i*i*.41421%1)*h,1,1);}
    const glow=ctx.createRadialGradient(cx,cy,0,cx,cy,r*.75);
    glow.addColorStop(0,"#e3ffff");glow.addColorStop(.07,"#a3b9ff");glow.addColorStop(.3,"#525bd570");glow.addColorStop(1,"transparent");
    ctx.fillStyle=glow;ctx.fillRect(cx-r,cy-r,2*r,2*r);
    for(let i=0;i<3;i++){ctx.beginPath();ctx.strokeStyle=["#79aeef62","#a196e82f","#75cbc238"][i];ctx.setLineDash(i===2?[2,7]:[]);ctx.ellipse(cx,cy,r*(1.15+i*.08),r*(.33+i*.1),-.42+i*.43,0,tau);ctx.stroke();}ctx.setLineDash([]);
    ctx.save();ctx.translate(cx,cy+r*.78);ctx.scale(1,.31);
    for(const radius of [.78,.88,1.12]){
      ctx.strokeStyle="#c0aff868";ctx.beginPath();ctx.arc(0,0,r*radius,0,tau);ctx.stroke();
    }
    ctx.beginPath();
    for(let i=0;i<96;i++){const a=i*tau/96,c=Math.cos(a),s=Math.sin(a),k=i%8===0?1.11:1.05;
      ctx.moveTo(r*c,r*s);ctx.lineTo(r*k*c,r*k*s);}
    ctx.stroke();ctx.restore();
    for(const p of ribbon){
      const a=p.angle+yaw,depth=Math.sin(a),k=p.radius*r;
      ctx.fillStyle=depth>.5?"#ffe6dfee":depth>0?"#e1c3f7cc":"#a690f07a";
      ctx.fillRect(cx+k*Math.cos(a),cy+p.height*r+.23*k*depth,depth>0?1.7:1,1.45);
    }
    nodes.forEach((n,i)=>{
      const lon=n.lon+yaw, x=Math.cos(n.lat)*Math.sin(lon), z=Math.cos(n.lat)*Math.cos(lon);
      const y=Math.sin(n.lat)*Math.cos(pitch)-z*Math.sin(pitch),depth=z*Math.cos(pitch)+Math.sin(n.lat)*Math.sin(pitch);
      const match=!preview&&!bloom&&n.score!==null&&Math.abs(n.score-score)<=nearest()+.12;
      const lit=preview||bloom||match||nodes.every(item=>item.score===null);
      const t=reduced?1:Math.min(1,(now-n.born)/480),size=(.82+.33*depth)*(match?1.15:lit?1:.85);
      n.el.style.left=cx+x*r*t+"px";n.el.style.top=cy-y*r*.82*t+"px";
      n.el.style.transform="translate(-50%,-50%) perspective(600px) rotateY("+(x*58)+"deg) rotateX("+(-y*28)+"deg) scale("+size+")";
      n.el.style.opacity=(lit?(.65+.35*depth):.2)*Math.max(0,t);n.el.style.zIndex=String(Math.round((depth+1)*30)+(match?60:0));
    });requestAnimationFrame(draw);
  }
  function nearest(){return Math.min(...nodes.filter(n=>n.score!==null).map(n=>Math.abs(n.score-score)));}
  function align(){const n=nodes.find(n=>n.score!==null&&Math.abs(n.score-score)===nearest());if(n&&!bloom)target=-n.lon;return n?.view;}
  layer.onpointerover=()=>hovered=true;layer.onpointerout=()=>hovered=false;
  const space=canvas.parentElement;
  let suppress=false;
  space.onpointerdown=e=>{drag={x:e.clientX,y:e.clientY,yaw,pitch};suppress=false;target=null;};
  space.onpointermove=e=>{if(!drag)return;const dx=e.clientX-drag.x,dy=e.clientY-drag.y;if(Math.abs(dx)+Math.abs(dy)>6){suppress=true;space.setPointerCapture(e.pointerId);yaw=drag.yaw+dx*.008;pitch=drag.pitch+dy*.006;}};
  window.addEventListener("pointerup",()=>drag=null);space.onpointercancel=()=>drag=null;
  space.addEventListener("wheel",e=>{e.preventDefault();zoom=Math.max(.65,Math.min(1.35,zoom-e.deltaY*.001));},{passive:false});
  requestAnimationFrame(draw);
  return {
    reset(demo=false){nodes=[];layer.replaceChildren();preview=demo;zoom=1;target=null;bloom=false;score=0;},
    loading(on){loading=on;},
    update(i,view){
      const n=nodes[i];n.view=view;n.score=Number.isFinite(view.stanceScore)?view.stanceScore:null;
      if(n.score!==null)n.lon=n.score*2.45+.45*Math.sin(i*2.4);
      n.el.style.setProperty("--tint",n.score===null||Math.abs(n.score)<.3?"#81b9ff":n.score<0?"#ff987f":"#50dfbf");
      n.el.firstChild.textContent=view.label;n.el.querySelector("strong").textContent=view.preview;
    },
    add(view){const i=nodes.length,el=document.createElement("button"),s=Number.isFinite(view.stanceScore)?Math.max(-1,Math.min(1,view.stanceScore)):null;
      el.className="orbit-card";el.style.setProperty("--tint",s===null||Math.abs(s)<.3?"#81b9ff":s<0?"#ff987f":"#50dfbf");
      for(const [tag,value] of [["small",view.label],["strong",view.preview],["span",view.source.author||(view.source.retriever==="web"?"公开网页":"知乎来源")]]){const child=document.createElement(tag);child.textContent=value;el.append(child);}
      if(Number.isFinite(view.source.upvotes)){const votes=document.createElement("em");votes.textContent=" · "+view.source.upvotes+" 赞同";el.lastChild.append(votes);}
      el.disabled=preview;el.onclick=()=>{if(!suppress)select(i);};layer.append(el);
      nodes.push({el,view,score:s,born:performance.now(),lon:s===null?i*2.4:s*2.45+.45*Math.sin(i*2.4),lat:i===0?.15:Math.asin((i*.618%1)*1.8-.9)});
    },
    tune(value,panorama){score=value;bloom=panorama;return align();}
  };
}
