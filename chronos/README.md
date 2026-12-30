# Chronos: historical dates

Turns a date, as a historical source writes it, into the day or days it can mean, and back again: *"the eve of St Bartholomew, 12 Edward III"*, *"18 Brumaire an VIII"*, *"天正十年六月二日"*.

- **On the page**: <https://plato.pelagios.org/tools/#chronos>. How to use it is in [the guide](https://plato.pelagios.org/guide/chronos.html).
- **On the command line**: `plato-tools dates`, for a column of dates in a table.
- **In your own program**: the Python package and the JavaScript module here, which read the same tables and give the same answers.
- **The tables themselves**, in [`data/`](data/): rulers, feasts, law terms, eras and changes of calendar, each value with its source.

## Principles

- What the source wrote is always kept. A conversion stands beside it and never replaces it.
- A conversion gives a range of days, with what was assumed.
- Where the words fit several days, all are given. None is chosen silently.
- What cannot be read is refused, with the reason.

## What it reads

| You give | You get |
|---|---|
| `the eve of St Bartholomew, 12 Edward III` | Sunday 23 August 1338; and Saturday 22 August, because the feast was a Monday and the vigil could then be kept on the Saturday |
| `10 February 1688` | Friday 10 February 1687/8 and Sunday 10 February 1688/9, because the year may have begun on 1 January or on 25 March |
| `3 September 1752` | a refusal: there was no such day in England |
| `18 Brumaire an VIII` | Saturday 9 November 1799 |
| `Tenshō 10, 6th month, day 2`, or `天正十年六月二日` | Thursday 21 June 1582. The characters also name a Vietnamese era, so they give 17 June 1539 too |
| `Śaka 1702, Jyaishṭha śukla 5` | Wednesday 7 June 1780 |
| `3 Muharram 1432 AH` | Friday 10 December 2010, or the Thursday before by the astronomers' reckoning |

- **Years**: regnal years of England from William I; double years (1 & 2 Philip and Mary); years of grace, 1688/9; statutes; Exchequer years; `1189x1199` for some day between; `1250-1260`; `temp. Edward I`.
- **Days**: day and month; Kalends, Nones and Ides; about 200 feasts, with English and Latin names; eve, vigil, morrow, octave, quindene; "the Monday next after"; law terms; fairs, and the eleven days added after 1752; "every Tuesday".
- **The rest of Europe**: when the calendar changed and when the year began in some 47 states and cities; regnal years of the popes, the kings of Scots and of France, the German kings and emperors, and some kings of Castile, Portugal, Sicily and Naples, Hungary and Bohemia; indictions; the Spanish era; the Byzantine years of the world.
- **Other calendars**: French Republican, Hebrew, Islamic, Coptic, Ethiopian, Persian, Thai solar, Minguo, and the Indian national calendar.
- **Japan, China, Korea and Vietnam**: era or ruler, year, month of the moon and day, in Chinese characters or Roman letters.
- **The older calendars of India**, AD 300 to 1900.

## What it cannot do

- **Western years BC**: "44 BC" is refused. Chinese dates go back to 100 BC.
- **"c. 1250"** is refused, since it does not say how wide the span is. So is **a century** ("13th century"), and **a day in figures alone** that could be read in either order (23/08/1338).
- **Rulers before 1066 in England** have approximate reigns only.
- **Regnal years** of the other kings of Spain, Portugal, Sicily, Naples, Hungary and Bohemia, and any of Poland, Denmark, Norway and Sweden, are missing. No good source was found for the day from which they were counted.
- **China before 100 BC, Korea before 918**, and the eras of Balhae, Gaochang, Nanzhao, Dali, the Rouran and Manchukuo. Vietnam's months stop with 1883.
- **India**: the eras of Harsha, Lakshmaṇa Sena and Akbar, the Fasali and Sūr-san years, and the sixty-year cycle of named years.
- **The Islamic calendar follows a fixed rule.** A month begun by sight of the moon could differ by a day or two.

What still has no checked source is listed in [`data/UNVERIFIED.md`](data/UNVERIFIED.md), and an answer that rests on it says so.

## How well it reads real dates

Each set was collected from printed editions, or for the East from pages that give both dates, with the day worked out by hand first. "Right" means that the day is among the readings given. [How the sets were made](tests/real_dates/README.md), and [the scores](tests/real_dates/SCORES.md).

