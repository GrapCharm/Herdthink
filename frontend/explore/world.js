// Herdthink V2 — My Info World Interactive Force-Directed Knowledge Graph
import { assignAstronomyStyles, astronomyBody, astronomyImage, astronomyReference, drawAstronomyNode } from "./world-astronomy.js?v=celestial-names";

const $ = id => document.getElementById(id);

const KIND_META = {
  value: { label: "核心价值观", badgeClass: "kind-value" },
  belief: { label: "认同观点", badgeClass: "kind-belief" },
  topic: { label: "关注议题", badgeClass: "kind-topic" },
};
const nodeLabelFont = '620 13px Inter, "PingFang SC", "Microsoft YaHei", sans-serif';

const RELATION_META = {
  supports: { label: "支持", color: "#e4bf77", bg: "rgba(44, 34, 22, 0.94)", text: "#fae1a5", dashed: false },
  refutes: { label: "推翻", color: "#ef8a88", bg: "rgba(70, 27, 35, 0.94)", text: "#fecaca", dashed: true },
  relates_to: { label: "关联", color: "#9fadc9", bg: "rgba(21, 29, 47, 0.92)", text: "#e0e6f0", dashed: false },
};

const reducedMotionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");

// --- Cross-Document ViewTransition AbortError Guard ---
window.addEventListener("pagereveal", e => {
  e.viewTransition?.ready?.catch(() => {});
  e.viewTransition?.finished?.catch(() => {});
});
window.addEventListener("pageswap", e => {
  e.viewTransition?.ready?.catch(() => {});
  e.viewTransition?.finished?.catch(() => {});
});
window.addEventListener("unhandledrejection", e => {
  const reason = e.reason;
  if (
    reason?.name === "AbortError" &&
    typeof reason?.message === "string" &&
    reason.message.includes("Transition was skipped")
  ) {
    e.preventDefault();
  }
});

// --- Modern Web Guidance Top-Layer Dialog Exit Fallback ---
let supportsDisplayTransition;
function canTransitionDisplay() {
  if (supportsDisplayTransition !== undefined) return supportsDisplayTransition;
  if (!window.CSS?.supports?.("transition-behavior", "allow-discrete") || !document.body) {
    return false;
  }
  const probe = document.createElement("div");
  probe.style.cssText = "transition: display 1s allow-discrete !important; display: block;";
  document.body.appendChild(probe);
  getComputedStyle(probe).display;
  probe.style.display = "none";
  supportsDisplayTransition = getComputedStyle(probe).display === "block";
  probe.remove();
  return supportsDisplayTransition;
}

function supportsTopLayerExit() {
  return Boolean(window.CSS?.supports?.("overlay", "auto") && canTransitionDisplay());
}

async function closeTopLayer(dialog) {
  if (!dialog.open) return;
  if (!supportsTopLayerExit()) {
    dialog.setAttribute("data-closing", "");
    const animations = dialog.getAnimations({ subtree: true });
    if (animations.length > 0) {
      await Promise.race([
        Promise.allSettled(animations.map(a => a.finished)),
        new Promise(r => setTimeout(r, 600)),
      ]);
    }
    if (!dialog.hasAttribute("data-closing")) return;
    dialog.removeAttribute("data-closing");
  }
  dialog.close();
}

// --- Application State ---
let worldState = null;
let selectedNodeId = null;
let motionPaused = false;
let toastTimer = null;
let instructBusy = false;

// --- Toast & Status Helpers ---
function showToast(text, isError = false) {
  clearTimeout(toastTimer);
  const el = $("toast");
  el.textContent = text;
  el.classList.toggle("is-error", isError);
  el.hidden = false;
  toastTimer = setTimeout(() => { el.hidden = true; }, 4500);
}

function setCabinStatus(text = "", isError = false) {
  const el = $("cabinStatus");
  if (!text) {
    el.hidden = true;
    el.textContent = "";
    el.classList.remove("is-error");
    return;
  }
  el.textContent = text;
  el.classList.toggle("is-error", isError);
  el.hidden = false;
}

function safeHttpUrl(url) {
  if (typeof url !== "string") return "";
  const trimmed = url.trim();
  return /^https?:\/\//i.test(trimmed) ? trimmed : "";
}

