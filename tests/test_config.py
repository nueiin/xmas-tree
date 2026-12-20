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
    assert Settings(database_url=given).database_url == expected
