import { sourceIdentity } from "./world-model.js";

const actions = new Map([
  ["view", "看过"],
  ["save", "保存过"],
  ["collection", "知乎收藏"],
  ["creation", "本人创作"],
  ["agree", "明确认同"],
  ["blindtest", "去滤镜盲测"],
  ["source-open", "打开过原文"]
]);

export function residents(rows) {
  const people = new Map();
  for (const row of rows) {
    if (!actions.has(row.kind) || !row.quote || row.excluded) continue;
    const key = JSON.stringify([row.question, sourceIdentity(row.url) || row.author, row.quote]);
    if (!people.has(key)) people.set(key, { ...row, actions: new Set(), visits: [] });
    const person = people.get(key);
    if (!person.story && row.story) person.story = row.story;
    person.actions.add(actions.get(row.kind));
    person.visits.push(row.at);
  }
  return [...people.values()];
}

export function sourceLink(row, title) {
  if (!row.url || !/^https:\/\//i.test(row.url)) return null;
  const link = document.createElement("a");
  link.href = row.url;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  link.textContent = [title, row.author, row.background, "查看原文 ↗"].filter(Boolean).join(" · ");
  return link;
}

export function residentCard(person) {
  const card = document.createElement("details");
  const summary = document.createElement("summary");
  summary.textContent = person.label || person.quote.slice(0, 35);
  const status = document.createElement("p");
  status.textContent = [...person.actions].join(" · ");
  const quote = document.createElement("blockquote");
  quote.textContent = person.quote;
  card.append(summary, status);
  if (person.story) {
    const story = document.createElement("p");
    story.textContent = "AI 摘要 · " + person.story;
    card.append(story);
  }
  card.append(quote);
  const link = sourceLink(person);
  if (link) card.append(link);
  const dates = document.createElement("p");
  dates.textContent = "接触记录：" + person.visits.map(time => new Date(time).toLocaleString()).join("、");
  card.append(dates);
  return card;
}
