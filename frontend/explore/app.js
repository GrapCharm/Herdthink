import {
  activities,
  importLegacyMemories,
  logActivity,
  recordActivity,
  savePerspective
} from "./world-store.js";
import { atlas } from "./atlas.js?v=s3-2";

const $ = id => document.getElementById(id);
let views = [], demo = [], selected = -1, question = "", session, simulation, draftCtrl, panorama = false;
let sessionId = null, displayed = null, lastCondition = "", lastSimulation = "";
let snapshot = false;

function closeOverlays(except = "") {
  if (except !== "detail" && !$("detail").hidden) {
    simulation?.abort();
    draftCtrl?.abort();
    $("detail").hidden = true;
    document.body.classList.remove("reading");
  }
  if (except !== "gap" && $("gap").open) $("gap").close();
  if (except !== "radar" && $("radar").open) $("radar").close();
  if (except !== "blind" && $("blindTest").open) $("blindTest").close();
}

$("snapshot").onclick = () => {
  snapshot = true;
  $("topic").value = "AI 会取代程序员吗";
  $("gapCondition").value = "线上事故由谁承担责任";
  $("ask").requestSubmit();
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
}

const globe = atlas(document.querySelector("canvas"), $("labels"), openDetail);
const api = "./api/perspectives";

async function memories() {
  await importLegacyMemories();
  return (await activities()).filter(row => row.kind === "save");
}

function reset() {
  session?.abort();
  simulation?.abort();
  draftCtrl?.abort();
  session = null;
  views = [];
  selected = -1;
  displayed = null;
  lastCondition = "";
  lastSimulation = "";
  panorama = false;
  snapshot = false;
  closeOverlays();
  $("suggestions").replaceChildren();
  $("suggest").disabled = false;
  sessionId = null;
  $("gapOpen").hidden = true;
  $("blindOpen").hidden = true;
  $("gapResults").replaceChildren();
  $("gapState").textContent = "";
  $("gapCondition").value = "";
  $("gapForm").querySelector("button").disabled = false;
  globe.loading(false);
  globe.reset(true);
  demo.forEach(v => globe.add(v));
  for (const id of ["controls", "heading", "detail", "restart"]) $(id).hidden = true;
  $("intro").hidden = false;
  $("status").textContent = "";
  $("foot").textContent = "等待输入议题";
  $("stance").value = 0;
  $("topic").focus();
}

fetch("./sources.json").then(r => r.json()).then(data => {
  demo = Object.values(data.topics).flat().map(s => ({ label: s.angle, preview: s.summary, source: s }));
  if (!session) {
    globe.reset(true);
    demo.forEach(v => globe.add(v));
  }
}).catch(() => {});

function tune() {
  const score = Number($("stance").value);
  const view = globe.tune(score / 100, panorama);
  $("world").textContent = panorama
    ? "全景绽放 · 共 " + views.length + " 个可核验平行视角"
    : view
      ? (view.worldName || view.label) + " · " + (score > 0 ? "+" : "") + score + "%"
      : "立场待判定";
  $("focusMode").setAttribute("aria-pressed", String(!panorama));
  $("bloom").setAttribute("aria-pressed", String(panorama));
}

$("stance").oninput = () => { panorama = false; tune(); };
$("focusMode").onclick = () => { panorama = false; tune(); };
$("bloom").onclick = () => { panorama = true; tune(); };
$("filter").onclick = () => {
  const on = document.body.classList.toggle("filtered");
  $("filter").setAttribute("aria-pressed", String(on));
  $("filter").textContent = on ? "去滤镜：开" : "去滤镜：关";
};
$("hot").onclick = e => {
  if (e.target.tagName === "BUTTON") {
    snapshot = false;
    $("topic").value = e.target.textContent;
    $("ask").requestSubmit();
  }
};
$("restart").onclick = reset;

