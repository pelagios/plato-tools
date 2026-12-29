"""Dates of Japan, China, Korea and Vietnam. The dates from outside are in tests/vectors/east.json."""
import csv
import pathlib
import re
import sys

import pytest

ROOT = pathlib.Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "python"))
from historical_dates import calendars as c, east, find, read, write_in  # noqa: E402
from historical_dates.tables import table  # noqa: E402

TABLES = {r["id"]: r for r in table("east_month_tables")}


with open(ROOT / "tests" / "data" / "east_days.csv", encoding="utf-8") as _handle:
    DAYS = list(csv.DictReader(_handle))


@pytest.mark.parametrize("row", [r for r in DAYS if not r["set_aside"]], ids=lambda r: f"{r['country']} {r['event']}")
def test_days_from_outside(row):
    """Month and day of the moon with the western day beside it, as printed elsewhere.

    Where the source does not say which western calendar it uses, either will do: the two are
    five to twelve days apart, so a wrong month table could not pass by it except by accident.
    """
    calendars = [row["calendar"]] if row["calendar"] != "unstated" else ["julian", "gregorian"]
    wanted = (int(row["month"]), bool(int(row["leap"])), int(row["day"]))
    found = {tuple(date[2:5]) for name in calendars
             for date in east.from_jdn(row["country"], c.to_jdn(name, *map(int, row["western"].split("-"))))}
    assert wanted in found, (row["quote"], found)


def test_the_days_set_aside_are_few_and_explained():
    aside = [r for r in DAYS if r["set_aside"] and "No month table" not in r["set_aside"]]
    assert len(aside) <= len(DAYS) / 10


def test_each_year_follows_the_one_before():
    """A month of the wrong length, or a year begun on the wrong day, would break the chain."""
    joined = 0
    for row in table("east_months"):
        this, after = (east.months(row["table"], int(row["year"]) + n) for n in (0, 1))
        assert 353 <= this[-1][3] - this[0][2] + 1 <= 385 or row["table"].startswith("china_0") or \
            row["table"] == "china_0689", row
        assert sum(leap for _, leap, _, _ in this) <= 1, row
        if after and not TABLES[row["table"]]["other_of"]:
            assert after[0][2] == this[-1][3] + 1, row
            joined += 1
    assert joined > 5800


def test_each_month_begins_near_a_new_moon():
    """The mean new moon of 6 January 2000 (JD 2451550.1, J. Meeus, Astronomical Algorithms, ch. 49)."""
    for row in table("east_months"):
        for _, _, first, _ in east.months(row["table"], int(row["year"])):
            age = (first - 2451550.1) % 29.530589
            assert min(age, 29.530589 - age) < 2.6, row


def test_every_era_has_months_and_an_order():
    late = []
    for era in table("east_eras"):
        first, last, _ = east._reach(era["id"])
        assert last is None or last >= first, era["id"]
        year = max(int(era["first_year"]), east._year_of(era, first))
        name = east.month_table(era, year)
        assert name == "gregorian" or name in TABLES, era["id"]
        assert era["name"] or era["han"], era["id"]
        if name != "gregorian" and year < 1884:
            assert east.months(name, year), era["id"]
            begins = int(era["begins"][:5] if era["begins"][0] == "-" else era["begins"][:4])
            # A successor state or a second reign may go on with a count begun by another.
            if abs(int(era["first_year"]) - begins) > 1:
                late.append(era["id"])
    assert len(late) <= 17, late


def test_the_sources_are_named():
    for name in ("east_eras", "east_month_tables", "han_variants", "stems_branches"):
        for row in table(name):
            assert row["source"].strip() and row["source_place"].strip(), row


def test_both_courts_of_the_fourteenth_century():
    """1378 was Kōryaku's year before, Eiwa 4, in the north and Tenju 4 in the south (Bramsen, p. 39)."""
    assert "northern court" in read("Eiwa 4").readings[0].explanation
    assert "Tenju 4" in read("Eiwa 4").readings[0].explanation
    assert "Eiwa 4" in read("Tenju 4, Japan").readings[0].explanation
    said = write_in("japan", c.to_jdn("julian", 1378, 7, 1))
    assert "Eiwa 4" in said and "Tenju 4" in said


