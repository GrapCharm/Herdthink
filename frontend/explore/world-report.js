import { frontierQuestions, periodStart, snapshot, sourceIdentity, worldChanges } from "./world-model.js";

function identity(person) {
  return JSON.stringify([sourceIdentity(person.url) || person.author, person.quote]);
}

function uniquePerspectives(rows) {
  const result = new Map();
  for (const row of rows) {
    if (!row.quote || !["view", "save", "agree", "source-open", "collection"].includes(row.kind)) continue;
    result.set(identity(row), row);
  }
  return result;
}

export function periodReport(history, period, reference) {
  const start = periodStart(period, reference);
  const end = new Date(start);
  if (period === "week") end.setDate(end.getDate() + 7);
  if (period === "month") end.setMonth(end.getMonth() + 1);
  if (period === "year") end.setFullYear(end.getFullYear() + 1);
  const included = history.filter(row => !row.excluded && row.at < end.getTime());
  const prior = included.filter(row => row.at < start);
  const rows = included.filter(row => row.at >= start);
  const previous = snapshot(prior, start - 1);
  const current = snapshot(included, end.getTime() - 1);
  const change = worldChanges(previous, current);
  const before = new Set(prior.map(row => row.question));
  const questions = [...new Set(rows.filter(row =>
    ["search", "view", "source-open", "followup", "save"].includes(row.kind)
  ).map(row => row.question))];
  const oldVoices = uniquePerspectives(prior);
  const voices = [...uniquePerspectives(rows)].filter(([key]) => !oldVoices.has(key));
  const judgments = rows.filter(row => row.kind === "judgment").map(row => {
    const earlier = included.filter(item => item.kind === "judgment" &&
      item.question === row.question && item.at < row.at).sort((a, b) => b.at - a.at);
    return { current: row, previous: earlier[0] };
  });
  return {
    questions,
    returning: questions.filter(question => before.has(question)),
    areas: change.areas,
    roads: change.roads,
    voices: voices.map(([, row]) => row),
    evidence: rows.filter(row => row.kind === "save"),
    judgments,
    next: frontierQuestions(included).map(item => item.prompt)
  };
}
