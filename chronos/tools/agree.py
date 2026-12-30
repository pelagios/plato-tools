"""Compare the Python and JavaScript calendars over many dates.

    python tools/agree.py                 100,000 random days in each calendar, and the edges
    python tools/agree.py japan china     only these

In a calendar that is offered for fewer days than that, every one of its days is compared as well.

This shows only that the two agree, not that either is right.
"""
import concurrent.futures
import pathlib
import random
import subprocess
import sys

ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "python"))
from historical_dates import calendars as c, east, indian, other, regnal  # noqa: E402
from historical_dates.tables import table  # noqa: E402

SWEDISH_JS = """
import { loadTables } from "%s/js/tables.mjs";
import * as c from "%s/js/calendars.mjs";
import fs from "node:fs";
await loadTables();
const out = [];
for (const line of fs.readFileSync(0, "utf8").trim().split("\\n")) {
  const jdn = Number(line.split(" ")[1]), date = c.fromJdn("swedish", jdn);
  out.push([...date, c.toJdn("swedish", ...date), c.iso("swedish", jdn)].join(" "));
}
console.log(out.join("\\n"));
""" % (ROOT.as_uri(), ROOT.as_uri())

INDIAN_JS = """
import { loadTables } from "%s/js/tables.mjs";
import * as indian from "%s/js/indian.mjs";
import fs from "node:fs";
await loadTables();
const out = [];
for (const line of fs.readFileSync(0, "utf8").trim().split("\\n")) {
  const [id, n] = line.split(" "); const jdn = Number(n), date = indian.fromJdn(id, jdn);
  out.push(date ? [date[0], date[1], date[2] ? 1 : 0, date[3], ...indian.toJdns(id, ...date), indian.writeIn(id, jdn)].join(" ") : "none");
}
console.log(out.join("\\n"));
""" % (ROOT.as_uri(), ROOT.as_uri())

EAST_JS = """
import { loadTables } from "%s/js/tables.mjs";
import * as east from "%s/js/east.mjs";
import fs from "node:fs";
await loadTables();
const out = [];
for (const line of fs.readFileSync(0, "utf8").trim().split("\\n")) {
  const [country, n] = line.split(" "); const jdn = Number(n), dates = east.fromJdn(country, jdn);
  out.push(dates.length ? [...dates.map(d => [d[0], d[1], d[2], d[3] ? 1 : 0, d[4], east.toJdn(...d)].join(" ")),
    east.writeIn(country, jdn)].join(" | ") : "none");
}
console.log(out.join("\\n"));
""" % (ROOT.as_uri(), ROOT.as_uri())


REGNAL_JS = """
import { loadTables } from "%s/js/tables.mjs";
import { reignsOn } from "%s/js/regnal.mjs";
import fs from "node:fs";
await loadTables();
console.log(fs.readFileSync(0, "utf8").trim().split("\\n").map(line => reignsOn(Number(line.split(" ")[1]))
  .map(r => [r.ruler, r.said, r.open ? 1 : 0].join(" ")).join("; ") || "none").join("\\n"));
""" % (ROOT.as_uri(), ROOT.as_uri())

OTHER_JS = """
import { loadTables } from "%s/js/tables.mjs";
import * as other from "%s/js/other.mjs";
import fs from "node:fs";
await loadTables();
const out = [];
for (const line of fs.readFileSync(0, "utf8").trim().split("\\n")) {
  const [calendar, n] = line.split(" "); const jdn = Number(n);
  const date = other.fromJdn(calendar, jdn);
  out.push(date ? [...date, other.toJdn(calendar, ...date), other.writeIn(calendar, jdn)].join(" ") : "none");
}
console.log(out.join("\\n"));
""" % (ROOT.as_uri(), ROOT.as_uri())

JS = """
import { loadTables } from "%s/js/tables.mjs";
import * as c from "%s/js/calendars.mjs";
import fs from "node:fs";
await loadTables();
const out = [];
for (const line of fs.readFileSync(0, "utf8").trim().split("\\n")) {
  const [calendar, n] = line.split(" "); const jdn = Number(n);
  const [y, m, d] = c.fromJdn(calendar, jdn);
  out.push([y, m, d, c.toJdn(calendar, y, m, d), c.weekday(jdn), c.dominicalLetters(calendar, y),
    c.goldenNumber(y), c.easter(calendar, y), c.iso(calendar, jdn)].join(" "));
}
console.log(out.join("\\n"));
""" % (ROOT.as_uri(), ROOT.as_uri())


def line(calendar, jdn):
    y, m, d = c.from_jdn(calendar, jdn)
    return " ".join(map(str, (
        y, m, d, c.to_jdn(calendar, y, m, d), c.weekday(jdn), c.dominical_letters(calendar, y),
        c.golden_number(y), c.easter(calendar, y), c.iso(calendar, jdn))))


def edges(calendar):
    """New Year, Lady Day, the days round every leap day, and the reform gaps."""
    for year in range(-4712, 10000, 1):
        yield c.to_jdn(calendar, year, 1, 1)
        yield c.to_jdn(calendar, year, 12, 31)
        yield c.to_jdn(calendar, year, 2, 28) + 1
        yield c.to_jdn(calendar, year, 3, 25)
    yield from range(2299155, 2299167)
    yield from range(2361215, 2361227)


def other_line(calendar, jdn):
    date = other.from_jdn(calendar, jdn)
    if not date:
        return "none"
    return " ".join(map(str, (*date, other.to_jdn(calendar, *date), other.write_in(calendar, jdn))))


