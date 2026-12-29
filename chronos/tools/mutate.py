"""Spoil one value in a table at a time and see whether any test notices.

    python tools/mutate.py [how many per table] [table ...]

A value that no test notices is one that could be wrong without our knowing. The tables on
disk are never touched: each trial runs on a copy.
"""
import collections
import concurrent.futures
import csv
import pathlib
import random
import re
import shutil
import subprocess
import sys
import tempfile

ROOT = pathlib.Path(__file__).resolve().parents[1]
# The columns that decide an answer. The others say where a value came from.
MATTERS = {
    "months": ["days", "days_leap", "month"],
    "reforms": ["last_old", "first_new"],
    "reigns": ["begins", "ends", "anniversary", "first_year"],
    "double_years": ["first_series", "second_series"],
    "feasts": ["rule", "used_from", "used_until"],
    "around_feasts": ["from", "to"],
    "law_terms": ["begins", "ends", "used_from", "used_until"],
    "year_begins": ["begins", "used_from", "used_until"],
    "exchequer_years": ["begins", "year"],
    "year_styles": ["begins"],
    "easters": ["year", "easter"],
    "eras": ["ad_less_era", "begins"],
    "indictions": ["begins"],
    "calendars": ["epoch", "valid_from", "valid_to"],
    "year_starts": ["year", "begins", "ends"],
    "seasons": ["begins", "ends", "weeks"],
    "numerals": ["value"],
    "east_eras": ["begins", "first_year"],
    "east_months": ["begins", "months"],
    "stems_branches": ["number"],
    "indian_rules": ["value"],
    "indian_eras": ["ad_offset", "first_month"],
    "indian_words": ["number"],
}


def spoil(value, pick):
    """The same value with one number moved by one."""
    numbers = list(re.finditer(r"\d+", value))
    if not numbers:
        return value[::-1] if len(value) > 1 else value + "x"
    spot = pick.choice(numbers)
    n = int(spot[0])
    new = n + 1 if n < 2 or pick.random() < 0.5 else n - 1
    return f"{value[:spot.start()]}{new:0{len(spot[0])}d}{value[spot.end():]}"


def trial(job):
    """Spoil one value in a fresh copy and run the tests there. Returns the job and whether they noticed."""
    name, i, column, seed = job
    with tempfile.TemporaryDirectory() as folder:
        copy = pathlib.Path(folder) / "copy"
        shutil.copytree(ROOT, copy, ignore=shutil.ignore_patterns(
            ".git", ".venv", "node_modules", "seed", "shots", "__pycache__", ".pytest_cache"))
        path = copy / "data" / f"{name}.csv"
        with open(path, encoding="utf-8", newline="") as handle:
            rows = list(csv.DictReader(handle))
        old = rows[i][column]
        rows[i][column] = spoil(old, random.Random(seed))
        with open(path, "w", encoding="utf-8", newline="") as handle:
            writer = csv.DictWriter(handle, list(rows[0]), lineterminator="\n")
            writer.writeheader()
            writer.writerows(rows)
        # The checks that the made files are up to date would notice anything, and prove nothing.
        run = subprocess.run(
            [sys.executable, "-m", "pytest", "-q", "-x", "-p", "no:cacheprovider", "-k",
             "not up_to_date and not both_languages" + ("" if name == "months" else " and not every_day")],
            cwd=copy, capture_output=True, text=True)
        # 1 means that a test failed; 2 that a file of tests would not even load, which is noticing too.
        assert run.returncode in (0, 1, 2), run.stdout[-500:] + run.stderr[-500:]
        first = " ".join(list(rows[i].values())[:3])[:70]
        return name, run.returncode != 0, f"{name}: {first}: {column} {old} -> {rows[i][column]}"


def main(count, names):
    pick, jobs = random.Random(1), []
    for name in names or MATTERS:
        with open(ROOT / "data" / f"{name}.csv", encoding="utf-8", newline="") as handle:
            rows = list(csv.DictReader(handle))
        places = [(i, column) for i, row in enumerate(rows) for column in MATTERS[name] if row[column]]
        jobs += [(name, i, column, pick.random()) for i, column in pick.sample(places, min(count, len(places)))]
    tally, unseen = collections.Counter(), []
    with concurrent.futures.ThreadPoolExecutor(6) as pool:
        for name, noticed, words in pool.map(trial, jobs):
            tally[name, noticed] += 1
            unseen += [] if noticed else [words]
    for name in names or MATTERS:
        print(f"{name}: {tally[name, True]} noticed, {tally[name, False]} not")
    print(f"\nIn all {sum(n for (_, seen), n in tally.items() if seen)} of {len(jobs)} were noticed. Not noticed:", *unseen, sep="\n  ")


if __name__ == "__main__":
    arguments = sys.argv[1:]
    how_many = int(arguments.pop(0)) if arguments and arguments[0].isdigit() else 10
    main(how_many, arguments)
