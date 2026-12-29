"""Numbers in words, the places that open a dating clause, and David II's years."""
import pathlib
import sys

import pytest

ROOT = pathlib.Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "python"))
sys.path.insert(0, str(ROOT / "tools"))
from historical_dates import read  # noqa: E402
from historical_dates.reader import join_numbers  # noqa: E402
from score import score  # noqa: E402


@pytest.mark.parametrize("words,figures", [
    ("millesimo quadringentesimo tricesimo primo", "1431"), ("mil quatre cens et huit", "1408"),
    ("mil quatre cens et vingt et ung", "1421"), ("mil iiiic xxi", "1421"), ("m cccc xxxvii", "1437"),
    ("mil et docientos et noventa et dos", "1292"), ("tertio decimo", "13"), ("decimo octauo", "18"),
    ("diez et ocho", "18"), ("mil neuf cent quatre vingt dix neuf", "1999"), ("mil sept cent soixante treize", "1773"),
    ("mcccc xxx", "1430"), ("xliie", "xlii"),
    # two numbers that stand together are not one
    ("nonagesimo nono nono die", "99 nono die"),
    # words that mean something else in a date
    ("octave", "octave"), ("die", "die"), ("sept", "sept"), ("the octave of", "the octave of"),
])
def test_numbers_in_words(words, figures):
    assert " ".join(join_numbers(words.split())) == figures


def test_a_place_is_left_out_and_named():
    [reading] = read("Given at Westminster 3 May 1300").readings
    assert reading.date_from == "1300-05-03" and "westminster" in reading.assumptions[0]


@pytest.mark.parametrize("words", [
    "Blubber 1300", "Given at Westminster on the feast of St Blubber 1300", "Dat. in festo Blubberis 1300",
    "Datum in crastino Blubber anno 1300", "the eve of Blubber, 3 May 1300", "at Blubber 1300"])
def test_an_unknown_feast_is_never_taken_for_a_place(words):
    assert read(words).refusal and not read(words).readings


def test_david_ii_after_1357():
    """Nicolas, pp. 337-338: after 1357 the years in his records run one short."""
    assert [r.date_from for r in read("27 July 37 David II").readings] == ["1365-07-27", "1366-07-27"]
    assert [r.date_from for r in read("27 July 37 David II, 1366").readings] == ["1366-07-27"]
    assert [r.date_from for r in read("20 July 20 David II").readings] == ["1348-07-20"]


@pytest.mark.parametrize("name", ["england", "europe"])
def test_real_dates(name):
    total, right, missed, _ = score(name)
    assert right == total, missed
