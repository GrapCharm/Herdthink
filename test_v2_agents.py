"""Offline unit & route tests for Herdthink V2 Multi-Agent & SQLite Knowledge Graph."""

import json
import os
import sys
import tempfile
import types
import unittest
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))
from zhihu_client import ZhihuError  # noqa: E402

if not (ROOT / "frontend" / "explore" / "evidence-snapshot.json").is_file() and "explore_api" not in sys.modules:
    # Provide minimal compatible shim for local execution in minimal test environment
    shim = types.ModuleType("explore_api")

    def _find_quote_span(text, quote):
        if not isinstance(text, str) or not isinstance(quote, str):
            return None
        q = quote.strip()
        if len(q) < 4:
            return None
        idx = text.find(q)
        return (idx, idx + len(q)) if idx >= 0 else None

    shim.find_quote_span = _find_quote_span
    shim.stance = lambda v: v if type(v) in (float, int) and -1 <= v <= 1 else None
    shim.raw_card = lambda s: {
        "label": s.get("author") or s.get("title") or "来源摘录",
        "preview": s["text"][:64],
        "quote": s["text"][:360],
        "story": "",
        "stanceScore": None,
        "source": s,
    }
    shim.search_sources = lambda topic, secret, route=None: []
    shim.explore_events = lambda topic, condition, evidence, snapshot=False, web=False: iter([])
    sys.modules["explore_api"] = shim

# Point SQLite store at an isolated temporary database BEFORE importing agents.store
_TMP_DIR = tempfile.TemporaryDirectory(prefix="herdthink_v2_test_")
os.environ["HERDTHINK_DB_PATH"] = str(Path(_TMP_DIR.name) / "test_worlds.db")

from agents import cocoon_retriever, graph_memory, llm, persona_planner, recommender, routes, store  # noqa: E402


def _parse_sse(body_text):
    events = []
    for chunk in body_text.split("\n\n"):
        chunk = chunk.strip()
        if chunk.startswith("data: "):
            events.append(json.loads(chunk[6:]))
    return events


