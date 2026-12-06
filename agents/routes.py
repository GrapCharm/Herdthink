"""Starlette routes for Herdthink V2 Multi-Agent Cocoon & SQLite Knowledge Graph."""

import json
import secrets
import time
from concurrent.futures import ThreadPoolExecutor
from threading import Event, Lock

from zhihu_client import ZhihuError
from starlette.concurrency import run_in_threadpool
from starlette.responses import JSONResponse, StreamingResponse
from starlette.routing import Route

import explore_api as base_api
from .cocoon_retriever import build_cocoon_events
from .graph_memory import apply_natural_instruction, endorse_item, import_zhihu_to_graph
from .llm import TraceRecorder, get_env
from .persona_planner import plan_worlds
from .recommender import refresh_recommendations
from .store import get_world, mutate_single_node, reset_profile

PROFILE_COOKIE = "herdthink_profile"
_cocoon_sessions = {}
_session_lock = Lock()
_prefetch_pool = ThreadPoolExecutor(max_workers=4)


def _valid_profile_id(value):
    return (
        isinstance(value, str)
        and 8 <= len(value) <= 64
        and all(ch.isalnum() or ch in "-_" for ch in value)
    )


def _resolve_profile(request):
    header_id = request.headers.get("x-herdthink-profile", "").strip()
    cookie_id = request.cookies.get(PROFILE_COOKIE, "").strip()
    if _valid_profile_id(cookie_id):
        return cookie_id, False
    if _valid_profile_id(header_id):
        return header_id, True
    return "p_" + secrets.token_urlsafe(12), True


def _with_cookie(resp, profile_id, is_new, request):
    if is_new:
        is_https = (
            request.url.scheme == "https"
            or request.headers.get("x-forwarded-proto", "").lower() == "https"
        )
        resp.set_cookie(
            PROFILE_COOKIE,
            profile_id,
            path="/",
            max_age=86400 * 30,
            httponly=True,
            samesite="lax",
            secure=is_https,
        )
    return resp


def _prune_sessions():
    now = time.monotonic()
    while _cocoon_sessions and (
        len(_cocoon_sessions) >= 96
        or next(iter(_cocoon_sessions.values()))["expires"] < now
    ):
        _cocoon_sessions.pop(next(iter(_cocoon_sessions)))


def _prefetch_world(session_id, world_id):
    """Silently warm the next contrasting world in background so switching feels instant."""
    done_ev = None
    with _session_lock:
        sess = _cocoon_sessions.get(session_id)
        if not sess or world_id in sess["worldsData"] or world_id in sess["inFlight"]:
            return
        world = next((w for w in sess["worlds"] if w["id"] == world_id), None)
        if not world:
            return
        done_ev = Event()
        sess["inFlight"].add(world_id)
        sess.setdefault("inFlightEvents", {})[world_id] = done_ev
        topic = sess["topic"]
        seen_ids = set(sess["seenSourceIds"])

    trace = TraceRecorder()
    views = []
    sources = {}
    ready_payload = None
    try:
        for ev in build_cocoon_events(topic, world, exclude_ids=seen_ids, trace=trace):
            if "worldSources" in ev:
                for s in ev["worldSources"]:
                    sources[s["id"]] = s
            elif "view" in ev:
                views.append(ev["view"])
            elif "worldReady" in ev:
                ready_payload = ev["worldReady"]
        if views and ready_payload:
            with _session_lock:
                sess = _cocoon_sessions.get(session_id)
                if sess:
                    sess["worldsData"][world_id] = {
                        "views": views,
                        "ready": ready_payload,
                        "trace": trace.events,
                    }
                    sess["sources"].update(sources)
                    sess["seenSourceIds"].update(sources.keys())
    except Exception:
        pass
    finally:
        with _session_lock:
            sess = _cocoon_sessions.get(session_id)
            if sess:
                sess["inFlight"].discard(world_id)
                ev_ref = sess.get("inFlightEvents", {}).pop(world_id, None)
                if ev_ref is not None:
                    ev_ref.set()
        if done_ev is not None:
            done_ev.set()


async def api_get_graph(request):
    profile_id, is_new = _resolve_profile(request)
    world = await run_in_threadpool(get_world, profile_id)
    resp = JSONResponse(world, headers={"Cache-Control": "no-store"})
    return _with_cookie(resp, profile_id, is_new, request)


