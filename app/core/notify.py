"""관리자 카톡 알림.

새 가입자, 새 트리, 새 불빛이 생기면 관리자 본인 카카오톡으로 "나에게 보내기" 메시지를 보낸다.
- 관리자가 관리자 페이지에서 '카톡 알림 연결'을 하면, 카카오 로그인 때 talk_message 동의를 받고
  관리자 본인의 카카오 토큰을 KakaoNotifyToken에 저장한다.
- 액세스 토큰이 곧 만료되면 리프레시 토큰으로 갱신한다.
- 알림은 응답을 보낸 뒤 백그라운드에서 보내고, 실패해도 원래 요청에는 영향을 주지 않는다.
- 친구가 남긴 메시지 내용은 절대 알림에 넣지 않는다 (12월 25일 전까지 잠겨 있어야 하므로).
"""

import json
import logging
from datetime import datetime, timedelta, timezone
from urllib.parse import urlsplit

import httpx
from sqlalchemy import select

import app.db as db_module
from app.core.clock import as_utc
from app.core.config import get_settings
from app.core.kakao import TOKEN_URL, KakaoTokens
from app.models import KakaoNotifyToken

log = logging.getLogger(__name__)

MEMO_URL = "https://kapi.kakao.com/v2/api/talk/memo/default/send"


def http_client() -> httpx.Client:
    """테스트에서 가짜 전송으로 바꿔 끼운다."""
    return httpx.Client(timeout=5.0)


def site_url() -> str:
    """알림 링크에 쓸 사이트 주소. 카카오 콜백 주소의 도메인을 쓴다."""
    u = urlsplit(get_settings().kakao_redirect_uri)
    return f"{u.scheme}://{u.netloc}"


def save_notify_token(db, user_id: int, tokens: KakaoTokens) -> None:
    """관리자가 카톡 알림을 연결했을 때 토큰을 저장한다 (있으면 바꾼다)."""
    row = db.get(KakaoNotifyToken, user_id)
    expires = datetime.now(timezone.utc) + timedelta(seconds=tokens.expires_in)
    if row is None:
        row = KakaoNotifyToken(user_id=user_id, access_token=tokens.access_token,
                               refresh_token=tokens.refresh_token or "", access_expires_at=expires)
        db.add(row)
    else:
        row.access_token = tokens.access_token
        row.access_expires_at = expires
        if tokens.refresh_token:
            row.refresh_token = tokens.refresh_token
    db.commit()


def admin_token(db) -> KakaoNotifyToken | None:
    s = get_settings()
    rows = db.scalars(select(KakaoNotifyToken)).all()
    return next((r for r in rows if s.is_admin(r.user_id)), None)


def _refresh(client: httpx.Client, row: KakaoNotifyToken) -> None:
    s = get_settings()
    data = {"grant_type": "refresh_token", "client_id": s.kakao_rest_api_key, "refresh_token": row.refresh_token}
    if s.kakao_client_secret:
        data["client_secret"] = s.kakao_client_secret
    res = client.post(TOKEN_URL, data=data)
    res.raise_for_status()
    body = res.json()
    row.access_token = body["access_token"]
    row.access_expires_at = datetime.now(timezone.utc) + timedelta(seconds=int(body.get("expires_in", 0)))
    if body.get("refresh_token"):  # 리프레시 토큰은 만료가 가까울 때만 새로 온다
        row.refresh_token = body["refresh_token"]


def notify_admin(text: str) -> bool:
    """관리자 카톡으로 알림을 보낸다. 연결이 없거나 실패하면 False (예외를 밖으로 던지지 않는다)."""
    try:
        with db_module.SessionLocal() as db:
            row = admin_token(db)
            if row is None:
                return False
            with http_client() as client:
                if as_utc(row.access_expires_at) - datetime.now(timezone.utc) < timedelta(minutes=5):
                    _refresh(client, row)
                    db.commit()
                url = site_url()
                template = {
                    "object_type": "text",
                    "text": text[:200],
                    "link": {"web_url": f"{url}/admin", "mobile_web_url": f"{url}/admin"},
                    "button_title": "관리자 페이지",
                }
                res = client.post(
                    MEMO_URL,
                    headers={"Authorization": f"Bearer {row.access_token}"},
                    data={"template_object": json.dumps(template, ensure_ascii=False)},
                )
                res.raise_for_status()
                return True
    except Exception:  # 알림 실패가 가입·트리·불빛 달기를 막으면 안 된다
        log.exception("admin kakao notify failed")
        return False
