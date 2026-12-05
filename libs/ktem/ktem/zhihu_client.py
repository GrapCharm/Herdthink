"""HTTP client shared by the public workbench and Kotaemon chat."""

import time
from html import escape

import requests


class ZhihuError(Exception):
    pass


def request_json(method, path, secret, **kwargs):
    headers = {
        "Authorization": f"Bearer {secret}",
        "X-Request-Timestamp": str(int(time.time())),
        "Content-Type": "application/json",
    }
    try:
        response = requests.request(
            method,
            "https://developer.zhihu.com" + path,
            headers=headers,
            allow_redirects=False,
            timeout=(8, 100),
            **kwargs,
        )
        data = response.json()
    except (requests.RequestException, ValueError):
        raise ZhihuError("知乎接口连接失败或返回无效数据，请稍后重试。") from None
    if not isinstance(data, dict):
        raise ZhihuError("知乎接口响应格式异常。")
    if not response.ok or data.get("Code", 0) != 0 or data.get("error"):
        error = data.get("error")
        code = error.get("code") if isinstance(error, dict) else data.get("Code")
        raise ZhihuError(
            f"知乎接口调用失败（HTTP {response.status_code}，错误码 {escape(str(code))}）。"
            "请检查 Access Secret、接口权限及剩余额度。"
        )
    return data
