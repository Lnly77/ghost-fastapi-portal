from datetime import date
from pathlib import Path
from unittest.mock import patch

import pytest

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