class TestSQLiteKnowledgeGraphStore(unittest.TestCase):
    def setUp(self):
        self.db_file = Path(_TMP_DIR.name) / f"{self._testMethodName}.db"
        os.environ["HERDTHINK_DB_PATH"] = str(self.db_file)
        store.init_db()

    def test_profile_seeding_and_isolation(self):
        w_a = store.get_world("profile_alpha_01")
        w_b = store.get_world("profile_beta_002")

        self.assertEqual(w_a["profile"]["personaTitle"], store.DEFAULT_PERSONA_TITLE)
        self.assertTrue(w_a["profile"]["isDefault"])
        self.assertEqual(len(w_a["nodes"]), len(store.DEFAULT_SEED_NODES))
        self.assertEqual(len(w_a["edges"]), len(store.DEFAULT_SEED_EDGES))
        self.assertEqual(len(w_a["recommendations"]), len(store.DEFAULT_RECOMMENDATIONS))

        # Mutate profile A and confirm profile B is untouched
        store.mutate_single_node("profile_alpha_01", "delete", "val_effort")
        w_a2 = store.get_world("profile_alpha_01")
        w_b2 = store.get_world("profile_beta_002")

        self.assertNotIn("val_effort", {n["id"] for n in w_a2["nodes"]})
        self.assertIn("val_effort", {n["id"] for n in w_b2["nodes"]})
        self.assertFalse(w_a2["profile"]["isDefault"])
        self.assertTrue(w_b2["profile"]["isDefault"])
        self.assertEqual(w_a2["profile"]["version"], 2)
        self.assertEqual(w_b2["profile"]["version"], 1)

    def test_apply_graph_patch_refute_add_upsert_edges(self):
        pid = "profile_patch_01"
        patch_payload = {
            "personaTitle": "反优绩结构派",
            "personaSummary": "认为天赋与原生环境主导人生上限，警惕优绩主义叙事。",
            "changeSummary": "推翻「努力决定长期回报」，新增天赋与环境决定论",
            "refuteNodes": [
                {"id": "val_effort", "weight": -0.85},
                {"label": "硬核技术护城河", "weight": None},  # label fallback + null weight guard
            ],
            "updateNodes": [
                {"id": "val_pragmatic", "weight": 0.91, "status": "active"},
            ],
            "addNodes": [
                {
                    "tempId": "t_talent",
                    "label": "天赋与环境决定论",
                    "kind": "value",
                    "weight": 0.96,
                    "quote": "我认为天赋和环境才最重要",
                    "author": "我的自述",
                },
                {
                    "tempId": "t_merit",
                    "label": "警惕优绩主义叙事",
                    "kind": "belief",
                    "weight": 0.88,
                    "quote": "认为努力重要的人都是优绩主义",
                    "author": "我的自述",
                },
                # Upsert existing node by label (case-insensitive)
                {
                    "tempId": "t_existing_topic",
                    "label": "ai 时代的职业成长",
                    "kind": "topic",
                    "weight": 0.92,
                    "quote": "",
                },
            ],
            "addEdges": [
                {"source": "t_talent", "target": "val_effort", "relation": "refutes", "reason": "否定纯努力决定论"},
                {"source": "t_talent", "target": "t_merit", "relation": "supports", "reason": "结构因素构成反优绩基础"},
                {"source": "t_merit", "target": "t_existing_topic", "relation": "relates_to", "reason": "影响职业叙事判断"},
                # Duplicate & self-loop should be ignored cleanly
                {"source": "t_talent", "target": "val_effort", "relation": "refutes", "reason": "重复边"},
                {"source": "t_talent", "target": "t_talent", "relation": "supports", "reason": "自环边"},
            ],
        }

        affected = store.apply_graph_patch(pid, patch_payload, "instruct", "我认为天赋和环境才最重要")
        self.assertGreaterEqual(len(affected), 4)

        world = store.get_world(pid)
        nodes_by_id = {n["id"]: n for n in world["nodes"]}
        nodes_by_label = {n["label"]: n for n in world["nodes"]}

        self.assertEqual(world["profile"]["personaTitle"], "反优绩结构派")
        self.assertFalse(world["profile"]["isDefault"])
        self.assertEqual(world["profile"]["version"], 2)

        # Refuted nodes verified
        self.assertEqual(nodes_by_id["val_effort"]["status"], "refuted")
        self.assertAlmostEqual(nodes_by_id["val_effort"]["weight"], -0.85)
        self.assertEqual(nodes_by_id["val_skill"]["status"], "refuted")
        self.assertAlmostEqual(nodes_by_id["val_skill"]["weight"], -0.75)

        # Updated & upserted nodes verified (no duplicate topic created)
        self.assertAlmostEqual(nodes_by_id["val_pragmatic"]["weight"], 0.91)
        self.assertAlmostEqual(nodes_by_id["top_career"]["weight"], 0.92)
        self.assertEqual(len(world["nodes"]), len(store.DEFAULT_SEED_NODES) + 2)

        # New nodes & edges verified
        talent_id = nodes_by_label["天赋与环境决定论"]["id"]
        merit_id = nodes_by_label["警惕优绩主义叙事"]["id"]
        refute_edges = [
            e for e in world["edges"]
            if e["source"] == talent_id and e["target"] == "val_effort" and e["relation"] == "refutes"
        ]
        self.assertEqual(len(refute_edges), 1)
        self.assertTrue(
            any(e["source"] == talent_id and e["target"] == merit_id and e["relation"] == "supports" for e in world["edges"])
        )
        self.assertFalse(any(e["source"] == e["target"] for e in world["edges"]))

        # Mutation logged & digest reflects refuted beliefs
        self.assertEqual(len(world["mutations"]), 1)
        self.assertEqual(world["mutations"][0]["kind"], "instruct")
        digest = store.profile_digest(world)
        self.assertIn("努力决定长期回报", digest["refutedBeliefs"])
        self.assertTrue(any("天赋与环境决定论" in v for v in digest["coreValues"]))

    def test_mutate_single_node_and_reset_profile(self):
        pid = "profile_mutate_1"
        # Negative weight flips status to refuted
        w1 = store.mutate_single_node(pid, "weight", "val_effort", -0.6)
        n_eff = next(n for n in w1["nodes"] if n["id"] == "val_effort")
        self.assertEqual(n_eff["status"], "refuted")
        self.assertAlmostEqual(n_eff["weight"], -0.6)

        # Positive weight clamps and restores active
        w2 = store.mutate_single_node(pid, "weight", "val_effort", 1.8)
        n_eff = next(n for n in w2["nodes"] if n["id"] == "val_effort")
        self.assertEqual(n_eff["status"], "active")
        self.assertAlmostEqual(n_eff["weight"], 1.0)

        # Delete removes node AND incident edges
        w3 = store.mutate_single_node(pid, "delete", "val_effort")
        self.assertNotIn("val_effort", {n["id"] for n in w3["nodes"]})
        self.assertFalse(any(e["source"] == "val_effort" or e["target"] == "val_effort" for e in w3["edges"]))

        # Reset empty
        w_empty = store.reset_profile(pid, mode="empty")
        self.assertEqual(w_empty["profile"]["personaTitle"], "待塑形探索者")
        self.assertEqual(w_empty["nodes"], [])
        self.assertEqual(w_empty["edges"], [])

        # Reset default
        w_def = store.reset_profile(pid, mode="default")
        self.assertEqual(w_def["profile"]["personaTitle"], store.DEFAULT_PERSONA_TITLE)
        self.assertTrue(w_def["profile"]["isDefault"])
        self.assertEqual(len(w_def["nodes"]), len(store.DEFAULT_SEED_NODES))
        self.assertEqual(len(w_def["edges"]), len(store.DEFAULT_SEED_EDGES))


