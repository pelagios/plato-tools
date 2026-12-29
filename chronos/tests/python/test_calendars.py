"""The Julian and Gregorian calendars, against fixed points from outside."""
import csv
import json
import pathlib
import subprocess
import sys

import pytest

ROOT = pathlib.Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "python"))

from historical_dates import calendars as c  # noqa: E402

POINTS = json.loads((ROOT / "tests" / "calendars.json").read_text(encoding="utf-8"))
END = c.to_jdn("gregorian", 9999, 12, 31)


@pytest.mark.parametrize("p", POINTS["days"], ids=lambda p: p["date"])
def test_fixed_points(p):
    year, month, day = map(int, p["date"].split("-"))
    jdn = c.to_jdn(p["calendar"], year, month, day)
    assert p["source"]
    if "jdn" in p:
        assert jdn == p["jdn"]
    if "weekday" in p:
        assert c.WEEKDAYS[c.weekday(jdn)] == p["weekday"]
    if "same_day_as" in p:
        other, date = p["same_day_as"]
        assert c.iso(other, jdn) == date


@pytest.mark.parametrize("calendar,year,month,day", [tuple(p) for p in POINTS["impossible"]])
def test_impossible_dates_are_refused(calendar, year, month, day):
    with pytest.raises(c.ImpossibleDate):
        c.to_jdn(calendar, year, month, day)


@pytest.mark.parametrize("calendar", c.CALENDARS)
def test_every_day_from_jdn_0_to_ad_9999(calendar):
    """There and back, and each day is the one after the day before it."""
    previous = None
    for jdn in range(0, END + 1):
        now = c.from_jdn(calendar, jdn)
        assert c.to_jdn(calendar, *now) == jdn
        if previous:
            y, m, d = previous
            assert now in ((y, m, d + 1), (y, m + 1, 1), (y + 1, 1, 1))
        previous = now


def test_easter_in_every_year_from_1066_to_2100():
    """Against printed tables. Wallis gives most years to 1752, and the others are in easter_days.csv."""
    from test_regnal import ROWS, printed
    found = {}
    for row in ROWS:
        for text in row["easter"].split(";"):
            if text and "?" not in text:         # broken type: 14 Henry VI
                calendar, (year, month, day) = printed(text)
                found[calendar, year] = f"{month:02}-{day:02}"
    with open(ROOT / "tests" / "data" / "easter_days.csv", encoding="utf-8") as handle:
        for row in csv.DictReader(handle):
            key = row["calendar"], int(row["year"])
            assert found.get(key, row["easter"]) == row["easter"], row     # the tables agree with each other
            found[key] = row["easter"]
    for year in range(1066, 2101):
        calendar = "julian" if year <= 1752 else "gregorian"
        assert (calendar, year) in found, year
    for (calendar, year), day in found.items():
        assert c.iso(calendar, c.easter(calendar, year))[5:] == day, year


def test_easter_agrees_with_dateutil():
    """A cross-check only: the authority is the printed table."""
    easter = pytest.importorskip("dateutil.easter").easter
    for calendar, method, first in (("julian", 1, 326), ("gregorian", 3, 1583)):
        for year in range(first, 4100):
            theirs = easter(year, method)
            assert c.from_jdn(calendar, c.easter(calendar, year)) == (
                theirs.year, theirs.month, theirs.day)


def test_copy_of_tables_is_up_to_date():
    subprocess.run([sys.executable, str(ROOT / "tools" / "build.py"), "--check"], check=True)
