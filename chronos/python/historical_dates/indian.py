"""The older calendars of India: months of the moon with added months, and months of the sun.

The places of sun and moon are worked out as the Hindu astronomers did, for sunrise at Ujjain.
data/indian_rules.csv holds their figures, data/indian_eras.csv the counts of years and
data/indian_words.csv the words. js/indian.mjs is the same program in JavaScript.
"""
import dataclasses
import functools
import math
import re
import unicodedata

from . import calendars as c
from .tables import table

FIRST, LAST = 300, 1900         # the years AD for which R. Sewell and S. B. Dikshit give tables
START = 588466                  # the JDN of 18 February 3102 BC, where the Kali age begins
HOUR = 1 / 24


@functools.lru_cache(maxsize=None)
def _rules(name):
    return {r["key"]: r["value"] if r["key"] == "follows" else float(r["value"])
            for r in table("indian_rules") if r["rule"] == name}


# Places in the sky, in turns of the circle. A moment is a number of days from the midnight at
# Ujjain that began 18 February 3102 BC, so that sunrise is a quarter of a day after midnight.

@functools.lru_cache(maxsize=None)
def _sines():
    return tuple(_rules("sine")[str(i)] for i in range(25))


def _sine(turns):
    turns, sign = turns % 1, 1
    if turns >= 0.5:
        turns, sign = turns - 0.5, -1
    if turns > 0.25:
        turns = 0.5 - turns
    sines, place = _sines(), turns * 96
    i = min(int(place), 23)
    return sign * (sines[i] + (sines[i + 1] - sines[i]) * (place - i)) / sines[24]


def _arc(sine):
    sines, wanted = _sines(), abs(sine) * _sines()[24]
    i = next(k for k in range(1, 25) if sines[k] >= wanted)
    turns = (i - 1 + (wanted - sines[i - 1]) / (sines[i] - sines[i - 1])) / 96
    return turns if sine >= 0 else -turns


def _true(mean, apsis, size, change):
    sine = _sine(mean - apsis)
    return (mean - _arc(sine * (size - abs(sine) * change))) % 1


def sun(moment, school="surya"):
    r = _rules(school)
    mean = ((moment - r["starts"]) * r["years"] / r["days"]) % 1
    if school == "arya":
        return _true(mean, r["sun_apsis_place"] / 360, r["sun_epicycle"] / 360, 0)
    apsis = (r["ages_before"] * r["sun_apsis"]) % 1 + moment * r["sun_apsis"] / r["days"]
    return _true(mean, apsis, r["sun_epicycle"] / 360, r["epicycle_change"] / 21600)


def moon(moment):
    r = _rules("surya")
    turns = r["moon_apsis_later" if moment > r["later_from"] else "moon_apsis"]
    apsis = r["moon_apsis_start"] + (moment * turns / r["days"]) % 1
    return _true((moment * r["moon"] / r["days"]) % 1, apsis, r["moon_epicycle"] / 360, r["epicycle_change"] / 21600)


def phase(moment):
    """How far the moon is ahead of the sun: 0 at new moon, 0.5 at full moon."""
    return (moon(moment) - sun(moment)) % 1


def _when(place, wanted, low, high):
    """The moment between two others at which something in the sky reaches a place."""
    for _ in range(40):
        middle = (low + high) / 2
        if (place(middle) - wanted + 0.5) % 1 < 0.5:
            low = middle
        else:
            high = middle
    return high


def _month_length():
    r = _rules("surya")
    return r["days"] / (r["moon"] - r["years"])


def _year_length(school="surya"):
    return _rules(school)["days"] / _rules(school)["years"]


@functools.lru_cache(maxsize=None)
def new_moon(number):
    near = number * _month_length()
    return _when(phase, 0, near - 1.5, near + 1.5)


# Months of the moon, from new moon to new moon.

@functools.lru_cache(maxsize=None)
def lunation(number):
    """(year of the Kali age expired, month, whether added) of the month after a new moon."""
    begins = new_moon(number)
    place, after = sun(begins), sun(new_moon(number + 1))
    sign = int(place * 12)
    month = (sign + 1) % 12 + 1
    year = _nearest(begins / _year_length() - place) + (month == 1)
    return year, month, sign == int(after * 12)