$("ask").onsubmit = async e => {
  e.preventDefault();
  question = $("topic").value.trim();
  if (!question) return;
  closeOverlays();
  const origin = new URLSearchParams(location.hash.slice(1));
  const parent = origin.get("question") === question ? origin.get("from") : null;
  const context = parent ? { parentQuestion: parent } : {};
  if (origin.get("question") === question && origin.get("origin") === "zhihu-hot") {
    context.origin = "zhihu-hot";
  }
  if (snapshot) context.origin = "evidence-snapshot";
  logActivity("search", question, context);
  if (origin.has("question")) history.replaceState(null, "", location.pathname + location.search);

  const controller = new AbortController();
  session = controller;
  views = [];
  selected = -1;
  displayed = null;
  panorama = false;
  globe.reset();
  globe.loading(true);
  $("intro").hidden = true;
  $("heading").hidden = $("restart").hidden = false;
  $("heading").querySelector("h2").textContent = question;
  $("status").textContent = "正在检索知乎多元来源…";
  $("foot").textContent = "正在寻找可引用的真实材料";
  let notice = "";

  function event(data) {
    if (session !== controller) return;
    if (data.error) throw Error(data.error);
    if (data.status) $("status").textContent = data.status;
    if (data.notice) notice = data.notice;
    if (data.sessionId) sessionId = data.sessionId;
    if (data.sourceCard) putView(data.sourceCard);
    if (data.view) {
      putView(data.view);
      $("status").textContent = "正在构建观点星环 · " + views.length;
    }
    if (Array.isArray(data.viewsComplete) && data.viewsComplete.length >= 4) {
      const keep = new Set(data.viewsComplete);
      views = views.filter(v => keep.has(v.source?.id));
      globe.prune(keep);
    }
  }

  try {
    const res = await fetch(api, {
      method: "POST",
      signal: controller.signal,
      headers: { "Content-Type": "application/json", Accept: "text/event-stream" },
      body: JSON.stringify({ topic: question, snapshot, web: !snapshot && $("web").checked })
    });
    if (res.headers.get("content-type")?.includes("text/event-stream")) {
      let buffer = "";
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let cut;
        while ((cut = buffer.indexOf("\n\n")) >= 0) {
          const line = buffer.slice(0, cut);
          buffer = buffer.slice(cut + 2);
          if (line.startsWith("data: ")) event(JSON.parse(line.slice(6)));
        }
      }
    } else {
      const data = await res.json();
      event(data);
      for (const v of data.sourceCards || []) event({ sourceCard: v });
      for (const v of data.views || []) event({ view: v });
    }
    if (session !== controller) return;
    if (!views.length) throw Error("暂未找到可核实的回答，请换个问法。");
    $("status").textContent = "";
    $("controls").hidden = false;
    $("gapOpen").hidden = !sessionId;
    $("blindOpen").hidden = views.filter(v => v.quote).length < 1;
    tune();
    $("foot").textContent = notice || views.length + " 个来源视角 · 拖动旋转 / 滚轮缩放";
  } catch (err) {
    if (session === controller) {
      const wasWeb = $("web").checked;
      reset();
      $("status").textContent = err.message + (wasWeb ? " 可再次提交重试。" : " 可重试，或勾选公开网页后再提交。");
    }
  } finally {
    if (session === controller) globe.loading(false);
  }
};

function sourceDetails(view) {
  return {
    label: view.label,
    title: view.source.title,
    quote: view.quote,
    story: view.story,
    author: view.source.author,
    background: view.source.authorBadge || view.source.authorHeadline || "",
    prompts: view.whatIfPrompts,
    url: view.source.url,
    origin: view.source.snapshot ? "evidence-snapshot" : "explore"
  };
}

$("source").addEventListener("click", () => {
  if (displayed && $("source").hasAttribute("href")) {
    logActivity("source-open", question, sourceDetails(displayed));
  }
});

$("agree").onclick = async () => {
  if (!displayed || !question) return;
  const button = $("agree");
  const current = displayed;
  button.disabled = true;
  try {
    const saved = await recordActivity("agree", question, sourceDetails(current));
    if (displayed === current && saved) button.textContent = "已记录认同 ✓";
  } catch {
    if (displayed === current) {
      button.textContent = "保存失败，点击重试";
      button.disabled = false;
    }
  }
};

function cleanBadge(val) {
  return typeof val === "string" && val.trim() && !/^https?:\/\//i.test(val.trim()) ? val.trim() : "";
}

