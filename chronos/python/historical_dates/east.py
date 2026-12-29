"""Dates of Japan, China, Korea and Vietnam: the year of an era or a ruler, a month of the moon, a day.

data/east_eras.csv holds the eras and rulers, data/east_months.csv the months of each year, and
data/east_month_tables.csv says where each table of months comes from. js/east.mjs is the
same program in JavaScript.
"""
import dataclasses
import functools
import re
import unicodedata

from . import calendars as c
from .tables import table

COUNTRIES = {"japan": "Japan", "china": "China", "korea": "Korea", "vietnam": "Vietnam"}
HAN = re.compile("[\u3005\u3007\u3400-\u9fff\uf900-\ufaff]")


def _jdn(text):
    sign = -1 if text.startswith("-") else 1
    year, month, day = map(int, text.lstrip("-").split("-"))
    date = sign * year, month, day
    return c.to_jdn("gregorian" if date >= (1582, 10, 15) else "julian", *date)


def _shown(jdn):
    kind = "gregorian" if jdn >= c.to_jdn("gregorian", 1582, 10, 15) else "julian"
    year, month, day = c.from_jdn(kind, jdn)
    name = next(r["name"] for r in table("months") if int(r["month"]) == month)
    return f"{day} {name} {year if year > 0 else f'{1 - year} BC'}"


def ordinal(n):
    return f"{n}{'th' if n % 100 in (11, 12, 13) else {1: 'st', 2: 'nd', 3: 'rd'}.get(n % 10, 'th')}"


# The months.

@functools.lru_cache(maxsize=None)
def _years():
    return {(r["table"], int(r["year"])): r for r in table("east_months")}


@functools.lru_cache(maxsize=None)
def months(name, year):
    """[(month, whether a leap month, first JDN, last JDN)] of a year, or None."""
    row = _years().get((name, year))
    if not row:
        return None
    out, start = [], _jdn(row["begins"])
    for piece in row["months"].split():
        size = 30 if piece[-1] == "L" else 29
        out.append((int(piece[:-1].rstrip("+")), "+" in piece, start, start + size - 1))
        start += size
    return out


@functools.lru_cache(maxsize=None)
def _tables():
    return {r["id"]: r for r in table("east_month_tables")}


def _others(name):
    """The tables that differ from this one in some years."""
    return [r["id"] for r in table("east_month_tables") if r["other_of"] == name]


def _named(name):
    """{Chinese word: month}, where a table has names of its own for some months."""
    return dict((p.split("=")[0], int(p.split("=")[1])) for p in _tables()[name]["named"].split(";") if p)


def month_table(era, year):
    """The table for a year: an era may pass from one to another."""
    found = ""
    for part in era["months"].split(";"):
        start, _, name = part.rpartition(" ")
        if not start or year >= int(start):
            found = name
    return found


# The eras.

@functools.lru_cache(maxsize=None)
def _reach(identifier):
    """(first JDN, last JDN or None, last year of the calendar or None) of an era."""
    era = next(r for r in table("east_eras") if r["id"] == identifier)
    first = _jdn(era["begins"])
    if not era["ends"]:
        return first, None, None
    last = _jdn(era["ends"])
    return first, last, max(int(era["first_year"]), _year_of(era, last))


def _year_of(era, jdn):
    """The year of the calendar in which a day fell."""
    near = c.from_jdn("gregorian", jdn)[0]
    for year in (near + 1, near, near - 1):
        rows = months(month_table(era, year), year)
        if rows and rows[0][2] <= jdn <= rows[-1][3]:
            return year
    return near


def say(era, year, month=0, leap=False, day=0, name=None):
    """Tenshō 10, 6th month, day 2."""
    called = era["name"] or era["han"].split(";")[0]
    if name == "gregorian" and month:
        shown = next(r["name"] for r in table("months") if int(r["month"]) == month)
        return f"{called} {year}, {f'{day} ' if day else ''}{shown}"
    own = {v: k for k, v in _named(name).items()} if name in _tables() else {}
    text = f"{called} {year}"
    if month:
        text += f", {own[month]}月" if own.get(month, "") and month > 12 else \
            f", {'leap ' if leap else ''}{ordinal(month)} month"
    return text + (f", day {day}" if day else "")


