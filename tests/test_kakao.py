from urllib.parse import parse_qs, urlparse

import pytest

from app.core.config import get_settings
from app.core.kakao import KakaoError, KakaoProfile, get_kakao_client, parse_profile
from app.main import app


class FakeKakao:
    def __init__(self, profile=None, fail=False):
        self.profile = profile or KakaoProfile(id=1234567890, nickname="카카오산타", email=None)
        self.fail = fail
        self.codes = []

    async def fetch_profile(self, code):
        self.codes.append(code)
        if self.fail:
            raise KakaoError("boom")
        return self.profile


@pytest.fixture
def kakao_on(monkeypatch):
    s = get_settings()
    monkeypatch.setattr(s, "kakao_rest_api_key", "test-rest-key")
    monkeypatch.setattr(s, "kakao_redirect_uri", "http://testserver/api/auth/kakao/callback")


@pytest.fixture
def fake_kakao():
    fake = FakeKakao()
    app.dependency_overrides[get_kakao_client] = lambda: fake
    return fake


def start_login(client):
    res = client.get("/api/auth/kakao/login", follow_redirects=False)
    assert res.status_code == 307
    return parse_qs(urlparse(res.headers["location"]).query)


def test_disabled_by_default(client):
    assert client.get("/api/auth/providers").json() == {"email": True, "kakao": False}
    assert client.get("/api/auth/kakao/login", follow_redirects=False).status_code == 503


def test_login_redirects_to_kakao(client, kakao_on):
    res = client.get("/api/auth/kakao/login", follow_redirects=False)
    url = urlparse(res.headers["location"])
    q = parse_qs(url.query)
    assert url.netloc == "kauth.kakao.com"
    assert q["client_id"] == ["test-rest-key"]
    assert q["response_type"] == ["code"]
    assert q["state"][0] == res.cookies.get("kakao_oauth_state")


def test_callback_creates_user_and_issues_jwt(client, kakao_on, fake_kakao):
    state = start_login(client)["state"][0]
    res = client.get(f"/api/auth/kakao/callback?code=abc&state={state}", follow_redirects=False)
    assert res.status_code == 307
    assert fake_kakao.codes == ["abc"]
    token = res.headers["location"].split("#token=")[1]

    me = client.get("/api/auth/me", headers={"Authorization": f"Bearer {token}"}).json()
    assert me["nickname"] == "카카오산타"
    assert me["login_type"] == "kakao"
    assert me["email"] is None

    # 두 번째 로그인은 같은 사용자로 이어진다
    state = start_login(client)["state"][0]
    res = client.get(f"/api/auth/kakao/callback?code=def&state={state}", follow_redirects=False)
    token2 = res.headers["location"].split("#token=")[1]
    assert client.get("/api/auth/me", headers={"Authorization": f"Bearer {token2}"}).json()["id"] == me["id"]


def test_kakao_user_can_create_tree(client, kakao_on, fake_kakao):
    state = start_login(client)["state"][0]
    res = client.get(f"/api/auth/kakao/callback?code=abc&state={state}", follow_redirects=False)
    headers = {"Authorization": f"Bearer {res.headers['location'].split('#token=')[1]}"}
    assert client.post("/api/trees", json={"title": "카톡 트리"}, headers=headers).status_code == 201


def test_state_mismatch_rejected(client, kakao_on, fake_kakao):
    start_login(client)
    res = client.get("/api/auth/kakao/callback?code=abc&state=forged", follow_redirects=False)
    assert res.status_code == 400
    assert fake_kakao.codes == []


def test_user_cancelled(client, kakao_on, fake_kakao):
    res = client.get("/api/auth/kakao/callback?error=access_denied", follow_redirects=False)
    assert res.headers["location"] == "/?login_error=kakao_cancelled"


def test_kakao_api_failure(client, kakao_on, fake_kakao):
    fake_kakao.fail = True
    state = start_login(client)["state"][0]
    res = client.get(f"/api/auth/kakao/callback?code=abc&state={state}", follow_redirects=False)
    assert res.headers["location"] == "/?login_error=kakao_failed"


def test_kakao_user_cannot_password_login(client, kakao_on, fake_kakao):
    fake_kakao.profile = KakaoProfile(id=42, nickname="루돌프", email="rudolph@kakao.com")
    state = start_login(client)["state"][0]
    client.get(f"/api/auth/kakao/callback?code=abc&state={state}", follow_redirects=False)
    res = client.post("/api/auth/login", data={"username": "rudolph@kakao.com", "password": "whatever1"})
    assert res.status_code == 401


def test_parse_profile_uses_only_verified_email():
    body = {
        "id": 7,
        "kakao_account": {"profile": {"nickname": "눈사람"}, "email": "a@b.com", "is_email_verified": False},
    }
    p = parse_profile(body)
    assert (p.id, p.nickname, p.email) == (7, "눈사람", None)


def test_login_from_other_host_moves_to_callback_host(client, kakao_on, monkeypatch):
    """배포별 주소처럼 콜백과 다른 주소에서 시작하면, state 쿠키가 콜백 주소에 남도록 먼저 옮긴다."""
    from app.core.config import get_settings

    monkeypatch.setattr(get_settings(), "kakao_redirect_uri", "https://tree.example.com/api/auth/kakao/callback")
    res = client.get("/api/auth/kakao/login", follow_redirects=False)
    assert res.status_code == 307
    assert res.headers["location"] == "https://tree.example.com/api/auth/kakao/login"
    assert "kakao_oauth_state" not in res.cookies


def test_default_nickname_is_replaced_once_kakao_shares_it(client, kakao_on, fake_kakao):
    fake_kakao.profile = KakaoProfile(id=42, nickname=None, email=None)
    state = start_login(client)["state"][0]
    res = client.get(f"/api/auth/kakao/callback?code=a&state={state}", follow_redirects=False)
    token = res.headers["location"].split("#token=")[1]
    assert client.get("/api/auth/me", headers={"Authorization": f"Bearer {token}"}).json()["nickname"] == "카카오 사용자"

    fake_kakao.profile = KakaoProfile(id=42, nickname="혜진", email=None)
    state = start_login(client)["state"][0]
    client.get(f"/api/auth/kakao/callback?code=b&state={state}", follow_redirects=False)
    assert client.get("/api/auth/me", headers={"Authorization": f"Bearer {token}"}).json()["nickname"] == "혜진"
