"""SQLite-backed personal Knowledge Graph store (isolated per browser visitor)."""

import json
import os
import secrets
import sqlite3
import time
from pathlib import Path
from threading import Lock

_db_lock = Lock()

DEFAULT_PERSONA_TITLE = "务实努力派"
DEFAULT_PERSONA_SUMMARY = "倾向相信个人努力、长期技能复利与理性投入产出比，关注 AI 技术演进与个人成长路径。"

DEFAULT_SEED_NODES = [
    {
        "id": "val_effort",
        "label": "努力决定长期回报",
        "kind": "value",
        "weight": 0.88,
        "status": "active",
        "quote": "长期刻意练习与技能复利，是普通人跨越周期最可控的杠杆。",
        "author": "初始认知画像",
        "url": "",
    },
    {
        "id": "val_skill",
        "label": "硬核技术护城河",
        "kind": "value",
        "weight": 0.82,
        "status": "active",
        "quote": "在技术浪潮里，掌握底层工程与系统设计能力比追短期风口更稳妥。",
        "author": "初始认知画像",
        "url": "",
    },
    {
        "id": "val_pragmatic",
        "label": "理性权衡机会成本",
        "kind": "value",
        "weight": 0.76,
        "status": "active",
        "quote": "重要人生选择需要把时间周期、经济现金流与退路算清楚。",
        "author": "初始认知画像",
        "url": "",
    },
    {
        "id": "bel_ai_tool",
        "label": "AI 放大强工程者杠杆",
        "kind": "belief",
        "weight": 0.74,
        "status": "active",
        "quote": "AI 编程工具降低了写代码门槛，但把系统架构与责任兜底的价值推得更高。",
        "author": "知乎精选共识（初始示例）",
        "url": "https://www.zhihu.com/search?type=content&q=AI+%E7%BC%96%E7%A8%8B+%E7%A8%8B%E5%BA%8F%E5%91%98&utm_medium=openapi_platform",
    },
    {
        "id": "top_career",
        "label": "AI 时代的职业成长",
        "kind": "topic",
        "weight": 0.8,
        "status": "active",
        "quote": "",
        "author": "",
        "url": "",
    },
    {
        "id": "top_phd",
        "label": "学历深造与读博选择",
        "kind": "topic",
        "weight": 0.72,
        "status": "active",
        "quote": "",
        "author": "",
        "url": "",
    },
]

DEFAULT_SEED_EDGES = [
    ("val_effort", "bel_ai_tool", "supports", "持续精进能力才能驾驭 AI 杠杆"),
    ("val_skill", "bel_ai_tool", "supports", "底层能力构成抗替代壁垒"),
    ("bel_ai_tool", "top_career", "relates_to", "核心关注议题"),
    ("val_pragmatic", "top_phd", "relates_to", "以投入产出比评估深造"),
    ("val_effort", "top_phd", "supports", "倾向通过高强度投入换取长期跃迁"),
]

DEFAULT_RECOMMENDATIONS = [
    {
        "question": "计算机该不该读博？",
        "tag": "契合偏好 · 理性权衡机会成本",
        "reason": "对比 5 年学术深造与直接工作复利的真实投入产出",
    },
    {
        "question": "AI 会取代程序员吗？",
        "tag": "契合偏好 · 硬核技术护城河",
        "reason": "观察 AI 编程工具如何重塑初级与资深工程师的分界",
    },
    {
        "question": "香港工作住深圳跨城通勤值得吗？",
        "tag": "大湾区热议 · 成本与回报权衡",
        "reason": "用成本与精力杠杆拆解深港双城生活的真实边界",
    },
    {
        "question": "普通人靠努力还能实现阶层跃迁吗？",
        "tag": "挑战你的核心观 · 努力决定回报",
        "reason": "看看不同人生处境如何看待努力、天赋与结构性环境",
    },
]


def _db_path():
    custom = os.getenv("HERDTHINK_DB_PATH")
    if custom:
        p = Path(custom)
    else:
        p = Path(__file__).resolve().parents[1] / "data" / "herdthink_worlds.db"
    p.parent.mkdir(parents=True, exist_ok=True)
    return str(p)


