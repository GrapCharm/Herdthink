"""Temporary server-side OAuth sessions for user-selected public Zhihu imports."""

import os
import secrets
import time
from dataclasses import dataclass
from urllib.parse import quote, urlencode, urlsplit

import requests
from dotenv import dotenv_values
from zhihu_client import ZhihuError, request_json
from starlette.concurrency import run_in_threadpool
from starlette.responses import JSONResponse, RedirectResponse
from starlette.routing import Route

PREFIX = "/explore/api/zhihu"
COOKIE = "world_zhihu_session"
CALLBACK = PREFIX + "/callback"
AUTHORIZATION_TTL = 600
SESSION_TTL = 3600
TRENDING_CACHE_TTL = 1800
sessions = {}
_trending_cache = {"at": 0.0, "topics": []}

FALLBACK_TRENDING_TOPICS = [
    "香港工作住深圳每天跨城通勤值得吗？",
    "AI 编程工具普及后，初级程序员还有出路吗？",
    "普通家庭孩子计算机专业该不该读博？",
    "大湾区应届生该进互联网大厂还是硬科技创业公司？",
    "年轻人该回老家考编还是留在一线城市打拼？",
    "35岁职场危机究竟是结构性淘汰还是能力错配？",
    "人工智能时代，大学应该减少传统编程课程吗？",
    "新能源汽车技术迭代太快，现在买车值得吗？",
]

ENDPOINTS = {
    "creation": "contents",
    "following": "followees",
    "folder": "favlists",
    "collection": "collections",
    "folder-item": "favlist_contents",
}
PAGED_KINDS = {"creation", "following", "folder-item"}


@dataclass(frozen=True)
class Config:
    app_id: str
    app_key: str
    redirect_uri: str
    access_secret: str

    def problems(self):
        required = {
            "ZHIHU_APP_ID": self.app_id,
            "ZHIHU_APP_KEY": self.app_key,
            "ZHIHU_REDIRECT_URI": self.redirect_uri,
            "ZHIHU_ACCESS_SECRET": self.access_secret,
        }
        missing = [name for name, value in required.items() if not value]
        if self.redirect_uri and not self.valid_callback():
            missing.append("ZHIHU_REDIRECT_URI")
        return missing

    def valid_callback(self):
        try:
            url = urlsplit(self.redirect_uri)
            host = url.hostname
        except ValueError:
            return False
        allowed_origin = url.scheme == "https" or (
            url.scheme == "http" and host in {"localhost", "127.0.0.1", "::1"}
        )
        return bool(
            allowed_origin and host and not url.username and not url.password
            and not url.query and not url.fragment and url.path == CALLBACK
        )

    def oauth_origin(self):
        if not self.valid_callback():
            return ""
        url = urlsplit(self.redirect_uri)
        return f"{url.scheme}://{url.netloc}"


def settings():
    local = dotenv_values(os.getenv("ZHIHU_ENV_FILE", ".zhihu.env"))

    def read(name):
        return (os.getenv(name) or local.get(name) or "").strip()

    return Config(
        app_id=read("ZHIHU_APP_ID"),
        app_key=read("ZHIHU_APP_KEY"),
        redirect_uri=read("ZHIHU_REDIRECT_URI"),
        access_secret=read("ZHIHU_ACCESS_SECRET"),
    )


def _request_origin(request):
    proto = (request.headers.get("x-forwarded-proto") or request.url.scheme or "http").split(",")[0].strip().lower()
    host = (request.headers.get("x-forwarded-host") or request.headers.get("host") or request.url.netloc or "").split(",")[0].strip().lower()
    if not host:
        return ""
    return f"{proto}://{host}"


def current(request):
    now = time.time()
    for key, session in list(sessions.items()):
        if session["until"] <= now:
            sessions.pop(key, None)
    return sessions.get(request.cookies.get(COOKIE))


def response(payload, status=200):
    return JSONResponse(payload, status_code=status, headers={"Cache-Control": "no-store"})


async def status(request):
    session = current(request) or {}
    config = settings()
    problems = config.problems()
    oauth_origin = config.oauth_origin()
    req_origin = _request_origin(request)
    origin_mismatch = bool(
        not problems
        and oauth_origin
        and req_origin
        and req_origin.lower() != oauth_origin.lower()
    )
    return response({
        "configured": not problems,
        "connected": not problems and bool(session.get("token")),
        "configurationFields": problems,
        "oauthOrigin": oauth_origin,
        "originMismatch": origin_mismatch,
    })


