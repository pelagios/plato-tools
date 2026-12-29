"""Read a date as an English source writes it.

read("the eve of St Bartholomew, 12 Edward III") returns every day the words can mean,
with the reasons, or a refusal that says why. Nothing is guessed silently.

The work has four steps: tidy the words, find the year, turn the rest into days,
and keep the days that fall in that year. Every name and phrase is a row in data/.
js/reader.mjs is the same program in JavaScript.
"""
import dataclasses
import functools
import re
import unicodedata

from . import calendars as c, east, feasts as f, indian, other, regnal
from .tables import table


class CannotRead(ValueError):
    """The words cannot be turned into a day. The message says why."""


@dataclasses.dataclass(frozen=True)
class Reading:
    calendar: str
    calendar_to: str        # differs from `calendar` only for a span across the change
    date_from: str
    date_to: str
    weekday: str            # of a single day; None for a span
    written: str
    jdn_from: int
    jdn_to: int
    iso_from: str
    iso_to: str
    status: str
    assumptions: tuple
    explanation: str
    usual: bool = True      # False if a feast is meant that the name does not usually mean
    place: str = None       # whose calendar and year were used, if a place of data/reforms.csv


@dataclasses.dataclass(frozen=True)
class Result:
    original: str
    refusal: str
    readings: tuple


MOST = 100                  # days listed for "every Tuesday" and the like
WORST = ("verified", "approximate", "disputed", "unverified")
FILLER = {"the", "of", "a", "on", "upon", "at", "ye", "in", "feast", "day", "saint", "being",
          "next", "is", "ys", "his", "s", "to", "wit"}
ROMAN = {"i": 1, "v": 5, "x": 10, "l": 50, "c": 100, "d": 500, "m": 1000}


# Step 1. Tidy the words.

@functools.lru_cache(maxsize=65536)
def roman(word):
    """The value of a Roman numeral, as j, ij, iiij, xiv; None if it is not one."""
    letters = word.replace("j", "i")
    if not letters or any(x not in ROMAN for x in letters):
        return None
    values = [ROMAN[x] for x in letters]
    return sum(-v if any(v < w for w in values[i + 1:i + 2]) else v for i, v in enumerate(values))


@functools.lru_cache(maxsize=None)
def _phrases():
    """data/words.csv as {first word: [(words, replacement), ...]}, longest first."""
    found = {}
    for row in table("words"):
        words = row["phrase"].split()
        found.setdefault(words[0], []).append((words, row["means"].split()))
    for rows in found.values():
        rows.sort(key=lambda r: -len(r[0]))
    return found


def plain(text):
    """Lower case, no accents, no stops: a list of words."""
    text = text.replace("Æ", "ae").replace("æ", "ae").replace("þ", "th").replace("Þ", "th")
    text = unicodedata.normalize("NFKD", text)
    text = "".join(x for x in text if not unicodedata.combining(x)).lower()
    text = re.sub("[\u2018\u2019\u02bc`]", "'", text)
    text = re.sub("[\u2010-\u2015]", "-", text)
    text = re.sub(r"'s\b|s'(?= |$)", lambda m: "s" if m[0] == "s'" else "", text)
    text = text.replace("&", " and ").replace("'", "")
    text = re.sub(r"\b(\d{3,4})-(\d{1,2})(?![\d-])", r"\1/\2", text)
    text = re.sub(r"[^a-z0-9/-]+", " ", text)
    text = re.sub(r"(?<!\d)-|-(?!\d)", " ", text)
    text = re.sub(r"\b(\d+)(st|nd|rd|th|d|er|e|i?es?me|me)\b", r"\1", text)      # 4th; the French 4e, 4me
    return text.split()


@functools.lru_cache(maxsize=None)
def _numerals():
    """{word: {language: (value, whether it multiplies)}} from data/numerals.csv."""
    found = {}
    for row in table("numerals"):
        found.setdefault(row["word"], {})[row["language"]] = (int(row["value"]), row["use"] == "times")
    return found


SMALL_ROMAN = re.compile("[xvij]+|x?l[xvij]*|xc[xvij]*")
LANGUAGES = ("latin", "french", "spanish")


def join_numbers(words):
    """A number in words, or in parted Roman numerals, as one figure: "mil quatre cens et huit" is 1408."""
    out, i = [], 0
    while i < len(words):
        word = words[i]
        value, end = max((_number_at(words, i, language) for language in LANGUAGES), key=lambda n: n[1])
        if end == i + 1 and (word in _known() or value >= 1000):
            end = i             # a single word that the other tables explain
        if end > i:
            out.append(str(value))
            i = end
            continue
        # "anno XX secundo", but not "anno XX, secundo idus"
        unit = _numerals().get(words[i + 1], {}).get("latin", (0,))[0] if i + 1 < len(words) else 0
        if word in {"xx", "xxx", "xl", "l", "lx"} and 0 < unit < 10 \
                and not re.match("kal|non|id|die|dies", " ".join(words[i + 2:i + 3])):
            out.append(str(roman(word) + unit))
            i += 2
            continue
        # The French XLIIe.
        ordinal_e = word[-1] == "e" and word != "le" and word not in _phrases() \
            and SMALL_ROMAN.fullmatch(word[:-1])
        out.append(word[:-1] if ordinal_e else word)
        i += 1
    return out


def _number_at(words, i, language):
    """(value, where it ends) of the number that begins at word i. It ends at i if there is none.

    Thousands, hundreds, tens and units each stand once, so "primo nono" is two numbers.
    """
    thousand = hundred = ten = unit = 0
    joins = {"et", "and", "y", "e"} if language == "spanish" else {"et", "and", "y"}
    end = i
    while True:
        j = end + 1 if end > i and words[end:end + 1] and words[end] in joins else end
        if j >= len(words):
            break
        word = words[j]
        value, times = _numerals().get(word, {}).get(language, (0, False))
        if times and not hundred and not ten:               # cent; quatre cens
            hundred, unit = 100 * (unit or 1), 0
        elif value >= 1000 and end == i:
            thousand = 1000
        elif end == i and re.fullmatch("m+[cd]*", word):    # mcccc xxx
            thousand = roman(word)
        elif 100 <= value < 1000 and not (hundred or ten or unit):
            hundred = value
        elif 20 <= value < 100 and not (ten or unit):
            ten = value
        elif value == 20 and unit == 4 and not ten and language == "french":     # quatre vingt
            ten, unit = 80, 0
        elif value == 10 and unit > 2 and not ten and language == "latin":       # tertio decimo
            ten = 10
        elif 10 <= value < 20 and not unit and (not ten or language == "french" and ten in {60, 80}):
            ten, unit = ten + 10, value - 10                # soixante dix; quatre vingt treize
        elif 0 < value < 10 and not unit and not times:
            unit = value
        elif value or not thousand or ten or unit:
            break
        elif not hundred and thousand % 1000 == 0 and re.fullmatch("[cd]+", word):   # m cccc xxxvii
            hundred = roman(word)
        elif not hundred and re.fullmatch("[ivxj]+c", word):    # mil iiiic
            hundred = 100 * roman(word[:-1])
        elif SMALL_ROMAN.fullmatch(word):
            return thousand + hundred + roman(word), j + 1
        else:
            break
        end = j + 1
    return thousand + hundred + ten + unit, end


# Words that may stand inside a form of words or the name of a place.
NAMED = {"our", "and", "lord", "king", "de", "du", "given", "from"} | FILLER


@functools.lru_cache(maxsize=None)
def _places():
    """Words of the names of the places the tables know: rome, holland."""
    return {w for r in table("reforms") for w in plain(r["place"] + " " + r["name"])}


def drop_place(words, first):
    """(the words, a note): without the place and form of words that open a dating clause.

    "Datum Rome apud Sanctum Petrum vij id. Januarii"; "Florentie die 2 Febr. 1470". `first` is how
    many words stand before the first comma. Only words that no table knows are ever left out,
    and the answer says which.
    """
    end, i, at = 0, 0, False
    while i < len(words):
        word = words[i]
        if at and word in {"saint", "s"} and i + 1 < len(words):   # apud Sanctum Petrum
            i += 2
            end = i
            continue
        place = i and word in _places() and words[0] == "given"     # Dat. Rome
        if not place and (number(word) or word in _known() and word not in NAMED):
            break
        if place or word not in NAMED:
            if not place and respell([word])[1]:                # an old spelling of something known
                break
            end = i + 1
        at = word == "at" or (at and word in FILLER)
        i += 1
    if not end:
        return words, ""
    rest = words[end:]
    if not (words[0] == "given" and len(rest) > 1) and not (any(_month([w]) for w in rest) and (
            end == first or rest[:1] == ["day"] or words[0] == "at")) \
            and not (words[0] == "at" and end == first):
        return words, ""
    left_out = " ".join(words[1 if words[0] in {"given", "at", "from"} else 0:end])
    return rest, f"“{left_out}” is taken as the place, or a form of words, and is not used."


def tidy(words):
    """Replace each spelling, abbreviation and Latin phrase by the usual English word."""
    phrases, out, i = _phrases(), [], 0
    while i < len(words):
        for old, new in phrases.get(words[i], ()):
            if words[i:i + len(old)] == old:
                out += new
                i += len(old)
                break
        else:
            out.append(words[i])
            i += 1
    return out


def skeleton(word):
    """A word with the commonest differences of old spelling taken out."""
    word = word.replace("y", "i").replace("w", "u").replace("v", "u").replace("ck", "k")
    word = re.sub(r"(.)\1", r"\1", word.replace("c", "k").replace("ph", "f"))
    return word[:-1] if word.endswith("e") and len(word) > 3 else word


def distance(a, b):
    """The number of letters to add, drop or change to turn one word into the other."""
    row = list(range(len(b) + 1))
    for i, x in enumerate(a, 1):
        last, row[0] = row[0], i
        for j, y in enumerate(b, 1):
            last, row[j] = row[j], min(row[j] + 1, row[j - 1] + 1, last + (x != y))
    return row[-1]