function renderMetaStrip(v) {
  const strip = $("metaStrip");
  strip.replaceChildren();
  const chips = [];
  const badge = cleanBadge(v.source?.authorBadge);
  if (v.source?.author) chips.push({ text: "答主：" + v.source.author });
  if (badge) chips.push({ text: badge, warn: true });
  if (Number.isFinite(v.source?.upvotes)) chips.push({ text: v.source.upvotes + " 赞同" });
  if (Number.isFinite(v.source?.commentCount)) chips.push({ text: v.source.commentCount + " 评论" });
  if (v.source?.authorityLevel) chips.push({ text: "权威度 L" + v.source.authorityLevel });
  if (v.source?.angle) chips.push({ text: "检索路径：" + v.source.angle });
  if (v.source?.authorHeadline) chips.push({ text: "简介：" + v.source.authorHeadline.slice(0, 48), warn: /微信|咨询|机构|辅导|私信/.test(v.source.authorHeadline) });
  for (const item of chips) {
    const el = document.createElement("span");
    el.className = "meta-chip" + (item.warn ? " warn" : "");
    el.textContent = item.text;
    strip.append(el);
  }
}

function openDetail(target) {
  const v = typeof target === "number" ? views[target] : target;
  if (!v) return;
  closeOverlays("detail");
  simulation?.abort();
  draftCtrl?.abort();
  selected = views.indexOf(v);
  displayed = v;
  lastCondition = "";
  lastSimulation = "";
  $("draftWrap").hidden = true;
  $("draftText").value = "";
  $("draftState").textContent = "";
  $("draftComment").disabled = false;
  $("draftQuestion").disabled = false;
  $("agree").disabled = false;
  $("agree").textContent = "我认同这条观点";
  if (question) logActivity("view", question, sourceDetails(v));
  document.body.classList.add("reading");
  $("detail").hidden = false;
  $("detail").scrollTop = 0;
  $("back").focus();
  $("context").textContent = (v.worldName || "来源视角") +
    (Number.isFinite(v.stanceScore) ? " · 支持度 " + (v.stanceScore > 0 ? "+" : "") + Math.round(v.stanceScore * 100) + "%" : "");
  $("detail").querySelector("h1").textContent = v.label;
  renderMetaStrip(v);
  $("story").textContent = v.story ? "AI 视角解读 · " + v.story : "以下为检索材料中的原文片段。";
  $("detail").querySelector("blockquote").textContent = v.quote;

  const citation = $("citation"), p = citation.querySelector("p"), text = v.source.text || "", offset = text.indexOf(v.quote);
  citation.open = false;
  citation.hidden = offset < 0 || !v.quote;
  p.replaceChildren();
  if (!citation.hidden) {
    const highlight = document.createElement("mark");
    highlight.textContent = v.quote;
    p.append(text.slice(0, offset), highlight, text.slice(offset + v.quote.length));
  }

  const link = $("source");
  link.removeAttribute("href");
  const replyLink = $("openZhihuReply");
  replyLink.removeAttribute("href");
  try {
    const u = new URL(v.source.url);
    if (u.protocol === "https:") {
      link.href = u.href;
      replyLink.href = u.href;
    }
  } catch {}
  link.textContent = [v.source.author, cleanBadge(v.source.authorBadge), link.hasAttribute("href") ? new URL(link.href).hostname + " 原文 ↗" : "检索摘要"].filter(Boolean).join(" · ");

  $("condition").value = "";
  $("out").textContent = "";
  $("simulate").querySelector("button").disabled = false;
  $("prompts").replaceChildren();
  for (const prompt of (Array.isArray(v.whatIfPrompts) && v.whatIfPrompts.length ? v.whatIfPrompts : ["如果经济压力减轻", "如果时间更充裕"]).slice(0, 2)) {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = prompt;
    b.onclick = () => { $("condition").value = prompt; $("simulate").requestSubmit(); };
    $("prompts").append(b);
  }

  const currentQuestion = question;
  const save = $("save");
  save.disabled = !v.quote || !currentQuestion;
  save.textContent = "保存到我的信息世界";
  memories().then(rows => {
    if (displayed === v && question === currentQuestion &&
      rows.some(row => row.question === currentQuestion && row.quote === v.quote)) {
      save.textContent = "已保存到我的信息世界 ✓";
    }
  }).catch(() => {});
}

$("back").onclick = () => {
  closeOverlays();
  if (selected >= 0) $("labels").children[selected]?.focus();
};

document.addEventListener("keydown", e => {
  if (e.key === "Escape" && !$("radar").open && !$("gap").open && !$("blindTest").open && !$("detail").hidden) {
    $("back").click();
  }
});

