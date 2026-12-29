"""Feasts and the rules that place them in a year.

js/feasts.mjs is the same program in JavaScript.
A rule in data/feasts.csv or data/law_terms.csv is one of:
    06-24                  a day of a month
    02-24 leap 02-25       another day in a leap year
    01-23 not-sunday       the next day if it falls on a Sunday
    easter+49              days from Easter Day
    05-08 longer-by-easter not-sunday   by the Act of 1830: see _easter_days
    sunday nearest 11-30   the nearest one, before or after
    sunday after 07-07     the first one after; "3" at the end means the third
"""
import functools

from . import calendars as c
from .tables import table


class Style:
    """The calendar of a place, which may have changed: one calendar after another.

    A calendar may also be named, or forced on a place ("New Style").
    """

    def __init__(self, name, fair=False, calendar=None):
        self.place, self.fair = name, fair
        rows = [r for r in table("reforms") if r["place"] == name]
        self.name = rows[0]["name"] if rows else name
        self.moved = int(rows[0]["fairs"] or 0) if rows else 0
        changes = [] if calendar or name in c.CALENDARS else rows
        # (calendar, first day, last day), the first and last without a limit
        self.parts, first = [], None
        for row in changes:
            self.parts.append((row["old"], first, _ymd(row["last_old"])))
            first = _ymd(row["first_new"])
        self.parts.append((calendar or (changes[-1]["new"] if changes else name), first, None))
        self.ends = [c.to_jdn(kind, *last) for kind, _, last in self.parts if last]

    def calendar(self, year, month, day):
        before = None
        for kind, first, last in self.parts:
            if first and (year, month, day) < first:
                raise c.ImpossibleDate(
                    f"there was no such day: {_say(*before)} {before[1][0]} was followed by "
                    f"{_say(kind, first)}" + (f" {first[0]}" if first[0] != before[1][0] else ""))
            if last is None or (year, month, day) <= last:
                return kind
            before = kind, last
        raise AssertionError("the last calendar of a place has no end")

    def jdn(self, year, month, day):
        return c.to_jdn(self.calendar(year, month, day), year, month, day)

    def on_or_after(self, year, month, day):
        """The JDN of a day, or of the first day after those left out at a change."""
        try:
            return self.jdn(year, month, day)
        except c.ImpossibleDate:
            return min(c.to_jdn(kind, *first) for kind, first, _ in self.parts
                       if first and first >= (year, month, day))

    def fixed(self, year, month, day):
        """The JDN of a day of the month; for a fair, moved as the Act of 1750 required."""
        if not self.fair or not self.moved or not self.ends or (year, month, day) <= self.parts[0][2]:
            return self.jdn(year, month, day)
        if (year, month, day) < self.parts[1][1]:
            return c.to_jdn("julian", year, month, day)
        return self.jdn(year, month, day) + self.moved

    def calendar_on(self, jdn):
        return self.parts[sum(jdn > end for end in self.ends)][0]

    def date(self, jdn):
        return c.from_jdn(self.calendar_on(jdn), jdn)

    def easter(self, year):
        for row in table("easters"):
            if row["place"] == self.place and int(row["year"]) == year:
                return self.jdn(year, *map(int, row["easter"].split("-")))
        kind = self.calendar(year, 3, 21)
        return c.easter("julian" if kind == "swedish" else kind, year)


def _ymd(text):
    return tuple(map(int, text.split("-")))


def _say(kind, date):
    name = next(r["name"] for r in table("months") if int(r["month"]) == date[1])
    return f"{c.WEEKDAYS[c.weekday(c.to_jdn(kind, *date))]} {date[2]} {name}"


@functools.lru_cache(maxsize=None)
def style(name, fair=False, calendar=None):
    return Style(name, fair, calendar)


def place(rule, year, kept):
    """The JDN that a rule gives in a year, or None if the year has no such day."""
    words = rule.split()
    if words[0].startswith("easter"):
        return kept.easter(year) + int(words[0][6:] or 0)
    if words[0] in _DAYS:
        month, day = map(int, words[2].split("-"))
        base, wanted = kept.jdn(year, month, day), _DAYS.index(words[0])
        if words[1] == "nearest":
            return base - 3 + (wanted - (base - 3)) % 7
        return base + 1 + (wanted - base - 1) % 7 + 7 * (int(words[3]) - 1 if len(words) > 3 else 0)
    month, day = map(int, words[0].split("-"))
    if words[1:2] == ["leap"] and c.is_leap(kept.calendar(year, 2, 1), year):
        month, day = map(int, words[2].split("-"))
    base = kept.fixed(year, month, day)
    if "longer-by-easter" in words:
        base += _easter_days(year, kept)
    if words[-1] == "not-sunday" and c.weekday(base) == 6:
        return base + 1
    return base


def _easter_days(year, kept):
    """How many days, from Good Friday to Easter Tuesday, fell in the Easter term of the Act of 1830.

    Easter Day itself is left out, and so are the days before the term began on 15 April.
    """
    easter, first, last = kept.easter(year), kept.jdn(year, 4, 15), kept.jdn(year, 5, 8)
    return sum(first <= easter + n <= last for n in (-2, -1, 1, 2))


_DAYS = [name.lower() for name in c.WEEKDAYS]


def feast(identifier):
    return next(r for r in table("feasts") if r["id"] == identifier)


def feast_day(row, year, kept):
    """The JDN of a feast in a year, or None before it was kept."""
    if row["used_from"] and year < int(row["used_from"]):
        return None
    if row["used_until"] and year > int(row["used_until"]):
        return None
    return place(row["rule"], year, kept)


def feasts_in(year, kept):
    """A dictionary of JDN to the names of the feasts of a year."""
    days = {}
    for row in table("feasts"):
        try:
            jdn = feast_day(row, year, kept)
        except c.ImpossibleDate:        # it fell among the days lost in 1752
            continue
        if jdn is not None:
            names = days.setdefault(jdn, [])
            if row["name"] not in names:
                names.append(row["name"])
    return days