def _connect():
    conn = sqlite3.connect(_db_path(), check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL")
    conn.execute("PRAGMA foreign_keys=ON")
    return conn


def init_db():
    with _db_lock:
        conn = _connect()
        try:
            conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS profiles (
                    profile_id TEXT PRIMARY KEY,
                    persona_title TEXT NOT NULL,
                    persona_summary TEXT NOT NULL,
                    version INTEGER NOT NULL DEFAULT 1,
                    is_default INTEGER NOT NULL DEFAULT 1,
                    updated_at REAL NOT NULL
                );
                CREATE TABLE IF NOT EXISTS graph_nodes (
                    id TEXT NOT NULL,
                    profile_id TEXT NOT NULL,
                    label TEXT NOT NULL,
                    kind TEXT NOT NULL,
                    weight REAL NOT NULL DEFAULT 0.7,
                    status TEXT NOT NULL DEFAULT 'active',
                    quote TEXT NOT NULL DEFAULT '',
                    author TEXT NOT NULL DEFAULT '',
                    url TEXT NOT NULL DEFAULT '',
                    updated_at REAL NOT NULL,
                    PRIMARY KEY (profile_id, id),
                    FOREIGN KEY (profile_id) REFERENCES profiles(profile_id) ON DELETE CASCADE
                );
                CREATE TABLE IF NOT EXISTS graph_edges (
                    id TEXT NOT NULL,
                    profile_id TEXT NOT NULL,
                    source_id TEXT NOT NULL,
                    target_id TEXT NOT NULL,
                    relation TEXT NOT NULL,
                    reason TEXT NOT NULL DEFAULT '',
                    updated_at REAL NOT NULL,
                    PRIMARY KEY (profile_id, id),
                    FOREIGN KEY (profile_id) REFERENCES profiles(profile_id) ON DELETE CASCADE
                );
                CREATE TABLE IF NOT EXISTS recommended_topics (
                    profile_id TEXT PRIMARY KEY,
                    topics_json TEXT NOT NULL,
                    updated_at REAL NOT NULL,
                    FOREIGN KEY (profile_id) REFERENCES profiles(profile_id) ON DELETE CASCADE
                );
                CREATE TABLE IF NOT EXISTS mutations (
                    id TEXT PRIMARY KEY,
                    profile_id TEXT NOT NULL,
                    kind TEXT NOT NULL,
                    instruction TEXT NOT NULL,
                    summary TEXT NOT NULL,
                    created_at REAL NOT NULL,
                    FOREIGN KEY (profile_id) REFERENCES profiles(profile_id) ON DELETE CASCADE
                );
                """
            )
            conn.commit()
        finally:
            conn.close()


init_db()


def _seed_profile(conn, profile_id, mode="default"):
    now = time.time()
    conn.execute("DELETE FROM graph_edges WHERE profile_id=?", (profile_id,))
    conn.execute("DELETE FROM graph_nodes WHERE profile_id=?", (profile_id,))
    conn.execute("DELETE FROM mutations WHERE profile_id=?", (profile_id,))
    conn.execute("DELETE FROM recommended_topics WHERE profile_id=?", (profile_id,))
    if mode == "empty":
        conn.execute(
            """
            INSERT OR REPLACE INTO profiles(profile_id, persona_title, persona_summary, version, is_default, updated_at)
            VALUES(?, ?, ?, 1, 0, ?)
            """,
            (profile_id, "待塑形探索者", "尚未记录核心偏好，去探索一个问题或用自然语言告诉我你的价值观。", now),
        )
        conn.execute(
            "INSERT OR REPLACE INTO recommended_topics(profile_id, topics_json, updated_at) VALUES(?, ?, ?)",
            (profile_id, json.dumps(DEFAULT_RECOMMENDATIONS, ensure_ascii=False), now),
        )
        return

    conn.execute(
        """
        INSERT OR REPLACE INTO profiles(profile_id, persona_title, persona_summary, version, is_default, updated_at)
        VALUES(?, ?, ?, 1, 1, ?)
        """,
        (profile_id, DEFAULT_PERSONA_TITLE, DEFAULT_PERSONA_SUMMARY, now),
    )
    for n in DEFAULT_SEED_NODES:
        conn.execute(
            """
            INSERT INTO graph_nodes(id, profile_id, label, kind, weight, status, quote, author, url, updated_at)
            VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                n["id"], profile_id, n["label"], n["kind"], n["weight"],
                n["status"], n["quote"], n["author"], n["url"], now,
            ),
        )
    for idx, (src, dst, rel, reason) in enumerate(DEFAULT_SEED_EDGES):
        conn.execute(
            """
            INSERT INTO graph_edges(id, profile_id, source_id, target_id, relation, reason, updated_at)
            VALUES(?, ?, ?, ?, ?, ?, ?)
            """,
            (f"edge_seed_{idx}", profile_id, src, dst, rel, reason, now),
        )
    conn.execute(
        "INSERT OR REPLACE INTO recommended_topics(profile_id, topics_json, updated_at) VALUES(?, ?, ?)",
        (profile_id, json.dumps(DEFAULT_RECOMMENDATIONS, ensure_ascii=False), now),
    )


