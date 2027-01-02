"""download the schedule CSV from harmonogramy.ideis.pl"""
import html as html_lib
import logging
import re
from datetime import date
from urllib.parse import quote

from .schedule_parser import decode_bytes, parse

log = logging.getLogger(__name__)

BASE_URL = "https://harmonogramy.ideis.pl"
PERIODS = {"today": 0, "week": 1, "upcoming": 2, "semester": 3}
USER_AGENT = "Mozilla/5.0 (X11; Linux x86_64) ScheduleFetcher/1.0"
HTTP_TIMEOUT = 90


class FetchError(Exception):
    """the schedule could not be downloaded"""


class ScheduleNotFound(FetchError):
    """the site says this schedule does not exist (no point in retrying with a browser)"""


_LINK_RE = re.compile(r"^(?:https?://)?harmonogramy\.ideis\.pl/\S*?([0-9]+)/?(?:[?#]\S*)?$", re.I | re.A)
MAX_ID_DIGITS = 10


def parse_schedule_id(text: str) -> int | None:
    """accept a bare numeric id or a link on harmonogramy.ideis.pl; anything else gives None"""
    text = text.strip()
    if re.fullmatch(r"[0-9]+", text):
        digits = text
    else:
        match = _LINK_RE.match(text)
        digits = match.group(1) if match else ""
    return int(digits) if digits and len(digits) <= MAX_ID_DIGITS else None


def page_url(schedule_id: int) -> str:
    return f"{BASE_URL}/Plany/PlanyTokow/{schedule_id}"


def csv_url(schedule_id: int) -> str:
    # the dates are ignored by the server; the real period lives in a cookie
    stamp = quote(date.today().strftime("%m/%d/%Y 00:00:00"), safe="")
    return f"{BASE_URL}/Plany/WydrukTokuCsv/{schedule_id}?dO={stamp}&dD={stamp}"


def radio_values(page_html: str) -> dict[str, str | None]:
    """return {'RadioList_Termin0': value, ...} for the period radio buttons"""
    found: dict[str, str | None] = {}
    for tag in re.findall(r"<input[^>]*>", page_html, flags=re.I):
        id_match = re.search(r"\bid=[\"'](RadioList_Termin\d)[\"']", tag, flags=re.I)
        if not id_match:
            continue
        value_match = re.search(r"\bvalue=[\"']([^\"']*)[\"']", tag, flags=re.I)
        found[id_match.group(1)] = html_lib.unescape(value_match.group(1)) if value_match else None
    return found


def fetch_plain(schedule_id: int, period: str = "semester") -> str:
    """plain HTTP: select the site's date filter, then request the CSV"""
    import requests

    radio_id = f"RadioList_Termin{PERIODS[period]}"
    session = requests.Session()
    session.headers.update({"User-Agent": USER_AGENT})
    try:
        page = session.get(page_url(schedule_id), timeout=HTTP_TIMEOUT)
        log.info("page: HTTP %s, cookies=%s", page.status_code, list(session.cookies.keys()))
        if page.status_code == 404:
            raise ScheduleNotFound("Schedule not found (HTTP 404)")
        if page.status_code != 200:
            raise FetchError(f"Schedule page returned HTTP {page.status_code}")

        radios = radio_values(page.text)
        log.info("period radios: %s", radios)
        value = radios.get(radio_id)
        if value is None:
            raise FetchError(f"{radio_id} not found in the page")

        try:
            start, end, index = value.split("\\", 2)
            start_parts = [int(part) for part in start.split(",")]
            end_parts = [int(part) for part in end.split(",")]
            if len(start_parts) != 3 or len(end_parts) != 3:
                raise ValueError
            start_date = date(*start_parts)
            end_date = date(*end_parts)
            filter_index = int(index)
        except (TypeError, ValueError) as exc:
            raise FetchError(f"Invalid date filter value for {radio_id}") from exc

        filter_url = f"{BASE_URL}/Plany/PlanyTokowGridCustom/{schedule_id}"
        filter_response = session.post(
            filter_url,
            data={
                "DXCallbackName": "gridViewPlanyTokow",
                "DXCallbackArgument": "",
                "parametry": (
                    f"{start_date.year}-{start_date.month}-{start_date.day};"
                    f"{end_date.year}-{end_date.month}-{end_date.day};"
                    f"{filter_index};{schedule_id}"
                ),
                "id": str(schedule_id),
            },
            headers={
                "Referer": page_url(schedule_id),
                "Origin": BASE_URL,
                "X-Requested-With": "XMLHttpRequest",
                "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
            },
            timeout=HTTP_TIMEOUT,
        )
        if filter_response.status_code != 200:
            raise FetchError(f"Schedule filter returned HTTP {filter_response.status_code}")

        resp = session.get(
            csv_url(schedule_id),
            headers={"Referer": page_url(schedule_id)},
            timeout=HTTP_TIMEOUT,
        )
    except requests.RequestException as exc:
        raise FetchError(f"HTTP error: {exc}") from exc

    content_type = resp.headers.get("Content-Type", "")
    log.info("csv: HTTP %s, %s, %d bytes", resp.status_code, content_type, len(resp.content))
    if resp.status_code != 200:
        raise FetchError(f"CSV request returned HTTP {resp.status_code}")
    if "html" in content_type.lower():
        raise FetchError("Got an HTML page instead of CSV")
    return decode_bytes(resp.content)