$("simulate").onsubmit = async event => {
  event.preventDefault();
  simulation?.abort();
  const controller = new AbortController();
  simulation = controller;
  const button = $("simulate").querySelector("button");
  const view = displayed;
  if (!view) return;
  const topic = question;
  const condition = $("condition").value.trim();
  const material = sessionId
    ? { sessionId, sourceId: view.source.id }
    : { evidence: view.source.text };

  button.disabled = true;
  $("out").textContent = "正在推演…";
  try {
    const response = await fetch(api, {
      method: "POST",
      signal: controller.signal,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ topic, condition, ...material })
    });
    const data = await response.json();
    if (!response.ok) throw Error(data.error || "推演失败");
    if (controller.signal.aborted) return;
    lastCondition = condition;
    lastSimulation = String(data.simulation);
    logActivity("followup", topic, {
      ...sourceDetails(view),
      label: condition,
      quote: data.quote || view.quote
    });

    const output = $("out");
    output.textContent = "AI 模拟 · ";
    const result = String(data.simulation);
    for (let offset = 0; offset < result.length; offset += 8) {
      if (controller.signal.aborted) return;
      output.textContent += result.slice(offset, offset + 8);
      await new Promise(resolve => setTimeout(resolve, 16));
    }
    if (controller.signal.aborted) return;
    if (data.quote) output.textContent += "\n材料依据：“" + data.quote + "”";
    if (Number.isFinite(data.newStanceScore)) {
      $("stance").value = Math.round(data.newStanceScore * 100);
      panorama = false;
      tune();
      output.textContent += "（立场光谱已移至 " + $("stance").value + "%）";
    }
  } catch (error) {
    if (!controller.signal.aborted) $("out").textContent = error.message;
  } finally {
    if (!controller.signal.aborted) button.disabled = false;
  }
};

async function generateDraft(mode) {
  const view = displayed;
  if (!view || !question) return;
  draftCtrl?.abort();
  const ctrl = new AbortController();
  draftCtrl = ctrl;
  $("draftWrap").hidden = false;
  $("draftText").value = "";
  $("draftState").textContent = mode === "question" ? "正在起草带条件的礼貌追问…" : "正在起草有据可查的补充评论…";
  $("draftComment").disabled = true;
  $("draftQuestion").disabled = true;
  try {
    const res = await fetch(api, {
      method: "POST",
      signal: ctrl.signal,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "draft-reply",
        topic: question,
        mode,
        quote: view.quote,
        author: view.source?.author || "",
        condition: lastCondition || $("condition").value.trim(),
        simulation: lastSimulation,
        label: view.label
      })
    });
    const data = await res.json();
    if (!res.ok) throw Error(data.error || "草稿生成失败");
    if (ctrl.signal.aborted) return;
    $("draftText").value = data.draft;
    $("draftState").textContent = "草稿已生成，可自由修改后复制发往知乎。";
  } catch (err) {
    if (!ctrl.signal.aborted) $("draftState").textContent = err.message;
  } finally {
    if (draftCtrl === ctrl) {
      $("draftComment").disabled = false;
      $("draftQuestion").disabled = false;
    }
  }
}

$("draftComment").onclick = () => generateDraft("comment");
$("draftQuestion").onclick = () => generateDraft("question");
$("copyDraft").onclick = async () => {
  const text = $("draftText").value.trim();
  if (!text) return;
  try {
    await navigator.clipboard.writeText(text);
    $("draftState").textContent = "✓ 已复制到剪贴板，可点击右侧链接前往知乎粘贴。";
  } catch {
    $("draftText").select();
    $("draftState").textContent = "已全选草稿，请按 Ctrl+C 复制。";
  }
};

$("save").onclick = async () => {
  const view = displayed;
  if (!view?.quote || !question) return;
  const button = $("save");
  button.disabled = true;
  try {
    await savePerspective(question, sourceDetails(view));
    if (displayed === view) button.textContent = "已保存到我的信息世界 ✓";
  } catch {
    if (displayed === view) button.textContent = "保存失败，点击重试";
  } finally {
    if (displayed === view) button.disabled = false;
  }
};

/* --- Cognitive Double-Blind Experiment (去滤镜盲测) --- */
let blindOrder = [], blindCursor = 0, blindCurrent = null, blindOpposite = null;

function formatStanceText(val) {
  if (val > 25) return "认同（+" + val + "%）";
  if (val < -25) return "反对（" + val + "%）";
  return "中立/观望（" + (val > 0 ? "+" : "") + val + "%）";
}

