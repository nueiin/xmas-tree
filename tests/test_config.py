import pytest

from app.core.config import Settings


@pytest.mark.parametrize(
    ("given", "expected"),
    [
        ("postgresql://u:p@host/db?sslmode=require", "postgresql+psycopg://u:p@host/db?sslmode=require"),
        ("postgresql+psycopg://u:p@host/db", "postgresql+psycopg://u:p@host/db"),
        ("sqlite:///./xmas.db", "sqlite:///./xmas.db"),
    ],
)
def test_database_url_uses_psycopg3(given, expected):
    assert Settings(_env_file=None, database_url=given, jwt_secret="x" * 40).database_url == expected


def test_production_db_requires_real_jwt_secret():
    import pytest
    from pydantic import ValidationError
    from app.core.config import Settings

    with pytest.raises(ValidationError):
        Settings(_env_file=None, database_url="postgresql://u:p@host/db", jwt_secret="change-me-in-production")
    with pytest.raises(ValidationError):
        Settings(_env_file=None, database_url="postgresql://u:p@host/db", jwt_secret="short")
    with pytest.raises(ValidationError):
        Settings(_env_file=None, database_url="postgresql://u:p@host/db", jwt_secret="change-me-to-a-random-string-of-32+-chars")
    ok = Settings(_env_file=None, database_url="postgresql://u:p@host/db", jwt_secret="x" * 40)
    assert ok.database_url.startswith("postgresql+psycopg://")
    # 로컬 SQLite는 기본값으로도 바로 실행된다
    assert Settings(_env_file=None).jwt_secret == "change-me-in-production"
