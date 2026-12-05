// Each operation uses its own IndexedDB transaction so simultaneous tabs
// cannot overwrite another tab's exploration history.
let connection;
const legacyKey = "herdthink.saved.v1";
const automaticKinds = new Set(["search", "view", "source-open", "followup"]);
const changes = typeof BroadcastChannel === "function"
  ? new BroadcastChannel("herdthink-personal-world-changes")
  : null;

export function onWorldChange(refresh) {
  changes?.addEventListener("message", refresh);
  if (!changes) window.addEventListener("focus", refresh);
}

function database() {
  if (!connection) {
    connection = new Promise((resolve, reject) => {
      const open = indexedDB.open("herdthink-personal-world", 1);
      open.onupgradeneeded = () => {
        open.result.createObjectStore("events", { keyPath: "id" });
      };
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
    });
  }
  return connection;
}

async function transact(mode, operation) {
  const db = await database();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction("events", mode);
    const request = operation(transaction.objectStore("events"));
    transaction.oncomplete = () => {
      if (mode === "readwrite") changes?.postMessage("changed");
      resolve(request.result);
    };
    transaction.onabort = () => reject(transaction.error);
    transaction.onerror = () => reject(transaction.error);
  });
}

function makeEvent(kind, question, detail) {
  const id = crypto.randomUUID?.() ??
    Array.from(crypto.getRandomValues(new Uint32Array(4)), value => value.toString(16)).join("-");
  return { ...detail, id, at: Date.now(), kind, question };
}

export async function recordActivity(kind, question, detail = {}) {
  if (!question || (automaticKinds.has(kind) && localStorage.getItem("world-paused") === "yes")) {
    return;
  }
  const event = makeEvent(kind, question, detail);
  await transact("readwrite", store => store.add(event));
  return event.id;
}

export function logActivity(kind, question, detail) {
  recordActivity(kind, question, detail).catch(error => {
    console.warn("无法保存本机探索记录", error);
  });
}

export async function activities() {
  const rows = await transact("readonly", store => store.getAll());
  return rows.sort((first, second) => second.at - first.at);
}

export function deleteActivity(id) {
  return transact("readwrite", store => store.delete(id));
}

export function updateActivity(id, changes) {
  return transact("readwrite", store => {
    const read = store.get(id);
    read.onsuccess = () => {
      if (!read.result) return;
      const update = typeof changes === "function" ? changes(read.result) : changes;
      store.put({ ...read.result, ...update });
    };
    return read;
  });
}

export function updateActivityTopics(id, topics) {
  return updateActivity(id, row => ({
    topicHistory: [...(row.topicHistory || []), { at: Date.now(), topics }]
  }));
}

function saveKey(row) {
  return JSON.stringify([row.question, row.quote]);
}

export async function savePerspective(question, details) {
  if (!question || !details.quote) return;
  await importLegacyMemories();
  const event = makeEvent("save", question, details);
  const key = saveKey(event);
  await transact("readwrite", store => {
    const read = store.getAll();
    read.onsuccess = () => {
      if (!read.result.some(row => row.kind === "save" && saveKey(row) === key)) {
        store.add(event);
      }
    };
    return read;
  });
}

export async function importActivities(rows) {
  const db = await database();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction("events", "readwrite");
    const store = transaction.objectStore("events");
    let added = 0;
    for (const row of rows) {
      const lookup = store.getKey(row.id);
      lookup.onsuccess = () => {
        if (lookup.result === undefined) {
          store.add(row);
          added++;
        }
      };
    }
    transaction.oncomplete = () => {
      if (added) changes?.postMessage("changed");
      resolve(added);
    };
    transaction.onabort = () => reject(transaction.error);
  });
}

// Older saves had no timestamps. Keep their import date separate from the
// unknown date at which the person originally saved the viewpoint.
export async function importLegacyMemories() {
  const raw = localStorage.getItem(legacyKey);
  if (!raw) return;
  let memories;
  try {
    memories = JSON.parse(raw);
  } catch {
    return;
  }
  if (!Array.isArray(memories)) return;
  const existing = await activities();
  const known = new Set(existing.filter(row => row.kind === "save").map(saveKey));
  const rows = [];
  const importedAt = Date.now();
  for (const memory of memories) {
    if (!memory || typeof memory.question !== "string" || !memory.question.trim() ||
        typeof memory.quote !== "string" || !memory.quote.trim() || known.has(saveKey(memory))) continue;
    known.add(saveKey(memory));
    rows.push({
      id: "legacy:" + saveKey(memory),
      at: importedAt,
      kind: "save",
      question: memory.question,
      label: typeof memory.label === "string" ? memory.label : "",
      quote: memory.quote,
      origin: "legacy-radar"
    });
  }
  await importActivities(rows);
  localStorage.removeItem(legacyKey);
}
