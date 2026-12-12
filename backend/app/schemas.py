"""pydantic models for validating schedule error report form data"""
from datetime import date
from typing import Literal, Optional

from pydantic import BaseModel, ConfigDict, Field, field_validator


class ReportIn(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    group: str = Field(min_length=2, max_length=60, examples=["Infor. 1st 3sem Cw1S"])
    lesson_date: date = Field(examples=["2026-12-07"])
    subject: str = Field(min_length=2, max_length=200, examples=["Bazy danych"])
    message: str = Field(min_length=10, max_length=1000, examples=["Zajęcia odbywają się w sali C-3, nie B-101."])
    email: Optional[str] = Field(
        default=None,
        max_length=120,
        pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$",
        examples=["student@example.com"],
    )

    @field_validator("email", mode="before")
    @classmethod
    def empty_email_to_none(cls, v):
        # treat an empty form value as no email address
        if isinstance(v, str) and not v.strip():
            return None
        return v


class ReportOut(BaseModel):
    id: int
    created_at: str
    status: str = "received"


class ReportItem(BaseModel):
    """a public report entry without an email address"""
    id: int
    group: str
    lesson_date: date
    subject: str
    message: str
    created_at: str


class ReportPage(BaseModel):
    items: list[ReportItem]
    total: int
    limit: int
    offset: int


class LessonOut(BaseModel):
    date: str          # iso date, e.g. 2026-12-07
    time_from: str     # hh:mm
    time_to: str
    duration: str
    group: str
    subject: str
    room: str
    credit: str
    notes: str


class ScheduleOut(BaseModel):
    schedule_id: int
    items: list[LessonOut]
    groups: list[str]                  # all known groups, for the group picker
    updated_at: Optional[str] = None   # last successful refresh (UTC, ISO)
    status: Literal["ready", "loading", "error"]
    refreshing: bool = False           # a new download is running right now
    error: Optional[str] = None        # last refresh error, if any
