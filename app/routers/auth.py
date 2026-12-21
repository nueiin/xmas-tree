import secrets
from urllib.parse import urlsplit
from typing import Annotated

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query, Request, status
from fastapi.responses import RedirectResponse
from fastapi.security import OAuth2PasswordRequestForm
from sqlalchemy import select

from app.core.config import get_settings
from app.core.notify import notify_admin, save_notify_token
from app.core.ratelimit import get_rate_limiter
from app.core.kakao import KakaoClient, KakaoError, authorize_url, get_kakao_client
from app.core.security import create_access_token, hash_password, verify_password
from app.deps import DB, CurrentUser
from app.models import User
from app.schemas import ProvidersOut, SignupIn, TokenOut, UserOut

router = APIRouter(prefix="/api/auth", tags=["auth"])

STATE_COOKIE = "kakao_oauth_state"
DEFAULT_KAKAO_NICKNAME = "카카오 사용자"


def _user_out(user: User) -> UserOut:
    return UserOut(
        id=user.id,
        email=user.email,
        nickname=user.nickname,
        login_type="kakao" if user.kakao_id else "email",
        created_at=user.created_at,
        is_admin=get_settings().is_admin(user.id),
    )


@router.get("/providers", response_model=ProvidersOut)
def providers():
    """프론트엔드가 어떤 로그인 버튼을 보여줄지 정할 때 쓴다."""
    return ProvidersOut(kakao=get_settings().kakao_enabled)


# ---------- 이메일 ----------
@router.post("/signup", response_model=UserOut, status_code=status.HTTP_201_CREATED)
def signup(body: SignupIn, db: DB, background: BackgroundTasks):
    email = body.email.lower()
    if db.scalar(select(User).where(User.email == email)):
        raise HTTPException(status.HTTP_409_CONFLICT, detail="이미 가입된 이메일이에요")
    user = User(email=email, nickname=body.nickname, password_hash=hash_password(body.password))
    db.add(user)
    db.commit()
    background.add_task(notify_admin, f"🎄 새 가입자: {user.nickname} (이메일)")
    return _user_out(user)


def login_rate_limit(request: Request) -> None:
    """같은 IP에서 비밀번호를 계속 대입해 보지 못하게 로그인 시도 횟수를 제한한다."""
    s = get_settings()
    ip = request.client.host if request.client else "unknown"
    if not get_rate_limiter().hit(f"login:{ip}", s.login_rate_limit, s.login_rate_window_seconds):
        raise HTTPException(
            status.HTTP_429_TOO_MANY_REQUESTS,
            detail="로그인 시도가 너무 많아요. 잠시 후에 다시 시도해 주세요",
            headers={"Retry-After": str(s.login_rate_window_seconds)},
        )


@router.post("/login", response_model=TokenOut, dependencies=[Depends(login_rate_limit)])
def login(form: Annotated[OAuth2PasswordRequestForm, Depends()], db: DB):
    """OAuth2 password flow. Swagger의 Authorize 버튼에서 username 칸에 이메일을 넣으면 된다."""
    user = db.scalar(select(User).where(User.email == form.username.lower()))
    if user is None or not user.password_hash or not verify_password(form.password, user.password_hash):
        raise HTTPException(
            status.HTTP_401_UNAUTHORIZED,
            detail="이메일 또는 비밀번호가 맞지 않아요",
            headers={"WWW-Authenticate": "Bearer"},
        )
    return TokenOut(access_token=create_access_token(user.id))


@router.get("/me", response_model=UserOut)
def me(user: CurrentUser):
    return _user_out(user)


# ---------- 카카오 ----------
def _require_kakao() -> None:
    if not get_settings().kakao_enabled:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, detail="카카오 로그인이 설정되지 않았어요")