| Dates from | Right |
|---|---|
| England | 100 of 100 |
| The rest of Europe | 40 of 40 |
| German kings and emperors | 40 of 42 |
| France | 57 of 58 |
| Castile, Portugal, Sicily, Naples, Byzantium | 41 of 53 |
| Hungary | 16 of 20 |
| Japan and China | 142 of 156 |

These are the scores after mending. When first run, it read 81 of the 100 English dates, and far fewer of some other sets. A new kind of document will show new faults: please [report them](https://github.com/pelagios/plato-tools/issues/new?template=chronos-date.yml).

## How dates are written

`date_from` and `date_to` are in the calendar named by `calendar`, with the year counted from 1 January. `iso_from` and `iso_to` are the same days in ISO 8601: the Gregorian calendar carried back, in which 1 BC is the year `0000` and 2 BC `-0001`. Compare days by `jdn_from` and `jdn_to`, or by the ISO dates, never one kind with the other.

## In your own program

**Python** (3.10 or later, nothing else to install; add `chronos/python` to the path):

```python
from historical_dates import read

result = read("Monday after the feast of St Edmund the Archbishop, 20 Edward I")
for reading in result.readings:
    print(reading.date_from, reading.date_to, reading.written, reading.assumptions)
# 1292-11-17 1292-11-17 Monday 17 November 1292 ()
result.refusal          # None, or the reason why it could not be read
```

**JavaScript**, in a page or in Node:

```js
import { load, read } from "https://plato.pelagios.org/tools/chronos/chronos.mjs";   // in Node: chronos/js/chronos.mjs
await load();
read("Monday after the feast of St Edmund the Archbishop, 20 Edward I").readings[0].date_from;   // "1292-11-17"
```

Both take the same options. Python: `read(text, year_begins="03-25", place="scotland")`. JavaScript: `read(text, { year_begins: "03-25", place: "scotland" })`.

- `year_begins`: a code from [`data/year_styles.csv`](data/year_styles.csv), such as `"03-25"`, if you know it. Otherwise a date from 1 January to 24 March can have two readings.
- `place`: a place from [`data/reforms.csv`](data/reforms.csv), such as `"scotland"` or `"florence"`. If none is given it is that of the ruler named, or else `home`.
- `home`: the place meant when neither the date nor a ruler says. It is England unless you change it.
- `year_given`: a year known from elsewhere, for a source that gives none.
- `fair`: the day is that of a fair. `law_term`: "Easter 34 Eliz" means the law term, not the feast.

`find(text)` picks dates out of running text. `write_in("hebrew", jdn)` (JavaScript: `writeIn`) writes a day in another calendar, and `formats()` lists those it knows. `write_in("regnal", jdn)` gives the day in the years of every ruler whose reign held it, such as `17 August, 12 Edward III`; a ruler now living is taken to reign on, so a day still to come is a supposition.

For another language, `plato-tools dates --json-lines` reads one question a line, `{"text": "12 Edward III", "options": {"place": "england"}}`, and writes one answer a line.

## Changing a fact, or adding one

The CSV files in `data/` are **the one place where facts are edited**. Python and JavaScript both read them, and the page's `tables.json` is made from them when the site is built.

1. Edit the table. **Never enter a value without its source**, in the row. If there is none yet, mark the row `unverified`.
2. Add a test with an answer from outside this code: a printed table, an almanac, an edition with its page. An answer that this code gave is not a test. See that the test fails without your change.
3. Change `python/` and `js/` together, if code must change. **Write no table inside code.**
4. Run `node chronos/tools/build.mjs` and `python chronos/tools/build.py`, which bring the version and `UNVERIFIED.md` up to date.
5. Run the tests: `node --test chronos/tests/js/*.test.mjs`; `python -m pytest chronos/tests/python`; and, to see that the two languages agree, `python chronos/tools/agree_reader.py` and `python chronos/tools/agree.py`.

Do not copy a modern reference book wholesale, nor any table whose licence does not allow it. Take facts, cite them, and use your own words and arrangement.

## Licence and credit

The tables, text and logo are under [CC BY 4.0](LICENSE-DATA), and the code under the [BSD 3-Clause Licence](LICENSE). Credit: Stephen Gadd, *Chronos: historical dates* (2026), <https://plato.pelagios.org/tools/#chronos>.

Some of the East Asian tables are taken from the work of others, whose notices are in [`notices.txt`](notices.txt). **Keep that file with the tables if you pass them on.**
