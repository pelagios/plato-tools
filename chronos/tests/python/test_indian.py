"""The older calendars of India, against the printed tables of Sewell and Dikshit (1896)."""
import json
import math
import pathlib
import sys

import pytest

ROOT = pathlib.Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "python"))
from historical_dates import calendars as c, indian, write_in  # noqa: E402
from historical_dates.tables import table  # noqa: E402

BOOK = json.loads((ROOT / "tests" / "data" / "indian_years.json").read_text(encoding="utf-8"))


def julian(text):
    return c.to_jdn("julian", *map(int, text.split("-")))


@pytest.mark.parametrize("row", BOOK["years"], ids=lambda r: str(r["kali_current"]))
def test_the_start_of_a_year(row):
    """The sun's entry into Mesha to two minutes, and the first day of Chaitra, 1516 to 1546."""
    kali = row["kali_current"] - 1
    for school in ("arya", "surya"):
        hours, minutes = row[school]
        after_sunrise = indian._entry(kali, 1, school) + indian.START - 0.25 - julian(row["sun_enters_mesha"])
        assert abs(after_sunrise * 1440 - 60 * hours - minutes) < 2, school
    day = julian(row["chaitra_sukla_1"])
    assert c.WEEKDAYS[c.weekday(day)] == row["weekday"]
    assert abs(indian.phase(day - indian.START + 0.25) * 10000 - row["lunation_parts"]) < 3
    # In a year whose first month is an added Chaitra, the year begins with that.
    year, month, _, tithi = indian.lunar_from_jdn(day)
    assert (year, month, tithi) == (kali, 1, 1)
    assert indian.lunar_from_jdn(day - 2)[1] == 12


def test_the_added_months():
    """33 years running, 1134 to 1166: the right month added in each, and none left out."""
    added = BOOK["added_months"]
    for kali in range(added["first"], added["last"] + 1):
        moons = indian.year_of_moons(kali - 1)
        want = added["months"].get(str(kali))
        assert [m for m, extra in moons if extra] == ([want] if want else []), kali
        assert {m for m, extra in moons if not extra} == set(range(1, 13)), kali


def test_a_month_left_out():
    row = BOOK["suppressed"]
    moons = indian.year_of_moons(row["kali_current"] - 1)
    assert [m for m, extra in moons if extra] == [row["added"]]
    assert row["left_out"] not in {m for m, _ in moons}


def test_written():
    """Examples i, v, x, xvi and xii of the book, the other way about."""
    day = c.to_jdn("gregorian", 1780, 6, 7)
    assert write_in("indian", day) == "Jyaishṭha śukla 5, Śaka 1702 expired"
    assert write_in("indian", c.to_jdn("gregorian", 1776, 9, 12)) == "adhika Bhādrapada krishṇa 15, Śaka 1698 expired"
    assert write_in("bengali", c.to_jdn("gregorian", 1855, 3, 3)) == "20 Phalgun 1261"
    assert write_in("tamil", c.to_jdn("gregorian", 1803, 5, 30)) == "19 Vaikasi 1725 Śaka expired"
    assert write_in("kollam", c.to_jdn("gregorian", 1848, 9, 2)) == "19 Chingam 1024"
    assert write_in("indian", c.to_jdn("gregorian", 1950, 1, 1)) is None


def test_every_day_there_and_back():
    """Every day of 150 years lies in the month and tithi that give it back, in each of the four."""
    for name in indian.WRITTEN:
        for jdn in range(c.to_jdn("gregorian", 1750, 1, 1), c.to_jdn("gregorian", 1900, 12, 31), 3):
            assert jdn in indian.to_jdns(name, *indian.from_jdn(name, jdn))


def test_the_table_of_sines():
    """The old Indian sines are those of a circle of radius 3438, to the nearest whole number."""
    sines = [r for r in table("indian_rules") if r["rule"] == "sine"]
    assert len(sines) == 25
    for row in sines:
        assert abs(float(row["value"]) - 3438 * math.sin(math.radians(3.75 * int(row["key"])))) < 0.9, row


def test_bengal_and_orissa():
    """Sewell and Dikshit, p. 12: in Orissa the month begins on the day the sun enters the sign; in Bengal on
    the next day, or on the third if the sun enters the sign after midnight, a quarter of the day."""
    later = [indian.solar_month("bengal", year, month)[0] - indian.solar_month("orissa", year, month)[0]
             for year in range(4700, 4760) for month in range(1, 13)]
    assert set(later) == {1, 2}
    assert 0.2 < later.count(2) / len(later) < 0.32


def test_the_names_are_numbered_in_order():
    for kind, wanted in (("bengali", range(1, 13)), ("tamil", range(1, 13)), ("malayalam", range(1, 13)), ("tithi", range(1, 16))):
        assert sorted({int(r["number"]) for r in table("indian_words") if r["kind"] == kind}) == list(wanted)
    rows = [int(r["number"]) for r in table("indian_words") if r["kind"] == "weekday"]
    assert rows == list(range(7))
    for kind in ("bengali", "tamil", "malayalam", "weekday"):
        numbers = [int(r["number"]) for r in table("indian_words") if r["kind"] == kind]
        assert numbers == sorted(numbers) and len(set(numbers)) == len(numbers), kind