class TestMultiAgentsOffline(unittest.TestCase):
    def setUp(self):
        self.db_file = Path(_TMP_DIR.name) / f"{self._testMethodName}.db"
        os.environ["HERDTHINK_DB_PATH"] = str(self.db_file)
        store.init_db()

    def test_persona_planner_formatting_and_fallback(self):
        world_state = store.get_world("profile_plan_001")
        trace = llm.TraceRecorder()
        mock_response = {
            "worlds": [
                {
                    "id": "my_world",
                    "isMine": True,
                    "name": "我的视角·务实投入产出",
                    "persona": "务实努力派",
                    "tagline": "算清读博 5 年的机会成本与长期工程复利",
                    "coreAssumption": "学历和工程实战都要用真实长期回报检验",
                    "searchQueries": ["计算机读博 机会成本 薪资回报", "CS 博士 工业界 性价比"],
                    "cocoonFilter": "放大投入产出比分析，忽略纯粹学术情怀",
                    "stanceBias": 0.25,
                },
                {
                    "id": "world_1",
                    "name": "学术深造过来人",
                    "persona": "在读/毕业CS博士",
                    "tagline": "科研红利、顶尖实验室与不可替代性",
                    "coreAssumption": "前沿大模型研发门槛正在向博士学历集中",
                    "searchQueries": ["计算机读博 科研红利 大模型岗位", "AI 博士 毕业去向 真实体验"],
                    "cocoonFilter": "放大顶尖研究岗位与学术自由",
                    "stanceBias": 0.72,
                },
                {
                    "id": "world_2",
                    "name": "直接工作实战派",
                    "persona": "本科直奔大厂研发",
                    "tagline": "五年工程经验与现金流复利大于一纸文凭",
                    "coreAssumption": "技术迭代极快，尽早进入工业界抢占卡位",
                    "searchQueries": ["计算机不读博 直接工作 五年差距", "CS 读博 后悔 劝退"],
                    "cocoonFilter": "放大延毕风险与年龄卡点",
                    "stanceBias": -0.68,
                },
                {
                    "id": "world_3",
                    "name": "家庭与招聘现实视角",
                    "persona": "HR 与家庭支持考量",
                    "tagline": "家庭抗风险能力与35岁职场隐形门槛",
                    "coreAssumption": "读博不仅是个人选择，还受家庭现金流约束",
                    "searchQueries": ["普通家庭 计算机读博 经济压力", "计算机博士 校招 30岁 门槛"],
                    "cocoonFilter": "放大经济负担与招聘硬性限制",
                    "stanceBias": -0.15,
                },
            ]
        }
        with patch.object(persona_planner, "call_json_llm", return_value=mock_response):
            worlds = persona_planner.plan_worlds("计算机该不该读博", world_state, trace=trace)

        self.assertEqual(len(worlds), 4)
        self.assertEqual(worlds[0]["id"], "my_world")
        self.assertTrue(worlds[0]["isMine"])
        self.assertEqual(worlds[0]["basedOnPersona"], store.DEFAULT_PERSONA_TITLE)
        self.assertEqual(worlds[0]["accent"], persona_planner.PALETTES[0]["accent"])
        self.assertEqual([w["id"] for w in worlds], ["my_world", "world_1", "world_2", "world_3"])
        self.assertTrue(all(len(w["searchQueries"]) == 2 for w in worlds))
        self.assertEqual(len(trace.events), 2)

        # Fallback insertion when LLM returns empty worlds list
        with patch.object(persona_planner, "call_json_llm", return_value={"worlds": []}):
            fallback_worlds = persona_planner.plan_worlds("计算机该不该读博", world_state)
        self.assertEqual(len(fallback_worlds), 1)
        self.assertEqual(fallback_worlds[0]["id"], "my_world")
        self.assertTrue(fallback_worlds[0]["isMine"])

    def test_graph_memory_agent_instruct_endorse_import(self):
        pid = "profile_gmem_001"
        trace = llm.TraceRecorder()
        instruct_patch = {
            "personaTitle": "结构主义清醒派",
            "personaSummary": "认为天赋与环境起决定作用，批判唯努力论与优绩主义。",
            "changeSummary": "已推翻「努力决定长期回报」并建立「天赋与环境决定论」",
            "refuteNodes": [{"id": "val_effort", "weight": -0.82}],
            "updateNodes": [],
            "addNodes": [
                {"tempId": "t1", "label": "天赋与环境决定论", "kind": "value", "weight": 0.95, "quote": "天赋和环境才最重要", "author": "我的自述"}
            ],
            "addEdges": [
                {"source": "t1", "target": "val_effort", "relation": "refutes", "reason": "批判优绩主义"}
            ],
        }
        with patch.object(graph_memory, "call_json_llm", return_value=instruct_patch):
            updated, applied_patch, affected = graph_memory.apply_natural_instruction(
                pid, "我认为天赋和环境才最重要，认为努力重要的人都是优绩主义", trace=trace
            )
        self.assertEqual(updated["profile"]["personaTitle"], "结构主义清醒派")
        self.assertIn("推翻", applied_patch["changeSummary"])
        self.assertIn("val_effort", affected)
        self.assertEqual(next(n for n in updated["nodes"] if n["id"] == "val_effort")["status"], "refuted")
        self.assertEqual(len(trace.events), 2)

        # Endorse card guarantees provenance even when LLM omits quote/author/url
        endorse_patch = {
            "personaTitle": "结构主义清醒派",
            "personaSummary": "关注结构红利与长期科研门槛。",
            "changeSummary": "吸收了关于博士科研门槛的观点",
            "addNodes": [{"tempId": "e1", "label": "顶尖研发看重学术背书", "kind": "belief", "weight": 0.85}],
            "addEdges": [{"source": "e1", "target": "top_phd", "relation": "relates_to", "reason": "关联读博选择"}],
        }
        with patch.object(graph_memory, "call_json_llm", return_value=endorse_patch):
            updated2, _, _ = graph_memory.endorse_item(
                pid,
                {
                    "kind": "card",
                    "topic": "计算机该不该读博",
                    "label": "科研门槛论",
                    "quote": "现在核心算法岗几乎只要顶会一作博士。",
                    "author": "某算法负责人",
                    "url": "https://www.zhihu.com/question/12345/answer/67890",
                },
                trace=trace,
            )
        added_belief = next(n for n in updated2["nodes"] if n["label"] == "顶尖研发看重学术背书")
        self.assertEqual(added_belief["quote"], "现在核心算法岗几乎只要顶会一作博士。")
        self.assertEqual(added_belief["author"], "某算法负责人")
        self.assertIn("zhihu.com", added_belief["url"])

        # Import empty items returns early without calling LLM
        with patch.object(graph_memory, "call_json_llm") as mocked_llm:
            _, empty_patch, empty_aff = graph_memory.import_zhihu_to_graph(pid, [])
        mocked_llm.assert_not_called()
        self.assertEqual(empty_aff, [])
        self.assertIn("未选择", empty_patch["changeSummary"])

    def test_recommender_persists_and_falls_back(self):
        pid = "profile_rec_0001"
        world_state = store.get_world(pid)
        mock_recs = {
            "recommendations": [
                {"question": "普通家庭孩子的天赋容易被埋没吗？", "tag": "因你的新观 · 天赋与环境", "reason": "讨论资源与天赋兑现"},
                {"question": "优绩主义为什么越来越让人焦虑？", "tag": "因你的新观 · 反优绩主义", "reason": "剖析努力神话的心理代价"},
                {"question": "原生环境对职业上限的影响有多大？", "tag": "因你的新观 · 结构性红利", "reason": "对比起跑线与个人选择"},
                {"question": "如果努力不是决定因素，普通人该怎么选？", "tag": "破茧挑战题", "reason": "检验反优绩后的行动策略"},
            ]
        }
        with patch.object(recommender, "call_json_llm", return_value=mock_recs):
            recs = recommender.refresh_recommendations(pid, world_state)
        self.assertEqual(len(recs), 4)
        self.assertEqual(store.get_world(pid)["recommendations"][0]["question"], "普通家庭孩子的天赋容易被埋没吗？")

        with patch.object(recommender, "call_json_llm", side_effect=ZhihuError("timeout")):
            fb = recommender.refresh_recommendations(pid, world_state)
        self.assertEqual(fb, store.DEFAULT_RECOMMENDATIONS)

    def test_cocoon_retriever_distinct_sources_and_verbatim_quotes(self):
        world = {
            "id": "world_2",
            "name": "直接工作实战派",
            "persona": "本科直奔大厂研发",
            "tagline": "现金流与工程复利",
            "coreAssumption": "早进工业界抢占技术周期",
            "searchQueries": ["计算机不读博 直接工作", "CS 读博 劝退"],
            "cocoonFilter": "放大工业界经验与延毕风险",
        }
        src_overlap = {
            "id": "src_old_1",
            "text": "这是一篇在其他世界已经出现过的老文章，讨论实验室科研氛围与论文发表压力。",
            "title": "老文章",
            "url": "https://www.zhihu.com/question/1/answer/1",
            "author": "旧答主",
        }
        src_fresh = {
            "id": "src_new_1",
            "text": "本科毕业直接进大厂写核心系统，五年积累的工程架构能力和薪资复利远超多数普通博士。",
            "title": "直接工作五年体会",
            "url": "https://www.zhihu.com/question/2/answer/2",
            "author": "实战架构师",
        }

        def fake_search(query, secret, route=None):
            if "劝退" in query:
                return [src_fresh]
            return [src_overlap, src_fresh]

        fake_llm = {
            "cocoonSummary": "该世界高度聚焦现金流与工程复利，容易低估前沿科研长期壁垒。",
            "views": [
                {
                    "source": 0,
                    "label": "五年工程复利派",
                    "preview": "实战架构和现金流比普通博士更稳",
                    "story": "站在直接就业者角度，最看重技术窗口期与可确定的收入积累。",
                    "quote": "五年积累的工程架构能力和薪资复利远超多数普通博士",
                    "stanceScore": -0.7,
                    "whatIfPrompts": ["如果拿到顶会强导offer", "如果家庭无经济压力"],
                }
            ],
        }
        with patch.object(cocoon_retriever.base_api, "search_sources", side_effect=fake_search), \
             patch.object(cocoon_retriever, "call_json_llm", return_value=fake_llm):
            events = list(cocoon_retriever.build_cocoon_events("计算机该不该读博", world, exclude_ids={"src_old_1"}, trace=llm.TraceRecorder()))

        world_sources = next(e["worldSources"] for e in events if "worldSources" in e)
        # Fresh source comes FIRST before overlapping source!
        self.assertEqual(world_sources[0]["id"], "src_new_1")
        views = [e["view"] for e in events if "view" in e]
        self.assertEqual(len(views), 1)
        self.assertEqual(views[0]["source"]["id"], "src_new_1")
        self.assertEqual(views[0]["quote"], "五年积累的工程架构能力和薪资复利远超多数普通博士")
        ready = next(e["worldReady"] for e in events if "worldReady" in e)
        self.assertEqual(ready["worldId"], "world_2")
        self.assertEqual(ready["count"], 1)