def ensure_profile(profile_id):
    with _db_lock:
        conn = _connect()
        try:
            row = conn.execute(
                "SELECT profile_id FROM profiles WHERE profile_id=?", (profile_id,)
            ).fetchone()
            if not row:
                _seed_profile(conn, profile_id, mode="default")
                conn.commit()
        finally:
            conn.close()


def reset_profile(profile_id, mode="default"):
    with _db_lock:
        conn = _connect()
        try:
            _seed_profile(conn, profile_id, mode=mode)
            conn.commit()
        finally:
            conn.close()
    return get_world(profile_id)


def get_world(profile_id):
    ensure_profile(profile_id)
    with _db_lock:
        conn = _connect()
        try:
            p = conn.execute(
                "SELECT * FROM profiles WHERE profile_id=?", (profile_id,)
            ).fetchone()
            nodes = [
                dict(r)
                for r in conn.execute(
                    "SELECT id, label, kind, weight, status, quote, author, url, updated_at FROM graph_nodes WHERE profile_id=? ORDER BY updated_at ASC",
                    (profile_id,),
                ).fetchall()
            ]
            edges = [
                {
                    "id": r["id"],
                    "source": r["source_id"],
                    "target": r["target_id"],
                    "relation": r["relation"],
                    "reason": r["reason"],
                    "updated_at": r["updated_at"],
                }
                for r in conn.execute(
                    "SELECT id, source_id, target_id, relation, reason, updated_at FROM graph_edges WHERE profile_id=? ORDER BY updated_at ASC",
                    (profile_id,),
                ).fetchall()
            ]
            rec_row = conn.execute(
                "SELECT topics_json FROM recommended_topics WHERE profile_id=?",
                (profile_id,),
            ).fetchone()
            recs = json.loads(rec_row["topics_json"]) if rec_row else DEFAULT_RECOMMENDATIONS
            muts = [
                dict(r)
                for r in conn.execute(
                    "SELECT id, kind, instruction, summary, created_at FROM mutations WHERE profile_id=? ORDER BY created_at DESC LIMIT 8",
                    (profile_id,),
                ).fetchall()
            ]
            return {
                "profile": {
                    "id": p["profile_id"],
                    "personaTitle": p["persona_title"],
                    "personaSummary": p["persona_summary"],
                    "version": p["version"],
                    "isDefault": bool(p["is_default"]),
                    "updatedAt": p["updated_at"],
                },
                "nodes": nodes,
                "edges": edges,
                "recommendations": recs,
                "mutations": muts,
            }
        finally:
            conn.close()


def _safe_float(val, default):
    if val is None or isinstance(val, bool):
        return default
    try:
        return float(val)
    except (TypeError, ValueError):
        return default


