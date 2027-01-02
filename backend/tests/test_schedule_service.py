from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import patch

import pytest

from app import db
from app import schedule_fetcher
from app import schedule_service as service
from app.schedule_parser import decode_bytes, parse

SAMPLE = Path(__file__).parent / "data" / "sample_schedule.csv"


@pytest.fixture()
def lessons():
    return parse(decode_bytes(SAMPLE.read_bytes()))


def test_upcoming_window(lessons):
    assert len(service.upcoming(lessons, days=1, today=date(2026, 11, 9))) == 2
    assert len(service.upcoming(lessons, days=2, today=date(2026, 11, 9))) == 3
    assert len(service.upcoming(lessons, days=None, today=date(2026, 11, 10))) == 1


def test_upcoming_group_filter_and_order(lessons):
    result = service.upcoming(lessons, days=2, today=date(2026, 11, 9), group="cw2s")
    assert [lesson.subject for lesson in result] == ["Programowanie obiektowe – wykład", "Bazy danych"]


def test_load_schedule_parses_downloaded_csv():
    csv_text = decode_bytes(SAMPLE.read_bytes())
    with patch.object(service, "fetch_csv", return_value=csv_text) as fetch:
        lessons = service.load_schedule("https://harmonogramy.ideis.pl/Plany/PlanyTokow/55")
    fetch.assert_called_once_with(55, "semester", "auto")
    assert len(lessons) == 3


def test_load_schedule_rejects_input_without_id():
    with pytest.raises(ValueError):
        service.load_schedule("nothing")


@pytest.fixture()
def cache(tmp_path, monkeypatch):
    """empty SQLite cache, no queued downloads, a fresh rate limiter"""
    monkeypatch.setenv("DB_PATH", str(tmp_path / "svc.db"))
    for name in ("SCHEDULE_REFRESH_MINUTES", "FETCH_LIMIT_PER_HOUR"):
        monkeypatch.delenv(name, raising=False)
    db.init_db()
    service.fetch_limiter.reset()
    service._inflight.clear()


def _stamp(moment: datetime) -> str:
    return moment.isoformat(timespec="seconds")


def _cached(offset_days: int, time_from: str, group: str) -> dict:
    day = service.local_today() + timedelta(days=offset_days)
    return {"date": day.isoformat(), "time_from": time_from, "time_to": "23:59", "group": group, "subject": "S"}


def _seed(schedule_id: int, lessons: list[dict], when: datetime | None = None) -> None:
    db.replace_lessons(schedule_id, lessons, _stamp(when or datetime.now(timezone.utc)))


def test_refresh_schedule_stores_lessons(cache, lessons):
    with patch.object(service, "load_schedule", return_value=lessons):
        assert service.refresh_schedule(5) == 3
    assert db.count_lessons(5) == 3
    assert db.get_schedule_meta(5)["updated_at"]
    assert db.get_schedule_meta(5)["coverage"] == "semester"


def test_run_refresh_always_downloads_the_full_semester(cache):
    with patch.object(service, "refresh_schedule", return_value=3) as refresh:
        assert service.run_refresh(5)
    refresh.assert_called_once_with(5, service.FULL_SCHEDULE_PERIOD, "auto")


def test_refresh_without_lessons_is_an_error(cache):
    with patch.object(service, "load_schedule", return_value=[]), pytest.raises(schedule_fetcher.FetchError):
        service.refresh_schedule(5)


def test_failed_refresh_keeps_old_data_and_records_error(cache):
    _seed(5, [_cached(1, "08:00", "A")])
    with patch.object(service, "load_schedule", side_effect=schedule_fetcher.FetchError("site down")):
        assert service.run_refresh(5) is False
    assert db.count_lessons(5) == 1
    assert db.get_schedule_meta(5)["error"] == "site down"


def test_needs_refresh_rules(cache):
    base = datetime(2026, 12, 5, 10, 0, tzinfo=timezone.utc)
    assert service.needs_refresh(5, now=base)                                   # never downloaded
    _seed(5, [_cached(1, "08:00", "A")], base)
    assert not service.needs_refresh(5, now=base + timedelta(minutes=30))       # still fresh
    assert service.needs_refresh(5, now=base + timedelta(minutes=61))           # stale
    db.record_schedule_error(5, "x", _stamp(base + timedelta(minutes=70)))
    assert not service.needs_refresh(5, now=base + timedelta(minutes=72))       # failure cooldown
    assert service.needs_refresh(5, now=base + timedelta(minutes=76))           # cooldown is over


def test_needs_refresh_legacy_partial_cache(cache):
    base = datetime(2026, 12, 5, 10, 0, tzinfo=timezone.utc)
    db.replace_lessons(5, [_cached(1, "08:00", "A")], _stamp(base), coverage="today")
    assert service.needs_refresh(5, now=base + timedelta(minutes=1))


