"""고정 윈도우 방식의 간단한 rate limiter.

REDIS_URL이 있으면 Redis(INCR + EXPIRE)를, 없으면 프로세스 메모리를 쓴다.
여러 인스턴스로 스케일 아웃할 때는 Redis 백엔드를 써야 제한이 공유된다.
"""

import time
from threading import Lock
from typing import Protocol

from app.core.config import get_settings


class RateLimiter(Protocol):
    def hit(self, key: str, limit: int, window: int) -> bool:
        """요청 1회를 기록하고, 허용되면 True를 반환."""


class MemoryRateLimiter:
    def __init__(self) -> None:
        self._buckets: dict[str, tuple[int, float]] = {}
        self._lock = Lock()

    def hit(self, key: str, limit: int, window: int) -> bool:
        now = time.monotonic()
        with self._lock:
            count, reset_at = self._buckets.get(key, (0, now + window))
            if now >= reset_at:
                count, reset_at = 0, now + window
            count += 1
            self._buckets[key] = (count, reset_at)
            return count <= limit

    def reset(self) -> None:
        with self._lock:
            self._buckets.clear()


class RedisRateLimiter:
    def __init__(self, url: str) -> None:
        import redis

        self._redis = redis.Redis.from_url(url)

    def hit(self, key: str, limit: int, window: int) -> bool:
        redis_key = f"rl:{key}"
        pipe = self._redis.pipeline()
        pipe.incr(redis_key)
        pipe.expire(redis_key, window, nx=True)
        count, _ = pipe.execute()
        return int(count) <= limit


_limiter: RateLimiter | None = None


def get_rate_limiter() -> RateLimiter:
    global _limiter
    if _limiter is None:
        url = get_settings().redis_url
        _limiter = RedisRateLimiter(url) if url else MemoryRateLimiter()
    return _limiter
