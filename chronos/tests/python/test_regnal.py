"""Every regnal year from William I to George V, and every Easter, against Wallis.

tests/data/wallis_regnal.csv was typed from the page images by someone who had not
seen this code. data/reigns.csv holds only accessions, so the years are worked out
here and not copied.
"""
import csv
import pathlib
import re
import sys

import pytest

ROOT = pathlib.Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "python"))
from historical_dates import calendars as c, read, regnal  # noqa: E402

MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split()
with open(ROOT / "tests" / "data" / "wallis_regnal.csv", encoding="utf-8") as handle:
    ROWS = list(csv.DictReader(handle))
# Printed "34 Edw. I" twice; the second, beginning in 1306, is the 35th.
for one, two in zip(ROWS, ROWS[1:]):
    if one["ruler"] == two["ruler"] and one["regnal_year"] == two["regnal_year"] == "34":
        two["regnal_year"] = "35"
RULERS = {r["name"]: r["id"] for r in regnal.table("rulers") if r["place"] == "england"}
RULERS.update({"Elizabeth": "elizabeth1", "Mary": "mary1", "Commonwealth": "charles2"})


# Four rows where Wallis prints the day of an event inside a year, not the edge of it.
INTERRUPTED = {
    ("Edward III", "34"): "begins",   # he laid down his French years on 8 May 1360
    ("Edward IV", "10"): "ends",      # deposed 9 October 1470, but "made no alteration in the
    ("Edward IV", "11"): "begins",    # reckoning of his Regnal Years" (p. 35, note 1)
    ("Charles II", "12"): "begins",   # the Restoration; he counted from 30 January 1648/9
}


def printed(text, new_style=False):
    day, month, year, double = re.fullmatch(
        r"(\d+) (\w{3}) (\d{4})(?:/(\d+))?", text.strip()).groups()
    year = int(year) + bool(double)
    # The New Style began in 1752, between 2 and 14 September.
    when = (year, MONTHS.index(month) + 1, int(day))
    calendar = "gregorian" if new_style or when > (1752, 9, 2) else "julian"
    return calendar, when


def test_all_the_rows_are_here():
    assert len(ROWS) == 906
    assert {r["ruler"] for r in ROWS} <= set(RULERS)


@pytest.mark.parametrize("row", ROWS, ids=lambda r: f"{r['regnal_year']} {r['ruler']}, p. {r['page']}")
def test_regnal_year(row):
    numbers = [int(n) for n in row["regnal_year"].split("&")]
    start, end, _ = regnal.regnal_year(RULERS[row["ruler"]], *numbers)
    calendar, when = printed(row["first_day"])
    first = c.to_jdn(calendar, *when)
    interrupted = INTERRUPTED.get((row["ruler"], row["regnal_year"]))
    if interrupted == "begins":
        assert start < first <= end
    else:
        assert start == first
    if row["last_day"]:
        calendar, when = printed(row["last_day"])
        if interrupted == "ends":
            assert start <= c.to_jdn(calendar, *when) < end
        else:
            assert end == c.to_jdn(calendar, *when)


def test_each_year_ends_the_day_before_the_next():
    for ruler in regnal.table("rulers"):
        years = regnal.series(ruler["id"])
        for number, (start, end, _) in years.items():
            assert start <= end
            if number + 1 in years:
                # Edward I's years changed at noon on 20 November (Wallis, p. 29, note 1).
                shared = ruler["id"] == "edward1"
                assert years[number + 1][0] == end + (0 if shared else 1), (ruler["name"], number)


def test_20_november_belongs_to_two_years_of_edward_i():
    day = c.to_jdn("julian", 1287, 11, 20)
    assert set(regnal.years_on(day)) == {("edward1", 15), ("edward1", 16)}


def test_easter_against_wallis():
    seen = 0
    for row in ROWS:
        for column in ("easter", "easter_new_style"):
            for text in filter(None, row[column].split(";")):
                if "?" in text:      # broken type: 14 Henry VI
                    continue
                calendar, when = printed(text, column == "easter_new_style")
                assert c.from_jdn(calendar, c.easter(calendar, when[0])) == when, row
                seen += 1
    assert seen >= 1023


def test_impossible_years_are_refused():
    for ruler, years in [("john", (19,)), ("mary1", (3,)), ("henry6", (45,)), ("jane", (2,)),
                         ("philip-mary", (1, 4)), ("alfred", (3,)), ("henry8", (3, 4))]:
        with pytest.raises(regnal.NoSuchYear):
            regnal.regnal_year(ruler, *years)


with open(ROOT / "tests" / "data" / "wallis_before_1066.csv", encoding="utf-8") as handle:
    EARLY = list(csv.DictReader(handle))


def test_every_ruler_before_1066_is_in_the_printed_list():
    english = {r["id"] for r in regnal.table("rulers") if r["place"] == "england"}
    ours = {r["ruler"] for r in regnal.table("reigns") if r["ruler"] in english and r["begins"][:7] < "1066-12"}
    assert ours == {r["ruler"] for r in EARLY}
    assert len(EARLY) == 22


@pytest.mark.parametrize("row", EARLY, ids=lambda r: r["ruler"])
def test_reigns_before_1066(row):
    """Wallis, p. 74, typed from the page image. Where only a year or a month is printed, the
    reign is given from its first day or to its last. Edmund Ironside follows Ethelred's death;
    Lent 1014 began on Ash Wednesday, 10 March."""
    found = [(r.date_from, r.date_to, r.status) for r in read(row["wording"]).readings]
    assert (row["earliest"], row["latest"], "approximate") in found


def test_a_day_in_the_years_of_the_rulers_of_its_time():
    said = lambda *date: [words for _, words, _ in regnal.reigns_on(c.to_jdn(*date))]
    assert regnal.reigns_on(c.to_jdn("gregorian", 2027, 1, 1)) == [("charles3", "1 January, 5 Charles III", True)]
    assert said("julian", 1338, 8, 17)[:2] == ["17 August, 12 Edward III", "17 August, 4 Pope Benedict XII"]
    assert said("julian", 1286, 11, 20)[0] == "20 November, 14 or 15 Edward I"
    assert said("julian", 1605, 1, 1)[0] == "1 January, 2 and 38 James I"
    assert said("julian", 500, 1, 1) == []
