"""Calendars other than the Julian and Gregorian: the days of their years, and dates in them.

data/calendars.csv names each calendar, its rule and the years for which it is offered;
data/months.csv holds its months; data/year_starts.csv the years of a calendar that had no rule.
js/other.mjs is the same program in JavaScript.
"""
import dataclasses
import functools
import re
import unicodedata

from . import calendars as c, east, indian, regnal
from .tables import table


def calendar_row(identifier):
    return next(r for r in table("calendars") if r["id"] == identifier)


def _date(text):
    sign = -1 if text.startswith("-") else 1
    year, month, day = map(int, text.lstrip("-").split("-"))
    return sign * year, month, day


@functools.lru_cache(maxsize=None)
def _epoch(text):
    calendar, date = text.split(" ")
    return c.to_jdn(calendar, *_date(date))


@functools.lru_cache(maxsize=None)
def month_rows(row_id):
    kind = calendar_row(row_id)["months_of"]
    return [r for r in table("months") if r["calendar"] == kind]


def _hebrew_days(year):
    """Days from the epoch to the mean new moon that begins a year, moved off three weekdays."""
    months = (235 * year - 234) // 19
    parts = 12084 + 13753 * months
    day = 29 * months + parts // 25920
    return day + 1 if 3 * (day + 1) % 7 < 3 else day


def _hebrew_start(epoch, year):
    before, this, after = (_hebrew_days(y) for y in (year - 1, year, year + 1))
    return epoch + this + (2 if after - this == 356 else 1 if this - before == 382 else 0)


def year_start(identifier, year):
    """The JDN of the first day of a year. ImpossibleDate if the calendar had no such year."""
    row = calendar_row(identifier)
    rule, _, detail = row["rule"].partition(" ")
    if rule == "table":
        for start in table("year_starts"):
            if start["calendar"] == identifier and int(start["year"]) == year:
                return c.to_jdn("gregorian", *_date(start["begins"]))
        years = [int(r["year"]) for r in table("year_starts") if r["calendar"] == identifier]
        raise c.ImpossibleDate(f"the {row['name']} calendar was used only in the years "
                               f"{min(years)} to {sorted(years)[-2]} and in {max(years)}")
    if rule == "offset":
        return c.to_jdn("gregorian", year + int(detail), 1, 1)
    if rule == "thai":
        return c.to_jdn("gregorian", year - 543, 1 if year >= 2484 else 4, 1)
    if rule == "saka":
        leap = c.is_leap("gregorian", year + 78)
        return c.to_jdn("gregorian", year + 78, 3, 21 if leap else 22)
    epoch = _epoch(row["epoch"])
    if rule == "islamic":
        return epoch + 354 * (year - 1) + (11 * year + 3) // 30
    if rule == "coptic":
        return epoch + 365 * (year - 1) + year // 4
    if rule == "persian33":
        return epoch + 365 * (year - 1) + (8 * year - 12) // 33
    if rule == "persian2820":
        cycle, rest = divmod(year - 474, 2820)
        rest += 474
        return epoch + 1029983 * cycle + 365 * (rest - 1) + (31 * rest - 5) // 128
    if rule == "hebrew":
        return _hebrew_start(epoch, year)
    raise ValueError(f"unknown rule: {rule}")


def year_end(identifier, year):
    for start in table("year_starts"):
        if start["calendar"] == identifier and int(start["year"]) == year and start["ends"]:
            return c.to_jdn("gregorian", *_date(start["ends"]))
    return year_start(identifier, year + 1) - 1


@functools.lru_cache(maxsize=4096)
def year_months(identifier, year):
    """[(month number, first JDN, last JDN)] in the order they came."""
    row, first = calendar_row(identifier), year_start(identifier, year)
    last = year_end(identifier, year)
    if row["months_of"] == "gregorian":
        out = []
        while first <= last:
            y, month, _ = c.from_jdn("gregorian", first)
            out.append((month, first, first + c.days_in_month("gregorian", y, month) - 1))
            first = out[-1][2] + 1
        return tuple(out)
    rows, length = month_rows(identifier), last - first + 1
    leap = length > sum(int(r["days"]) for r in rows) + (5 if row["rule"] == "hebrew" else 0)
    out = []
    for month in rows:
        days, number = int(month["days_leap" if leap else "days"]), int(month["month"])
        if row["rule"] == "hebrew":
            # The second month may gain a day, and the third may lose one.
            days += (number == 2 and length % 10 == 5) - (number == 3 and length % 10 == 3)
        if days and first <= last:
            out.append((number, first, min(first + days - 1, last)))
            first += days
    return tuple(out)