def _in_table(name, jdn):
    """(year, month, whether leap, day) of a day in a table of months, or None."""
    if name == "gregorian":
        year, month, day = c.from_jdn("gregorian", jdn)
        return year, month, False, day
    until = _tables()[name]["used_until"]
    if until and jdn > _jdn(until):
        return None
    near = c.from_jdn("gregorian", jdn)[0]
    for year in (near + 1, near, near - 1):
        for month, leap, first, last in months(name, year) or ():
            if first <= jdn <= last:
                return year, month, leap, jdn - first + 1
    return None


@functools.lru_cache(maxsize=None)
def _by_country(country):
    return [(r, *_reach(r["id"])[:2]) for r in table("east_eras") if r["country"] == country]


def from_jdn(country, jdn):
    """[(era id, year, month, whether leap, day)]: more than one where there were rival courts."""
    found = []
    for era, first, last in _by_country(country):
        if first <= jdn and (last is None or jdn <= last):
            for part in reversed(era["months"].split(";")):
                name = part.rpartition(" ")[2]
                date = _in_table(name, jdn)
                if date and month_table(era, date[0]) == name:
                    if date[0] >= int(era["first_year"]):
                        found.append((era["id"], date[0] - int(era["first_year"]) + 1, *date[1:]))
                    break
    return found


def to_jdn(identifier, year, month, leap, day):
    era = next(r for r in table("east_eras") if r["id"] == identifier)
    western = int(era["first_year"]) + year - 1
    return _day(era, year, western, month_table(era, western), month, leap, day)


def write_in(country, jdn):
    """The day in the eras of a country, or None. Where courts were rivals, up to four are given."""
    out = []
    for identifier, year, month, leap, day in from_jdn(country, jdn):
        era = next(r for r in table("east_eras") if r["id"] == identifier)
        text = say(era, year, month, leap, day, month_table(era, int(era["first_year"]) + year - 1))
        out.append(text + (f" ({era['state']})" if era["state"] else ""))
    if len(out) > 4:
        out = [*out[:4], "and others"]
    return "; ".join(out) or None


# Reading.

@dataclasses.dataclass(frozen=True)
class Match:
    era: str
    year: int
    month: int          # 0 if only a year is given
    leap: bool
    day: int            # 0 if only a month is given; -1 for the last day
    sign: int           # the day's place in the cycle of sixty, or -1
    year_sign: int      # the year's place in that cycle, or -1
    gregorian: bool     # the month was named as March, not as the 3rd month
    han_month: str      # how the month was written, if in Chinese characters


@functools.lru_cache(maxsize=None)
def _variants():
    return {r["variant"]: r["standard"] for r in table("han_variants")}


def _standard(text):
    return "".join(_variants().get(x, x) for x in text)


@functools.lru_cache(maxsize=None)
def _signs():
    stems, branches = ([r for r in table("stems_branches") if r["kind"] == kind] for kind in ("stem", "branch"))
    found = {}
    for n in range(60):
        stem, branch = stems[n % 10], branches[n % 12]
        found[_standard(stem["han"] + branch["han"])] = found[stem["name"] + branch["name"]] = n
    return found


@functools.lru_cache(maxsize=None)
def _han_numbers():
    return {_standard(r["word"]): int(r["value"]) for r in table("numerals") if r["language"] == "han"}


def _han_number(text):
    """廿三 is 23, 三十 is 30, 一三 is 13; None if it is not a number."""
    if text.isdigit():
        return int(text)
    values = [_han_numbers().get(x) for x in text]
    if not text or None in values:
        return None
    if 10 not in values and not (values[0] in (20, 30) and len(values) > 1):
        return int("".join(map(str, values))) if all(v < 10 for v in values) else values[0]
    total, unit = 0, 0
    for value in values:
        if value == 10:
            total += 10 * (unit or 1)
            unit = 0
        elif value > 10:
            total += value
        else:
            unit = value
    return total + unit


@functools.lru_cache(maxsize=None)
def _han_names():
    found = {}
    for era in table("east_eras"):
        for name in era["han"].split(";"):
            found.setdefault(_standard(name), []).append(era)
    return found


