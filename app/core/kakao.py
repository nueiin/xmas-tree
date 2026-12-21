"""카카오 로그인 REST API 클라이언트.

흐름(인가 코드 방식):
1. 사용자를 https://kauth.kakao.com/oauth/authorize 로 보낸다
2. 카카오가 redirect_uri로 code를 돌려준다
3. code를 https://kauth.kakao.com/oauth/token 에서 액세스 토큰으로 바꾼다
4. https://kapi.kakao.com/v2/user/me 로 회원번호와 닉네임을 읽는다

카카오 토큰은 사용자 식별에만 쓰고 저장하지 않는다. 이후 인증은 서비스 자체 JWT로 한다.
예외: 관리자가 카톡 알림을 연결할 때(scope=talk_message)는 관리자 본인 토큰만 저장한다 (app/core/notify.py).
"""

from dataclasses import dataclass
from urllib.parse import urlencode

import httpx

from app.core.config import get_settings

AUTHORIZE_URL = "https://kauth.kakao.com/oauth/authorize"
TOKEN_URL = "https://kauth.kakao.com/oauth/token"
USER_ME_URL = "https://kapi.kakao.com/v2/user/me"


class KakaoError(Exception):
    pass


@dataclass
class KakaoTokens:
    access_token: str
    refresh_token: str | None
    expires_in: int
    scope: str


@dataclass
class KakaoProfile:
    id: int
    nickname: str | None
    email: str | None
    tokens: KakaoTokens | None = None


def authorize_url(state: str, scope: str | None = None) -> str:
    """scope를 주면 추가 동의를 받는다. 관리자 카톡 알림 연결에 talk_message를 쓴다."""
    s = get_settings()
    query = {
        "client_id": s.kakao_rest_api_key,
        "redirect_uri": s.kakao_redirect_uri,
        "response_type": "code",
        "state": state,
    }
    if scope:
        query["scope"] = scope
    return f"{AUTHORIZE_URL}?{urlencode(query)}"


class KakaoClient:
    def __init__(self, timeout: float = 5.0) -> None:
        self._timeout = timeout

    async def fetch_profile(self, code: str) -> KakaoProfile:
        s = get_settings()
        async with httpx.AsyncClient(timeout=self._timeout) as client:
            data = {
                "grant_type": "authorization_code",
                "client_id": s.kakao_rest_api_key,
                "redirect_uri": s.kakao_redirect_uri,
                "code": code,
            }
            if s.kakao_client_secret:
                data["client_secret"] = s.kakao_client_secret
            token_res = await client.post(TOKEN_URL, data=data)
            if token_res.status_code != 200:
                raise KakaoError(f"token exchange failed: {token_res.status_code}")
            token = token_res.json()
            access_token = token["access_token"]

            me_res = await client.get(USER_ME_URL, headers={"Authorization": f"Bearer {access_token}"})
            if me_res.status_code != 200:
                raise KakaoError(f"user info failed: {me_res.status_code}")
        profile = parse_profile(me_res.json())
        profile.tokens = KakaoTokens(
            access_token=access_token,
            refresh_token=token.get("refresh_token"),
            expires_in=int(token.get("expires_in", 0)),
            scope=token.get("scope", ""),
        )
        return profile


def parse_profile(body: dict) -> KakaoProfile:
    account = body.get("kakao_account") or {}
    profile = account.get("profile") or {}
    # 이메일은 동의 항목이고, 인증된 이메일일 때만 쓴다
    email = account.get("email") if account.get("is_email_verified") else None
    return KakaoProfile(id=int(body["id"]), nickname=profile.get("nickname"), email=email)


def get_kakao_client() -> KakaoClient:
    """FastAPI 의존성. 테스트에서 가짜 클라이언트로 바꿔 끼운다."""
    return KakaoClient()
