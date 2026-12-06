import { atlas } from "./atlas.js?v=v2-3";

// Swallow harmless cross-document ViewTransition AbortErrors on slow/tunneled navigations
for (const evName of ["pagereveal", "pageswap"]) {
  window.addEventListener(evName, e => {
    e.viewTransition?.ready?.catch(() => {});
    e.viewTransition?.finished?.catch(() => {});
  });
}
window.addEventListener("unhandledrejection", e => {
  const reason = e.reason;
  if (reason && reason.name === "AbortError" && /transition|skipped/i.test(String(reason.message || ""))) {
    e.preventDefault();
  }
});

const $ = id => document.getElementById(id);
const globe = atlas($("cosmosCanvas"), $("labels"), openDetail);

let demoCards = [];
let worldProfile = null;
let sessionId = null;
let currentTopic = "";
let worlds = [];
let activeWorldId = null;
let views = [];
let displayed = null;
let streamCtrl = null;
let simCtrl = null;
let toastTimer = null;
let motionPaused = false;
let stanceFocusActive = false;
let stanceUserTuned = false;
let stanceAvg = 0;

function showToast(text, linkHref = "", linkLabel = "") {
  clearTimeout(toastTimer);
  const el = $("toast");
  el.replaceChildren(document.createTextNode(text));
  if (linkHref && linkLabel) {
    const a = document.createElement("a");
    a.href = linkHref;
    a.textContent = linkLabel;
    el.append(a);
  }
  el.hidden = false;
  toastTimer = setTimeout(() => { el.hidden = true; }, 5500);
}

function cleanBadge(val) {
  return typeof val === "string" && val.trim() && !/^https?:\/\//i.test(val.trim()) ? val.trim() : "";
}

function stanceColor(score) {
  if (!Number.isFinite(score) || Math.abs(score) < .2) return "#81b9ff";
  return score < 0 ? "#ff9282" : "#4ee0b8";
}

function formatPct(score) {
  const pct = Math.round((Number.isFinite(score) ? score : 0) * 100);
  return (pct > 0 ? "+" : "") + pct + "%";
}

function setWorldAccent(world) {
  const accent = world?.accent || "#38bdf8";
  const glow = world?.glow || "rgba(56, 189, 248, .32)";
  document.documentElement.style.setProperty("--world-accent", accent);
  document.documentElement.style.setProperty("--world-glow", glow);
  globe.setAccent(accent);
}

function appendTrace(entry) {
  if (!entry) return;
  $("traceBox").hidden = false;
  $("traceHeadline").textContent = `${entry.agent} · ${entry.step}`;
  const li = document.createElement("li");
  const strong = document.createElement("strong");
  strong.textContent = entry.agent;
  li.append(strong, document.createTextNode(entry.step));
  if (entry.detail) {
    const span = document.createElement("span");
    span.textContent = entry.detail;
    li.append(span);
  }
  $("traceList").append(li);
  $("traceList").scrollTop = $("traceList").scrollHeight;
}

$("traceToggle").onclick = () => {
  const expanded = $("traceToggle").getAttribute("aria-expanded") === "true";
  $("traceToggle").setAttribute("aria-expanded", String(!expanded));
  $("traceList").hidden = expanded;
};

$("motionToggle").onclick = () => {
  motionPaused = !motionPaused;
  globe.setPaused(motionPaused);
  $("motionToggle").textContent = motionPaused ? "恢复动效" : "暂停动效";
};

async function loadProfileAndRecs() {
  try {
    const res = await fetch("./api/world/graph", { cache: "no-store" });
    if (!res.ok) return;
    worldProfile = await res.json();
    const p = worldProfile.profile;
    $("navPersona").textContent = p.personaTitle;
    $("heroPersonaText").textContent = `当前信息世界：${p.personaTitle}（${worldProfile.nodes.length} 个认知节点）`;
    $("recsCaption").textContent = `基于你的「${p.personaTitle}」知识图谱为你推荐`;
    renderRecommendations(worldProfile.recommendations || []);
  } catch {
    $("navPersona").textContent = "知识图谱";
  }
}