async def start(request):
    config = settings()
    if config.problems():
        return response({"error": "服务端尚未配置知乎 OAuth 应用。"}, 503)
    current(request)
    previous_key = request.cookies.get(COOKIE)
    if previous_key:
        sessions.pop(previous_key, None)
    key = secrets.token_urlsafe(32)
    state = secrets.token_urlsafe(32)
    sessions[key] = {"state": state, "until": time.time() + AUTHORIZATION_TTL}
    query = urlencode({
        "app_id": config.app_id,
        "redirect_uri": config.redirect_uri,
        "response_type": "code",
        "state": state,
    })
    result = RedirectResponse(
        "https://openapi.zhihu.com/authorize?" + query,
        status_code=303,
        headers={"Cache-Control": "no-store"},
    )
    result.set_cookie(
        COOKIE, key, path=PREFIX, httponly=True, samesite="lax",
        secure=urlsplit(config.redirect_uri).scheme == "https", max_age=SESSION_TTL,
    )
    return result


async def callback(request):
    config = settings()
    if config.problems():
        return response({"error": "服务端尚未配置知乎 OAuth 应用。"}, 503)
    oauth_error = (request.query_params.get("error") or "").strip()
    if oauth_error:
        detail = (request.query_params.get("error_description") or oauth_error).strip()[:120]
        return response(
            {
                "error": f"知乎授权未通过（{detail}）。若应用处于知乎开放平台测试期，非白名单账号可能被平台拒绝授权。",
            },
            400,
        )
    session = current(request)
    state = request.query_params.get("state", "")
    code = request.query_params.get("authorization_code") or request.query_params.get("code")
    if (
        not session or not session.get("state") or not state.isascii()
        or not secrets.compare_digest(state, session["state"]) or not code
    ):
        return response(
            {
                "error": "授权回调无效或已过期，请从与回调域名一致的地址（如公网 HTTPS 域名）重新点击授权连接。",
            },
            400,
        )
    del session["state"]
    try:
        result = await run_in_threadpool(
            requests.post,
            "https://openapi.zhihu.com/access_token",
            data={
                "app_id": config.app_id,
                "app_key": config.app_key,
                "redirect_uri": config.redirect_uri,
                "grant_type": "authorization_code",
                "code": code,
            },
            timeout=20,
            allow_redirects=False,
        )
        result.raise_for_status()
        data = result.json()
        token = data["access_token"]
        duration = min(SESSION_TTL, int(data["expires_in"]))
        if not isinstance(token, str) or not token or duration <= 0:
            raise ValueError
        session.update(token=token, until=time.time() + duration)
    except (requests.RequestException, ValueError, TypeError, KeyError, OverflowError):
        return response({"error": "知乎授权换取令牌失败，请稍后重新连接。"}, 502)
    return RedirectResponse(
        "../../world.html?zhihu=connected",
        status_code=303,
        headers={"Referrer-Policy": "no-referrer", "Cache-Control": "no-store"},
    )


async def disconnect(request):
    sessions.pop(request.cookies.get(COOKIE), None)
    config = settings()
    is_https = urlsplit(config.redirect_uri).scheme == "https" if config.redirect_uri else False
    result = response({"connected": False})
    result.delete_cookie(
        COOKIE,
        path=PREFIX,
        httponly=True,
        samesite="lax",
        secure=is_https,
    )
    return result


def valid_id(value):
    return value.isascii() and value.isdecimal() and len(value) <= 19 and int(value) < 2**63