function pickBlindCandidates() {
  return [...views]
    .filter(v => v.quote && v.quote.length >= 12)
    .sort((a, b) => {
      const scoreA = (a.source?.authorBadge ? 4 : 0) + (a.source?.authorHeadline ? 3 : 0) +
        (Number(a.source?.upvotes) > 0 ? 2 : 0) + (Number.isFinite(a.stanceScore) ? Math.abs(a.stanceScore) : 0);
      const scoreB = (b.source?.authorBadge ? 4 : 0) + (b.source?.authorHeadline ? 3 : 0) +
        (Number(b.source?.upvotes) > 0 ? 2 : 0) + (Number.isFinite(b.stanceScore) ? Math.abs(b.stanceScore) : 0);
      return scoreB - scoreA;
    });
}

function findOppositeView(target) {
  const others = views.filter(v => v !== target && v.quote);
  if (!others.length) return null;
  if (Number.isFinite(target.stanceScore)) {
    const scored = others.filter(v => Number.isFinite(v.stanceScore));
    if (scored.length) {
      scored.sort((a, b) => Math.abs(b.stanceScore - target.stanceScore) - Math.abs(a.stanceScore - target.stanceScore));
      return scored[0];
    }
  }
  return others[others.length - 1];
}

function loadBlindRound() {
  if (!blindOrder.length) return;
  blindCurrent = blindOrder[blindCursor % blindOrder.length];
  blindOpposite = findOppositeView(blindCurrent);
  $("blindStage1").hidden = false;
  $("blindStage2").hidden = true;
  $("blindResult").hidden = true;
  $("blindPreview").textContent = blindCurrent.preview || blindCurrent.label;
  $("blindQuote").textContent = "“" + blindCurrent.quote + "”";
  $("blindSlider").value = 0;
  $("blindValue").textContent = formatStanceText(0);
  for (const btn of $("blindDeltaGroup").querySelectorAll("button")) btn.classList.remove("chosen");
}

$("blindSlider").oninput = () => {
  $("blindValue").textContent = formatStanceText(Number($("blindSlider").value));
};

$("blindOpen").onclick = () => {
  blindOrder = pickBlindCandidates();
  if (!blindOrder.length) return;
  blindCursor = 0;
  closeOverlays("blind");
  loadBlindRound();
  $("blindTest").showModal();
};

$("blindClose").onclick = () => $("blindTest").close();
$("blindNext1").onclick = () => { blindCursor++; loadBlindRound(); };
$("blindNext2").onclick = () => { blindCursor++; loadBlindRound(); };

$("blindReveal").onclick = () => {
  if (!blindCurrent) return;
  const s = blindCurrent.source || {};
  $("blindStage1").hidden = true;
  $("blindStage2").hidden = false;
  $("revealWorld").textContent = (blindCurrent.worldName || blindCurrent.label) +
    (Number.isFinite(blindCurrent.stanceScore)
      ? " · 立场坐标 " + (blindCurrent.stanceScore > 0 ? "+" : "") + Math.round(blindCurrent.stanceScore * 100) + "%"
      : "");
  const badge = cleanBadge(s.authorBadge);
  $("revealAuthor").textContent = (s.author || "匿名/公开来源") + (badge ? " · " + badge : "");
  $("revealHeadline").textContent = s.authorHeadline
    ? "答主简介（注意潜在立场或商业利益）：" + s.authorHeadline
    : "答主未填写公开简介";
  const stats = $("revealStats");
  stats.replaceChildren();
  const items = [
    Number.isFinite(s.upvotes) ? s.upvotes + " 人赞同" : "赞同数未公开",
    Number.isFinite(s.commentCount) ? s.commentCount + " 条评论" : null,
    s.authorityLevel ? "知乎权威度 L" + s.authorityLevel : null,
    "你的盲测初判：" + formatStanceText(Number($("blindSlider").value))
  ].filter(Boolean);
  for (const txt of items) {
    const chip = document.createElement("span");
    chip.className = "meta-chip";
    chip.textContent = txt;
    stats.append(chip);
  }
  if (blindOpposite) {
    $("revealCounter").hidden = false;
    $("counterQuote").textContent = "“" + blindOpposite.quote + "”";
    $("counterMeta").textContent = [
      blindOpposite.label,
      blindOpposite.source?.author,
      Number.isFinite(blindOpposite.source?.upvotes) ? blindOpposite.source.upvotes + " 赞同" : null
    ].filter(Boolean).join(" · ");
    $("jumpCounter").onclick = () => {
      const target = blindOpposite;
      $("blindTest").close();
      globe.focusView(target);
      openDetail(target);
    };
  } else {
    $("revealCounter").hidden = true;
  }
};