// --- Force-Directed Knowledge Graph Canvas Engine ---
function createGraphCanvas(canvas, { onSelectNode, onDeselect }) {
  const ctx = canvas.getContext("2d");
  const stars = Array.from({ length: 84 }, (_, i) => {
    const s = Math.sin(i * 12.9898) * 43758.5453;
    const f1 = s - Math.floor(s);
    const s2 = Math.sin((i + 37) * 78.233) * 43758.5453;
    const f2 = s2 - Math.floor(s2);
    const s3 = Math.sin((i + 91) * 39.425) * 43758.5453;
    const f3 = s3 - Math.floor(s3);
    return { u: f1, v: f2, r: 0.7 + f3 * 1.4, phase: f1 * Math.PI * 2 };
  });

  let width = window.innerWidth;
  let height = window.innerHeight;
  let dpr = Math.min(window.devicePixelRatio || 1, 2);

  const cam = { x: 0, y: 0, zoom: 1, targetX: 0, targetY: 0, targetZoom: 1 };
  let nodes = [];
  let edges = [];
  let nodeById = new Map();
  let pulseMap = new Map(); // nodeId -> { startedAt, color, persistentUntil }
  let hoverId = null;
  let activeSelectedId = null;
  let alpha = 0;
  let motionTime = 0;
  let lastFrameTime = null;

  // Pointer interaction state
  let pointerId = null;
  let dragNode = null;
  let isPanning = false;
  let downScreen = { x: 0, y: 0 };
  let lastScreen = { x: 0, y: 0 };
  let pointerMoved = false;

  let cachedViewport = { cx: width * 0.5, cy: height * 0.44, availW: width - 80, availH: height * 0.55 };

  function measureViewport() {
    const headerRect = document.querySelector(".world-header")?.getBoundingClientRect();
    const cabinRect = $("nlCabin")?.getBoundingClientRect();
    const topSafe = Math.max(72, (headerRect?.bottom || 72) + 14);
    const bottomSafe = cabinRect && cabinRect.top > topSafe + 120
      ? cabinRect.top - 14
      : height - 150;
    const availH = Math.max(180, bottomSafe - topSafe);
    const sidePad = width > 960 ? 52 : 24;
    const availW = Math.max(240, width - sidePad * 2);
    cachedViewport = {
      cx: width * 0.5,
      cy: topSafe + availH * 0.5,
      availW,
      availH,
    };
    return cachedViewport;
  }

  function clearHover() {
    hoverId = null;
    canvas.classList.remove("is-pointer");
  }

  function stageCenter() {
    return { cx: cachedViewport.cx, cy: cachedViewport.cy };
  }

  function worldToScreen(wx, wy) {
    const { cx, cy } = stageCenter();
    return {
      x: cx + (wx + cam.x) * cam.zoom,
      y: cy + (wy + cam.y) * cam.zoom,
    };
  }

  function screenToWorld(sx, sy) {
    const { cx, cy } = stageCenter();
    return {
      x: (sx - cx) / cam.zoom - cam.x,
      y: (sy - cy) / cam.zoom - cam.y,
    };
  }

  function nodeRadius(n) {
    return astronomyBody(n.kind).radius;
  }

  function resize() {
    const rect = canvas.getBoundingClientRect();
    width = Math.max(300, rect.width || window.innerWidth);
    height = Math.max(300, rect.height || window.innerHeight);
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    measureViewport();
    draw(performance.now());
  }

  function fitToView(immediate = false) {
    const { availW, availH } = measureViewport();
    if (!nodes.length) {
      cam.targetX = 0;
      cam.targetY = 0;
      cam.targetZoom = 1;
      if (immediate) {
        cam.x = 0;
        cam.y = 0;
        cam.zoom = 1;
      }
      return;
    }
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    ctx.save();
    ctx.font = nodeLabelFont;
    for (const n of nodes) {
      const pad = Math.max(n.radius + 18, ctx.measureText(n.label || "").width / 2 + 20);
      minX = Math.min(minX, n.x - pad);
      maxX = Math.max(maxX, n.x + pad);
      minY = Math.min(minY, n.y - n.radius - 18);
      maxY = Math.max(maxY, n.y + astronomyBody(n.kind).labelBelow + 41);
    }
    ctx.restore();
    const spanX = Math.max(240, maxX - minX);
    const spanY = Math.max(220, maxY - minY);
    const targetZoom = Math.max(0.42, Math.min(1.10, Math.min(availW / spanX, availH / spanY)));
    cam.targetX = -(minX + maxX) * 0.5;
    cam.targetY = -(minY + maxY) * 0.5;
    cam.targetZoom = targetZoom;
    if (immediate || motionPaused || reducedMotionQuery.matches) {
      cam.x = cam.targetX;
      cam.y = cam.targetY;
      cam.zoom = cam.targetZoom;
    }
  }

  function stepPhysics(forceRun = false) {
    if (!nodes.length) return;
    if (!forceRun && motionPaused && !dragNode) return;
    if (!forceRun && alpha < 0.002 && !dragNode) return;

    const nCount = nodes.length;
    const fx = new Float64Array(nCount);
    const fy = new Float64Array(nCount);

    // 1. Pairwise repulsion + label-aware collision avoidance (with widescreen X spread)
    const isWide = cachedViewport.availW > cachedViewport.availH * 1.35;
    const aspectX = isWide ? 1.34 : 1.0;
    const repel = 23500;
    for (let i = 0; i < nCount; i++) {
      const a = nodes[i];
      for (let j = i + 1; j < nCount; j++) {
        const b = nodes[j];
        let dx = b.x - a.x;
        let dy = b.y - a.y;
        let distSq = dx * dx + dy * dy;
        if (distSq < 1) {
          dx = Math.cos(i + j + 0.5) * 2;
          dy = Math.sin(i + j + 0.5) * 2;
          distSq = dx * dx + dy * dy;
        }
        const dist = Math.sqrt(distSq);
        const ux = dx / dist;
        const uy = dy / dist;

        let f = repel / (distSq + 460);
        const minDist = a.radius + b.radius + 96;
        if (dist < minDist) {
          f += (minDist - dist) * 0.27;
        }
        // Extra horizontal clearance so pill labels beneath nodes never overlap
        const absDx = Math.abs(dx);
        const absDy = Math.abs(dy);
        if (absDy < 78 && absDx < 156) {
          const pushX = (156 - absDx) * 0.085;
          const signX = dx >= 0 ? 1 : -1;
          fx[i] -= signX * pushX;
          fx[j] += signX * pushX;
        }
        fx[i] -= ux * f * (isWide ? 1.12 : 1.0);
        fy[i] -= uy * f;
        fx[j] += ux * f * (isWide ? 1.12 : 1.0);
        fy[j] += uy * f;
      }
    }

    // 2. Spring edges
    const indexById = new Map(nodes.map((n, idx) => [n.id, idx]));
    for (const e of edges) {
      const si = indexById.get(e.source);
      const ti = indexById.get(e.target);
      if (si === undefined || ti === undefined) continue;
      const a = nodes[si];
      const b = nodes[ti];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const dist = Math.hypot(dx, dy) || 1;
      const targetLen = e.relation === "refutes" ? 230 : (e.relation === "supports" ? 195 : 210);
      const spring = (dist - targetLen) * 0.023;
      const ux = dx / dist;
      const uy = dy / dist;
      fx[si] += ux * spring;
      fy[si] += uy * spring;
      fx[ti] -= ux * spring;
      fy[ti] -= uy * spring;
    }

    // 3. Center gravity + soft elliptical radial tiering (spreads wider on widescreen)
    for (let i = 0; i < nCount; i++) {
      const n = nodes[i];
      const normX = n.x / aspectX;
      const normY = n.y;
      const ellipDist = Math.hypot(normX, normY) || 1;
      const preferredR = n.status === "refuted"
        ? 195
        : (n.kind === "value" ? 96 : (n.kind === "belief" ? 175 : 235));
      const radialDelta = preferredR - ellipDist;
      const gravX = isWide ? 0.011 : 0.014;
      const gravY = isWide ? 0.020 : 0.014;
      fx[i] += -n.x * gravX + (normX / ellipDist) * radialDelta * 0.008 * aspectX;
      fy[i] += -n.y * gravY + (normY / ellipDist) * radialDelta * 0.008;
    }

    // 4. Integrate with damping
    const stepScale = forceRun ? 0.9 : Math.max(0.25, Math.min(1, alpha + 0.18));
    for (let i = 0; i < nCount; i++) {
      const n = nodes[i];
      if (dragNode && dragNode.id === n.id) {
        n.vx = 0;
        n.vy = 0;
        continue;
      }
      n.vx = (n.vx + fx[i] * stepScale) * 0.84;
      n.vy = (n.vy + fy[i] * stepScale) * 0.84;
      const speed = Math.hypot(n.vx, n.vy);
      const maxSpeed = 14;
      if (speed > maxSpeed) {
        n.vx = (n.vx / speed) * maxSpeed;
        n.vy = (n.vy / speed) * maxSpeed;
      }
      n.x += n.vx;
      n.y += n.vy;
    }

    if (!forceRun) {
      alpha *= dragNode ? 0.992 : 0.978;
    }
  }

  function setData(rawNodes, rawEdges, affectedIds = []) {
    clearHover();
    measureViewport();
    const prevById = new Map(nodes.map(n => [n.id, n]));
    const isInitial = prevById.size === 0;
    const now = performance.now();
    const isWide = cachedViewport.availW > cachedViewport.availH * 1.35;
    const aspectX = isWide ? 1.34 : 1.0;

    // Pre-index incoming/outgoing connections so brand-new nodes spawn next to related nodes
    const neighborHint = new Map();
    for (const e of rawEdges || []) {
      if (prevById.has(e.target) && !prevById.has(e.source)) {
        neighborHint.set(e.source, prevById.get(e.target));
      } else if (prevById.has(e.source) && !prevById.has(e.target)) {
        neighborHint.set(e.target, prevById.get(e.source));
      }
    }

    const goldenAngle = 2.399963229728653;
    nodes = (rawNodes || []).map((raw, idx) => {
      const existing = prevById.get(raw.id);
      const r = nodeRadius(raw);
      if (existing) {
        return {
          ...raw,
          x: existing.x,
          y: existing.y,
          vx: existing.vx * 0.4,
          vy: existing.vy * 0.4,
          radius: r,
        };
      }
      let x, y;
      const anchor = neighborHint.get(raw.id);
      if (anchor && !isInitial) {
        const angle = Math.atan2(anchor.y, anchor.x) + ((idx % 2 === 0 ? 1 : -1) * 0.62);
        x = anchor.x + Math.cos(angle) * 165 * aspectX;
        y = anchor.y + Math.sin(angle) * 130;
      } else {
        const tierR = raw.kind === "value" ? 110 : (raw.kind === "belief" ? 185 : 245);
        const angle = idx * goldenAngle - Math.PI * 0.35;
        x = Math.cos(angle) * tierR * aspectX;
        y = Math.sin(angle) * tierR * 0.78;
      }
      return { ...raw, x, y, vx: 0, vy: 0, radius: r };
    });

    nodeById = new Map(nodes.map(n => [n.id, n]));
    edges = (rawEdges || []).filter(e => nodeById.has(e.source) && nodeById.has(e.target));

    // Register pulse animations on affected nodes
    if (affectedIds.length) {
      pulseMap.clear();
      for (const id of affectedIds) {
        const n = nodeById.get(id);
        if (!n) continue;
        pulseMap.set(id, {
          startedAt: now,
          color: n.status === "refuted" ? "#f87171" : "#34d399",
          until: now + 6200,
        });
      }
    }

    // Pre-settle cleanly so initial, mutated, and reduced-motion layouts separate cleanly
    const preTicks = reducedMotionQuery.matches || motionPaused ? 120 : (isInitial ? 55 : 40);
    for (let t = 0; t < preTicks; t++) stepPhysics(true);

    alpha = reducedMotionQuery.matches || motionPaused ? 0 : 0.9;
    fitToView(isInitial);
  }

  function setSelected(id) {
    activeSelectedId = id;
  }

  function zoomBy(factor, anchorScreen = null) {
    const nextZoom = Math.max(0.45, Math.min(2.25, cam.targetZoom * factor));
    if (anchorScreen) {
      const before = screenToWorld(anchorScreen.x, anchorScreen.y);
      cam.zoom = nextZoom;
      cam.targetZoom = nextZoom;
      const { cx, cy } = stageCenter();
      cam.x = (anchorScreen.x - cx) / cam.zoom - before.x;
      cam.y = (anchorScreen.y - cy) / cam.zoom - before.y;
      cam.targetX = cam.x;
      cam.targetY = cam.y;
    } else {
      cam.targetZoom = nextZoom;
      if (motionPaused || reducedMotionQuery.matches) cam.zoom = nextZoom;
    }
  }

  function hitTestNode(sx, sy) {
    const w = screenToWorld(sx, sy);
    for (let i = nodes.length - 1; i >= 0; i--) {
      const n = nodes[i];
      const body = astronomyBody(n.kind);
      const dx = (w.x - n.x) / Math.max(body.width / 2 + 7, 16 / cam.zoom);
      const dy = (w.y - n.y) / Math.max(body.height / 2 + 7, 16 / cam.zoom);
      if (dx * dx + dy * dy <= 1) return n;
    }
    return null;
  }

  function currentLabelFont() {
    return nodeLabelFont.replace("13px", `${Math.max(13, 10.5 / cam.zoom)}px`);
  }

  function labelHeight() {
    return Math.max(24, 17 / cam.zoom);
  }

  function connectedTo(targetId) {
    const connectedNodes = new Set([targetId]);
    const connectedEdges = new Set();
    for (const e of edges) {
      if (e.source === targetId || e.target === targetId) {
        connectedNodes.add(e.source);
        connectedNodes.add(e.target);
        connectedEdges.add(e.id);
      }
    }
    return { connectedNodes, connectedEdges };
  }

  function drawRoundedRect(x, y, w, h, r) {
    const rad = Math.min(r, w * 0.5, h * 0.5);
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.arcTo(x + w, y, x + w, y + h, rad);
    ctx.arcTo(x + w, y + h, x, y + h, rad);
    ctx.arcTo(x, y + h, x, y, rad);
    ctx.arcTo(x, y, x + w, y, rad);
    ctx.closePath();
  }

  function edgeRadius(node, angle) {
    const { width, height } = astronomyBody(node.kind);
    return .5 / Math.hypot(Math.cos(angle) / width, Math.sin(angle) / height);
  }

  function draw(now) {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    const animate = !motionPaused && !reducedMotionQuery.matches;
    if (animate && lastFrameTime !== null) {
      motionTime += Math.max(0, Math.min(now - lastFrameTime, 48));
    }
    lastFrameTime = now;

    // 1. Subtle deep-space ambient stars
    for (const st of stars) {
      const drift = motionTime * st.r * .0024;
      const px = ((st.u * width + cam.x * 0.06 + drift) % width + width) % width;
      const py = ((st.v * height + cam.y * 0.06 - drift * .31) % height + height) % height;
      const twinkle = 0.22 + 0.24 * (0.5 + 0.5 * Math.sin(motionTime * 0.0014 + st.phase));
      ctx.fillStyle = `rgba(198, 224, 255, ${twinkle.toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(px, py, st.r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Smooth camera interpolation
    if (animate) {
      cam.x += (cam.targetX - cam.x) * 0.14;
      cam.y += (cam.targetY - cam.y) * 0.14;
      cam.zoom += (cam.targetZoom - cam.zoom) * 0.14;
    }

    const { cx, cy } = stageCenter();
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(cam.zoom, cam.zoom);
    ctx.translate(cam.x, cam.y);

    // 2. Subtle cosmic orbital guide rings
    ctx.save();
    ctx.strokeStyle = "rgba(126, 174, 228, 0.075)";
    ctx.lineWidth = 1 / cam.zoom;
    ctx.setLineDash([4, 8]);
    for (const ringR of [125, 235, 345]) {
      ctx.beginPath();
      ctx.arc(0, 0, ringR, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();

    const focusSubgraph = hoverId ? connectedTo(hoverId) : null;

    // Pre-detect bidirectional pairs to give clean curve separation
    const pairKeySet = new Set(edges.map(e => `${e.source}->${e.target}`));

    // 3. Draw Edges + Directional Arrows + Chinese Micro-Labels
    for (const e of edges) {
      const src = nodeById.get(e.source);
      const dst = nodeById.get(e.target);
      if (!src || !dst) continue;

      const meta = RELATION_META[e.relation] || RELATION_META.relates_to;
      const isHighlighted = !focusSubgraph || focusSubgraph.connectedEdges.has(e.id);
      const edgeAlpha = focusSubgraph ? (isHighlighted ? .9 : .14) : .52;

      const dx = dst.x - src.x;
      const dy = dst.y - src.y;
      const dist = Math.hypot(dx, dy) || 1;
      const nx = -dy / dist;
      const ny = dx / dist;
      const hasReverse = pairKeySet.has(`${e.target}->${e.source}`);
      const curveOffset = hasReverse ? 39 : 21;

      const midX = (src.x + dst.x) * 0.5 + nx * curveOffset;
      const midY = (src.y + dst.y) * 0.5 + ny * curveOffset;

      // Trim start and end to stop cleanly at node outer boundary
      const startAngle = Math.atan2(midY - src.y, midX - src.x);
      const endAngle = Math.atan2(dst.y - midY, dst.x - midX);
      const startRadius = edgeRadius(src, startAngle) + 5;
      const endRadius = edgeRadius(dst, endAngle) + 11;
      const sx = src.x + Math.cos(startAngle) * startRadius;
      const sy = src.y + Math.sin(startAngle) * startRadius;
      const ex = dst.x - Math.cos(endAngle) * endRadius;
      const ey = dst.y - Math.sin(endAngle) * endRadius;

      ctx.save();
      ctx.globalAlpha = edgeAlpha;
      ctx.strokeStyle = meta.color;
      ctx.lineWidth = focusSubgraph && isHighlighted ? 1.8 : 1.05;
      if (meta.dashed) {
        ctx.setLineDash([7, 5]);
        if (animate) ctx.lineDashOffset = -(now * 0.018) % 24;
      }
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.quadraticCurveTo(midX, midY, ex, ey);
      ctx.stroke();

      // Arrowhead
      ctx.setLineDash([]);
      const arrowLen = e.relation === "refutes" ? 10 : 8.5;
      ctx.fillStyle = meta.color;
      ctx.beginPath();
      ctx.moveTo(ex, ey);
      ctx.lineTo(
        ex - arrowLen * Math.cos(endAngle - 0.42),
        ey - arrowLen * Math.sin(endAngle - 0.42)
      );
      ctx.lineTo(
        ex - arrowLen * Math.cos(endAngle + 0.42),
        ey - arrowLen * Math.sin(endAngle + 0.42)
      );
      ctx.closePath();
      ctx.fill();

      // Micro-label pill at Bezier midpoint (t = 0.5)
      const lx = 0.25 * sx + 0.5 * midX + 0.25 * ex;
      const ly = 0.25 * sy + 0.5 * midY + 0.25 * ey;
      ctx.font = '600 10.5px Inter, "PingFang SC", "Microsoft YaHei", sans-serif';
      const labelText = meta.label;
      const tw = ctx.measureText(labelText).width;
      const pw = tw + 12;
      const ph = 18;
      drawRoundedRect(lx - pw * 0.5, ly - ph * 0.5, pw, ph, 9);
      ctx.fillStyle = meta.bg;
      ctx.fill();
      ctx.strokeStyle = e.relation === "refutes" ? "rgba(248, 113, 113, 0.72)" : "rgba(135, 168, 212, 0.3)";
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = meta.text;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(labelText, lx, ly + 0.5);
      ctx.restore();
    }

    // 4. Draw celestial bodies and their labels.
    for (const n of nodes) {
      const isHighlighted = !focusSubgraph || focusSubgraph.connectedNodes.has(n.id);
      const isHovered = hoverId === n.id;
      const isSelected = activeSelectedId === n.id;
      const isRefuted = n.status === "refuted";
      const r = n.radius;

      ctx.save();
      ctx.globalAlpha = isHighlighted ? 1 : 0.22;

      // Mutation Pulse Rings on affectedNodeIds
      const pulse = pulseMap.get(n.id);
      if (pulse && now < pulse.until) {
        if (animate) {
          for (let wave = 0; wave < 2; wave++) {
            const elapsed = (now - pulse.startedAt + wave * 900) % 1800;
            const p = elapsed / 1800;
            const eased = 1 - Math.pow(1 - p, 2);
            const ringR = r + 5 + eased * 44;
            ctx.save();
            ctx.beginPath();
            ctx.arc(n.x, n.y, ringR, 0, Math.PI * 2);
            ctx.strokeStyle = pulse.color;
            ctx.globalAlpha = (1 - p) * 0.72;
            ctx.lineWidth = 2.4 * (1 - p * 0.5);
            ctx.stroke();
            ctx.restore();
          }
        } else {
          // Reduced motion / paused fallback: static highlight halo
          ctx.save();
          ctx.beginPath();
          ctx.arc(n.x, n.y, r + 11, 0, Math.PI * 2);
          ctx.strokeStyle = pulse.color;
          ctx.lineWidth = 2;
          ctx.setLineDash([4, 3]);
          ctx.stroke();
          ctx.restore();
        }
      }

      const body = astronomyBody(n.kind);
      drawAstronomyNode(ctx, n, motionTime, isSelected || isHovered);
      ctx.strokeStyle = isSelected || isHovered ? body.color : "#8295a760";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(n.x, n.y + body.labelBelow - 5);
      ctx.lineTo(n.x, n.y + body.labelBelow + 6);
      ctx.stroke();

      // Node Label Pill beneath node
      const label = n.label || "";
      ctx.font = currentLabelFont();
      const tw = ctx.measureText(label).width;
      const pillW = tw + 18;
      const pillH = labelHeight();
      const pillX = n.x - pillW * 0.5;
      const pillY = n.y + body.labelBelow + 6;

      drawRoundedRect(pillX, pillY, pillW, pillH, 4);
      ctx.fillStyle = isRefuted ? "rgba(38, 12, 18, 0.9)" : "rgba(9, 14, 23, 0.94)";
      ctx.fill();
      ctx.strokeStyle = isRefuted
        ? "rgba(248, 113, 113, 0.55)"
        : isSelected || isHovered
          ? body.color
          : "rgba(135, 168, 212, 0.34)";
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.fillStyle = isRefuted ? "#fca5a5" : body.color;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      const textY = pillY + pillH * 0.5 + 0.5;
      ctx.fillText(label, n.x, textY);

      // Subtle strikethrough for refuted nodes
      if (isRefuted) {
        ctx.strokeStyle = "#f87171";
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(n.x - tw * 0.5 - 2, textY);
        ctx.lineTo(n.x + tw * 0.5 + 2, textY);
        ctx.stroke();
      }

      ctx.restore();
    }

    ctx.restore();
  }

  // Main Animation Loop
  let rafId = 0;
  function tick(now) {
    stepPhysics(false);
    draw(now);
    rafId = requestAnimationFrame(tick);
  }
  rafId = requestAnimationFrame(tick);

  // Pointer Events (drag node, pan canvas, click to inspect, hover highlight)
  canvas.addEventListener("pointerdown", e => {
    if (e.button !== 0 && e.pointerType === "mouse") return;
    canvas.setPointerCapture(e.pointerId);
    pointerId = e.pointerId;
    const rect = canvas.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    downScreen = { x: sx, y: sy };
    lastScreen = { x: sx, y: sy };
    pointerMoved = false;

    const hit = hitTestNode(sx, sy);
    if (hit) {
      dragNode = hit;
      isPanning = false;
      canvas.classList.add("is-grabbing");
    } else {
      dragNode = null;
      isPanning = true;
      canvas.classList.add("is-grabbing");
    }
  });

  canvas.addEventListener("pointermove", e => {
    const rect = canvas.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;

    if (pointerId === e.pointerId) {
      const totalMove = Math.hypot(sx - downScreen.x, sy - downScreen.y);
      if (totalMove > 5) pointerMoved = true;

      if (dragNode && pointerMoved) {
        const w = screenToWorld(sx, sy);
        dragNode.x = w.x;
        dragNode.y = w.y;
        dragNode.vx = 0;
        dragNode.vy = 0;
        alpha = Math.max(alpha, 0.35);
      } else if (isPanning && pointerMoved) {
        const dx = (sx - lastScreen.x) / cam.zoom;
        const dy = (sy - lastScreen.y) / cam.zoom;
        cam.x += dx;
        cam.y += dy;
        cam.targetX = cam.x;
        cam.targetY = cam.y;
      }
      lastScreen = { x: sx, y: sy };
      return;
    }

    // Hover state
    const hit = hitTestNode(sx, sy);
    hoverId = hit ? hit.id : null;
    canvas.classList.toggle("is-pointer", Boolean(hit));
  });

  function endPointer(e) {
    if (pointerId !== e.pointerId) return;
    canvas.releasePointerCapture?.(e.pointerId);
    canvas.classList.remove("is-grabbing");

    if (!pointerMoved) {
      if (dragNode) {
        onSelectNode(dragNode.id);
      } else {
        onDeselect();
      }
    }
    pointerId = null;
    dragNode = null;
    isPanning = false;
  }

  canvas.addEventListener("pointerup", endPointer);
  canvas.addEventListener("pointercancel", endPointer);
  canvas.addEventListener("pointerleave", () => {
    if (pointerId === null) {
      clearHover();
    }
  });

  // Clear stale hover whenever the user interacts with any overlay DOM element
  document.addEventListener("pointerdown", e => {
    if (e.target !== canvas) clearHover();
  });

  // Wheel Zoom around cursor
  canvas.addEventListener("wheel", e => {
    e.preventDefault();
    const rect = canvas.getBoundingClientRect();
    const factor = e.deltaY < 0 ? 1.12 : 0.89;
    zoomBy(factor, { x: e.clientX - rect.left, y: e.clientY - rect.top });
  }, { passive: false });

  window.addEventListener("resize", resize);
  resize();

  return {
    setData,
    setSelected,
    clearHover,
    fitToView,
    zoomIn: () => zoomBy(1.2),
    zoomOut: () => zoomBy(0.84),
    destroy: () => cancelAnimationFrame(rafId),
  };
}

// --- Instantiate Canvas ---
const graph = createGraphCanvas($("graphCanvas"), {
  onSelectNode: nodeId => openInspector(nodeId),
  onDeselect: () => {
    closeInspector();
    closeResetMenu();
  },
});

// --- Header Persona Badge & Graph Sync ---
function renderHeader(world, highlight = false) {
  const p = world.profile;
  $("personaTitle").textContent = p.personaTitle || "我的信息世界";
  $("personaVersion").textContent = `V${p.version || 1}`;
  $("graphCounts").textContent = `${world.nodes.length} 节点 · ${world.edges.length} 连边`;
  $("personaSummary").textContent = p.personaSummary || "";
  $("personaSummary").title = p.personaSummary || "";

  if (highlight) {
    const badge = $("personaBadge");
    badge.classList.add("is-updated");
    setTimeout(() => badge.classList.remove("is-updated"), 1600);
  }
}

function applyWorldState(world, affectedIds = [], highlightHeader = false) {
  worldState = world;
  assignAstronomyStyles(world.nodes);
  renderHeader(world, highlightHeader);
  $("emptyState").hidden = world.nodes.length > 0;
  graph.setData(world.nodes, world.edges, affectedIds);

  if (selectedNodeId) {
    const stillExists = world.nodes.some(n => n.id === selectedNodeId);
    if (stillExists) {
      openInspector(selectedNodeId);
    } else {
      closeInspector();
    }
  }
}

// --- Right Floating Node Inspector ---
function formatWeight(w) {
  const num = Number(w) || 0;
  return (num >= 0 ? "+" : "") + num.toFixed(2);
}

function openInspector(nodeId) {
  if (!worldState) return;
  const node = worldState.nodes.find(n => n.id === nodeId);
  if (!node) return;

  selectedNodeId = node.id;
  graph.setSelected(node.id);

  const kindInfo = KIND_META[node.kind] || KIND_META.topic;
  const isRefuted = node.status === "refuted";

  const kindEl = $("inspKind");
  kindEl.className = `insp-badge ${kindInfo.badgeClass}`;
  kindEl.textContent = kindInfo.label;
  $("inspPlanet").src = astronomyImage(node);
  $("inspPlanet").classList.toggle("is-refuted", isRefuted);
  $("inspBodyReference").textContent = astronomyReference(node);

  const statusEl = $("inspStatus");
  statusEl.className = `insp-badge ${isRefuted ? "status-refuted" : "status-active"}`;
  statusEl.textContent = isRefuted ? "✕ 已推翻" : "✓ 当前认同";

  const titleEl = $("inspLabel");
  titleEl.textContent = node.label;
  titleEl.classList.toggle("is-refuted", isRefuted);

  const quote = (node.quote || "").trim();
  const author = (node.author || "").trim();
  const url = safeHttpUrl(node.url);
  if (quote || author || url) {
    $("inspQuoteBlock").hidden = false;
    $("inspEmptyQuote").hidden = true;
    $("inspQuote").textContent = quote || "（无摘要原话，可点击原链接查阅）";
    $("inspQuote").hidden = !quote;
    $("inspAuthor").textContent = author ? `来源：${author}` : "";
    const linkEl = $("inspUrl");
    if (url) {
      linkEl.href = url;
      linkEl.hidden = false;
    } else {
      linkEl.hidden = true;
      linkEl.removeAttribute("href");
    }
  } else {
    $("inspQuoteBlock").hidden = true;
    $("inspEmptyQuote").hidden = false;
  }

  // Connected edges
  const edgesList = $("inspEdges");
  edgesList.replaceChildren();
  const related = worldState.edges.filter(e => e.source === node.id || e.target === node.id);
  if (!related.length) {
    const li = document.createElement("li");
    li.className = "insp-muted";
    li.textContent = "暂无直接连边";
    edgesList.append(li);
  } else {
    const mapById = new Map(worldState.nodes.map(n => [n.id, n]));
    for (const e of related) {
      const isOutgoing = e.source === node.id;
      const other = mapById.get(isOutgoing ? e.target : e.source);
      if (!other) continue;
      const relMeta = RELATION_META[e.relation] || RELATION_META.relates_to;

      const li = document.createElement("li");
      li.className = "insp-edge-item";

      const row = document.createElement("div");
      row.className = "insp-edge-row";

      const dir = document.createElement("span");
      dir.textContent = isOutgoing ? "→" : "←";
      dir.setAttribute("aria-hidden", "true");

      const tag = document.createElement("span");
      tag.className = `edge-tag rel-${e.relation || "relates_to"}`;
      tag.textContent = isOutgoing ? relMeta.label : `被${relMeta.label}`;

      const jump = document.createElement("button");
      jump.type = "button";
      jump.className = "insp-edge-jump";
      jump.textContent = other.label;
      jump.onclick = () => openInspector(other.id);

      row.append(dir, tag, jump);
      li.append(row);

      if (e.reason) {
        const reason = document.createElement("span");
        reason.className = "insp-edge-reason";
        reason.textContent = e.reason;
        li.append(reason);
      }
      edgesList.append(li);
    }
  }

  // Weight slider
  const w = Math.max(-1, Math.min(1, Number(node.weight) || 0));
  $("inspWeight").value = w.toFixed(2);
  $("inspWeightVal").textContent = formatWeight(w);
  $("inspWeightVal").classList.toggle("is-negative", w < 0);
  $("inspDeleteBtn").disabled = false;

  $("nodeInspector").hidden = false;
}

function closeInspector() {
  selectedNodeId = null;
  graph.setSelected(null);
  graph.clearHover();
  $("nodeInspector").hidden = true;
}

$("inspClose").onclick = closeInspector;

$("inspWeight").addEventListener("input", e => {
  const val = Number(e.target.value);
  $("inspWeightVal").textContent = formatWeight(val);
  $("inspWeightVal").classList.toggle("is-negative", val < 0);
});

$("inspWeight").addEventListener("change", async e => {
  if (!selectedNodeId) return;
  const nodeId = selectedNodeId;
  const weight = Number(e.target.value);
  try {
    const res = await fetch("./api/world/node", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "weight", nodeId, weight }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "更新权重失败");
    applyWorldState(data.world, [nodeId], true);
    showToast(weight < 0 ? "已调低权重并标记为「已推翻」" : `已更新节点权重为 ${formatWeight(weight)}`);
  } catch (err) {
    showToast(err.message, true);
  }
});

$("inspDeleteBtn").onclick = async () => {
  if (!selectedNodeId) return;
  const nodeId = selectedNodeId;
  const btn = $("inspDeleteBtn");
  btn.disabled = true;
  try {
    const res = await fetch("./api/world/node", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "delete", nodeId }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "删除节点失败");
    closeInspector();
    applyWorldState(data.world, [], true);
    showToast("已从我的信息世界删除该节点");
  } catch (err) {
    btn.disabled = false;
    showToast(err.message, true);
  }
};

// --- Mutation Result Banner (with Fresh Recommendations & Agent Trace) ---
function showResultBanner(changeSummary, recommendations, trace = []) {
  $("resultSummaryText").textContent = changeSummary || "知识图谱已更新";

  // Render Agent Trace
  const traceBtn = $("traceToggleBtn");
  const traceList = $("traceList");
  traceList.replaceChildren();
  traceList.hidden = true;
  traceBtn.setAttribute("aria-expanded", "false");

  if (Array.isArray(trace) && trace.length > 0) {
    traceBtn.hidden = false;
    traceBtn.textContent = `Agent 轨迹 (${trace.length}) ▾`;
    for (const item of trace) {
      const li = document.createElement("li");
      const strong = document.createElement("strong");
      strong.textContent = item.agent || "Agent";
      li.append(strong, document.createTextNode(item.step || ""));
      if (item.detail) {
        const detail = document.createElement("span");
        detail.textContent = item.detail;
        li.append(detail);
      }
      traceList.append(li);
    }
  } else {
    traceBtn.hidden = true;
  }

  // Render 4 Fresh Personalized Recommendation Chips
  const recsWrap = $("resultRecs");
  recsWrap.replaceChildren();
  for (const rec of (recommendations || []).slice(0, 4)) {
    const a = document.createElement("a");
    a.className = "rec-chip";
    a.href = `./#question=${encodeURIComponent(rec.question)}`;
    if (rec.reason) a.title = rec.reason;

    const tag = document.createElement("span");
    tag.className = "rec-chip-tag";
    tag.textContent = rec.tag || "刷新推荐";

    const q = document.createElement("span");
    q.className = "rec-chip-q";
    q.textContent = rec.question;

    a.append(tag, q);
    recsWrap.append(a);
  }

  $("demoPills").hidden = true;
  $("resultBanner").hidden = false;
  requestAnimationFrame(() => graph.fitToView(false));
}

$("traceToggleBtn").onclick = () => {
  const btn = $("traceToggleBtn");
  const expanded = btn.getAttribute("aria-expanded") === "true";
  btn.setAttribute("aria-expanded", String(!expanded));
  $("traceList").hidden = expanded;
  requestAnimationFrame(() => graph.fitToView(false));
};

$("resultCloseBtn").onclick = () => {
  $("resultBanner").hidden = true;
  $("demoPills").hidden = false;
  requestAnimationFrame(() => graph.fitToView(false));
};

// --- Bottom Natural Language Command Cabin ---
for (const pill of document.querySelectorAll(".demo-pill")) {
  pill.addEventListener("click", () => {
    const text = pill.dataset.instruction || "";
    const input = $("nlInput");
    input.value = text;
    input.focus();
    const form = $("nlForm");
    form.classList.add("is-primed");
    setTimeout(() => form.classList.remove("is-primed"), 900);
  });
}

$("nlForm").addEventListener("submit", async e => {
  e.preventDefault();
  if (instructBusy) return;
  closeInspector();
  const input = $("nlInput");
  const instruction = input.value.trim();
  if (instruction.length < 2) {
    setCabinStatus("请输入至少 2 个字的自然语言偏好指令。", true);
    return;
  }

  instructBusy = true;
  const submitBtn = $("nlSubmit");
  submitBtn.disabled = true;
  submitBtn.textContent = "图谱演化中…";
  setCabinStatus("GraphMemoryAgent 正在重塑知识图谱，RecommendAgent 正在刷新主页推荐…");

  try {
    const res = await fetch("./api/world/instruct", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ instruction }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "重塑图谱失败，请稍后重试。");

    showResultBanner(data.changeSummary, data.world.recommendations || [], data.trace || []);
    applyWorldState(data.world, data.affectedNodeIds || [], true);
    input.value = "";
    setCabinStatus("");
  } catch (err) {
    setCabinStatus(err.message, true);
  } finally {
    instructBusy = false;
    submitBtn.disabled = false;
    submitBtn.textContent = "重塑图谱 ✦";
  }
});

