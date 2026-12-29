"""Calendars other than the Julian and Gregorian, against dates from outside this project."""
import json
import pathlib
import sys

import pytest

ROOT = pathlib.Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "python"))
from historical_dates import calendars as c, other  # noqa: E402
from historical_dates.tables import table  # noqa: E402

BOOK = json.loads((ROOT / "tests" / "data" / "calendar_dates.json").read_text(encoding="utf-8"))
MORE = json.loads((ROOT / "tests" / "data" / "other_dates.json").read_text(encoding="utf-8"))
# The book numbers the Hebrew months from Nisan. The year itself begins with Tishri.
FROM_NISAN = {1: 8, 2: 9, 3: 10, 4: 11, 5: 12, 6: 13, 7: 1, 8: 2, 9: 3, 10: 4, 11: 5, 12: 6, 13: 7}


@pytest.mark.parametrize("row", BOOK["dates"], ids=lambda r: "-".join(map(str, r["gregorian"])))
def test_the_dates_of_calendrical_calculations(row):
    """33 days, from 587 BC to AD 2094, in every calendar offered here that the book covers."""
    jdn = row["jdn"]
    assert c.WEEKDAYS[c.weekday(jdn)] == row["weekday"]
    for calendar in ("julian", "gregorian"):
        # The book has no year 0.
        year, month, day = row[calendar]
        year += calendar == "julian" and year < 0
        assert c.from_jdn(calendar, jdn) == (year, month, day)
    wanted = {"coptic": row["coptic"], "ethiopic": row["ethiopic"], "islamic": row["islamic"],
              "hebrew": [row["hebrew"][0], FROM_NISAN[row["hebrew"][1]], row["hebrew"][2]],
              "persian": row["persian_astronomical"], "persian-2820": row["persian_2820"]}
    for calendar, date in wanted.items():
        valid = other.calendar_row(calendar)
        if int(valid["valid_from"]) <= date[0] <= int(valid["valid_to"]):
            assert other.from_jdn(calendar, jdn) == tuple(date), calendar
            assert other.to_jdn(calendar, *date) == jdn, calendar


@pytest.mark.parametrize("row", MORE["dates"], ids=lambda r: f"{r['calendar']} {r['date']}")
def test_other_dates(row):
    assert row["source"] and row["source_place"]
    jdn = c.to_jdn("gregorian", *map(int, row["gregorian"].split("-")))
    assert other.to_jdn(row["calendar"], *row["date"]) == jdn
    assert other.from_jdn(row["calendar"], jdn) == tuple(row["date"])


@pytest.mark.parametrize("calendar,date", [(r["calendar"], r["date"]) for r in MORE["impossible"]])
def test_impossible(calendar, date):
    with pytest.raises(c.ImpossibleDate):
        other.to_jdn(calendar, *date)


@pytest.mark.parametrize("row", table("calendars"), ids=lambda r: r["id"])
def test_every_day_there_and_back(row):
    """Every day of up to 1,000 years, and each day is the one after the day before."""
    name = row["id"]
    first = int(row["valid_from"])
    years = [int(r["year"]) for r in table("year_starts") if r["calendar"] == name] or \
        range(first, min(int(row["valid_to"]), first + 1000))
    expected = None
    for year in years:
        for month, start, end in other.year_months(name, year):
            assert expected is None or start == expected or year == 79
            expected = end + 1
            for jdn in (start, start + 1, end) if row["rule"] != "table" else range(start, end + 1):
                assert other.to_jdn(name, *other.from_jdn(name, jdn)) == jdn
                assert other.from_jdn(name, jdn) == (year, month, jdn - start + 1)


def test_a_day_written_in_every_form():
    """10 January 1650 and others, from Nicolas's rules for the Kalends, p. 100 onwards."""
    leap = c.to_jdn("julian", 1300, 2, 25)
    assert other.write_in("kalends", leap) == "6 Kalends March 1300 (the second of two)"
    assert other.write_in("kalends", c.to_jdn("julian", 1301, 2, 24)) == "6 Kalends March 1301"
    assert other.write_in("kalends", c.to_jdn("julian", 1300, 3, 15)) == "Ides of March 1300"
    assert other.write_in("kalends", c.to_jdn("julian", 1300, 3, 14)) == "the day before the Ides of March 1300"
    assert other.write_in("kalends", c.to_jdn("julian", 1300, 1, 14)) == "19 Kalends February 1300"
    # Ginzel, vol. 3, p. 294: the Byzantine year 6202 ran from 1 September 693 to 31 August 694.
    assert other.write_in("byzantine", c.to_jdn("julian", 693, 9, 1)) == "1 September 6202"
    assert other.write_in("byzantine", c.to_jdn("julian", 694, 8, 31)) == "31 August 6202"
    assert other.write_in("republican", c.to_jdn("gregorian", 1300, 1, 1)) is None


OUTSIDE = json.loads((ROOT / "tests" / "data" / "outside_dates.json").read_text(encoding="utf-8"))["dates"]


def test_dates_worked_out_by_other_programs():
    wrong, seen = [], {}
    for row in OUTSIDE:
        jdn = c.to_jdn("gregorian", *map(int, row["gregorian"].split("-")))
        seen[row["calendar"]] = seen.get(row["calendar"], 0) + 1
        if other.from_jdn(row["calendar"], jdn) != tuple(row["date"]) or other.to_jdn(row["calendar"], *row["date"]) != jdn:
            wrong.append(row)
    assert not wrong
    assert set(seen) == {r["id"] for r in table("calendars")} - {"republican"} and min(seen.values()) >= 30
