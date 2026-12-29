"""The lists of rulers, against printed lists and against the rulers' own acts."""
import csv
import pathlib
import sys

import pytest

ROOT = pathlib.Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "python"))
from historical_dates import read, regnal  # noqa: E402
from historical_dates.tables import table  # noqa: E402


def rows_of(name):
    with open(ROOT / "tests" / name, encoding="utf-8", newline="") as handle:
        return list(csv.DictReader(handle))


REIGNS = {}
for _row in table("reigns"):
    REIGNS.setdefault((_row["ruler"], _row["series"]), []).append(_row)


# Popes.

POPES = rows_of("data/popes_grotefend.csv")


@pytest.mark.parametrize("row", POPES, ids=lambda r: r["ruler"])
def test_popes_counted_from_their_crowning(row):
    """Grotefend, Taschenbuch, pp. 119-124, typed from the page images. His p. 10 says that popes counted
    from the consecration or crowning. Nicolas says that Urban III counted from his election."""
    counted = "elected" if row["ruler"] == "pope-urbaniii" or not row["crowned"] else "crowned"
    first = REIGNS[row["ruler"], "main"][0]
    assert first["begins"] == row[counted] and first["first_year"] == "1"


def test_which_popes_have_no_second_reading():
    """Grotefend's page gives these four, but the copy typed for this test does not reach them."""
    ours = {ruler for ruler, _ in REIGNS if ruler.startswith("pope-")}
    assert ours - {r["ruler"] for r in POPES} == {
        "pope-leoix", "pope-victorii", "pope-stephenix", "pope-benedictx-antipope"}


# German kings, emperors and kings of France.

KINGS = {}
for _row in rows_of("data/kings_grotefend.csv"):
    KINGS.setdefault((_row["list"], _row["ruler"]), set()).add(_row["date"])


def printed(day):
    """A date as the typed list has it: four figures to the year, and the first of two days."""
    year, *rest = day.split("/")[0].split("-")
    return "-".join([year.zfill(4), *rest])


# Printed only as "Easter Sunday", which was 5 April in 1355 (Wallis, p. 31).
EASTER_CROWNING = ("empire-charles4", "imperial")


@pytest.mark.parametrize("key", [k for k, rows in REIGNS.items() if k[0].split("-")[0] in ("empire", "france")
                                 and rows[0]["source"].startswith("H. Grotefend")], ids=" ".join)
def test_kings_begin_and_end_as_printed(key):
    """Grotefend, Taschenbuch, pp. 111-115, typed from the page images by someone who had not seen our table.
    One ruler of his list must have both our first day and our last."""
    rows = REIGNS[key]
    begins, ends = printed(rows[0]["begins"]), printed(rows[-1]["ends"])
    if key == EASTER_CROWNING:
        begins = "1355"
    assert any(kind == key[0].split("-")[0] and {begins, ends} <= days for (kind, _), days in KINGS.items())


# Kings of France.

@pytest.mark.parametrize("row", rows_of("real_dates/france.csv"), ids=lambda r: f"{r['id']} {r['date']}")
def test_acts_of_the_kings_of_france(row):
    """Each act gives the year of grace beside the king's year, so it shows from which day he counted."""
    given = [r.date_from for r in read(row["wording"], place=row["place"]).readings]
    # The act of 9 September 1734 says 19, where every other act of Louis XV makes that day year 20.
    assert (row["date"] in given) == (row["id"] != "12")


# Every list.

# Rulers whose rows do not simply run on, each explained in its row's note.
BROKEN = {("edward3", "french"), ("henry6", "main")}
OTHER_DAY = {("john", "main"), ("edward3", "french"), ("mary1", "main"), ("william3", "main"),
             ("empire-charles5", "imperial")}


# A "reign" gives only the first and last days, with no count of years.
@pytest.mark.parametrize("key", [k for k in REIGNS if k[1] != "reign"], ids=" ".join)
def test_a_reign_runs_on_from_row_to_row(key):
    """A wrong year, day or number in one row of a reign leaves a gap or a second year of the same number."""
    rows, years = REIGNS[key], regnal.series(*key)
    # William III's own count begins in the sixth year of William and Mary; David II's records skip his exile.
    assert int(rows[0]["first_year"]) == {("william3", "main"): 6, ("scotland-davidii", "records"): 28}.get(key, 1)
    for one, two in zip(rows, rows[1:]):
        last = max(n for n, (_, _, row) in years.items() if row is one)
        end = regnal.bounds(one["ends_calendar"], one["ends"])[1]
        begins = regnal.bounds(two["calendar"], two["begins"])[0]
        assert ((int(two["first_year"]), begins) == (last + 1, end + 1)) == (key not in BROKEN)
    for row in rows:
        if row["anniversary"]:
            assert row["anniversary"] == row["begins"][-5:] or key in OTHER_DAY
    if key in BROKEN | OTHER_DAY:
        assert any(row["note"] for row in rows)
