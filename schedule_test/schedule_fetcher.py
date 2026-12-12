"""fetch schedule CSV data using HTTP or a headless browser

fetch_plain uses requests and manually sets the period cookie
fetch_browser selects a period in Chromium and downloads the CSV
the browser method is required for complete semester schedules
"""
from __future__ import annotations

import html as html_lib
import re
from datetime import date

from schedule_parser import decode_bytes

BASE_URL = "https://harmonogramy.ideis.pl"
HOST = "harmonogramy.ideis.pl"
PERIODS = {"today": 0, "week": 1, "upcoming": 2, "semester": 3}
UA = "Mozilla/5.0 (X11; Linux x86_64) ScheduleTest/0.1"


class FetchError(Exception):
    pass


def parse_schedule_id(text: str) -> int | None:
    """accept a full link or a number"""
    text = text.strip()
    if text.isdigit():
        return int(text)
    m = re.search(r"(\d+)\s*(?:[/?].*)?$", text)
    return int(m.group(1)) if m else None


def page_url(schedule_id: int) -> str:
    return f"{BASE_URL}/Plany/PlanyTokow/{schedule_id}"


def csv_url(schedule_id: int) -> str:
    # dO and dD are required parameters; the selected period is stored in a server cookie
    # send today's date as required by the endpoint
    d = date.today().strftime("%m/%d/%Y 00:00:00").replace(" ", "%20").replace("/", "%2F").replace(":", "%3A")
    return f"{BASE_URL}/Plany/WydrukTokuCsv/{schedule_id}?dO={d}&dD={d}"


def _log(verbose: bool, msg: str) -> None:
    if verbose:
        print(f"  [fetch] {msg}")


# ---------------------------------------------------------------- plain HTTP
def _find_radio_inputs(page_html: str) -> dict[str, str | None]:
    """return period radio button values keyed by their element IDs"""
    found: dict[str, str | None] = {}
    for tag in re.findall(r"<input[^>]*>", page_html, flags=re.I):
        idm = re.search(r"\bid=[\"'](RadioList_Termin\d)[\"']", tag, flags=re.I)
        if not idm:
            continue
        vm = re.search(r"\bvalue=[\"']([^\"']*)[\"']", tag, flags=re.I)
        found[idm.group(1)] = html_lib.unescape(vm.group(1)) if vm else None
    return found


def fetch_plain(schedule_id: int, period: str = "semester", verbose: bool = True) -> str:
    import requests

    idx = PERIODS[period]
    s = requests.Session()
    s.headers.update({"User-Agent": UA})

    r = s.get(page_url(schedule_id), timeout=25)
    _log(verbose, f"GET страница: HTTP {r.status_code}, {len(r.text)} символов, cookies: {list(s.cookies.keys())}")
    if r.status_code != 200:
        raise FetchError(f"Страница вернула HTTP {r.status_code}")

    radios = _find_radio_inputs(r.text)
    _log(verbose, f"найдены радио-кнопки периода: {radios}")
    value = radios.get(f"RadioList_Termin{idx}")
    if value is None:
        raise FetchError(f"Не нашёл RadioList_Termin{idx} в HTML (разметка изменилась или страница не та).")

    # the server may read the selected period from this cookie
    s.cookies.set("RadioList_TerminT", value, domain=HOST, path="/")
    _log(verbose, f"выставил cookie RadioList_TerminT={value!r}")

    c = s.get(csv_url(schedule_id), headers={"Referer": page_url(schedule_id)}, timeout=25)
    ctype = c.headers.get("Content-Type", "")
    _log(verbose, f"GET csv: HTTP {c.status_code}, Content-Type={ctype!r}, {len(c.content)} байт")
    if c.status_code != 200:
        raise FetchError(f"CSV вернул HTTP {c.status_code}")
    if "html" in ctype.lower():
        raise FetchError("Вместо CSV пришла HTML-страница (сессия/куки не приняты).")
    return decode_bytes(c.content)


# ------------------------------------------------------------ playwright
_CLICK_JS = """
(function() {
  try {
    var radio = document.getElementById('RadioList_Termin__IDX__');
    if (!radio) return 'NO_RADIO';
    radio.click();
    if (typeof RadioButtonZmiana === 'function') { RadioButtonZmiana(radio); }
    var btn = document.getElementById('SzukajLogout');
    if (!btn) return 'NO_SEARCH_BTN';
    btn.click();
    return 'OK';
  } catch (e) { return 'ERROR: ' + e.message; }
})();
"""


def fetch_browser(
    schedule_id: int,
    period: str = "semester",
    verbose: bool = True,
    headless: bool = True,
) -> str:
    from playwright.sync_api import sync_playwright, TimeoutError as PwTimeout

    idx = PERIODS[period]
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=headless)
        try:
            ctx = browser.new_context(user_agent=UA, locale="pl-PL")
            page = ctx.new_page()

            xhr_count = {"n": 0}
            page.on("request", lambda req: xhr_count.__setitem__(
                "n", xhr_count["n"] + (1 if req.resource_type in ("xhr", "fetch") else 0)))

            _log(verbose, f"открываю {page_url(schedule_id)}")
            page.goto(page_url(schedule_id), wait_until="domcontentloaded", timeout=40_000)
            try:
                page.wait_for_selector("#SzukajLogout", state="attached", timeout=20_000)
                page.wait_for_selector(f"#RadioList_Termin{idx}", state="attached", timeout=5_000)
            except PwTimeout:
                raise FetchError("Не появились элементы SzukajLogout/RadioList_Termin* - разметка сайта изменилась?")

            page.wait_for_timeout(500)  # allow DevExpress to initialize
            before = xhr_count["n"]
            outcome = page.evaluate(_CLICK_JS.replace("__IDX__", str(idx)))
            _log(verbose, f"клик по периоду + «Szukaj»: {outcome}")
            if outcome != "OK":
                raise FetchError(f"Клик не удался: {outcome}")

            # wait for the callback and network activity to finish
            try:
                page.wait_for_load_state("networkidle", timeout=10_000)
            except PwTimeout:
                pass
            page.wait_for_timeout(500)
            _log(verbose, f"XHR после клика: {xhr_count['n'] - before}")

            cookies = {c["name"]: c["value"] for c in ctx.cookies()}
            _log(verbose, f"cookies сессии: {list(cookies.keys())}")

            resp = ctx.request.get(csv_url(schedule_id), headers={"Referer": page_url(schedule_id)})
            ctype = resp.headers.get("content-type", "")
            body = resp.body()
            _log(verbose, f"GET csv: HTTP {resp.status}, Content-Type={ctype!r}, {len(body)} байт")
            if resp.status != 200:
                raise FetchError(f"CSV вернул HTTP {resp.status}")
            if "html" in ctype.lower():
                raise FetchError("Вместо CSV пришла HTML-страница (сессия не принята).")
            return decode_bytes(body)
        finally:
            browser.close()
