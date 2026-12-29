"""The tables, against second readings of printed books.

tools/mutate.py found that a wrong value could sit in some tables without any test noticing.
What is expected here was typed from the pages named, not copied from data/.
"""
import calendar
import csv
import pathlib
import re
import sys

import pytest

ROOT = pathlib.Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "python"))
from historical_dates import calendars as c, feasts, read  # noqa: E402
from historical_dates.tables import table  # noqa: E402

with open(ROOT / "tests" / "data" / "feast_days.csv", encoding="utf-8", newline="") as handle:
    FEAST_DAYS = list(csv.DictReader(handle))
FEASTS = {r["id"]: r for r in table("feasts")}


@pytest.mark.parametrize("row", FEAST_DAYS, ids=lambda r: r["id"])
def test_feasts_that_keep_their_day(row):
    """Bond's list of days (pp. 148-165), typed from the page by someone who had not seen our table;
    where Bond has not the feast, the calendar of Nicolas, day by day."""
    assert FEASTS[row["id"]]["rule"][:5] == row["month_day"]


def test_which_feasts_have_no_second_reading():
    """Those taken from one printed calendar, or from none, and no others. St Napoleon is in a vector."""
    second = {r["id"] for r in FEAST_DAYS}
    for row in table("feasts"):
        if re.match(r"\d\d-\d\d", row["rule"]) and row["id"] not in second | {"napoleon"}:
            assert row["status"] == "unverified" or "In the calendar of" in row["note"], row["id"]


# Bond, pp. 148-165: so many days before or after Easter Day.
MOVING = {
    "septuagesima": -63, "sexagesima": -56, "quinquagesima": -49, "shrove-tuesday": -47,
    "ash-wednesday": -46, "lent-1": -42, "lent-2": -35, "lent-3": -28, "lent-4": -21,
    "passion-sunday": -14, "passion-palm": -7, "palm-sunday": -7, "maundy-thursday": -3,
    "good-friday": -2, "easter": 0, "easter-monday": 1, "easter-tuesday": 2, "close-easter": 7,
    "easter-2": 14, "hock-monday": 15, "hock-tuesday": 16, "easter-3": 21, "easter-4": 28,
    "rogation-sunday": 35, "ascension": 39, "whitsun": 49, "whit-monday": 50, "whit-tuesday": 51,
    "trinity": 56, "corpus-christi": 60}


def test_feasts_that_move_with_easter():
    moving = {r["id"]: int(r["rule"][6:]) for r in table("feasts") if r["rule"].startswith("easter")}
    assert moving == MOVING


def test_feasts_that_move_without_easter():
    """Dates worked out by hand from the rules in Bond, pp. 148 and 161-162."""
    kept = feasts.style("julian")
    for name, year, day in (("advent", 1300, (11, 27)), ("advent", 1301, (12, 3)),
                            ("plough-monday", 1300, (1, 11)), ("relic-sunday", 1604, (7, 8))):
        jdn = feasts.feast_day(FEASTS[name], year, kept)
        assert kept.date(jdn) == (year, *day), name


# Nicolas, pp. 98-100, and the return days of the law terms, Bond, p. 148 onwards.
DAYS_FROM = {"the eve": (-1, -1), "the morrow": (1, 1), "the octave": (7, 7),
             "within the octave": (0, 7), "the quindene": (14, 14), "three weeks": (21, 21),
             "a month": (28, 28), "five weeks": (35, 35), "the week": (0, 6)}


@pytest.mark.parametrize("row", table("around_feasts"), ids=lambda r: f"{r['phrase']}-{r['to']}")
def test_days_near_a_feast(row):
    assert (int(row["from"]), int(row["to"])) == DAYS_FROM[row["name"]]


@pytest.mark.parametrize("kind", c.CALENDARS)
def test_months(kind):
    """Against Python's own calendar module, which is not used anywhere in this project."""
    for year in (2023, 2024):
        for month in range(1, 13):
            assert c.days_in_month(kind, year, month) == calendar.monthrange(year, month)[1]
    rows = [r for r in table("months") if r["calendar"] == kind]
    assert [int(r["month"]) for r in rows] == list(range(1, 13))
    assert [r["name"] for r in rows] == list(calendar.month_name)[1:]


# Wallis, p. 83: the Michaelmas at which each Exchequer year began. The first year of the kings
# before Edward II ended at the first Michaelmas of the reign, so theirs is year 2.
EXCHEQUER = {
    "henry2": 1155, "richard1": 1189, "john": 1199, "henry3": 1217, "edward1": 1273,
    "edward2": 1307, "edward3": 1326, "richard2": 1377, "henry4": 1399, "henry5": 1412,
    "henry6": 1422, "edward4": 1460, "richard3": 1483, "henry7": 1485, "henry8": 1509,
    "edward6": 1546, "mary1": 1553, "philip-mary": 1554, "elizabeth1": 1558, "james1": 1603,
    "charles1": 1625, "charles2": 1660, "james2": 1684, "william-mary": 1688, "william3": 1694,
    "anne": 1701, "george1": 1714, "george2": 1727, "george3": 1760}


