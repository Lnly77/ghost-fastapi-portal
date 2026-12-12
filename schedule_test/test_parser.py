"""run an offline parser check against sample_schedule.csv"""
from pathlib import Path
from datetime import date, time

from schedule_parser import decode_bytes, parse

raw = Path(__file__).with_name("sample_schedule.csv").read_bytes()
lessons = parse(decode_bytes(raw))

assert len(lessons) == 3, f"ожидал 3 занятия, получил {len(lessons)}"
a, b, c = lessons
assert a.date == date(2026, 11, 9) and a.time_from == time(8, 0) and a.time_to == time(9, 30)
assert a.subject.startswith("Tworzenie stron WWW") and a.room == "B-101" and a.credit == "zaliczenie"
assert b.time_from == time(9, 45)                       # parse an hour without a leading zero
assert "wykład" in b.subject and b.notes == "Zajęcia zdalne"   # decode Polish characters from cp1250
assert b.group_tokens == ["Infor. 1st 3sem Cw1S", "Infor. 1st 3sem Cw2S"]
assert c.date == date(2026, 11, 10) and c.subject == "Bazy danych"
print("OK: парсер работает, занятий:", len(lessons))
for l in lessons:
    print(" ", l.date, l.time_from.strftime("%H:%M"), l.subject, "|", l.room)