function renderRecommendations(recs) {
  const box = $("recs");
  box.replaceChildren();
  for (const item of recs.slice(0, 4)) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "rec-card";
    const tag = document.createElement("span");
    tag.className = "rec-tag";
    tag.textContent = item.tag || "个性推荐";
    const q = document.createElement("span");
    q.className = "rec-q";
    q.textContent = item.question;
    btn.append(tag, q);
    btn.onclick = () => {
      $("topic").value = item.question;
      $("ask").requestSubmit();
    };
    box.append(btn);
  }
}

fetch("./sources.json").then(r => r.json()).then(data => {
  demoCards = Object.values(data.topics).flat().map(s => ({ label: s.angle, preview: s.summary, source: s }));
  if (!sessionId) {
    globe.reset(true);
    demoCards.forEach(v => globe.add(v));
  }
}).catch(() => {});

/* Stance Distribution Visualization & Slider Sync */
function updateStanceUI() {
  const scored = views.filter(v => Number.isFinite(v.stanceScore));
  const distBox = $("stanceDist");
  distBox.replaceChildren();

  let neg = 0, mid = 0, pos = 0, sum = 0;
  for (const v of scored) {
    const s = v.stanceScore;
    sum += s;
    if (s < -0.2) neg++;
    else if (s > 0.2) pos++;
    else mid++;
  }
  const activeWorld = worlds.find(w => w.id === activeWorldId);
  stanceAvg = scored.length ? sum / scored.length : (Number.isFinite(activeWorld?.stanceBias) ? activeWorld.stanceBias : 0);

  if (!stanceUserTuned) {
    $("stance").value = String(Math.round(stanceAvg * 100));
  }
  const sliderScore = Number($("stance").value) / 100;

  if (scored.length) {
    $("stanceSummary").textContent =
      `当前世界置信度分布：反对 ${neg} · 权衡 ${mid} · 支持 ${pos}（均值 ${formatPct(stanceAvg)}）`;
  } else {
    $("stanceSummary").textContent = "当前世界置信度分布：正在解析各观点立场…";
  }

  // Mean marker line
  if (scored.length) {
    const meanEl = document.createElement("span");
    meanEl.className = "dist-mean";
    meanEl.style.left = `${((stanceAvg + 1) / 2) * 100}%`;
    meanEl.title = `当前世界均值 ${formatPct(stanceAvg)}`;
    distBox.append(meanEl);
  }

  let minDist = Infinity;
  if (stanceFocusActive && scored.length) {
    for (const v of scored) {
      const d = Math.abs(v.stanceScore - sliderScore);
      if (d < minDist) minDist = d;
    }
  }

  // Plot glowing dots for every card in the active world
  const usedBins = new Map();
  for (const v of scored) {
    const s = Math.max(-1, Math.min(1, v.stanceScore));
    const bin = Math.round(s * 25);
    const stackIdx = usedBins.get(bin) || 0;
    usedBins.set(bin, stackIdx + 1);
    const yOffset = stackIdx === 0 ? 0 : (stackIdx % 2 === 1 ? -4 : 4);

    const dot = document.createElement("button");
    dot.type = "button";
    dot.className = "dist-dot";
    dot.style.left = `${((s + 1) / 2) * 100}%`;
    dot.style.top = `calc(50% + ${yOffset}px)`;
    dot.style.setProperty("--dot-c", stanceColor(s));
    dot.title = `${v.label}（${formatPct(s)}）— 点击聚焦`;
    dot.setAttribute("aria-label", `${v.label} ${formatPct(s)}`);
    if (stanceFocusActive && Number.isFinite(minDist)) {
      const matched = Math.abs(s - sliderScore) <= minDist + 0.25;
      dot.classList.add(matched ? "matched" : "dimmed");
    }
    dot.onclick = () => {
      $("stance").value = String(Math.round(s * 100));
      stanceUserTuned = true;
      stanceFocusActive = true;
      applyStanceTune();
    };
    distBox.append(dot);
  }

  syncFocusControls(sliderScore);
}