async def api_instruct_world(request):
    profile_id, is_new = _resolve_profile(request)
    try:
        data = await request.json()
    except ValueError:
        return JSONResponse({"error": "请求格式错误。"}, status_code=400)
    instruction = str((data or {}).get("instruction") or "").strip()
    if not 2 <= len(instruction) <= 300:
        return JSONResponse({"error": "请输入 2~300 字的自然语言偏好指令。"}, status_code=400)

    trace = TraceRecorder()
    try:
        def _run():
            updated, patch, affected = apply_natural_instruction(profile_id, instruction, trace=trace)
            recs = refresh_recommendations(profile_id, updated, trace=trace)
            updated["recommendations"] = recs
            return {
                "world": updated,
                "changeSummary": patch.get("changeSummary") or "已更新我的信息世界",
                "affectedNodeIds": affected,
                "trace": trace.events,
            }

        payload = await run_in_threadpool(_run)
        resp = JSONResponse(payload, headers={"Cache-Control": "no-store"})
        return _with_cookie(resp, profile_id, is_new, request)
    except ZhihuError as exc:
        return JSONResponse({"error": str(exc)}, status_code=502)


async def api_endorse_world(request):
    profile_id, is_new = _resolve_profile(request)
    try:
        data = await request.json()
    except ValueError:
        return JSONResponse({"error": "请求格式错误。"}, status_code=400)
    if not isinstance(data, dict) or not str(data.get("topic") or "").strip():
        return JSONResponse({"error": "缺少议题信息。"}, status_code=400)

    trace = TraceRecorder()
    try:
        def _run():
            updated, patch, affected = endorse_item(profile_id, data, trace=trace)
            recs = refresh_recommendations(profile_id, updated, trace=trace)
            updated["recommendations"] = recs
            return {
                "world": updated,
                "changeSummary": patch.get("changeSummary") or "已沉淀至我的信息世界",
                "affectedNodeIds": affected,
                "trace": trace.events,
            }

        payload = await run_in_threadpool(_run)
        resp = JSONResponse(payload, headers={"Cache-Control": "no-store"})
        return _with_cookie(resp, profile_id, is_new, request)
    except ZhihuError as exc:
        return JSONResponse({"error": str(exc)}, status_code=502)


async def api_import_zhihu_world(request):
    profile_id, is_new = _resolve_profile(request)
    try:
        data = await request.json()
    except ValueError:
        return JSONResponse({"error": "请求格式错误。"}, status_code=400)
    items = (data or {}).get("items")
    if not isinstance(items, list) or not items:
        return JSONResponse({"error": "请先勾选至少一条知乎内容。"}, status_code=400)

    trace = TraceRecorder()
    try:
        def _run():
            updated, patch, affected = import_zhihu_to_graph(profile_id, items, trace=trace)
            recs = refresh_recommendations(profile_id, updated, trace=trace)
            updated["recommendations"] = recs
            return {
                "world": updated,
                "changeSummary": patch.get("changeSummary") or "已将知乎收藏融入图谱",
                "affectedNodeIds": affected,
                "trace": trace.events,
            }

        payload = await run_in_threadpool(_run)
        resp = JSONResponse(payload, headers={"Cache-Control": "no-store"})
        return _with_cookie(resp, profile_id, is_new, request)
    except ZhihuError as exc:
        return JSONResponse({"error": str(exc)}, status_code=502)


async def api_mutate_node(request):
    profile_id, is_new = _resolve_profile(request)
    try:
        data = await request.json()
    except ValueError:
        return JSONResponse({"error": "请求格式错误。"}, status_code=400)
    action = (data or {}).get("action")
    node_id = str((data or {}).get("nodeId") or "").strip()
    if action not in {"delete", "weight"} or not node_id:
        return JSONResponse({"error": "无效的节点操作。"}, status_code=400)
    weight = data.get("weight")
    if action == "weight":
        if weight is None or isinstance(weight, bool):
            return JSONResponse({"error": "权重参数无效。"}, status_code=400)
        try:
            weight = float(weight)
        except (TypeError, ValueError):
            return JSONResponse({"error": "权重参数无效。"}, status_code=400)
    updated = await run_in_threadpool(mutate_single_node, profile_id, action, node_id, weight)
    resp = JSONResponse({"world": updated}, headers={"Cache-Control": "no-store"})
    return _with_cookie(resp, profile_id, is_new, request)


async def api_reset_world(request):
    profile_id, is_new = _resolve_profile(request)
    try:
        data = await request.json()
    except ValueError:
        data = {}
    mode = "empty" if isinstance(data, dict) and data.get("mode") == "empty" else "default"
    updated = await run_in_threadpool(reset_profile, profile_id, mode)
    resp = JSONResponse({"world": updated}, headers={"Cache-Control": "no-store"})
    return _with_cookie(resp, profile_id, is_new, request)


