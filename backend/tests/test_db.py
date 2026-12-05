from app import db


def test_insert_and_count(tmp_path):
    path = str(tmp_path / "t.db")
    db.init_db(path)
    assert db.count_reports(path) == 0
    rid, created = db.insert_report(
        {
            "group": "Cw1S",
            "lesson_date": "2026-12-07",
            "subject": "Bazy danych",
            "message": "Zła sala w planie.",
            "email": None,
        },
        path,
    )
    assert rid == 1 and created
    assert db.count_reports(path) == 1


def test_sql_injection_is_stored_as_plain_text(tmp_path):
    path = str(tmp_path / "t.db")
    db.init_db(path)
    evil = "x'); DROP TABLE reports;--"
    db.insert_report(
        {"group": evil, "lesson_date": "2026-12-07", "subject": "s", "message": "m" * 10},
        path,
    )
    assert db.count_reports(path) == 1   # The table still exists.


def _row(i: int) -> dict:
    return {
        "group": "Cw1S",
        "lesson_date": "2026-12-07",
        "subject": f"Przedmiot {i}",
        "message": "Opis błędu w planie.",
        "email": "ukryty@example.com",
    }


def test_list_reports_pagination_and_order(tmp_path):
    path = str(tmp_path / "t.db")
    db.init_db(path)
    for i in range(1, 6):
        db.insert_report(_row(i), path)

    items, total = db.list_reports(limit=2, offset=0, path=path)
    assert total == 5
    assert [it["id"] for it in items] == [5, 4]          # Newest first
    assert "email" not in items[0]                       # Email is not exposed

    items, _ = db.list_reports(limit=2, offset=4, path=path)
    assert [it["id"] for it in items] == [1]             # Final partial page


def _lesson(date: str, time_from: str, group: str, subject: str = "Bazy danych") -> dict:
    return {"date": date, "time_from": time_from, "time_to": "23:00", "group": group, "subject": subject}


def test_replace_and_query_lessons(tmp_path):
    path = str(tmp_path / "t.db")
    db.init_db(path)
    db.replace_lessons(
        [
            _lesson("2026-12-08", "10:00", "Infor Cw2S"),
            _lesson("2026-12-07", "12:00", "Infor Cw1S, Infor Cw2S"),
            _lesson("2026-12-07", "08:00", "Infor Cw1S"),
            _lesson("2026-12-20", "08:00", "Infor Cw1S"),
        ],
        path,
    )
    rows = db.query_lessons("2026-12-07", "2026-12-09", path=path)
    assert [(r["date"], r["time_from"]) for r in rows] == [
        ("2026-12-07", "08:00"), ("2026-12-07", "12:00"), ("2026-12-08", "10:00"),
    ]
    assert len(db.query_lessons("2026-12-07", "2026-12-09", "cw1s", path)) == 2   # Case-insensitive.

    db.replace_lessons([_lesson("2026-12-07", "09:00", "Other")], path)           # Old rows are gone.
    assert db.count_lessons(path) == 1


def test_lesson_groups_are_split_and_unique(tmp_path):
    path = str(tmp_path / "t.db")
    db.init_db(path)
    db.replace_lessons(
        [_lesson("2026-12-07", "08:00", "B, A"), _lesson("2026-12-08", "08:00", "A")],
        path,
    )
    assert db.lesson_groups(path) == ["A", "B"]


def test_meta_roundtrip(tmp_path):
    path = str(tmp_path / "t.db")
    db.init_db(path)
    assert db.get_meta("error", path) is None
    db.set_meta("error", "x", path)
    db.set_meta("error", "y", path)
    assert db.get_meta("error", path) == "y"