GRAMMAR = {"after", "before", "next", "last", "penultimate", "following", "preceding", "every", "each", "unless", "then",
           "term", "exchequer", "year", "day", "days", "week", "weeks", "month", "feast", "saint", "and",
           "king", "queen", "reign", "the", "of", "on", "in", "lent", "advent", "domini", "grace",
           "lord", "our", "dated", "given", "kalends", "nones", "ides", "pridie", "within", "from",
           "regni", "regis", "regine", "sovereign", "lady", "law"} | FILLER


@functools.lru_cache(maxsize=None)
def _known():
    """{skeleton: word} for every word that the tables or the grammar use, in a fixed order."""
    words = set(GRAMMAR) | set(COUNTS) | set(f._DAYS) | set(_month_names())
    for row in table("feasts"):
        for column in ("names", "other_names", "titles"):
            words.update(tidy(plain(row[column].replace(";", " "))))
    for row in table("rulers"):
        words.update(tidy(plain(row["name"] + " " + row["aliases"].replace(";", " "))))
    for row in table("around_feasts"):
        words.update(row["phrase"].split())
    for row in table("words"):
        words.update(row["phrase"].split())
    for row in table("law_terms"):
        words.add(row["term"])
    return tuple(sorted(w for w in words if w.isalpha()))


def respell(words):
    """Read an unknown word as the one known word nearest to it, and say so."""
    known, out, notes = _known(), [], []
    for word in words:
        if word in known or not word.isalpha() or len(word) < 4 or roman(word):
            out.append(word)
            continue
        bones = skeleton(word)
        allowed = 0 if len(bones) < 5 else 1 if len(bones) < 8 else 2
        near = sorted((distance(bones, skeleton(k)), k) for k in known
                      if len(k) > 3 and k[0] == word[0])
        near = [n for n in near if n[0] <= allowed]
        nearest = {" ".join(tidy([k])) for d, k in near if d == near[0][0]}
        if len(nearest) == 1:
            meant = nearest.pop()
            out += meant.split()
            if meant != word:
                notes.append(f"“{word}” is read as “{meant}”.")
        else:
            out.append(word)
    return out, notes


def number(word):
    if word.isdigit():
        return int(word)
    return roman(word)


def pared(words):
    return [w for w in words if w not in FILLER]


# Step 2. Find the year.

@functools.lru_cache(maxsize=None)
def _ruler_names():
    """[(words, [ruler ids])], longest first. A Roman number also stands as a figure."""
    names = {}
    for row in table("rulers"):
        for name in [row["name"]] + [a for a in row["aliases"].split(";") if a]:
            words = tuple(pared(tidy(plain(name))))
            if _month(words[:1]) and len(words) > 1:       # "Julii III" is also the third of July
                continue
            keys = [words] + ([words[:-1] + (str(roman(words[-1])),)] if roman(words[-1]) else [])
            for key in keys:
                if row["id"] not in names.setdefault(key, []):
                    names[key].append(row["id"])
    return sorted(names.items(), key=lambda n: -len(n[0]))


REIGN_WORDS = {"king", "queen", "reign", "year", "regni", "regis", "regine", "our", "lord",
               "lady", "sovereign", "and", "pope"} | FILLER


def _match(words, i, name):
    """Where the name ends if it begins at i. "the", "of" and "pope" may stand inside it."""
    for n, part in enumerate(name):
        while n and i < len(words) and words[i] in {"the", "of", "pope", "at"} and words[i] != part:
            i += 1
        if i >= len(words) or not (words[i] == part or (
                roman(part) and roman(words[i]) == roman(part))):     # iiij is iv
            return None
        i += 1
    return i


def _reign_alone(before, name, others):
    """Whether a name with no number is a ruler: "the reign of Anne", or "Anne" alone.

    "Mary Magdalene 1300" is not a queen.
    """
    if "saint" in before:
        return False
    if set(before) & {"reign", "king", "queen"}:
        return True
    left = pared(others)
    return not left or (len(left) == 1 and find_grace(left) is not None
                        and not feast_rows(list(name)))


@functools.lru_cache(maxsize=None)
def _realms():
    return {w["means"] for w in table("words") if w["kind"] == "realm"}


def find_ruler(words):
    """([ruler ids], [numbers], the other words), or None."""
    best = None
    for name, identifiers in _ruler_names():
        for i in range(len(words) - len(name) + 1):
            end = _match(words, i, name)
            if end is None or (best and i < best[2] and end > best[1]):
                continue
            # "Mar" is Queen Mary only after a number, and where no other year is given.
            if _month(name) and (not i or not number(words[i - 1]) or find_grace(words)):
                continue
            left, right = i, end
            numbers = []
            j = i - 1
            while j >= 0 and words[j] in (REIGN_WORDS | _realms()) - {"and", "saint", "feast"}:
                j -= 1
            # "Eugenii pape quarti anno secundo": a number that "year" brings in comes first.
            while words[right:right + 1] and words[right] in _realms() and words[right + 1:right + 2] == ["year"]:
                right += 1
            stated = words[right:right + 1] == ["year"] and right + 1 < len(words) \
                and 0 < (number(words[right + 1]) or 0) < 100
            if stated:
                numbers, right = [number(words[right + 1])], right + 2
            elif j >= 0 and number(words[j]) and number(words[j]) < 100:
                numbers, left = [number(words[j])], j
                if j >= 2 and words[j - 1] == "and" and number(words[j - 2]) \
                        and number(words[j - 2]) < 100:
                    numbers, left = [number(words[j - 2]), number(words[j])], j - 2
            elif right < len(words):
                j = right
                while j < len(words) and words[j] in (REIGN_WORDS | _realms()) - {"and", "saint", "feast"}:
                    j += 1
                if j < len(words) and number(words[j]) and number(words[j]) < 100 \
                        and _month(words[j + 1:j + 2]) is None:
                    numbers, right = [number(words[j])], j + 1
            # In "St Edmund the King, 20 Edward I" the King is the saint, and in "the Assumption
            # of our Lady, 12 Edward III" the Lady is no queen: only words after a number, or
            # joined to the name, belong to the ruler.
            loose = {"and", "saint", "feast", "day"} | ({"king", "queen", "our", "lord", "lady", "sovereign", "pope"}
                                                 if left < i else set())
            while left > 0 and words[left - 1] in (REIGN_WORDS | _realms() | {"beginning"}) - loose:
                left -= 1
            others = words[:left] + words[right:]
            if not numbers and not _reign_alone(words[:i], name, others):
                continue
            if best is None or bool(numbers) > bool(best[0][1]) \
                    or (bool(numbers) == bool(best[0][1]) and i > best[1]):
                best = ((identifiers, numbers, others), i, end)
    return best[0] if best else None


def find_grace(words):
    """(year, second year or None, the other words), or None: a year of grace."""
    for i in range(len(words) - 1, -1, -1):
        whole = re.fullmatch(r"(\d{3,4})(?:/(\d{1,4}))?", words[i])
        year = int(whole[1]) if whole else None
        if not whole and len(words[i]) > 3 and (roman(words[i]) or 0) > 300:
            year = roman(words[i])
        if year is None:
            continue
        second = None
        if whole and whole[2]:
            following = str(year + 1)
            if not following.endswith(whole[2]):
                raise CannotRead(f"{words[i]} is not a pair of years that follow each other")
            second = year + 1
        left, right = i, i + 1
        while left > 0 and words[left - 1] in {"year", "ad", "domini", "lord", "our", "grace",
                                               "of", "in", "the"}:
            left -= 1
        while right < len(words) and words[right] in {"ad", "domini"}:
            right += 1
        return year, second, words[:left] + words[right:]
    return None


@dataclasses.dataclass(frozen=True)
class Window:
    """The days a year could cover."""
    first: int
    last: int
    reason: str
    assumption: str = ""
    status: str = "verified"
    custom: bool = False    # the year was really begun so, then and there
    settled: int | None = None    # from this day on the assumption makes no difference


def _begins(row_or_code):
    """How a year was begun, in words: "on Easter Day"."""
    return next(r["name"] for r in table("year_styles") if r["begins"] == row_or_code)


def year_span(begins, year, kept):
    """(first, last) JDN of a year of grace begun in one of the ways in year_styles.csv."""
    first_day = kept.on_or_after
    if begins == "01-01":
        return first_day(year, 1, 1), first_day(year + 1, 1, 1) - 1
    if begins == "easter-late":
        return first_day(year + 1, 1, 1), kept.easter(year + 1) - 1
    if begins == "easter-early":
        return kept.easter(year), first_day(year + 1, 1, 1) - 1
    if begins == "easter":
        first, last = kept.easter(year), kept.easter(year + 1) - 1
    else:
        month, day = map(int, begins.split("-")[:2])
        # Christmas, and the Pisan 25 March, came before our 1 January of the same number.
        start = year - 1 if begins in ("12-25", "03-25-before", "09-01-before") else year
        first, last = first_day(start, month, day), first_day(start + 1, month, day) - 1
        if start < year:
            return first, last
    # The last year of the old custom ended early, on 31 December, as in England in 1751.
    rows = [r for r in table("year_begins") if r["place"] == kept.place]
    if any(r["begins"] == begins and r["used_until"] == str(year) for r in rows) \
            and any(r["begins"] == "01-01" and r["used_from"] == str(year + 1) for r in rows):
        last = first_day(year + 1, 1, 1) - 1
    return first, last


def grace_windows(year, second, begins, kept):
    if second:
        return [Window(*year_span("03-25", year, kept),
                       f"{old_year(year + 1)} is the year from 25 March {year} to 24 March {second}.")]
    if begins == "01-01":
        return [Window(*year_span(begins, year, kept), "")]
    if begins:
        if begins not in {r["begins"] for r in table("year_styles")}:
            raise CannotRead(f"a year begun on {begins} is not known here")
        return [Window(*year_span(begins, year, kept), "", f"The year was begun {_begins(begins)}.")]
    where = sentence(kept.name)
    rows = [r for r in table("year_begins") if r["place"] == kept.place
            and int(r["used_from"] or -9999) <= year <= int(r["used_until"] or 9999)]
    others = [r for r in rows if r["begins"] != "01-01"]
    if not others:
        note, status = "", "verified"
        if not rows:
            note = (f"When the year then began in {kept.name} is not recorded here. "
                    "It is taken to begin on 1 January.")
        else:
            status = rows[0]["status"]
            if rows[0]["note"]:
                return [Window(*year_span("01-01", year, kept), "", f"{rows[0]['note']}.", status,
                               settled=kept.easter(year))]
        return [Window(*year_span("01-01", year, kept), "", note, status)]
    customs = ", or ".join(dict.fromkeys(_begins(r["begins"]) for r in others))
    out = [Window(*year_span("01-01", year, kept), "", "The year is given as if it began on 1 "
                  f"January. In {kept.name} it then usually began {customs}.")]
    for row in others:
        note = f" {row['note']}." if row["note"] else ""
        out.append(Window(*year_span(row["begins"], year, kept), "", f"The year was begun "
                          f"{_begins(row['begins'])}, as was then usual in {kept.name}.{note}",
                          row["status"], custom=True))
    return out


