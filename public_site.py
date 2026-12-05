"""Public web entry point for Herdthink's exploration and OAuth routes."""

import os
import time
from collections import deque
from pathlib import Path

from starlette.applications import Starlette
from starlette.responses import JSONResponse, RedirectResponse
from starlette.routing import Mount, Route
from starlette.staticfiles import StaticFiles

from explore_api import perspectives
from world_zhihu import routes as zhihu_routes


async def homepage(request):
    return RedirectResponse("./explore/")


# The demo shares one provider quota. Limit public model requests before
# starting a streaming response (including requests without a user account).
recent_requests = deque()
hourly_limit = int(os.environ.get("HERDTHINK_HOURLY_REQUESTS", "60"))


async def public_perspectives(request):
    now = time.monotonic()
    while recent_requests and recent_requests[0] <= now - 3600:
        recent_requests.popleft()
    if len(recent_requests) >= hourly_limit:
        return JSONResponse({"error": "演示站本小时请求已满，请稍后再试。"}, status_code=429)
    recent_requests.append(now)
    return await perspectives(request)


frontend = Path(__file__).parent / "frontend" / "explore"
app = Starlette(routes=[
    Route("/", homepage),
    Route("/explore/api/perspectives", public_perspectives, methods=["POST"]),
    *zhihu_routes,
    Mount("/explore", StaticFiles(directory=frontend, html=True)),
])