// --- Header Actions: Reset Profile Menu, Pause Motion, Zoom ---
function closeResetMenu() {
  $("resetMenu").hidden = true;
  $("resetToggleBtn").setAttribute("aria-expanded", "false");
}

$("resetToggleBtn").onclick = e => {
  e.stopPropagation();
  const menu = $("resetMenu");
  const willOpen = menu.hidden;
  menu.hidden = !willOpen;
  $("resetToggleBtn").setAttribute("aria-expanded", String(willOpen));
};

document.addEventListener("click", e => {
  if (!$("resetMenu").hidden && !e.target.closest(".reset-wrap")) {
    closeResetMenu();
  }
});

for (const item of document.querySelectorAll("#resetMenu button[data-reset-mode]")) {
  item.addEventListener("click", async () => {
    const mode = item.dataset.resetMode;
    closeResetMenu();
    try {
      const res = await fetch("./api/world/reset", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "重置失败");
      closeInspector();
      $("resultBanner").hidden = true;
      $("demoPills").hidden = false;
      applyWorldState(data.world, [], true);
      showToast(mode === "empty" ? "已清空为空白知识图谱" : "已恢复默认「务实努力派」示例画像");
    } catch (err) {
      showToast(err.message, true);
    }
  });
}

$("motionToggleBtn").onclick = () => {
  motionPaused = !motionPaused;
  $("motionToggleBtn").textContent = motionPaused ? "恢复动效" : "暂停动效";
  $("graphStage").classList.toggle("motion-paused", motionPaused);
};

