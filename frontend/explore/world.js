import { enableTrending } from "./world-trending.js?v=s3-1";
import { topicEditor } from "./world-topics.js";
import { setupImport } from "./world-import.js";
import { updateComparison } from "./world-comparison.js";
import { createMap } from "./world-map.js";
import { periodReport } from "./world-report.js";
import { frontierQuestions, snapshot, worldChanges } from "./world-model.js";
import { residents, residentCard, sourceLink } from "./world-perspectives.js";
import {
  activities,
  deleteActivity,
  importActivities,
  importLegacyMemories,
  onWorldChange,
  recordActivity,
  updateActivity,
  updateActivityTopics
} from "./world-store.js";

const element = id => document.getElementById(id);
const names = {
  collection: "导入知乎收藏",
  creation: "导入本人创作",
  following: "导入关注的创作者",
  folder: "导入公开收藏夹",
  agree: "明确认同",
  "source-open": "打开原文",
  search: "提出问题",
  view: "查看视角",
  save: "保存证据",
  followup: "改变条件",
  blindtest: "去滤镜双盲实验",
  judgment: "本人确认的判断"
};

function demoArchiveRows() {
  const now = Date.now();
  const day = 86400000;
  return [
    {
      id: "demo-world:1",
      at: now - 14 * day,
      kind: "save",
      question: "AI 会取代程序员吗",
      label: "工程复杂性与责任归属视角",
      story: "AI 能加速样板代码编写，但线上故障定位、需求澄清与系统边界责任仍由工程师承担。",
      quote: "写代码只占研发工作的一小部分，真正不可替代的是在模糊需求下权衡架构成本并为线上事故兜底。",
      author: "大厂基础设施工程师（示例）",
      background: "软件工程从业者",
      prompts: ["如果团队引入自动化回归与灰度回滚", "针对 0-3 年初级研发岗位"],
      url: "https://www.zhihu.com/search?type=content&q=AI+%E4%BC%9A%E5%8F%96%E4%BB%A3%E7%A8%8B%E5%BA%8F%E5%91%98%E5%90%97&utm_medium=openapi_platform",
      origin: "demo-world"
    },
    {
      id: "demo-world:2",
      at: now - 14 * day + 3600000,
      kind: "judgment",
      question: "AI 会取代程序员吗",
      label: "V1 初始判断：AI 只是提效插件，短期不会改变研发岗位结构。",
      origin: "demo-world"
    },
    {
      id: "demo-world:3",
      at: now - 9 * day,
      kind: "save",
      question: "AI 会取代程序员吗",
      parentQuestion: "AI 会取代程序员吗",
      label: "初级岗位收缩与就业门槛上移",
      story: "企业用资深工程师配 AI 替代外包与初级 CRUD 岗位，冲击最先体现在校招门槛。",
      quote: "AI didn't eliminate engineering teams, it compressed junior hiring pipelines while raising expectations for system design.",
      author: "Engineering Manager（英文社区对照示例）",
      background: "Overseas Tech Forum",
      prompts: ["如果应届生具备全栈交付与评测能力"],
      url: "https://www.zhihu.com/search?type=content&q=AI+%E5%88%9D%E7%BA%A7%E7%A8%8B%E5%BA%8F%E5%91%98+%E6%A0%A1%E6%8B%9B&utm_medium=openapi_platform",
      origin: "demo-world"
    },
    {
      id: "demo-world:4",
      at: now - 6 * day,
      kind: "view",
      question: "计算机该不该读博",
      parentQuestion: "AI 会取代程序员吗",
      label: "机会成本与学术回报权衡",
      story: "本科直博需对比 5 年工业界复利与顶会强导稀缺门槛，不能仅凭情绪做决定。",
      quote: "如果拿不到强导与稳定算力资源，读博的 5 年时间成本和延毕焦虑很容易吞噬预期收益。",
      author: "过来人博士生（示例）",
      background: "计算机博士",
      prompts: ["如果拿到顶会强导全奖 Offer", "如果家庭需要尽早稳定收入"],
      url: "https://www.zhihu.com/search?type=content&q=%E8%AE%A1%E7%AE%97%E6%9C%BA%E8%AF%A5%E4%B8%8D%E8%AF%A5%E8%AF%BB%E5%8D%9A&utm_medium=openapi_platform",
      origin: "demo-world"
    },
    {
      id: "demo-world:5",
      at: now - 4 * day,
      kind: "blindtest",
      question: "计算机该不该读博",
      label: "去滤镜盲测：识别机构号滤镜后下调认同（初判 +65%）",
      quote: "在人工智能与芯片等高端领域，博士学位仍是突破职业天花板的关键通行证。",
      author: "申博咨询机构号（示例）",
      background: "已认证机构号",
      url: "https://www.zhihu.com/search?type=content&q=%E8%AE%A1%E7%AE%97%E6%9C%BA%E8%AF%BB%E5%8D%9A+%E8%96%AA%E8%B5%84&utm_medium=openapi_platform",
      origin: "demo-world"
    },
    {
      id: "demo-world:6",
      at: now - 2 * day,
      kind: "save",
      question: "香港工作住深圳跨城通勤值得吗",
      parentQuestion: "计算机该不该读博",
      label: "大湾区跨城通勤成本与加班边界",
      story: "租金差与生活品质提升明显，但高度依赖岗位是否准点下班与口岸通勤时长。",
      quote: "住福田口岸附近能省下近一半房租，但前提是香港岗位不频繁加班到晚十点，否则精力损耗会迅速反噬。",
      author: "深港双城通勤者（示例）",
      background: "大湾区金融科技从业者",
      prompts: ["如果香港岗位支持每周两天远程办公", "如果工作地点在港岛中环而非科学园"],
      url: "https://www.zhihu.com/search?type=content&q=%E9%A6%99%E6%B8%AF%E5%B7%A5%E4%BD%9C%E4%BD%8F%E6%B7%B1%E5%9C%B3%E8%B7%A8%E5%9F%8E%E9%80%9A%E5%8B%A4&utm_medium=openapi_platform",
      origin: "demo-world"
    },
    {
      id: "demo-world:7",
      at: now - 1 * day,
      kind: "judgment",
      question: "AI 会取代程序员吗",
      label: "V2 更新判断：AI 不会整体消灭程序员，但正在重构岗位的“初级入口”与工程责任边界，必须建立跨领域系统设计能力。",
      origin: "demo-world"
    }
  ];
}

