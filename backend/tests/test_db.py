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