$("zoomInBtn").onclick = () => graph.zoomIn();
$("zoomOutBtn").onclick = () => graph.zoomOut();
$("fitViewBtn").onclick = () => graph.fitToView(false);

document.addEventListener("keydown", e => {
  if (e.key === "Escape") {
    closeResetMenu();
    if (!$("nodeInspector").hidden && !$("oauthModal").open) {
      closeInspector();
    }
  }
});

// --- Retained Zhihu OAuth Import Modal ---
const oauthModal = $("oauthModal");
const zhihuState = {
  selections: new Map(),
  view: null,
  foldersView: null,
  busy: false,
};

async function zhihuRequest(path, options) {
  const res = await fetch("./api/zhihu/" + path, { cache: "no-store", ...options });
  const data = await res.json();
  if (!res.ok) {
    const err = new Error(data.error || "无法读取知乎数据。");
    err.status = res.status;
    throw err;
  }
  return data;
}

function toGraphImportItem(item, kind, folderTitle) {
  const url = safeHttpUrl(item.Url);
  const title = (item.Title || item.Fullname || item.Name || "").trim();
  const quote = (item.Summary || item.Description || item.Headline || "").trim();
  const author = (item.Author?.Name || item.Fullname || item.Name || "").trim();
  if (!title && !quote) return null;
  const key = url || JSON.stringify([kind, title, author]);
  return {
    key,
    title: title || url,
    quote: quote || (folderTitle ? `收藏夹：${folderTitle}` : ""),
    author,
    url,
  };
}