function textElement(tag, value) {
  const node = document.createElement(tag);
  node.textContent = value;
  return node;
}

let historyRows = [];
let selectedRegion;
let historical;
let initialTime = -Infinity;
const renderMap = createMap(element("continent-map"), name => {
  selectedRegion = name;
  showRegion();
});

function explorationLink(question, label, from) {
  const params = new URLSearchParams({ question });
  if (from && from !== question) params.set("from", from);
  const link = textElement("a", label);
  link.href = "./#" + params;
  return link;
}

function roadName(road) {
  return road.from + " → " + road.to;
}

function showWorld() {
  const cutoff = Number(element("cutoff").value);
  const baseline = element("baseline").value;
  const start = baseline === "initial" ? initialTime : Number(baseline);
  const current = snapshot(historyRows);
  historical = cutoff === Infinity ? current : snapshot(historyRows, cutoff);
  if (!historical.groups.has(selectedRegion)) selectedRegion = undefined;
  renderMap(historical, current, selectedRegion);
  element("map-state").textContent = historical.groups.size
    ? "点击任意知识大陆查看相关议题、来源与观点居民。连接线可追溯跨领域探索路径。"
    : "提出一个问题、连接知乎导入，或点击上方「载入示例信息世界」即刻预览地图。";

  const diff = element("difference");
  if (start > cutoff) {
    diff.textContent = "请选择不晚于地图时间点的对照起点。";
  } else {
    const previous = start === cutoff ? historical : snapshot(historyRows, start);
    const change = worldChanges(previous, historical);
    const activityCount = historical.rows.length - previous.rows.length;
    diff.replaceChildren(textElement("p", "期间新增 " + activityCount + " 条活动、" +
      change.sources.length + " 个来源。"));
    diff.append(textElement("p", "新增领域：" + (change.areas.join("、") || "无") +
      "。新增连接：" + (change.roads.map(roadName).join("、") || "无") + "。"));
    if (change.sources.length) {
      const list = document.createElement("details");
      list.append(textElement("summary", "查看新增来源"));
      for (const row of change.sources) {
        const link = sourceLink(row, row.title || row.label);
        if (link) {
          const line = document.createElement("p");
          line.append(link);
          list.append(line);
        }
      }
      diff.append(list);
    }
  }
  showRegion();
}

