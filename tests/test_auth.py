from tests.conftest import signup_and_login


def test_signup_and_me(client):
    res = client.post(
        "/api/auth/signup",
        json={"email": "Elf@NorthPole.com", "password": "cookies123", "nickname": "  요정 "},
    )
    assert res.status_code == 201
    body = res.json()
    assert body["email"] == "elf@northpole.com"
    assert body["nickname"] == "요정"
    assert "password" not in body and "password_hash" not in body
    assert body["login_type"] == "email"


def test_duplicate_email_rejected(client):
    signup_and_login(client)
    res = client.post(
        "/api/auth/signup",
        json={"email": "santa@northpole.com", "password": "another123", "nickname": "가짜산타"},
    )
    assert res.status_code == 409


def test_short_password_rejected(client):
    res = client.post("/api/auth/signup", json={"email": "a@b.com", "password": "123", "nickname": "a"})
    assert res.status_code == 422


def test_wrong_password(client):
    signup_and_login(client)
    res = client.post("/api/auth/login", data={"username": "santa@northpole.com", "password": "wrongpass"})
    assert res.status_code == 401


def test_me_requires_valid_token(client, auth):
    assert client.get("/api/auth/me", headers=auth).json()["nickname"] == "산타"
    assert client.get("/api/auth/me").status_code == 401
    assert client.get("/api/auth/me", headers={"Authorization": "Bearer nope"}).status_code == 401


def test_login_is_rate_limited(client):
    from app.core.config import get_settings

    limit = get_settings().login_rate_limit
    for _ in range(limit):
        res = client.post("/api/auth/login", data={"username": "nobody@x.com", "password": "wrongpass"})
        assert res.status_code == 401
    res = client.post("/api/auth/login", data={"username": "nobody@x.com", "password": "wrongpass"})
    assert res.status_code == 429