function syncFocusControls(sliderScore) {
  const valEl = $("stanceVal");
  const btn = $("stanceFocusBtn");
  if (stanceFocusActive) {
    valEl.textContent = `聚焦 ${formatPct(sliderScore)}`;
    valEl.style.borderColor = stanceColor(sliderScore);
    btn.textContent = "全景显示全部";
    btn.setAttribute("aria-pressed", "true");
  } else {
    valEl.textContent = `全景 · 均值 ${formatPct(stanceAvg)}`;
    valEl.style.borderColor = "";
    btn.textContent = "聚焦当前置信度";
    btn.setAttribute("aria-pressed", "false");
  }
}

function applyStanceTune() {
  const score = Number($("stance").value) / 100;
  globe.tune(score, stanceFocusActive);
  updateStanceUI();
}

$("stance").oninput = () => {
  stanceUserTuned = true;
  stanceFocusActive = true;
  applyStanceTune();
};

$("stanceFocusBtn").onclick = () => {
  stanceFocusActive = !stanceFocusActive;
  if (stanceFocusActive) stanceUserTuned = true;
  applyStanceTune();
};

function putView(v) {
  const i = views.findIndex(old => old.source?.id && old.source.id === v.source?.id);
  if (i < 0) {
    views.push(v);
    globe.add(v);
  } else {
    views[i] = v;
    globe.update(i, v);
  }
  if (Number.isFinite(v.stanceScore)) {
    updateStanceUI();
    globe.tune(Number($("stance").value) / 100, stanceFocusActive);
  }
}

function renderWorldTabs() {
  const wrap = $("worldTabs");
  wrap.replaceChildren();
  for (const w of worlds) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.role = "tab";
    btn.className = "world-tab";
    btn.style.setProperty("--tab-accent", w.accent);
    btn.setAttribute("aria-selected", String(w.id === activeWorldId));
    btn.title = w.tagline || w.persona || w.name;

    const dot = document.createElement("span");
    dot.className = "tab-dot";
    const label = document.createElement("span");
    label.className = "tab-label";
    label.textContent = (w.isMine ? "✦ " : "") + w.name;
    btn.append(dot, label);
    btn.onclick = () => switchWorld(w.id);
    wrap.append(btn);
  }
  const active = worlds.find(w => w.id === activeWorldId);
  if (active) {
    setWorldAccent(active);
    $("cabinFilter").textContent = active.cocoonFilter || active.coreAssumption || "";
    $("endorseWorld").disabled = false;
    $("endorseWorld").replaceChildren();
    const check = document.createElement("span");
    check.setAttribute("aria-hidden", "true");
    check.textContent = "✓";
    $("endorseWorld").append(check, document.createTextNode(` 认同「${active.name}」· 写入我的信息世界`));
  }
}

async function consumeSSE(response, signal, onEvent) {
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  while (true) {
    const { value, done } = await reader.read();
    if (done || signal.aborted) break;
    buffer += decoder.decode(value, { stream: true });
    let cut;
    while ((cut = buffer.indexOf("\n\n")) >= 0) {
      const line = buffer.slice(0, cut);
      buffer = buffer.slice(cut + 2);
      if (line.startsWith("data: ")) {
        onEvent(JSON.parse(line.slice(6)));
      }
    }
  }
}