def _nearest(x):
    return math.floor(x + 0.5)


@functools.lru_cache(maxsize=4096)
def year_of_moons(year):
    """{(month, whether added): number of its new moon} for a Kali year expired, from Chaitra."""
    near = math.floor(year * _year_length() / _month_length())
    return {lunation(n)[1:]: n for n in range(near - 3, near + 16) if lunation(n)[0] == year}


def _sunrise(moment):
    """The JDN of the first day whose sunrise is not before a moment."""
    return START + math.ceil(moment - 0.25)


def _tithi_begins(number, tithi):
    if tithi > 30:
        return new_moon(number + 1)
    if tithi == 1:
        return new_moon(number)
    first, last = new_moon(number), new_moon(number + 1)
    near = first + (tithi - 1) / 30 * (last - first)
    return _when(phase, (tithi - 1) / 30, max(first, near - 1.5), min(last, near + 1.5))


def days_of_tithi(number, tithi):
    """([JDN], moment it began, moment it ended): the days at whose sunrise a tithi was running.

    A tithi that began and ended between two sunrises gives the day it fell in, and one that
    met two sunrises gives both.
    """
    begins, ends = _tithi_begins(number, tithi), _tithi_begins(number, tithi + 1)
    first = _sunrise(begins)
    days = [n for n in (first, first + 1) if n - START + 0.25 < ends]
    return days or [first - 1], begins, ends


def lunar_from_jdn(jdn):
    """(Kali year expired, month, whether added, tithi 1 to 30) at sunrise, months from new moon."""
    moment = jdn - START + 0.25
    number = math.floor(moment / _month_length()) + 1
    while new_moon(number) > moment:
        number -= 1
    return (*lunation(number), min(30, int(phase(moment) * 30) + 1))


# Months of the sun.

def _entry(year, month, school):
    """The moment at which the sun enters a sign, in a Kali year expired."""
    r = _rules(school)
    near = r["starts"] + (year + (month - 1) / 12) * _year_length(school)
    return _when(lambda t: sun(t, school), (month - 1) / 12, near - 4, near + 4)


@functools.lru_cache(maxsize=None)
def solar_month(rule, year, month):
    """(JDN of the first day of a month, whether an hour could have moved it)."""
    r = _rules(rule)
    moment = _entry(year, month, r["follows"]) - 0.25 + r["minutes"] / 1440
    day, gone = math.floor(moment), moment % 1
    late = gone >= r["limit"]
    close = min(abs(gone - r["limit"]), gone + 1 - r["limit"]) < HOUR
    return START + day + int(r["days_after"]) + late, close


def solar_from_jdn(rule, jdn):
    """(Kali year expired, month from Mesha, day)."""
    school = _rules(rule)["follows"]
    count = math.floor((jdn - START) / _year_length(school) * 12) + 1
    while True:
        year, month = count // 12, count % 12 + 1
        first = solar_month(rule, year, month)[0]
        if first <= jdn:
            return year, month, jdn - first + 1
        count -= 1


# Eras.

def era_row(identifier):
    return next(r for r in table("indian_eras") if r["id"] == identifier)


def _kali(era, year, month, state):
    """The Kali year expired in which a month of an era's year fell."""
    start = year + int(era["ad_offset"])
    if state != era["usual"]:
        start += 1 if state == "expired" else -1
    return start + 3101 + (month < int(era["first_month"]))


def _count(era, kali, month):
    return kali - 3101 - (month < int(era["first_month"])) - int(era["ad_offset"])


def month_name(kind, number):
    return next(r["name"] for r in table("indian_words") if r["kind"] == kind and int(r["number"]) == number)


def _fortnight(tithi):
    return f"{month_name('fortnight', 1 if tithi <= 15 else 2)} {tithi if tithi <= 15 else tithi - 15}"


WRITTEN = {"indian": "saka", "bengali": "bengali", "tamil": "saka-tamil", "kollam": "kollam-south"}


def formats():
    return [("indian", "Indian months of the moon, Śaka years"), ("bengali", "Bengali San"),
            ("tamil", "Tamil months, Śaka years"), ("kollam", "Kollam, of south Malabar")]


