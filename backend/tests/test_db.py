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
    assert db.count_reports(path) == 1   # the table still exists
