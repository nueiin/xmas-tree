def test_static_files_are_cached_at_edge(client):
    res = client.get("/static/led3d.js")
    assert res.status_code == 200
    assert "s-maxage=86400" in res.headers["cache-control"]


def test_pages_are_briefly_cached_but_api_and_admin_are_not(client, auth):
    slug = client.post("/api/trees", json={"title": "캐시 트리"}, headers=auth).json()["slug"]
    assert "s-maxage=60" in client.get(f"/t/{slug}").headers["cache-control"]
    assert "s-maxage=60" in client.get("/").headers["cache-control"]
    assert "cache-control" not in client.get("/admin").headers
    assert "cache-control" not in client.get(f"/api/trees/{slug}").headers