def test_exchequer_years():
    rows = {r["ruler"]: r for r in table("exchequer_years")}
    assert {k: r["begins"] for k, r in rows.items()} == {
        k: f"{year}-09-29" for k, year in EXCHEQUER.items()}
    for name, row in rows.items():
        if row["year"]:
            assert int(row["year"]) == (2 if EXCHEQUER[name] < 1307 else 1), name


# Wallis, pp. 84-85: the first and last day of a term in the first and last years of each rule.
TERMS = [
    ("Hilary", 1830, "01-23", "02-12"), ("Hilary", 1831, "01-11", "01-31"),
    ("Hilary", 1875, "01-11", "02-01"), ("Easter", 1830, "04-28", "05-24"),
    ("Easter", 1831, "04-15", "05-09"), ("Easter", 1875, "04-15", "05-08"),
    ("Trinity", 1540, "06-02", "06-16"), ("Trinity", 1541, "06-17", "07-01"),
    ("Trinity", 1830, "06-11", "06-25"), ("Trinity", 1831, "05-22", "06-13"),
    ("Michaelmas", 1640, "10-09", "11-28"), ("Michaelmas", 1641, "10-23", "11-29"),
    ("Michaelmas", 1751, "10-23", "11-28"), ("Michaelmas", 1752, "11-06", "11-28"),
    ("Michaelmas", 1830, "11-06", "11-29"), ("Michaelmas", 1831, "11-02", "11-25")]


@pytest.mark.parametrize("term,year,first,last", TERMS)
def test_terms_at_each_change_of_rule(term, year, first, last):
    spans = {(r.date_from, r.date_to) for r in read(f"{term} term {year}", year_begins="01-01").readings}
    assert spans == {(f"{year}-{first}", f"{year}-{last}")}


# Bond, p. 91 for England and Scotland, and pp. 92-101; Ginzel, vol. 3, pp. 157-168.
YEARS = [
    ("england", 1066, ["1066"]), ("england", 1067, ["1067"]), ("england", 1154, ["1154"]),
    ("england", 1155, ["1155", "1156"]), ("england", 1750, ["1750", "1751"]),
    ("england", 1751, ["1751"]), ("england", 1752, ["1752"]),
    ("scotland", 1598, ["1598", "1599"]), ("scotland", 1599, ["1599"]), ("scotland", 1600, ["1600"]),
    ("france", 1562, ["1562", "1563"]), ("france", 1564, ["1564"]),
    ("florence", 1748, ["1748", "1749"]), ("florence", 1750, ["1750"]),
    ("venice", 1796, ["1796", "1797"]), ("venice", 1798, ["1798"]),
    ("lorraine", 1577, ["1577", "1578"]), ("lorraine", 1579, ["1579"])]


@pytest.mark.parametrize("place,year,wanted", YEARS)
def test_when_the_year_began(place, year, wanted):
    """1 February of a year may belong to the next, wherever and whenever the year began later."""
    readings = read(f"1 February {year}", place=place).readings
    assert [r.date_from[:4] for r in readings] == wanted


@pytest.mark.parametrize("place,year,begins", [
    ("england", 1300, "1300-03-25"), ("scotland", 1300, "1300-03-25"), ("florence", 1300, "1300-03-25"),
    ("pisa", 1300, "1299-03-25"), ("venice", 1300, "1300-03-01"), ("castile", 1400, "1399-12-25"),
    ("france", 1300, "1300-04-10"), ("trier", 1300, "1300-03-25"), ("aragon", 1400, "1399-12-25"),
    ("denmark", 1500, "1499-12-25"), ("portugal", 1500, "1499-12-25")])
def test_the_first_day_of_the_year(place, year, begins):
    """The customary first day, beside 1 January. Easter in 1300 was 10 April (Wallis, p. 30)."""
    assert begins in {r.date_from for r in read(str(year), place=place).readings}


# 28 December belongs to the year before, where the year began at Christmas; 1 February to the year after,
# where it began in the spring. Bond, pp. 99-100; Ginzel, vol. 3, pp. 162-168; and Grotefend, Taschenbuch,
# on the beginning of the year: Cologne, Trier and Holland.
@pytest.mark.parametrize("place,day,year,ways", [
    ("castile", "28 December", 1382, 1), ("castile", "28 December", 1384, 2), ("castile", "28 December", 1555, 2),
    ("castile", "28 December", 1556, 1), ("aragon", "28 December", 1349, 1), ("aragon", "28 December", 1351, 2),
    ("aragon", "28 December", 1556, 1), ("portugal", "28 December", 1419, 1), ("portugal", "28 December", 1421, 2),
    ("portugal", "28 December", 1556, 1), ("denmark", "28 December", 1558, 2), ("denmark", "28 December", 1559, 1),
    ("cologne", "1 February", 1223, 2), ("cologne", "1 February", 1309, 2), ("cologne", "1 February", 1311, 1),
    ("cologne", "28 December", 1311, 2), ("trier", "1 February", 1236, 2), ("trier", "1 February", 1647, 2),
    ("trier", "1 February", 1650, 1), ("holland", "1 February", 1299, 1), ("holland", "1 February", 1300, 2),
    ("holland", "1 February", 1574, 2), ("holland", "1 February", 1577, 1), ("brabant", "1 February", 1574, 2),
    ("brabant", "1 February", 1577, 1), ("lorraine", "1 February", 1578, 1), ("pisa", "1 April", 1748, 2),
    ("pisa", "1 April", 1750, 1), ("france", "1 February", 1563, 1), ("france", "1 February", 1565, 1)])