function handleCocoonEvent(data, ctrl) {
  if (streamCtrl !== ctrl) return;
  if (data.error) throw new Error(data.error);
  if (data.trace) appendTrace(data.trace);
  if (data.status) $("foot").textContent = data.status;
  if (data.sessionId) {
    sessionId = data.sessionId;
    worlds = data.worlds || [];
    activeWorldId = data.activeWorldId || worlds[0]?.id;
    $("leftRail").hidden = false;
    $("worldCabin").hidden = false;
    $("stanceDock").hidden = false;
    renderWorldTabs();
    updateStanceUI();
  }
  if (data.sourceCard) putView(data.sourceCard);
  if (data.view) putView(data.view);
  if (data.worldReady) {
    const info = data.worldReady;
    if (Array.isArray(info.keepIds) && info.keepIds.length >= 1) {
      const keep = new Set(info.keepIds);
      views = views.filter(v => keep.has(v.source?.id));
      globe.prune(keep);
    }
    if (info.cocoonSummary) {
      const hiddenNote = info.filteredOutCount > 0 ? `（茧房过滤已屏蔽 ${info.filteredOutCount} 条异质/反方候选）` : "";
      $("cocoonSummary").textContent = `茧房画像：${info.cocoonSummary}${hiddenNote}`;
      $("cocoonSummary").hidden = false;
    }
    updateStanceUI();
    globe.tune(Number($("stance").value) / 100, stanceFocusActive);
    const active = worlds.find(w => w.id === activeWorldId);
    $("foot").textContent =
      `「${active?.name || "当前视角"}」呈现 ${views.length} 条专属知乎观点 · 切换左侧视角或拖动下方置信度滑块聚焦` +
      (info.fallbackNote ? `（${info.fallbackNote}）` : "");
  }
}

async function switchWorld(worldId) {
  if (!sessionId || worldId === activeWorldId) return;
  closeDetail();
  streamCtrl?.abort();
  const ctrl = new AbortController();
  streamCtrl = ctrl;
  activeWorldId = worldId;
  stanceFocusActive = false;
  stanceUserTuned = false;
  const targetWorld = worlds.find(w => w.id === worldId);
  views = [];
  globe.reset(false, targetWorld?.accent || "#38bdf8");
  globe.loading(true);
  $("cocoonSummary").hidden = true;
  renderWorldTabs();
  updateStanceUI();
  $("foot").textContent = `正在切换至「${targetWorld?.name}」的知乎信息茧房…`;

  try {
    const res = await fetch("./api/cocoon/world", {
      method: "POST",
      signal: ctrl.signal,
      headers: { "Content-Type": "application/json", Accept: "text/event-stream" },
      body: JSON.stringify({ sessionId, worldId })
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || "切换视角失败");
    }
    await consumeSSE(res, ctrl.signal, ev => handleCocoonEvent(ev, ctrl));
  } catch (err) {
    if (!ctrl.signal.aborted) showToast(err.message);
  } finally {
    if (streamCtrl === ctrl) globe.loading(false);
  }
}

$("ask").onsubmit = async e => {
  e.preventDefault();
  const q = $("topic").value.trim();
  if (!q) return;
  closeDetail();
  streamCtrl?.abort();
  const ctrl = new AbortController();
  streamCtrl = ctrl;
  currentTopic = q;
  sessionId = null;
  worlds = [];
  activeWorldId = null;
  views = [];
  stanceFocusActive = false;
  stanceUserTuned = false;
  stanceAvg = 0;
  $("traceList").replaceChildren();
  $("traceList").hidden = true;
  $("traceToggle").setAttribute("aria-expanded", "false");
  $("intro").hidden = true;
  $("leftRail").hidden = false;
  $("heading").hidden = false;
  $("restart").hidden = false;
  $("worldCabin").hidden = true;
  $("stanceDock").hidden = true;
  $("cocoonSummary").hidden = true;
  $("heading").querySelector("h2").textContent = q;
  globe.reset(false, "#38bdf8");
  globe.loading(true);
  $("foot").textContent = "Multi-Agent 正在根据你的知识图谱生成平行世界…";

  try {
    const res = await fetch("./api/cocoon/plan", {
      method: "POST",
      signal: ctrl.signal,
      headers: { "Content-Type": "application/json", Accept: "text/event-stream" },
      body: JSON.stringify({ topic: q })
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || "生成视角失败");
    }
    await consumeSSE(res, ctrl.signal, ev => handleCocoonEvent(ev, ctrl));
  } catch (err) {
    if (!ctrl.signal.aborted) {
      resetToHome();
      showToast(err.message);
    }
  } finally {
    if (streamCtrl === ctrl) globe.loading(false);
  }
};