_REST = re.compile(
    r"帝?(?P<year>[^年]{1,4})年(?:歲次|歲在)?(?P<ys>[^月日年]{2})?(?:(?:春|夏|秋|冬)?(?P<leap>閏)?(?P<month>[^月日]{1,2})月[大小]?"
    r"(?:初?(?P<both>[^日朔晦初]{1,3})日?(?P<bs>SIGN)日?|初?(?P<day>[^日朔晦初]{1,3})日?(?P<new>朔)?|(?P<edge>朔|晦)日?)?)?")


@functools.lru_cache(maxsize=None)
def _rest():
    """What may follow the name of an era, with the letters as `_standard` writes them."""
    signs = "|".join(name for name in _signs() if HAN.match(name))
    pattern = _REST.pattern.replace("SIGN", signs)
    return re.compile(pattern.replace("閏", _standard("閏")).replace("歲", _standard("歲")))


def _match_han(text):
    text = _standard(re.sub(r"[\s,.、，。・()（）]", "", unicodedata.normalize("NFKC", text)))
    out = []
    for size in range(6, 0, -1):
        for start in range(0, max(0, len(text) - size)):
            eras = _han_names().get(text[start:start + size])
            if not eras:
                continue
            before, rest = text[:start], text[start + size:]
            found = _rest().fullmatch(rest)
            made = found and _han_parts(found)
            if made:
                out += [Match(era["id"], *made) for era in eras if _fits(era, before)]
        if out:
            return out
    return out


def _han_parts(found):
    signs = _signs()
    year, sign, year_sign = _han_number(found["year"]), -1, -1
    if found["ys"]:
        year_sign = signs.get(found["ys"], -1)
        if year_sign < 0:
            return None
    if not year:
        return None
    if not found["month"]:
        return year, 0, False, 0, -1, year_sign, False, ""
    month, day = _han_number(found["month"]), 0
    if month is None:
        return None
    if found["edge"]:
        day = 1 if found["edge"] == "朔" else -1
    elif found["both"]:
        day, sign = _han_number(found["both"]), signs.get(found["bs"], -1)
        if day is None or sign < 0:
            return None
    elif found["day"]:
        day = _han_number(found["day"])
        if day is None:
            day, sign = 0, signs.get(found["day"], -1)
            if sign < 0:
                return None
        if found["new"]:
            day = 1
    return year, month, bool(found["leap"]), day, sign, year_sign, False, found["month"]


def _fits(era, before):
    """Whether the words before the name of an era (country, state, ruler) belong to it."""
    if not before:
        return True
    state = _standard(era["state_han"])
    country = {"japan": "日本", "china": "中國", "korea": "朝鮮", "vietnam": "越南"}[era["country"]]
    parts = [_standard(country), state, state[-1:], _standard(era["ruler"]), _standard("皇帝"), "帝", "大", "王"]
    for part in sorted({p for p in parts if p}, key=len, reverse=True):
        before = before.replace(part, "", 1)
    return not before


SMALL = {"the", "of", "on", "in", "era", "period", "reign", "nengo", "emperor", "king", "dynasty", "court",
         "empire", "s", "and", "lunar", "calendar"}
LEAP = {"leap", "intercalary"}
LABELS = {"year": "year", "years": "year", "month": "month", "moon": "month", "day": "day"}
PEOPLE = {"japan": "japan", "japanese": "japan", "china": "china", "chinese": "china", "korea": "korea",
          "korean": "korea", "vietnam": "vietnam", "vietnamese": "vietnam", "annam": "vietnam"}


def _fold(text, country):
    """One spelling for the many ways of writing a name in Roman letters."""
    text = unicodedata.normalize("NFKD", text.replace("Đ", "D").replace("đ", "d")).lower()
    text = re.sub("[^a-z]", "", text)
    if country == "japan":
        # Kwan-yei, Tem-po, Kyouhou
        text = re.sub("m(?=[bpm])", "n", text).replace("kw", "k").replace("gw", "g").replace("ye", "e")
        text = text.replace("ou", "o").replace("oo", "o").replace("uu", "u").replace("dz", "z")
    return text