def east_line(country, jdn):
    dates = east.from_jdn(country, jdn)
    if not dates:
        return "none"
    return " | ".join([" ".join(map(str, (d[0], d[1], d[2], int(d[3]), d[4], east.to_jdn(*d)))) for d in dates]
                      + [east.write_in(country, jdn)])


def indian_line(identifier, jdn):
    date = indian.from_jdn(identifier, jdn)
    if not date:
        return "none"
    year, month, added, day = date
    days = indian.to_jdns(identifier, *date)
    assert jdn in days, (identifier, jdn, date, days)
    return " ".join(map(str, (year, month, int(added), day, *days, indian.write_in(identifier, jdn))))


def eastern_days(country, pick):
    """Random days among those that the eras of a country reach, and the ends of each era."""
    spans = [east._reach(r["id"])[:2] for r in table("east_eras") if r["country"] == country]
    spans = [(a, b if b is not None else c.to_jdn("gregorian", 2026, 12, 31)) for a, b in spans]
    first, last = min(a for a, _ in spans), max(b for _, b in spans)
    days = [pick.randint(first, last) for _ in range(100000)]
    return days + [n for a, b in spans for n in (a - 1, a, b, b + 1)]


def reach(calendar):
    """The first and last day of each stretch of years for which a calendar is offered."""
    row = other.calendar_row(calendar)
    years = [int(r["year"]) for r in table("year_starts") if r["calendar"] == calendar]
    if years:
        return [(other.year_start(calendar, y), other.year_end(calendar, y)) for y in years]
    return [(other.year_start(calendar, int(row["valid_from"])), other.year_end(calendar, int(row["valid_to"])))]


def swedish(jdn):
    date = c.from_jdn("swedish", jdn)
    return " ".join(map(str, (*date, c.to_jdn("swedish", *date), c.iso("swedish", jdn))))


def regnal_line(_, jdn):
    return "; ".join(f"{ruler} {said} {int(still)}" for ruler, said, still in regnal.reigns_on(jdn)) or "none"


def compare(calendar):
    pick = random.Random(f"1752 {calendar}")
    if calendar in c.CALENDARS:
        script, ours = JS, line
        days = [pick.randrange(0, c.to_jdn("gregorian", 9999, 12, 31) + 1) for _ in range(100000)]
        days += list(edges(calendar))
        least = len(days)
    elif calendar == "regnal":
        # Every ruler is asked of each day, so fewer days: the ends of each reign, some of the years, and days at random.
        script, ours = REGNAL_JS, regnal_line
        first, last = c.to_jdn("julian", 751, 1, 1), c.to_jdn("gregorian", 2026, 12, 31)
        spans = [(start, end) for r in table("rulers") for start, end, _ in regnal.series(r["id"]).values() if end <= last]
        days = [n for start, end in pick.sample(spans, 1200) for n in (start - 1, start, end, end + 1)]
        days += [pick.randint(first, last) for _ in range(4000)]
        least = 8000
    elif calendar in indian.WRITTEN:
        script, ours = INDIAN_JS, indian_line
        first, last = c.to_jdn("julian", indian.FIRST, 4, 1), c.to_jdn("gregorian", indian.LAST, 12, 31)
        days = [pick.randint(first, last) for _ in range(100000)] + [first - 1, first, last, last + 1]
        least = 60000 if calendar in ("bengali", "kollam") else 100000      # these begin in AD 594 and 825
    elif calendar in east.COUNTRIES:
        # Between two eras, and where no table of months has been found, neither should answer.
        script, ours, days = EAST_JS, east_line, eastern_days(calendar, pick)
        least = 90000
    else:
        script, ours = (OTHER_JS, other_line) if calendar != "swedish" else (SWEDISH_JS, lambda _, n: swedish(n))
        spans = reach(calendar) if calendar != "swedish" else \
            [tuple(c.to_jdn("swedish", *date) for date in c.swedish_span())]
        sizes = [last - first + 1 for first, last in spans]
        days = [pick.randint(*span) for span in pick.choices(spans, sizes, k=100000)]
        if sum(sizes) < 100000:
            days += [n for first, last in spans for n in range(first, last + 1)]
        least = len(days)
        if calendar != "swedish":       # and the days just outside, which neither should answer
            days += [n for first, last in spans for n in (first - 1, first, last, last + 1)]
    run = subprocess.run(["node", "--input-type=module", "-e", script], text=True, check=True, capture_output=True,
                         input="\n".join(f"{calendar} {n}" for n in days))
    theirs = run.stdout.rstrip("\n").split("\n")
    assert len(theirs) == len(days), "JavaScript gave a different number of answers"
    mine = [ours(calendar, n) for n in days]
    # Without this, two programs that answered nothing would be said to agree.
    answered = sum(m != "none" for m in mine)
    assert answered >= least, f"{calendar}: {answered} answers"
    return calendar, len(days), len(set(days)), answered, [(n, m, t) for n, m, t in zip(days, mine, theirs) if m != t]


if __name__ == "__main__":
    names = [*c.CALENDARS, "swedish", "regnal", *east.COUNTRIES, *indian.WRITTEN, *(r["id"] for r in table("calendars"))]
    names = [n for n in names if n in sys.argv[1:]] or names
    total = 0
    with concurrent.futures.ProcessPoolExecutor(6) as pool:
        for calendar, asked, different, answered, wrong in pool.map(compare, names):
            print(f"{calendar}: {asked} days compared ({different} different days, {answered} with a date), "
                  f"{len(wrong)} differ", flush=True)
            for item in wrong[:5]:
                print("  ", item)
            total += len(wrong)
    sys.exit(1 if total else 0)
