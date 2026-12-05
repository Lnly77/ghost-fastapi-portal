"""Configuration loaded from environment variables when needed, making tests easier."""
import os


def db_path() -> str:
    return os.environ.get("DB_PATH", "data/app.db")


def cors_origins() -> list[str]:
    raw = os.environ.get("CORS_ORIGINS", "http://localhost:8080,http://127.0.0.1:8080")
    return [o.strip() for o in raw.split(",") if o.strip()]


def schedule_source() -> str:
    """Schedule link or numeric id on harmonogramy.ideis.pl (empty = not configured)."""
    return os.environ.get("SCHEDULE_SOURCE", "").strip()


def schedule_method() -> str:
    return os.environ.get("SCHEDULE_METHOD", "auto")


def refresh_minutes() -> int:
    try:
        return max(5, int(os.environ.get("SCHEDULE_REFRESH_MINUTES", "60")))
    except ValueError:
        return 60


def timezone_name() -> str:
    return os.environ.get("TIMEZONE", "Europe/Warsaw")
