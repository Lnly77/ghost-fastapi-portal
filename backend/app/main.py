"""fastAPI micro-backend for the schedule project. Swagger documentation: /docs"""
from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException, Path, Query, Request
from fastapi.middleware.cors import CORSMiddleware

from . import config, db, schedule_service
from .schedule_fetcher import parse_schedule_id
from .schemas import ReportIn, ReportItem, ReportOut, ReportPage, ScheduleOut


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
    """list reports with pagination, newest first. Email addresses are not returned"""
    items, total = db.list_reports(limit, offset)
    return ReportPage(items=items, total=total, limit=limit, offset=offset)


@app.get("/api/v1/reports/{report_id}", response_model=ReportItem, tags=["reports"])
def get_report(report_id: int = Path(..., ge=1)) -> ReportItem:
    """return one public report without its email address"""
    report = db.get_report(report_id)
    if report is None:
        raise HTTPException(status_code=404, detail="Zgłoszenie nie zostało znalezione.")
    return ReportItem(**report)


@app.get("/api/v1/schedule", response_model=ScheduleOut, tags=["schedule"])
def get_schedule(
    request: Request,
    schedule: str = Query(..., max_length=200, description="Schedule number or link from harmonogramy.ideis.pl"),
    group: str | None = Query(None, max_length=100, description="Group name (substring match)"),
    days: int = Query(14, ge=1, le=400, description="Days ahead, starting today"),
    past_days: int = Query(0, ge=0, le=400, description="Days back, to include past lessons"),
    refresh: bool = Query(False, description="Ask for a new download (only if the data is a few minutes old)"),
) -> dict:
    """Schedule for the next days. Status: ready, loading (being downloaded) or error."""
    schedule_id = parse_schedule_id(schedule)
    if schedule_id is None or not 1 <= schedule_id <= schedule_service.MAX_SCHEDULE_ID:
        raise HTTPException(status_code=422, detail="Nieprawidłowy numer lub link do planu.")
    client = request.client.host if request.client else "unknown"
    try:
        schedule_service.prepare_request(schedule_id, client, force=refresh)
    except schedule_service.RateLimited:
        raise HTTPException(
            status_code=429,
            detail="Zbyt wiele nowych planów z tego adresu. Spróbuj ponownie później.",
        )
    return schedule_service.read_schedule(schedule_id, group, days, past_days)
