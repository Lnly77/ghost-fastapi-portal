"""Configuration loaded from environment variables when needed for convenient testing."""
import os


def db_path() -> str:
    return os.environ.get("DB_PATH", "data/app.db")


def cors_origins() -> list[str]:
    raw = os.environ.get("CORS_ORIGINS", "http://localhost:8080,http://127.0.0.1:8080")
    return [o.strip() for o in raw.split(",") if o.strip()]