def from_jdn(identifier, jdn):
    """(year, month, whether added, day), or None outside the years offered."""
    if not c.to_jdn("julian", FIRST, 4, 1) <= jdn <= c.to_jdn("gregorian", LAST, 12, 31):
        return None
    era = era_row(WRITTEN[identifier])
    if era["kind"] == "lunar":
        kali, month, added, day = lunar_from_jdn(jdn)
    else:
        kali, month, day = solar_from_jdn(era["rule"], jdn)
        added = False
    year = _count(era, kali, month)
    return (year, month, added, day) if year > 0 else None


def to_jdns(identifier, year, month, added, day):
    era = era_row(WRITTEN[identifier])
    kali = _kali(era, year, month, era["usual"])
    if era["kind"] == "lunar":
        return days_of_tithi(year_of_moons(kali)[month, added], day)[0]
    return [solar_month(era["rule"], kali, month)[0] + day - 1]


def write_in(identifier, jdn):
    date = from_jdn(identifier, jdn)
    if not date:
        return None
    year, month, added, day = date
    era = era_row(WRITTEN[identifier])
    name = month_name(era["months"], month)
    if era["kind"] == "lunar":
        return f"{'adhika ' if added else ''}{name} {_fortnight(day)}, Śaka {year} expired"
    return f"{day} {name} {year}" + (" Śaka expired" if identifier == "tamil" else "")


# Reading.

def _fold(text):
    text = unicodedata.normalize("NFKD", text).lower()
    text = re.sub("[^a-z ]", "", "".join(x for x in text if not unicodedata.combining(x)))
    for old, new in (("chh", "ch"), ("sh", "s"), ("th", "t"), ("dh", "d"), ("ph", "f"), ("aa", "a"), ("ee", "i"),
                     ("oo", "u"), ("w", "v")):
        text = text.replace(old, new)
    return re.sub(r"(?<=[a-z]{3})a\b", "", text)


@functools.lru_cache(maxsize=None)
def _words():
    """{folded words: [(kind, number or era id)]}."""
    found = {}
    for row in table("indian_words"):
        for word in [row["name"], *row["other_names"].split(";")]:
            entry = (row["kind"], int(row["number"]))
            if word and entry not in found.setdefault(_fold(word), []):
                found[_fold(word)].append(entry)
    for row in table("indian_eras"):
        for word in dict.fromkeys(_fold(w) for w in row["words"].split(";")):
            found.setdefault(word, []).append(("era", row["id"]))
    return found


SMALL = {"the", "of", "on", "in", "day", "year", "month", "era", "date", "at", "and", "samvatsara"}


@dataclasses.dataclass(frozen=True)
class Found:
    first: int
    last: int
    reasons: tuple
    notes: tuple
    status: str


def _parse(words, number):
    """{kind: [...]} for words that all belong to an Indian date, or None."""
    got, numbers, i = {}, [], 0
    while i < len(words):
        value = number(words[i])
        if value is not None:
            numbers.append((i, value))
            i += 1
            continue
        for size in (3, 2, 1):
            means = _words().get(_fold(" ".join(words[i:i + size])))
            if means and i + size <= len(words):
                kinds = {kind for kind, _ in means}
                for kind in kinds:
                    if kind in got and kind not in ("filler",):
                        return None
                    got[kind] = [n for k, n in means if k == kind]
                got.setdefault("at", {})[min(kinds)] = (i, i + size)
                i += size
                break
        else:
            if words[i] not in SMALL and words[i] not in c_weekdays():
                return None
            if words[i] in c_weekdays():
                got["weekday"] = [c_weekdays().index(words[i])]
            i += 1
    if "era" not in got or not numbers:
        return None
    start, end = got["at"]["era"]
    # The year stands next to the era: after it, or else before it.
    spot = next((n for n in numbers if n[0] == end), None) or next((n for n in numbers if n[0] == start - 1), None) \
        or max(numbers, key=lambda n: n[1])
    numbers.remove(spot)
    if len(numbers) > 1:
        return None
    got["year"], got["number"] = spot[1], numbers[0][1] if numbers else None
    return got


def c_weekdays():
    return [d.lower() for d in c.WEEKDAYS]