async def page(request):
    session = current(request)
    if not session or not session.get("token"):
        return response({"error": "请先授权知乎账号。"}, 401)
    kind = request.query_params.get("kind")
    if kind not in ENDPOINTS:
        return response({"error": "不支持的数据类别。"}, 400)
    config = settings()
    if config.problems():
        return response({"error": "服务端尚未配置知乎 OAuth 应用。"}, 503)
    params = {"Limit": 20 if kind in PAGED_KINDS else 50}
    if kind in PAGED_KINDS:
        offset = request.query_params.get("offset", "0")
        if not valid_id(offset):
            return response({"error": "分页参数错误。"}, 400)
        params["Offset"] = offset
    if kind == "creation":
        params["ContentType"] = "all"
    if kind == "folder-item":
        folder = request.query_params.get("folder", "")
        if not valid_id(folder):
            return response({"error": "收藏夹标识无效。"}, 400)
        params["FavlistUrlToken"] = folder
    try:
        result = await run_in_threadpool(
            requests.get,
            "https://developer.zhihu.com/api/v1/user/" + ENDPOINTS[kind],
            headers={
                "Authorization": "Bearer " + config.access_secret,
                "X-OAuth-Token": session["token"],
                "X-Request-Timestamp": str(int(time.time())),
            },
            params=params,
            timeout=20,
            allow_redirects=False,
        )
        if result.status_code == 401:
            sessions.pop(request.cookies.get(COOKIE), None)
            return response({"error": "知乎授权已失效，请重新连接。"}, 401)
        result.raise_for_status()
        payload = result.json()
        code = payload.get("Code")
        if code != 0:
            if str(code) in {"30001", "30002"}:
                return response({"error": f"知乎开放平台接口配额受限（错误码 {code}），请稍后重试。"}, 502)
            return response({"error": f"知乎接口返回异常（错误码 {code}），请检查授权范围或稍后重试。"}, 502)
        data = payload["Data"]
        items = data.get("Items")
        if items is None:
            items = []
        if not isinstance(items, list):
            raise ValueError
        items = [item for item in items if isinstance(item, dict)]
        if kind == "folder":
            # Preserve int64 identifiers when the browser parses the JSON.
            items = [
                {**item, "UrlToken": str(item["UrlToken"])}
                for item in items
                if item.get("UrlToken") is not None and item.get("IsPublic") is not False
            ]
        next_offset = None
        paging = data.get("Paging") or {}
        if kind in PAGED_KINDS and not paging.get("IsEnd", True):
            candidate = str(paging.get("NextOffset"))
            if not valid_id(candidate) or int(candidate) <= int(params["Offset"]):
                raise ValueError
            next_offset = candidate
        return response({"items": items, "next": next_offset})
    except (requests.RequestException, AttributeError, KeyError, ValueError, TypeError):
        return response({"error": "知乎未返回可用数据，请检查授权范围或稍后重试。"}, 502)


def _fallback_trending_payload(notice):
    topics = [
        {
            "title": title,
            "url": f"https://www.zhihu.com/search?type=content&q={quote(title)}&utm_medium=openapi_platform",
        }
        for title in FALLBACK_TRENDING_TOPICS
    ]
    return {"topics": topics, "source": "fallback", "notice": notice}


async def trending(request):
    now = time.monotonic()
    if _trending_cache["topics"] and now - _trending_cache["at"] < TRENDING_CACHE_TTL:
        return JSONResponse(
            {"topics": _trending_cache["topics"], "source": "zhihu-hot"},
            headers={"Cache-Control": "private, max-age=300"},
        )
    secret = settings().access_secret
    if not secret:
        return JSONResponse(
            _fallback_trending_payload("未配置知乎热榜密钥，以下为精选高争议公共议题（点击可实时探索）："),
            headers={"Cache-Control": "private, max-age=120"},
        )
    try:
        data = await run_in_threadpool(
            request_json, "GET", "/api/v1/content/hot_list", secret, params={"Limit": 10}
        )
        items = (data.get("Data") or {}).get("Items") or []
        topics = [
            {"title": item["Title"], "url": item.get("Url", "")}
            for item in items
            if isinstance(item, dict) and item.get("Title")
        ]
        if topics:
            _trending_cache["at"] = now
            _trending_cache["topics"] = topics
            return JSONResponse(
                {"topics": topics, "source": "zhihu-hot"},
                headers={"Cache-Control": "private, max-age=300"},
            )
    except (ZhihuError, KeyError, TypeError):
        pass
    return JSONResponse(
        _fallback_trending_payload("知乎热榜接口当前限流或配额已满，已自动切换为精选热议公共议题（点击可直接实时检索知乎观点）："),
        headers={"Cache-Control": "private, max-age=120"},
    )


routes = [
    Route(PREFIX + "/trending", trending),
    Route(PREFIX + "/status", status),
    Route(PREFIX + "/start", start),
    Route(CALLBACK, callback),
    Route(PREFIX + "/disconnect", disconnect, methods=["POST"]),
    Route(PREFIX + "/page", page),
]
