import os
from pathlib import Path

from decouple import config
from starlette.routing import Mount, Route
from starlette.middleware import Middleware
from starlette.responses import RedirectResponse
from urllib.parse import parse_qs
from explore_api import perspectives
from world_zhihu import routes as world_zhihu_routes
from starlette.staticfiles import StaticFiles
from theflow.settings import settings as flowsettings

KH_APP_DATA_DIR = getattr(flowsettings, "KH_APP_DATA_DIR", ".")
KH_GRADIO_SHARE = getattr(flowsettings, "KH_GRADIO_SHARE", False)
GRADIO_TEMP_DIR = os.getenv("GRADIO_TEMP_DIR", None)
# override GRADIO_TEMP_DIR if it's not set
if GRADIO_TEMP_DIR is None:
    GRADIO_TEMP_DIR = os.path.join(KH_APP_DATA_DIR, "gradio_tmp")
    os.environ["GRADIO_TEMP_DIR"] = GRADIO_TEMP_DIR


from ktem.main import App  # noqa

app = App()
demo = app.make()
explore_dir = Path(__file__).resolve().parent / "frontend" / "explore"


class ExploreHomepage:
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if (scope["type"] == "http" and scope["path"] == "/"
                and scope["method"] in {"GET", "HEAD"}
                and parse_qs(scope["query_string"]).get(b"chat") != [b"1"]):
            await RedirectResponse("./explore/?v=evidence-2", status_code=302,
                                   headers={"Cache-Control": "no-cache"})(scope, receive, send)
            return
        await self.app(scope, receive, send)


explore_options = {
    "middleware": [Middleware(ExploreHomepage)],
    "routes": [
        *world_zhihu_routes,
        Route("/explore/api/perspectives", perspectives, methods=["POST"]),
        Mount("/explore", app=StaticFiles(directory=explore_dir, html=True)),
    ],
} if explore_dir.is_dir() else {}

demo.queue().launch(
    app_kwargs=explore_options,
    favicon_path=app._favicon,
    inbrowser=config("KH_OPEN_BROWSER", default=True, cast=bool),
    allowed_paths=[
        "libs/ktem/ktem/assets",
        GRADIO_TEMP_DIR,
    ],
    blocked_paths=[
        str(Path(os.environ.get("ZHIHU_ENV_FILE", ".zhihu.env")).expanduser().resolve()),
    ],
    share=KH_GRADIO_SHARE,
)
