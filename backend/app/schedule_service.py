"""Load lessons from the schedule site and filter them."""
from datetime import date, timedelta

from .schedule_fetcher import fetch_csv, parse_schedule_id
from .schedule_parser import Lesson, parse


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
    start = today or date.today()
    end = start + timedelta(days=days) if days is not None else None
    selected = [
        lesson
        for lesson in lessons
        if lesson.date >= start
        and (end is None or lesson.date < end)
        and (not group or group.lower() in lesson.group.lower())
    ]
    return sorted(selected, key=lambda lesson: (lesson.date, lesson.time_from))