def find_era(words):
    """Years of the Spanish era, or from the Creation: (row, year, the other words)."""
    names = [(phrase.split(), row) for row in table("eras") for phrase in row["phrases"].split(";")]
    for parts, row in sorted(names, key=lambda n: -len(n[0])):
        n = len(parts)
        for i in range(len(words) - n + 1):
            if words[i:i + n] != parts:
                continue
            after = i + n
            while words[after:after + 1] and words[after] in {"of", "de"}:
                after += 1
            for at in (after, i - 1):               # the number may stand on either side
                year = number(words[at]) if 0 <= at < len(words) else None
                if year and year > 99:
                    return row, year, words[:min(i, at)] + words[max(i + n, at + 1):]
    return None


def era_window(row, year):
    kept = f.style(row["calendar"])
    first, last = year_span(row["begins"], year + int(row["ad_less_era"]), kept)
    return Window(first, last, f"The year {year} of {row['name']} ran from {long_date(kept, first)} "
                               f"to {long_date(kept, last)}.")


def find_indiction(words):
    """(number, the other words), or None."""
    if "indiction" not in words:
        return None
    i = words.index("indiction")
    if i + 1 < len(words) and number(words[i + 1]):
        found, others = number(words[i + 1]), words[:i] + words[i + 2:]
    elif i and number(words[i - 1]):
        found, others = number(words[i - 1]), words[:i - 1] + words[i + 1:]
    else:
        raise CannotRead("the indiction has no number")
    if found > 15:
        raise CannotRead("indictions run only from 1 to 15")
    return found, others


def indiction_windows(windows, wanted):
    """The parts of each window that fall in the indiction, by each way of beginning it."""
    kept, out = f.style("julian"), []
    for window in windows:
        year = kept.date(window.first)[0]
        cuts, kinds = {window.first, window.last + 1}, []
        for row in table("indictions"):
            month, day = map(int, row["begins"].split("-"))
            for y in range(year - 1, kept.date(window.last)[0] + 1):
                first, last = kept.jdn(y, month, day), kept.jdn(y + 1, month, day) - 1
                # Begun on 1 January it bears the number of that year, and otherwise of the next.
                if ((y if month == 1 else y + 1) + 2) % 15 + 1 == wanted \
                        and first <= window.last and last >= window.first:
                    kinds.append((max(first, window.first), min(last, window.last), row["name"]))
                    cuts |= {kinds[-1][0], kinds[-1][1] + 1}
        cuts = sorted(cuts)
        for first, end in zip(cuts, cuts[1:]):
            names = list(dict.fromkeys(name for a, b, name in kinds if a <= first and end - 1 <= b))
            if names:
                out.append(Window(first, end - 1, window.reason, " ".join(filter(None, (
                    window.assumption, f"Indiction {wanted} fits {' and '.join(names)}."))),
                                  window.status))
    if not out:
        raise CannotRead(f"no part of that year was in indiction {wanted}")
    return out


def regnal_window(identifier, numbers):
    name = regnal.ruler(identifier)["name"]
    label, statute = f"{' & '.join(map(str, numbers))} {name}", ""
    try:
        if not numbers:
            first, last, rows = regnal.whole_reign(identifier)
            label = f"The reign of {name}"
        else:
            first, last, rows = regnal.regnal_year(identifier, *numbers)
    except regnal.NoSuchYear as error:
        first = _two_years(identifier, numbers)
        if first is None:
            raise CannotRead(sentence(str(error))) from None
        first, last, rows = first
        statute = ("Two years joined are taken as the citation of a statute, from a session that "
                   "ran through parts of both.")
    if last is None:
        raise CannotRead(f"{name} is still reigning: give a year of the reign")
    status = max((r["status"] for r in rows), key=WORST.index)
    kept = f.style(regnal.ruler(identifier)["place"])
    notes = [r["note"] + "." for r in rows if r["note"] and r["status"] != "verified"]
    notes += [r["other_source"] + "." for r in rows if r["other_source"]]
    return Window(first, last, f"{label} ran from {long_date(kept, first)} to "
                               f"{long_date(kept, last)}.", " ".join(filter(None, [statute, *notes])),
                  status)


COUNTS = {"main": "as king", "imperial": "as emperor", "sicilian": "as king of Sicily", "jerusalem": "as king of Jerusalem",
          "hungarian": "as king of Hungary", "bohemian": "as king of Bohemia"}


def find_counts(words):
    """({count: number}, the other words): "imperii 3" is the third year as emperor."""
    found, words = {}, list(words)
    skip = {"year", "vero", "regni", "our", "the", "of"}
    for i in [i for i, w in enumerate(words) if w in COUNTS]:
        j = i + 1
        while j < len(words) and words[j] in skip:
            j += 1
        roman_day = words[j + 1:j + 2] and words[j + 1] in {"kalends", "nones", "ides"}
        if j < len(words) and 0 < (number(words[j]) or 0) < 100 and not roman_day:
            found[words[i]], start, end = number(words[j]), i, j + 1
        elif i and 0 < (number(words[i - 1]) or 0) < 100:
            found[words[i]], start, end = number(words[i - 1]), i - 1, i + 1
        else:
            raise CannotRead(f"the number of the year {COUNTS[words[i]]} is missing")
        words[start:end] = [None] * (end - start)
    return found, [w for w in words if w is not None]


def count_window(identifier, count, wanted):
    """One year of a second count, such as the years as emperor."""
    row, years = regnal.ruler(identifier), regnal.series(identifier, count)
    if wanted not in years:
        raise CannotRead(f"no years {COUNTS[count]} are recorded for {row['name']}" if not years else
                         f"{row['name']} had no year {wanted} {COUNTS[count]}: the years run from "
                         f"{min(years)} to {max(years)}")
    first, last, found = years[wanted]
    kept = f.style(row["place"])
    return Window(first, last, f"Year {wanted} of {row['name']} {COUNTS[count]} ran from "
                  f"{long_date(kept, first)} to {long_date(kept, last)}.",
                  found["note"] + "." if found["note"] and found["status"] != "verified" else "", found["status"])


def reign_windows(identifier, numbers, counts, apart=False):
    """The days a regnal year could cover, when its ruler may have counted in more than one way.

    Each of two numbers must hold for the day meant. `apart` gives the days that fit either.
    """
    own = join_windows([regnal_window(identifier, numbers), *records_window(identifier, numbers)]) \
        if numbers or not counts else []
    if len(numbers) == 1 and not counts and numbers[0] in regnal.series(identifier, "imperial"):
        other = count_window(identifier, "imperial", numbers[0])
        if other.first > own[-1].last:
            own = [note_window(w, "The year is taken as counted from the beginning of the reign as king.") for w in own]
            own.append(note_window(other, "The year is taken as counted from the crowning as emperor."))
    why = "The numbers of the years do not agree with each other, so one of them is wrong."
    if apart:
        found = [*own, *(count_window(identifier, count, wanted) for count, wanted in counts.items())]
        return [dataclasses.replace(note_window(w, why), status="disputed") for w in found]
    for count, wanted in counts.items():
        other = count_window(identifier, count, wanted)
        both = [Window(max(w.first, other.first), min(w.last, other.last), f"{w.reason} {other.reason}",
                       " ".join(filter(None, (w.assumption, other.assumption))),
                       max(w.status, other.status, key=WORST.index)) for w in own]
        both = [w for w in both if w.first <= w.last]
        if own and not both:
            return reign_windows(identifier, numbers, counts, True)
        own = both or [other]
    return own


def note_window(window, note):
    return dataclasses.replace(window, assumption=" ".join(filter(None, (window.assumption, note))))


def join_windows(windows):
    """Two ways of counting that overlap make one longer year."""
    if len(windows) == 2 and windows[1].first <= windows[0].last:
        one, two = windows
        return [Window(min(one.first, two.first), max(one.last, two.last), f"{one.reason} {two.reason}",
                       " ".join(filter(None, (one.assumption, two.assumption))),
                       max(one.status, two.status, key=WORST.index))]
    return windows


def records_window(identifier, numbers):
    """The same year as the ruler's own records count it, where they are known to differ."""
    found = regnal.series(identifier, "records").get(numbers[0]) if len(numbers) == 1 else None
    if not found:
        return []
    kept, name = f.style(regnal.ruler(identifier)["place"]), regnal.ruler(identifier)["name"]
    return [Window(found[0], found[1], f"{numbers[0]} {name}, as his records count it, ran from "
                   f"{long_date(kept, found[0])} to {long_date(kept, found[1])}.",
                   (found[2]["note"] or f"The records of {name} number the year so at that time") + ".",
                   found[2]["status"])]


def _two_years(identifier, numbers):
    """4 & 5 William and Mary: two years of one count, one after the other."""
    years = regnal.series(identifier)
    if len(numbers) != 2 or numbers[1] != numbers[0] + 1 or not set(numbers) <= set(years):
        return None
    one, two = years[numbers[0]], years[numbers[1]]
    return one[0], two[1], [one[2], two[2]]


# Step 3. Turn the other words into days.
# Each reader below returns a list of Rule, or None if the words are not of its kind.

@dataclasses.dataclass(frozen=True)
class Rule:
    """days(year) gives [(first JDN, last JDN)] for a year begun on 1 January."""
    days: object
    reason: str
    assumptions: tuple = ()
    status: str = "verified"
    usual: bool = True

    def but(self, days, reason, *more, status="verified"):
        return Rule(days, reason, self.assumptions + tuple(m for m in more if m),
                    max(self.status, status, key=WORST.index), self.usual)


