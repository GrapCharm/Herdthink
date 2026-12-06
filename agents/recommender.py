"""RecommendAgent: Refreshes personalized homepage questions whenever the Knowledge Graph mutates."""

from zhihu_client import ZhihuError
from .llm import call_json_llm
from .store import DEFAULT_RECOMMENDATIONS, profile_digest, save_recommendations


def refresh_recommendations(profile_id, world_state, trace=None):
    digest = profile_digest(world_state)
    if trace:
        trace.add(
            "RecommendAgent",
            "根据新图谱刷新主页个性化问题推荐",
            f"基于画像「{digest['personaTitle']}」重算 4 个推荐议题",
        )
    instruction = """你是 Herdthink 主页的「个性推荐刷新 Agent（RecommendAgent）」。
类似推荐算法根据用户偏好图谱刷新首页信息流：请严格根据用户最新的 `userProfile`（特别是刚新增的核心价值观 `coreValues`、刚推翻的旧观念 `refutedBeliefs` 与近期关注 `interestTopics`），生成 4 个极具知乎讨论张力、能立刻让用户感受到“主页推荐因为我的世界观改变而刷新了”的提问。

要求：
1. 前 3 个问题高度契合用户最新确立的价值观与视角偏好（例如用户刚说“天赋与环境才最重要、反优绩主义”，推荐题应立刻变成关于阶层/原生资源/优绩主义陷阱/天赋与努力博弈的知乎热议问题！）。
2. 第 4 个问题刻意设置 1 个“破茧挑战题”，带有一点反差张力。
3. 每个问题 10~24 字，附带简短 `tag`（14字内，明确点出是受图谱里哪项偏好驱动，如「因你的新观 · 天赋与环境决定论」）和 `reason`（28字内）。

返回 JSON：
{
  "recommendations": [
    {"question": "...", "tag": "...", "reason": "..."}
  ]
}
"""
    try:
        raw = call_json_llm(instruction, {"userProfile": digest}, temperature=0.55)
        rows = raw.get("recommendations") if isinstance(raw.get("recommendations"), list) else []
        cleaned = []
        seen = set()
        for r in rows:
            if not isinstance(r, dict):
                continue
            q = str(r.get("question") or "").strip()[:48]
            if not q or q in seen:
                continue
            seen.add(q)
            cleaned.append({
                "question": q,
                "tag": str(r.get("tag") or f"契合画像 · {digest['personaTitle']}").strip()[:24],
                "reason": str(r.get("reason") or "").strip()[:60],
            })
            if len(cleaned) == 4:
                break
        if len(cleaned) >= 2:
            save_recommendations(profile_id, cleaned)
            if trace:
                trace.add(
                    "RecommendAgent",
                    "主页个性化推荐已刷新落库",
                    " / ".join(c["question"] for c in cleaned),
                )
            return cleaned
    except ZhihuError:
        pass
    return DEFAULT_RECOMMENDATIONS
