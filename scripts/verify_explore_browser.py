"""Run an end-to-end smoke using the saved Zhihu evidence and the configured production model."""

import argparse
import time
from playwright.sync_api import expect, sync_playwright


def verify(page, url, web=False, screenshot=None):
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.goto(url)
    start = time.monotonic()
    if web:
        page.locator("#web").check()
        page.locator("#topic").fill("为什么天空是蓝色的")
        page.locator("#ask button").click()
    else:
        page.locator("#snapshot").click()
    page.wait_for_selector("#labels button:enabled")
    first = time.monotonic() - start
    page.locator("#gapOpen").click()
    original = page.locator("#gapCondition").input_value()
    page.locator("#suggest").click()
    page.wait_for_function(
        "!document.querySelector('#suggest').disabled", timeout=120000
    )
    choices = page.locator("#suggestions button")
    if not web:
        assert choices.count(), "已知快照未得到有出处的候选条件"
    if choices.count():
        condition = choices.first.inner_text()
        choices.first.click()
        assert (
            page.locator("#gapCondition").input_value() == condition
            and page.locator("#suggestions a").count()
        )
        page.locator("#gapCondition").fill(original)
    else:
        assert "材料不足" in page.locator("#suggestions").inner_text()
    if web:
        page.locator("#gapCondition").fill("日落时天空为什么会变红")
    page.locator("#gapForm button").click()
    page.wait_for_function(
        "!document.querySelector('#gapForm button').disabled", timeout=120000
    )
    state = page.locator("#gapState").inner_text()
    assert ("来源为保存的知乎检索快照" in state) == (not web) and page.locator(
        "#gapResults a"
    ).count(), state
    assert "补搜未完成" not in state, state
    if screenshot:
        page.screenshot(path=screenshot)
    page.locator("#gapClose").click()
    page.locator("#bloom").click()
    nodes = page.locator("#labels button")
    assert nodes.count() >= 2, state
    for i in range(2):
        nodes.nth(i).focus()
        nodes.nth(i).press("Enter")
        page.locator("#citation summary").click()
        assert (
            page.locator("#citation mark").inner_text()
            == page.locator("#detail blockquote").inner_text()
        )
        if i == 0:
            page.locator("#condition").fill("如果系统允许人工确认后才执行操作")
            page.locator("#simulate button").click()
            page.wait_for_function(
                "!document.querySelector('#simulate button').disabled", timeout=120000
            )
            assert page.locator("#out").inner_text().startswith("AI 模拟")
        page.locator("#save").click()
        expect(page.locator("#save")).to_have_text("已保存到我的信息世界")
        page.locator("#back").click()
    page.reload()
    page.locator("#memory").click()
    boxes = page.locator("#memories input")
    expect(boxes).to_have_count(2)
    for box in boxes.all():
        box.check()
    page.locator("#compare").click()
    page.wait_for_function(
        "!document.querySelector('#compare').disabled", timeout=120000
    )
    comparison = page.locator("#comparison").inner_text()
    assert "《" in comparison or "材料缺少" in comparison, comparison
    assert not errors, errors
    return {
        "first_source_seconds": round(first, 2),
        "coverage": state,
        "browser_errors": errors,
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--chrome", required=True)
    parser.add_argument("--url", default="http://127.0.0.1:7860/")
    parser.add_argument("--width", type=int, default=1280)
    parser.add_argument(
        "--web",
        action="store_true",
        help="Use real DeepSeek public-web retrieval instead of the saved corpus.",
    )
    parser.add_argument(
        "--screenshot", help="Optional PNG of the evidence report as shown to the user."
    )
    args = parser.parse_args()
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=args.chrome, args=["--no-sandbox"])
        page = browser.new_page(
            viewport={"width": args.width, "height": 844}, reduced_motion="reduce"
        )
        page.set_default_timeout(120000)
        print(verify(page, args.url, args.web, args.screenshot))