def _weekday(word):
    return f._DAYS.index(word) if word in f._DAYS else None


@functools.lru_cache(maxsize=None)
def _month_names():
    names = {}
    for row in table("months"):
        if row["calendar"] == "julian":
            for name in [row["name"].lower()] + row["abbreviations"].split(";"):
                names[name] = int(row["month"])
    return names


def _month(words):
    return _month_names().get(words[0]) if len(words) == 1 else None


def month_name(month):
    return next(r["name"] for r in table("months") if int(r["month"]) == month)


def read_month_day(words, kept):
    """10 February; February 10; the tenth day of February; February."""
    words = [w for w in words if w not in {"the", "of", "on", "day", "in", "month", "a", "upon"}]
    if {"intrante", "exeunte"} & set(words):
        return read_half_month(words, kept)
    if len(words) == 1 and _month(words):
        month = _month(words)

        def days(year):
            first = kept.jdn(year, month, 1)
            return [(first, kept.jdn(year, month, c.days_in_month(
                kept.calendar(year, month, 1), year, month)))]
        return [Rule(days, "")]
    if len(words) == 2 and words[0] in {"last", "penultimate"} and _month(words[1:]):
        month, back = _month(words[1:]), 1 if words[0] == "last" else 2

        def from_the_end(year):
            longest = c.days_in_month(kept.calendar(year, month, 1), year, month)
            jdn = kept.jdn(year, month, longest) + 1 - back
            return [(jdn, jdn)]
        return [Rule(from_the_end, "")]
    if len(words) != 2:
        return None
    month, day = _month(words[1:]), number(words[0])
    if month is None:
        month, day = _month(words[:1]), number(words[1])
    if month is None or not day:
        return None
    # Sweden once had a 30 February.
    longest = 30 if any(kind == "swedish" for kind, _, _ in kept.parts) else 29
    if day > 31 or (month != 2 and day > c.days_in_month("julian", 1300, month)) or day > longest \
            and month == 2:
        raise CannotRead(f"{month_name(month)} has no {ordinal(day)} day")

    def days(year):
        jdn = kept.fixed(year, month, day)
        return [(jdn, jdn)]
    return [Rule(days, "")]


def read_half_month(words, kept):
    """The third day exeunte September: counted back from the end. Nicolas, pp. 32, 119."""
    mark = "exeunte" if "exeunte" in words else "intrante"
    rest = [w for w in words if w not in {mark, "die", "mense", "mensis"}]
    if len(rest) != 2 or not _month(rest[1:]) or not number(rest[0]):
        return None
    month, count = _month(rest[1:]), number(rest[0])
    if count > 16:
        raise CannotRead("the days of a part of a month were numbered only to 15 or 16")

    def days(year):
        longest = c.days_in_month(kept.calendar(year, month, 1), year, month)
        jdn = kept.jdn(year, month, longest + 1 - count if mark == "exeunte" else count)
        return [(jdn, jdn)]
    return [Rule(days, "The days of the second part of the month were counted back from its last day, "
                       "which was the first." if mark == "exeunte" else
                 "The days of the first part of the month had their usual numbers.")]


def read_roman_day(words, kept):
    """iii kalends of February; pridie nones March; the ides of March."""
    words = [w for w in words if w not in {"the", "of", "on", "before", "day"}]
    marks = {"kalends", "nones", "ides"}
    where = [i for i, w in enumerate(words) if w in marks]
    if len(where) != 1 or where[0] > 1 or len(words) != where[0] + 2 or not _month(words[-1:]):
        return None
    mark, month = words[where[0]], _month(words[-1:])
    before = words[0] if where[0] else ""
    count = 1 if not before else 2 if before == "pridie" else number(before)
    if not count:
        return None
    long = month in (3, 5, 7, 10)
    base = {"kalends": 1, "nones": 7 if long else 5, "ides": 15 if long else 13}[mark]
    longest = {"nones": 6 if long else 4, "ides": 8, "kalends": 19}[mark]
    if count > longest:
        raise CannotRead(f"there was no day {count} before the {mark.title()} of "
                         f"{month_name(month)}")

    def days(year):
        start = kept.jdn(year, month, base)
        if mark == "kalends" and count > 1:
            # The days before the Kalends of January belong to December.
            back = kept.jdn(year, 12, 32 - count + 1) if month == 1 else start - count + 1
            return [(back, back)]
        return [(start - count + 1, start - count + 1)]
    if count == 1:
        reason = f"The {mark.title()} of {month_name(month)} is day {base} of the month."
    else:
        reason = (f"Counted back from the {mark.title()} of {month_name(month)}, with both ends "
                  f"counted.")
    notes = ()
    if month == 3 and mark == "kalends" and count >= 6:
        notes = ("In a leap year the sixth day before the Kalends of March was counted twice. "
                 "Here every day has its own number.",)
    return [Rule(days, reason, notes)]


@functools.lru_cache(maxsize=None)
def _feast_names():
    """{words: [(rank, row number)]}: rank 0 for a usual name, 1 for a less usual one."""
    found = {}
    for n, row in enumerate(table("feasts")):
        for rank, column in enumerate(("names", "other_names")):
            for name in filter(None, row[column].split(";") + [row["name"]] * (rank == 0)):
                for key in {tuple(tidy(plain(name))), tuple(pared(tidy(plain(name))))}:
                    if key and (rank, n) not in found.setdefault(key, []):
                        found[key].append((rank, n))
    return found


@functools.lru_cache(maxsize=None)
def _titles():
    return {w for r in table("feasts") for t in r["titles"].split(";") for w in t.split()} | {"and"}


def feast_rows(words):
    """Every feast the words can name, the usual ones first."""
    return [row for row, _, _ in ranked_feasts(words)]


def ranked_feasts(words):
    """[(row, whether this is a usual sense of the name, titles not recorded for it)]."""
    names, rows = _feast_names(), table("feasts")
    loose = [w for w in pared(words) if w != "holy" or len(pared(words)) > 1]
    for attempt in (words, [w for w in words if w not in {"the", "feast", "of", "on"}], loose):
        if tuple(attempt) in names:
            return [(rows[n], rank == 0, "") for rank, n in sorted(names[tuple(attempt)])]
    # A name with titles, as "Katherine the virgin and martyr".
    for strict in (True, False):
        for size in range(len(loose) - 1, 0, -1):
            found, more = [], set(loose[size:]) - {"and"}
            for rank, n in names.get(tuple(loose[:size]), []):
                titles = {w for t in rows[n]["titles"].split(";") for w in t.split()}
                if more <= titles or (not strict and titles and more <= _titles()):
                    extra = "" if strict else " ".join(w for w in loose[size:] if w in more - titles)
                    found.append((rank, n, extra))
            if found:
                return [(rows[n], rank == 0, extra) for rank, n, extra in sorted(found)]
    if len(loose) > 1 and loose[0] in {"apostle", "apostles", "archangel", "king", "bishop",
                                       "abbot", "virgin", "evangelist"}:
        return ranked_feasts(loose[1:] + [loose[0].rstrip("s")])
    if len(loose) > 1 and loose[-1] == "apostles":
        return ranked_feasts(loose[:-1] + ["apostle"])
    return []


def read_feast(words, kept):
    found = ranked_feasts(words)
    rules = []
    for row, usual, extra in found:
        def days(year, row=row):
            jdn = f.feast_day(row, year, kept)
            return [] if jdn is None else [(jdn, jdn)]
        notes = []
        if len(found) > 1:
            notes.append(f"The feast meant is {row['name']}."
                         + ("" if usual else " The name more often means another."))
        if extra:
            notes.append(f"The title “{extra}” is not recorded here for {row['name']}.")
        if row["status"] == "unverified":
            notes.append(f"No source has been found yet for the day of {row['name']}.")
        if row["status"] == "disputed":
            notes.append(f"The sources differ. {row['other_source']}.")
        rules.append(Rule(days, f"{sentence(row['name'])} is {rule_in_words(row['rule'])}.",
                          tuple(notes), row["status"], usual))
    return rules or None


def rule_in_words(rule):
    words = rule.split()
    if rule == "easter+0":
        return "the first Sunday after the full moon of spring"
    if words[0].startswith("easter"):
        days = int(words[0][6:])
        weeks = f"{abs(days) // 7} week{'s' if abs(days) > 7 else ''}" if days % 7 == 0 \
            else f"{abs(days)} day{'s' if abs(days) > 1 else ''}"
        return f"{weeks} {'before' if days < 0 else 'after'} Easter Day"
    if words[0] in f._DAYS:
        month, day = map(int, words[2].split("-"))
        first = "nearest to" if words[1] == "nearest" else "after"
        nth = f"{ordinal(int(words[3]))} " if len(words) > 3 else ""
        return f"the {nth}{words[0].title()} {first} {day} {month_name(month)}"
    month, day = map(int, words[0].split("-"))
    text = f"{day} {month_name(month)}"
    if "leap" in words:
        month, day = map(int, words[2].split("-"))
        text += f", or {day} {month_name(month)} in a leap year"
    return text


@functools.lru_cache(maxsize=None)
def _around():
    found = {}
    for row in table("around_feasts"):
        same = found.setdefault(tuple(tidy(row["phrase"].split())), [])
        if all((row["kind"], row["from"], row["to"]) != (r["kind"], r["from"], r["to"]) for r in same):
            same.append(row)
    return sorted(found.items(), key=lambda p: -len(p[0]))


def _shift(rules, row, kept):
    out = []
    a, b, name = int(row["from"]), int(row["to"]), row["name"]
    for rule in rules:
        if row["kind"] == "week":
            def days(year, rule=rule):
                weeks = []
                for first, _ in rule.days(year):
                    start = first - (c.weekday(first) + 1) % 7
                    weeks.append((start, start + 6))
                return weeks
            out.append(rule.but(days, rule.reason, row["note"], status=row["status"]))
            continue

        def days(year, rule=rule):
            return [(first + a, first + b) for first, _ in rule.days(year)]
        out.append(rule.but(days, f"{rule.reason} {sentence(name)} is "
                                  f"{_shift_in_words(a, b)}."))
        if a == b == -1:
            def saturday(year, rule=rule):
                return [(first - 2, first - 2) for first, _ in rule.days(year)
                        if c.weekday(first) == 0]
            out.append(rule.but(saturday, f"{rule.reason} The feast fell on a Monday.",
                                "The vigil was kept on the Saturday, not the Sunday."))
    return out