$("blindDeltaGroup").onclick = async e => {
  const btn = e.target.closest("button[data-shift]");
  if (!btn || !blindCurrent) return;
  for (const b of $("blindDeltaGroup").querySelectorAll("button")) b.classList.toggle("chosen", b === btn);
  const shift = btn.dataset.shift;
  const blindScore = Number($("blindSlider").value);
  const s = blindCurrent.source || {};
  const signalText = [s.author, cleanBadge(s.authorBadge), Number.isFinite(s.upvotes) ? s.upvotes + "赞" : ""].filter(Boolean).join(" / ");
  const messages = {
    steady: "独立判断稳定：你在揭晓「" + (signalText || "答主信号") + "」后维持了盲测初判（" + formatStanceText(blindScore) + "），有效抵御了社会信号带来的从众偏移。",
    up: "检测到正向社会背书影响：看到「" + (signalText || "答主背景与赞同数") + "」后你的认同上升。建议继续点击上方「对立原声」，对照不同处境的真实约束。",
    down: "成功识别潜在立场滤镜：揭晓「" + (signalText || "答主背景") + "」与对立原声后你下调了认同。这正是去滤镜双盲实验的价值——先看论点，再审视说话人的位置。"
  };
  const labelMap = {
    steady: "去滤镜盲测：维持独立判断（初判 " + blindScore + "%）",
    up: "去滤镜盲测：受社会信号背书影响认同上升（初判 " + blindScore + "%）",
    down: "去滤镜盲测：识别立场滤镜后下调认同（初判 " + blindScore + "%）"
  };
  $("blindResult").textContent = messages[shift] + " 已自动记入你的「我的信息世界」认知档案。";
  $("blindResult").hidden = false;
  if (question) {
    logActivity("blindtest", question, {
      ...sourceDetails(blindCurrent),
      label: labelMap[shift]
    });
  }
};

/* --- Memory Radar --- */
let comparison;
$("memory").onclick = async () => {
  closeOverlays("radar");
  comparison?.abort();
  $("comparison").textContent = "";
  $("compare").hidden = true;
  $("memories").textContent = "正在读取收藏…";
  $("radar").showModal();
  let rows;
  try {
    rows = await memories();
  } catch {
    $("memories").textContent = "无法读取收藏，请检查浏览器存储权限。";
    return;
  }
  $("compare").hidden = rows.length < 2;
  $("compare").disabled = false;
  $("memories").textContent = rows.length ? "" : "尚未收藏视角。探索时可在卡片详情中保存。";
  for (const [i, r] of rows.entries()) {
    const label = document.createElement("label"), box = document.createElement("input");
    box.type = "checkbox";
    box.value = i;
    label.append(box, r.question + " · " + r.label);
    const q = document.createElement("blockquote");
    q.textContent = r.quote;
    $("memories").append(label, q);
  }
  $("compare").onclick = async () => {
    const items = Array.from($("memories").querySelectorAll(":checked"), box => ({
      question: rows[box.value].question,
      quote: rows[box.value].quote
    }));
    if (items.length < 2 || items.length > 6) {
      $("comparison").textContent = "请选择 2 至 6 条摘录。";
      return;
    }
    const ctrl = new AbortController();
    comparison = ctrl;
    $("compare").disabled = true;
    $("comparison").textContent = "正在比较所选摘录…";
    try {
      const response = await fetch(api, {
        method: "POST",
        signal: ctrl.signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "compare", items })
      });
      const result = await response.json();
      if (!response.ok) throw Error(result.error);
      $("comparison").textContent = result.findings
        .map(f => f.explanation + "\n《" + items[f.index].question + "》：" + f.quote)
        .join("\n\n") || "所选材料缺少可核查的共同依据。";
    } catch (err) {
      if (!ctrl.signal.aborted) $("comparison").textContent = err.message;
    } finally {
      if (!ctrl.signal.aborted) $("compare").disabled = false;
    }
  };
};
$("radar").onclose = () => comparison?.abort();
$("closeRadar").onclick = () => $("radar").close();