def apply_graph_patch(profile_id, patch, mutation_kind, instruction):
    """Apply atomic structured graph patch produced by GraphMemoryAgent."""
    ensure_profile(profile_id)
    now = time.time()
    created_ids = {}
    affected_node_ids = []

    with _db_lock:
        conn = _connect()
        try:
            existing = {
                r["id"]: dict(r)
                for r in conn.execute(
                    "SELECT id, label, kind, weight, status FROM graph_nodes WHERE profile_id=?",
                    (profile_id,),
                ).fetchall()
            }
            by_label = {v["label"].strip().casefold(): k for k, v in existing.items()}

            # 1. Refute / deprecate conflicting nodes
            for ref in patch.get("refuteNodes") or []:
                if not isinstance(ref, dict):
                    continue
                target_id = str(ref.get("id") or "").strip()
                if target_id not in existing:
                    lbl = str(ref.get("label") or "").strip().casefold()
                    target_id = by_label.get(lbl, "")
                if target_id in existing:
                    new_w = max(-1.0, min(-0.2, _safe_float(ref.get("weight"), -0.75)))
                    conn.execute(
                        "UPDATE graph_nodes SET status='refuted', weight=?, updated_at=? WHERE profile_id=? AND id=?",
                        (new_w, now, profile_id, target_id),
                    )
                    affected_node_ids.append(target_id)

            # 2. Update weights of existing nodes
            for upd in patch.get("updateNodes") or []:
                if not isinstance(upd, dict):
                    continue
                target_id = str(upd.get("id") or "").strip()
                if target_id in existing:
                    w = max(-1.0, min(1.0, _safe_float(upd.get("weight"), existing[target_id]["weight"])))
                    st = upd.get("status") if upd.get("status") in {"active", "refuted"} else existing[target_id]["status"]
                    conn.execute(
                        "UPDATE graph_nodes SET weight=?, status=?, updated_at=? WHERE profile_id=? AND id=?",
                        (w, st, now, profile_id, target_id),
                    )
                    affected_node_ids.append(target_id)

            # 3. Add or upsert new nodes
            for item in patch.get("addNodes") or []:
                if not isinstance(item, dict):
                    continue
                label = str(item.get("label") or "").strip()[:28]
                if not label:
                    continue
                kind = item.get("kind") if item.get("kind") in {"value", "belief", "topic"} else "belief"
                weight = max(-1.0, min(1.0, _safe_float(item.get("weight"), 0.85)))
                status = item.get("status") if item.get("status") in {"active", "refuted"} else "active"
                quote = str(item.get("quote") or "").strip()[:400]
                author = str(item.get("author") or "").strip()[:80]
                url = str(item.get("url") or "").strip()[:400]
                temp_key = str(item.get("tempId") or label)

                existing_id = by_label.get(label.casefold())
                if existing_id:
                    conn.execute(
                        """
                        UPDATE graph_nodes
                        SET kind=?, weight=?, status=?, quote=CASE WHEN ?!='' THEN ? ELSE quote END,
                            author=CASE WHEN ?!='' THEN ? ELSE author END,
                            url=CASE WHEN ?!='' THEN ? ELSE url END,
                            updated_at=?
                        WHERE profile_id=? AND id=?
                        """,
                        (kind, weight, status, quote, quote, author, author, url, url, now, profile_id, existing_id),
                    )
                    created_ids[temp_key] = existing_id
                    created_ids[label] = existing_id
                    affected_node_ids.append(existing_id)
                else:
                    nid = f"n_{secrets.token_hex(4)}"
                    conn.execute(
                        """
                        INSERT INTO graph_nodes(id, profile_id, label, kind, weight, status, quote, author, url, updated_at)
                        VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                        """,
                        (nid, profile_id, label, kind, weight, status, quote, author, url, now),
                    )
                    existing[nid] = {"id": nid, "label": label, "kind": kind}
                    by_label[label.casefold()] = nid
                    created_ids[temp_key] = nid
                    created_ids[label] = nid
                    affected_node_ids.append(nid)

            # 4. Add edges
            def resolve_node(ref_key):
                rk = str(ref_key or "").strip()
                if rk in existing:
                    return rk
                if rk in created_ids:
                    return created_ids[rk]
                return by_label.get(rk.casefold())

            for edge in patch.get("addEdges") or []:
                if not isinstance(edge, dict):
                    continue
                src = resolve_node(edge.get("source"))
                dst = resolve_node(edge.get("target"))
                if not src or not dst or src == dst:
                    continue
                rel = edge.get("relation")
                if rel not in {"supports", "refutes", "relates_to"}:
                    rel = "relates_to"
                reason = str(edge.get("reason") or "").strip()[:120]
                dup = conn.execute(
                    "SELECT id FROM graph_edges WHERE profile_id=? AND source_id=? AND target_id=? AND relation=?",
                    (profile_id, src, dst, rel),
                ).fetchone()
                if not dup:
                    eid = f"e_{secrets.token_hex(4)}"
                    conn.execute(
                        """
                        INSERT INTO graph_edges(id, profile_id, source_id, target_id, relation, reason, updated_at)
                        VALUES(?, ?, ?, ?, ?, ?, ?)
                        """,
                        (eid, profile_id, src, dst, rel, reason, now),
                    )

            # 5. Update persona header & log mutation
            p = conn.execute(
                "SELECT persona_title, persona_summary, version FROM profiles WHERE profile_id=?",
                (profile_id,),
            ).fetchone()
            new_title = str(patch.get("personaTitle") or p["persona_title"]).strip()[:24]
            new_summary = str(patch.get("personaSummary") or p["persona_summary"]).strip()[:180]
            summary = str(patch.get("changeSummary") or "已更新我的信息世界知识图谱").strip()[:220]
            conn.execute(
                """
                UPDATE profiles
                SET persona_title=?, persona_summary=?, version=version+1, is_default=0, updated_at=?
                WHERE profile_id=?
                """,
                (new_title, new_summary, now, profile_id),
            )
            conn.execute(
                """
                INSERT INTO mutations(id, profile_id, kind, instruction, summary, created_at)
                VALUES(?, ?, ?, ?, ?, ?)
                """,
                (f"m_{secrets.token_hex(4)}", profile_id, mutation_kind, instruction[:300], summary, now),
            )
            conn.commit()
        finally:
            conn.close()
    return list(dict.fromkeys(affected_node_ids))