def _shift_in_words(a, b):
    if a != b:
        return "from the feast itself to the seventh day after it"
    days = abs(a)
    return f"{'the day' if days == 1 else f'{days} days'} {'before' if a < 0 else 'after'} it"


LINK = {"of", "after", "from", "the", "to", "feast", "next", "day"}


def read_around(words, kept):
    """The eve, morrow, octave, quindene or week of a feast, before or after its name."""
    words = [w for w in words if w != "the"]
    if words[:1] == ["from"] and "in" in words:      # from Easter in three weeks
        cut = len(words) - 1 - words[::-1].index("in")
        words = words[cut + 1:] + words[1:cut]
    for phrase, rows in _around():
        n = len(phrase)
        if tuple(words[:n]) == phrase and len(words) > n:
            rest = words[n:]
            while rest and rest[0] in LINK:
                rest = rest[1:]
            rules = read_days(rest, kept) if rest else None
            if rules:
                return [x for row in rows for x in _shift(rules, row, kept)]
        if tuple(words[-n:]) == phrase and len(words) > n:
            rules = read_feast(words[:-n], kept)
            if rules:
                return [x for row in rows for x in _shift(rules, row, kept)]
    return None


def read_span(words, kept):
    """The vigil, the feast and the morrow of X, and five days following."""
    names = {p[0]: r[0] for p, r in _around() if len(p) == 1 and r[0]["kind"] == "shift"
             and abs(int(r[0]["from"])) == 1}
    i, shifts = 0, []
    while i < len(words) and (words[i] in names or words[i] in {"the", "feast", "day", "and",
                                                                "on", "of", "in"}):
        if words[i] in names:
            shifts.append(int(names[words[i]]["from"]))
        elif words[i] in {"feast", "day"} and "of" not in words[max(0, i - 2):i]:
            shifts.append(0)        # but not in "the morrow of the feast of X"
        i += 1
    if len(set(shifts)) < 2:
        return None
    rest, extra = words[i:], 0
    if len(rest) > 4 and rest[-1] in {"following", "after"} and rest[-2] in {"day", "days"} \
            and number(rest[-3]) and rest[-4] == "and":
        extra, rest = number(rest[-3]), rest[:-4]
    rules = read_feast(rest, kept)
    if not rules:
        return None
    a, b = min(shifts), max(shifts) + extra
    return [rule.but(lambda year, rule=rule: [(x + a, x + b) for x, _ in rule.days(year)],
                     f"{rule.reason} The words cover {b - a + 1} days, from "
                     f"{_offset(a)} to {_offset(b)}.") for rule in rules]


def _offset(days):
    return "the feast" if days == 0 else f"{_shift_in_words(days, days)[:-3]} the feast"


def read_counted(words, kept):
    """Three days after X; two weeks before X; the second Sunday after X; in Lent; of May."""
    words = [w for w in words if w != "the"]
    if len(words) == 4 and words[0] == "last" and words[2] in {"in", "of"} and _month(words[3:]):
        return read_last_weekday(_weekday(words[1]), _month(words[3:]), kept)
    count = number(words[0]) if words else None
    if not count or len(words) < 3:
        return None
    unit = words[1]
    day = _weekday(unit)
    rest = [w for w in words[2:] if w != "next"]
    if unit in {"day", "days", "week", "weeks"} and rest[0] in {"after", "before", "from"}:
        rules = read_days(rest[1:], kept)
        step = count * (7 if unit.startswith("week") else 1) * (-1 if rest[0] == "before" else 1)
        return rules and [rule.but(
            lambda year, rule=rule: [(x + step, y + step) for x, y in rule.days(year)],
            f"{rule.reason} The day meant is {_shift_in_words(step, step)}.") for rule in rules]
    season = _season(rest[1:]) if rest[0] in {"in", "of"} else None
    if season and (unit == "week" or day == 6):
        most, name = (6 if season["name"] == "lent" else 4), season["name"].title()
        if count > most:
            raise CannotRead(f"there are only {most} {'weeks' if unit == 'week' else 'Sundays'} in {name}")

        def in_season(year):
            start = f.place(season["weeks"], year, kept) + 7 * count - 7
            return [(start, start + (6 if unit == "week" else 0))]
        return [Rule(in_season, f"The first Sunday in {name} is {rule_in_words(season['weeks'])}.",
                     (season["note"] + ".",) if unit == "week" else ())]
    if day is None:
        return None
    if rest[0] in {"after", "before"}:
        rules = read_days(rest[1:], kept)
        return rules and [_near(rule, day, rest[0], count) for rule in rules]
    month = _month(rest[1:]) if rest[0] in {"in", "of"} else None
    if month:
        def in_month(year):
            first = kept.jdn(year, month, 1)
            jdn = first + (day - first) % 7 + 7 * count - 7
            return [(jdn, jdn)] if kept.date(jdn)[1] == month else []
        return [Rule(in_month, "")]
    return None


def read_last_weekday(day, month, kept):
    """The last Friday in October."""
    def in_month(year):
        last = kept.jdn(year + (month == 12), month % 12 + 1, 1) - 1
        jdn = last - (last - day) % 7
        return [(jdn, jdn)]
    return None if day is None else [Rule(in_month, "")]


def _season(words):
    return next((r for r in table("seasons") if [r["name"]] == words), None)


def read_season(words, kept):
    """Lent; Advent."""
    row = _season([w for w in words if w != "the"])
    return row and [Rule(lambda year: [(f.place(row["begins"], year, kept),
                                        f.place(row["ends"], year, kept))],
                         f"{row['name'].title()} began {'' if row['begins'].startswith('easter') else 'on '}"
                         f"{rule_in_words(row['begins'])}.")]


def _near(rule, day, side, count=1):
    def days(year):
        out = []
        for first, last in rule.days(year):
            if side == "after":
                jdn = last + 1 + (day - last - 1) % 7 + 7 * count - 7
            else:
                jdn = first - 1 - (first - 1 - day) % 7 - 7 * count + 7
            out.append((jdn, jdn))
        return out
    nth = f"{ordinal(count)} " if count > 1 else ""
    return rule.but(days, f"{rule.reason} The day meant is the {nth}{c.WEEKDAYS[day]} {side} it, "
                          f"not counting the day itself.".lstrip())


def read_weekday(words, kept):
    """Monday after X; Monday in the week of X; Monday, the feast of X."""
    day = _weekday(words[0]) if words else None
    if day is None:
        # "St Luke, Monday"; but in "the eve of Advent Sunday" the day is part of the name.
        if len(words) > 1 and _weekday(words[-1]) is not None and not read_around(words, kept):
            return read_weekday([words[-1]] + words[:-1], kept)
        return None
    rest = words[1:]
    while rest and rest[0] in {"next", "the", "on", "being"}:
        rest = rest[1:]
    if not rest:
        return None
    if rest[0] in {"after", "before", "following", "preceding"}:
        side = {"following": "after", "preceding": "before"}.get(rest[0], rest[0])
        rules = read_days(rest[1:], kept)
        return rules and [_near(rule, day, side) for rule in rules]
    rules = read_days(rest, kept)
    if not rules:
        return None

    def only(rule):
        return lambda year: [(jdn, jdn) for x, y in rule.days(year)
                             for jdn in range(x + (day - x) % 7, y + 1, 7)]
    return [rule.but(only(rule), rule.reason) for rule in rules]


def read_term(words, kept):
    if "term" not in words:
        return None
    names = [w for w in words if w not in FILLER | {"term", "law"}]
    known = {r["term"] for r in table("law_terms")}
    if len(names) > 1 and known & set(names):
        extra = " ".join(w for w in names if w not in known)
        raise CannotRead(f"these words, beside the law term, are not known here: “{extra}”")
    if len(names) != 1 or names[0] not in known:
        raise CannotRead("the law terms were Hilary, Easter, Trinity and Michaelmas")
    return term_rules(names[0], kept)


def term_rules(name, kept):
    rows = [r for r in table("law_terms") if r["term"] == name]

    def by(row):
        def days(year):
            if int(row["used_from"] or 0) <= year <= int(row["used_until"] or 9999):
                return [(f.place(row["begins"], year, kept), f.place(row["ends"], year, kept))]
            return []
        return days
    return [Rule(by(row), f"{name.title()} term, by the rule then in force. "
                          f"{row['not_sat']}".strip()) for row in rows]


def read_every(words, kept):
    """Every Tuesday."""
    if len(words) != 2 or words[0] not in {"every", "each"} or _weekday(words[1]) is None:
        return None
    day = _weekday(words[1])

    def days(year):
        first, last = kept.jdn(year, 1, 1), kept.jdn(year, 12, 31)
        return [(jdn, jdn) for jdn in range(first + (day - first) % 7, last + 1, 7)]
    return [Rule(days, "")]


UNLESS = {"unless", "it", "be", "is", "falls", "fall", "a", "an", "on", "the", "then", "in", "which",
          "that", "case", "next", "following", "or", "and", "if", "when", "to"}


def read_unless(words, kept):
    """24 August unless a Sunday, then the Monday."""
    if "unless" not in words:
        return None
    cut = words.index("unless")
    rules = read_days(words[:cut], kept)
    named = [_weekday(w) for w in words[cut:] if _weekday(w) is not None]
    if not rules or len(named) < 2 or any(_weekday(w) is None and w not in UNLESS
                                          for w in words[cut:]):
        return None
    bad, then = named[:-1], named[-1]

    def moved(rule):
        return lambda year: [((x + (then - x) % 7,) * 2 if c.weekday(x) in bad else (x, y))
                             for x, y in rule.days(year)]
    return [rule.but(moved(rule), f"{rule.reason} If that day is a "
                     f"{' or '.join(c.WEEKDAYS[d] for d in bad)}, the {c.WEEKDAYS[then]} after "
                     f"it is taken.".lstrip()) for rule in rules]


