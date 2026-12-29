"""An answer should say what it assumes only if the assumption makes a difference.

Bond, Handy-Book, p. 91: in England the year was reckoned from 25 March and from Christmas until
1066, from 1 January from 1067 to 1155, and from 25 March to 1751.
"""
import pathlib
import sys

import pytest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[2] / "python"))
from historical_dates import read  # noqa: E402


@pytest.mark.parametrize("words", ["18 Sep 1066", "14 October 1066", "18 September 1050", "1 May 1000",
                                   "18 September 1300", "3 June 1100"])
def test_a_day_that_every_custom_puts_in_the_same_year(words):
    [reading] = read(words).readings
    assert reading.assumptions == () and reading.status == "verified"


@pytest.mark.parametrize("words,days", [
    ("10 February 1050", {"1050-02-10", "1051-02-10"}),         # from 1 January or Christmas; from 25 March
    ("26 December 1050", {"1050-12-26", "1049-12-26"}),         # from 1 January or 25 March; from Christmas
])
def test_a_day_that_the_customs_put_in_different_years(words, days):
    readings = read(words).readings
    assert {r.date_from for r in readings} == days
    assert all(r.assumptions for r in readings)


def test_no_note_says_that_a_custom_is_assumed_which_was_not_one():
    for place in (None, "france", "castile", "aragon", "portugal", "scotland", "venice"):
        for year in (900, 1050, 1200, 1300, 1450, 1565, 1700, 1850):
            for reading in read(f"18 September {year}", place=place).readings:
                assert "is assumed here" not in " ".join(reading.assumptions)


def test_france_after_1564():
    """Ginzel: ordered from 1564; the Parliament of Paris followed in 1567."""
    assert [r.assumptions for r in read("10 February 1850", place="france").readings] == [()]
    [early] = read("10 February 1565", place="france").readings
    assert "Parliament of Paris" in early.assumptions[0]
    assert read("10 June 1565", place="france").readings[0].assumptions == ()


def test_the_custom_named_is_one_that_was_used():
    """No English custom before 1067 began the year on 1 January, so an answer must not rest on it alone."""
    for words in ("10 January 1066", "10 February 1050"):
        for reading in read(words).readings:
            assert "1 January" not in " ".join(reading.assumptions)