function updateZhihuSelectionUI() {
  const btn = $("zhihuImportBtn");
  const count = zhihuState.selections.size;
  btn.disabled = count === 0 || zhihuState.busy;
  btn.textContent = `导入到知识图谱（${count}）`;
}

function renderZhihuPreview() {
  const list = $("zhihuPreview");
  const view = zhihuState.view;
  list.replaceChildren();

  if (!view || !view.items.size) {
    const p = document.createElement("p");
    p.className = "oauth-empty";
    p.textContent = "这个类别暂时没有可导入的公开数据。";
    list.append(p);
  } else {
    for (const { item, row } of view.items.values()) {
      const card = document.createElement("div");
      card.className = "oauth-item";

      if (row) {
        const label = document.createElement("label");
        const check = document.createElement("input");
        check.type = "checkbox";
        check.checked = zhihuState.selections.has(row.key);
        check.onchange = () => {
          if (check.checked) zhihuState.selections.set(row.key, row);
          else zhihuState.selections.delete(row.key);
          updateZhihuSelectionUI();
        };

        const textWrap = document.createElement("span");
        textWrap.className = "oauth-item-text";
        const titleSpan = document.createElement("span");
        titleSpan.className = "oauth-item-title";
        titleSpan.textContent = row.title;
        textWrap.append(titleSpan);

        if (row.quote) {
          const quoteSpan = document.createElement("span");
          quoteSpan.className = "oauth-item-quote";
          quoteSpan.textContent = row.quote;
          textWrap.append(quoteSpan);
        }
        label.append(check, textWrap);
        card.append(label);
      } else {
        const titleSpan = document.createElement("span");
        titleSpan.className = "oauth-item-title";
        titleSpan.textContent = item.Title || "公开收藏夹";
        card.append(titleSpan);
      }

      if (view.kind === "folder" && item.UrlToken) {
        const browseBtn = document.createElement("button");
        browseBtn.type = "button";
        browseBtn.className = "action-btn";
        browseBtn.textContent = "浏览夹内";
        browseBtn.onclick = () => runZhihuAction(async () => {
          const prev = zhihuState.view;
          await loadZhihuPage("folder-item", item.UrlToken, item.Title || "");
          zhihuState.foldersView = prev;
        });
        card.append(browseBtn);
      }
      list.append(card);
    }
  }

  $("zhihuMore").hidden = !view || view.next == null;
  $("zhihuBack").hidden = !view || view.kind !== "folder-item";
  if (view) {
    $("zhihuStatus").textContent =
      (view.folderTitle ? `${view.folderTitle} · ` : "") +
      `已列出 ${view.items.size} 条公开内容，勾选后点击「导入到知识图谱」。`;
  }
  updateZhihuSelectionUI();
}