def read_days(words, kept):
    """All the kinds of wording, in turn."""
    if words[:1] == ["in"] and read_season(words[1:], kept):     # Advent alone is Advent Sunday
        return read_season(words[1:], kept)
    if [w for w in words if w != "the"][:2] not in (["in", "octave"], ["in", "octaves"]):
        while words and words[0] in {"the", "on", "in", "upon", "at", "a", "ye", "of"}:
            words = words[1:]
    if not words:
        return None
    for kind in (read_every, read_unless, read_old, read_exact_feast, read_roman_day,
                 read_month_day, read_term, read_both, read_span, read_counted, read_weekday,
                 read_around, read_season, read_feast):
        rules = kind(words, kept)
        if rules:
            return rules
    return None


def split_both(words, kept):
    """The day of the month, and the other words, of a date that gives its day twice."""
    for cut in range(1, len(words)):
        for one, two in ((words[cut:], words[:cut]), (words[:cut], words[cut:])):
            while two and two[-1] in {"to", "wit", "on", "the"}:
                two = two[:-1]
            while two and two[0] in {"to", "wit"}:
                two = two[1:]
            try:
                dated = read_roman_day(one, kept) or read_month_day(one, kept)
                named = dated and len(pared(one)) > 1 and read_days(two, kept)
            except CannotRead:
                continue
            if named:
                return dated, named
    return None


def read_both(words, kept):
    """Tuesday before Midsummer, 20 June: two ways of naming what must be the same day."""
    parts = split_both(words, kept)
    if not parts:
        return None

    def days(year, rule):
        same = parts[0][0].days(year)
        return [d for d in same if any(x <= d[0] and d[1] <= y for x, y in rule.days(year))]
    return [rule.but(lambda year, rule=rule: days(year, rule), rule.reason) for rule in parts[1]]


def read_old(words, kept):
    """Old Michaelmas Day: the day by the Old Style, after the change of 1752."""
    if words[0] != "old" or len(words) < 2 or not kept.moved:
        return None
    rules = read_days(words[1:], f.style(kept.place, True))
    return rules and [rule.but(
        lambda year, rule=rule: rule.days(year) if year > 1752 else [], rule.reason,
        "“Old” is taken to mean eleven days later than the day in the New Style.")
        for rule in rules]


def read_exact_feast(words, kept):
    """A feast whose own name holds a day or a number, as Easter Monday."""
    key = tuple(w for w in words if w not in {"the", "feast", "of"})
    return read_feast(list(key), kept) if key in _feast_names() else None


# Step 4. Keep the days that fall in the year.

def sentence(text):
    return text[:1].upper() + text[1:]


def ordinal(n):
    end = "th" if 10 <= n % 100 <= 20 else {1: "st", 2: "nd", 3: "rd"}.get(n % 10, "th")
    return f"{n}{end}"


def year_in_words(year):
    return str(year) if year > 0 else f"{1 - year} BC"


def old_year(year):
    """1688/9 for the first months of 1689."""
    end = year if year % 100 == 0 else year % 100 if year % 10 == 0 else year % 10
    return f"{year - 1}/{end}"


def long_date(kept, jdn):
    """10 February 1688/9: both years, where Old Style leaves a doubt."""
    year, month, day = kept.date(jdn)
    text = year_in_words(year)
    if (month, day) < (3, 25) and kept.calendar_on(jdn) == "julian" and any(
            r["place"] == kept.place and r["begins"] == "03-25" and r["status"] == "verified"
            and int(r["used_from"] or 0) < year <= int(r["used_until"]) for r in table("year_begins")):
        text = old_year(year)
    return f"{day} {month_name(month)} {text}"


@functools.lru_cache(maxsize=None)
def _place_ids():
    return {r["place"] for r in table("reforms")}


def make_reading(first, last, kept, reasons, assumptions, status, usual=True):
    calendar, calendar_to = kept.calendar_on(first), kept.calendar_on(last)
    single = first == last
    written = long_date(kept, first)
    if single:
        written = f"{c.WEEKDAYS[c.weekday(first)]} {written}"
    else:
        styles = {"julian": " (Old Style)", "gregorian": " (New Style)", "swedish": " (Swedish Style)"}
        mark = calendar != calendar_to
        written = (f"{written}{styles[calendar] if mark else ''} to {long_date(kept, last)}"
                   f"{styles[calendar_to] if mark else ''}")
    return Reading(calendar, calendar_to, c.iso(calendar, first), c.iso(calendar_to, last),
                   c.WEEKDAYS[c.weekday(first)] if single else None, written, first, last,
                   c.iso("gregorian", first), c.iso("gregorian", last), status,
                   tuple(dict.fromkeys(a for a in assumptions if a)),
                   " ".join(r for r in reasons if r), usual,
                   kept.place if kept.place in _place_ids() else None)


def read(text, year_begins=None, place=None, year_given=None, fair=False, law_term=False,
         home="england"):
    """Every reading of a date. See the top of this file.

    year_begins   how the source is known to begin its year: a code from
                  data/year_styles.csv, such as "01-01", "03-25", "12-25" or "easter"
    place         a place from data/reforms.csv, such as "france". If none is given it is
                  that of the ruler named, or else `home`
    year_given    a year known from elsewhere, begun on 1 January, if the text has none
    fair          the day is that of a fair: after the change of 1752 a fair fixed to a day
                  of the month was held eleven days later
    law_term      the text is a legal one, where "Easter 34 Elizabeth" is the term, not the day
    home          the place meant when neither `place` nor a ruler says: a place from
                  data/reforms.csv. It also chooses between rulers of one name
    """
    try:
        return Result(text, None, tuple(_read(text, year_begins or None, place or None,
                                              year_given or None, bool(fair), bool(law_term),
                                              home or "england")))
    except (CannotRead, c.ImpossibleDate) as error:
        message = sentence(str(error))
        return Result(text, message + ("" if message.endswith((".", "?")) else "."), ())


CROSS = re.compile(r"(?<=\d) ?[x×] ?(?=\d)|(?<=\d) [x×] (?=[^\W\d_]{3})(?!kal|non|id)", re.IGNORECASE)


# 1250-1260, and nothing else: a dash has too many other uses.
YEARS_WITH_A_DASH = re.compile(r"\s*(\d{4}) ?[-\u2013] ?(\d{4})\s*")
ABOUT = re.compile(r"\s*(c\.?|ca\.?|circa|about|around) ?(?=\d{3,4}\b)", re.IGNORECASE)


def read_between(sides, *options, dash=False):
    """1189x1199: some day not before the first date and not after the second."""
    if len(sides) != 2:
        raise CannotRead("only two dates can be joined by a cross, as in 1189x1199")
    short = re.fullmatch(r"\d{1,2}", sides[1].strip())
    if short and re.search(r"\d{4}$", sides[0].strip()):
        sides[1] = sides[0].strip()[-4:-len(short[0])] + short[0]
    before, after = (_read(side, *options) for side in sides)
    first = min(before, key=lambda r: r.jdn_from)
    last = max(after, key=lambda r: r.jdn_to)
    if last.jdn_to < first.jdn_from:
        raise CannotRead("the second date is earlier than the first")
    notes = ["The dash is taken to mean from the beginning of the first year to the end of the second." if dash
             else "The cross is taken to mean some day not before the first date and not after the "
             "second, as editors of charters now use it.", *first.assumptions, *last.assumptions]
    if len(before) > 1 or len(after) > 1:
        notes.append("One of the dates has several readings. The widest span is given.")
    return [make_reading(first.jdn_from, last.jdn_to, f.style(options[1] or options[5], options[3]),
                         [first.explanation, last.explanation], notes,
                         max(first.status, last.status, key=WORST.index))]


def read_either(text, either, *options):
    """1552 or 1553: the readings of each. One year may not fit the rest of the date."""
    found, refusal = {}, None
    for year in either.groups():
        try:
            for reading in _read(text[:either.start()] + year + text[either.end():], *options):
                found.setdefault((reading.jdn_from, reading.jdn_to), reading)
        except (CannotRead, c.ImpossibleDate) as error:
            refusal = refusal or error
    if not found:
        raise refusal
    return list(found.values())


def take(words, rows):
    """Take out the first phrase found of a table whose rows have `phrases`: (row, the rest)."""
    for row in rows:
        for phrase in row["phrases"].split(";"):
            parts = phrase.split()
            for i in range(len(words) - len(parts) + 1):
                if words[i:i + len(parts)] == parts:
                    return row, words[:i] + words[i + len(parts):]
    return None, words


def _full_name(row):
    """James I of Scotland. The rulers of England have no title of their own in the table."""
    return row["title"] or f"{row['name']} of {f.style(row['place']).name}"


def choose_rulers(reign, words, place, home):
    """(ruler ids, the other words, a note). Several rulers may share a name, as "James I"."""
    ids, others = reign[0], reign[2]
    marks = _realms()
    named = marks & set(words)
    if named:
        chosen = [i for i in ids if regnal.ruler(i)["place"] in named]
        if chosen:
            return chosen, [w for w in others if w not in marks], ""
    own = [i for i in ids if regnal.ruler(i)["place"] == (place or home)]
    if len(ids) > 1 and own:
        rest = " and ".join(_full_name(regnal.ruler(i)) for i in ids if i not in own)
        realm = f.style(home).name
        return own, others, "" if place or not rest else (
            f"The ruler of {realm} is meant. There was also {rest}.")
    return ids, others, ""


YEAR_OR_YEAR = re.compile(r"\b(\d{4}) or (\d{4})\b")


