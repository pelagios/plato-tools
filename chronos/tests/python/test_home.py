"""`home`: the place meant where neither the question nor the ruler names one."""
import pathlib
import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[2] / "python"))
from historical_dates import read  # noqa: E402


def days(words, **options):
    return [r.date_from for r in read(words, **options).readings]


def test_the_day_after_the_change_differs_by_home():
    # France went from 9 to 20 December 1582 (Ginzel); England kept the old calendar until 1752.
    assert read("15 December 1582", home="france").refusal
    assert [r.calendar for r in read("25 December 1582", home="france").readings] == ["gregorian"]
    assert [r.calendar for r in read("25 December 1582").readings] == ["julian"]


def test_a_ruler_wins_over_home():
    wanted = days("10 June 12 Edward III")
    assert wanted == ["1338-06-10"] and days("10 June 12 Edward III", home="france") == wanted
    assert read("10 June 12 Edward III", home="france").readings[0].place == "england"


def test_a_stated_place_wins_over_home():
    assert days("10 February 1600", place="scotland", home="venice") == days("10 February 1600", place="scotland")


def test_home_chooses_between_rulers_of_one_name():
    # James I of Scotland reigned from 1406, James I of England from 1603.
    assert days("10 June 2 James I") == ["1604-06-10"]
    assert days("10 June 2 James I", home="scotland") == ["1407-06-10"]
    assert "Scotland is meant" in " ".join(read("10 June 2 James I", home="scotland").readings[0].assumptions)


def test_an_unknown_home_is_refused():
    assert "atlantis" in read("10 June 1300", home="atlantis").refusal


def test_place_of_a_reading():
    assert read("10 June 1300").readings[0].place == "england"
    assert read("10 June 1300", home="venice").readings[0].place == "venice"
    assert read("10 June 1190x1199", home="france").readings[0].place == "france"