@pytest.mark.parametrize("words,why", [
    ("Tenpō 17", "only 15 years"),
    ("明治5年12月3日", "given up after 31 December 1872"),
    ("5 March Tenpō 3", "old calendar"),
    ("Tenshō 10, leap 6th month, day 2", "Tenshō 10 had no leap month"),
    ("天正十年六月三十一日", "had only"),
    ("これは日付ではない", "No era"),
])
def test_refusals(words, why):
    result = read(words)
    assert not result.readings and why in result.refusal


def test_an_english_word_is_not_an_era():
    for words in ("Wu 3", "the 3rd year of the reign", "Tai 4"):
        assert not read(words).readings
    assert not [r for _, _, x in find("In May 1605 the 3 men met on 4 June 1605.") for r in x.readings
                if "Japan" in r.explanation or "China" in r.explanation]


def test_dates_in_running_text():
    text = "本能寺の変は天正十年六月二日（1582年6月21日）に起こった。寛永十四年十月廿五日、島原。"
    assert [text[a:b] for a, b, _ in find(text)] == ["天正十年六月二日", "寛永十四年十月廿五日"]
    text = "He died in Tenshō 10, 6th month, day 2, and was buried later."
    assert [text[a:b] for a, b, _ in find(text)] == ["Tenshō 10, 6th month, day 2"]


def test_every_day_there_and_back():
    """Every 29th day of every era gives a date that leads back to it."""
    missing = 0
    for era in table("east_eras"):
        first, last, _ = east._reach(era["id"])
        for jdn in range(first, (last or first + 3000) + 1, 29):
            mine = [d for d in east.from_jdn(era["country"], jdn) if d[0] == era["id"]]
            missing += not mine
            for date in mine:
                assert east.to_jdn(*date) == jdn, (era["id"], jdn)
    assert missing < 900        # Vietnam after 1883, and a few eras set down a year late


# Dates in tests/real_dates/east.csv that the reader does not give, and why.
MISSED = {
    "2": "Kōgyoku's years began before the first table of months, 645",
    "12": "the page has 7 March; the 13th of that month was 1 March", "24": "the page has September for October",
    "55": "the page gives the first day of the battle in the western calendar and the last in the eastern",
    "64": "the western date is that of his birth", "96": "before the first table of months", "97": "before the first table of months",
    "104": "the page's two dates are six weeks apart", "105": "words of the sentence stand before the date",
    "122": "a word of the sentence stands before the date, and the years before the first era are not known",
    "129": "the years of the Mongol khans are not known", "130": "the years of the Mongol khans are not known",
    "138": "the page has 1407 for 1408", "153": "the page is two days out by every table",
}


def test_real_dates():
    """The first run gave 128 of the 156. 1582 and later are Gregorian; seven earlier ones are, unsaid, Gregorian too."""
    missed, carried = set(), 0
    with open(ROOT / "tests" / "real_dates" / "east.csv", encoding="utf-8") as handle:
        for row in csv.DictReader(handle):
            sign = -1 if row["date"].startswith("-") else 1
            year, month, day = map(int, row["date"].lstrip("-").split("-"))
            usual = "julian" if (sign * year, month, day) < (1582, 10, 15) else "gregorian"
            found = {r.jdn_from for r in read(row["wording"]).readings if r.jdn_from == r.jdn_to}
            if c.to_jdn(usual, sign * year, month, day) not in found:
                if c.to_jdn("gregorian", sign * year, month, day) in found:
                    carried += 1
                else:
                    missed.add(row["id"])
    assert missed == set(MISSED)
    assert carried <= 7


# Months numbered otherwise than 1 to 12, all known from history: the calendar of Wei in 237,
# and that of the empress Wu, whose year began with the 11th month (written here 1, 13, 14, 2...).
ODD_YEARS = {("china_0237_zhang", 237): [1, 2, *range(4, 13)], ("china_0689_zhang", 689): list(range(1, 11)),
             ("china_0689_zhang", 700): [1, 13, 14, *range(2, 13)]}


def test_the_months_of_a_year_are_in_order():
    for row in table("east_months"):
        plain, before = [], 0
        for number, leap in re.findall(r"(\d+)(\+?)[SL]", row["months"]):
            if leap:
                assert int(number) == before, row
            else:
                plain.append(int(number))
            before = int(number)
        usual = [1, 13, 14, *range(2, 11)] if row["table"].startswith("china_0689") else list(range(1, 13))
        assert plain == ODD_YEARS.get((row["table"], int(row["year"])), usual), row


