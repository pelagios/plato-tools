"""Julian and Gregorian calendars, by way of the Julian Day Number (JDN).

The JDN is a whole number for each day: the one that begins at noon on it.
Years are astronomical: 0 is 1 BC, -1 is 2 BC. Nothing here uses Python's own
`date`, which knows only the Gregorian calendar.

js/calendars.mjs is the same program in JavaScript.
"""
import functools

from .tables import table

WEEKDAYS = ("Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday")
CALENDARS = ("julian", "gregorian")


class ImpossibleDate(ValueError):
    """The date does not exist in the calendar named."""


def swedish_span():
    """The first and last days of Sweden's own calendar, from data/reforms.csv."""
    rows = table("reforms")
    first = next(r["first_new"] for r in rows if r["new"] == "swedish")
    last = next(r["last_old"] for r in rows if r["old"] == "swedish")
    return tuple(map(int, first.split("-"))), tuple(map(int, last.split("-")))


def _swedish(year, month, day):
    """Sweden left out the leap day of 1700 and had 30 days in February 1712."""
    first, last = swedish_span()
    if not first <= (year, month, day) <= last:
        raise ImpossibleDate("Sweden's own calendar ran from 1 March 1700 to 30 February 1712")
    if (year, month) != (1712, 2) and day > days_in_month("julian", year, month):
        raise ImpossibleDate(f"month {month} of {year} had no day {day} in Sweden")
    if (month, day) == (2, 30):
        return to_jdn("julian", 1712, 2, 29)
    return to_jdn("julian", year, month, day) - 1


@functools.lru_cache(maxsize=None)
def _month_lengths(calendar, leap):
    rows = [r for r in table("months") if r["calendar"] == calendar]
    return [int(r["days_leap" if leap else "days"]) for r in rows]


def is_leap(calendar, year):
    if calendar == "julian":
        return year % 4 == 0
    if calendar == "gregorian":
        return year % 4 == 0 and (year % 100 != 0 or year % 400 == 0)
    raise ValueError(f"unknown calendar: {calendar}")


def days_in_month(calendar, year, month):
    if not 1 <= month <= 12:
        raise ImpossibleDate(f"there is no month {month}")
    if calendar == "swedish":
        return 30 if (year, month) == (1712, 2) else days_in_month("julian", year, month)
    return _month_lengths(calendar, is_leap(calendar, year))[month - 1]


def to_jdn(calendar, year, month, day):
    """The JDN of a date. Raises ImpossibleDate if there was no such day."""
    if calendar == "swedish":
        return _swedish(year, month, day)
    longest = days_in_month(calendar, year, month)
    if not 1 <= day <= longest:
        raise ImpossibleDate(
            f"month {month} of {year} had {longest} days in the {calendar.title()} calendar")
    # Count from 1 March, so that a leap day comes last in its year.
    early = 1 if month <= 2 else 0
    y = year + 4800 - early
    m = month + 12 * early - 3
    days = day + (153 * m + 2) // 5 + 365 * y + y // 4
    if calendar == "julian":
        return days - 32083
    return days - y // 100 + y // 400 - 32045


def from_jdn(calendar, jdn):
    """(year, month, day) of a JDN."""
    if calendar == "swedish":
        last = swedish_span()[1]
        return last if jdn == _swedish(*last) else from_jdn("julian", jdn + 1)
    if calendar == "julian":
        rest, centuries = jdn + 32082, 0
    elif calendar == "gregorian":
        shifted = jdn + 32044
        centuries = (4 * shifted + 3) // 146097
        rest = shifted - 146097 * centuries // 4
    else:
        raise ValueError(f"unknown calendar: {calendar}")
    y = (4 * rest + 3) // 1461
    day_of_year = rest - 1461 * y // 4
    m = (5 * day_of_year + 2) // 153
    return (100 * centuries + y - 4800 + m // 10,
            m + 3 - 12 * (m // 10),
            day_of_year - (153 * m + 2) // 5 + 1)


def weekday(jdn):
    """0 for Monday to 6 for Sunday."""
    return jdn % 7


def golden_number(year):
    """The year's place, 1 to 19, in the cycle of the moon."""
    return year % 19 + 1


def dominical_letters(calendar, year):
    """The Sunday letter. A leap year has two: before and after its leap day."""
    first = weekday(to_jdn(calendar, year, 1, 1))
    letter = (6 - first) % 7
    if is_leap(calendar, year):
        return "ABCDEFG"[letter] + "ABCDEFG"[(letter - 1) % 7]
    return "ABCDEFG"[letter]


def easter(calendar, year):
    """The JDN of Easter Day by the rule of the calendar named."""
    moon = year % 19
    if calendar == "julian":
        full = (19 * moon + 15) % 30
        paschal = to_jdn("julian", year, 3, 21) + full
    elif calendar == "gregorian":
        century = year // 100
        full = (19 * moon + century - century // 4 - (8 * century + 13) // 25 + 15) % 30
        if full == 29 or (full == 28 and moon > 10):
            full -= 1
        paschal = to_jdn("gregorian", year, 3, 21) + full
    else:
        raise ValueError(f"unknown calendar: {calendar}")
    # The Sunday after the paschal full moon, never the same day.
    return paschal + 7 - (weekday(paschal) + 1) % 7


def iso(calendar, jdn):
    """YYYY-MM-DD, with a sign and at least four figures for years before 0."""
    year, month, day = from_jdn(calendar, jdn)
    sign = "-" if year < 0 else ""
    return f"{sign}{abs(year):04d}-{month:02d}-{day:02d}"
