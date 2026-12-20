import os
from datetime import datetime, timezone

# 개발자의 .env(실제 카카오 키 등)가 테스트에 섞이지 않게, 앱을 불러오기 전에 덮어쓴다.
# 환경 변수가 .env 파일보다 우선한다.
os.environ["KAKAO_REST_API_KEY"] = ""
os.environ["KAKAO_CLIENT_SECRET"] = ""
os.environ.pop("REDIS_URL", None)

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app import db as db_module
from app.core import ratelimit
from app.core.clock import get_now
from app.db import Base, get_db
from app.main import app


class FakeClock:
    """테스트에서 '지금'을 자유롭게 바꾸기 위한 시계."""

    def __init__(self) -> None:
        self.now = datetime(2026, 12, 20, 12, 0, tzinfo=timezone.utc)

    def __call__(self) -> datetime:
        return self.now


@pytest.fixture
def clock():
    return FakeClock()


@pytest.fixture
def client(clock, monkeypatch):
    engine = create_engine(
        "sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool
    )
    Base.metadata.create_all(engine)
    TestSession = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)

    def override_db():
        with TestSession() as session:
            yield session

    # WebSocket 라우터는 SessionLocal을 직접 쓰므로 함께 바꿔 끼운다
    monkeypatch.setattr("app.routers.ws.SessionLocal", TestSession)
    monkeypatch.setattr(db_module, "SessionLocal", TestSession)
    monkeypatch.setattr(ratelimit, "_limiter", ratelimit.MemoryRateLimiter())

    app.dependency_overrides[get_db] = override_db
    app.dependency_overrides[get_now] = clock
    with TestClient(app) as c:
        yield c
    app.dependency_overrides.clear()


def signup_and_login(client, email="santa@northpole.com", nickname="산타"):
    client.post("/api/auth/signup", json={"email": email, "password": "rudolph123", "nickname": nickname})
    res = client.post("/api/auth/login", data={"username": email, "password": "rudolph123"})
    return {"Authorization": f"Bearer {res.json()['access_token']}"}


@pytest.fixture
def auth(client):
    return signup_and_login(client)


@pytest.fixture
def tree(client, auth):
    return client.post("/api/trees", json={"title": "산타의 트리"}, headers=auth).json()


ORNAMENT = {"kind": "ball", "height": 0.4, "angle": 30, "author_name": "루돌프", "message": "메리 크리스마스!"}
