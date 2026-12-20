"""시간 관련 로직. 테스트에서 현재 시각을 바꿔 끼울 수 있도록 의존성으로 분리했다."""

from datetime import datetime, timezone

from app.core.config import get_settings


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


def get_now() -> datetime:
    """FastAPI 의존성: 현재 UTC 시각. 테스트에서 dependency_overrides로 교체한다."""
    return utcnow()


def as_utc(dt: datetime) -> datetime:
    """SQLite처럼 tz 정보를 버리는 DB에서 읽은 값을 UTC aware로 맞춘다."""
    return dt.replace(tzinfo=timezone.utc) if dt.tzinfo is None else dt.astimezone(timezone.utc)


def next_unlock_at(now: datetime) -> datetime:
    """now 기준으로 다가오는(또는 오늘인) 크리스마스 0시를 UTC로 반환."""
    s = get_settings()
    local_now = as_utc(now).astimezone(s.tz)
    candidate = datetime(local_now.year, s.unlock_month, s.unlock_day, tzinfo=s.tz)
    # 크리스마스 당일이 지난 뒤(12/26~)에 만든 트리는 내년 크리스마스에 열린다
    if local_now.date() > candidate.date():
        candidate = candidate.replace(year=candidate.year + 1)
    return candidate.astimezone(timezone.utc)