def test_the_year_began_in_more_ways_than_one(place, day, year, ways):
    assert len(read(f"{day} {year}", place=place).readings) == ways


def test_every_easter_in_the_table_is_a_sunday():
    for row in table("easters"):
        kept = feasts.style(row["place"])
        assert c.weekday(kept.easter(int(row["year"]))) == 6, (row["place"], row["year"])


def test_a_change_of_calendar_loses_no_weekday():
    """The day after the last of the old calendar is the first of the new."""
    for row in table("reforms"):
        last = c.to_jdn(row["old"], *map(int, row["last_old"].split("-")))
        assert c.to_jdn(row["new"], *map(int, row["first_new"].split("-"))) == last + 1, row["place"]


def test_easters_of_sweden():
    """Ginzel, vol. 3, pp. 275-276: from 1740 to 1752 Sweden kept Easter by the sun and moon, which was the
    Gregorian day, eleven days earlier in its own calendar, but for 1744, when it was the Gregorian 29 March.
    The Gregorian days are those of the United States Census Bureau."""
    with open(ROOT / "tests" / "data" / "easter_days.csv", encoding="utf-8", newline="") as handle:
        gregorian = {r["year"]: r["easter"] for r in csv.DictReader(handle) if r["calendar"] == "gregorian"}
    gregorian["1744"] = "03-29"
    ours = {r["year"]: r["easter"] for r in table("easters") if r["place"] == "sweden"}
    for year in map(str, range(1740, 1753)):
        jdn = c.to_jdn("julian", int(year), *map(int, ours[year].split("-")))
        assert "%02d-%02d" % c.from_jdn("gregorian", jdn)[1:] == gregorian[year], year
    assert (ours["1802"], ours["1805"], ours["1818"]) == ("04-25", "04-21", "03-29")


def test_republican_years():
    """The first day of each year, from N. H. Nicolas, Chronology of History, pp. 170-174, and the length."""
    first = {r["year"]: r["begins"] for r in table("year_starts") if r["calendar"] == "republican"}
    september = {1: 22, 2: 22, 3: 22, 4: 23, 5: 22, 6: 22, 7: 22, 8: 23, 9: 23, 10: 23, 11: 23, 12: 24, 13: 23, 14: 23}
    for year, day in september.items():
        assert first[str(year)] == f"{1791 + year}-09-{day}"
    assert first["79"] == "1870-09-23"          # so that 26 Floréal 79 is 16 May 1871, as its newspaper prints
    assert read("26 floreal an 79").readings[0].date_from == "1871-05-16"


GREEK, BEDE, ROMAN, JANUARY = ("the Greek indiction, from 1 September", "the indiction from 24 September",
                               "the Roman indiction, from Christmas", "the Roman indiction, from 1 January")


# Nicolas, pp. 6-7: 1300 is the thirteenth of its indiction, and each kind goes on to 14 on its own day.
@pytest.mark.parametrize("words,kinds", [
    ("31 August 1300, indiction 13", [GREEK, BEDE, ROMAN, JANUARY]), ("31 August 1300, indiction 14", []),
    ("1 September 1300, indiction 13", [BEDE, ROMAN, JANUARY]), ("1 September 1300, indiction 14", [GREEK]),
    ("23 September 1300, indiction 14", [GREEK]), ("24 September 1300, indiction 13", [ROMAN, JANUARY]),
    ("24 September 1300, indiction 14", [GREEK, BEDE]), ("24 December 1300, indiction 14", [GREEK, BEDE]),
    ("25 December 1300, indiction 14", [GREEK, BEDE, ROMAN]), ("31 December 1300, indiction 13", [JANUARY]),
    ("1 January 1301, indiction 14", [GREEK, BEDE, ROMAN, JANUARY]), ("1 January 1301, indiction 13", [])])
def test_the_day_the_indiction_changed(words, kinds):
    readings = read(words, year_begins="01-01").readings
    assert len(readings) == bool(kinds)
    if kinds:
        said = " ".join(readings[0].assumptions)
        assert [k for k in (GREEK, BEDE, ROMAN, JANUARY) if k in said] == kinds


def test_lent_and_advent():
    """Easter in 1300 was 10 April (Wallis, p. 30); Nicolas, pp. 118 and 122, on where each season begins."""
    def span(words):
        [reading] = read(words, year_begins="01-01").readings
        return reading.date_from[5:], reading.date_to[5:]
    assert span("Lent 1300") == ("02-24", "04-09")
    assert span("the first week of Lent 1300") == ("02-28", "03-05")
    assert span("the third Sunday in Lent 1300") == ("03-13", "03-13")
    assert span("in Advent 1300") == ("11-27", "12-24")
    assert span("the second week of Advent 1300") == ("12-04", "12-10")