function resetToHome() {
  streamCtrl?.abort();
  simCtrl?.abort();
  closeDetail();
  sessionId = null;
  worlds = [];
  activeWorldId = null;
  views = [];
  stanceFocusActive = false;
  stanceUserTuned = false;
  stanceAvg = 0;
  $("intro").hidden = false;
  $("leftRail").hidden = true;
  $("heading").hidden = true;
  $("restart").hidden = true;
  $("worldCabin").hidden = true;
  $("stanceDock").hidden = true;
  $("traceBox").hidden = true;
  setWorldAccent(null);
  globe.loading(false);
  globe.reset(true);
  demoCards.forEach(v => globe.add(v));
  $("foot").textContent = "输入问题，体验不同视角下的知乎信息茧房";
  loadProfileAndRecs();
  $("topic").focus();
}

$("restart").onclick = resetToHome;

/* Endorse Current World -> SQLite Knowledge Graph */
$("endorseWorld").onclick = async () => {
  const active = worlds.find(w => w.id === activeWorldId);
  if (!active || !currentTopic) return;
  const btn = $("endorseWorld");
  btn.disabled = true;
  btn.textContent = "GraphMemoryAgent 正在写入知识图谱…";
  try {
    const rep = views[0];
    const res = await fetch("./api/world/endorse", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        kind: "world",
        topic: currentTopic,
        worldName: active.name,
        persona: active.persona,
        assumption: active.coreAssumption,
        quote: rep?.quote || active.coreAssumption,
        author: rep?.source?.author || active.persona,
        url: rep?.source?.url || "",
        stanceScore: active.stanceBias
      })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "写入失败");
    (data.trace || []).forEach(appendTrace);
    worldProfile = data.world;
    $("navPersona").textContent = data.world.profile.personaTitle;
    renderRecommendations(data.world.recommendations || []);
    btn.textContent = `✓ 已认同「${active.name}」并更新图谱`;
    showToast(`✦ ${data.changeSummary}（主页推荐已同步刷新） `, "./world.html", "打开知识图谱查看 ↗");
  } catch (err) {
    btn.disabled = false;
    btn.textContent = `✓ 认同「${active.name}」· 写入我的信息世界`;
    showToast(err.message);
  }
};

/* Card Detail Drawer & Retained Counterfactual Simulation */
function openDetail(v) {
  if (!v) return;
  simCtrl?.abort();
  displayed = v;
  document.body.classList.add("reading");
  $("detail").hidden = false;
  $("detail").scrollTop = 0;
  $("back").focus();

  const active = worlds.find(w => w.id === activeWorldId);
  $("context").textContent =
    (v.worldName || active?.name || "平行视角") +
    (Number.isFinite(v.stanceScore) ? ` · 立场 ${formatPct(v.stanceScore)}` : "");
  $("detail").querySelector("h1").textContent = v.label;

  const strip = $("metaStrip");
  strip.replaceChildren();
  const s = v.source || {};
  const chips = [
    s.author ? { text: "答主：" + s.author } : null,
    cleanBadge(s.authorBadge) ? { text: cleanBadge(s.authorBadge), warn: true } : null,
    Number.isFinite(s.upvotes) ? { text: s.upvotes + " 赞同" } : null,
    Number.isFinite(s.commentCount) ? { text: s.commentCount + " 评论" } : null,
    s.authorHeadline ? { text: "简介：" + s.authorHeadline.slice(0, 44), warn: /微信|机构|咨询|辅导/.test(s.authorHeadline) } : null
  ].filter(Boolean);
  for (const c of chips) {
    const el = document.createElement("span");
    el.className = "meta-chip" + (c.warn ? " warn" : "");
    el.textContent = c.text;
    strip.append(el);
  }

  $("story").textContent = v.story ? `AI 视角解读 · ${v.story}` : "以下为知乎真实检索摘录。";
  $("detail").querySelector("blockquote").textContent = v.quote || "";

  const citation = $("citation"), p = citation.querySelector("p"), text = s.text || "", offset = v.quote ? text.indexOf(v.quote) : -1;
  citation.open = false;
  citation.hidden = offset < 0;
  p.replaceChildren();
  if (!citation.hidden) {
    const mark = document.createElement("mark");
    mark.textContent = v.quote;
    p.append(text.slice(0, offset), mark, text.slice(offset + v.quote.length));
  }

  const link = $("source");
  link.removeAttribute("href");
  try {
    const u = new URL(s.url);
    if (u.protocol === "https:") link.href = u.href;
  } catch {}
  link.textContent = [s.author, cleanBadge(s.authorBadge), link.hasAttribute("href") ? "查看知乎原文 ↗" : "检索原文"].filter(Boolean).join(" · ");

  $("condition").value = "";
  $("out").textContent = "";
  $("simulate").querySelector("button").disabled = false;
  $("prompts").replaceChildren();
  const hints = Array.isArray(v.whatIfPrompts) && v.whatIfPrompts.length ? v.whatIfPrompts : ["如果经济压力更小", "如果行业窗口期缩短"];
  for (const h of hints.slice(0, 2)) {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = h;
    b.onclick = () => { $("condition").value = h; $("simulate").requestSubmit(); };
    $("prompts").append(b);
  }

  $("endorseCard").disabled = false;
  $("endorseCard").replaceChildren();
  const check = document.createElement("span");
  check.setAttribute("aria-hidden", "true");
  check.textContent = "✓";
  $("endorseCard").append(check, document.createTextNode(" 认同这条观点 · 沉淀到我的信息世界图谱"));
}

