/* 3D Cosmic Perspective Sphere — Stance-mapped longitudes & interactive confidence focus */
export function atlas(canvas, layer, select) {
  const ctx = canvas.getContext("2d"), tau = Math.PI * 2;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let nodes = [], yaw = 0, pitch = .08, zoom = 1, target = null, drag = null, hovered = false;
  let preview = true, loading = false, paused = false, prior = 0;
  let accent = "#38bdf8";
  let focusActive = false;
  let focusScore = 0;

  const ribbon = Array.from({ length: 1500 }, (_, i) => {
    const t = i / 1500, scatter = Math.sin(i * 78.233) * Math.cos(i * 19.137);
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

  function tintFor(view) {
    if (view.accent) return view.accent;
    const s = Number.isFinite(view.stanceScore) ? view.stanceScore : null;
    if (s === null) return accent;
    return Math.abs(s) < .2 ? "#81b9ff" : s < 0 ? "#ff9282" : "#4ee0b8";
  }

  function stanceLon(view, i) {
    if (!preview && Number.isFinite(view.stanceScore)) {
      return view.stanceScore * 2.45 + .4 * Math.sin(i * 2.3);
    }
    return i * 2.399963;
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
      yaw += delta * (reduced ? 1 : .12);
      if (Math.abs(delta) < .004) {
        yaw = target;
        target = null;
      }
    } else if (!reduced && !paused && !focusActive && !hovered && !drag && !layer.contains(document.activeElement)) {
      yaw += dt * (loading ? .0006 : .00007);
    }

    const narrow = w < 760;
    const cx = w * (preview ? (narrow ? .56 : .76) : (narrow ? .5 : .57));
    const cy = h * (preview ? (narrow ? .18 : .47) : (narrow ? .53 : .42));
    const r = Math.max(1, Math.min(w * (preview ? .35 : (narrow ? .34 : .34)), h * (preview ? .33 : (narrow ? .21 : .26))) * zoom);

    for (let i = 1; i < 130; i++) {
      ctx.fillStyle = i % 7 ? "rgba(188,205,241,0.34)" : "#deecff";
      ctx.fillRect((i * .618034 % 1) * w, (i * i * .41421 % 1) * h, 1, 1);
    }
    const glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, r * .78);
    glow.addColorStop(0, "#e8ffff");
    glow.addColorStop(.09, accent);
    glow.addColorStop(.36, "rgba(82, 91, 213, 0.35)");
    glow.addColorStop(1, "transparent");
    ctx.fillStyle = glow; ctx.fillRect(cx - r, cy - r, 2 * r, 2 * r);

    for (let i = 0; i < 3; i++) {
      ctx.beginPath();
      ctx.strokeStyle = i === 0 ? accent + "66" : i === 1 ? "#a196e835" : "#75cbc238";
      ctx.setLineDash(i === 2 ? [2, 7] : []);
      ctx.ellipse(cx, cy, r * (1.16 + i * .08), r * (.33 + i * .1), -.42 + i * .43, 0, tau);
      ctx.stroke();
    }
    ctx.setLineDash([]);

    ctx.save(); ctx.translate(cx, cy + r * .78); ctx.scale(1, .31);
    for (const radius of [.78, .88, 1.12]) {
      ctx.strokeStyle = "rgba(192,175,248,0.36)"; ctx.beginPath(); ctx.arc(0, 0, r * radius, 0, tau); ctx.stroke();
    }
    ctx.beginPath();
    for (let i = 0; i < 96; i++) {
      const a = i * tau / 96, c = Math.cos(a), s = Math.sin(a), k = i % 8 === 0 ? 1.11 : 1.05;
      ctx.moveTo(r * c, r * s); ctx.lineTo(r * k * c, r * k * s);
    }
    ctx.stroke(); ctx.restore();

    for (const p of ribbon) {
      const a = p.angle + yaw, depth = Math.sin(a), k = p.radius * r;
      ctx.fillStyle = depth > .5 ? "rgba(255,232,226,0.75)" : depth > 0 ? "rgba(218,195,248,0.62)" : "rgba(166,144,240,0.35)";
      ctx.fillRect(cx + k * Math.cos(a), cy + p.height * r + .23 * k * depth, depth > 0 ? 1.5 : 1, 1.35);
    }

    let minDist = Infinity;
    if (focusActive && !preview) {
      for (const n of nodes) {
        if (Number.isFinite(n.score)) {
          const dist = Math.abs(n.score - focusScore);
          if (dist < minDist) minDist = dist;
        }
      }
    }
    const useFocus = focusActive && !preview && Number.isFinite(minDist);

    nodes.forEach(n => {
      const lon = n.lon + yaw;
      const x = Math.cos(n.lat) * Math.sin(lon);
      const z = Math.cos(n.lat) * Math.cos(lon);
      const y = Math.sin(n.lat) * Math.cos(pitch) - z * Math.sin(pitch);
      const depth = z * Math.cos(pitch) + Math.sin(n.lat) * Math.sin(pitch);
      const t = reduced ? 1 : Math.min(1, (now - n.born) / 420);
      const baseSize = .85 + .27 * depth;
      let scale = baseSize;
      let opacity = (.54 + .46 * ((depth + 1) / 2)) * Math.max(0, t);
      let zIdx = Math.round((depth + 1) * 40);

      if (useFocus) {
        const matched = Number.isFinite(n.score) && Math.abs(n.score - focusScore) <= minDist + .25;
        scale = matched ? baseSize * 1.15 : baseSize * .85;
        opacity = (matched ? 1 : .24) * Math.max(0, t);
        zIdx = matched ? zIdx + 120 : Math.round((depth + 1) * 20);
        n.el.classList.toggle("focused", matched);
        n.el.classList.toggle("dimmed", !matched);
      } else {
        n.el.classList.remove("focused", "dimmed");
      }

      n.el.style.left = cx + x * r * t + "px";
      n.el.style.top = cy - y * r * .8 * t + "px";
      n.el.style.transform =
        `translate(-50%,-50%) perspective(640px) rotateY(${(x * 42).toFixed(1)}deg) rotateX(${(-y * 22).toFixed(1)}deg) scale(${scale.toFixed(3)})`;
      n.el.style.opacity = opacity.toFixed(3);
      n.el.style.zIndex = String(zIdx);
    });
    requestAnimationFrame(draw);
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
    zoom = Math.max(.68, Math.min(1.35, zoom - e.deltaY * .001));
  }, { passive: false });
  requestAnimationFrame(draw);

  return {
    reset(demo = false, worldAccent = "#38bdf8") {
      nodes = []; layer.replaceChildren(); preview = demo; zoom = 1; target = null; accent = worldAccent;
      focusActive = false; focusScore = 0;
    },
    setAccent(color) { accent = color || "#38bdf8"; },
    loading(on) { loading = on; },
    setPaused(on) { paused = !!on; },
    tune(score, active = false) {
      const clamped = Number.isFinite(score) ? Math.max(-1, Math.min(1, score)) : 0;
      focusScore = clamped;
      focusActive = !!active;
      if (focusActive && !preview) {
        target = -clamped * 2.45;
      }
    },
    add(view) {
      const i = nodes.length;
      const el = document.createElement("button");
      el.className = "orbit-card";
      el.type = "button";
      el.style.setProperty("--tint", tintFor(view));
      for (const [tag, value] of [["small", view.label], ["strong", view.preview], ["span", ""]]) {
        const child = document.createElement(tag);
        child.textContent = value;
        el.append(child);
      }
      renderCardMeta(el, view);
      el.disabled = preview;
      const lat = Math.asin(Math.max(-.78, Math.min(.78, ((i * .618034) % 1) * 1.5 - .75)));
      const score = Number.isFinite(view.stanceScore) ? view.stanceScore : null;
      const node = { el, view, score, born: performance.now(), lon: stanceLon(view, i), lat };
      el.onclick = () => { if (!suppress) select(node.view); };
      layer.append(el);
      nodes.push(node);
    },
    update(i, view) {
      const n = nodes[i];
      if (!n) return;
      n.view = view;
      n.score = Number.isFinite(view.stanceScore) ? view.stanceScore : null;
      n.lon = stanceLon(view, i);
      n.el.style.setProperty("--tint", tintFor(view));
      n.el.firstChild.textContent = view.label;
      n.el.querySelector("strong").textContent = view.preview;
      renderCardMeta(n.el, view);
    },
    prune(keepIds) {
      const kept = [];
      for (const n of nodes) {
        if (keepIds.has(n.view.source?.id)) kept.push(n);
        else n.el.remove();
      }
      nodes = kept;
    }
  };
}
