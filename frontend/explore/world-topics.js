import { chosenTopics } from "./world-model.js";

export function topicEditor(row, commit) {
  const panel = document.createElement("details");
  const title = document.createElement("summary");
  title.textContent = "调整知识领域";
  const form = document.createElement("form");
  const topics = document.createElement("input");
  topics.placeholder = "用顿号分隔，最多三个";
  topics.setAttribute("aria-label", "知识领域");
  topics.value = chosenTopics(row).join("、");
  const submit = document.createElement("button");
  submit.textContent = "应用领域";
  submit.type = "submit";
  const suggest = document.createElement("button");
  suggest.type = "button";
  suggest.textContent = "将这条材料发给 AI 识别领域";
  const evidence = document.createElement("p");
  evidence.setAttribute("role", "status");
  suggest.onclick = async () => {
    suggest.disabled = true;
    try {
      const material = [row.question, row.label, row.quote].filter(Boolean).join("\n").slice(0, 2400);
      const response = await fetch("./api/perspectives", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "world-topic", material })
      });
      const data = await response.json();
      if (!response.ok) throw Error(data.error || "识别失败");
      if (!data.topics.length) {
        evidence.textContent = "材料中没有找到可核对的领域依据。";
        return;
      }
      topics.value = data.topics.map(item => item.name).join("、");
      evidence.textContent = data.topics.map(item => item.name + "：“" + item.quote + "”").join("；");
    } catch (error) {
      evidence.textContent = error.message;
    } finally {
      suggest.disabled = false;
    }
  };
  form.onsubmit = async event => {
    event.preventDefault();
    const names = topics.value.split(/[、,，]/).map(name => name.trim()).filter(Boolean);
    if (names.length > 3 || names.some(name => name.length > 12)) {
      evidence.textContent = "最多三个领域，每个领域最多十二字。";
      return;
    }
    const selected = [...new Set(names)];
    if (JSON.stringify(selected) === JSON.stringify(chosenTopics(row))) return;
    try {
      await commit(selected);
    } catch {
      evidence.textContent = "领域保存失败，请重试。";
    }
  };
  form.append(topics, submit, suggest, evidence);
  panel.append(title, form);
  return panel;
}
