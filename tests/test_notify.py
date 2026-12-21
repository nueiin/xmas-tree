"""관리자 카톡 알림: 연결(토큰 저장), 이벤트별 발송, 토큰 갱신, 실패해도 본 요청은 성공."""

import json
from datetime import datetime, timedelta, timezone
from urllib.parse import parse_qs, urlparse

import httpx
import pytest

import app.db as db_module
from app.core import notify
from app.core.config import get_settings
from app.core.kakao import KakaoProfile, KakaoTokens, get_kakao_client
from app.main import app
from app.models import KakaoNotifyToken
from tests.conftest import ORNAMENT, signup_and_login


class FakeKakao:
    def __init__(self, scope="talk_message profile_nickname"):
        self.scope = scope

    async def fetch_profile(self, code):
        return KakaoProfile(
            id=777, nickname="관리자", email=None,
            tokens=KakaoTokens(access_token="AT1", refresh_token="RT1", expires_in=21599, scope=self.scope),
        )


@pytest.fixture
def kakao(monkeypatch):
    s = get_settings()
    monkeypatch.setattr(s, "kakao_rest_api_key", "test-rest-key")
    monkeypatch.setattr(s, "kakao_redirect_uri", "http://testserver/api/auth/kakao/callback")
    fake = FakeKakao()
    app.dependency_overrides[get_kakao_client] = lambda: fake
    return fake


@pytest.fixture
def kapi(monkeypatch):
    """카카오 API를 흉내 내고, 보낸 요청을 기록한다."""
    sent = {"memo": [], "refresh": 0}

    def handler(req: httpx.Request):
        if req.url.path == "/oauth/token":
            sent["refresh"] += 1
            return httpx.Response(200, json={"access_token": "AT2", "expires_in": 21599})
        if req.url.path.endswith("/memo/default/send"):
            assert req.headers["Authorization"].startswith("Bearer AT")
            body = parse_qs(req.content.decode())
            sent["memo"].append(json.loads(body["template_object"][0])["text"])
            return httpx.Response(200, json={"result_code": 0})
        return httpx.Response(404)

    monkeypatch.setattr(notify, "http_client", lambda: httpx.Client(transport=httpx.MockTransport(handler)))
    return sent


def connect_admin(client, monkeypatch):
    """카카오로 관리자 로그인 + 알림 연결."""
    monkeypatch.setattr(get_settings(), "admin_user_ids", "1")
    res = client.get("/api/auth/kakao/login?notify=1", follow_redirects=False)
    q = parse_qs(urlparse(res.headers["location"]).query)
    assert q["scope"] == ["talk_message"]
    res = client.get(f"/api/auth/kakao/callback?code=c&state={q['state'][0]}", follow_redirects=False)
    return res


def test_admin_connects_and_gets_alerts(client, kakao, kapi, monkeypatch):
    res = connect_admin(client, monkeypatch)
    assert res.headers["location"].startswith("/admin#notify=connected&token=")
    token = res.headers["location"].split("token=")[1]
    admin = {"Authorization": f"Bearer {token}"}
    assert client.get("/api/admin/notify", headers=admin).json() == {"kakao_enabled": True, "connected": True}
    assert kapi["memo"] == ["🎄 새 가입자: 관리자 (카카오)"]

    friend = signup_and_login(client, "rudolph@x.com", "루돌프")
    slug = client.post("/api/trees", json={"title": "루돌프 트리"}, headers=friend).json()["slug"]
    client.post(f"/api/trees/{slug}/ornaments", json={**ORNAMENT, "message": "비밀 메시지"})
    assert kapi["memo"][1:] == [
        "🎄 새 가입자: 루돌프 (이메일)",
        "🌲 새 트리: 루돌프 트리 (루돌프)",
        f"✨ 루돌프 트리에 {ORNAMENT['author_name']}님이 불빛을 달았어요 (지금 1개)",
    ]
    assert not any("비밀 메시지" in m for m in kapi["memo"])  # 메시지 내용은 알림에 넣지 않는다

    assert client.post("/api/admin/notify/test", headers=admin).status_code == 204
    assert client.post("/api/admin/notify/test", headers=friend).status_code == 403


def test_expired_token_is_refreshed(client, kakao, kapi, monkeypatch):
    connect_admin(client, monkeypatch)
    with db_module.SessionLocal() as db:
        row = db.get(KakaoNotifyToken, 1)
        row.access_expires_at = datetime.now(timezone.utc) - timedelta(minutes=1)
        db.commit()
    assert notify.notify_admin("hi") is True
    assert kapi["refresh"] == 1
    with db_module.SessionLocal() as db:
        row = db.get(KakaoNotifyToken, 1)
        assert row.access_token == "AT2" and row.refresh_token == "RT1"


def test_no_token_saved_without_consent_or_for_non_admin(client, kakao, kapi, monkeypatch):
    kakao.scope = "profile_nickname"  # 메시지 전송 동의 안 함
    res = connect_admin(client, monkeypatch)
    assert res.headers["location"].startswith("/admin#notify=denied")
    monkeypatch.setattr(get_settings(), "admin_user_ids", "")
    kakao.scope = "talk_message"
    res = client.get("/api/auth/kakao/login?notify=1", follow_redirects=False)
    state = parse_qs(urlparse(res.headers["location"]).query)["state"][0]
    res = client.get(f"/api/auth/kakao/callback?code=c&state={state}", follow_redirects=False)
    assert res.headers["location"].startswith("/#token=")
    with db_module.SessionLocal() as db:
        assert db.query(KakaoNotifyToken).count() == 0


def test_alert_failure_does_not_break_requests(client, auth, monkeypatch):
    def boom():
        raise RuntimeError("kakao down")

    monkeypatch.setattr(notify, "admin_token", lambda db: KakaoNotifyToken(user_id=1))
    monkeypatch.setattr(notify, "http_client", boom)
    assert client.post("/api/trees", json={"title": "트리"}, headers=auth).status_code == 201