def test_an_era_begins_in_its_first_year():
    """Some rulers went on counting the years of an era that others had begun, and six eras were proclaimed
    for the year to come. Every other era has its first day in its first year."""
    carried, ahead = set(), set()
    for era in table("east_eras"):
        away = int(era["first_year"]) - east._year_of(era, east._reach(era["id"])[0])
        if away:
            (ahead if away == 1 else carried).add(era["id"])
    assert ahead == {"china_tianyou_1354", "china_kaixi_1367", "china_shaowu_1647", "china_honghua_1679",
                     "korea_myeongjong_1171", "vietnam_dong_khanh_1886"}
    assert carried == {
        "china_jianxing_313_2", "china_shengping_357_2", "china_tianyou_904_2", "china_tiande_943_2", "china_tianyou_904_3",
        "china_tianfu_901_2", "china_tianyou_904_4", "china_tianfu_936_2", "china_qianyou_948_2", "china_tianhui_1123",
        "china_zhiyuan_1264_2", "china_chongzhen_1628_2", "korea_taejo_918", "korea_gwangjong_950",
        "korea_chungnyeol_1275_2", "vietnam_era_1778"}


def test_the_cycle_of_sixty_is_in_order():
    for kind, size in (("stem", 10), ("branch", 12)):
        assert [int(r["number"]) for r in table("stems_branches") if r["kind"] == kind] == list(range(1, size + 1))


def test_the_first_day_of_an_era_against_a_second_table():
    """tests/data/era_days.csv has the days that Morgan's table gives; ours come from Suga's. Where the
    two differ, the era is marked disputed and says what the other table has."""
    eras, count = {r["id"]: r for r in table("east_eras")}, 0
    with open(ROOT / "tests" / "data" / "era_days.csv", encoding="utf-8") as handle:
        for row in csv.DictReader(handle):
            era = eras[row["era"]]
            if era["status"] == "verified":
                assert era["begins"] == row["begins"], era["id"]
            else:
                assert era["status"] == "disputed" and row["begins"] in era["other_source"], era["id"]
            count += 1
    # Where the very number of the year is disputed, test_western_xia_against_a_chronicle has the evidence.
    assert count == sum(r["status"] in ("verified", "disputed") and not r["other_first_year"] for r in table("east_eras")) > 600


def test_an_approximate_era_begins_with_a_month_or_a_year():
    """Where only the year or the month is known, the note says so and its first day is taken."""
    odd = []
    for era in table("east_eras"):
        if era["status"] != "approximate" or "first day is taken" not in era["note"]:
            continue
        jdn = east._reach(era["id"])[0]
        year = east._year_of(era, jdn)
        rows = east.months(east.month_table(era, year), year)
        if not rows:                         # the year after the last one in the table
            firsts = {east.months(east.month_table(era, year - 1), year - 1)[-1][3] + 1}
        else:
            firsts = {r[2] for r in (rows[:1] if "Only the year" in era["note"] else rows)}
        if jdn not in firsts:
            odd.append((era["id"], era["begins"]))
    assert not odd, odd


def test_western_xia_against_a_chronicle():
    """The chronicle heads each year with the year of the Liao or the Jin and that of Western Xia, side by side."""
    with open(ROOT / "tests" / "data" / "xia_years.csv", encoding="utf-8") as handle:
        rows, wrong = list(csv.DictReader(handle)), []
    for row in rows:
        beside = {r.date_from[:4] for r in read(row["beside"]).readings}
        if not beside & {r.date_from[:4] for r in read(row["xia"]).readings}:
            wrong.append((row["xia"], row["beside"]))
    assert not wrong, wrong
    assert len(rows) > 120


def test_a_first_year_that_the_sources_dispute():
    """A stele at Wuwei was set up in Tianyou min'an 5, 1094 (https://m.maigoo.com/citiao/139943.html).
    The chronicle's count makes that year 1095. Both are given, and said to be disputed."""
    readings = read("天祐民安五年").readings
    assert [r.date_from[:4] for r in readings] == ["1094", "1095"]
    for reading in readings:
        assert reading.status == "disputed" and "sources disagree on the first year" in reading.assumptions[-1]


def test_tianhan_of_han():
    """Li Ling was defeated in Tianhan 2, 99 BC (https://en.wikipedia.org/wiki/Li_Ling)."""
    assert [r.date_from for r in read("天漢二年").readings] == ["-0098-01-28"]
