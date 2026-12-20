from functools import lru_cache
from zoneinfo import ZoneInfo

from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """환경 변수(.env)로 덮어쓸 수 있는 앱 설정."""

    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    app_name: str = "Ornament Tree API"
    database_url: str = "sqlite:///./xmas.db"
    redis_url: str | None = None  # 설정하면 Redis 기반 rate limit 사용

    jwt_secret: str = "change-me-in-production"
    jwt_algorithm: str = "HS256"
    access_token_expire_minutes: int = 60 * 24

    # 메시지가 공개되는 시점 (해당 타임존의 12월 25일 0시)
    unlock_timezone: str = "Asia/Seoul"
    unlock_month: int = 12
    unlock_day: int = 25

    # 카카오 로그인 (developers.kakao.com 앱 설정 값). 비어 있으면 카카오 로그인을 끈다
    kakao_rest_api_key: str | None = None
    kakao_client_secret: str | None = None
    kakao_redirect_uri: str = "http://localhost:8000/api/auth/kakao/callback"

    max_ornaments_per_tree: int = 100
    ornament_rate_limit: int = 5  # 윈도우당 허용 횟수
    ornament_rate_window_seconds: int = 60

    @field_validator("database_url")
    @classmethod
    def use_psycopg3(cls, url: str) -> str:
        """Neon 등이 주는 postgresql:// 주소를 설치된 psycopg 3 드라이버로 연결한다."""
        if url.startswith("postgresql://"):
            return url.replace("postgresql://", "postgresql+psycopg://", 1)
        return url

    @property
    def kakao_enabled(self) -> bool:
        return bool(self.kakao_rest_api_key)

    @property
    def tz(self) -> ZoneInfo:
        return ZoneInfo(self.unlock_timezone)


@lru_cache
def get_settings() -> Settings:
    return Settings()
