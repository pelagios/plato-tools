"""Kings of Castile, Portugal, Sicily, Hungary and Bohemia, and two emperors at Constantinople."""
import csv
import pathlib
import sys

import pytest

ROOT = pathlib.Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "python"))
from historical_dates import read  # noqa: E402

# Where the clerk's number or weekday does not fit, or the words are not understood: see SCORES.md.
MISSED = {"south": {"9", "13", "14", "17", "19", "21", "28", "29", "32", "33", "35", "38"},
          "hungary": {"1", "9", "10", "12"}}


def days(words, **options):
    return [r.date_from for r in read(words, **options).readings]


@pytest.mark.parametrize("name", MISSED)
def test_real_dates(name):
    with open(ROOT / "tests" / "real_dates" / f"{name}.csv", encoding="utf-8") as handle:
        missed = {row["id"] for row in csv.DictReader(handle) if row["date"] not in days(row["wording"])}
    assert missed == MISSED[name]


@pytest.mark.parametrize("words,day", [
    ("1 Alfonso X", "1252-06-01"),
    ("1 Sancho I of Portugal", "1185-12-06"),               # Ribeiro, p. 101
    ("1 Roger II of Sicily", "1130-12-25"),                 # Kehr, p. 307
    ("1 Charles of Anjou", "1265-06-28"),                   # Del Giudice, p. 42
    ("1 Justinian", "0527-04-01"),                          # Novel 47
    ("1 Ottokar II of Bohemia", "1261-12-25"),              # Emler, p. 58
    ("1 John of Bohemia", "1311-02-02"),
    ("1 Wenceslas II of Bohemia", "1297-06-02"),
    ("1 Matthias Corvinus", "1458-01-24"),                  # Grotefend, p. 113
    ("1 George of Podebrady", "1458-05-08"),
    ("1 Maria Theresa", "1741-06-25"),                      # Grotefend, p. 114
])
def test_first_days(words, day):
    assert days(words) == [day]


def test_a_king_of_the_same_name_at_home_comes_first():
    assert days("3 Charles I") == ["1627-03-27"]
    assert days("3 Charles I of Hungary") == ["1303-01-01"]


def test_sicily_in_either_spelling():
    assert days("anno tertio regni Siciliae [Frederick II]") == days("anno tertio regni Sicilie [Frederick II]") != []


def test_a_doubtful_count_says_so():
    assert "No handbook" in read("5 Alfonso X").readings[0].assumptions[0]
