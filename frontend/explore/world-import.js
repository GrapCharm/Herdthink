import { importActivities } from "./world-store.js";
import { sourceIdentity } from "./world-model.js";

const root = "./api/zhihu/";
const get = id => document.getElementById(id);

async function request(path, options) {
  const response = await fetch(root + path, options);
  const data = await response.json();
  if (!response.ok) {
    const error = new Error(data.error || "无法读取知乎数据。");
    error.status = response.status;
    throw error;
  }
  return data;
}

function importedEvent(item, kind, folderTitle) {
  const url = sourceIdentity(item.Url);
  if (!url.startsWith("https://")) return null;
  const title = item.Title || item.Fullname || item.Name || url;
  const context = folderTitle || (item.Favlists || []).map(folder => folder.Title)
    .filter(Boolean).join("、");
  const action = kind === "folder-item" ? "collection" : kind;
  return {
    id: JSON.stringify(["zhihu", action, item.Url]),
    kind: action,
    question: title,
    label: title,
    context,
    quote: item.Summary || item.Description || item.Headline || "",
    author: item.Author?.Name || item.Fullname || item.Name || "",
    background: item.Author?.Headline || "",
    url: item.Url,
    origin: "zhihu-import",
    sourceAt: (item.FavTime || item.CreatedAt || 0) * 1000,
    sourceTimeKind: item.FavTime ? "知乎收藏时间" : "内容创建时间"
  };
}

export async function setupImport(onImport) {
  const status = get("zhihu-status");
  const list = get("zhihu-preview");
  const controls = get("zhihu-controls");
  const connect = get("zhihu-connect");
  const commit = get("zhihu-import");
  const category = get("zhihu-category");
  const more = get("zhihu-more");
  const back = get("zhihu-back");
  const selections = new Map();
  let view;
  let folders;

  function showSelection() {
    commit.disabled = !selections.size;
    commit.textContent = "导入选中项（" + selections.size + "）";
  }

  function render() {
    list.replaceChildren();
    if (!view.items.size) {
      list.textContent = "这个类别暂时没有可导入的公开数据。";
    }
    for (const { item, row } of view.items.values()) {
      const line = document.createElement("div");
      if (row) {
        const label = document.createElement("label");
        const check = document.createElement("input");
        check.type = "checkbox";
        check.checked = selections.has(row.id);
        check.onchange = () => {
          if (check.checked) selections.set(row.id, row);
          else selections.delete(row.id);
          showSelection();
        };
        label.append(check, row.label);
        line.append(label);
      } else {
        line.append(item.Title || "公开收藏夹");
      }
      if (view.kind === "folder" && item.UrlToken) {
        const button = document.createElement("button");
        button.textContent = "浏览夹内内容";
        button.onclick = () => run(async () => {
          const previous = view;
          await load("folder-item", item.UrlToken, item.Title || "");
          folders = previous;
        });
        line.append(" ", button);
      }
      list.append(line);
    }
    more.hidden = view.next == null;
    back.hidden = view.kind !== "folder-item";
    status.textContent = (view.folderTitle ? view.folderTitle + " · " : "") +
      "已列出 " + view.items.size + " 项，请选择要加入个人世界的材料。";
    showSelection();
  }

  async function load(kind, folder = "", folderTitle = "", previous = null) {
    const query = new URLSearchParams({ kind });
    if (previous?.next != null) query.set("offset", previous.next);
    if (folder) query.set("folder", folder);
    const data = await request("page?" + query);
    const items = new Map(previous?.items);
    for (const item of data.items) {
      const row = importedEvent(item, kind, folderTitle);
      if (kind === "folder" && item.UrlToken) {
        items.set(String(item.UrlToken), { item, row });
      } else if (row) {
        items.set(row.id, { item, row });
      }
    }
    view = { kind, folder, folderTitle, items, next: data.next };
    render();
  }

  async function run(action) {
    if (controls.disabled) return;
    controls.disabled = true;
    try {
      await action();
    } catch (error) {
      if (error.status === 401) {
        controls.hidden = true;
        connect.hidden = false;
      }
      status.textContent = error.message;
    } finally {
      controls.disabled = false;
    }
  }

  showSelection();
  try {
    const data = await request("status");
    connect.hidden = !data.configured || data.connected;
    controls.hidden = !data.connected;
    if (data.connected) {
      status.textContent = "已授权，可选择要预览的类别。";
    } else if (data.configured) {
      status.textContent = "授权后可预览并选择公开数据。";
    } else {
      const fields = data.configurationFields || [];
      status.textContent = "知乎导入等待管理员配置" + (fields.length ? " " + fields.join("、") : "") +
        "。你可以先通过平行视角探索，生成个人地图。";
    }
  } catch {
    status.textContent = "知乎导入服务暂不可用。";
  }

  get("zhihu-load").onclick = () => run(() => load(category.value));
  more.onclick = () => run(() => load(view.kind, view.folder, view.folderTitle, view));
  back.onclick = () => {
    view = folders;
    render();
  };
  commit.onclick = () => run(async () => {
    const at = Date.now();
    const rows = [...selections.values()].map(row => ({ ...row, at }));
    const added = await importActivities(rows);
    selections.clear();
    render();
    status.textContent = "已导入 " + added + " 项。重复项已跳过。";
    await onImport();
  });
  get("zhihu-disconnect").onclick = () => run(async () => {
    await request("disconnect", { method: "POST" });
    location.reload();
  });
}
