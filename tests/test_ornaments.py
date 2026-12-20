from datetime import datetime, timezone

import pytest

from tests.conftest import ORNAMENT, signup_and_login


def test_anyone_can_add_ornament(client, tree):
    res = client.post(f"/api/trees/{tree['slug']}/ornaments", json=ORNAMENT)
    assert res.status_code == 201
    assert res.json()["author_name"] == "루돌프"
    assert "message" not in res.json()


@pytest.mark.parametrize(
    "patch",
    [
        {"height": 0.02},  # 화분 근처(너무 낮음)
        {"height": 0.95},  # 꼭대기 별 자리
        {"angle": 360},  # 각도 범위 밖
        {"angle": -10},
        {"kind": "dragon"},  # 없는 종류
        {"message": "   "},  # 공백만
        {"message": "가" * 501},  # 너무 김
        {"author_name": ""},
    ],
)
def test_invalid_ornament_rejected(client, tree, patch):
    res = client.post(f"/api/trees/{tree['slug']}/ornaments", json={**ORNAMENT, **patch})
    assert res.status_code == 422


def test_unknown_tree_404(client):
    assert client.post("/api/trees/nope/ornaments", json=ORNAMENT).status_code == 404


def test_messages_locked_before_christmas(client, auth, tree):
    client.post(f"/api/trees/{tree['slug']}/ornaments", json=ORNAMENT)
    res = client.get(f"/api/trees/{tree['slug']}/messages", headers=auth)
    assert res.status_code == 423
    assert res.json()["detail"]["unlock_at"] == "2026-12-24T15:00:00+00:00"


def test_messages_open_on_christmas_for_owner_only(client, clock, auth, tree):
    slug = tree["slug"]
    client.post(f"/api/trees/{slug}/ornaments", json=ORNAMENT)
    clock.now = datetime(2026, 12, 24, 15, 0, tzinfo=timezone.utc)  # 12/25 00:00 KST

    res = client.get(f"/api/trees/{slug}/messages", headers=auth)
    assert res.status_code == 200
    assert res.json()[0]["message"] == "메리 크리스마스!"
    assert client.get(f"/api/trees/{slug}").json()["is_unlocked"] is True

    other = signup_and_login(client, "grinch@cave.com", "그린치")
    assert client.get(f"/api/trees/{slug}/messages", headers=other).status_code == 403
    assert client.get(f"/api/trees/{slug}/messages").status_code == 401


def test_rate_limit(client, tree):
    url = f"/api/trees/{tree['slug']}/ornaments"
    codes = [client.post(url, json=ORNAMENT).status_code for _ in range(6)]
    assert codes == [201] * 5 + [429]


def test_tree_capacity(client, tree, monkeypatch):
    from app.core.config import get_settings

    monkeypatch.setattr(get_settings(), "max_ornaments_per_tree", 2)
    url = f"/api/trees/{tree['slug']}/ornaments"
    codes = [client.post(url, json=ORNAMENT).status_code for _ in range(3)]
    assert codes == [201, 201, 409]


def test_owner_can_remove_ornament(client, auth, tree):
    slug = tree["slug"]
    oid = client.post(f"/api/trees/{slug}/ornaments", json=ORNAMENT).json()["id"]
    other = signup_and_login(client, "grinch@cave.com", "그린치")
    assert client.delete(f"/api/trees/{slug}/ornaments/{oid}", headers=other).status_code == 403
    assert client.delete(f"/api/trees/{slug}/ornaments/{oid}", headers=auth).status_code == 204
    assert client.get(f"/api/trees/{slug}").json()["ornaments"] == []
