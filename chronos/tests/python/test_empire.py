"""The German kings and emperors, who counted their years in more than one way."""
import csv
import pathlib
import sys

import pytest

ROOT = pathlib.Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "python"))
from historical_dates import read  # noqa: E402


def days(words, **options):
    return [r.date_from for r in read(words, **options).readings]


def test_the_score_on_real_dates():
    missed = []
    with open(ROOT / "tests" / "real_dates" / "empire.csv", encoding="utf-8") as handle:
        for row in csv.DictReader(handle):
            if row["date"] not in days(row["wording"], place="empire"):
                missed.append(row["id"])
    # In these two the clerk's year does not fit the days from which Grotefend says the years ran.
    assert missed == ["18", "28"]


def test_an_imperial_year_is_never_that_of_a_king_of_england():
    # Constitutiones 1, p. 483: Henry VI, 30 May 1191.
    assert days("III. Kal. Iun., anno regni eius XXII, imperii primo Henrici VI") == ["1191-05-30"]


def test_two_numbers_that_agree_settle_the_day():
    # Constitutiones 1, p. 237: 18 January 1158.
    assert days("XV. Kal. Febr., anno regni eius VI, imperii vero III Friderici I") == ["1158-01-18"]
    assert days("XV. Kal. Febr., imperii III Friderici I") == ["1158-01-18"]


def test_two_numbers_that_disagree_give_both_days_and_say_so():
    # Constitutiones 1, p. 287: 6 April 1162. His tenth year as king had ended on 8 March.
    result = read("VIII. Idus Aprilis, anno regni eius X, imperii vero VII Friderici I")
    assert [r.date_from for r in result.readings] == ["1161-04-06", "1162-04-06"]
    assert all("do not agree" in r.assumptions[0] and r.status == "disputed" for r in result.readings)
    # The document gives the year of grace too, and it settles the matter.
    assert days("VIII. Idus Aprilis 1162, anno regni eius X, imperii vero VII Friderici I") == ["1162-04-06"]


def test_a_number_that_may_be_either_gives_both():
    # Grotefend, p. 112: king from 9 December 1212, emperor from 22 November 1220.
    result = read("10 May 3 Frederick II")
    assert [r.date_from for r in result.readings] == ["1215-05-10", "1223-05-10"]
    assert "as king" in result.readings[0].assumptions[-1] and "as emperor" in result.readings[1].assumptions[-1]


def test_a_count_from_election_or_from_crowning():
    # Grotefend, p. 112: Albert I, elected 27 July 1298, crowned 24 August, "wavering between the two".
    assert days("10 August 5 Albert I") == ["1302-08-10", "1303-08-10"]
    assert days("10 September 5 Albert I") == ["1302-09-10"]


def test_charles_v_counted_as_emperor_from_his_election_after_1530():
    # Grotefend, p. 113.
    assert days("10 May imperii 20 Charles V") == ["1539-05-10"]


def test_the_henries_of_england_and_of_the_empire():
    assert days("10 May 3 Henry III") == ["1219-05-10"]
    assert days("10 May 3 Henry III", home="empire") == ["1042-05-10", "1049-05-10"]
    assert days("10 May, year 3 of the Emperor Henry III") == ["1042-05-10", "1049-05-10"]


@pytest.mark.parametrize("words, why", [
    ("10 May 3 imperii 40 Frederick II", "from 1 to 31"),
    ("10 May 12 Edward III imperii 3", "No years as emperor are recorded for Edward III"),
    ("10 May imperii 3", "not named"), ("10 May imperii Frederick II", "is missing")])
def test_what_is_refused(words, why):
    assert why in read(words).refusal


def test_the_emperor_changed_calendar_in_january_1584():
    # Ginzel, vol. 3, p. 268: he dated by the New Style from 6/17 January 1584.
    assert read("10 January 1584", place="empire").refusal
    assert read("17 January 1584", place="empire").readings[0].calendar == "gregorian"


def test_the_west_frankish_kings():
    # Grotefend, p. 114: Odo from 13 January 888.
    assert days("1 May 2 Odo") == ["0889-05-01"]