def _read(text, year_begins, place, year_given, fair, law_term, home):
    sides = CROSS.split(text)
    if len(sides) > 1:
        return read_between(sides, year_begins, place, year_given, fair, law_term, home)
    years = YEARS_WITH_A_DASH.fullmatch(text)
    if years:
        return read_between(list(years.groups()), year_begins, place, year_given, fair, law_term, home, dash=True)
    about = ABOUT.match(text)
    if about:
        raise CannotRead(f"“{about[1]}” does not say how many years on either side are meant. "
                         "Give the earliest and latest years you would accept, as in 1240x1260")
    either = YEAR_OR_YEAR.search(text)
    if either:
        return read_either(text, either, year_begins, place, year_given, fair, law_term, home)
    for name in (place, home):
        if name and name not in _place_ids():
            raise CannotRead(f"the calendar of {name} is not known here yet")
    eastern = read_east(text)
    if eastern:
        return eastern
    indians = read_indian(text)
    if indians:
        return indians
    pieces = [join_numbers(plain(piece)) for piece in re.split("[,;:()\\[\\]]", re.sub("[\u00b0\u00ba\u00aa]", " ", text))]
    pieces = [piece for piece in pieces if piece]
    if pieces and pieces[0][0] == "d" and len(pieces[0]) > 1:        # D. for datum
        pieces[0] = pieces[0][1:]
    words = [word for piece in pieces for word in piece]
    if not words:
        raise CannotRead("no date was given")
    exact = re.fullmatch(r"(\d{4})-(\d{1,2})-(\d{1,2})", " ".join(words))
    if exact:
        kept = f.style(place or home, fair)
        jdn = kept.jdn(*map(int, exact.groups()))
        return [make_reading(jdn, jdn, kept, [], ["The year is taken to begin on 1 January."],
                             "verified")]
    if re.search(r"\d+[/-]\d+[/-]\d+", " ".join(words)):
        raise CannotRead("a date in figures alone could be day and month in either order: "
                         "write the month as a word")
    others = read_other(words, text, place)
    if others and not others[1]:
        return others[0]
    try:
        readings = _read_words(words, len(tidy(pieces[0])), year_begins, place, year_given, fair,
                               law_term, home)
    except CannotRead:
        if not others:
            raise
        readings = []
    return (others[0] if others else []) + readings


def read_east(text):
    """A date of Japan, China, Korea or Vietnam, or None."""
    days, found, refusals = [], {}, []
    for match in east.match(text, plain, east_number, _month_names()):
        try:
            days += east.days_of(match)
        except c.ImpossibleDate as error:
            refusals.append(str(error))
    # A name is stretched beyond its time only if nothing else of that name fits.
    for one in [d for d in days if not d.late] or days:
        kept = f.style("gregorian" if one.first >= c.to_jdn("gregorian", 1582, 10, 15) else "julian")
        found.setdefault((one.first, one.last), make_reading(
            one.first, one.last, kept, one.reasons, one.notes, one.status))
    if len(found) > MOST:
        raise CannotRead(f"these words fit {len(found)} dates, for the name was used more than once. "
                         "Name the country or the dynasty, as in “Jianwu 3, Eastern Han”")
    if refusals and not found:
        # Of several eras with one name, the one that lasted long enough is the one that is meant.
        raise CannotRead(max(refusals, key=lambda x: int((re.search(r"had only (\d+) year", x) or [0, 9999])[1])))
    if not found and east.HAN.search(text):
        raise CannotRead("no era and year known here were found in these characters")
    return list(found.values())


def read_indian(text):
    """A date in one of the older calendars of India, or None."""
    try:
        found = indian.match(plain(text), east_number)
    except c.ImpossibleDate as error:
        raise CannotRead(str(error)) from None
    if not found:
        return None
    reform = c.to_jdn("gregorian", 1582, 10, 15)
    return [make_reading(x.first, x.last, f.style("gregorian" if x.first >= reform else "julian"),
                         x.reasons, x.notes, x.status) for x in found]


def east_number(word):
    """3, or third: Roman numerals are not used in these dates."""
    if word.isdigit():
        return int(word)
    means = next((after for before, after in _phrases().get(word, ()) if len(before) == 1), None)
    return int(means[0]) if means and len(means) == 1 and means[0].isdigit() else None


def read_other(words, text, place):
    """(readings, whether the words may also mean a year of data/eras.csv), or None.

    A date in one of the calendars of data/calendars.csv, if every word belongs to one.
    """
    found, refusal, shared = {}, None, False
    for match in other.match(words, text, number):
        row = other.calendar_row(match.calendar)
        try:
            first, last = other.days_of(match)
        except c.ImpossibleDate as error:
            refusal = refusal or (error if match.own else None)
            continue
        shared = shared or (not match.month and any(
            match.era in r["phrases"].split(";") for r in table("eras")))
        kept = f.style(place) if place else f.style(
            "gregorian" if first >= c.to_jdn("gregorian", 1582, 10, 15) else "julian")
        said = other.say(match.calendar, match.year, match.month, match.day)
        reasons = [f"{said} in this calendar: {row['name']}."]
        if row["day_begins"] == "sunset":
            reasons.append("Its days began at sunset, so this one began on the evening before."
                           if first == last else "Its days began at sunset.")
        # What is doubtful is an assumption; what is only useful to know goes with the explanation.
        notes = [row["note"] + "." if row["note"] and row["status"] != "verified" else ""]
        reasons.append(row["note"] + "." if row["note"] and row["status"] == "verified" else "")
        if row["rule"] == "table":
            notes += [r["note"] + "." for r in table("year_starts") if r["note"]
                      and r["calendar"] == match.calendar and r["year"] == str(match.year)]
        found.setdefault((first, last), make_reading(first, last, kept, reasons, notes, row["status"]))
    if refusal and not found:
        raise CannotRead(str(refusal))
    return (list(found.values()), shared) if found else None


def _read_words(words, first, year_begins, place, year_given, fair, law_term, home):
    # "more gallicano", and "ante pascha", which says more
    for _ in range(2):
        style, words = take(words, table("year_styles"))
        if style and not (style["begins"] == "easter" and (year_begins or "").startswith("easter")):
            year_begins = style["begins"]
    words, dropped = drop_place(tidy(words), first)
    words, spelling = respell(words)
    spelling = ([dropped] if dropped else []) + spelling
    words = tidy(words)
    forced = {"newstyle": "gregorian", "oldstyle": "julian"}
    calendar = next((forced[w] for w in words if w in forced), None)
    words = [w for w in words if w not in forced]
    exchequer = "exchequer" in words
    words = [w for w in words if w != "exchequer"]
    pair = find_pair(words)
    if pair:
        calendar, words = pair[0], pair[1]
    indiction = find_indiction(words)
    if indiction:
        words = indiction[1]
    options = (year_begins, year_given, calendar, exchequer, indiction and indiction[0], spelling,
               law_term)
    second, rest = find_counts(words)
    reign = find_ruler(rest)
    if second and not reign:       # only the second count is given: "imperii 3 Frederick II"
        reign = find_ruler(["reign", *rest])
        reign = reign and (*reign[:2], [w for w in reign[2] if w != "reign"])
    if second and not reign:
        raise CannotRead(f"the ruler whose year {COUNTS[next(iter(second))]} is meant is not named")
    if not reign:
        readings = read_with(words, None, f.style(place or home, fair, calendar), options)
    else:
        if second:                 # an emperor's year cannot be that of a king of England
            some = [i for i in reign[0] if regnal.series(i, next(iter(second)))]
            reign = (some or reign[0], *reign[1:])
        ids, others, other_rulers = choose_rulers(reign, words, place, home)
        readings, refusal = [], None
        for identifier in ids:
            row = regnal.ruler(identifier)
            note = [f"The ruler meant is {row['title'] or row['name']}."] if len(ids) > 1 else [other_rulers]
            try:
                readings += read_with(words, (identifier, reign[1], others, second),
                                      f.style(place or row["place"], fair, calendar),
                                      (*options[:5], spelling + note, law_term))
            except CannotRead as error:
                refusal = refusal or error
        if not readings:
            raise refusal
    if pair:
        readings = [check_pair(r, pair[2]) for r in readings]
        if not all(readings):
            raise CannotRead("the two days are not the same day in the two calendars")
    return readings


def find_pair(words):
    """10/20 January 1650: one day in both calendars. (calendar, the words, the other day)."""
    for i in range(1, len(words) - 1):
        ends = words[i].split("/")
        if len(ends) == 2 and _month(ends[:1]) and re.fullmatch(r"\d{1,2}", ends[1]) \
                and number(words[i - 1]) and _month(words[i + 1:i + 2]):
            return ("julian", words[:i] + ends[:1] + words[i + 2:],
                    ("gregorian", int(ends[1]), _month(words[i + 1:i + 2])))
    for i, word in enumerate(words):
        both = re.fullmatch(r"(\d{1,2})/(\d{1,2})", word)
        if both and (_month(words[i + 1:i + 2]) or (i and _month(words[i - 1:i]))):
            old, new = map(int, both.groups())
            # 28/10 March is 28 February Old Style: the month goes with the later day.
            if new > old:
                return "julian", words[:i] + [str(old)] + words[i + 1:], ("gregorian", new, None)
            return "gregorian", words[:i] + [str(new)] + words[i + 1:], ("julian", old, None)
    return None


def check_pair(reading, other):
    kind, wanted, wanted_month = other
    _, month, day = c.from_jdn(kind, reading.jdn_from)
    if day != wanted or (wanted_month or month) != month:
        return None
    where = "New Style" if kind == "gregorian" else "Old Style"
    return dataclasses.replace(reading, explanation=(
        f"{reading.explanation} The same day was {day} {month_name(month)} in the {where}.").strip())


def read_with(words, reign, kept, options):
    """The readings, once the ruler (if any) and the calendar are settled."""
    year_begins, year_given, calendar, exchequer, indiction, spelling, law_term = options
    two_counts = reign and len(reign[1]) + len(reign[3]) > 1 and reign[3]
    try:
        windows, others = find_windows(words, reign, year_begins, year_given, kept, exchequer)
    except CannotRead:
        if not two_counts:
            raise
        windows, others = find_windows(words, reign, year_begins, year_given, kept, exchequer, True)
    if indiction:
        windows = indiction_windows(windows, indiction)
    others = [w for w in others if w not in {"dated", "given", "anno", "domini", "year"}]
    # "and" may be left over where a year has been taken out.
    others = [w for i, w in enumerate(others) if w != "and" or (["and"] + others)[i] != "and"]
    while others[-1:] == ["and"]:
        others.pop()
    if "beginning" in words and "beginning" not in others:
        spelling = spelling + ["“At the beginning of” the year has not been used to choose a day."]
    if not pared(others):
        if {"day", "feast", "saint"} & set(others):
            raise CannotRead("a day or a feast is mentioned, but its name is missing")
        return [make_reading(w.first, w.last, kept, [w.reason], [*spelling, w.assumption],
                             w.status) for w in windows]
    bare = [w for w in others if w not in {"the", "in", "of", "at"}]
    is_term = len(bare) == 1 and bare[0] in {r["term"] for r in table("law_terms")}
    rules = term_rules(bare[0], kept) if is_term and law_term else read_days(others, kept)
    if is_term and reign and not law_term:
        spelling = spelling + ["The feast is meant. In a legal record the law term of the same name "
                               "may be meant instead: ask again with the word “term”."]
    if not rules:
        raise CannotRead(f"these words are not known here: “{' '.join(others)}”")
    if kept.fair and kept.moved:
        spelling = spelling + [
            "The day is that of a fair. From 14 September 1752 a fair fixed to a day "
            "of the month was held eleven days later (24 Geo. II c. 23, s. 4)."]
    rules = [rule.but(rule.days, rule.reason, *spelling) for rule in rules]
    readings = fit(rules, windows, kept)
    if not readings and two_counts:
        readings = fit(rules, find_windows(words, reign, year_begins, year_given, kept, False, True)[0], kept)
    if not readings:
        raise CannotRead(why_none(others, rules, windows, kept) + after_the_end(reign, rules, kept)
                         + in_a_neighbour(reign, rules, kept))
    return readings