@router.get("/kakao/login", dependencies=[Depends(_require_kakao)])
def kakao_login(request: Request, notify: bool = Query(False, description="관리자 카톡 알림 연결 (talk_message 동의)")):
    """카카오 인가 페이지로 보낸다. CSRF 방지용 state를 HttpOnly 쿠키에 저장한다."""
    # state 쿠키는 콜백을 받을 주소에 저장돼야 한다. 다른 주소(배포별 주소, 예전 도메인 등)로
    # 들어왔다면 콜백 주소의 로그인으로 먼저 옮긴다.
    callback = urlsplit(get_settings().kakao_redirect_uri)
    if callback.netloc and request.url.netloc != callback.netloc:
        qs = f"?{request.url.query}" if request.url.query else ""
        return RedirectResponse(
            f"{callback.scheme}://{callback.netloc}/api/auth/kakao/login{qs}",
            status_code=status.HTTP_307_TEMPORARY_REDIRECT,
        )
    # 알림 연결 요청이면 state 앞에 표시를 붙인다. state는 쿠키와 그대로 비교하므로 바꿔치기할 수 없다.
    state = ("n." if notify else "") + secrets.token_urlsafe(24)
    res = RedirectResponse(
        authorize_url(state, scope="talk_message" if notify else None),
        status_code=status.HTTP_307_TEMPORARY_REDIRECT,
    )
    res.set_cookie(
        STATE_COOKIE,
        state,
        max_age=600,
        httponly=True,
        samesite="lax",
        secure=request.url.scheme == "https",
        path="/api/auth/kakao",
    )
    return res


@router.get("/kakao/callback", dependencies=[Depends(_require_kakao)])
async def kakao_callback(
    request: Request,
    db: DB,
    background: BackgroundTasks,
    kakao: Annotated[KakaoClient, Depends(get_kakao_client)],
    code: str | None = None,
    state: str | None = None,
    error: str | None = Query(None, description="사용자가 동의를 취소하면 카카오가 넣어 보낸다"),
):
    if error or not code:
        return _finish("/?login_error=kakao_cancelled")

    saved = request.cookies.get(STATE_COOKIE)
    if not saved or not state or not secrets.compare_digest(saved, state):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="로그인 요청이 만료됐거나 올바르지 않아요")

    try:
        profile = await kakao.fetch_profile(code)
    except KakaoError:
        return _finish("/?login_error=kakao_failed")

    user = db.scalar(select(User).where(User.kakao_id == profile.id))
    if user is not None and user.nickname == DEFAULT_KAKAO_NICKNAME and profile.nickname:
        # 닉네임 동의 없이 가입했다가 나중에 동의한 경우, 기본 이름을 카카오 닉네임으로 바꾼다
        user.nickname = profile.nickname.strip()[:20] or DEFAULT_KAKAO_NICKNAME
        db.commit()
    if user is None:
        email = profile.email.lower() if profile.email else None
        if email and db.scalar(select(User.id).where(User.email == email)):
            email = None  # 같은 이메일의 기존 계정과 자동으로 합치지 않는다
        nickname = (profile.nickname or DEFAULT_KAKAO_NICKNAME).strip()[:20] or DEFAULT_KAKAO_NICKNAME
        user = User(kakao_id=profile.id, email=email, nickname=nickname)
        db.add(user)
        db.commit()
        background.add_task(notify_admin, f"🎄 새 가입자: {user.nickname} (카카오)")

    # 관리자가 카톡 알림을 연결한 경우에만, 관리자 본인 토큰을 저장한다
    if state.startswith("n.") and get_settings().is_admin(user.id):
        tokens = profile.tokens
        if tokens and "talk_message" in tokens.scope.split() and tokens.refresh_token:
            save_notify_token(db, user.id, tokens)
            return _finish(f"/admin#notify=connected&token={create_access_token(user.id)}")
        return _finish(f"/admin#notify=denied&token={create_access_token(user.id)}")

    # 토큰은 URL fragment로 넘겨 서버 로그나 Referer에 남지 않게 한다
    return _finish(f"/#token={create_access_token(user.id)}")


def _finish(location: str) -> RedirectResponse:
    res = RedirectResponse(location, status_code=status.HTTP_307_TEMPORARY_REDIRECT)
    res.delete_cookie(STATE_COOKIE, path="/api/auth/kakao")
    return res
