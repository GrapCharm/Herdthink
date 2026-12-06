"""Start the Herdthink (人云亦云) web service using Starlette + Uvicorn."""

import os
from pathlib import Path
import uvicorn


def main():
    root = Path(__file__).resolve().parent
    env_file = Path(os.environ.get("ZHIHU_ENV_FILE", ".zhihu.env")).expanduser()
    os.environ["ZHIHU_ENV_FILE"] = str((root / env_file).resolve())
    os.chdir(root)

    host = os.environ.get("HERDTHINK_HOST", "127.0.0.1")
    port = int(os.environ.get("HERDTHINK_PORT", "7860"))
    uvicorn.run("public_site:app", host=host, port=port, access_log=False)


if __name__ == "__main__":
    main()
