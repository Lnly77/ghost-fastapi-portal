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
    schedule_id  INTEGER NOT NULL,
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

LESSONS_INDEX = (
    "CREATE INDEX IF NOT EXISTS idx_lessons_schedule_date ON lessons (schedule_id, lesson_date)"
)

# one row per schedule that someone has requested
SCHEDULES_SCHEMA = """
CREATE TABLE IF NOT EXISTS schedules (
    schedule_id  INTEGER PRIMARY KEY,
    updated_at   TEXT,
    coverage     TEXT NOT NULL DEFAULT '',
    error        TEXT NOT NULL DEFAULT '',
    error_at     TEXT,
    last_access  TEXT NOT NULL
)
"""


def _connect(path: str | None = None) -> sqlite3.Connection:
    p = Path(path or config.db_path())
    p.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(p)
    conn.row_factory = sqlite3.Row
    return conn


def _drop_outdated_cache(conn: sqlite3.Connection) -> None:
    """The lessons table is only a cache, so an old layout is simply recreated."""
    columns = [row["name"] for row in conn.execute("PRAGMA table_info(lessons)")]
    if columns and "schedule_id" not in columns:
        conn.execute("DROP TABLE lessons")
        conn.execute("DROP TABLE IF EXISTS schedule_meta")


def init_db(path: str | None = None) -> None:
    with closing(_connect(path)) as conn:
        _drop_outdated_cache(conn)
        for statement in (SCHEMA, LESSONS_SCHEMA, LESSONS_INDEX, SCHEDULES_SCHEMA):
            conn.execute(statement)
        columns = [row["name"] for row in conn.execute("PRAGMA table_info(schedules)")]
        if "coverage" not in columns:
            conn.execute("ALTER TABLE schedules ADD COLUMN coverage TEXT NOT NULL DEFAULT ''")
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


def get_report(report_id: int, path: str | None = None) -> dict | None:
    """return one public report without its email address"""
    with closing(_connect(path)) as conn:
        row = conn.execute(
            "SELECT id, group_name, lesson_date, subject, message, created_at "
            "FROM reports WHERE id = ?",
            (report_id,),
        ).fetchone()
    if row is None:
        return None
    return {
        "id": row["id"],
        "group": row["group_name"],
        "lesson_date": row["lesson_date"],
        "subject": row["subject"],
        "message": row["message"],
        "created_at": row["created_at"],
    }


def list_reports(limit: int, offset: int, path: str | None = None) -> tuple[list[dict], int]:
    """return a page of reports and the total count, newest first, without email addresses"""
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


def replace_lessons(
    schedule_id: int,
    lessons: list[dict],
    now: str,
    path: str | None = None,
    coverage: str = "semester",
) -> None:
    """replace the cached lessons of one schedule and mark the download as successful"""
    rows = [
        (
            schedule_id,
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
            conn.execute("DELETE FROM lessons WHERE schedule_id = ?", (schedule_id,))
            conn.executemany(
                "INSERT INTO lessons (schedule_id, lesson_date, time_from, time_to, duration, "
                "group_name, subject, room, credit, notes) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                rows,
            )
            conn.execute(
                "INSERT INTO schedules (schedule_id, updated_at, coverage, error, error_at, last_access) "
                "VALUES (?, ?, ?, '', NULL, ?) "
                "ON CONFLICT(schedule_id) DO UPDATE SET updated_at = excluded.updated_at, "
                "coverage = excluded.coverage, error = '', error_at = NULL",
                (schedule_id, now, coverage, now),
            )


def record_schedule_error(schedule_id: int, message: str, now: str, path: str | None = None) -> None:
    """remember a failed download; cached lessons stay untouched"""
    with closing(_connect(path)) as conn:
        with conn:
            conn.execute(
                "INSERT INTO schedules (schedule_id, updated_at, error, error_at, last_access) "
                "VALUES (?, NULL, ?, ?, ?) "
                "ON CONFLICT(schedule_id) DO UPDATE SET error = excluded.error, error_at = excluded.error_at",
                (schedule_id, message, now, now),
            )


def touch_schedule(schedule_id: int, now: str, path: str | None = None) -> None:
    with closing(_connect(path)) as conn:
        with conn:
            conn.execute(
                "INSERT INTO schedules (schedule_id, updated_at, error, error_at, last_access) "
                "VALUES (?, NULL, '', NULL, ?) "
                "ON CONFLICT(schedule_id) DO UPDATE SET last_access = excluded.last_access",
                (schedule_id, now),
            )


def get_schedule_meta(schedule_id: int, path: str | None = None) -> dict | None:
    with closing(_connect(path)) as conn:
        row = conn.execute(
            "SELECT updated_at, coverage, error, error_at, last_access FROM schedules WHERE schedule_id = ?",
            (schedule_id,),
        ).fetchone()
    return dict(row) if row else None


def prune_schedules(max_count: int, path: str | None = None) -> None:
    """keep only the most recently used schedules"""
    with closing(_connect(path)) as conn:
        with conn:
            old = conn.execute(
                "SELECT schedule_id FROM schedules ORDER BY last_access DESC, schedule_id DESC "
                "LIMIT -1 OFFSET ?",
                (max_count,),
            ).fetchall()
            for row in old:
                conn.execute("DELETE FROM lessons WHERE schedule_id = ?", (row["schedule_id"],))
                conn.execute("DELETE FROM schedules WHERE schedule_id = ?", (row["schedule_id"],))


def query_lessons(
    schedule_id: int, start: str, end: str, group: str | None = None, path: str | None = None
) -> list[dict]:
    """Lessons of one schedule with start <= date < end (ISO dates), optionally by group substring."""
    sql = (
        "SELECT lesson_date, time_from, time_to, duration, group_name, subject, room, credit, notes "
        "FROM lessons WHERE schedule_id = ? AND lesson_date >= ? AND lesson_date < ?"
    )
    params: list = [schedule_id, start, end]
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


def count_lessons(schedule_id: int, path: str | None = None) -> int:
    with closing(_connect(path)) as conn:
        return conn.execute(
            "SELECT COUNT(*) FROM lessons WHERE schedule_id = ?", (schedule_id,)
        ).fetchone()[0]


def lesson_groups(schedule_id: int, path: str | None = None) -> list[str]:
    """Sorted unique group names (the group column may hold several, comma-separated)."""
    with closing(_connect(path)) as conn:
        rows = conn.execute(
            "SELECT DISTINCT group_name FROM lessons WHERE schedule_id = ?", (schedule_id,)
        ).fetchall()
    names = {part.strip() for r in rows for part in r["group_name"].split(",") if part.strip()}
    return sorted(names)