async def api_cocoon_plan(request):
    profile_id, is_new = _resolve_profile(request)
    try:
        data = await request.json()
    except ValueError:
        return JSONResponse({"error": "请求格式错误。"}, status_code=400)
    topic = str((data or {}).get("topic") or "").strip()
    if not 1 <= len(topic) <= 240:
        return JSONResponse({"error": "请输入 1~240 字的探索议题。"}, status_code=400)

    def stream():
        trace = TraceRecorder()
        try:
            yield "data: " + json.dumps({"status": "PersonaPlannerAgent 正在读取「我的信息世界」并规划平行视角…"}) + "\n\n"
            world_state = get_world(profile_id)
            worlds = plan_worlds(topic, world_state, trace=trace)
            for ev in trace.events:
                yield "data: " + json.dumps({"trace": ev}) + "\n\n"

            session_id = "cs_" + secrets.token_urlsafe(18)
            with _session_lock:
                _prune_sessions()
                _cocoon_sessions[session_id] = {
                    "expires": time.monotonic() + 3600,
                    "profileId": profile_id,
                    "topic": topic,
                    "worlds": worlds,
                    "worldsData": {},
                    "sources": {},
                    "seenSourceIds": set(),
                    "inFlight": set(),
                    "inFlightEvents": {},
                }

            yield "data: " + json.dumps({
                "sessionId": session_id,
                "topic": topic,
                "profileTitle": world_state["profile"]["personaTitle"],
                "worlds": worlds,
                "activeWorldId": worlds[0]["id"],
            }) + "\n\n"

            first_world = worlds[0]
            first_views = []
            first_sources = {}
            first_ready = None
            world_trace = TraceRecorder()
            for ev in build_cocoon_events(topic, first_world, exclude_ids=set(), trace=world_trace):
                if "worldSources" in ev:
                    for s in ev["worldSources"]:
                        first_sources[s["id"]] = s
                    continue
                if "view" in ev:
                    first_views.append(ev["view"])
                elif "worldReady" in ev:
                    first_ready = ev["worldReady"]
                yield "data: " + json.dumps(ev) + "\n\n"

            with _session_lock:
                sess = _cocoon_sessions.get(session_id)
                if sess:
                    sess["sources"].update(first_sources)
                    sess["seenSourceIds"].update(first_sources.keys())
                    if first_ready:
                        sess["worldsData"][first_world["id"]] = {
                            "views": first_views,
                            "ready": first_ready,
                            "trace": world_trace.events,
                        }
            # Warm world #2 in background so the first switch feels near-instant
            if len(worlds) > 1:
                _prefetch_pool.submit(_prefetch_world, session_id, worlds[1]["id"])

            yield 'data: {"done":true}\n\n'
        except ZhihuError as exc:
            yield "data: " + json.dumps({"error": str(exc)}) + "\n\n"
        except Exception as exc:
            yield "data: " + json.dumps({"error": f"构建平行世界时发生异常：{exc}"}) + "\n\n"

    resp = StreamingResponse(
        stream(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )
    return _with_cookie(resp, profile_id, is_new, request)


async def api_cocoon_world(request):
    profile_id, is_new = _resolve_profile(request)
    try:
        data = await request.json()
    except ValueError:
        return JSONResponse({"error": "请求格式错误。"}, status_code=400)
    session_id = str((data or {}).get("sessionId") or "").strip()
    world_id = str((data or {}).get("worldId") or "").strip()

    with _session_lock:
        sess = _cocoon_sessions.get(session_id)
        if not sess or sess["expires"] < time.monotonic():
            return JSONResponse({"error": "当前探索会话已过期，请重新提问。"}, status_code=400)
        world = next((w for w in sess["worlds"] if w["id"] == world_id), None)
        if not world:
            return JSONResponse({"error": "未找到对应的平行世界。"}, status_code=404)
        cached = sess["worldsData"].get(world_id)
        inflight_ev = None if cached else sess.get("inFlightEvents", {}).get(world_id)
        topic = sess["topic"]
        exclude_ids = set(sess["seenSourceIds"])
        next_worlds = [w["id"] for w in sess["worlds"] if w["id"] != world_id and w["id"] not in sess["worldsData"]]

    def stream():
        nonlocal cached, exclude_ids
        try:
            if not cached and inflight_ev is not None:
                yield "data: " + json.dumps({"status": f"正在汇合「{world['name']}」后台预热茧房…"}) + "\n\n"
                inflight_ev.wait(timeout=45)
                with _session_lock:
                    s_ref = _cocoon_sessions.get(session_id)
                    if s_ref:
                        cached = s_ref["worldsData"].get(world_id)
                        exclude_ids = set(s_ref["seenSourceIds"])
            if cached:
                yield "data: " + json.dumps({
                    "trace": {
                        "agent": "CocoonRetrieverAgent",
                        "step": f"命中「{world['name']}」缓存茧房",
                        "detail": f"秒切呈现 {len(cached['views'])} 张该视角专属知乎卡片",
                        "at": round(time.time(), 2),
                    }
                }) + "\n\n"
                for v in cached["views"]:
                    yield "data: " + json.dumps({"view": v}) + "\n\n"
                yield "data: " + json.dumps({"worldReady": cached["ready"]}) + "\n\n"
                yield 'data: {"done":true}\n\n'
                return

            world_trace = TraceRecorder()
            views = []
            sources = {}
            ready_payload = None
            for ev in build_cocoon_events(topic, world, exclude_ids=exclude_ids, trace=world_trace):
                if "worldSources" in ev:
                    for s in ev["worldSources"]:
                        sources[s["id"]] = s
                    continue
                if "view" in ev:
                    views.append(ev["view"])
                elif "worldReady" in ev:
                    ready_payload = ev["worldReady"]
                yield "data: " + json.dumps(ev) + "\n\n"

            with _session_lock:
                s_ref = _cocoon_sessions.get(session_id)
                if s_ref:
                    s_ref["sources"].update(sources)
                    s_ref["seenSourceIds"].update(sources.keys())
                    if ready_payload:
                        s_ref["worldsData"][world_id] = {
                            "views": views,
                            "ready": ready_payload,
                            "trace": world_trace.events,
                        }
            if next_worlds:
                _prefetch_pool.submit(_prefetch_world, session_id, next_worlds[0])
            yield 'data: {"done":true}\n\n'
        except ZhihuError as exc:
            yield "data: " + json.dumps({"error": str(exc)}) + "\n\n"
        except Exception as exc:
            yield "data: " + json.dumps({"error": f"切换平行世界时发生异常：{exc}"}) + "\n\n"

    resp = StreamingResponse(
        stream(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )
    return _with_cookie(resp, profile_id, is_new, request)


async def api_cocoon_simulate(request):
    try:
        data = await request.json()
    except ValueError:
        return JSONResponse({"error": "请求格式错误。"}, status_code=400)
    topic = str((data or {}).get("topic") or "").strip()
    condition = str((data or {}).get("condition") or "").strip()
    session_id = str((data or {}).get("sessionId") or "").strip()
    source_id = str((data or {}).get("sourceId") or "").strip()
    evidence = str((data or {}).get("evidence") or "")

    if not topic or not condition or len(condition) > 240:
        return JSONResponse({"error": "请输入有效的条件（最多 240 字）。"}, status_code=400)

    if session_id and source_id:
        with _session_lock:
            sess = _cocoon_sessions.get(session_id)
            if sess and source_id in sess["sources"]:
                evidence = sess["sources"][source_id]["text"]
    if not evidence.strip():
        return JSONResponse({"error": "缺少对应原文依据，无法推演。"}, status_code=400)

    try:
        def _sim():
            return next(base_api.explore_events(topic, condition, evidence[:2000]))

        result = await run_in_threadpool(_sim)
        return JSONResponse(result)
    except ZhihuError as exc:
        return JSONResponse({"error": str(exc)}, status_code=502)


world_agent_routes = [
    Route("/explore/api/world/graph", api_get_graph, methods=["GET"]),
    Route("/explore/api/world/instruct", api_instruct_world, methods=["POST"]),
    Route("/explore/api/world/endorse", api_endorse_world, methods=["POST"]),
    Route("/explore/api/world/import-zhihu", api_import_zhihu_world, methods=["POST"]),
    Route("/explore/api/world/node", api_mutate_node, methods=["POST"]),
    Route("/explore/api/world/reset", api_reset_world, methods=["POST"]),
    Route("/explore/api/cocoon/plan", api_cocoon_plan, methods=["POST"]),
    Route("/explore/api/cocoon/world", api_cocoon_world, methods=["POST"]),
    Route("/explore/api/cocoon/simulate", api_cocoon_simulate, methods=["POST"]),
]
