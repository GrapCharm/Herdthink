export function enableTrending() {
  const button = document.getElementById("load-trending");
  const panel = document.getElementById("trending");
  button.onclick = async () => {
    button.disabled = true;
    panel.textContent = "正在读取知乎公共热议…";
    try {
      const response = await fetch("./api/zhihu/trending");
      const data = await response.json();
      if (!response.ok) throw Error(data.error || "热榜读取失败。");
      panel.replaceChildren();
      if (data.notice) {
        const tip = document.createElement("p");
        tip.className = "trending-notice";
        tip.textContent = data.notice;
        panel.append(tip);
      }
      for (const topic of data.topics || []) {
        const line = document.createElement("p");
        const explore = document.createElement("a");
        explore.href = "./#" + new URLSearchParams({ question: topic.title, origin: "zhihu-hot" });
        explore.textContent = "✦ " + topic.title;
        line.append(explore);
        if (topic.url?.startsWith("https://")) {
          const source = document.createElement("a");
          source.href = topic.url;
          source.target = "_blank";
          source.rel = "noopener noreferrer";
          source.textContent = "知乎查看 ↗";
          line.append(" · ", source);
        }
        panel.append(line);
      }
      if (!(data.topics || []).length) panel.textContent = "当前没有可探索的热榜条目。";
    } catch (error) {
      panel.textContent = error.message;
    } finally {
      button.disabled = false;
    }
  };
}
