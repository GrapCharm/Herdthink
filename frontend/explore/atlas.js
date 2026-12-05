export function atlas(canvas, layer, select) {
  const ctx = canvas.getContext("2d"), tau = Math.PI * 2;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let nodes = [], yaw = 0, pitch = .08, zoom = 1, target = null, drag = null, hovered = false;
  let preview = true, bloom = false, score = 0, loading = false, prior = 0;
  let expansion = 0;

  const ribbon = Array.from({ length: 1650 }, (_, i) => {
    const t = i / 1650, scatter = Math.sin(i * 78.233) * Math.cos(i * 19.137);
    return {
      angle: t * tau * 3.6 + scatter * .39,
      radius: .06 + t * .56 + scatter * .055,
      height: 1.45 * t - .82 + .045 * Math.sin(i * 8.17)
    };
  });

  function cleanBadge(val) {
    return typeof val === "string" && val.trim() && !/^https?:\/\//i.test(val.trim()) ? val.trim() : "";
  }

  function renderCardMeta(el, view) {
    const meta = el.querySelector("span");
    const author = view.source?.author || (view.source?.retriever === "web" ? "公开网页" : "知乎来源");
    meta.textContent = author;
    const extras = [];
    const badge = cleanBadge(view.source?.authorBadge);
    if (badge) extras.push(badge);
    if (Number.isFinite(view.source?.upvotes)) extras.push(view.source.upvotes + " 赞同");
    if (extras.length) {
      const em = document.createElement("em");
      em.textContent = " · " + extras.join(" · ");
      meta.append(em);
    }
  }

  function tintFor(s) {
    return s === null || Math.abs(s) < .28 ? "#81b9ff" : s < 0 ? "#ff987f" : "#50dfbf";
  }

  function draw(now) {
    const dt = Math.min(50, now - prior); prior = now;
    const w = canvas.clientWidth, h = canvas.clientHeight, d = Math.min(devicePixelRatio, 2);
    if (canvas.width !== Math.round(w * d) || canvas.height !== Math.round(h * d)) {
      canvas.width = Math.round(w * d);
      canvas.height = Math.round(h * d);
    }
    ctx.setTransform(d, 0, 0, d, 0, 0); ctx.clearRect(0, 0, w, h);
    if (target !== null) {
      const delta = Math.atan2(Math.sin(target - yaw), Math.cos(target - yaw));
      yaw += delta * (reduced ? 1 : .1);
      if (Math.abs(delta) < .005) target = null;
    } else if (!reduced && !hovered && !drag && !layer.contains(document.activeElement)) {
      yaw += dt * (loading ? .00055 : .000065);
    }
    expansion += (Number(bloom) - expansion) * (reduced ? 1 : Math.min(1, dt * .006));
    const narrow = w < 650;
    const cx = w * (preview ? (narrow ? .58 : .72) : .5);
    const cy = h * (preview ? (narrow ? .22 : .48) : .44);
    const r = Math.max(1, Math.min(w * (preview ? .38 : .35), h * (preview ? .35 : .28)) * zoom * (1 + expansion * .24));

    for (let i = 1; i < 140; i++) {
      ctx.fillStyle = i % 7 ? "#bccdf15c" : "#deecff";
      ctx.fillRect((i * .618034 % 1) * w, (i * i * .41421 % 1) * h, 1, 1);
    }
    const glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, r * .75);
    glow.addColorStop(0, "#e3ffff"); glow.addColorStop(.07, "#a3b9ff");
    glow.addColorStop(.3, "#525bd570"); glow.addColorStop(1, "transparent");
    ctx.fillStyle = glow; ctx.fillRect(cx - r, cy - r, 2 * r, 2 * r);

    for (let i = 0; i < 3; i++) {
      ctx.beginPath();
      ctx.strokeStyle = ["#79aeef62", "#a196e82f", "#75cbc238"][i];
      ctx.setLineDash(i === 2 ? [2, 7] : []);
      ctx.ellipse(cx, cy, r * (1.15 + i * .08), r * (.33 + i * .1), -.42 + i * .43, 0, tau);
      ctx.stroke();
    }
    ctx.setLineDash([]);

    ctx.save(); ctx.translate(cx, cy + r * .78); ctx.scale(1, .31);
    for (const radius of [.78, .88, 1.12]) {
      ctx.strokeStyle = "#c0aff868"; ctx.beginPath(); ctx.arc(0, 0, r * radius, 0, tau); ctx.stroke();
    }
    ctx.beginPath();
    for (let i = 0; i < 96; i++) {
      const a = i * tau / 96, c = Math.cos(a), s = Math.sin(a), k = i % 8 === 0 ? 1.11 : 1.05;
      ctx.moveTo(r * c, r * s); ctx.lineTo(r * k * c, r * k * s);
    }
    ctx.stroke(); ctx.restore();

    for (const p of ribbon) {
      const a = p.angle + yaw, depth = Math.sin(a), k = p.radius * r;
      ctx.fillStyle = depth > .5 ? "#ffe6dfcc" : depth > 0 ? "#e1c3f7aa" : "#a690f066";
      ctx.fillRect(cx + k * Math.cos(a), cy + p.height * r + .23 * k * depth, depth > 0 ? 1.6 : 1, 1.4);
    }

    const minDist = nearest();
    nodes.forEach(n => {
      const lon = n.lon + yaw;
      const x = Math.cos(n.lat) * Math.sin(lon);
      const z = Math.cos(n.lat) * Math.cos(lon);
      const y = Math.sin(n.lat) * Math.cos(pitch) - z * Math.sin(pitch);
      const depth = z * Math.cos(pitch) + Math.sin(n.lat) * Math.sin(pitch);
      const match = !preview && !bloom && n.score !== null && Math.abs(n.score - score) <= minDist + .28;
      const lit = preview || bloom || match || nodes.every(item => item.score === null);
      const t = reduced ? 1 : Math.min(1, (now - n.born) / 480);
      const size = (.84 + .28 * depth) * (match ? 1.12 : lit ? 1 : .86);
      n.el.style.left = cx + x * r * t + "px";
      n.el.style.top = cy - y * r * .82 * t + "px";
      n.el.style.transform =
        "translate(-50%,-50%) perspective(620px) rotateY(" + (x * 48) + "deg) rotateX(" + (-y * 24) + "deg) scale(" + size + ")";
      n.el.style.opacity = (lit ? (.8 + .2 * Math.max(0, depth)) : .34) * Math.max(0, t);
      n.el.style.zIndex = String(Math.round((depth + 1) * 30) + (match ? 60 : 0));
    });
    requestAnimationFrame(draw);
  }

  function nearest() {
    const scored = nodes.filter(n => n.score !== null);
    return scored.length ? Math.min(...scored.map(n => Math.abs(n.score - score))) : Infinity;
  }

  function align() {
    const minDist = nearest();
    const n = nodes.find(n => n.score !== null && Math.abs(n.score - score) === minDist);
    if (n && !bloom) target = -n.lon;
    return n?.view;
  }

  layer.onpointerover = () => hovered = true;
  layer.onpointerout = () => hovered = false;
  const space = canvas.parentElement;
  let suppress = false;
  space.onpointerdown = e => { drag = { x: e.clientX, y: e.clientY, yaw, pitch }; suppress = false; target = null; };
  space.onpointermove = e => {
    if (!drag) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (Math.abs(dx) + Math.abs(dy) > 6) {
      suppress = true;
      space.setPointerCapture(e.pointerId);
      yaw = drag.yaw + dx * .008;
      pitch = drag.pitch + dy * .006;
    }
  };
  window.addEventListener("pointerup", () => drag = null);
  space.onpointercancel = () => drag = null;
  space.addEventListener("wheel", e => {
    e.preventDefault();
    zoom = Math.max(.65, Math.min(1.35, zoom - e.deltaY * .001));
  }, { passive: false });
  requestAnimationFrame(draw);

  return {
    reset(demo = false) {
      nodes = []; layer.replaceChildren(); preview = demo; zoom = 1; target = null; bloom = false; score = 0;
    },
    loading(on) { loading = on; },
    update(i, view) {
      const n = nodes[i];
      if (!n) return;
      n.view = view;
      n.score = Number.isFinite(view.stanceScore) ? Math.max(-1, Math.min(1, view.stanceScore)) : null;
      if (n.score !== null) n.lon = n.score * 2.5 + .42 * Math.sin(i * 2.4);
      n.el.style.setProperty("--tint", tintFor(n.score));
      n.el.firstChild.textContent = view.label;
      n.el.querySelector("strong").textContent = view.preview;
      renderCardMeta(n.el, view);
    },
    add(view) {
      const i = nodes.length;
      const el = document.createElement("button");
      const s = Number.isFinite(view.stanceScore) ? Math.max(-1, Math.min(1, view.stanceScore)) : null;
      el.className = "orbit-card";
      el.type = "button";
      el.style.setProperty("--tint", tintFor(s));
      for (const [tag, value] of [["small", view.label], ["strong", view.preview], ["span", ""]]) {
        const child = document.createElement(tag);
        child.textContent = value;
        el.append(child);
      }
      renderCardMeta(el, view);
      el.disabled = preview;
      const node = {
        el, view, score: s, born: performance.now(),
        lon: s === null ? i * 2.35 : s * 2.5 + .42 * Math.sin(i * 2.4),
        lat: i === 0 ? .14 : Math.asin(((i * .618034) % 1) * 1.6 - .8)
      };
      el.onclick = () => { if (!suppress) select(node.view); };
      layer.append(el);
      nodes.push(node);
    },
    prune(keepIds) {
      const kept = [];
      for (const n of nodes) {
        if (keepIds.has(n.view.source?.id)) {
          kept.push(n);
        } else {
          n.el.remove();
        }
      }
      nodes = kept;
    },
    focusView(view) {
      const n = nodes.find(item => item.view.source?.id === view?.source?.id);
      if (n) target = -n.lon;
    },
    tune(value, panorama) {
      score = value; bloom = panorama; return align();
    }
  };
}
