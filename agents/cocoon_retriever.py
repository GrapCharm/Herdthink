"""CocoonRetrieverAgent (BettaFish QueryEngine pattern): Perspective-specific Zhihu cocoon retrieval."""

from concurrent.futures import ThreadPoolExecutor
from zhihu_client import ZhihuError

import explore_api as base_api
from .llm import call_json_llm, get_env


def _retrieve_query(query, secret):
    """Retrieve from Zhihu search first; transparently degrade on 30001/30002 quota limit."""
    try:
        return base_api.search_sources(query, secret, "zhihu"), "zhihu"
    except ZhihuError as exc:
        if ("30001" in str(exc) or "30002" in str(exc)) and get_env("DEEPSEEK_API_KEY"):
            rows = base_api.search_sources(query, secret, "deepseek")
            if rows:
                return rows, "zhihu-web-fallback"
            return base_api.search_sources(query, secret, "web"), "web-fallback"
        raise


def _cocoon_polarity_directive(bias):
    if bias >= 0.35:
        return (
            "【强正向信息茧房过滤模式（模拟单边推荐算法）】\n"
            "你正在模拟一个只向用户推送「支持/正向/成功/红利案例」的极端同温层信息流：\n"
            "- 只能挑选立场偏向支持、肯定、正向收益或成功经验的来源（`stanceScore` 应集中在 `+0.20 ~ +0.95`）。\n"
            "- **凡是核心观点偏反对、劝退、吐槽风险或否定原议题的来源，必须主动剔除（不要输出到 `views` 中）**，就像推荐算法会悄悄隐藏你不爱听的反例一样！（仅当全部材料几乎全为反方导致不足 3 条时，才可退而保留相对温和/有条件的来源。）\n"
            "- 目标产出 5~8 张立场高度一致的纯正向茧房卡片，让用户一眼看出「这个世界几乎全是正面声音、看不到反例」。"
        )
    if bias <= -0.35:
        return (
            "【强负向/反例信息茧房过滤模式（模拟单边推荐算法）】\n"
            "你正在模拟一个只向用户推送「反对/劝退/风险/踩坑反例」的极端同温层信息流：\n"
            "- 只能挑选立场偏向反对、质疑、后悔、揭示代价或结构性障碍的来源（`stanceScore` 应集中在 `-0.95 ~ -0.20`）。\n"
            "- **凡是核心观点偏吹捧、盲目乐观或单纯展示成功红利的来源，必须主动剔除（不要输出到 `views` 中）**，就像推荐算法只把你锁在焦虑/避坑信息流里一样！（仅当全部材料几乎全为正方导致不足 3 条时，才可退而保留相对审慎的来源。）\n"
            "- 目标产出 5~8 张立场高度一致的纯反方/警示茧房卡片，让用户切到这个世界时立刻看到与正向世界截然相反的反例。"
        )
    return (
        "【特定群体切面茧房过滤模式】\n"
        "- 严格按照该世界的 `coreAssumption` 与 `cocoonFilter` 筛选最契合该群体视角与利益关切的 5~8 份来源，果断跳过与该群体关切无关的来源。"
    )


def _enforce_cocoon_purity(views, bias):
    """Ensure strong-polarity cocoons are not diluted by stray opposite-stance cards."""
    if not views or not isinstance(bias, (int, float)):
        return views, 0
    if bias >= 0.35:
        aligned = [v for v in views if isinstance(v.get("stanceScore"), (int, float)) and v["stanceScore"] >= 0.05]
        min_keep = 3 if len(views) >= 4 else len(views)
        if len(aligned) >= min_keep:
            dropped = len(views) - len(aligned)
            return aligned[:8], dropped
    elif bias <= -0.35:
        aligned = [v for v in views if isinstance(v.get("stanceScore"), (int, float)) and v["stanceScore"] <= -0.05]
        min_keep = 3 if len(views) >= 4 else len(views)
        if len(aligned) >= min_keep:
            dropped = len(views) - len(aligned)
            return aligned[:8], dropped
    return views[:8], 0