@functools.lru_cache(maxsize=None)
def _roman_names():
    found = {}
    for era in table("east_eras"):
        for name in [era["name"], *era["other_names"].split(";")]:
            if name:
                rows = found.setdefault((era["country"], _fold(name, era["country"])), [])
                if era not in rows:
                    rows.append(era)
    return found


@functools.lru_cache(maxsize=None)
def _state_words():
    return {w for r in table("east_eras") for w in re.findall("[a-z]+", _fold_words(r["state"]))}


def _fold_words(text):
    text = unicodedata.normalize("NFKD", text.replace("Đ", "D").replace("đ", "d")).lower()
    return "".join(x for x in text if not unicodedata.combining(x))


def _match_roman(words, number, month_names):
    """words are plain words: lower case, no accents."""
    words = [w for word in words for w in (re.split("[/-]", word) if re.fullmatch(r"\d+([/-]\d+)+", word) else [word])]
    out = []
    for size in range(5, 0, -1):
        for start in range(len(words) - size + 1):
            piece = words[start:start + size]
            if any(w.isdigit() for w in piece):
                continue
            eras = [e for land in COUNTRIES for e in _roman_names().get((land, _fold("".join(piece), land)), ())]
            if eras:
                out += _roman_parts(eras, words, start, start + size, number, month_names)
        if out:
            return out
    return out


def _roman_parts(eras, words, start, end, number, month_names):
    rest = [(i, w) for i, w in enumerate(words) if not start <= i < end]
    if len("".join(words[start:end])) < 4 and not any(w in {"era", "period"} | _state_words() for _, w in rest):
        return []                               # "Wu 3" is too little to go on
    numbers, labels, leap, named, sign, wanted, lands = {}, [], False, 0, -1, set(), set()
    for i, word in rest:
        value = number(word)
        if value is not None:
            numbers[i] = value
        elif word in LABELS:
            labels.append((i, LABELS[word]))
        elif word in LEAP:
            leap = True
        elif word in _signs():
            sign = _signs()[word]
        elif word in PEOPLE:
            lands.add(PEOPLE[word])
        elif word in month_names and not named:
            named = month_names[word]
        elif word in _state_words() and word not in SMALL:
            wanted.add(word)
        elif word not in SMALL:
            return []
    got, used = {}, set()
    for i, label in labels:
        spot = next((j for j in (i - 1, i + 1) if j in numbers and j not in used), None)
        if spot is None:
            if label == "day" and sign >= 0:
                continue
            return []
        if label in got:
            return []
        got[label] = numbers[spot]
        used.add(spot)
    free = [i for i in numbers if i not in used]
    if "year" not in got and free:
        spot = next((i for i in (end, end + 1, start - 1, start - 2) if i in free), free[0])
        got["year"] = numbers[spot]
        free.remove(spot)
    if named:
        if "month" in got or leap:
            return []
        got["month"] = named
    for label in ("month", "day"):
        if label not in got and free:
            got[label] = numbers[free.pop(0)]
    if free or not got.get("year") or got.get("month") == 0 or got.get("day") == 0 \
            or ("day" in got or leap or sign >= 0) and "month" not in got:
        return []
    kept = [e for e in eras if (not lands or e["country"] in lands)
            and wanted <= set(re.findall("[a-z]+", _fold_words(e["state"])))]
    return [Match(e["id"], got["year"], got.get("month", 0), leap, got.get("day", 0), sign, -1, bool(named), "")
            for e in kept]


def match(text, plain, number, month_names):
    """Every way of reading the whole text as a date of one of these countries."""
    if HAN.search(text):
        return _match_han(text)
    return _match_roman(plain(text.replace("Đ", "D").replace("đ", "d")), number, month_names)


def find_han(text):
    """Where dates stand in Chinese or Japanese text, which has no spaces: [(start, end)]."""
    out, start = [], 0
    while start < len(text):
        near = text.find("年", start)
        if near < 0:
            break
        start = max(start, near - 12)
        found = None
        while start < near and not found:
            ends = range(min(len(text), near + 20), near, -1)
            found = next(((start, end) for end in ends if HAN.match(text[start]) and HAN.match(text[end - 1])
                          and _match_han(text[start:end])), None)
            start += 1
        out += [found] if found else []
        start = found[1] if found else near + 1
    return out


