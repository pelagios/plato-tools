"""The month before the day, as the margins of the Calendar of Patent Rolls, Henry III, print it.

"July 3" was once taken for Pope Julius III.
"""
import calendar as names
import pathlib
import sys

import pytest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[2] / "python"))
from historical_dates import read  # noqa: E402

NUMERALS = ["", "i", "ii", "iii", "iv", "v", "vi", "vii", "viii", "ix", "x"]


@pytest.mark.parametrize("month", range(1, 13))
@pytest.mark.parametrize("year", [1233, 1505, 1552])
def test_month_then_day(month, year):
    for day in range(1, 29):
        for name in (names.month_name[month], names.month_abbr[month]):
            wanted = {r.date_from for r in read(f"{day} {name} {year}").readings}
            assert wanted, (day, name, year)
            forms = [str(day)] + ([NUMERALS[day], NUMERALS[day].upper()] if day <= 10 else [])
            for form in forms:
                result = read(f"{name} {form} {year}")
                assert {r.date_from for r in result.readings} == wanted, (name, form, year, result.refusal)


def test_pope_julius_is_still_known():
    assert read("3 Julius II").readings[0].date_from.startswith("1505-11")
    assert read("3 Pope Julii II").readings[0].date_from.startswith("1505-11")


@pytest.mark.parametrize("words,day", [
    # 1 Mary ran from 19 July 1553 to 5 July 1554: Wallis, p. 37.
    ("10 June 1 Mar", "1554-06-10"), ("10 June, 1 Mar.", "1554-06-10"), ("Monday after Easter 1 Mar", "1554-03-26"),
])
def test_mar_is_also_queen_mary(words, day):
    assert [r.date_from for r in read(words).readings] == [day]


def test_mar_with_a_year_is_the_month():
    assert {r.date_from for r in read("1 Mar 1552").readings} == {"1552-03-01", "1553-03-01"}
