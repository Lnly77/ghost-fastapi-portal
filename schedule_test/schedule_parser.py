"""python port of CsvScheduleParser.kt with the same parsing logic

supports windows-1250 and UTF-8, semicolon delimiters, and lesson times in columns 1-2
"""
from __future__ import annotations

import csv
import re
from dataclasses import dataclass, asdict
from datetime import date, time, datetime
from typing import Optional

TIME_RE = re.compile(r"^\d{1,2}:\d{2}$")
DATE_LINE_RE = re.compile(
    r"Data\s+Zaj[eę][ćc]:\s*(\d{4})\.(\d{2})\.(\d{2})", re.IGNORECASE
)


@dataclass
class Lesson:
    date: date
    time_from: time
    time_to: time
    duration: str   # duration value from the CSV, such as "1h00m"
    group: str      # may contain several comma-separated groups
    subject: str
    room: str
    credit: str     # assessment format column ("Forma zaliczenia")
    notes: str      # notes column ("Uwagi")

    @property
    def group_tokens(self) -> list[str]:
        return [g.strip() for g in self.group.split(",") if g.strip()]

    def to_dict(self) -> dict:
        d = asdict(self)
        d["date"] = self.date.isoformat()
        d["time_from"] = self.time_from.strftime("%H:%M")
        d["time_to"] = self.time_to.strftime("%H:%M")
        d["group_tokens"] = self.group_tokens
        return d


def decode_bytes(data: bytes) -> str:
    """try strict UTF-8 first, then windows-1250 and iso-8859-2"""
    if data[:3] == b"\xef\xbb\xbf":
        return data[3:].decode("utf-8")
    try:
        return data.decode("utf-8")
    except UnicodeDecodeError:
        pass
    for enc in ("cp1250", "iso-8859-2"):
        try:
            return data.decode(enc)
        except UnicodeDecodeError:
            continue
    return data.decode("latin-1")


def _detect_delimiter(text: str) -> str:
    sample = text[:1000]
    counts = {";": sample.count(";"), ",": sample.count(","), "\t": sample.count("\t")}
    return max(counts, key=counts.get)


def _split_line(line: str, delimiter: str) -> list[str]:
    try:
        return next(csv.reader([line], delimiter=delimiter))
    except (csv.Error, StopIteration):
        return line.split(delimiter)


def _clean(value: str) -> str:
    return value.strip().replace("\u00a0", "").replace("&nbsp;", "").strip()


def parse(csv_text: str) -> list[Lesson]:
    lessons: list[Lesson] = []
    current_date: Optional[date] = None
    delimiter = _detect_delimiter(csv_text)

    for raw in re.split(r"\r\n|\r|\n", csv_text):
        if not raw:
            continue
        row = _split_line(raw, delimiter)
        if not row or all(not _clean(c) for c in row):
            continue

        # lesson date row
        m = DATE_LINE_RE.search(" ".join(row))
        if m:
            try:
                current_date = date(int(m.group(1)), int(m.group(2)), int(m.group(3)))
            except ValueError:
                current_date = None
            continue

        # lesson row: times are in columns 1-2 or 0-1 without a leading empty column
        data_start = -1
        if len(row) >= 3 and TIME_RE.match(_clean(row[1])) and TIME_RE.match(_clean(row[2])):
            data_start = 1
        elif len(row) >= 2 and TIME_RE.match(_clean(row[0])) and TIME_RE.match(_clean(row[1])):
            data_start = 0
        if data_start < 0 or current_date is None:
            continue

        def col(offset: int) -> str:
            idx = data_start + offset
            return _clean(row[idx]) if idx < len(row) else ""

        subject = col(4)
        if not subject:
            continue
        try:
            t_from = datetime.strptime(col(0), "%H:%M").time()
            t_to = datetime.strptime(col(1), "%H:%M").time()
        except ValueError:
            continue

        lessons.append(
            Lesson(
                date=current_date,
                time_from=t_from,
                time_to=t_to,
                duration=col(2),
                group=col(3),
                subject=subject,
                room=col(5),
                credit=col(6),
                notes=col(7),
            )
        )
    return lessons