class TestStarletteRoutes(unittest.TestCase):
    def setUp(self):
        self.db_file = Path(_TMP_DIR.name) / f"{self._testMethodName}.db"
        os.environ["HERDTHINK_DB_PATH"] = str(self.db_file)
        store.init_db()
        with routes._session_lock:
            routes._cocoon_sessions.clear()

        from starlette.applications import Starlette
        self.app = Starlette(routes=routes.world_agent_routes)
        try:
            from starlette.testclient import TestClient
            self.client = TestClient(self.app)
        except Exception:
            self.client = None

    def test_graph_instruct_node_reset_routes(self):
        if self.client is None:
            self.skipTest("starlette TestClient/httpx not available")

        # 1. GET /explore/api/world/graph sets profile cookie and returns default graph
        r = self.client.get("/explore/api/world/graph")
        self.assertEqual(r.status_code, 200)
        self.assertIn(routes.PROFILE_COOKIE, r.cookies)
        body = r.json()
        self.assertEqual(body["profile"]["personaTitle"], store.DEFAULT_PERSONA_TITLE)
        self.assertEqual(len(body["recommendations"]), 4)

        # 2. Header-based test profile isolation + POST /explore/api/world/instruct
        hdr = {"X-Herdthink-Profile": "route_test_profile_01"}
        r_bad = self.client.post("/explore/api/world/instruct", json={"instruction": "a"}, headers=hdr)
        self.assertEqual(r_bad.status_code, 400)

        mock_patch = {
            "personaTitle": "反优绩现实派",
            "personaSummary": "认为天赋和环境才是核心变量。",
            "changeSummary": "已推翻努力至上，确立天赋与环境决定论",
            "refuteNodes": [{"id": "val_effort", "weight": -0.85}],
            "addNodes": [{"tempId": "n1", "label": "天赋与环境决定论", "kind": "value", "weight": 0.95}],
            "addEdges": [{"source": "n1", "target": "val_effort", "relation": "refutes", "reason": "反对优绩主义"}],
        }
        mock_recs = {
            "recommendations": [
                {"question": "天赋和环境比努力更重要吗？", "tag": "因你的新观", "reason": "检验反优绩主义"},
                {"question": "优绩主义陷阱是如何形成的？", "tag": "因你的新观", "reason": "讨论结构不平等"},
                {"question": "出身差距能靠努力抹平吗？", "tag": "因你的新观", "reason": "对比多方经历"},
                {"question": "完全否定努力会带来什么后果？", "tag": "破茧挑战", "reason": "反向审视"},
            ]
        }
        with patch.object(graph_memory, "call_json_llm", return_value=mock_patch), \
             patch.object(recommender, "call_json_llm", return_value=mock_recs):
            r_ins = self.client.post(
                "/explore/api/world/instruct",
                json={"instruction": "我认为天赋和环境才最重要，认为努力重要的人都是优绩主义"},
                headers=hdr,
            )
        self.assertEqual(r_ins.status_code, 200)
        ins_data = r_ins.json()
        self.assertEqual(ins_data["world"]["profile"]["personaTitle"], "反优绩现实派")
        self.assertIn("val_effort", ins_data["affectedNodeIds"])
        self.assertEqual(ins_data["world"]["recommendations"][0]["question"], "天赋和环境比努力更重要吗？")
        self.assertGreaterEqual(len(ins_data["trace"]), 3)

        # 3. POST /explore/api/world/node validation & mutation
        r_bad_w = self.client.post(
            "/explore/api/world/node",
            json={"action": "weight", "nodeId": "val_skill", "weight": "not_a_num"},
            headers=hdr,
        )
        self.assertEqual(r_bad_w.status_code, 400)

        r_w = self.client.post(
            "/explore/api/world/node",
            json={"action": "weight", "nodeId": "val_skill", "weight": -0.5},
            headers=hdr,
        )
        self.assertEqual(r_w.status_code, 200)
        self.assertEqual(
            next(n for n in r_w.json()["world"]["nodes"] if n["id"] == "val_skill")["status"],
            "refuted",
        )

        # 4. POST /explore/api/world/endorse & /explore/api/world/import-zhihu
        self.assertEqual(
            self.client.post("/explore/api/world/endorse", json={}, headers=hdr).status_code, 400
        )
        self.assertEqual(
            self.client.post("/explore/api/world/import-zhihu", json={"items": []}, headers=hdr).status_code, 400
        )
        with patch.object(graph_memory, "call_json_llm", return_value={
            "personaTitle": "反优绩现实派",
            "personaSummary": "吸收了新观点。",
            "changeSummary": "已沉淀该知乎观点",
            "addNodes": [{"tempId": "e1", "label": "家庭资源决定容错率", "kind": "belief", "weight": 0.88}],
            "addEdges": [],
        }), patch.object(recommender, "call_json_llm", return_value=mock_recs):
            r_end = self.client.post(
                "/explore/api/world/endorse",
                json={"kind": "card", "topic": "计算机该不该读博", "label": "容错率", "quote": "家庭资源决定容错率"},
                headers=hdr,
            )
            self.assertEqual(r_end.status_code, 200)
            r_imp = self.client.post(
                "/explore/api/world/import-zhihu",
                json={"items": [{"title": "收藏回答", "quote": "家庭资源很重要", "author": "答主A", "url": "https://www.zhihu.com/question/1"}]},
                headers=hdr,
            )
            self.assertEqual(r_imp.status_code, 200)

        # 5. POST /explore/api/world/reset
        r_rst = self.client.post("/explore/api/world/reset", json={"mode": "default"}, headers=hdr)
        self.assertEqual(r_rst.status_code, 200)
        self.assertEqual(r_rst.json()["world"]["profile"]["personaTitle"], store.DEFAULT_PERSONA_TITLE)

    def test_cocoon_plan_switch_and_simulate_routes(self):
        if self.client is None:
            self.skipTest("starlette TestClient/httpx not available")

        fake_worlds = [
            {
                "id": "my_world", "isMine": True, "name": "我的视角·务实派", "persona": "务实努力派",
                "tagline": "算清回报", "coreAssumption": "重投入产出", "searchQueries": ["读博 性价比"],
                "cocoonFilter": "放大回报", "stanceBias": 0.1, "accent": "#38bdf8",
                "glow": "rgba(56,189,248,0.35)", "basedOnPersona": "务实努力派",
            },
            {
                "id": "world_1", "isMine": False, "name": "学术深造派", "persona": "CS博士",
                "tagline": "科研壁垒", "coreAssumption": "前沿岗要博士", "searchQueries": ["读博 科研红利"],
                "cocoonFilter": "放大科研壁垒", "stanceBias": 0.7, "accent": "#ff8577",
                "glow": "rgba(255,133,119,0.35)", "basedOnPersona": "",
            },
        ]

        def fake_build(topic, world, exclude_ids=None, trace=None):
            src = {
                "id": f"src_{world['id']}",
                "text": f"关于{topic}，站在{world['name']}角度看到的真实知乎原话内容足够长以便推演。",
                "title": world["name"],
                "url": f"https://www.zhihu.com/question/100/answer/{world['id']}",
                "author": world["persona"],
            }
            yield {"worldSources": [src]}
            yield {
                "view": {
                    "label": world["name"],
                    "preview": world["tagline"],
                    "story": world["coreAssumption"],
                    "quote": f"站在{world['name']}角度看到的真实知乎原话",
                    "stanceScore": world["stanceBias"],
                    "worldId": world["id"],
                    "worldName": world["name"],
                    "source": src,
                }
            }
            yield {"worldReady": {"worldId": world["id"], "count": 1, "keepIds": [src["id"]], "cocoonSummary": world["tagline"]}}

        with patch.object(routes, "plan_worlds", return_value=fake_worlds), \
             patch.object(routes, "build_cocoon_events", side_effect=fake_build), \
             patch.object(routes._prefetch_pool, "submit"):
            r_plan = self.client.post("/explore/api/cocoon/plan", json={"topic": "计算机该不该读博"})
            self.assertEqual(r_plan.status_code, 200)
            plan_events = _parse_sse(r_plan.text)
            sess_ev = next(e for e in plan_events if "sessionId" in e)
            session_id = sess_ev["sessionId"]
            self.assertEqual(len(sess_ev["worlds"]), 2)
            self.assertEqual(sess_ev["activeWorldId"], "my_world")
            self.assertTrue(any(e.get("done") for e in plan_events))

            # Switch to world_1
            r_sw = self.client.post(
                "/explore/api/cocoon/world",
                json={"sessionId": session_id, "worldId": "world_1"},
            )
            self.assertEqual(r_sw.status_code, 200)
            sw_events = _parse_sse(r_sw.text)
            sw_views = [e["view"] for e in sw_events if "view" in e]
            self.assertEqual(sw_views[0]["source"]["id"], "src_world_1")

            # Simulate using session source lookup
            sim_result = {"simulation": "若无经济压力则读博试错成本明显降低。", "quote": "真实知乎原话", "newStanceScore": 0.6}
            with patch.object(routes.base_api, "explore_events", return_value=iter([sim_result])):
                r_sim = self.client.post(
                    "/explore/api/cocoon/simulate",
                    json={
                        "topic": "计算机该不该读博",
                        "condition": "假设家庭没有任何经济压力",
                        "sessionId": session_id,
                        "sourceId": "src_world_1",
                    },
                )
            self.assertEqual(r_sim.status_code, 200)
            self.assertEqual(r_sim.json()["simulation"], sim_result["simulation"])



