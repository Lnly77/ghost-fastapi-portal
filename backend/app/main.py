"""FastAPI micro-backend for the schedule project. Swagger documentation: /docs."""
from contextlib import asynccontextmanager

from fastapi import FastAPI, Query
from fastapi.middleware.cors import CORSMiddleware

from . import config, db
from .schemas import ReportIn, ReportOut, ReportPage


@asynccontextmanager
async def lifespan(app: FastAPI):
    db.init_db()
    yield


app = FastAPI(
    title="Plan zajęć – mikro-backend",
    version="0.1.0",
    description="API pomocnicze do headless Ghost: formularz „Zgłoś błąd w planie”.",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=config.cors_origins(),
    allow_methods=["GET", "POST"],
    allow_headers=["Content-Type"],
)


@app.get("/api/v1/health", tags=["system"])
def health() -> dict:
    return {"status": "ok"}


@app.post("/api/v1/reports", response_model=ReportOut, status_code=201, tags=["reports"])
def create_report(payload: ReportIn) -> ReportOut:
    """Accept and validate a schedule error report, then save it to SQLite."""
    report_id, created_at = db.insert_report(payload.model_dump(mode="json"))
    return ReportOut(id=report_id, created_at=created_at)


@app.get("/api/v1/reports", response_model=ReportPage, tags=["reports"])
def list_reports(
    limit: int = Query(20, ge=1, le=100, description="Ile zgłoszeń zwrócić (1–100)"),
    offset: int = Query(0, ge=0, description="Ile zgłoszeń pominąć"),
) -> ReportPage:
    """List reports with pagination, newest first. Email addresses are not returned."""
    items, total = db.list_reports(limit, offset)
    return ReportPage(items=items, total=total, limit=limit, offset=offset)
