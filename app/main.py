from pathlib import Path

from fastapi import FastAPI
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from app.core.config import get_settings
from app.routers import auth, trees, ws

STATIC_DIR = Path(__file__).parent / "static"

app = FastAPI(
    title=get_settings().app_name,
    description="친구들이 내 크리스마스 트리에 메시지 오너먼트를 달아주는 롤링페이퍼 API. 메시지는 12월 25일에 열립니다.",
    version="1.0.0",
)

app.include_router(auth.router)
app.include_router(trees.router)
app.include_router(ws.router)
app.mount("/static", StaticFiles(directory=STATIC_DIR), name="static")


@app.get("/health", tags=["ops"])
def health():
    return {"status": "ok"}


@app.get("/", include_in_schema=False)
def index():
    return FileResponse(STATIC_DIR / "index.html")


@app.get("/t/{slug}", include_in_schema=False)
def tree_page(slug: str):
    return FileResponse(STATIC_DIR / "tree.html")