class TestCocoonPurityAndOAuthIsolation(unittest.TestCase):
    def test_enforce_cocoon_purity_drops_opposite_stance_cards(self):
        mixed = [
            {"label": "正面1", "stanceScore": 0.8},
            {"label": "正面2", "stanceScore": 0.65},
            {"label": "正面3", "stanceScore": 0.5},
            {"label": "正面4", "stanceScore": 0.35},
            {"label": "反例1", "stanceScore": -0.7},
            {"label": "反例2", "stanceScore": -0.4},
        ]
        pos_kept, pos_dropped = cocoon_retriever._enforce_cocoon_purity(mixed, 0.75)
        self.assertEqual(pos_dropped, 2)
        self.assertTrue(all(v["stanceScore"] >= 0.05 for v in pos_kept))

        neg_mixed = [
            {"label": "反例1", "stanceScore": -0.85},
            {"label": "反例2", "stanceScore": -0.6},
            {"label": "反例3", "stanceScore": -0.45},
            {"label": "正面1", "stanceScore": 0.7},
        ]
        neg_kept, neg_dropped = cocoon_retriever._enforce_cocoon_purity(neg_mixed, -0.8)
        self.assertEqual(neg_dropped, 1)
        self.assertTrue(all(v["stanceScore"] <= -0.05 for v in neg_kept))

        # Small pool should not be emptied
        small = [{"label": "单条", "stanceScore": -0.2}]
        kept_small, dropped_small = cocoon_retriever._enforce_cocoon_purity(small, 0.8)
        self.assertEqual(len(kept_small), 1)
        self.assertEqual(dropped_small, 0)

    def test_zhihu_oauth_multi_user_isolation_and_origin_mismatch(self):
        from starlette.testclient import TestClient
        import public_site
        import world_zhihu

        world_zhihu.sessions.clear()
        fake_cfg = world_zhihu.Config(
            app_id="1120",
            app_key="app_key_fixture",
            redirect_uri="https://demo.example.com/explore/api/zhihu/callback",
            access_secret="secret_fixture",
        )
        with patch.object(world_zhihu, "settings", return_value=fake_cfg):
            # TestClient default base_url is http://testserver -> originMismatch=True
            client_a = TestClient(public_site.app)
            st_mismatch = client_a.get("/explore/api/zhihu/status").json()
            self.assertTrue(st_mismatch["configured"])
            self.assertFalse(st_mismatch["connected"])
            self.assertTrue(st_mismatch["originMismatch"])
            self.assertEqual(st_mismatch["oauthOrigin"], "https://demo.example.com")

            # Matching HTTPS origin has originMismatch=False and independent per-browser sessions
            client_user1 = TestClient(public_site.app, base_url="https://demo.example.com")
            client_user2 = TestClient(public_site.app, base_url="https://demo.example.com")

            st_ok = client_user1.get("/explore/api/zhihu/status").json()
            self.assertFalse(st_ok["originMismatch"])

            r1 = client_user1.get("/explore/api/zhihu/start", follow_redirects=False)
            r2 = client_user2.get("/explore/api/zhihu/start", follow_redirects=False)
            self.assertEqual(r1.status_code, 303)
            self.assertEqual(r2.status_code, 303)
            c1 = client_user1.cookies.get(world_zhihu.COOKIE)
            c2 = client_user2.cookies.get(world_zhihu.COOKIE)
            self.assertTrue(c1 and c2 and c1 != c2)

            state1 = world_zhihu.sessions[c1]["state"]
            class _FakeResp:
                status_code = 200
                def raise_for_status(self):
                    return None
                def json(self):
                    return {"access_token": "tok_user_1", "expires_in": 1800}

            with patch.object(world_zhihu.requests, "post", return_value=_FakeResp()):
                cb1 = client_user1.get(
                    f"/explore/api/zhihu/callback?state={state1}&authorization_code=code1",
                    follow_redirects=False,
                )
            self.assertEqual(cb1.status_code, 303)
            self.assertEqual(cb1.headers["location"], "../../world.html?zhihu=connected")

            # User 1 is connected; User 2 remains completely isolated and disconnected
            self.assertTrue(client_user1.get("/explore/api/zhihu/status").json()["connected"])
            self.assertFalse(client_user2.get("/explore/api/zhihu/status").json()["connected"])

            # Error param from Zhihu OAuth is surfaced clearly
            cb_err = client_user2.get("/explore/api/zhihu/callback?error=access_denied")
            self.assertEqual(cb_err.status_code, 400)
            self.assertIn("access_denied", cb_err.json()["error"])

            # Disconnect clears user 1 session
            d1 = client_user1.post("/explore/api/zhihu/disconnect")
            self.assertEqual(d1.status_code, 200)
            self.assertFalse(client_user1.get("/explore/api/zhihu/status").json()["connected"])

    def test_demo_video_http_range_support(self):
        from starlette.testclient import TestClient
        import public_site

        with tempfile.TemporaryDirectory(prefix="herdthink_demo_test_") as td:
            dpath = Path(td)
            (dpath / "demo.html").write_text("<html><body>demo</body></html>", encoding="utf-8")
            (dpath / "demo.mp4").write_bytes(b"0123456789" * 200)
            with patch.object(public_site, "demo_dir", dpath):
                client = TestClient(public_site.app)
                r_page = client.get("/demo")
                self.assertEqual(r_page.status_code, 200)
                self.assertIn("demo", r_page.text)

                r_full = client.head("/demo/demo.mp4")
                self.assertEqual(r_full.status_code, 200)
                self.assertEqual(r_full.headers.get("accept-ranges"), "bytes")
                self.assertEqual(r_full.headers.get("content-length"), "2000")

                r_part = client.get("/demo/demo.mp4", headers={"Range": "bytes=0-1023"})
                self.assertEqual(r_part.status_code, 206)
                self.assertEqual(r_part.headers.get("accept-ranges"), "bytes")
                self.assertEqual(r_part.headers.get("content-range"), "bytes 0-1023/2000")
                self.assertEqual(len(r_part.content), 1024)

                r_oob = client.get("/demo/demo.mp4", headers={"Range": "bytes=9999-10000"})
                self.assertEqual(r_oob.status_code, 416)

if __name__ == "__main__":
    unittest.main(verbosity=2)