LATE = 60       # days for which clerks may have gone on using the year of a ruler who had died


def after_the_end(reign, rules, kept):
    """A clerk may have used the year of a ruler not yet known to be dead: name the day."""
    if not reign or reign[3] or len(reign[1]) != 1 or reign[1][0] + 1 in regnal.series(reign[0]):
        return ""
    end = regnal.whole_reign(reign[0])[1]
    if end is None:
        return ""
    late = fit(rules, [Window(end + 1, end + LATE, "")], kept)
    if not late:
        return ""
    return (f". But if the year was still in use after the reign had ended, the day was "
            f"{' or '.join(r.written for r in late[:4])}.")


def in_a_neighbour(reign, rules, kept):
    """A clerk may have named the year before or after by mistake: say so if the words fit it."""
    if not reign or reign[3] or len(reign[1]) != 1:
        return ""
    years, found = regnal.series(reign[0]), []
    for number in (reign[1][0] - 1, reign[1][0] + 1):
        if number in years:
            first, last, _ = years[number]
            found += [f"{r.written} in year {number}" for r in fit(rules, [Window(first, last, "")], kept)[:2]]
    if not found:
        return ""
    return f". The words would fit {' or '.join(found)}, if the wrong year was written."


def why_none(others, rules, windows, kept):
    """Why no day was found: the day of the week did not match, or there was none."""
    words = [w for w in others if w not in {"the", "on"}]
    if len(words) > 1 and _weekday(words[0]) is not None \
            and words[1] not in {"after", "before", "next", "in"}:
        plain_rules = read_days(words[1:], kept)
        days = [r.written for r in fit(plain_rules, windows, kept)] if plain_rules else []
        if days:
            return f"the day of the week does not fit. The day was {' or '.join(days[:4])}"
    parts = split_both(words, kept)
    if parts:
        dated, named = ([r.written for r in fit(p, windows, kept)] for p in parts)
        if dated and named:
            return (f"the day is given twice, and the two do not agree. One is "
                    f"{' or '.join(dated[:4])}, and the other is {' or '.join(named[:4])}")
    where = " ".join(dict.fromkeys(w.reason for w in windows if w.reason)) or " ".join(dict.fromkeys(
        f"The year can run from {long_date(kept, w.first)} to {long_date(kept, w.last)}."
        for w in windows))
    why = " ".join(dict.fromkeys(r.reason for r in rules if r.reason))
    return f"no such day fell in that year. {where} {why}".strip()


def exchequer_window(identifier, numbers, kept):
    """A year of the Exchequer, from one Michaelmas to the next: Wallis, p. 83."""
    name = regnal.ruler(identifier)["name"]
    rows = table("exchequer_years")
    at = next((i for i, r in enumerate(rows) if r["ruler"] == identifier), None)
    if at is None or not rows[at]["year"]:
        raise CannotRead(f"no source has been found for the numbers of the Exchequer years of {name}")
    if len(numbers) != 1:
        raise CannotRead("give one year of the Exchequer, as in “Exchequer year 10 Edward II”")
    start = int(rows[at]["begins"][:4]) + numbers[0] - int(rows[at]["year"])
    end = int(rows[at + 1]["begins"][:4]) - (rows[at + 1]["year"] == "2") if at + 1 < len(rows) else 1800
    if start >= end or start < int(rows[at]["begins"][:4]) - 1:
        raise CannotRead(f"{name} had no Exchequer year {numbers[0]} that ended at Michaelmas")
    first, last = kept.jdn(start, 9, 29), kept.jdn(start + 1, 9, 28)
    note, status = "", "verified"
    if start < int(rows[at]["begins"][:4]):
        first, status = regnal.whole_reign(identifier)[0], "approximate"
        note = "The first Exchequer year is taken from the first day of the reign to Michaelmas."
    return Window(first, last, f"The Exchequer year {numbers[0]} {name} ran from "
                  f"{long_date(kept, first)} to {long_date(kept, last)}.", note, status)


def meet(ones, windows):
    """Where the years of one count overlap the years of another."""
    both = [Window(max(one.first, w.first), min(one.last, w.last),
                   " ".join(filter(None, (one.reason, w.reason))),
                   " ".join(filter(None, (one.assumption, w.assumption))),
                   max(one.status, w.status, key=WORST.index)) for one in ones for w in windows]
    both = [w for w in both if w.first <= w.last]
    if not both:
        raise CannotRead(f"the two years do not agree. {ones[0].reason}")
    return both


def find_windows(words, reign, year_begins, year_given, kept, exchequer, apart=False):
    """The years the words could mean, and the words that are left."""
    others = reign[2] if reign else words
    era = find_era(others)
    if era:
        others = era[2]
    grace = find_grace(others)
    windows = [era_window(era[0], era[1])] if era else []
    if grace:
        others = grace[2]
        both = grace_windows(grace[0], grace[1], year_begins, kept)
        windows = meet(windows, both) if era else both
    elif year_given and not reign:
        windows = [Window(kept.jdn(int(year_given), 1, 1), kept.jdn(int(year_given), 12, 31), "",
                          "The year was supplied, and is taken to begin on 1 January.")]
    if reign:
        counts = [exchequer_window(reign[0], reign[1], kept)] if exchequer \
            else reign_windows(reign[0], reign[1], reign[3], apart)
        return (meet(counts, windows) if windows else counts), others
    if not windows:
        for word in words:
            if word in {"edward", "henry", "richard", "william", "george", "james", "charles"}:
                raise CannotRead(f"which {word.title()} is meant? Give the number, as in "
                                 f"“3 {word.title()} I”")
        raise CannotRead("no year was found. Give a year, such as 1338, or a ruler's year, such "
                         "as 12 Edward III")
    return windows, others


def fit(rules, windows, kept):
    found, reasons, missing = {}, [], None
    for rule in rules:
        for window in windows:
            for year in range(kept.date(window.first)[0] - 1, kept.date(window.last)[0] + 2):
                try:
                    days = rule.days(year)
                except c.ImpossibleDate as error:
                    # 29 February in a common year, or a day lost in 1752.
                    if "no such day" in str(error):
                        missing = str(error)
                    continue
                for first, last in days:
                    if window.first <= first <= window.last:
                        status = max(rule.status, window.status, key=WORST.index)
                        doubt = window.assumption
                        if window.settled is not None and first >= window.settled:
                            doubt = ""
                        made = make_reading(first, last, kept, [window.reason, rule.reason],
                                            [*rule.assumptions, doubt], status, rule.usual)
                        kept_one = found.get((first, last))
                        if kept_one is None or (not made.usual, len(made.assumptions)) \
                                < (not kept_one.usual, len(kept_one.assumptions)):
                            found[first, last] = made
    if len(windows) > 1:
        # A day that every way of beginning the year agrees on needs no assumption about it.
        doubts = {w.assumption for w in windows}
        shared = [(a, b) for a, b in found if all(w.first <= a <= w.last for w in windows)]
        for key in shared:
            old = found[key]
            found[key] = dataclasses.replace(
                old, assumptions=tuple(a for a in old.assumptions if a not in doubts))
        # If a real custom gives the same days as 1 January, name the custom.
        for (a, b), old in found.items():
            real = next((w for w in windows if w.custom and w.first <= a and b <= w.last), None)
            if real and windows[0].assumption in old.assumptions and not windows[0].custom:
                found[a, b] = dataclasses.replace(
                    old, status=max(old.status, real.status, key=WORST.index), assumptions=tuple(
                        real.assumption if x == windows[0].assumption else x for x in old.assumptions))
    if not found and missing:
        raise CannotRead(missing)
    readings = list(found.values())
    if len(readings) > MOST:
        raise CannotRead(f"these words fit {len(readings)} days: give a single year")
    return readings


LONGEST = 16        # words in the longest date looked for in running text


def find(text, **options):
    """The dates in a sentence: [(first letter, last letter + 1, Result)].

    Each is the longest run of words that read() can read. A year alone is left out unless it
    has four figures, and a word alone ("Easter") is not a date.
    """
    words, out, i = list(re.finditer(r"\S+", text)), [], 0
    for start, end in east.find_han(text):
        result = read(text[start:end], **options)
        out += [(start, end, result)] if result.readings else []
    while i < len(words):
        for j in range(min(len(words), i + LONGEST), i, -1):
            start, end = words[i].start(), words[j - 1].end()
            piece = text[start:end].strip("()[],;:. ")
            if not _may_be_date(piece):
                continue
            result = read(piece, **options)
            if result.readings:
                start = text.index(piece, start)
                out.append((start, start + len(piece), result))
                i = j - 1
                break
        i += 1
    return sorted(out, key=lambda one: one[:2])


def _may_be_date(piece):
    if east.HAN.search(piece):
        return False            # find() has looked for these already
    words = plain(piece)
    if not words or words[0] in {"the", "of", "on", "in", "at", "and", "or", "a", "upon", "to"} \
            or words[-1] in {"the", "of", "on", "in", "at", "and"}:
        return False
    if len(words) == 1:
        return bool(re.fullmatch(r"\d{4}(/\d{1,4})?|\d{4}-\d\d-\d\d", piece))
    # Something must give a year: figures, a numeral, or a word that is a number.
    return any(number(w) for w in tidy(words))
