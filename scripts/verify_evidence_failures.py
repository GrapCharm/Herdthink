"""Drive the real UI with recorded-shape error responses; no external API calls."""

import argparse
import json
from playwright.sync_api import sync_playwright


def verify(page):
    source = {
        "id": "fixture",
        "url": "https://www.zhihu.com/question/1",
        "author": "验收样例",
        "text": "尽早就业是我当年的首要条件。",
    }
    card = {
        "source": source,
        "label": "来源卡",
        "preview": "原文",
        "quote": source["text"],
        "story": "",
        "stanceScore": None,
    }
    attempts = 0

    def reply(route):
        nonlocal attempts
        body = route.request.post_data_json
        if body.get("action") == "investigate":
            return route.fulfill(
                json={
                    "before": [card],
                    "total": 1,
                    "added": [],
                    "query": "照护",
                    "duplicates": 0,
                    "completed": False,
                    "reason": "补搜未完成：quota",
                }
            )
        attempts += 1
        events = (
            [
                {"sessionId": "fixture"},
                {"sourceCard": card},
                {"notice": "生成额度不足，保留原文"},
                {"view": card},
                {"done": True},
            ]
            if attempts == 1
            else [{"error": "检索暂时不可用"}]
        )
        route.fulfill(
            content_type="text/event-stream",
            body="".join("data: " + json.dumps(e) + "\n\n" for e in events),
        )

    page.route("**/api/perspectives", reply)
    page.goto("http://127.0.0.1:7860/")
    page.locator("#topic").fill("读博")
    page.locator("#ask button").click()
    page.locator("#gapOpen").wait_for()
    assert "额度不足" in page.locator("#foot").inner_text()
    page.locator("#gapOpen").click()
    page.locator("#gapCondition").fill("照护")
    page.locator("#gapForm button").click()
    page.get_by_text("原有依据", exact=True).wait_for()
    assert (
        "未完成" in page.locator("#gapState").inner_text()
        and "新增 0" not in page.locator("#gapState").inner_text()
    )
    assert page.locator("#gapResults blockquote").inner_text() == source["text"]
    page.locator("#gapClose").click()
    node = page.locator("#labels button").first
    node.focus()
    node.press("Enter")
    assert page.locator("#source").get_attribute("href") == source["url"]
    page.locator("#back").click()
    page.locator("#restart").click()
    page.locator("#topic").fill("其他问题")
    page.locator("#ask button").click()
    page.get_by_text("检索暂时不可用", exact=False).wait_for()
    assert (
        page.locator("#ask button").is_visible()
        and not page.locator("#labels button:enabled").count()
    )


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--chrome", required=True)
    with sync_playwright() as driver:
        browser = driver.chromium.launch(
            executable_path=p.parse_args().chrome, args=["--no-sandbox"]
        )
        verify(browser.new_page())
        print("PASS: quota reading, incomplete search, retry and session isolation")
