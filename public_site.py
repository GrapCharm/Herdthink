"""Public web entry point for Herdthink's exploration, Multi-Agent cocoon, OAuth, and /demo routes."""

import os
import re
import time
from collections import deque
from pathlib import Path

from starlette.applications import Starlette
from starlette.responses import FileResponse, JSONResponse, RedirectResponse, Response, StreamingResponse
from starlette.routing import Mount, Route
from starlette.staticfiles import StaticFiles

from agents.routes import world_agent_routes
from explore_api import perspectives
from world_zhihu import routes as zhihu_routes


_RANGE_RE = re.compile(r"^bytes=(\d*)-(\d*)$")


async def favicon(request):
    logo_path = frontend / "logo.png"
    if logo_path.is_file():
        return FileResponse(
            logo_path,
            media_type="image/png",
            headers={"Cache-Control": "public, max-age=86400"},
        )
    return Response(status_code=404)


async def homepage(request):
    return RedirectResponse("./explore/")


# The demo shares one provider quota. Limit public model requests before
# starting a streaming response (including requests without a user account).
recent_requests = deque()
hourly_limit = int(os.environ.get("HERDTHINK_HOURLY_REQUESTS", "180"))


async def public_perspectives(request):
    now = time.monotonic()
    while recent_requests and recent_requests[0] <= now - 3600:
        recent_requests.popleft()
    if len(recent_requests) >= hourly_limit:
        return JSONResponse({"error": "演示站本小时请求已满，请稍后再试。"}, status_code=429)
    recent_requests.append(now)
    return await perspectives(request)


frontend = Path(__file__).parent / "frontend" / "explore"
demo_dir = Path(__file__).parent / "frontend" / "demo"
demo_dir.mkdir(parents=True, exist_ok=True)


async def demo_index(request):
    for name in ("demo.html", "index.html"):
        candidate = demo_dir / name
        if candidate.is_file():
            return FileResponse(candidate, headers={"Cache-Control": "no-cache"})
    return JSONResponse({"error": "演示页正在准备中，请稍后访问。"}, status_code=404)


def _iter_file_range(path, start, end, chunk_size=65536):
    with open(path, "rb") as fh:
        fh.seek(start)
        remaining = end - start + 1
        while remaining > 0:
            chunk = fh.read(min(chunk_size, remaining))
            if not chunk:
                break
            remaining -= len(chunk)
            yield chunk


async def demo_video(request):
    video_path = demo_dir / "demo.mp4"
    if not video_path.is_file():
        return JSONResponse({"error": "演示视频暂不可用。"}, status_code=404)

    file_size = video_path.stat().st_size
    base_headers = {
        "Accept-Ranges": "bytes",
        "Cache-Control": "public, max-age=3600",
    }
    range_header = (request.headers.get("range") or "").strip()

    if range_header:
        match = _RANGE_RE.match(range_header)
        if not match or (not match.group(1) and not match.group(2)):
            return Response(
                status_code=416,
                headers={"Content-Range": f"bytes */{file_size}", "Accept-Ranges": "bytes"},
            )
        start_s, end_s = match.group(1), match.group(2)
        if start_s:
            start = int(start_s)
            end = int(end_s) if end_s else file_size - 1
        else:
            suffix = int(end_s)
            if suffix <= 0:
                return Response(
                    status_code=416,
                    headers={"Content-Range": f"bytes */{file_size}", "Accept-Ranges": "bytes"},
                )
            start = max(0, file_size - suffix)
            end = file_size - 1

        if start >= file_size or end < start:
            return Response(
                status_code=416,
                headers={"Content-Range": f"bytes */{file_size}", "Accept-Ranges": "bytes"},
            )
        end = min(end, file_size - 1)
        length = end - start + 1
        headers = {
            **base_headers,
            "Content-Range": f"bytes {start}-{end}/{file_size}",
            "Content-Length": str(length),
        }
        if request.method == "HEAD":
            return Response(status_code=206, media_type="video/mp4", headers=headers)
        return StreamingResponse(
            _iter_file_range(video_path, start, end),
            status_code=206,
            media_type="video/mp4",
            headers=headers,
        )

    headers = {**base_headers, "Content-Length": str(file_size)}
    if request.method == "HEAD":
        return Response(status_code=200, media_type="video/mp4", headers=headers)
    return StreamingResponse(
        _iter_file_range(video_path, 0, file_size - 1),
        status_code=200,
        media_type="video/mp4",
        headers=headers,
    )


app = Starlette(routes=[
    Route("/", homepage),
    Route("/favicon.ico", favicon, methods=["GET", "HEAD"]),
    Route("/demo", demo_index, methods=["GET", "HEAD"]),
    Route("/demo/", demo_index, methods=["GET", "HEAD"]),
    Route("/demo/demo.mp4", demo_video, methods=["GET", "HEAD"]),
    Route("/explore/api/perspectives", public_perspectives, methods=["POST"]),
    *world_agent_routes,
    *zhihu_routes,
    Mount("/demo", StaticFiles(directory=demo_dir)),
    Mount("/explore", StaticFiles(directory=frontend, html=True)),
])
