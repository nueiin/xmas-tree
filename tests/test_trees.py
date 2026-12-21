from datetime import datetime, timezone

from app.core.clock import next_unlock_at
from tests.conftest import ORNAMENT, signup_and_login


def test_create_tree_sets_unlock_to_christmas_kst(client, auth):
    res = client.post("/api/trees", json={"title": "  우리 트리  "}, headers=auth)
    assert res.status_code == 201
    body = res.json()
    assert body["title"] == "우리 트리"
    # 2026-12-25 00:00 KST == 2026-12-24 15:00 UTC
    assert body["unlock_at"] == "2026-12-24T15:00:00+00:00"


def test_next_unlock_rolls_over_after_christmas():
    after = datetime(2026, 12, 26, 1, 0, tzinfo=timezone.utc)
    assert next_unlock_at(after) == datetime(2027, 12, 24, 15, 0, tzinfo=timezone.utc)
    on_the_day = datetime(2026, 12, 25, 3, 0, tzinfo=timezone.utc)  # 12/25 12:00 KST
    assert next_unlock_at(on_the_day) == datetime(2026, 12, 24, 15, 0, tzinfo=timezone.utc)


def test_create_tree_requires_login(client):
    assert client.post("/api/trees", json={"title": "x"}).status_code == 401


def test_invalid_theme_rejected(client, auth):
    assert client.post("/api/trees", json={"title": "x", "theme": "neon"}, headers=auth).status_code == 422


def test_public_tree_hides_messages(client, tree):
    client.post(f"/api/trees/{tree['slug']}/ornaments", json=ORNAMENT)
    res = client.get(f"/api/trees/{tree['slug']}")
    assert res.status_code == 200
    body = res.json()
    assert body["owner_nickname"] == "산타"
    assert body["ornament_count"] == 1
    assert body["is_unlocked"] is False
    assert body["seconds_until_unlock"] == 4 * 24 * 3600 + 3 * 3600  # 12/20 12:00 → 12/24 15:00 UTC
    assert "message" not in body["ornaments"][0]


def test_my_trees_lists_counts(client, auth, tree):
    client.post(f"/api/trees/{tree['slug']}/ornaments", json=ORNAMENT)
    trees = client.get("/api/trees/me", headers=auth).json()
    assert [(t["title"], t["ornament_count"]) for t in trees] == [("산타의 트리", 1)]


def test_one_tree_per_user(client, auth, tree):
    res = client.post("/api/trees", json={"title": "두 번째"}, headers=auth)
    assert res.status_code == 409
    assert res.json()["detail"] == "트리는 한 사람당 하나만 만들 수 있어요"
    # 지우면 다시 만들 수 있다
    assert client.delete(f"/api/trees/{tree['slug']}", headers=auth).status_code == 204
    assert client.post("/api/trees", json={"title": "새 트리"}, headers=auth).status_code == 201


def test_only_owner_can_update_or_delete(client, tree):
    other = signup_and_login(client, "grinch@cave.com", "그린치")
    slug = tree["slug"]
    assert client.patch(f"/api/trees/{slug}", json={"title": "훔친 트리"}, headers=other).status_code == 403
    assert client.delete(f"/api/trees/{slug}", headers=other).status_code == 403


def test_owner_update_and_delete(client, auth, tree):
    slug = tree["slug"]
    res = client.patch(f"/api/trees/{slug}", json={"theme": "rainbow"}, headers=auth)
    assert res.json()["theme"] == "rainbow" and res.json()["title"] == "산타의 트리"
    assert client.delete(f"/api/trees/{slug}", headers=auth).status_code == 204
    assert client.get(f"/api/trees/{slug}").status_code == 404


def test_tree_carol_choice(client, auth):
    res = client.post("/api/trees", json={"title": "캐롤 트리"}, headers=auth)
    assert res.status_code == 201 and res.json()["carol"] == "jingle"
    slug = res.json()["slug"]
    other = signup_and_login(client, "elf@northpole.com", "요정")
    res = client.post("/api/trees", json={"title": "고요", "carol": "silent"}, headers=other)
    assert res.json()["carol"] == "silent"
    res = client.patch(f"/api/trees/{slug}", json={"carol": "wish"}, headers=auth)
    assert res.status_code == 200 and res.json()["carol"] == "wish"
    assert client.get(f"/api/trees/{slug}").json()["carol"] == "wish"
    res = client.patch(f"/api/trees/{slug}", json={"carol": "rock"}, headers=auth)
    assert res.status_code == 422


def test_tree_page_has_link_preview_tags(client, auth):
    slug = client.post("/api/trees", json={"title": '<b>"우리" 트리</b>'}, headers=auth).json()["slug"]
    html = client.get(f"/t/{slug}", headers={"x-forwarded-proto": "https"}).text
    assert 'property="og:title" content="산타님의 크리스마스 트리 🎄 &lt;b&gt;&quot;우리&quot; 트리&lt;/b&gt;"' in html
    assert 'property="og:image" content="https://testserver/static/og.png"' in html
    assert "<b>" not in html.split("</head>")[0]
    # 없는 트리와 홈도 기본 미리보기로 열린다
    assert 'property="og:title" content="오너먼트 트리"' in client.get("/t/nope").text
    assert 'property="og:image"' in client.get("/").text
    assert client.get("/static/og.png").status_code == 200
