"""Regnal years: which days fell in which year of which reign.

data/reigns.csv holds one row for each run of years that begin on the same day.
js/regnal.mjs is the same program in JavaScript.
"""
import functools

from . import calendars as c
from .feasts import style
from .tables import table


class NoSuchYear(ValueError):
    """The ruler had no such year."""


def bounds(calendar, text):
    """(first, last) JDN of a date that may be a year, a month, or 'one/other'."""
    if "/" in text:
        one, other = text.split("/")
        return bounds(calendar, one)[0], bounds(calendar, other)[1]
    parts = [int(p) for p in text.split("-")]
    year = parts[0]
    first = c.to_jdn(calendar, year, parts[1] if len(parts) > 1 else 1,
                     parts[2] if len(parts) > 2 else 1)
    if len(parts) == 3:
        return first, first
    month = parts[1] if len(parts) == 2 else 12
    return first, c.to_jdn(calendar, year, month, c.days_in_month(calendar, year, month))


def ascension(calendar, year):
    return c.easter(calendar, year) + 39


@functools.lru_cache(maxsize=None)
def series(ruler, name="main"):
    """Every year of one count: a dictionary of number to (first JDN, last JDN, row)."""
    years = {}
    for row in table("reigns"):
        if row["ruler"] != ruler or row["series"] != name:
            continue
        calendar, number = row["calendar"], int(row["first_year"])
        start = bounds(calendar, row["begins"])[0]
        last = bounds(row["ends_calendar"], row["ends"])[1] if row["ends"] else None
        if not row["anniversary"]:
            years[number] = (start, last, row)
            continue
        civil = c.from_jdn(calendar, start)[0]
        while last is None or start <= last:
            following = _anniversary(calendar, civil, row["anniversary"])
            if following <= start:
                civil += 1
                following = _anniversary(calendar, civil, row["anniversary"])
            # Edward I's year changed at noon, so its last day is also the next one's first.
            end = following if row["shared_day"] else following - 1
            if last is not None:
                end = min(end, last)
            years[number] = (start, end, row)
            start, number, civil = following, number + 1, civil + 1
            if last is None and number > 200:   # a living ruler: stop somewhere
                break
    return years


def _anniversary(calendar, year, rule):
    if rule == "ascension":
        return ascension(calendar, year)
    month, day = map(int, rule.split("-"))
    return c.to_jdn(calendar, year, month, day)


def ruler(identifier):
    return next(r for r in table("rulers") if r["id"] == identifier)


def double_series(identifier):
    return next((d for d in table("double_years") if d["ruler"] == identifier), None)


def regnal_year(identifier, first, second=None):
    """(first JDN, last JDN, rows) of a regnal year, or of a double one such as 1 & 3."""
    name = ruler(identifier)["name"]
    pair = double_series(identifier)
    if second is None:
        main = series(identifier)
        if first not in main:
            raise NoSuchYear(_why_not(identifier, name, first, main))
        start, end, row = main[first]
        return start, end, [row]
    if pair is None:
        raise NoSuchYear(f"{name} did not count two years at once")
    one = series(identifier, pair["first_series"]).get(first)
    two = series(identifier, pair["second_series"]).get(second)
    if one and two:
        start, end = max(one[0], two[0]), min(one[1], two[1])
        if start <= end:
            return start, end, [one[2], two[2]]
    raise NoSuchYear(f"no day fell in both years, {first} and {second}, of {name}")


def _why_not(identifier, name, number, years):
    if not years:
        return f"no regnal years are recorded for {name}, only the dates of the reign"
    numbers = sorted(years)
    if len(numbers) == 1:
        return f"{name} had no year {number}, only year {numbers[0]}"
    if numbers[0] < number < numbers[-1]:
        before = max(n for n in numbers if n < number)
        after = min(n for n in numbers if n > number)
        return f"{name} had no year {number}: after year {before} the next was {after}"
    return f"{name} had no year {number}: the years run from {numbers[0]} to {numbers[-1]}"


def whole_reign(identifier):
    """(first JDN, last JDN, rows). The last is None for a ruler now reigning."""
    rows = [r for r in table("reigns")
            if r["ruler"] == identifier and r["series"] in ("main", "reign")]
    first = min(bounds(r["calendar"], r["begins"])[0] for r in rows)
    if any(not r["ends"] for r in rows):
        return first, None, rows
    return first, max(bounds(r["ends_calendar"], r["ends"])[1] for r in rows), rows


def years_on(jdn, place="england"):
    """Every (ruler id, year) of the rulers of a place whose year holds this day."""
    return [(r["id"], number) for r in table("rulers") if r["place"] == place
            for number, (start, end, _) in series(r["id"]).items() if start <= jdn <= end]


DOUBT = {"verified": "", "approximate": " (approximate)", "disputed": " (disputed)", "unverified": " (not checked)"}


def reigns_on(jdn):
    """A day in the years of every ruler whose year held it, as a clerk would date by them:
    [(ruler id, "17 August, 12 Edward III", open)], in the order of the table of rulers. The day is that
    of the calendar then used in the ruler's country. Open: the reign has no end in the tables, so that
    a day still to come is a supposition."""
    found = []
    for r in table("rulers"):
        main = _holding(r["id"], "main", jdn)
        if not main:
            continue
        pair = double_series(r["id"])
        second = _holding(r["id"], pair["second_series"], jdn) if pair else []
        _, month, day = style(r["place"]).date(jdn)
        years = " and ".join(" or ".join(str(number) for number, _ in part) for part in (main, second) if part)
        status = next((row["status"] for _, row in main + second if row["status"] != "verified"), "verified")
        name = (r["title"] or r["name"]).removeprefix("the ")
        said = next(m["name"] for m in table("months") if int(m["month"]) == month)
        found.append((r["id"], f"{day} {said}, {years} {name}{DOUBT[status]}", any(not row["ends"] for _, row in main)))
    return found


def _holding(identifier, name, jdn):
    return [(number, row) for number, (start, end, row) in series(identifier, name).items() if start <= jdn <= end]
