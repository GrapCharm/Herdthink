// Stable region positions keep two observations of the same world comparable.
export const regions = [
  { name: "科技与工程", terms: /人工智能|软件|程序|编程|工程|算法|\bAI\b|coding/i, x: 190, y: 110 },
  { name: "职业与成长", terms: /职业|就业|工作|职场|招聘|薪资|求职|career/i, x: 410, y: 105 },
  { name: "教育与学习", terms: /教育|读博|研究生|学习|大学|学校|升学|博士|school/i, x: 590, y: 220 },
  { name: "社会与经济", terms: /经济|市场|企业|商业|社会|政策|成本|城市|大湾区|香港|深圳|跨境|econom/i, x: 390, y: 320 },
  { name: "生活与兴趣", terms: /生活|兴趣|家乡|老家|家庭|健康|运动|住房|旅行|通勤/i, x: 130, y: 290 },
  { name: "待归类议题", terms: null, x: 680, y: 80 }
];

export function chosenTopics(row, cutoff = Infinity) {
  const revisions = row.topicHistory || [];
  let revision;
  for (const item of revisions) {
    if (item.at <= cutoff) revision = item;
  }
  return revision?.topics ?? row.topics ?? [];
}

export function regionsOf(row, cutoff = Infinity) {
  const topics = chosenTopics(row, cutoff);
  if (topics.length) return topics;
  const material = [row.question, row.title, row.label, row.context, row.quote].filter(Boolean).join(" ");
  const found = regions.filter(region => region.terms?.test(material));
  return found.length ? found.map(region => region.name) : [regions.at(-1).name];
}

export function sourceIdentity(url) {
  if (!url) return "";
  try {
    const parsed = new URL(url);
    for (const key of [...parsed.searchParams.keys()]) {
      if (key.startsWith("utm_")) parsed.searchParams.delete(key);
    }
    return parsed.href;
  } catch {
    return "";
  }
}

export function snapshot(rows, cutoff = Infinity) {
  const groups = new Map();
  const roads = new Map();
  const sources = new Map();
  const latestQuestion = new Map();
  const visible = rows.filter(row => row.at <= cutoff && !row.excluded)
    .sort((left, right) => left.at - right.at);

  function connect(from, to, event) {
    if (from === to) return;
    const key = JSON.stringify([from, to]);
    if (!roads.has(key)) roads.set(key, { from, to, events: [] });
    const { events } = roads.get(key);
    if (events.at(-1) !== event) events.push(event);
  }

  for (const row of visible) {
    const [primary, ...related] = regionsOf(row, cutoff);
    for (const name of [primary, ...related]) {
      if (!groups.has(name)) groups.set(name, []);
      groups.get(name).push(row);
    }
    const source = sourceIdentity(row.url);
    if (source && !sources.has(source)) sources.set(source, row);
    if (["followup", "save"].includes(row.kind)) {
      for (const destination of related) connect(primary, destination, row);
    }
    const origin = latestQuestion.get(row.parentQuestion);
    if (origin) {
      for (const destination of [primary, ...related]) connect(origin, destination, row);
    }
    latestQuestion.set(row.question, primary);
  }
  return { groups, roads, sources, rows: visible };
}

export function worldChanges(previous, current) {
  return {
    areas: [...current.groups.keys()].filter(name => !previous.groups.has(name)),
    roads: [...current.roads].filter(([key]) => !previous.roads.has(key)).map(([, road]) => road),
    sources: [...current.sources].filter(([key]) => !previous.sources.has(key)).map(([, row]) => row)
  };
}

export function frontierQuestions(rows, limit = 3) {
  const included = rows.filter(row => !row.excluded);
  const visited = new Set(included.map(row => row.question));
  const candidates = new Map();
  for (const row of included) {
    if (!row.quote) continue;
    const prompts = Array.isArray(row.prompts)
      ? row.prompts.filter(prompt => typeof prompt === "string" && prompt.trim())
      : [];
    if (!prompts.length) {
      prompts.push("在不同条件下，「" + (row.label || row.question).slice(0, 50) + "」还成立吗？");
    }
    for (const value of prompts) {
      const prompt = value.trim();
      const question = (row.question.slice(0, 100) + "：" + prompt).slice(0, 240);
      if (visited.has(prompt) || visited.has(question) || candidates.has(question)) continue;
      candidates.set(question, { question, prompt, row });
      if (candidates.size === limit) return [...candidates.values()];
    }
  }
  return [...candidates.values()];
}

export function periodStart(period, now = new Date()) {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  if (period === "week") start.setDate(start.getDate() - (start.getDay() + 6) % 7);
  if (period === "month") start.setDate(1);
  if (period === "year") start.setMonth(0, 1);
  return start.getTime();
}