# From a match to days.

def _day(era, count, year, name, month, leap, day, sign=-1):
    """The JDN of a day in one table of months. ImpossibleDate says why there is none."""
    if name == "gregorian":
        return c.to_jdn("gregorian", year, month, day)
    rows = months(name, year)
    if rows is None:
        raise c.ImpossibleDate(f"no table of the months of {era['name']} {count} has been found")
    row = next((r for r in rows if r[0] == month and r[1] == leap), None)
    called = say(era, count)
    if row is None:
        leaps = [r[0] for r in rows if r[1]]
        if leap:
            raise c.ImpossibleDate(f"{called} had no leap {ordinal(month)} month. Its leap month followed the "
                                   f"{ordinal(leaps[0])}" if leaps else f"{called} had no leap month")
        raise c.ImpossibleDate(f"{called} had no {ordinal(month)} month")
    first, last = row[2], row[3]
    if sign >= 0:
        found = first + (sign - (first + 49)) % 60
        if found > last or day > 0 and found != first + day - 1:
            raise c.ImpossibleDate("that day of the cycle of sixty did not fall " + (
                "on that day" if day > 0 else "in that month"))
        jdn = found
    else:
        jdn = last if day < 0 else first + day - 1
        if jdn > last:
            raise c.ImpossibleDate(f"the {'leap ' if leap else ''}{ordinal(month)} month of {called} had only "
                                   f"{last - first + 1} days")
    until = _tables()[name]["used_until"]
    if until and jdn > _jdn(until):
        raise c.ImpossibleDate(f"this calendar was given up after {_shown(_jdn(until))}")
    return jdn


def _span(era, count, year, name, match, month):
    """(first JDN, last JDN) in one table."""
    if match.day or match.sign >= 0:
        jdn = _day(era, count, year, name, month, match.leap, match.day, match.sign)
        return jdn, jdn
    if name == "gregorian":
        if month:
            return (c.to_jdn("gregorian", year, month, 1),
                    c.to_jdn("gregorian", year, month, c.days_in_month("gregorian", year, month)))
        return c.to_jdn("gregorian", year, 1, 1), c.to_jdn("gregorian", year, 12, 31)
    rows, until = months(name, year), _tables()[name]["used_until"]
    if month:
        first = _day(era, count, year, name, month, match.leap, 1)
        last = next(r[3] for r in rows if r[2] == first)
    elif rows is None:
        raise c.ImpossibleDate(f"no table of the months of {era['name']} {count} has been found")
    else:
        first, last = rows[0][2], rows[-1][3]
    return first, min(last, _jdn(until)) if until else last


@dataclasses.dataclass(frozen=True)
class Found:
    first: int
    last: int
    reasons: tuple
    notes: tuple
    status: str
    late: bool = False      # the name was used after it had been given up


def _reasons(era, count, year, month, match, name, first, last):
    where = COUNTRIES[era["country"]] + (f", {era['state']}" if era["state"] else "")
    out = [f"{say(era, count, month, match.leap, max(match.day, 0), name)} ({where})."]
    if month and name != "gregorian" and first == last:
        row = next(r for r in months(name, year) if r[2] <= first <= r[3])
        out.append(f"The month began on {_shown(row[2])} and had {row[3] - row[2] + 1} days.")
    starts, ends, last_year = _reach(era["id"])
    if count == 1 and era["kind"] == "era" and era["status"] != "approximate" and first <= starts:
        out.append(f"The name was adopted on {_shown(starts)}. The whole of that year was afterwards called by it."
                   if first < starts else f"The name was adopted on {_shown(starts)}.")
    if month == 0 and last_year == year and count > 1 and era["kind"] == "era" \
            and not era["ends_known"] and ends < last:
        out.append(f"The name was given up on {_shown(ends + 1)}.")
    if era["country"] == "japan" and era["state"]:
        for other, begins, finish in _by_country("japan"):
            if other["state"] and not set(other["state"].split(" and ")) & set(era["state"].split(" and ")) \
                    and begins <= first and first <= finish:
                out.append(f"In the {other['state']} this year was {say(other, year - int(other['first_year']) + 1)}.")
    return out


