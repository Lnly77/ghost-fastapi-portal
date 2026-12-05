"""Load lessons from the schedule site and filter them."""
import logging
from datetime import date, datetime, timedelta, timezone
from zoneinfo import ZoneInfo

from . import config, db
from .schedule_fetcher import FetchError, fetch_csv, parse_schedule_id
from .schedule_parser import Lesson, parse

log = logging.getLogger(__name__)


def local_today() -> date:
    return datetime.now(ZoneInfo(config.timezone_name())).date()


def load_schedule(schedule: str | int, period: str = "semester", method: str = "auto") -> list[Lesson]:
    """Download and parse a schedule given a link or a numeric id."""
    schedule_id = schedule if isinstance(schedule, int) else parse_schedule_id(schedule)
    if schedule_id is None:
        raise ValueError("No schedule id found in the input")
    return parse(fetch_csv(schedule_id, period, method))


def upcoming(
    lessons: list[Lesson],
    days: int | None = 14,
    today: date | None = None,
    group: str | None = None,
) -> list[Lesson]:
    """Lessons from today for the next `days` days (None = no date limit), optionally by group."""
    start = today or local_today()
    end = start + timedelta(days=days) if days is not None else None
    selected = [
        lesson
        for lesson in lessons
        if lesson.date >= start
        and (end is None or lesson.date < end)
        and (not group or group.lower() in lesson.group.lower())
    ]
    return sorted(selected, key=lambda lesson: (lesson.date, lesson.time_from))


def refresh_schedule(source: str | int, period: str = "semester", method: str = "auto") -> int:
    """Download the schedule and replace the cached lessons. Returns the lesson count."""
    lessons = load_schedule(source, period, method)
    if not lessons:
        raise FetchError("No lessons found in the downloaded schedule")
    db.replace_lessons([lesson.to_dict() for lesson in lessons])
    db.set_meta("updated_at", datetime.now(timezone.utc).isoformat(timespec="seconds"))
    db.set_meta("error", "")
    return len(lessons)


def refresh_once() -> bool:
    """Refresh from the configured source. On failure keep the old data and store the error."""
    source = config.schedule_source()
    if not source:
        db.set_meta("error", "SCHEDULE_SOURCE is not configured")
        return False
    try:
        count = refresh_schedule(source, "semester", config.schedule_method())
    except Exception as exc:  # noqa: BLE001  Any failure must not stop the refresh loop.
        log.warning("schedule refresh failed: %s", exc)
        db.set_meta("error", str(exc)[:300])
        return False
    log.info("schedule refreshed: %d lessons", count)
    return True


def read_schedule(group: str | None, days: int) -> dict:
    """Cached lessons for the next `days` days plus the cache status."""
    start = local_today()
    items = db.query_lessons(start.isoformat(), (start + timedelta(days=days)).isoformat(), group)
    error = db.get_meta("error") or None
    if db.count_lessons() > 0:
        status = "ready"
    else:
        status = "error" if error else "loading"
    return {
        "items": items,
        "groups": db.lesson_groups(),
        "updated_at": db.get_meta("updated_at"),
        "status": status,
        "error": error,
    }
