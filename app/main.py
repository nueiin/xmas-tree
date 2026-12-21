from html import escape
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.responses import HTMLResponse
from sqlalchemy import func, select
from fastapi.staticfiles import StaticFiles

from app.core.config import get_settings
from app.deps import DB
from app.models import Ornament, Tree
from app.routers import admin, auth, trees, ws

STATIC_DIR = Path(__file__).parent / "static"

app = FastAPI(
    title=get_settings().app_name,
    description="친구들이 내 크리스마스 트리에 메시지 오너먼트를 달아주는 롤링페이퍼 API. 메시지는 12월 25일에 열립니다.",
    version="1.0.0",
)

app.include_router(auth.router)
app.include_router(trees.router)
app.include_router(ws.router)
app.include_router(admin.router)
app.mount("/static", StaticFiles(directory=STATIC_DIR), name="static")


# Vercel에서는 정적 파일도 파이썬 함수가 매번 내려준다. 캐시 헤더를 붙여 CDN(엣지)이 들고 있게 하면
# 두 번째 방문부터는 함수를 거치지 않는다. 새로 배포하면 Vercel이 엣지 캐시를 비운다.
STATIC_CACHE = "public, max-age=600, s-maxage=86400, stale-while-revalidate=604800"
# 페이지 HTML은 미리보기 태그(트리 이름, 불빛 수)만 다르므로 1분 동안 엣지에서 바로 내준다
PAGE_CACHE = "public, max-age=0, s-maxage=60, stale-while-revalidate=600"


@app.middleware("http")
async def cache_headers(request: Request, call_next):
    response = await call_next(request)
    if request.method == "GET" and response.status_code == 200 and "cache-control" not in response.headers:
        path = request.url.path
        if path.startswith("/static/"):
            response.headers["cache-control"] = STATIC_CACHE
        elif path == "/" or path.startswith("/t/"):
            response.headers["cache-control"] = PAGE_CACHE
    return response


@app.get("/health", tags=["ops"])
def health():
    return {"status": "ok"}


SITE_NAME = "오너먼트 트리"
DEFAULT_DESCRIPTION = "친구 트리에 불빛 메시지를 달아 주세요. 메시지는 12월 25일에 열려요."


def _base_url(request: Request) -> str:
    """Vercel 같은 프록시 뒤에서도 바깥 주소(https://도메인)를 돌려준다."""
    proto = request.headers.get("x-forwarded-proto", request.url.scheme).split(",")[0].strip()
    host = request.headers.get("x-forwarded-host", request.headers.get("host", request.url.netloc))
    return f"{proto}://{host}"


def _page(name: str, request: Request, title: str = SITE_NAME, description: str = DEFAULT_DESCRIPTION) -> HTMLResponse:
    """카카오톡·슬랙 등 링크 미리보기는 자바스크립트를 실행하지 않으므로, 미리보기 태그를 서버에서 넣는다.
    트리 이름·닉네임은 사용자가 입력한 값이라 반드시 escape 한다. 메시지 내용은 넣지 않는다."""
    base = _base_url(request)
    t, d = escape(title), escape(description)
    meta = (
        f"<title>{t}</title>\n"
        f'<meta name="description" content="{d}">\n'
        f'<meta property="og:type" content="website">\n'
        f'<meta property="og:site_name" content="{SITE_NAME}">\n'
        f'<meta property="og:title" content="{t}">\n'
        f'<meta property="og:description" content="{d}">\n'
        f'<meta property="og:url" content="{escape(base + request.url.path)}">\n'
        f'<meta property="og:image" content="{escape(base)}/static/og.png">\n'
        f'<meta property="og:image:width" content="1200">\n'
        f'<meta property="og:image:height" content="630">\n'
        f'<meta name="twitter:card" content="summary_large_image">'
    )
    html = (STATIC_DIR / name).read_text(encoding="utf-8")
    return HTMLResponse(html.replace(f"<title>{SITE_NAME}</title>", meta, 1))


@app.get("/", include_in_schema=False)
def index(request: Request):
    return _page("index.html", request)


@app.get("/t/{slug}", include_in_schema=False)
def tree_page(slug: str, request: Request, db: DB):
    tree = db.scalar(select(Tree).where(Tree.slug == slug))
    if tree is None:  # 없는 트리여도 페이지는 그대로 열고, 화면에서 안내한다
        return _page("tree.html", request)
    count = db.scalar(select(func.count()).select_from(Ornament).where(Ornament.tree_id == tree.id))
    lit = f"지금 불빛 {count}개가 켜져 있어요. " if count else ""
    return _page(
        "tree.html",
        request,
        title=f"{tree.owner.nickname}님의 크리스마스 트리 🎄 {tree.title}",
        description=f"{lit}불빛 하나에 메시지를 담아 달아 주세요. 메시지는 12월 25일에 열려요.",
    )


@app.get("/admin", include_in_schema=False)
def admin_page(request: Request):
    return _page("admin.html", request, title=f"관리자 | {SITE_NAME}")