def to_jdn(identifier, year, month, day):
    row = calendar_row(identifier)
    if not int(row["valid_from"]) <= year <= int(row["valid_to"]):
        raise c.ImpossibleDate(f"the {row['name']} calendar is offered here for the years "
                               f"{row['valid_from']} to {row['valid_to']}")
    for number, first, last in year_months(identifier, year):
        if number == month:
            if not 1 <= day <= last - first + 1:
                raise c.ImpossibleDate(f"{month_name(identifier, year, month)} {year} had "
                                       f"{last - first + 1} days in the {row['name']} calendar")
            return first + day - 1
    raise c.ImpossibleDate(f"year {year} had no month {month_name(identifier, year, month)} "
                           f"in the {row['name']} calendar")


def from_jdn(identifier, jdn):
    """(year, month, day), or None if the calendar is not offered for that day."""
    row = calendar_row(identifier)
    low, high = int(row["valid_from"]), int(row["valid_to"])
    if row["rule"] == "table":
        years = [int(r["year"]) for r in table("year_starts") if r["calendar"] == identifier]
    else:
        if not year_start(identifier, low) <= jdn <= year_end(identifier, high):
            return None
        while low < high:                    # the last year that had begun by that day
            middle = (low + high + 1) // 2
            low, high = (middle, high) if year_start(identifier, middle) <= jdn else (low, middle - 1)
        years = [low]
    for year in years:
        if year_start(identifier, year) <= jdn <= year_end(identifier, year):
            for month, first, last in year_months(identifier, year):
                if first <= jdn <= last:
                    return year, month, jdn - first + 1
    return None


def month_name(identifier, year, month):
    name = next(r["name"] for r in month_rows(identifier) if int(r["month"]) == month)
    if name == "Adar" and len(year_months(identifier, year)) == 13:
        return "Adar I"
    return name


