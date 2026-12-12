import pytest
from fastapi.testclient import TestClient


@pytest.fixture()
def client(tmp_path, monkeypatch):
    monkeypatch.setenv("DB_PATH", str(tmp_path / "api.db"))
    monkeypatch.delenv("FETCH_LIMIT_PER_HOUR", raising=False)
    from app import schedule_service

    schedule_service.fetch_limiter.reset()
    schedule_service._inflight.clear()
    monkeypatch.setattr(schedule_service, "request_refresh", lambda schedule_id: True)  # no real downloads
    from app.main import app

    with TestClient(app) as c:   # the context manager runs the lifespan (init_db)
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


def test_get_report_returns_report_without_email(client):
    created = client.post("/api/v1/reports", json={**VALID, "email": "student@example.com"})
    report_id = created.json()["id"]

    response = client.get(f"/api/v1/reports/{report_id}")
    assert response.status_code == 200
    assert response.json() == {
        "id": report_id,
        "group": VALID["group"],
        "lesson_date": VALID["lesson_date"],
        "subject": VALID["subject"],
        "message": VALID["message"],
        "created_at": created.json()["created_at"],
    }
    assert "email" not in response.json()


def test_get_unknown_report_returns_404(client):
    response = client.get("/api/v1/reports/999")
    assert response.status_code == 404
    assert response.json() == {"detail": "Zgłoszenie nie zostało znalezione."}


@pytest.mark.parametrize("report_id", ["0", "-1"])
def test_get_report_rejects_non_positive_id(client, report_id):
    assert client.get(f"/api/v1/reports/{report_id}").status_code == 422


@pytest.mark.parametrize(
    "patch",
    [
        {"message": "krótko"},                 # fewer than 10 characters
        {"lesson_date": "07-12-2026"},         # invalid date format
        {"email": "nie-email"},                # invalid email address
        {"group": " "},                        # whitespace only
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


@pytest.mark.parametrize(
    "schedule",
    ["", "abc", "12 34", "https://evil.example/Plany/PlanyTokow/1196", "99999999999999"],
)
def test_schedule_rejects_invalid_input(client, schedule):
    assert client.get("/api/v1/schedule", params={"schedule": schedule}).status_code == 422


def test_schedule_requires_the_schedule_parameter(client):
    assert client.get("/api/v1/schedule").status_code == 422


def test_unknown_schedule_starts_loading(client):
    body = client.get("/api/v1/schedule", params={"schedule": "1196"}).json()
    assert body["status"] == "loading" and body["schedule_id"] == 1196 and body["items"] == []


def test_schedule_returns_cached_lessons_per_schedule(client):
    from datetime import timedelta

    from app import db, schedule_service

    day = (schedule_service.local_today() + timedelta(days=1)).isoformat()
    now = schedule_service._iso(schedule_service._now())
    db.replace_lessons(
        1196,
        [
            {"date": day, "time_from": "08:00", "time_to": "09:30", "group": "Cw1S", "subject": "WWW", "room": "B-1"},
            {"date": day, "time_from": "10:00", "time_to": "11:30", "group": "Cw2S", "subject": "Bazy"},
        ],
        now,
    )
    link = "https://harmonogramy.ideis.pl/Plany/PlanyTokow/1196"
    body = client.get("/api/v1/schedule", params={"schedule": link}).json()
    assert body["status"] == "ready" and len(body["items"]) == 2
    assert body["groups"] == ["Cw1S", "Cw2S"]
    assert body["items"][0]["room"] == "B-1" and body["items"][1]["room"] == ""

    only = client.get("/api/v1/schedule", params={"schedule": "1196", "group": "cw2s"}).json()
    assert [item["subject"] for item in only["items"]] == ["Bazy"]

    other = client.get("/api/v1/schedule", params={"schedule": "1197"}).json()
    assert other["items"] == []        # another schedule does not see these lessons


def test_schedule_rate_limit_returns_429(client, monkeypatch):
    monkeypatch.setenv("FETCH_LIMIT_PER_HOUR", "1")
    assert client.get("/api/v1/schedule", params={"schedule": "1"}).status_code == 200
    assert client.get("/api/v1/schedule", params={"schedule": "2"}).status_code == 429


@pytest.mark.parametrize("params", [{"days": 0}, {"days": 401}, {"past_days": -1}, {"past_days": 401}])
def test_schedule_bad_days(client, params):
    assert client.get("/api/v1/schedule", params={"schedule": "1", **params}).status_code == 422


def test_schedule_past_days_and_refresh_flag(client):
    from datetime import timedelta

    from app import db, schedule_service

    today = schedule_service.local_today()
    now = schedule_service._iso(schedule_service._now())
    rows = [
        {"date": (today - timedelta(days=5)).isoformat(), "time_from": "08:00", "time_to": "09:00", "group": "Cw1S", "subject": "Past"},
        {"date": (today + timedelta(days=5)).isoformat(), "time_from": "08:00", "time_to": "09:00", "group": "Cw1S", "subject": "Future"},
    ]
    db.replace_lessons(1196, rows, now)

    only_future = client.get("/api/v1/schedule", params={"schedule": "1196"}).json()
    assert [item["subject"] for item in only_future["items"]] == ["Future"]

    both = client.get("/api/v1/schedule", params={"schedule": "1196", "days": 400, "past_days": 400, "refresh": "true"}).json()
    assert [item["subject"] for item in both["items"]] == ["Past", "Future"]
    assert both["refreshing"] is False
