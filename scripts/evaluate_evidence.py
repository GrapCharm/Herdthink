"""Live paired retrieval evaluation. Run from the repository using the application environment."""

import argparse
import json
import os
import sys
import time
from pathlib import Path
from urllib.parse import urlsplit

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from dotenv import dotenv_values
import explore_api as api

CASES = [
    ("计算机该不该读博", "博士期间需要照护失能父母"),
    ("AI 会取代程序员吗", "我负责线上事故排查和故障恢复"),
    ("年轻人该回老家还是留大城市", "孩子到了入学年龄"),
    ("为什么天空是蓝色的", "日落时天空为什么会变红"),
]


def evaluate(topic, condition, key):
    base = {s["id"]: s for s in api.search_sources(topic, key)}
    if not base:
        raise ValueError("没有初始来源")
    usage = []
    api.usage_log.set(usage)
    start = time.monotonic()
    hits, planned = api.matched_quotes(key, topic, condition, base)
    result = {
        "topic": topic,
        "condition": condition,
        "initial_sources": len(base),
        "initial_hits": len(hits),
        "planning_seconds": round(time.monotonic() - start, 2),
        "planning_usage": usage.copy(),
        "arms": [],
    }
    for arm, query in [
        ("固定扩搜", topic + " " + condition),
        ("缺口规划", api.gap_query(topic, condition, planned)),
    ]:
        usage.clear()
        start = time.monotonic()
        found = api.search_sources(query, key)
        fresh = {s["id"]: s for s in found if s["id"] not in base}
        accepted, _ = (
            api.matched_quotes(key, topic, condition, fresh) if fresh else ([], None)
        )
        result["arms"].append(
            {
                "arm": arm,
                "query": query,
                "duplicates": len(found) - len(fresh),
                "fresh": len(fresh),
                "accepted": len(accepted),
                "seconds": round(time.monotonic() - start, 2),
                "usage": usage.copy(),
                "evidence": [
                    {
                        "quote": v["quote"],
                        "url": urlsplit(v["source"]["url"])
                        ._replace(query="", fragment="")
                        .geturl(),
                    }
                    for v in accepted
                ],
            }
        )
    return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    key = dotenv_values(os.environ["ZHIHU_ENV_FILE"]).get("ZHIHU_ACCESS_SECRET")
    with args.output.open("x", encoding="utf-8") as out:
        for topic, condition in CASES:
            try:
                row = evaluate(topic, condition, key)
            except (api.ZhihuError, ValueError) as exc:
                row = {"topic": topic, "condition": condition, "error": str(exc)}
            print(json.dumps(row, ensure_ascii=False), file=out, flush=True)
            print(
                topic,
                row.get("error") or [(a["arm"], a["accepted"]) for a in row["arms"]],
                flush=True,
            )