def _roman(n):
    out = ""
    for value, letters in ((100, "C"), (90, "XC"), (50, "L"), (40, "XL"), (10, "X"), (9, "IX"),
                           (5, "V"), (4, "IV"), (1, "I")):
        out, n = out + letters * (n // value), n % value
    return out


def say(identifier, year, month, day):
    row = calendar_row(identifier)
    text = row["pattern"] if day else row["pattern"].replace("{day} ", "")
    if not month:
        text = text.replace("{month} ", "")
    for name, value in (("day", day), ("month", month and month_name(identifier, year, month)),
                        ("year", year), ("roman", _roman(year) if year < 400 else year),
                        ("era", row["era"])):
        text = text.replace("{" + name + "}", str(value))
    return text


# One day written in many ways.

def formats():
    """[(id, name)] of every way write_in() can write a day."""
    return [("julian", "Julian (Old Style)"), ("gregorian", "Gregorian (New Style)"),
            ("kalends", "Kalends, Nones and Ides (Julian)"),
            ("regnal", "Regnal years (kings, queens, popes and emperors)"),
            ("byzantine", "Byzantine, from the Creation")] + [
                (r["id"], r["name"]) for r in table("calendars")] + [
            (k, f"{v}, eras and months of the moon") for k, v in east.COUNTRIES.items()] + [
            *indian.formats(),
            ("iso", "ISO 8601"), ("jdn", "Julian Day Number")]


def write_in(identifier, jdn):
    """The day in one calendar or form, or None if it is not offered for that day."""
    if identifier == "jdn":
        return str(jdn)
    if identifier == "iso":
        return c.iso("gregorian", jdn)
    if identifier == "regnal":
        return "; ".join(said for _, said, _ in regnal.reigns_on(jdn)) or None
    if identifier in c.CALENDARS:
        return _plain(*c.from_jdn(identifier, jdn))
    if identifier in east.COUNTRIES:
        return east.write_in(identifier, jdn)
    if identifier in indian.WRITTEN:
        return indian.write_in(identifier, jdn)
    year, month, day = c.from_jdn("julian", jdn)
    if identifier == "byzantine":
        era = next(r for r in table("eras") if r["id"] == "byzantine")
        count = year - int(era["ad_less_era"]) + (month >= 9)
        return f"{day} {_month(month)} {count}" if count > 0 else None
    if identifier == "kalends":
        return _kalends(year, month, day)
    date = from_jdn(identifier, jdn)
    return say(identifier, *date) if date else None


def _month(month):
    return next(r["name"] for r in table("months") if int(r["month"]) == month)


def _plain(year, month, day):
    return f"{day} {_month(month)} {year if year > 0 else f'{1 - year} BC'}"


def _kalends(year, month, day):
    long = month in (3, 5, 7, 10)
    shown = str(year) if year > 0 else f"{1 - year} BC"
    for mark, base in (("Kalends", 1), ("Nones", 7 if long else 5), ("Ides", 15 if long else 13)):
        if day <= base:
            count, of = base - day + 1, _month(month)
            break
    else:
        # The leap day was a second sixth day before the Kalends of March.
        length = 28 if month == 2 else c.days_in_month("julian", year, month)
        leap = month == 2 and c.is_leap("julian", year) and day >= 25
        count, mark, of = length - (day - 1 if leap else day) + 2, "Kalends", _month(month % 12 + 1)
        if month == 12:
            shown = f"{shown} (the Kalends fell in the next year)"
        if month == 2 and c.is_leap("julian", year) and day in (24, 25):
            return f"6 Kalends March {shown}" + (" (the second of two)" if day == 25 else "")
    return f"{mark} of {of} {shown}" if count == 1 else \
        f"{'the day before the' if count == 2 else count} {mark} {'of ' if count == 2 else ''}{of} {shown}"


# Reading a date in one of these calendars.

SMALL = {"the", "of", "on", "in", "le", "la", "du", "de", "day", "jour", "year", "annee", "anno", "month",
         "mois", "die", "a"}


@dataclasses.dataclass(frozen=True)
class Match:
    calendar: str
    year: int
    month: int              # 0 if only a year is given
    day: int                # 0 if only a month is given
    own: bool               # the month is one that the Roman calendars do not have
    phrase: str             # how the month was named
    era: str
    weekday: int            # or None
    ten_day: int            # the day of a week of ten, or None


def _month_phrases(row_id):
    rows = month_rows(row_id)
    if rows[0]["calendar"] == "gregorian":
        rows = rows + [r for r in table("months") if r["calendar"] == "julian"]
    return {tuple(re.sub("[^a-z0-9]+", " ", _bare(name)).split()): int(r["month"])
            for r in rows for name in [r["name"]] + r["abbreviations"].split(";") if name}


def _bare(text):
    text = unicodedata.normalize("NFKD", text).lower()
    return "".join(x for x in text if not unicodedata.combining(x))


@functools.lru_cache(maxsize=None)
def _vocabulary(row_id):
    """[(words, kind, value)] for one calendar, longest first."""
    row, found = calendar_row(row_id), []
    for words, month in _month_phrases(row_id).items():
        found.append((words, "month", month))
    for phrase in row["phrases"].split(";"):
        found.append((tuple(phrase.split()), "era", phrase))
        if len(phrase) == 2:                    # A.H. is read as two words
            found.append((tuple(phrase), "era", phrase))
    for n, name in enumerate(filter(None, row["ignored"].split(";"))):
        found.append(((name,), "ten", n))
    for n, name in enumerate(c.WEEKDAYS):
        found.append(((name.lower(),), "weekday", n))
    return sorted(found, key=lambda v: -len(v[0]))


def _parts(words, row_id, number):
    out, i = [], 0
    while i < len(words):
        for phrase, kind, value in _vocabulary(row_id):
            if tuple(words[i:i + len(phrase)]) == phrase:
                out.append((kind, value, " ".join(phrase)))
                i += len(phrase)
                break
        else:
            word = re.sub(r"^(\d+)(er|e|eme|me|ere)$", r"\1", words[i])
            if word not in SMALL:
                if not number(word):
                    return None
                out.append(("number", number(word), word))
            i += 1
    return out


def match(words, text, number):
    """Every way of reading all the words as a date in one of these calendars."""
    return [m for row in table("calendars") for m in _match(words, text, row, number)]


def _match(words, text, row, number):
    parts = _parts(words, row["id"], number)
    if not parts:
        return []
    of = {kind: [p for p in parts if p[0] == kind] for kind in ("month", "era", "weekday", "ten", "number")}
    numbers = [i for i, p in enumerate(parts) if p[0] == "number"]
    if any(len(of[kind]) > 1 for kind in ("month", "weekday", "ten")) or not 1 <= len(numbers) <= 2:
        return []
    own = bool(of["month"]) and row["months_of"] != "gregorian"
    eras = [i for i, p in enumerate(parts) if p[0] == "era"]
    if not own:
        # "There may be 2500": the letters of an era count only if they are capitals.
        good = [parts[i][1] for i in eras if len(parts[i][1]) > 2 or parts[i][1] == "an"
                or re.search(r"\b" + r"\.? ?".join(parts[i][1].upper()) + r"\b", text)]
        numeral = parts[numbers[0]][2]
        if not good or (not of["month"] and set(good) <= {"an"}
                        and not (len(numeral) > 1 and numeral.upper() in text)) \
                or (set(good) <= {"an"} and numeral.isdigit() and not of["month"]):
            return []               # "an 8 acre field" is no year, but "an VIII" is
    near = [i for e in eras for i in (e - 1, e + 1) if i in numbers]
    if near:
        at = max(near, key=lambda i: parts[i][1])
    elif not own:
        return []
    elif len(numbers) == 1:
        at = numbers[0]
        if parts[at][1] < 32 and parts.index(of["month"][0]) > at:
            return []                           # a day and a month, but no year
    else:
        at = numbers[0] if parts[numbers[0]][1] > 31 else numbers[1]
    day = next((parts[i][1] for i in numbers if i != at), 0)
    if day and not of["month"]:
        return []
    month = of["month"][0][1] if of["month"] else 0
    made = Match(row["id"], parts[at][1], month, day, own, of["month"][0][2] if month else "",
                 parts[eras[0]][1] if eras else "", of["weekday"][0][1] if of["weekday"] else None,
                 of["ten"][0][1] if of["ten"] else None)
    if row["rule"] == "hebrew" and month == 6 and made.phrase == "adar" \
            and int(row["valid_from"]) <= made.year <= int(row["valid_to"]) \
            and len(year_months(row["id"], made.year)) == 13:
        return [made, dataclasses.replace(made, month=7)]
    return [made]


def days_of(found):
    """(first JDN, last JDN) of a Match. ImpossibleDate says why there is none."""
    name, year = found.calendar, found.year
    row = calendar_row(name)
    if found.day:
        jdn = to_jdn(name, year, found.month, found.day)
        if found.ten_day is not None and (found.day - 1) % 10 != found.ten_day:
            raise c.ImpossibleDate("the day of the week of ten days does not fit")
        if found.weekday is not None and c.weekday(jdn) != found.weekday:
            raise c.ImpossibleDate(f"the day of the week does not fit. The day was a "
                                   f"{c.WEEKDAYS[c.weekday(jdn)]}")
        if row["rule"] == "hebrew" and found.month == 6 and found.phrase != "adar" \
                and len(year_months(name, year)) == 12:
            raise c.ImpossibleDate(f"the year {year} had only one month of Adar")
        return jdn, jdn
    if found.month:
        first = to_jdn(name, year, found.month, 1)
        return first, next(last for _, start, last in year_months(name, year) if start == first)
    if not int(row["valid_from"]) <= year <= int(row["valid_to"]):
        raise c.ImpossibleDate(f"the {row['name']} calendar is offered here for the years "
                               f"{row['valid_from']} to {row['valid_to']}")
    return year_start(name, year), year_end(name, year)
