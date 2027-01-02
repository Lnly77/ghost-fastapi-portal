from pathlib import Path
from unittest.mock import Mock, patch

import pytest

from app import schedule_fetcher as fetcher
from app.schedule_parser import decode_bytes

SAMPLE = Path(__file__).parent / "data" / "sample_schedule.csv"


def test_parse_schedule_id():
    assert fetcher.parse_schedule_id("1196") == 1196
    assert fetcher.parse_schedule_id("https://harmonogramy.ideis.pl/Plany/PlanyTokow/1196") == 1196
    assert fetcher.parse_schedule_id(" https://harmonogramy.ideis.pl/Plany/PlanyTokow/42/ ") == 42
    assert fetcher.parse_schedule_id("harmonogramy.ideis.pl/Plany/PlanyTokow/7?x=1") == 7


def test_parse_schedule_id_rejects_other_input():
    for text in ("", "no id here", "12 34", "-5", "https://evil.example/Plany/PlanyTokow/1196", "12345678901"):
        assert fetcher.parse_schedule_id(text) is None, text


def test_csv_url_is_encoded():
    url = fetcher.csv_url(7)
    assert url.startswith("https://harmonogramy.ideis.pl/Plany/WydrukTokuCsv/7?dO=")
    assert " " not in url and url.count("/") == 5


def test_radio_values_any_attribute_order():
    page = (
        '<input type="radio" id="RadioList_Termin0" value="a&amp;b">'
        "<input value='2' name='x' id='RadioList_Termin3'>"
        '<input id="Other" value="z">'
    )
    assert fetcher.radio_values(page) == {"RadioList_Termin0": "a&b", "RadioList_Termin3": "2"}


def test_fetch_plain_applies_the_selected_date_filter_before_downloading_csv():
    import requests

    session = Mock()
    session.headers = {}
    session.cookies = requests.cookies.RequestsCookieJar()
    session.get.side_effect = [
        Mock(status_code=200, text='<input id="RadioList_Termin3" value="2026,9,11\\2027,2,7\\3">'),
        Mock(status_code=200, headers={"Content-Type": "text/csv"}, content=SAMPLE.read_bytes()),
    ]
    session.post.return_value = Mock(status_code=200)

    with patch("requests.Session", return_value=session):
        result = fetcher.fetch_plain(1196)

    assert result == decode_bytes(SAMPLE.read_bytes())
    session.post.assert_called_once_with(
        "https://harmonogramy.ideis.pl/Plany/PlanyTokowGridCustom/1196",
        data={
            "DXCallbackName": "gridViewPlanyTokow",
            "DXCallbackArgument": "",
            "parametry": "2026-9-11;2027-2-7;3;1196",
            "id": "1196",
        },
        headers={
            "Referer": "https://harmonogramy.ideis.pl/Plany/PlanyTokow/1196",
            "Origin": "https://harmonogramy.ideis.pl",
            "X-Requested-With": "XMLHttpRequest",
            "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
        },
        timeout=fetcher.HTTP_TIMEOUT,
    )


def test_fetch_plain_rejects_malformed_date_filter():
    import requests

    session = Mock()
    session.headers = {}
    session.cookies = requests.cookies.RequestsCookieJar()
    session.get.return_value = Mock(
        status_code=200,
        text='<input id="RadioList_Termin3" value="not-a-date">',
    )

    with patch("requests.Session", return_value=session):
        with pytest.raises(fetcher.FetchError, match="Invalid date filter"):
            fetcher.fetch_plain(1196)
    session.post.assert_not_called()


def test_auto_uses_plain_result_for_short_period_when_it_has_lessons():
    text = decode_bytes(SAMPLE.read_bytes())
    with patch.object(fetcher, "fetch_plain", return_value=text), \
         patch.object(fetcher, "fetch_browser") as browser:
        assert fetcher.fetch_csv(1, period="week") == text
    browser.assert_not_called()


def test_auto_uses_plain_for_semester():
    text = decode_bytes(SAMPLE.read_bytes())
    with patch.object(fetcher, "fetch_plain", return_value=text) as plain, \
         patch.object(fetcher, "fetch_browser") as browser:
        assert fetcher.fetch_csv(1, period="semester") == text
    plain.assert_called_once_with(1, "semester")
    browser.assert_not_called()


def test_auto_falls_back_to_browser_for_empty_semester_result():
    text = decode_bytes(SAMPLE.read_bytes())
    with patch.object(fetcher, "fetch_plain", return_value=""), \
         patch.object(fetcher, "fetch_browser", return_value=text) as browser:
        assert fetcher.fetch_csv(1, period="semester") == text
    browser.assert_called_once_with(1, "semester")


def test_auto_rejects_empty_browser_semester_result():
    with patch.object(fetcher, "fetch_plain", return_value=""), \
         patch.object(fetcher, "fetch_browser", return_value=""):
        with pytest.raises(fetcher.FetchError, match="no lessons"):
            fetcher.fetch_csv(1, period="semester")


@pytest.mark.parametrize("plain", [{"side_effect": fetcher.FetchError("boom")}, {"return_value": ""}])
def test_auto_falls_back_to_browser(plain):
    text = decode_bytes(SAMPLE.read_bytes())
    with patch.object(fetcher, "fetch_plain", **plain), \
         patch.object(fetcher, "fetch_browser", return_value=text) as browser:
        assert fetcher.fetch_csv(1, period="week") == text
    browser.assert_called_once()


def test_unknown_period_and_method():
    with pytest.raises(ValueError):
        fetcher.fetch_csv(1, period="year")
    with pytest.raises(ValueError):
        fetcher.fetch_csv(1, method="magic")
