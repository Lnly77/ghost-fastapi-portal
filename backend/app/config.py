"""Configuration loaded from environment variables when needed, making tests easier."""
import os


def db_path() -> str:
    return os.environ.get("DB_PATH", "data/app.db")


def cors_origins() -> list[str]:
    raw = os.environ.get("CORS_ORIGINS", "http://localhost:8080,http://127.0.0.1:8080")
    return [o.strip() for o in raw.split(",") if o.strip()]


def schedule_method() -> str:
    return os.environ.get("SCHEDULE_METHOD", "auto")


def _int_env(name: str, default: int, minimum: int) -> int:
    try:
        return max(minimum, int(os.environ.get(name, str(default))))
    except ValueError:
        return default


def refresh_minutes() -> int:
    """How long a downloaded schedule is considered fresh."""
    return _int_env("SCHEDULE_REFRESH_MINUTES", 60, 5)


def max_cached_schedules() -> int:
    return _int_env("SCHEDULE_CACHE_LIMIT", 100, 1)


def fetch_limit_per_hour() -> int:
    """New downloads one client address may start per hour."""
    return _int_env("FETCH_LIMIT_PER_HOUR", 10, 1)


def timezone_name() -> str:
    return os.environ.get("TIMEZONE", "Europe/Warsaw")
