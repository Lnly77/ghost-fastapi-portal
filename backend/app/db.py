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

LESSONS_SCHEMA = """
CREATE TABLE IF NOT EXISTS lessons (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    lesson_date  TEXT NOT NULL,
    time_from    TEXT NOT NULL,
    time_to      TEXT NOT NULL,
    duration     TEXT NOT NULL DEFAULT '',
    group_name   TEXT NOT NULL DEFAULT '',
    subject      TEXT NOT NULL,
    room         TEXT NOT NULL DEFAULT '',
    credit       TEXT NOT NULL DEFAULT '',
    notes        TEXT NOT NULL DEFAULT ''
)
"""

META_SCHEMA = """
CREATE TABLE IF NOT EXISTS schedule_meta (
    key    TEXT PRIMARY KEY,
    value  TEXT NOT NULL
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
        for statement in (SCHEMA, LESSONS_SCHEMA, META_SCHEMA):
            conn.execute(statement)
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


def replace_lessons(lessons: list[dict], path: str | None = None) -> None:
    """Replace all cached lessons in a single transaction."""
    rows = [
        (
            item["date"],
            item["time_from"],
            item["time_to"],
            item.get("duration", ""),
            item.get("group", ""),
            item["subject"],
            item.get("room", ""),
            item.get("credit", ""),
            item.get("notes", ""),
        )
        for item in lessons
    ]
    with closing(_connect(path)) as conn:
        with conn:  # Commits on success, rolls back on error.
            conn.execute("DELETE FROM lessons")
            conn.executemany(
                "INSERT INTO lessons (lesson_date, time_from, time_to, duration, group_name, "
                "subject, room, credit, notes) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
                rows,
            )


def query_lessons(start: str, end: str, group: str | None = None, path: str | None = None) -> list[dict]:
    """Lessons with start <= date < end (ISO dates), optionally by group substring."""
    sql = (
        "SELECT lesson_date, time_from, time_to, duration, group_name, subject, room, credit, notes "
        "FROM lessons WHERE lesson_date >= ? AND lesson_date < ?"
    )
    params: list[str] = [start, end]
    if group:
        sql += " AND instr(lower(group_name), lower(?)) > 0"
        params.append(group)
    sql += " ORDER BY lesson_date, time_from, id"
    with closing(_connect(path)) as conn:
        rows = conn.execute(sql, params).fetchall()
    return [
        {
            "date": r["lesson_date"],
            "time_from": r["time_from"],
            "time_to": r["time_to"],
            "duration": r["duration"],
            "group": r["group_name"],
            "subject": r["subject"],
            "room": r["room"],
            "credit": r["credit"],
            "notes": r["notes"],
        }
        for r in rows
    ]


def count_lessons(path: str | None = None) -> int:
    with closing(_connect(path)) as conn:
        return conn.execute("SELECT COUNT(*) FROM lessons").fetchone()[0]


def lesson_groups(path: str | None = None) -> list[str]:
    """Sorted unique group names (the group column may hold several, comma-separated)."""
    with closing(_connect(path)) as conn:
        rows = conn.execute("SELECT DISTINCT group_name FROM lessons").fetchall()
    names = {part.strip() for r in rows for part in r["group_name"].split(",") if part.strip()}
    return sorted(names)


def set_meta(key: str, value: str, path: str | None = None) -> None:
    with closing(_connect(path)) as conn:
        conn.execute(
            "INSERT INTO schedule_meta (key, value) VALUES (?, ?) "
            "ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            (key, value),
        )
        conn.commit()


def get_meta(key: str, path: str | None = None) -> str | None:
    with closing(_connect(path)) as conn:
        row = conn.execute("SELECT value FROM schedule_meta WHERE key = ?", (key,)).fetchone()
    return row["value"] if row else None