async function loadZhihuPage(kind, folder = "", folderTitle = "", previous = null) {
  const query = new URLSearchParams({ kind });
  if (previous?.next != null) query.set("offset", previous.next);
  if (folder) query.set("folder", folder);

  const data = await zhihuRequest("page?" + query.toString());
  const items = new Map(previous?.items || []);
  for (const item of data.items || []) {
    const row = toGraphImportItem(item, kind, folderTitle);
    if (kind === "folder" && item.UrlToken) {
      items.set(String(item.UrlToken), { item, row });
    } else if (row) {
      items.set(row.key, { item, row });
    }
  }
  zhihuState.view = { kind, folder, folderTitle, items, next: data.next };
  renderZhihuPreview();
}

async function runZhihuAction(action) {
  if (zhihuState.busy) return;
  zhihuState.busy = true;
  $("zhihuControls").disabled = true;
  updateZhihuSelectionUI();
  try {
    await action();
  } catch (err) {
    if (err.status === 401) {
      $("zhihuControls").hidden = true;
      $("zhihuConnect").hidden = false;
      $("oauthDot").classList.remove("is-connected");
    }
    $("zhihuStatus").textContent = err.message;
  } finally {
    zhihuState.busy = false;
    $("zhihuControls").disabled = false;
    updateZhihuSelectionUI();
  }
}

