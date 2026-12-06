"""GraphMemoryAgent (BettaFish InsightEngine pattern): Mutates the user's SQLite Knowledge Graph."""

from .llm import call_json_llm
from .store import apply_graph_patch, get_world


def _compact_graph_for_llm(world):
    return {
        "personaTitle": world["profile"]["personaTitle"],
        "personaSummary": world["profile"]["personaSummary"],
        "nodes": [
            {
                "id": n["id"],
                "label": n["label"],
                "kind": n["kind"],
                "weight": round(n["weight"], 2),
                "status": n["status"],
            }
            for n in world["nodes"][:30]
        ],
    }


def apply_natural_instruction(profile_id, instruction_text, trace=None):
    world = get_world(profile_id)
    if trace:
        trace.add(
            "GraphMemoryAgent",
            "解析自然语言世界观修改指令",
            f"指令：「{instruction_text[:48]}」，比对当前 {len(world['nodes'])} 个图谱节点",
        )

    prompt = """你是「我的信息世界」知识图谱记忆演化 Agent（GraphMemoryAgent）。
用户通过自然语言直接修改自己的个人偏好/价值观世界观（类似推荐系统底层兴趣与价值观图谱的重塑）。
例如用户原本图谱有「努力决定长期回报」，现在说：“我认为天赋和环境才最重要，认为努力重要的人都是优绩主义”。

请仔细比对 `currentGraph.nodes` 中现有的节点，规划精确的图谱变更补丁（Graph Patch）：
1. 如果新指令明确否定、批判或替代了现有某些节点（如“认为努力重要的人都是优绩主义”），**必须**把冲突旧节点放入 `refuteNodes`（提供其精确 `id`），并在 `addEdges` 里用新节点向该旧节点连一条 `relation="refutes"` 的红色反驳边！
2. 新增的核心价值观节点设 `kind="value"`（weight 0.8~0.98），具体主张设 `kind="belief"`（weight 0.7~0.9），衍生关注议题设 `kind="topic"`（weight 0.7~0.85）；每次新增 2~4 个精炼节点（label 4~12 字）。
3. 更新 `personaTitle`（4~8字新画像称号，如“结构主义清醒派”“反优绩现实派”）和 `personaSummary`（45字内新画像摘要）。
4. `changeSummary` 用一句清晰的话说明图谱发生了什么具体演化。

返回 JSON：
{
  "personaTitle": "...",
  "personaSummary": "...",
  "changeSummary": "...",
  "refuteNodes": [{"id": "旧节点id", "weight": -0.8}],
  "updateNodes": [{"id": "现有节点id", "weight": 0.9, "status": "active"}],
  "addNodes": [
    {"tempId": "t1", "label": "天赋与环境决定论", "kind": "value", "weight": 0.95, "quote": "用户自述原话摘录", "author": "我的自述"}
  ],
  "addEdges": [
    {"source": "t1", "target": "旧节点id或tempId", "relation": "refutes|supports|relates_to", "reason": "16字内关系说明"}
  ]
}
"""
    patch = call_json_llm(
        prompt,
        {"currentGraph": _compact_graph_for_llm(world), "instruction": instruction_text},
        temperature=0.25,
    )
    affected = apply_graph_patch(profile_id, patch, "instruct", instruction_text)
    updated = get_world(profile_id)
    if trace:
        trace.add(
            "GraphMemoryAgent",
            "知识图谱事务写入 SQLite 完成",
            f"新画像「{updated['profile']['personaTitle']}」· 变更节点 {len(affected)} 个（{patch.get('changeSummary', '')}）",
        )
    return updated, patch, affected