def save_recommendations(profile_id, topics):
    ensure_profile(profile_id)
    now = time.time()
    with _db_lock:
        conn = _connect()
        try:
            conn.execute(
                "INSERT OR REPLACE INTO recommended_topics(profile_id, topics_json, updated_at) VALUES(?, ?, ?)",
                (profile_id, json.dumps(topics[:4], ensure_ascii=False), now),
            )
            conn.commit()
        finally:
            conn.close()


def mutate_single_node(profile_id, action, node_id, weight=None):
    ensure_profile(profile_id)
    now = time.time()
    with _db_lock:
        conn = _connect()
        try:
            if action == "delete":
                conn.execute(
                    "DELETE FROM graph_edges WHERE profile_id=? AND (source_id=? OR target_id=?)",
                    (profile_id, node_id, node_id),
                )
                conn.execute(
                    "DELETE FROM graph_nodes WHERE profile_id=? AND id=?",
                    (profile_id, node_id),
                )
            elif action == "weight" and weight is not None:
                w = max(-1.0, min(1.0, float(weight)))
                st = "refuted" if w < 0 else "active"
                conn.execute(
                    "UPDATE graph_nodes SET weight=?, status=?, updated_at=? WHERE profile_id=? AND id=?",
                    (w, st, now, profile_id, node_id),
                )
            conn.execute(
                "UPDATE profiles SET version=version+1, is_default=0, updated_at=? WHERE profile_id=?",
                (now, profile_id),
            )
            conn.commit()
        finally:
            conn.close()
    return get_world(profile_id)


def profile_digest(world):
    """Compact structured digest of a user's knowledge graph for downstream agents."""
    active_values = [
        f"{n['label']}（权重 {round(n['weight'], 2)}）"
        for n in world["nodes"]
        if n["status"] == "active" and n["kind"] == "value"
    ]
    active_beliefs = [
        f"{n['label']}" + (f"：{n['quote'][:50]}" if n.get("quote") else "")
        for n in world["nodes"]
        if n["status"] == "active" and n["kind"] == "belief"
    ]
    refuted = [
        n["label"]
        for n in world["nodes"]
        if n["status"] == "refuted"
    ]
    topics = [
        n["label"]
        for n in world["nodes"]
        if n["status"] == "active" and n["kind"] == "topic"
    ]
    return {
        "personaTitle": world["profile"]["personaTitle"],
        "personaSummary": world["profile"]["personaSummary"],
        "coreValues": active_values[:8],
        "endorsedBeliefs": active_beliefs[:8],
        "refutedBeliefs": refuted[:6],
        "interestTopics": topics[:6],
    }