async function refreshZhihuStatus() {
  try {
    const data = await zhihuRequest("status");
    $("oauthDot").classList.toggle("is-connected", Boolean(data.connected));
    const connectBtn = $("zhihuConnect");
    connectBtn.hidden = !data.configured || Boolean(data.connected);
    $("zhihuControls").hidden = !data.connected;

    if (data.connected) {
      $("zhihuStatus").textContent =
        "已连接当前浏览器的知乎 OAuth 独立会话，请选择类别并点击「读取列表」。如需切换其他知乎账号，请先点「断开连接」并在 zhihu.com 退出当前账号或改用无痕窗口重新授权。";
    } else if (data.configured && data.originMismatch && data.oauthOrigin) {
      connectBtn.href = `${data.oauthOrigin}/explore/world.html?open_oauth=1`;
      connectBtn.textContent = "前往公网授权域名连接知乎 ↗";
      $("zhihuStatus").textContent =
        `知乎 OAuth 回调域名已绑定为 ${data.oauthOrigin}，当前地址与回调域不一致，请点击下方按钮在公网域名下完成授权。`;
    } else if (data.configured) {
      connectBtn.href = "./api/zhihu/start";
      connectBtn.textContent = "授权连接知乎账号 ↗";
      $("zhihuStatus").textContent =
        "每位访客使用各自浏览器的独立知乎 OAuth 会话；点击下方按钮完成授权后即可勾选公开收藏融入知识图谱（同浏览器切换账号需先在 zhihu.com 退出或用无痕窗口）。";
    } else {
      const fields = data.configurationFields || [];
      $("zhihuStatus").textContent =
        "知乎 OAuth 导入等待服务端配置" +
        (fields.length ? `（${fields.join("、")}）` : "") +
        "。你现在可以直接使用下方自然语言指令舱实时演化知识图谱。";
    }
  } catch {
    $("zhihuConnect").hidden = true;
    $("zhihuControls").hidden = true;
    $("zhihuStatus").textContent = "知乎导入服务暂不可用，你可以继续使用自然语言指令舱塑形图谱。";
  }
}

