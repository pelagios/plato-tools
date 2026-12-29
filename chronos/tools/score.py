"""Score the reader on the real dates in tests/real_dates/.

    python tools/score.py            print the score, and each date that was missed

A date is right if the day the editor or the finder worked out is among the readings.
"""
import collections
import csv
import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "python"))
from historical_dates import read  # noqa: E402
from historical_dates.calendars import to_jdn  # noqa: E402
from historical_dates.tables import table  # noqa: E402

PLACES = {r["place"] for r in table("reforms")}


def rows(name):
    """(id, wording, options, the expected Julian Day Number, the expected date)"""
    with open(ROOT / "tests" / "real_dates" / f"{name}.csv", encoding="utf-8") as handle:
        for row in csv.DictReader(handle):
            options = {"year_given": row.get("year_given") or None}
            if row.get("place") in PLACES:
                options["place"] = row["place"]
            date = row.get("expected") or row["date"]
            calendar = row.get("calendar") or ("gregorian" if date >= "1752-09-14" else "julian")
            yield row["id"], row["wording"], options, to_jdn(calendar, *map(int, date.split("-"))), date


def score(name="england"):
    right, missed, sizes, total = 0, [], collections.Counter(), 0
    for identifier, wording, options, jdn, date in rows(name):
        result = read(wording, **options)
        total += 1
        sizes[len(result.readings)] += 1
        if any(r.jdn_from == r.jdn_to == jdn for r in result.readings):
            right += 1
        else:
            missed.append((identifier, wording, date,
                           result.refusal or ", ".join(r.date_from for r in result.readings)))
    return total, right, missed, sizes


if __name__ == "__main__":
    for name in ("england", "europe", "empire", "france", "south", "hungary"):
        total, right, missed, sizes = score(name)
        print(f"{name}: {right} of {total} right")
        print("readings given:", ", ".join(f"{n} for {sizes[n]}" for n in sorted(sizes)))
        for line in missed:
            print("missed:", " | ".join(line))
