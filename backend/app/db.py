"""SQLite database layer using the standard library and parameterized queries."""
import sqlite3
from contextlib import closing
from datetime import datetime, timezone
from pathlib import Path

from . import config

SCHEMA = """
CREATE TABLE IF NOT EXISTS reports (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    group_name   TEXT NOT NULL,
    lesson_date  TEXT NOT NULL,
    subject      TEXT NOT NULL,
    message      TEXT NOT NULL,
    email        TEXT,
    created_at   TEXT NOT NULL
)
"""


def _connect(path: str | None = None) -> sqlite3.Connection:
    p = Path(path or config.db_path())
    p.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(p)
    conn.row_factory = sqlite3.Row
    return conn


def init_db(path: str | None = None) -> None:
    with closing(_connect(path)) as conn:
        conn.execute(SCHEMA)
        conn.commit()


def insert_report(data: dict, path: str | None = None) -> tuple[int, str]:
    created_at = datetime.now(timezone.utc).isoformat(timespec="seconds")
    with closing(_connect(path)) as conn:
        cur = conn.execute(
            "INSERT INTO reports (group_name, lesson_date, subject, message, email, created_at) "
            "VALUES (?, ?, ?, ?, ?, ?)",
            (
                data["group"],
                data["lesson_date"],
                data["subject"],
                data["message"],
                data.get("email"),
                created_at,
            ),
        )
        conn.commit()
        return cur.lastrowid, created_at


def count_reports(path: str | None = None) -> int:
    with closing(_connect(path)) as conn:
        return conn.execute("SELECT COUNT(*) FROM reports").fetchone()[0]


def list_reports(limit: int, offset: int, path: str | None = None) -> tuple[list[dict], int]:
    """Return a page of reports and the total count, newest first, without email addresses."""
    with closing(_connect(path)) as conn:
        total = conn.execute("SELECT COUNT(*) FROM reports").fetchone()[0]
        rows = conn.execute(
            "SELECT id, group_name, lesson_date, subject, message, created_at "
            "FROM reports ORDER BY id DESC LIMIT ? OFFSET ?",
            (limit, offset),
        ).fetchall()
    items = [
        {
            "id": r["id"],
            "group": r["group_name"],
            "lesson_date": r["lesson_date"],
            "subject": r["subject"],
            "message": r["message"],
            "created_at": r["created_at"],
        }
        for r in rows
    ]
    return items, total