$("openOauthBtn").onclick = () => {
  closeResetMenu();
  if (!oauthModal.open) {
    oauthModal.removeAttribute("data-closing");
    oauthModal.showModal();
    refreshZhihuStatus();
  }
};

$("oauthCloseBtn").onclick = () => closeTopLayer(oauthModal);

oauthModal.addEventListener("cancel", e => {
  e.preventDefault();
  closeTopLayer(oauthModal);
});

oauthModal.addEventListener("click", e => {
  if (e.target === oauthModal) {
    closeTopLayer(oauthModal);
  }
});

$("zhihuLoad").onclick = () => runZhihuAction(() => loadZhihuPage($("zhihuCategory").value));
$("zhihuMore").onclick = () => {
  if (!zhihuState.view) return;
  runZhihuAction(() =>
    loadZhihuPage(
      zhihuState.view.kind,
      zhihuState.view.folder,
      zhihuState.view.folderTitle,
      zhihuState.view
    )
  );
};
$("zhihuBack").onclick = () => {
  if (zhihuState.foldersView) {
    zhihuState.view = zhihuState.foldersView;
    renderZhihuPreview();
  }
};

$("zhihuDisconnect").onclick = () => runZhihuAction(async () => {
  await zhihuRequest("disconnect", { method: "POST" });
  zhihuState.selections.clear();
  zhihuState.view = null;
  zhihuState.foldersView = null;
  $("zhihuPreview").replaceChildren();
  await refreshZhihuStatus();
});

$("zhihuImportBtn").onclick = () => runZhihuAction(async () => {
  const items = [...zhihuState.selections.values()].map(({ title, quote, author, url }) => ({
    title,
    quote,
    author,
    url,
  }));
  if (!items.length) return;
  $("zhihuStatus").textContent = `正在将 ${items.length} 条知乎内容交由 GraphMemoryAgent 提炼并写入知识图谱…`;

  const res = await fetch("./api/world/import-zhihu", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ items }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || "导入知乎内容失败");

  zhihuState.selections.clear();
  updateZhihuSelectionUI();
  await closeTopLayer(oauthModal);
  closeInspector();
  showResultBanner(data.changeSummary, data.world.recommendations || [], data.trace || []);
  applyWorldState(data.world, data.affectedNodeIds || [], true);
});

// --- Initial Bootstrap ---
async function init() {
  try {
    const res = await fetch("./api/world/graph", { cache: "no-store" });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "无法加载知识图谱");
    applyWorldState(data, [], false);
  } catch (err) {
    $("personaTitle").textContent = "加载失败";
    $("personaSummary").textContent = err.message;
    showToast(err.message, true);
  }
  await refreshZhihuStatus();
  const params = new URLSearchParams(window.location.search);
  const zhihuFlag = params.get("zhihu");
  const openOauth = params.get("open_oauth");
  if (zhihuFlag === "connected" || openOauth === "1") {
    params.delete("zhihu");
    params.delete("open_oauth");
    const nextSearch = params.toString();
    history.replaceState(null, "", window.location.pathname + (nextSearch ? `?${nextSearch}` : "") + window.location.hash);
    if (!oauthModal.open) {
      oauthModal.removeAttribute("data-closing");
      oauthModal.showModal();
    }
    if (zhihuFlag === "connected") {
      showToast("知乎 OAuth 授权成功，请选择类别并勾选导入知识图谱");
    }
  }
}

init();