def days_of(match):
    """[Found] for a match, the usual one first. ImpossibleDate says why there is none."""
    era = next(r for r in table("east_eras") if r["id"] == match.era)
    count, year = match.year, int(era["first_year"]) + match.year - 1
    name = month_table(era, year)
    ends, last_year = _reach(era["id"])[1:]
    notes, status, late = [], "verified", False
    if last_year is not None and year > last_year:
        if year > last_year + 1 or era["kind"] == "ruler" and not era["ends_known"]:
            total = last_year - int(era["first_year"]) + 1
            raise c.ImpossibleDate(f"{era['name'] or era['han'].split(';')[0]} had only "
                                   f"{total} year{'s' if total > 1 else ''}")
        notes.append("The years of the next ruler begin with this one. This ruler is taken to have still reigned in "
                     "part of it." if era["kind"] == "ruler" else
                     f"The name had been given up {'by' if era['ends_known'] else 'on'} {_shown(ends + 1)}. It is taken "
                     "to have been still in use where the news had not come.")
        late = True
        status = "approximate"
    if era["other_first_year"]:
        notes.append(f"The sources disagree on the first year of this name: {era['first_year']} here, "
                     f"{era['other_first_year']} by another count.")
        status = max(status, "disputed", key=WORST.index)
    if match.year_sign >= 0 and (year - 4) % 60 != match.year_sign:
        raise c.ImpossibleDate("the sign of the year in the cycle of sixty does not fit its number")
    if match.gregorian and name != "gregorian":
        raise c.ImpossibleDate(f"{say(era, count)} was a year of the old calendar. Give the month by its number, "
                               "as in “3rd month”")
    if name != "gregorian" and months(name, year) is None:
        return [_whole_year(era, count, year, match, notes)]
    month = match.month
    tries = [month]
    own = _named(name) if name != "gregorian" else {}
    if own and month:
        word = match.han_month
        if word:
            tries = [own.get(word, month)]
        elif month == 1:
            tries = sorted({v for k, v in own.items() if _han_number(k) == 1})
        elif month == 12:
            tries = [own.get(_standard("臘"), 12)]
    out, refusal, seen = [], None, set()
    for one in tries:
        try:
            first, last = _span(era, count, year, name, match, one)
        except c.ImpossibleDate as error:
            refusal = refusal or error
            first = None
        else:
            seen.add((first, last))
            state = max(status, _alone(name, year), key=WORST.index)
            more = []
            if _alone(name, year) == "unverified":
                more = ["Only one table of these months has been found, so the day has not been checked against another."]
            out.append(Found(first, last, tuple(_reasons(era, count, year, one, match, name, first, last)),
                             (*notes, *more), state))
        for other in _others(name) if name != "gregorian" else ():
            if not months(other, year):
                continue
            try:
                span = _span(era, count, year, other, match, one)
            except c.ImpossibleDate:
                continue
            if span in seen:
                continue
            seen.add(span)
            if first is not None and out:
                out[0] = dataclasses.replace(out[0], status=max(out[0].status, "disputed", key=WORST.index))
            out.append(Found(*span, tuple(_reasons(era, count, year, one, match, other, *span)),
                             (*notes, f"This follows {_tables()[other]['name']}, which differ here."), "disputed"))
    if not out:
        raise refusal
    return [dataclasses.replace(one, late=late) for one in out]


WORST = ("verified", "approximate", "disputed", "unverified")


def _alone(name, year):
    if name == "gregorian":
        return "verified"
    return "unverified" if _years()[name, year]["status"] == "unverified" else "verified"


def _whole_year(era, count, year, match, notes):
    """No table of months: a marked range for the whole year."""
    kind = "gregorian" if year > 1582 else "julian"
    if kind != "gregorian":
        raise c.ImpossibleDate(f"no table of the months of {say(era, count)} has been found")
    first, last = c.to_jdn(kind, year, 1, 21), c.to_jdn(kind, year + 1, 2, 20)
    return Found(first, last, (f"{say(era, count)} ({COUNTRIES[era['country']]}, {era['state']}).",),
                 (*notes, "No table of the months of this year has been found, so the whole year is given. It began "
                  "at some new moon between 21 January and 20 February."), "approximate")
