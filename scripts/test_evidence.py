"""Offline regression tests for the evidence workflow (no credentials required)."""

import sys
import time
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import explore_api as api


class EvidenceTests(unittest.TestCase):
    def test_suggestion_requires_a_real_source_and_quote(self):
        valid = {"condition": "需要尽早就业", "source": 0, "quote": "提供全额资助"}
        with patch.object(
            api,
            "structured",
            return_value={
                "suggestions": [
                    valid,
                    valid,
                    {**valid, "source": 8},
                    {**valid, "quote": "虚构的原文"},
                ]
            },
        ):
            rows = api.suggest_conditions("读博", {"first": self.source})
        self.assertEqual(
            rows,
            [
                {
                    "condition": "需要尽早就业",
                    "quote": "提供全额资助",
                    "url": self.source["url"],
                }
            ],
        )

    def setUp(self):
        self.source = dict(
            id="first",
            text="实验室能为我提供全额资助。",
            author="甲",
            title="读博经历",
            query="读博",
            url="https://www.zhihu.com/question/1/answer/2",
        )
        self.new = dict(self.source, id="second", text="拿到资助后我决定读博。")
        self.token = "offline-regression"
        api._sessions[self.token] = (
            time.monotonic() + 60,
            "读博",
            {"first": self.source},
        )
        self.addCleanup(api._sessions.pop, self.token, None)

    def test_verified_quote(self):
        for quote, expected in [("提供全额资助", 1), ("肯定能毕业", 0)]:
            with patch.object(
                api,
                "structured",
                side_effect=[
                    {"matches": [{"id": "first", "quote": quote}]},
                    {"accepted": ["first"]},
                ],
            ):
                hits, _ = api.matched_quotes("", "读博", "资助", {"first": self.source})
                self.assertEqual(len(hits), expected)

    def test_single_search_and_repeat(self):
        with (
            patch.object(
                api,
                "matched_quotes",
                side_effect=[
                    ([], "补贴"),
                    ([api.raw_card(self.new)], None),
                    ([], "补贴"),
                ],
            ),
            patch.object(
                api, "search_sources", return_value=[self.source, self.new]
            ) as search,
        ):
            first = api.investigate("读博", "资助", self.token, "")
            self.assertEqual(
                (first["query"], first["duplicates"], len(first["added"])),
                ("读博 资助 补贴", 1, 1),
            )
            repeat = api.investigate("读博", "资助", self.token, "")
            self.assertEqual((repeat["duplicates"], repeat["added"]), (2, []))
            self.assertEqual(search.call_count, 2)

    def test_failed_search_preserves_coverage(self):
        with (
            patch.object(
                api,
                "matched_quotes",
                return_value=([api.raw_card(self.source)], "补贴"),
            ),
            patch.object(api, "search_sources", side_effect=api.ZhihuError("quota")),
        ):
            failure = api.investigate("读博", "资助", self.token, "")
            self.assertFalse(failure["completed"])
            self.assertEqual(failure["before"][0]["source"], self.source)
            self.assertEqual(list(api.session_sources(self.token, "读博")), ["first"])

    def test_three_sources_stop(self):
        with (
            patch.object(api, "matched_quotes", return_value=([{}, {}, {}], "补贴")),
            patch.object(api, "search_sources") as search,
        ):
            self.assertIsNone(api.investigate("读博", "资助", self.token, "")["query"])
            search.assert_not_called()

    def test_partial_support_rejected_by_second_read(self):
        self.assertFalse(
            api.preserves_constraints("需要照护失能父母", "我搬家照顾母亲。")
        )
        self.assertTrue(
            api.preserves_constraints(
                "需要照护失能父母", "父亲无法自理，一直由我照顾。"
            )
        )
        self.assertFalse(api.preserves_constraints("必须有“签字”环节", "人类承担责任"))
        with patch.object(
            api,
            "structured",
            side_effect=[
                {"matches": [{"id": "first", "quote": "提供全额资助"}]},
                {"accepted": []},
            ],
        ):
            self.assertEqual(
                api.matched_quotes("", "读博", "资助覆盖六年", {"first": self.source})[
                    0
                ],
                [],
            )

    def test_malformed_json_retry_not_quota_retry(self):
        with patch.object(api, "generate", side_effect=["[]", '{"matches":[]}']) as gen:
            self.assertEqual(api.structured("", "", {}), {"matches": []})
            self.assertEqual(gen.call_count, 2)
        with patch.object(api, "generate", side_effect=api.ZhihuError("quota")) as gen:
            with self.assertRaises(api.ZhihuError):
                api.structured("", "", {})
            gen.assert_called_once()

    def test_expired_or_wrong_topic(self):
        with self.assertRaises(api.ZhihuError):
            api.session_sources(self.token, "另一个议题")
        api._sessions[self.token] = (0, "读博", {})
        with self.assertRaises(api.ZhihuError):
            api.session_sources(self.token, "读博")

    def test_quota_failure_after_sources(self):
        with (
            patch.dict(api.os.environ, ZHIHU_ACCESS_SECRET="fixture"),
            patch.object(api, "search_sources", return_value=[self.source]),
            patch.object(api, "generate", side_effect=api.ZhihuError("quota")),
        ):
            events = list(api.explore_events("读博", "", ""))
            self.assertLess(
                next(i for i, x in enumerate(events) if "sourceCard" in x),
                next(i for i, x in enumerate(events) if "notice" in x),
            )
            self.assertIsNone(events[-1]["view"]["stanceScore"])

    def test_missing_support_leaves_stance_unknown(self):
        with patch.object(
            api,
            "structured",
            return_value={
                "simulation": "可能改变约束",
                "quote": "没有这段原文",
                "newStanceScore": 1,
            },
        ):
            self.assertIsNone(
                next(api.explore_events("读博", "资助", self.source["text"]))[
                    "newStanceScore"
                ]
            )
        self.assertEqual(api.stance(0), 0)
        self.assertIsNone(api.stance(float("nan")))

    def test_search_canonicalizes_urls(self):
        raw = {"ContentText": self.source["text"], "Url": self.source["url"]}
        with (
            patch.dict(api.os.environ, HERDTHINK_SEARCH="zhihu"),
            patch.object(
                api,
                "request_json",
                return_value={
                    "Data": {
                        "Items": [raw, {**raw, "Url": raw["Url"] + "?utm_source=foo"}]
                    }
                },
            ),
        ):
            self.assertEqual(len(api.search_sources("读博", "")), 1)

    def test_deepseek_search_requires_verbatim_body(self):
        results = [
            {"url": "https://example.org/?id=1", "content": "正文一"},
            {"url": "https://example.org/?id=2", "content": "正文二"},
            {
                "url": "https://www.zhihu.com/question/1",
                "summary": "只有生成摘要，不作为引文",
            },
        ]
        with (
            patch.dict(api.os.environ, DEEPSEEK_API_KEY="fixture"),
            patch.object(api.requests, "post") as post,
        ):
            post.return_value.status_code = 200
            post.return_value.json.return_value = {"results": results}
            self.assertEqual(len(api.search_sources("议题", None, "web")), 2)
            self.assertEqual(api.search_sources("议题", None, "deepseek"), [])


if __name__ == "__main__":
    unittest.main()
