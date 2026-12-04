from datetime import date, time
from pathlib import Path

from app.schedule_parser import decode_bytes, parse

SAMPLE = Path(__file__).parent / "data" / "sample_schedule.csv"


def test_parses_cp1250_sample():
    lessons = parse(decode_bytes(SAMPLE.read_bytes()))
    assert len(lessons) == 3
    first, second, third = lessons
    assert first.date == date(2026, 11, 9)
    assert (first.time_from, first.time_to) == (time(8, 0), time(9, 30))
    assert first.room == "B-101"
    assert second.time_from == time(9, 45)            # Hour without a leading zero
    assert "wykład" in second.subject                 # Polish characters decoded from windows-1250
    assert second.group_tokens == ["Infor. 1st 3sem Cw1S", "Infor. 1st 3sem Cw2S"]
    assert third.date == date(2026, 11, 10)
