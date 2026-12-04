import pytest
from fastapi.testclient import TestClient


@pytest.fixture()
def client(tmp_path, monkeypatch):
    monkeypatch.setenv("DB_PATH", str(tmp_path / "api.db"))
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