_SELECT_PERIOD_JS = """
(() => {
  const radio = document.getElementById('RadioList_Termin__IDX__');
  if (!radio) return 'NO_RADIO';
  radio.click();
  if (typeof RadioButtonZmiana === 'function') RadioButtonZmiana(radio);
  const button = document.getElementById('SzukajLogout');
  if (!button) return 'NO_SEARCH_BUTTON';
  button.click();
  return 'OK';
})()
"""


def fetch_browser(schedule_id: int, period: str = "semester", headless: bool = True) -> str:
    """headless Chromium: pick the period and press search, then download the CSV"""
    try:
        from playwright.sync_api import TimeoutError as PlaywrightTimeout
        from playwright.sync_api import sync_playwright
    except ImportError as exc:
        raise FetchError("Playwright is not installed") from exc

    index = PERIODS[period]
    with sync_playwright() as pw:
        browser = pw.chromium.launch(headless=headless, args=["--disable-dev-shm-usage"])
        try:
            context = browser.new_context(user_agent=USER_AGENT, locale="pl-PL")
            page = context.new_page()
            page.goto(page_url(schedule_id), wait_until="domcontentloaded", timeout=40_000)
            try:
                page.wait_for_selector("#SzukajLogout", state="attached", timeout=20_000)
                page.wait_for_selector(f"#RadioList_Termin{index}", state="attached", timeout=5_000)
            except PlaywrightTimeout as exc:
                raise FetchError("Period controls did not appear on the page") from exc

            page.wait_for_timeout(500)
            outcome = page.evaluate(_SELECT_PERIOD_JS.replace("__IDX__", str(index)))
            log.info("period selection: %s", outcome)
            if outcome != "OK":
                raise FetchError(f"Could not select the period: {outcome}")

            try:
                page.wait_for_load_state("networkidle", timeout=10_000)
            except PlaywrightTimeout:
                pass  # the callback may finish without a clean idle state
            page.wait_for_timeout(500)

            resp = context.request.get(
                csv_url(schedule_id),
                headers={"Referer": page_url(schedule_id)},
                timeout=HTTP_TIMEOUT * 1000,
            )
            content_type = resp.headers.get("content-type", "")
            body = resp.body()
            log.info("csv: HTTP %s, %s, %d bytes", resp.status, content_type, len(body))
            if resp.status != 200:
                raise FetchError(f"CSV request returned HTTP {resp.status}")
            if "html" in content_type.lower():
                raise FetchError("Got an HTML page instead of CSV")
            return decode_bytes(body)
        finally:
            browser.close()


def fetch_csv(schedule_id: int, period: str = "semester", method: str = "auto") -> str:
    """download the CSV, using a browser if the site's HTTP filter flow fails"""
    if period not in PERIODS:
        raise ValueError(f"Unknown period: {period}")
    if method == "plain":
        return fetch_plain(schedule_id, period)
    if method == "browser":
        return fetch_browser(schedule_id, period)
    if method != "auto":
        raise ValueError(f"Unknown method: {method}")

    try:
        text = fetch_plain(schedule_id, period)
        if parse(text):
            return text
        log.info("plain HTTP returned no lessons, falling back to the browser")
    except ScheduleNotFound:
        raise
    except FetchError as exc:
        log.info("plain HTTP failed (%s), falling back to the browser", exc)
    text = fetch_browser(schedule_id, period)
    if not parse(text):
        raise FetchError("Browser returned no lessons for the schedule")
    return text