function showRegion() {
  const detail = element("region");
  detail.replaceChildren();
  const records = historical.groups.get(selectedRegion);
  if (!records) return;
  detail.append(textElement("h3", selectedRegion));
  const questions = [...new Set(records.map(row => row.question))].reverse();
  const sources = snapshot(records).sources;
  const days = new Set(records.map(row => new Date(row.at).toLocaleDateString()));
  detail.append(textElement("p", "有 " + questions.length + " 个相关议题、" +
    sources.size + " 个可追溯来源，覆盖 " + days.size + " 个活动日。"));
  detail.append(explorationLink(selectedRegion, "继续探索这个领域 ↗", questions[0]));

  const questionList = document.createElement("ul");
  for (const question of questions) {
    const item = document.createElement("li");
    const button = textElement("button", question);
    button.type = "button";
    button.onclick = () => {
      element("topic").value = question;
      showActivity();
      element("history-title").scrollIntoView();
    };
    item.append(button);
    questionList.append(item);
  }
  detail.append(questionList);

  if (sources.size) {
    const materials = document.createElement("details");
    materials.append(textElement("summary", "相关原文与创作者"));
    for (const row of sources.values()) {
      const link = sourceLink(row, row.title || row.label);
      if (!link) continue;
      const line = document.createElement("p");
      line.append(link);
      materials.append(line);
    }
    detail.append(materials);
  }
  for (const road of historical.roads.values()) {
    if (road.from !== selectedRegion && road.to !== selectedRegion) continue;
    const path = document.createElement("details");
    path.append(textElement("summary", roadName(road)));
    for (const event of road.events) {
      const item = textElement("p", [event.parentQuestion, event.question, event.label, event.quote]
        .filter(Boolean).join(" · "));
      const link = sourceLink(event);
      if (link) item.append(" ", link);
      path.append(item);
    }
    detail.append(path);
  }
  const voices = residents(records);
  if (voices.length) detail.append(textElement("h4", "观点居民"));
  for (const voice of voices) detail.append(residentCard(voice));
}

function showFrontier() {
  const panel = element("frontier");
  panel.replaceChildren();
  const candidates = frontierQuestions(historyRows);
  for (const { question, prompt, row } of candidates) {
    const card = document.createElement("article");
    card.append(explorationLink(question, prompt + " ↗", row.question),
      textElement("p", "来自《" + row.question + "》的材料：" + row.quote.slice(0, 90)));
    panel.append(card);
  }
  if (!candidates.length) {
    panel.textContent = "打开一条带引文的视角（或载入示例世界）后，这里会展示可以继续探索的相关盲区问题。";
  }
}

function showReport() {
  const period = element("period").value;
  const day = element("report-date").value;
  const reference = day ? new Date(day + "T12:00:00") : new Date();
  const summary = periodReport(historyRows, period, reference);
  const report = element("report");
  report.replaceChildren(textElement("p", "本期探索 " + summary.questions.length +
    " 个问题，新增领域：" + (summary.areas.join("、") || "无")));
  const groups = [
    ["持续探索的问题", summary.returning],
    ["新建立的连接", summary.roads.map(roadName)],
    ["新接触的观点", summary.voices.map(row => [row.label, row.author, row.quote].filter(Boolean).join(" · "))],
    ["主动保存的材料", summary.evidence.map(row => row.quote || row.label)],
    ["下一步可以探索", summary.next]
  ];
  for (const [heading, values] of groups) {
    if (!values.length) continue;
    const section = document.createElement("details");
    section.append(textElement("summary", heading + "（" + values.length + "）"));
    for (const value of values) section.append(textElement("p", value));
    report.append(section);
  }
  for (const { current, previous } of summary.judgments) {
    const section = document.createElement("article");
    section.append(textElement("h3", current.question));
    if (previous) section.append(textElement("p", "上一次记录：" + previous.label));
    section.append(textElement("p", "本人确认的判断：" + current.label));
    report.append(section);
  }
}

element("baseline").onchange = showWorld;
element("report-date").onchange = showReport;
element("period").onchange = showReport;
element("cutoff").onchange = showWorld;

element("load-demo-world").onclick = async () => {
  const btn = element("load-demo-world");
  btn.disabled = true;
  try {
    await importActivities(demoArchiveRows());
    await refresh();
  } finally {
    btn.disabled = false;
  }
};

element("clear-demo-world").onclick = async () => {
  const demoRows = historyRows.filter(row => row.origin === "demo-world");
  for (const row of demoRows) await deleteActivity(row.id);
  await refresh();
};

let refreshVersion = 0;
async function refresh() {
  const version = ++refreshVersion;
  const rows = await activities();
  if (version !== refreshVersion) return;
  element("pause").checked = localStorage.getItem("world-paused") === "yes";
  historyRows = rows;
  const hasDemo = rows.some(row => row.origin === "demo-world");
  element("clear-demo-world").hidden = !hasDemo;
  element("load-demo-world").textContent = hasDemo
    ? "已载入示例信息世界 ✓"
    : "✦ 载入示例信息世界（免登录 1 秒预览）";

  const included = rows.filter(row => !row.excluded);
  initialTime = included.at(-1)?.at ?? -Infinity;
  const times = new Set(included.flatMap(row => [
    row.at,
    ...(row.topicHistory || []).map(revision => revision.at)
  ]));
  const options = [...times].sort((left, right) => right - left)
    .map(time => [new Date(time).toLocaleString(), String(time)]);
  selectTime(element("cutoff"), [["当前世界", "Infinity"], ...options], "Infinity");
  selectTime(element("baseline"), [
    ["首次记录后的世界", "initial"],
    ["首次记录前", "-Infinity"],
    ...options
  ], "initial");
  showWorld();
  showReport();
  showFrontier();
  updateComparison(rows);
  const selector = element("topic");
  const previous = selector.value;
  const questions = [...new Set(rows.map(row => row.question))];
  selector.replaceChildren(...questions.map(question => new Option(question, question)));
  if (questions.includes(previous)) selector.value = previous;
  showActivity();
}