/* --- Evidence Blind-Spot Checker --- */
$("gapOpen").onclick = () => { closeOverlays("gap"); $("gap").showModal(); };
$("gapClose").onclick = () => $("gap").close();

$("suggest").onclick = async () => {
  const run = session, box = $("suggestions");
  $("suggest").disabled = true;
  box.textContent = "正在阅读原有材料，寻找值得核查的具体条件…";
  try {
    const res = await fetch(api, {
      method: "POST",
      signal: run.signal,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "suggest", topic: question, sessionId })
    });
    const data = await res.json();
    if (run !== session) return;
    if (!res.ok) throw Error(data.error);
    box.replaceChildren();
    const intro = document.createElement("p");
    intro.textContent = data.suggestions.length
      ? "以下为从已有来源提炼的候选条件（点击填入下方输入框，再点「核查并补搜」）："
      : "现有材料不足以提出具体条件，可以直接输入你想核查的条件。";
    box.append(intro);
    for (const row of data.suggestions) {
      const card = document.createElement("div");
      card.className = "suggestion-item";
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = "+ " + row.condition;
      b.onclick = () => { $("gapCondition").value = row.condition; $("gapCondition").focus(); };
      const clue = document.createElement("div");
      clue.className = "suggestion-clue";
      const a = document.createElement("a");
      a.href = row.url;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      a.textContent = "线索来源 ↗";
      clue.append("原文线索：“" + row.quote + "” ", a);
      card.append(b, clue);
      box.append(card);
    }
  } catch (err) {
    if (session === run) box.textContent = err.message;
  } finally {
    if (session === run) $("suggest").disabled = false;
  }
};

$("gapForm").onsubmit = async event => {
  event.preventDefault();
  const run = session;
  const button = $("gapForm").querySelector("button");
  const condition = $("gapCondition").value.trim();
  if (button.disabled) return;
  button.disabled = true;
  $("gapResults").replaceChildren();
  $("suggestions").replaceChildren();
  $("gapState").textContent = "正在逐条核查当前来源；覆盖不足时将定向检索一次…";
  try {
    const response = await fetch(api, {
      method: "POST",
      signal: run.signal,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ topic: question, condition, sessionId, action: "investigate" })
    });
    const data = await response.json();
    if (run !== session) return;
    if (!response.ok) throw Error(data.error || "补搜失败");
    const evidence = data.added[0] || data.before[0];
    logActivity("followup", question, {
      ...(evidence ? sourceDetails(evidence) : {}),
      label: condition,
      origin: snapshot ? "evidence-snapshot" : "explore"
    });

    const state = [
      snapshot ? "来源为保存的知乎检索快照。" : "",
      "原有 " + data.total + " 份来源中，" + data.before.length + " 份直接讨论该条件。"
    ];
    if (data.query) {
      const displayQuery = data.query.length > 52 ? data.query.slice(0, 52) + "…" : data.query;
      state.push((snapshot ? "快照内核查「" : "定向检索「") + displayQuery + "」。");
      if (data.completed) {
        state.push("排除 " + data.duplicates + " 份重复来源，新增 " + data.added.length + " 份可核验原文。");
      }
    }
    $("gapState").textContent = state.join("") + data.reason;
    if (data.added.length) {
      $("foot").textContent = views.length + data.added.length + " 个来源视角 · 拖动旋转 / 滚轮缩放";
    }
    for (const [heading, items] of [["新增原文", data.added], ["原有依据", data.before]]) {
      if (!items.length) continue;
      const title = document.createElement("h3");
      title.textContent = heading;
      $("gapResults").append(title);
      for (const view of items) {
        if (heading === "新增原文") {
          view.label = "补搜 · " + view.label;
          putView(view);
        }
        const quote = document.createElement("blockquote");
        quote.textContent = view.quote;
        const link = document.createElement("a");
        link.href = view.source.url;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        link.textContent = (view.source.author || link.hostname) + " · 查看原文 ↗";
        link.addEventListener("click", () => logActivity("source-open", question, sourceDetails(view)));
        $("gapResults").append(quote, link);
      }
    }
  } catch (error) {
    if (run === session) $("gapState").textContent = error.message;
  } finally {
    if (run === session) button.disabled = false;
  }
};

const incoming = new URLSearchParams(location.hash.slice(1)).get("question");
if (incoming) {
  $("topic").value = incoming.slice(0, 240);
  $("ask").requestSubmit();
}
