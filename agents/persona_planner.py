"""PersonaPlannerAgent: Generates 3 external worlds + 1 personalized 'My Perspective' world."""

from .llm import call_json_llm
from .store import profile_digest

PALETTES = [
    {"accent": "#38bdf8", "glow": "rgba(56, 189, 248, 0.35)"},   # My Perspective (Ice Cyan)
    {"accent": "#ff8577", "glow": "rgba(255, 133, 119, 0.35)"},  # World 1 (Coral Warm)
    {"accent": "#34d399", "glow": "rgba(52, 211, 153, 0.35)"},   # World 2 (Aurora Emerald)
    {"accent": "#c084fc", "glow": "rgba(192, 132, 252, 0.35)"},  # World 3 (Nebula Violet)
]


def plan_worlds(topic, world_state, trace=None):
    digest = profile_digest(world_state)
    if trace:
        trace.add(
            "PersonaPlannerAgent",
            "读取个人认知图谱",
            f"当前画像「{digest['personaTitle']}」· 激活核心价值观 {len(digest['coreValues'])} 项，已推翻认知 {len(digest['refutedBeliefs'])} 项",
        )

    instruction = """你是 Herdthink 的「平行视角规划 Agent（PersonaPlannerAgent）」。
目标：围绕用户的提问，设计 4 个立场、处境和信息筛选机制截然不同的「信息茧房世界」，让用户强烈感受到：**在同一个信息茧房里刷到的全是一边倒的案例，而一旦切换到另一个平行世界，映入眼帘的全是截然相反的反例与群体声音！**

严格要求：
1. `stanceBias` 极性定义（**严格相对原议题本身**，务必遵守正负号！例如议题是「计算机该不该读博」，支持直接工作/劝退读博都属于反对读博，必须给负数！）：
   - `+0.55` 到 `+0.95`：**强烈支持 / 正向红利 / 成功案例茧房**（只放大正面收益、成功上岸与可行案例，完全屏蔽劝退与失败声音）。
   - `-0.95` 到 `-0.55`：**强烈反对 / 劝退避坑 / 负面反例茧房**（只放大踩坑后悔、高昂代价与结构性阻碍，完全屏蔽幸存者鸡汤）。
   - `-0.25` 到 `+0.25`：**特定群体切面 / 现实约束视角**（聚焦某一特定利益群体的现实账本）。
2. 第 1 个世界必须是 `id="my_world"` 的「我的视角」：
   - 必须深度贴合输入的 `userProfile`（特别是 `coreValues`、`endorsedBeliefs` 和刚刚推翻的 `refutedBeliefs`），并且表现出**鲜明的一边倒同温层倾向**（绝对不要四平八稳、正反都搜！）：
     - 若用户画像偏正向/相信长期投入与复利（如“务实努力派”“技术创业派”），针对“值不值得/该不该”类议题应倾向给出明确正向茧房（`stanceBias` 约 `+0.65 ~ +0.85`），检索词全部聚焦正面收益、成功经验、长期回报，避免使用“后悔/机会成本/劝退”等反向词！
     - 若用户刚刚推翻了“努力至上”、转而认同“天赋与环境决定论 / 反内卷 / 警惕风险”，则「我的视角」的 `stanceBias` 必须切换为明确负向/批判极性（约 `-0.65 ~ -0.85`），检索词全部聚焦结构性阻碍、天赋鸿沟、反优绩主义或代价案例！
3. 第 2、3、4 个世界（`world_1`, `world_2`, `world_3`）必须与 `my_world` 构成**极强对比**：
   - **`world_1` 必须是与 `my_world` 立场完全相反的对立反例茧房！** 如果 `my_world` 的 `stanceBias >= 0`，那么 `world_1` 的 `stanceBias` 必须 <= `-0.65`（纯劝退/反例/后悔/风险检索词）；如果 `my_world` 的 `stanceBias < 0`，那么 `world_1` 的 `stanceBias` 必须 >= `+0.65`（纯正向/逆袭/红利/值得检索词）！
   - `world_2` 和 `world_3` 代表另外两个截然不同的现实处境群体（如“直接工作早入行派”“行业招聘与家庭现实派”），`stanceBias` 正负号必须与其真实立场完全一致。
4. 每个世界提供 2 条高度同向、强极性、无交叉的知乎检索关键词 `searchQueries`（每条 6~18 字）：
   - 正向茧房只用正向词（如“真香 / 值得 / 高薪 / 长期回报 / 红利 / 逆袭”），绝不混入负面词！
   - 负向茧房只用负向词（如“后悔 / 劝退 / 踩坑 / 延毕 / 幻灭 / 血泪教训”），绝不混入正面词！
   - 严禁多个世界使用相同或高度雷同的关键词。
5. 输出 JSON 结构：
{
  "worlds": [
    {
      "id": "my_world",
      "isMine": true,
      "name": "6~10字世界名称（如：我的视角·长期复利派）",
      "persona": "10字内人物/处境标签",
      "tagline": "24字内一句话描述这个信息茧房最在意什么",
      "coreAssumption": "36字内描述该世界背后的核心前提假设",
      "searchQueries": ["强极性差异化知乎检索词1", "强极性差异化知乎检索词2"],
      "cocoonFilter": "22字内说明该茧房只放大哪类同向案例、屏蔽哪类相反声音",
      "stanceBias": 0.78
    }
  ]
}
"""
    raw = call_json_llm(
        instruction,
        {"topic": topic, "userProfile": digest},
        temperature=0.4,
    )
    items = raw.get("worlds") if isinstance(raw.get("worlds"), list) else []
    worlds = []
    seen_ids = set()
    for idx, item in enumerate(items[:4]):
        if not isinstance(item, dict):
            continue
        is_mine = idx == 0 or bool(item.get("isMine"))
        wid = "my_world" if is_mine and "my_world" not in seen_ids else f"world_{len(worlds)}"
        seen_ids.add(wid)
        queries = [
            str(q).strip()[:42]
            for q in (item.get("searchQueries") or [])
            if isinstance(q, str) and len(q.strip()) >= 3
        ][:2]
        if not queries:
            queries = [topic[:36]]
        palette = PALETTES[len(worlds) % len(PALETTES)]
        sb = item.get("stanceBias")
        stance_bias = float(sb) if isinstance(sb, (int, float)) and not isinstance(sb, bool) and -1 <= sb <= 1 else 0.0
        worlds.append({
            "id": wid,
            "isMine": wid == "my_world",
            "name": str(item.get("name") or ("我的视角" if wid == "my_world" else f"平行世界 {len(worlds)}")).strip()[:16],
            "persona": str(item.get("persona") or digest["personaTitle"]).strip()[:18],
            "tagline": str(item.get("tagline") or "").strip()[:56],
            "coreAssumption": str(item.get("coreAssumption") or "").strip()[:80],
            "searchQueries": queries,
            "cocoonFilter": str(item.get("cocoonFilter") or "").strip()[:48],
            "stanceBias": round(stance_bias, 2),
            "accent": palette["accent"],
            "glow": palette["glow"],
            "basedOnPersona": digest["personaTitle"] if wid == "my_world" else "",
        })

    if not any(w["id"] == "my_world" for w in worlds):
        worlds.insert(0, {
            "id": "my_world",
            "isMine": True,
            "name": f"我的视角·{digest['personaTitle'][:6]}",
            "persona": digest["personaTitle"],
            "tagline": digest["personaSummary"][:30],
            "coreAssumption": digest["personaSummary"][:60],
            "searchQueries": [f"{topic[:20]} {digest['personaTitle'][:8]}"],
            "cocoonFilter": "优先匹配你图谱中已认同的价值观与同向案例",
            "stanceBias": 0.0,
            "accent": PALETTES[0]["accent"],
            "glow": PALETTES[0]["glow"],
            "basedOnPersona": digest["personaTitle"],
        })

    worlds = worlds[:4]
    if trace:
        trace.add(
            "PersonaPlannerAgent",
            f"生成 {len(worlds)} 个强对比平行信息世界",
            " / ".join(
                f"{w['name']}（极性 {w['stanceBias']:+.2f} · 检索词：{'、'.join(w['searchQueries'])}）"
                for w in worlds
            ),
        )
    return worlds