function closeDetail() {
  simCtrl?.abort();
  $("detail").hidden = true;
  document.body.classList.remove("reading");
  displayed = null;
}

$("back").onclick = closeDetail;
document.addEventListener("keydown", e => {
  if (e.key === "Escape" && !$("detail").hidden) closeDetail();
});

$("simulate").onsubmit = async e => {
  e.preventDefault();
  if (!displayed) return;
  simCtrl?.abort();
  const ctrl = new AbortController();
  simCtrl = ctrl;
  const condition = $("condition").value.trim();
  const btn = $("simulate").querySelector("button");
  btn.disabled = true;
  $("out").textContent = "正在根据原文约束推演…";
  try {
    const res = await fetch("./api/cocoon/simulate", {
      method: "POST",
      signal: ctrl.signal,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        topic: currentTopic,
        condition,
        sessionId,
        sourceId: displayed.source?.id,
        evidence: displayed.source?.text || ""
      })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "推演失败");
    if (ctrl.signal.aborted) return;
    $("out").textContent = "AI 条件推演 · " + data.simulation + (data.quote ? `\n原文依据：“${data.quote}”` : "");
  } catch (err) {
    if (!ctrl.signal.aborted) $("out").textContent = err.message;
  } finally {
    if (simCtrl === ctrl) btn.disabled = false;
  }
};

$("endorseCard").onclick = async () => {
  if (!displayed || !currentTopic) return;
  const btn = $("endorseCard");
  btn.disabled = true;
  btn.textContent = "正在写入我的知识图谱…";
  try {
    const res = await fetch("./api/world/endorse", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        kind: "card",
        topic: currentTopic,
        worldName: displayed.worldName || "",
        label: displayed.label,
        quote: displayed.quote,
        author: displayed.source?.author || "",
        url: displayed.source?.url || "",
        stanceScore: displayed.stanceScore
      })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "写入失败");
    (data.trace || []).forEach(appendTrace);
    worldProfile = data.world;
    $("navPersona").textContent = data.world.profile.personaTitle;
    renderRecommendations(data.world.recommendations || []);
    btn.textContent = "✓ 已沉淀到我的信息世界图谱";
    showToast(`✦ ${data.changeSummary} `, "./world.html", "查看知识图谱 ↗");
  } catch (err) {
    btn.disabled = false;
    btn.textContent = "✓ 认同这条观点 · 沉淀到我的信息世界图谱";
    showToast(err.message);
  }
};

loadProfileAndRecs().then(() => {
  const incoming = new URLSearchParams(location.hash.slice(1)).get("question");
  if (incoming) {
    $("topic").value = incoming.slice(0, 240);
    history.replaceState(null, "", location.pathname + location.search);
    $("ask").requestSubmit();
  }
});
