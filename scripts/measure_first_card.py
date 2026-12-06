"""Measure four real user-facing searches. Browser receives the same sources as the generator."""

import argparse
import json
import time

from playwright.sync_api import sync_playwright


def measure(page, topic):
    page.goto("http://127.0.0.1:7860/")
    page.locator("#web").check()
    page.locator("#topic").fill(topic)
    start = time.monotonic()
    page.locator("#ask button").click()
    page.wait_for_function(
        "document.querySelector('#labels button:enabled') || !document.querySelector('#intro').hidden"
    )
    if not page.locator("#intro").is_hidden():
        return {"topic": topic, "error": page.locator("#status").inner_text()}
    first = time.monotonic() - start
    page.locator("#gapOpen").wait_for(timeout=120000)
    return {
        "topic": topic,
        "first_seconds": round(first, 2),
        "complete_seconds": round(time.monotonic() - start, 2),
        "sources": page.locator("#labels button").count(),
    }


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--chrome", required=True)
    args = p.parse_args()
    with sync_playwright() as driver:
        browser = driver.chromium.launch(
            executable_path=args.chrome, args=["--no-sandbox"]
        )
        page = browser.new_page()
        for topic in [
            "计算机该不该读博",
            "AI 会取代程序员吗",
            "年轻人该回老家还是留大城市",
            "为什么天空是蓝色的",
        ]:
            print(json.dumps(measure(page, topic), ensure_ascii=False), flush=True)
