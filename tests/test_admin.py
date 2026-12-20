import pytest

from app.core.config import get_settings
from tests.conftest import ORNAMENT, signup_and_login


@pytest.fixture
def admin(client, monkeypatch):
    headers = signup_and_login(client, email="admin@x.com", nickname="관리자")
    me = client.get("/api/auth/me", headers=headers).json()
    monkeypatch.setattr(get_settings(), "admin_user_ids", str(me["id"]))
    return headers


def test_admin_api_is_forbidden_for_others(client, auth):
    assert client.get("/api/admin/trees", headers=auth).status_code == 403
    assert client.get("/api/admin/trees").status_code == 401
    assert client.get("/api/auth/me", headers=auth).json()["is_admin"] is False


def test_admin_preview_never_shows_messages_before_christmas(client, auth, admin, tree):
    tree = tree["slug"]
    client.post(f"/api/trees/{tree}/ornaments", json={**ORNAMENT, "message": "친구의 비밀 메시지"})
    mine = client.post("/api/trees", json={"title": "관리자 트리"}, headers=admin).json()["slug"]
    client.post(f"/api/trees/{mine}/ornaments", json={**ORNAMENT, "message": "나한테 온 메시지"})

    assert client.get("/api/auth/me", headers=admin).json()["is_admin"] is True
    trees = client.get("/api/admin/trees", headers=admin).json()
    assert {t["slug"]: t["mine"] for t in trees} == {tree: False, mine: True}
    assert client.get("/api/admin/stats", headers=admin).json() == {"users": 2, "trees": 2, "ornaments": 2}

    # 25일 전에는 관리자 본인 트리도 예시 문구만 보인다
    own = client.get(f"/api/admin/trees/{mine}/preview", headers=admin).json()
    assert own["real"] is False and "나한테 온 메시지" not in str(own)
    assert own["messages"][0]["author_name"] == ORNAMENT["author_name"]
    other = client.get(f"/api/admin/trees/{tree}/preview", headers=admin).json()
    assert other["real"] is False and "친구의 비밀 메시지" not in str(other)
    # 공개 메시지 API는 여전히 잠겨 있다
    assert client.get(f"/api/trees/{mine}/messages", headers=admin).status_code == 423


def test_admin_preview_shows_own_messages_after_unlock(client, admin, clock):
    from datetime import datetime, timezone

    mine = client.post("/api/trees", json={"title": "관리자 트리"}, headers=admin).json()["slug"]
    client.post(f"/api/trees/{mine}/ornaments", json={**ORNAMENT, "message": "나한테 온 메시지"})
    clock.now = datetime(2026, 12, 24, 15, 0, tzinfo=timezone.utc)  # 12/25 00:00 KST
    own = client.get(f"/api/admin/trees/{mine}/preview", headers=admin).json()
    assert own["real"] is True and own["messages"][0]["message"] == "나한테 온 메시지"
