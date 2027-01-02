"""load schedules from the university site, cache them in SQLite and serve them"""
import logging
import threading
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta, timezone
from zoneinfo import ZoneInfo

from . import config, db
from .ratelimit import RateLimiter
from .schedule_fetcher import FetchError, fetch_csv, parse_schedule_id
from .schedule_parser import Lesson, parse

log = logging.getLogger(__name__)

MAX_SCHEDULE_ID = 2**31 - 1
FULL_SCHEDULE_PERIOD = "semester"
RETRY_COOLDOWN = timedelta(minutes=5)   # pause before downloading a failed schedule again
FORCE_MIN_AGE = timedelta(minutes=5)    # a manual refresh needs data at least this old

fetch_limiter = RateLimiter(3600)
_executor = ThreadPoolExecutor(max_workers=1)   # one download at a time: the browser is heavy
_inflight: set[int] = set()
_lock = threading.Lock()


class RateLimited(Exception):
    """the client started too many new downloads"""


def local_today() -> date:
    return datetime.now(ZoneInfo(config.timezone_name())).date()


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _iso(moment: datetime) -> str:
    return moment.isoformat(timespec="seconds")


def load_schedule(schedule: str | int, period: str = "semester", method: str = "auto") -> list[Lesson]:
    """download and parse a schedule given a link or a numeric id"""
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
    """lessons from today for the next `days` days (None = no date limit), optionally by group"""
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


def refresh_schedule(schedule_id: int, period: str = FULL_SCHEDULE_PERIOD, method: str = "auto") -> int:
    """download one schedule and replace its cached lessons. Returns the lesson count"""
    lessons = load_schedule(schedule_id, period, method)
    if not lessons:
        raise FetchError("No lessons found in the downloaded schedule")
    db.replace_lessons(schedule_id, [lesson.to_dict() for lesson in lessons], _iso(_now()), coverage=period)
    return len(lessons)


def run_refresh(schedule_id: int) -> bool:
    """refresh one schedule. On failure keep the old data and record the error"""
    try:
        count = refresh_schedule(schedule_id, FULL_SCHEDULE_PERIOD, config.schedule_method())
    except Exception as exc:  # noqa: BLE001  a failed download must never crash the worker
        log.warning("schedule %s refresh failed: %s", schedule_id, exc)
        db.record_schedule_error(schedule_id, str(exc)[:300], _iso(_now()))
        db.prune_schedules(config.max_cached_schedules())
        return False
    log.info("schedule %s refreshed: %d lessons", schedule_id, count)
    db.prune_schedules(config.max_cached_schedules())
    return True


def _worker(schedule_id: int) -> None:
    try:
        run_refresh(schedule_id)
    finally:
        with _lock:
            _inflight.discard(schedule_id)


def is_refreshing(schedule_id: int) -> bool:
    with _lock:
        return schedule_id in _inflight


def request_refresh(schedule_id: int) -> bool:
    """queue a background download unless this schedule is already queued. True if queued"""
    with _lock:
        if schedule_id in _inflight:
            return False
        _inflight.add(schedule_id)
    _executor.submit(_worker, schedule_id)
    return True


def needs_refresh(schedule_id: int, now: datetime | None = None, force: bool = False) -> bool:
    """true when the schedule was never downloaded or is stale (and not in a failure cooldown).
    A manual refresh (force) only needs the data to be a few minutes old"""
    meta = db.get_schedule_meta(schedule_id)
    if meta is None:
        return True
    now = now or _now()
    if meta["error_at"] and now - datetime.fromisoformat(meta["error_at"]) < RETRY_COOLDOWN:
        return False
    if meta.get("coverage") != FULL_SCHEDULE_PERIOD:
        return True
    if meta["updated_at"] is None:
        return True
    age = now - datetime.fromisoformat(meta["updated_at"])
    return age >= (FORCE_MIN_AGE if force else timedelta(minutes=config.refresh_minutes()))


def prepare_request(schedule_id: int, client: str, force: bool = False) -> None:
    """start a background download if needed. Raises RateLimited if the client may not start one"""
    if not needs_refresh(schedule_id, force=force) or is_refreshing(schedule_id):
        return
    if fetch_limiter.allow(client, config.fetch_limit_per_hour()):
        request_refresh(schedule_id)
    elif db.count_lessons(schedule_id) == 0:
        raise RateLimited()   # nothing cached to show instead


def read_schedule(schedule_id: int, group: str | None, days: int, past_days: int = 0) -> dict:
    """cached lessons from `past_days` ago to `days` ahead plus the cache status"""
    db.touch_schedule(schedule_id, _iso(_now()))
    meta = db.get_schedule_meta(schedule_id) or {}
    today = local_today()
    items = db.query_lessons(
        schedule_id, (today - timedelta(days=past_days)).isoformat(), (today + timedelta(days=days)).isoformat(), group
    )
    error = meta.get("error") or None
    if db.count_lessons(schedule_id) > 0:
        status = "ready"
    elif error and not is_refreshing(schedule_id):
        status = "error"
    else:
        status = "loading"
    return {
        "schedule_id": schedule_id,
        "items": items,
        "groups": db.lesson_groups(schedule_id),
        "updated_at": meta.get("updated_at"),
        "status": status,
        "refreshing": is_refreshing(schedule_id),
        "error": error,
    }