def endorse_item(profile_id, payload, trace=None):
    world = get_world(profile_id)
    kind = "world" if payload.get("kind") == "world" else "card"
    topic = str(payload.get("topic") or "").strip()[:120]
    label = str(payload.get("worldName") if kind == "world" else payload.get("label") or "").strip()[:48]
    quote = str(payload.get("quote") or payload.get("assumption") or "").strip()[:360]
    author = str(payload.get("author") or payload.get("persona") or "平行视角").strip()[:60]
    url = str(payload.get("url") or "").strip()[:360]

    if trace:
        trace.add(
            "GraphMemoryAgent",
            f"吸收用户认同的{'平行世界' if kind == 'world' else '知乎观点'}",
            f"议题《{topic}》· {label}",
        )

    prompt = """你是「我的信息世界」知识图谱记忆 Agent（GraphMemoryAgent）。
用户在探索一个议题时，明确点击认同了某个平行世界（或某条真实知乎观点）。
请将其融合成 1~2 个精炼的知识图谱节点（1 个 `value` 或 `belief` 观点节点 + 如无对应主题则补 1 个 `topic` 节点），与现有 `currentGraph.nodes` 建立 `supports` / `relates_to`（若有明显冲突可建 `refutes`）连边，并微调 `personaTitle` 与 `personaSummary`。
务必保留 `quote`、`author`、`url` 在新增的观点节点中，确保图谱每个观点可溯源。

返回 JSON：
{
  "personaTitle": "...",
  "personaSummary": "...",
  "changeSummary": "25字内说明吸收了什么新认知",
  "refuteNodes": [],
  "updateNodes": [],
  "addNodes": [
    {"tempId": "t1", "label": "6~12字精炼观点", "kind": "belief", "weight": 0.86, "quote": "...", "author": "...", "url": "..."}
  ],
  "addEdges": [
    {"source": "t1", "target": "现有节点id或tempId", "relation": "supports|relates_to|refutes", "reason": "..."}
  ]
}
"""
    patch = call_json_llm(
        prompt,
        {
            "currentGraph": _compact_graph_for_llm(world),
            "endorsed": {
                "kind": kind,
                "topic": topic,
                "worldName": payload.get("worldName", ""),
                "persona": payload.get("persona", ""),
                "assumption": payload.get("assumption", ""),
                "label": label,
                "quote": quote,
                "author": author,
                "url": url,
            },
        },
        temperature=0.25,
    )
    # Guarantee provenance fields on first added belief node if LLM omitted them
    for node in patch.get("addNodes") or []:
        if isinstance(node, dict) and node.get("kind") in {"belief", "value"}:
            if not node.get("quote") and quote:
                node["quote"] = quote
            if not node.get("author") and author:
                node["author"] = author
            if not node.get("url") and url:
                node["url"] = url
            break

    affected = apply_graph_patch(profile_id, patch, f"endorse-{kind}", f"认同：{topic} · {label}")
    updated = get_world(profile_id)
    if trace:
        trace.add(
            "GraphMemoryAgent",
            "认同观点已沉淀至 SQLite 图谱",
            f"{patch.get('changeSummary', '')}（当前共 {len(updated['nodes'])} 节点 / {len(updated['edges'])} 连边）",
        )
    return updated, patch, affected


def import_zhihu_to_graph(profile_id, items, trace=None):
    world = get_world(profile_id)
    clean_items = [
        {
            "title": str(it.get("title") or "")[:100],
            "quote": str(it.get("quote") or "")[:240],
            "author": str(it.get("author") or "")[:60],
            "url": str(it.get("url") or "")[:300],
        }
        for it in (items or [])[:8]
        if isinstance(it, dict) and (it.get("title") or it.get("quote"))
    ]
    if not clean_items:
        return world, {"changeSummary": "未选择有效知乎条目"}, []

    if trace:
        trace.add(
            "GraphMemoryAgent",
            f"融合 {len(clean_items)} 条授权知乎公开数据至图谱",
            "提取关注领域、长期价值取向与可溯源代表观点",
        )

    prompt = """你是「我的信息世界」图谱构建 Agent。
用户通过知乎 OAuth 授权导入了一批真实公开收藏/关注/创作条目。请从中提炼 2~4 个知识图谱节点（含 `value`/`belief`/`topic`）及连边，更新 `personaTitle` 和 `personaSummary`。每条新增观点节点请保留对应的原始 `quote`、`author`、`url`。返回与 Graph Patch 相同的 JSON 对象。"""
    patch = call_json_llm(
        prompt,
        {"currentGraph": _compact_graph_for_llm(world), "zhihuItems": clean_items},
        temperature=0.25,
    )
    affected = apply_graph_patch(profile_id, patch, "zhihu-oauth", f"导入 {len(clean_items)} 条知乎公开内容")
    updated = get_world(profile_id)
    return updated, patch, affected
