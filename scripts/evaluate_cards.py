"""Synthetic, pre-labelled acceptance fixtures; real configured generator, no search API calls."""

import json
import sys
import time
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import explore_api as api

CASES = {
    "计算机该不该读博": [
        ("支持", "我有全额资助，也喜欢长期研究，所以我的建议是读博。"),
        ("反对", "如果你和我一样更喜欢交付产品，我建议不要读博。"),
    ],
    "AI 会取代程序员吗": [
        ("支持", "我认为最终会取代，自动化已经承担了我岗位上的全部编码任务。"),
        ("反对", "我认为不会取代程序员，线上事故仍要由人承担责任。"),
    ],
    "年轻人应该回老家吗": [
        (
            "权衡",
            "回家方便照顾父母，留城能继续从事喜欢的职业，两种选择我并不偏向哪一个。",
        )
    ],
    "为什么天空是蓝色的": [
        ("未知", "可见光中的短波长光比长波长光更容易被空气分子散射。")
    ],
}


def evaluate(topic, cases):
    sources = [
        dict(id=str(i), author="验收样例", text=t, url=None, title=topic)
        for i, (_, t) in enumerate(cases)
    ]
    usage, candidates, cards = [], [], []
    token = api.usage_log.set(usage)
    generate = api.generate

    def observe(*args):
        response = generate(*args)
        candidates.extend(json.loads(response)["views"])
        return response

    start = time.monotonic()
    first = None
    try:
        with (
            patch.object(api, "generate", observe),
            patch.object(api, "search_sources", return_value=sources),
            patch.dict(api.os.environ, ZHIHU_ACCESS_SECRET="unused"),
        ):
            for event in api.explore_events(topic, "", ""):
                if "sourceCard" in event and first is None:
                    first = time.monotonic() - start
                if "view" in event and event["view"].get("story"):
                    cards.append(event["view"])
    finally:
        api.usage_log.reset(token)
    labels = []
    for v in cards:
        score = v["stanceScore"]
        label = (
            "未知"
            if score is None
            else "支持"
            if score > 0.25
            else "反对"
            if score < -0.25
            else "权衡"
        )
        labels.append([cases[int(v["source"]["id"])][0], label])
    return dict(
        topic=topic,
        candidates=len(candidates),
        valid=len(cards),
        sources=len(cases),
        exact=sum(c["quote"] in c["source"]["text"] for c in cards),
        labels=labels,
        first_ms=round(first * 1000, 2),
        seconds=round(time.monotonic() - start, 2),
        usage=usage,
    )


if __name__ == "__main__":
    for topic, cases in CASES.items():
        print(json.dumps(evaluate(topic, cases), ensure_ascii=False), flush=True)
