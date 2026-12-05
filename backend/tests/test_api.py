import pytest
from fastapi.testclient import TestClient


@pytest.fixture()
def client(tmp_path, monkeypatch):
    monkeypatch.setenv("DB_PATH", str(tmp_path / "api.db"))
    monkeypatch.delenv("SCHEDULE_SOURCE", raising=False)
    from app.main import app

    with TestClient(app) as c:   # The context manager runs the lifespan (init_db).
        yield c


VALID = {
    "group": "Infor. 1st 3sem Cw1S",
    "lesson_date": "2026-12-07",
    "subject": "Bazy danych",
    "message": "W planie jest sala B-101, a zajęcia były w C-3.",
}


def test_health(client):
    assert client.get("/api/v1/health").json() == {"status": "ok"}


def test_create_report_ok(client):
    r = client.post("/api/v1/reports", json=VALID)
    assert r.status_code == 201
    body = r.json()
    assert body["id"] == 1 and body["status"] == "received"


def test_empty_email_is_accepted_as_none(client):
    r = client.post("/api/v1/reports", json={**VALID, "email": ""})
    assert r.status_code == 201


@pytest.mark.parametrize(
    "patch",
    [
        {"message": "krótko"},                 # Fewer than 10 characters
        {"lesson_date": "07-12-2026"},         # Invalid date format
        {"email": "nie-email"},                # Invalid email address
        {"group": " "},                        # Whitespace only
    ],
)
def test_validation_errors(client, patch):
    r = client.post("/api/v1/reports", json={**VALID, **patch})
    assert r.status_code == 422


def test_swagger_docs_available(client):
    assert client.get("/docs").status_code == 200


def test_list_reports_empty(client):
    r = client.get("/api/v1/reports")
    assert r.status_code == 200
    assert r.json() == {"items": [], "total": 0, "limit": 20, "offset": 0}


def test_list_reports_pagination(client):
    for i in range(3):
        client.post("/api/v1/reports", json={**VALID, "subject": f"Przedmiot {i}", "email": "a@b.pl"})

    r = client.get("/api/v1/reports", params={"limit": 2})
    body = r.json()
    assert r.status_code == 200 and body["total"] == 3
    assert [it["subject"] for it in body["items"]] == ["Przedmiot 2", "Przedmiot 1"]
    assert "email" not in body["items"][0]

    r = client.get("/api/v1/reports", params={"limit": 2, "offset": 2})
    assert [it["subject"] for it in r.json()["items"]] == ["Przedmiot 0"]


@pytest.mark.parametrize("params", [{"limit": 0}, {"limit": 101}, {"offset": -1}])
def test_list_reports_bad_params(client, params):
    assert client.get("/api/v1/reports", params=params).status_code == 422


def test_schedule_without_source_reports_error(client):
    body = client.get("/api/v1/schedule").json()
    assert body["status"] == "error" and body["items"] == []
    assert "SCHEDULE_SOURCE" in body["error"]


def test_schedule_returns_cached_lessons(client):
    from datetime import timedelta

    from app import db, schedule_service

    day = (schedule_service.local_today() + timedelta(days=1)).isoformat()
    db.replace_lessons(
        [
            {"date": day, "time_from": "08:00", "time_to": "09:30", "group": "Cw1S", "subject": "WWW", "room": "B-1"},
            {"date": day, "time_from": "10:00", "time_to": "11:30", "group": "Cw2S", "subject": "Bazy"},
        ]
    )
    body = client.get("/api/v1/schedule").json()
    assert body["status"] == "ready" and len(body["items"]) == 2
    assert body["groups"] == ["Cw1S", "Cw2S"]
    assert body["items"][0]["room"] == "B-1" and body["items"][1]["room"] == ""

    only = client.get("/api/v1/schedule", params={"group": "cw2s"}).json()
    assert [item["subject"] for item in only["items"]] == ["Bazy"]


@pytest.mark.parametrize("params", [{"days": 0}, {"days": 121}])
def test_schedule_bad_params(client, params):
    assert client.get("/api/v1/schedule", params=params).status_code == 422
