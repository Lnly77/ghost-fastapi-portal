#!/usr/bin/env python3
"""download a schedule from harmonogramy.ideis.pl and print its lessons

python test_run.py <link-or-id> --method plain
python test_run.py <link-or-id> --method browser
python test_run.py <link-or-id>
"""
import argparse
import sys
from collections import defaultdict
from datetime import date, timedelta

from schedule_fetcher import PERIODS, FetchError, fetch_browser, fetch_plain, parse_schedule_id
from schedule_parser import parse


def get_csv(method: str, sid: int, period: str, show_browser: bool) -> str:
    if method == "plain":
        return fetch_plain(sid, period)
    if method == "browser":
        return fetch_browser(sid, period, headless=not show_browser)
    if period == "semester":
        return fetch_browser(sid, period, headless=not show_browser)
    # use plain HTTP for short periods when available
    try:
        print("Пробую способ 1: plain HTTP...")
        text = fetch_plain(sid, period)
        if parse(text):
            return text
        print("  plain: CSV пустой или без занятий -> пробую браузер")
    except Exception as e:  # noqa: BLE001
        print(f"  plain не сработал: {e}")
    print("Пробую способ 2: Playwright...")
    return fetch_browser(sid, period, headless=not show_browser)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("schedule", help="ссылка вида https://harmonogramy.ideis.pl/Plany/PlanyTokow/1234 или просто ID")
    ap.add_argument("--method", choices=["plain", "browser", "auto"], default="auto")
    ap.add_argument("--period", choices=list(PERIODS), default="semester")
    ap.add_argument("--days", type=int, default=14, help="показать занятия на N дней вперёд (0 = все)")
    ap.add_argument("--filter", default="", help="показывать только занятия, где в группе есть этот текст (напр. Cw1S)")
    ap.add_argument("--save", default="", help="сохранить сырой CSV в файл")
    ap.add_argument("--show-browser", action="store_true", help="показать окно браузера (для отладки)")
    args = ap.parse_args()

    sid = parse_schedule_id(args.schedule)
    if sid is None:
        print("Не смог найти ID в аргументе.")
        return 2

    try:
        csv_text = get_csv(args.method, sid, args.period, args.show_browser)
    except FetchError as e:
        print(f"\nОШИБКА: {e}")
        return 1
    except ImportError as e:
        print(f"\nНе хватает пакета: {e}\nУстанови: pip install -r requirements.txt  (и для browser: playwright install chromium)")
        return 1

    if args.save:
        with open(args.save, "w", encoding="utf-8") as f:
            f.write(csv_text)
        print(f"Сырой CSV сохранён в {args.save}")

    lessons = parse(csv_text)
    print(f"\nCSV: {len(csv_text)} символов, распознано занятий: {len(lessons)}")
    if not lessons:
        print("Занятий нет. Первые 300 символов ответа (для диагностики):")
        print(csv_text[:300])
        return 1

    if args.filter:
        lessons = [l for l in lessons if args.filter.lower() in l.group.lower()]
    if args.days > 0:
        end = date.today() + timedelta(days=args.days)
        lessons = [l for l in lessons if date.today() <= l.date <= end]

    by_day = defaultdict(list)
    for l in lessons:
        by_day[l.date].append(l)
    print(f"Показано занятий: {len(lessons)}\n")
    for d in sorted(by_day):
        print(d.strftime("%Y-%m-%d (%a)"))
        for l in sorted(by_day[d], key=lambda x: x.time_from):
            print(f"  {l.time_from:%H:%M}-{l.time_to:%H:%M}  {l.subject}  | {l.room}  | {l.group}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
