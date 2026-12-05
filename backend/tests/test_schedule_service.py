from datetime import date, timedelta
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
    """Empty SQLite cache with the schedule source unset."""
    monkeypatch.setenv("DB_PATH", str(tmp_path / "svc.db"))
    monkeypatch.delenv("SCHEDULE_SOURCE", raising=False)
    db.init_db()


def _cached(offset_days: int, time_from: str, group: str) -> dict:
    day = service.local_today() + timedelta(days=offset_days)
    return {"date": day.isoformat(), "time_from": time_from, "time_to": "23:59", "group": group, "subject": "S"}


def test_refresh_schedule_stores_lessons(cache, lessons):
    with patch.object(service, "load_schedule", return_value=lessons):
        assert service.refresh_schedule(1) == 3
    assert db.count_lessons() == 3
    assert db.get_meta("updated_at") and db.get_meta("error") == ""


def test_refresh_without_lessons_is_an_error(cache):
    with patch.object(service, "load_schedule", return_value=[]), pytest.raises(schedule_fetcher.FetchError):
        service.refresh_schedule(1)


def test_failed_refresh_keeps_old_data_and_records_error(cache, monkeypatch, lessons):
    db.replace_lessons([lesson.to_dict() for lesson in lessons])
    monkeypatch.setenv("SCHEDULE_SOURCE", "123")
    with patch.object(service, "load_schedule", side_effect=schedule_fetcher.FetchError("site down")):
        assert service.refresh_once() is False
    assert db.count_lessons() == 3
    assert db.get_meta("error") == "site down"


def test_refresh_once_without_source(cache):
    assert service.refresh_once() is False
    assert "not configured" in db.get_meta("error")


def test_read_schedule_status(cache):
    assert service.read_schedule(None, 14)["status"] == "loading"      # Nothing cached, no error yet.
    db.set_meta("error", "boom")
    assert service.read_schedule(None, 14)["status"] == "error"
    db.replace_lessons([_cached(1, "08:00", "A")])
    result = service.read_schedule(None, 14)
    assert result["status"] == "ready" and result["error"] == "boom"   # Old data still served.


def test_read_schedule_window_and_group(cache):
    db.replace_lessons(
        [
            _cached(-1, "08:00", "A"),     # Yesterday
            _cached(0, "09:00", "A"),
            _cached(13, "10:00", "B"),
            _cached(14, "11:00", "A"),     # Outside the 14-day window
        ]
    )
    result = service.read_schedule(None, 14)
    assert [item["time_from"] for item in result["items"]] == ["09:00", "10:00"]
    assert result["groups"] == ["A", "B"]
    assert [item["group"] for item in service.read_schedule("b", 14)["items"]] == ["B"]