def match(words, number):
    """[Found] for a date in one of these eras, or None. ImpossibleDate says why there is none."""
    got = _parse(words, number)
    if not got:
        return None
    solar = [k for k in ("bengali", "tamil", "malayalam") if k in got]
    lunar = "fortnight" in got or "tithi" in got or "new" in got
    if not lunar and not solar or lunar and "lunar" not in got:
        return None
    eras = [era_row(e) for e in got["era"]]
    if lunar:
        tries = [t for era in eras if era["kind"] == "lunar" for t in _lunar_tries(era, got)]
    else:
        tries = [t for era in eras if era["kind"] == "solar" and era["months"] in got for t in _solar_tries(era, got)]
        if len(got["era"]) > 1 and {"saka", "saka-bengal"} <= set(got["era"]) and got["year"] >= 1879:
            return None                     # the national calendar, in data/calendars.csv
    if not tries:
        return None
    out, refusal = [], None
    for one in tries:
        try:
            out += one()
        except c.ImpossibleDate as error:
            refusal = refusal or error
    if not out:
        raise refusal
    # The less usual way of counting the years is tried only if the usual one does not fit the weekday.
    if "weekday" in got:
        wanted = got["weekday"][0]
        kept = [x for x in out if x.first == x.last and c.weekday(x.first) == wanted]
        if not kept:
            days = list(dict.fromkeys(c.WEEKDAYS[c.weekday(x.first)] 
                                     for x in out if x.first == x.last and not any("less usual" in n for n in x.notes)))
            raise c.ImpossibleDate(f"that day was not a {c.WEEKDAYS[wanted]}, but a {' or a '.join(days)}")
        likely = [x for x in kept if not any("less usual" in n for n in x.notes)]
        out = likely or kept
    # Where two ways of counting give one day, only what both assume is said.
    days = {}
    for x in out:
        old = days.get((x.first, x.last))
        days[x.first, x.last] = x if not old else dataclasses.replace(
            old, notes=tuple(n for n in old.notes if n in x.notes), status=min(old.status, x.status, key=WORST.index))
    return list(days.values())


WORST = ("verified", "approximate")


def _states(era, got):
    if "state" in got:
        return [(["expired", "current"][got["state"][0]], ())]
    usual = (era["usual"], (f"The years of this era are usually given "
                            f"{'after they had ended' if era['usual'] == 'expired' else 'while they ran'}, "
                            "and are taken so.",))
    if "weekday" not in got:
        return [usual]
    other = {"expired": "current", "current": "expired"}[era["usual"]]
    return [usual, (other, (f"The year is taken as {other}, which was less usual, because the weekday then fits.",))]


def _check(era, year, state):
    start = year + int(era["ad_offset"]) + (0 if state == era["usual"] else 1 if state == "expired" else -1)
    if not FIRST <= start <= LAST:
        raise c.ImpossibleDate(f"these calendars are offered here for the years from AD {FIRST} to {LAST}")


def _lunar_tries(era, got):
    month = got["lunar"][0]
    if "new" in got or "tithi" in got:
        day = (got.get("new") or got["tithi"])[0]
        half = 2 if "new" in got else 1 if day == 15 else got.get("fortnight", [0])[0]
        if got["number"] not in (None, day) and not (half == 2 and got["number"] in (15, 30)):
            return []
    else:
        half, day = got["fortnight"][0], got["number"]
        if day is None:
            return []
        day = 30 if half == 2 and day == 15 else day
    if not half or not (1 <= day <= 15 or half == 2 and day == 30):
        raise c.ImpossibleDate("a fortnight has 15 tithis at most")
    tithi = day if half == 1 or day == 30 else day + 15
    tries = []
    for state, said in _states(era, got):
        for scheme in era["schemes"].split(";") if half == 2 else [""]:
            tries.append(functools.partial(_lunar, era, got, state, said, scheme, month, tithi))
    return tries