def test_request_refresh_is_deduplicated(cache):
    class FakeExecutor:
        def __init__(self):
            self.jobs = []

        def submit(self, fn, *args):
            self.jobs.append((fn, args))

    fake = FakeExecutor()
    with patch.object(service, "_executor", fake):
        assert service.request_refresh(1) is True
        assert service.request_refresh(1) is False
        assert service.is_refreshing(1)
    assert len(fake.jobs) == 1


def test_prepare_request_starts_download_for_new_schedule(cache):
    with patch.object(service, "request_refresh") as start:
        service.prepare_request(1, "ip")
    start.assert_called_once_with(1)


def test_prepare_request_skips_fresh_schedule(cache):
    _seed(1, [_cached(1, "08:00", "A")])
    with patch.object(service, "request_refresh") as start:
        service.prepare_request(1, "ip")
    start.assert_not_called()


def test_prepare_request_rate_limit(cache, monkeypatch):
    monkeypatch.setenv("FETCH_LIMIT_PER_HOUR", "1")
    old = datetime.now(timezone.utc) - timedelta(hours=3)
    _seed(3, [_cached(1, "08:00", "A")], old)                    # stale but cached
    with patch.object(service, "request_refresh") as start:
        service.prepare_request(1, "ip")                         # uses up the only download
        with pytest.raises(service.RateLimited):
            service.prepare_request(2, "ip")                     # nothing cached to show instead
        service.prepare_request(3, "ip")                         # stale data is served, no error
    start.assert_called_once_with(1)


def test_read_schedule_status(cache):
    assert service.read_schedule(5, None, 14)["status"] == "loading"           # nothing yet
    db.record_schedule_error(5, "boom", _stamp(datetime.now(timezone.utc)))
    assert service.read_schedule(5, None, 14)["status"] == "error"
    service._inflight.add(5)                                                   # a retry is running
    assert service.read_schedule(5, None, 14)["status"] == "loading"
    service._inflight.discard(5)
    _seed(5, [_cached(1, "08:00", "A")])
    db.record_schedule_error(5, "boom", _stamp(datetime.now(timezone.utc)))
    result = service.read_schedule(5, None, 14)
    assert result["status"] == "ready" and result["error"] == "boom"           # old data is still served


def test_read_schedule_window_group_and_isolation(cache):
    _seed(5, [_cached(-1, "08:00", "A"), _cached(0, "09:00", "A"), _cached(13, "10:00", "B"), _cached(14, "11:00", "A")])
    _seed(6, [_cached(1, "12:00", "Z")])
    result = service.read_schedule(5, None, 14)
    assert result["schedule_id"] == 5
    assert [item["time_from"] for item in result["items"]] == ["09:00", "10:00"]
    assert result["groups"] == ["A", "B"]
    assert [item["group"] for item in service.read_schedule(5, "b", 14)["items"]] == ["B"]
    assert [item["group"] for item in service.read_schedule(6, None, 14)["items"]] == ["Z"]


def test_needs_refresh_force_uses_a_short_age_limit(cache):
    base = datetime(2026, 12, 5, 10, 0, tzinfo=timezone.utc)
    _seed(5, [_cached(1, "08:00", "A")], base)
    assert not service.needs_refresh(5, now=base + timedelta(minutes=3), force=True)    # too fresh even for a manual refresh
    assert service.needs_refresh(5, now=base + timedelta(minutes=6), force=True)
    assert not service.needs_refresh(5, now=base + timedelta(minutes=6))                # a normal request still waits for the full hour


def test_prepare_request_force_starts_a_download(cache):
    old = datetime.now(timezone.utc) - timedelta(minutes=10)
    _seed(1, [_cached(1, "08:00", "A")], old)
    with patch.object(service, "request_refresh") as start:
        service.prepare_request(1, "ip")
        start.assert_not_called()
        service.prepare_request(1, "ip", force=True)
    start.assert_called_once_with(1)


def test_read_schedule_past_days_and_refreshing_flag(cache):
    _seed(5, [_cached(-3, "08:00", "A"), _cached(-20, "09:00", "A"), _cached(2, "10:00", "A")])
    assert [item["time_from"] for item in service.read_schedule(5, None, 14)["items"]] == ["10:00"]
    result = service.read_schedule(5, None, 14, past_days=7)
    assert [item["time_from"] for item in result["items"]] == ["08:00", "10:00"]
    assert result["refreshing"] is False
    service._inflight.add(5)
    assert service.read_schedule(5, None, 14)["refreshing"] is True
    service._inflight.discard(5)