def build_cocoon_events(topic, world, exclude_ids=None, trace=None):
    """Stream events building one perspective's distinct Zhihu information cocoon."""
    exclude_ids = set(exclude_ids or [])
    secret = get_env("ZHIHU_ACCESS_SECRET")
    queries = list(world.get("searchQueries") or [topic])[:2]
    bias = world.get("stanceBias")
    bias = float(bias) if isinstance(bias, (int, float)) and not isinstance(bias, bool) else 0.0

    if trace:
        ev = trace.add(
            "CocoonRetrieverAgent",
            f"定向检索「{world['name']}」信息茧房",
            f"极性 {bias:+.2f} · 执行 {len(queries)} 路专属检索：{' | '.join(queries)}",
        )
        yield {"trace": ev}

    yield {
        "status": f"正在构建「{world['name']}」的信息茧房（检索：{' / '.join(queries)}）…"
    }

    # Concurrent multi-query tool execution
    fetched_lists = []
    modes = set()
    with ThreadPoolExecutor(max_workers=2) as pool:
        futures = [pool.submit(_retrieve_query, q, secret) for q in queries]
        for fut in futures:
            try:
                rows, mode = fut.result()
                fetched_lists.append(rows)
                modes.add(mode)
            except ZhihuError:
                continue

    if not any(fetched_lists):
        # Fallback once with raw topic
        rows, mode = _retrieve_query(topic, secret)
        fetched_lists.append(rows)
        modes.add(mode)

    # Deduplicate and strongly prioritize sources NOT already shown in other worlds
    # so switching worlds visibly reveals a DIFFERENT information cocoon!
    fresh_pool = {}
    overlap_pool = {}
    for rows in fetched_lists:
        for s in rows:
            sid = s["id"]
            if sid in fresh_pool or sid in overlap_pool:
                continue
            enriched = {**s, "worldId": world["id"], "worldName": world["name"]}
            if sid in exclude_ids:
                overlap_pool[sid] = enriched
            else:
                fresh_pool[sid] = enriched

    # Keep up to 12 fresh candidates so cocoon filtering has enough room to drop opposite stances
    sources = list(fresh_pool.values())[:12]
    if len(sources) < 6:
        for s in overlap_pool.values():
            sources.append(s)
            if len(sources) >= 9:
                break

    if not sources:
        yield {"error": f"「{world['name']}」暂未检索到可核验的知乎材料，请切换其他视角或调整问题。"}
        return

    if trace:
        ev = trace.add(
            "CocoonRetrieverAgent",
            "去重与跨世界差异筛选完成",
            f"命中 {len(sources)} 份候选材料（其中 {min(len(fresh_pool), len(sources))} 份为该世界独有来源）",
        )
        yield {"trace": ev}

    yield {"worldSources": sources}
    for s in sources[:8]:
        yield {"sourceCard": {**base_api.raw_card(s), "worldId": world["id"], "worldName": world["name"]}}

    yield {"status": f"已获取 {len(sources)} 份「{world['name']}」候选材料，正在按该茧房偏好过滤异质声音并逐字核验原文…"}

    polarity_directive = _cocoon_polarity_directive(bias)
    instruction = f"""你是「{world['name']}」的专属信息茧房过滤与观点提炼 Agent（CocoonRetrieverAgent）。
当前议题：{topic}
当前视角人设：{world['persona']}
该信息茧房的立场极性（stanceBias）：{bias:+.2f}（+1 为完全支持原议题，-1 为完全反对原议题）
该信息茧房的核心假设：{world['coreAssumption']}
该信息茧房的过滤规则：{world['cocoonFilter']}

{polarity_directive}

严格核验要求：
1. `quote` 必须是从对应摘要中**连续逐字摘录**的 15~90 字真实原句，绝不能改写或捏造！
2. `label`（10字内）和 `preview`（18字内）要鲜明体现「{world['name']}」的视角聚焦点。
3. `story`（85字内）解释为什么处于「{world['persona']}」处境的人会强烈共鸣或关注这段原话。
4. `stanceScore` 必须客观反映**该条原话本身**相对原议题的支持度（-1.0 到 +1.0，正数代表支持/肯定原议题，负数代表反对/质疑/劝退），`whatIfPrompts` 给 2 个 6~14 字可测试的假设条件。
5. `cocoonSummary`（52字内）尖锐指出：如果一个人长期只看这个世界的信息流，他会坚信什么单边结论，以及被该茧房隐藏了什么盲区。

返回 JSON：
{{
  "cocoonSummary": "...",
  "views": [
    {{"source": 0, "label": "...", "preview": "...", "story": "...", "quote": "...", "stanceScore": 0.72, "whatIfPrompts": ["...", "..."]}}
  ]
}}
"""
    cocoon_summary = ""
    views = []
    llm_returned_count = 0
    try:
        parsed = call_json_llm(
            instruction,
            {"topic": topic, "sources": [{"source": i, "author": s.get("author"), "text": s["text"]} for i, s in enumerate(sources)]},
            temperature=0.25,
        )
        cocoon_summary = str(parsed.get("cocoonSummary") or "").strip()[:120]
        rows = parsed.get("views") if isinstance(parsed.get("views"), list) else []
        seen = set()
        for row in rows:
            if not isinstance(row, dict):
                continue
            idx = row.get("source")
            if type(idx) is not int or not 0 <= idx < len(sources) or idx in seen:
                continue
            if not all(isinstance(row.get(k), str) and row[k].strip() for k in ("label", "preview", "story", "quote")):
                continue
            span = base_api.find_quote_span(sources[idx]["text"], row["quote"])
            if span is None:
                continue
            start, end = span
            exact_quote = sources[idx]["text"][start:end]
            views.append({
                "label": row["label"].strip()[:16],
                "preview": row["preview"].strip()[:36],
                "story": row["story"].strip()[:140],
                "quote": exact_quote,
                "stanceScore": base_api.stance(row.get("stanceScore")),
                "whatIfPrompts": [str(p).strip()[:24] for p in (row.get("whatIfPrompts") or []) if isinstance(p, str) and p.strip()][:2],
                "worldId": world["id"],
                "worldName": world["name"],
                "source": sources[idx],
                "range": [start, end],
            })
            seen.add(idx)
        llm_returned_count = len(views)
    except ZhihuError as exc:
        cocoon_summary = f"模型解读暂不可用（{exc}），已保留可溯源原文摘录。"

    purity_dropped = 0
    if views:
        views, purity_dropped = _enforce_cocoon_purity(views, bias)
    else:
        views = [{**base_api.raw_card(s), "worldId": world["id"], "worldName": world["name"]} for s in sources[:8]]

    filtered_out_count = max(0, len(sources) - len(views)) if llm_returned_count > 0 else 0

    fallback_note = ""
    if "zhihu" not in modes:
        fallback_note = "知乎开放检索限额，已透明切换公开原文检索"

    if trace:
        filter_detail = f" · 茧房过滤屏蔽 {filtered_out_count} 条异质/反方候选" if filtered_out_count > 0 else ""
        ev = trace.add(
            "CocoonRetrieverAgent",
            f"「{world['name']}」茧房构建完成",
            f"产出 {len(views)} 张逐字引文核验观点卡{filter_detail}" + (f"（{fallback_note}）" if fallback_note else ""),
        )
        yield {"trace": ev}

    for v in views:
        yield {"view": v}
    yield {
        "worldReady": {
            "worldId": world["id"],
            "count": len(views),
            "keepIds": [v["source"]["id"] for v in views],
            "cocoonSummary": cocoon_summary or world.get("tagline") or "",
            "fallbackNote": fallback_note,
            "filteredOutCount": filtered_out_count,
            "purityDroppedCount": purity_dropped,
            "sourceIds": [v["source"]["id"] for v in views],
        }
    }