def _lunar(era, got, state, said, scheme, month, tithi):
    _check(era, got["year"], state)
    added = got.get("leap", [None])[0]
    moved = scheme == "purnimanta" and added != 1
    amanta = (month + 10) % 12 + 1 if moved else month
    kali = _kali(era, got["year"], amanta, state)
    moons = year_of_moons(kali)
    name = month_name("lunar", month)
    if added == 1 and (amanta, True) not in moons:
        extra = next((m for m, a in moons if a), None)
        raise c.ImpossibleDate(f"there was no added {name} in that year. " + (
            f"The added month was {month_name('lunar', extra)}" if extra else "It had no added month"))
    if (amanta, added == 1) not in moons:
        raise c.ImpossibleDate(f"the month {name} was left out of that year")
    ways = [(added == 1, ())]
    if added is None and not moved and (amanta, True) in moons:
        ways = [(False, ("The year had two months of this name. The ordinary one is taken.",)),
                (True, ("The year had two months of this name. The added one is taken.",))]
    notes = said
    if len(era["schemes"].split(";")) > 1 and scheme:
        notes += ({"amanta": "The month is taken to run from new moon to new moon, as in the south and west.",
                   "purnimanta": "The month is taken to run from full moon to full moon, as in the north."}[scheme],)
    if era["id"].startswith("vikrama"):
        notes += ({"vikrama": "The Vikrama year is taken to begin with Chaitra, as in the north.",
                   "vikrama-karttika": "The Vikrama year is taken to begin with Kārttika, as in Gujarat."}[era["id"]],)
    out = []
    for leap, more in ways:
        days, begins, ends = days_of_tithi(moons[amanta, leap], tithi)
        reason = f"{'Adhika ' if leap else ''}{name} {_fortnight(tithi)}, {era['name'].split(',')[0]} {got['year']} {state}."
        extra = ("The tithi began and ended between two sunrises, and is given the day in which it fell.",) \
            if START + math.ceil(begins - 0.25) > days[0] else ()
        if len(days) == 2:
            extra = ("The tithi was running at two sunrises, so both days bear its number.",)
        for jdn in days:
            out.append(Found(jdn, jdn, (reason, *extra), notes + more, "verified"))
        # Sunrise and the length of the tithi differ a little from place to place.
        for moment, near in ((begins, days[0] - 1), (ends, days[-1] + 1)):
            sunrise = near - START + 0.25
            if near not in days and abs(moment - sunrise) < HOUR and not (extra and len(days) == 1):
                out.append(Found(near, near, (reason,), (*notes, *more, NEAR), "approximate"))
    return out


NEAR = "Worked out for Ujjain, the time falls within an hour of the limit, so another place could have had this day."


def _solar_tries(era, got):
    return [functools.partial(_solar, era, got, state, said) for state, said in _states(era, got)]


def _solar(era, got, state, said):
    _check(era, got["year"], state)
    month, rule = got[era["months"]][0], era["rule"]
    kali = _kali(era, got["year"], month, state)
    first, close = solar_month(rule, kali, month)
    after, after_close = solar_month(rule, kali + month // 12, month % 12 + 1)
    name = month_name(era["months"], month)
    way = {"bengal": "Bengal", "orissa": "Orissa", "tamil": "the Tamil country", "malabar": "Malabar"}[rule]
    given = f"{got['number']} " if got["number"] else ""
    reason = (f"{given}{name}, {era['name']}, {got['year']} {state}.",
              f"By the rule of {way} the month began on {_said(first)} and had {after - first} days.")
    notes = said
    if got["number"] is None:
        return [Found(first, after - 1, reason, notes, "approximate" if close or after_close else "verified")]
    if not 1 <= got["number"] <= after - first + (1 if close or after_close else 0):
        raise c.ImpossibleDate(f"{name} {got['year']} had {after - first} days")
    jdn = first + got["number"] - 1
    out = [Found(jdn, jdn, reason, notes, "verified")]
    if close:
        moment = _entry(kali, month, _rules(rule)["follows"]) - 0.25 + _rules(rule)["minutes"] / 1440
        other = jdn - 1 if moment % 1 >= _rules(rule)["limit"] or moment % 1 < HOUR and _rules(rule)["limit"] == 1 else jdn + 1
        out.append(Found(other, other, reason[:1], (*notes, NEAR), "approximate"))
    return out


def _said(jdn):
    kind = "gregorian" if jdn >= c.to_jdn("gregorian", 1582, 10, 15) else "julian"
    year, month, day = c.from_jdn(kind, jdn)
    return f"{day} {next(r['name'] for r in table('months') if int(r['month']) == month)} {year}"
