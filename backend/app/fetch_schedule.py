"""Print a schedule: python -m app.fetch_schedule <link|id> [options]."""
import argparse
import logging
import sys
from collections import defaultdict

from .schedule_fetcher import PERIODS, FetchError, fetch_csv, parse_schedule_id
from .schedule_parser import parse
from .schedule_service import upcoming


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Download and print a schedule.")
    ap.add_argument("schedule", help="schedule link or numeric id")
    ap.add_argument("--method", choices=["auto", "plain", "browser"], default="auto")
    ap.add_argument("--period", choices=list(PERIODS), default="semester")
    ap.add_argument("--days", type=int, default=14, help="days ahead to show (0 = all)")
    ap.add_argument("--group", default="", help="show only groups containing this text")
    ap.add_argument("--head", type=int, default=0, help="print the first N raw CSV lines")
    ap.add_argument("--save", default="", help="save the raw CSV to this path")
    args = ap.parse_args(argv)

    logging.basicConfig(level=logging.INFO, format="[%(name)s] %(message)s")

    schedule_id = parse_schedule_id(args.schedule)
    if schedule_id is None:
        print("No schedule id found in the argument.")
        return 2

    try:
        csv_text = fetch_csv(schedule_id, args.period, args.method)
    except FetchError as exc:
        print(f"Fetch failed: {exc}")
        return 1

    if args.save:
        with open(args.save, "w", encoding="utf-8") as f:
            f.write(csv_text)
    if args.head:
        print("\n".join(csv_text.splitlines()[: args.head]))
        print()

    lessons = parse(csv_text)
    print(f"Parsed {len(lessons)} lessons from {len(csv_text)} characters")
    if not lessons:
        print(csv_text[:300])
        return 1

    shown = upcoming(lessons, args.days or None, group=args.group or None)
    by_day = defaultdict(list)
    for lesson in shown:
        by_day[lesson.date].append(lesson)
    for day, items in by_day.items():
        print(day.strftime("%Y-%m-%d %a"))
        for it in items:
            print(f"  {it.time_from:%H:%M}-{it.time_to:%H:%M}  {it.subject} | {it.room} | {it.group}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