function selectTime(select, choices, fallback) {
  const previous = select.value;
  select.replaceChildren(...choices.map(([label, value]) => new Option(label, value)));
  select.value = choices.some(([, value]) => value === previous) ? previous : fallback;
}

function showActivity() {
  const selector = element("topic");
  const list = element("events");
  list.replaceChildren();
  element("reflection").hidden = !selector.value;
  if (!selector.value) {
    list.textContent = "从平行视角提出第一个问题，或点击顶部「载入示例信息世界」即刻体验认知足迹。";
  }
  for (const row of historyRows.filter(item => item.question === selector.value)) {
    const card = document.createElement("article");
    const importKinds = ["following", "creation", "collection", "folder"];
    let timeLabel = row.origin === "legacy-radar" ? "记忆雷达导入于 " : "";
    if (importKinds.includes(row.kind)) timeLabel = "知乎数据导入于 ";
    if (row.origin === "demo-world") timeLabel = "[示例档案] 记录于 ";
    card.append(textElement("small", timeLabel + new Date(row.at).toLocaleString()));
    if (row.sourceAt && row.sourceTimeKind) {
      card.append(textElement("p", row.sourceTimeKind + "：" + new Date(row.sourceAt).toLocaleString()));
    }
    if (row.origin === "zhihu-hot") card.append(textElement("p", "议题来自知乎热榜"));
    if (row.origin === "evidence-snapshot") card.append(textElement("p", "材料来自保存的知乎检索快照"));
    card.append(textElement("h3", names[row.kind] || row.kind));
    if (row.parentQuestion) card.append(textElement("p", "从《" + row.parentQuestion + "》继续探索"));
    if (row.label) card.append(textElement("p", row.label));
    if (row.context) card.append(textElement("p", "所属收藏夹：" + row.context));
    if (row.quote) card.append(textElement("blockquote", row.quote));
    const link = sourceLink(row, row.title);
    if (link) card.append(link, " ");
    card.append(topicEditor(row, async topics => {
      await updateActivityTopics(row.id, topics);
      await refresh();
    }));
    const inclusion = textElement("button", row.excluded ? "重新纳入画像" : "从画像中排除");
    inclusion.type = "button";
    inclusion.onclick = async () => {
      await updateActivity(row.id, { excluded: !row.excluded });
      await refresh();
    };
    card.append(inclusion);
    if (row.kind === "judgment") {
      const edit = textElement("button", "编辑判断");
      edit.type = "button";
      edit.onclick = async () => {
        const revised = window.prompt("修改这条个人判断", row.label);
        if (!revised?.trim()) return;
        await updateActivity(row.id, { label: revised.trim().slice(0, 1500) });
        await refresh();
      };
      card.append(edit);
    }
    const remove = textElement("button", "删除记录");
    remove.type = "button";
    remove.onclick = async () => {
      await deleteActivity(row.id);
      await refresh();
    };
    card.append(remove);
    list.append(card);
  }
}

element("topic").onchange = showActivity;
element("pause").checked = localStorage.getItem("world-paused") === "yes";
element("pause").onchange = () => {
  localStorage.setItem("world-paused", element("pause").checked ? "yes" : "no");
};
element("reflection").onsubmit = async event => {
  event.preventDefault();
  const label = element("judgment").value.trim();
  if (!label) return;
  await recordActivity("judgment", element("topic").value, { label });
  element("judgment").value = "";
  await refresh();
};
function showStorageError() {
  element("events").textContent = "浏览器本地数据库暂不可用，请检查存储权限。";
}

if (location.hash === "#oauth") {
  element("zhihu-import-box").open = true;
  element("zhihu-import-box").scrollIntoView({ behavior: "smooth" });
}

importLegacyMemories().then(refresh).catch(showStorageError);
setupImport(refresh);
enableTrending();
onWorldChange(() => refresh().catch(showStorageError));
window.addEventListener("storage", event => {
  if (event.key === "world-paused") element("pause").checked = event.newValue === "yes";
});
