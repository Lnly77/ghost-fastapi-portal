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


def test_get_report_returns_public_fields_only(tmp_path):
    path = str(tmp_path / "t.db")
    db.init_db(path)
    report_id, created_at = db.insert_report(_row(1), path)

    report = db.get_report(report_id, path)
    assert report == {
        "id": report_id,
        "group": "Cw1S",
        "lesson_date": "2026-12-07",
        "subject": "Przedmiot 1",
        "message": "Opis błędu w planie.",
        "created_at": created_at,
    }
    assert db.get_report(report_id + 1, path) is None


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


NOW = "2026-12-05T10:00:00+00:00"


def _lesson(date: str, time_from: str, group: str, subject: str = "Bazy danych") -> dict:
    return {"date": date, "time_from": time_from, "time_to": "23:00", "group": group, "subject": subject}


def test_replace_and_query_lessons(tmp_path):
    path = str(tmp_path / "t.db")
    db.init_db(path)
    db.replace_lessons(
        1,
        [
            _lesson("2026-12-08", "10:00", "Infor Cw2S"),
            _lesson("2026-12-07", "12:00", "Infor Cw1S, Infor Cw2S"),
            _lesson("2026-12-07", "08:00", "Infor Cw1S"),
            _lesson("2026-12-20", "08:00", "Infor Cw1S"),
        ],
        NOW,
        path,
    )
    db.replace_lessons(2, [_lesson("2026-12-07", "09:00", "Other")], NOW, path)

    rows = db.query_lessons(1, "2026-12-07", "2026-12-09", path=path)
    assert [(r["date"], r["time_from"]) for r in rows] == [
        ("2026-12-07", "08:00"), ("2026-12-07", "12:00"), ("2026-12-08", "10:00"),
    ]
    assert len(db.query_lessons(1, "2026-12-07", "2026-12-09", "cw1s", path)) == 2   # Case-insensitive.

    db.replace_lessons(1, [_lesson("2026-12-07", "09:00", "New")], NOW, path)
    assert db.count_lessons(1, path) == 1      # Old rows of this schedule are gone.
    assert db.count_lessons(2, path) == 1      # Other schedules are untouched.


def test_lesson_groups_are_split_and_unique(tmp_path):
    path = str(tmp_path / "t.db")
    db.init_db(path)
    db.replace_lessons(1, [_lesson("2026-12-07", "08:00", "B, A"), _lesson("2026-12-08", "08:00", "A")], NOW, path)
    db.replace_lessons(2, [_lesson("2026-12-07", "08:00", "C")], NOW, path)
    assert db.lesson_groups(1, path) == ["A", "B"]


def test_schedule_meta_lifecycle(tmp_path):
    path = str(tmp_path / "t.db")
    db.init_db(path)
    assert db.get_schedule_meta(7, path) is None

    db.record_schedule_error(7, "boom", NOW, path)
    meta = db.get_schedule_meta(7, path)
    assert meta["error"] == "boom" and meta["updated_at"] is None

    later = "2026-12-05T11:00:00+00:00"
    db.replace_lessons(7, [_lesson("2026-12-07", "08:00", "A")], later, path)
    meta = db.get_schedule_meta(7, path)
    assert meta["error"] == "" and meta["error_at"] is None and meta["updated_at"] == later
    assert meta["coverage"] == "semester"

    db.touch_schedule(7, "2026-12-06T00:00:00+00:00", path)
    assert db.get_schedule_meta(7, path)["last_access"] == "2026-12-06T00:00:00+00:00"


def test_error_keeps_cached_lessons(tmp_path):
    path = str(tmp_path / "t.db")
    db.init_db(path)
    db.replace_lessons(7, [_lesson("2026-12-07", "08:00", "A")], NOW, path)
    db.record_schedule_error(7, "site down", NOW, path)
    assert db.count_lessons(7, path) == 1


def test_prune_keeps_most_recently_used(tmp_path):
    path = str(tmp_path / "t.db")
    db.init_db(path)
    for schedule_id in (1, 2, 3):
        db.replace_lessons(schedule_id, [_lesson("2026-12-07", "08:00", "A")], f"2026-12-0{schedule_id}T00:00:00+00:00", path)
    db.prune_schedules(2, path)
    assert db.get_schedule_meta(1, path) is None and db.count_lessons(1, path) == 0
    assert db.count_lessons(2, path) == 1 and db.count_lessons(3, path) == 1


def test_old_cache_layout_is_recreated(tmp_path):
    import sqlite3

    path = str(tmp_path / "old.db")
    conn = sqlite3.connect(path)
    conn.execute("CREATE TABLE lessons (id INTEGER PRIMARY KEY, lesson_date TEXT)")
    conn.execute("CREATE TABLE schedule_meta (key TEXT PRIMARY KEY, value TEXT)")
    conn.commit()
    conn.close()

    db.init_db(path)
    db.replace_lessons(1, [_lesson("2026-12-07", "08:00", "A")], NOW, path)
    assert db.count_lessons(1, path) == 1


def test_existing_schedule_table_migrates_unknown_coverage(tmp_path):
    import sqlite3

    path = str(tmp_path / "legacy.db")
    conn = sqlite3.connect(path)
    conn.execute(
        "CREATE TABLE schedules (schedule_id INTEGER PRIMARY KEY, updated_at TEXT, "
        "error TEXT NOT NULL DEFAULT '', error_at TEXT, last_access TEXT NOT NULL)"
    )
    conn.execute("INSERT INTO schedules VALUES (7, ?, '', NULL, ?)", (NOW, NOW))
    conn.commit()
    conn.close()

    db.init_db(path)
    assert db.get_schedule_meta(7, path)["coverage"] == ""
