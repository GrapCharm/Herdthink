import { residents, sourceLink } from "./world-perspectives.js";

export function updateComparison(rows) {
  const panel = document.getElementById("language-sources");
  const output = document.getElementById("language-findings");
  const button = document.getElementById("compare-sources");
  panel.replaceChildren();
  output.replaceChildren();
  const materials = residents(rows);
  const boxes = materials.map(person => {
    const wrapper = document.createElement("label");
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    wrapper.append(checkbox, person.quote);
    panel.append(wrapper);
    return checkbox;
  });
  button.disabled = true;
  function selection() {
    return materials.filter((person, index) => boxes[index].checked);
  }
  panel.onchange = () => {
    const count = selection().length;
    button.disabled = count < 2 || count > 6;
  };
  if (materials.length < 2) panel.textContent = "查看两份含引文的材料后即可对照。";
  button.onclick = async () => {
    const selected = selection();
    const result = document.createElement("div");
    output.replaceChildren(result);
    result.textContent = "正在对照原文…";
    try {
      const response = await fetch("./api/perspectives", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "compare",
          items: selected.map(({ question, quote }) => ({ question, quote: quote.slice(0, 2000) }))
        })
      });
      const data = await response.json();
      if (!response.ok) throw Error(data.error || "对照失败，请重试。");
      result.replaceChildren();
      for (const finding of data.findings) {
        const article = document.createElement("article");
        const quote = document.createElement("blockquote");
        quote.textContent = finding.quote;
        article.append(finding.explanation, quote);
        const link = sourceLink(selected[finding.index]);
        if (link) article.append(link);
        result.append(article);
      }
      if (!data.findings.length) result.textContent = "现有材料缺少可逐字核查的比较依据。";
    } catch (error) {
      result.textContent = error.message;
    }
  };
}
