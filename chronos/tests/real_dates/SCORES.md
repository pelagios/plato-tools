# Scores on real dates

## 100 dates from England

| When | Right | Missed |
|---|---|---|
| First run of the reader, 29 December 2026 | 81 | 19 |
| After the faults it showed were mended, the same day | 100 | 0 |

**The first figure is the fairer one.** The 19 misses were used to mend the reader, so the 100 are no longer a test of dates it has not met. Nor was the first run quite blind: the dates were collected and pushed before the reader was written, but the program that read them was then written by the same hand.

At the second score the reader gave one reading for 85 of the dates, two for 13 and four for 2. Where it gives more than one, the words fit more than one day, or the year may have begun on 1 January or on 25 March.

No expected answer has been changed.

Run `python tools/score.py` to score it again.

## 40 dates from the rest of Europe

| When | Right | Missed |
|---|---|---|
| First run of the reader, 29 December 2026 | 1 | 39 |
| After the faults it showed were mended, the same day | 40 | 0 |

**Again the first figure is the fairer one.** The dates were collected from printed editions by a helper that had not seen the reader, and were first shown to it as they stood. They are 16 papal, 6 Scottish, 6 French, 4 Italian, 4 in or beside the new style, and 4 others.

All but a few of the misses were refusals, not wrong days. The reader did not know numbers written as words (*millesimo quadringentesimo*, *mil quatre cens et huit*), the short names of the months in Latin, or a place at the head of the clause (*Datum Rome apud Sanctum Petrum*).

Two of them showed a fault of another kind. In 1363 and 1366 the charters of David II of Scots number his years one lower than his accession allows. Nicolas (pp. 337-338) had said so. The reader now gives both days.

Some of the evidence is weaker: for number 31 the modern date is in a footnote on another page; numbers 13, 15 and 39 quote the clause from the editor's summary; number 35 is the editor's English translation.

## 42 dates of German kings and emperors

| When | Right | Missed |
|---|---|---|
| First run of the reader, 29 December 2026 | 32 | 10 |
| After the faults it showed were mended, the same day | 40 | 2 |

Most of the misses had two numbers, the year as king and the year as emperor, that cannot both be right: the clerks of Frederick I often went on writing an old number after the year had changed. The reader refused them. It now gives the day by each number and says that they do not agree.

In numbers 1 and 2 the ruler's name had been written twice, once by the clerk and once in square brackets by us. The wording was put right: only the number of the ruler is now in brackets. No expected answer has been changed.

The two that are still missed are numbers 18 and 28. In each the clerk's year does not fit the days from which Grotefend says the years ran, and nothing else in the wording shows it. The reader gives a day a year away. The documents themselves also give the year of grace.

For 18 of the 42 the reader gives two days, since after his crowning a ruler's year might be counted from either beginning, or the two numbers disagree.

## 58 acts of the kings of France

| When | Right | Missed |
|---|---|---|
| First run of the reader, 29 December 2026 | 8 | 50 |
| After the faults it showed were mended, the same day | 57 | 1 |

Each act gives the year of grace as well as the king's year, so the day is certain. Most were found in the documents that a dictionary of the streets of Paris (1844) prints. Numbers 40 to 50 were looked for on purpose: they fall between the anniversary of an accession and that of the coronation, and so show which of the two the king's clerks counted from. The first 39 had been run once before the others were added; none was then right, and the reigns were mended before the first run of all 58.

Most misses were refusals, because the reader did not know the French ordinals. But the acts also showed that the table of reigns was wrong: it began each year at the coronation.

Number 12 is still missed. It is dated 9 September 1734 in year 19, where every other act of Louis XV makes that day year 20. It may be a slip of the clerk or of the printer. The reader gives 9 September 1733.

## 53 dates of Castile, Portugal, Sicily, Naples and Byzantium

| When | Right | Missed |
|---|---|---|
| First run of the reader, 29 December 2026 | 0 | 53 |
| After the kings and the words were added, the same day | 41 | 12 |

These were collected and pushed before the reader knew any of the rulers, so the first run could find none. What the second shows is how well the count of the years fits the documents. After the first run two slips of ours in the wording were mended: the king's name had been added in brackets to three clauses that already had it, and the year of grace had been left in number 38. No expected answer has been changed.

The 12 that are missed:

- Numbers 9, 14, 17 and 28: the clerk's year is one away from the usual count. The documents also give the year of grace or of the era, which settles the day.
- Numbers 13 and 19: the weekday does not fit the day.
- Numbers 21, 29, 32 and 38: a word or a place is not known to the reader, and it refuses. The year of number 29 is also wrong by one, as its editor says.
- Number 33: the king's number is not given, and the editor of the charters says that its year is wrong.
- Number 35: two weeks before the day from which Grotefend begins the years.

## 20 dates of Hungary

| When | Right | Missed |
|---|---|---|
| First run of the reader, 29 December 2026 | 1 | 19 |
| After the words were added, the same day | 16 | 4 |

Ten are of Béla IV and ten of Charles I. The kings were already in the tables when the dates were first shown to the reader. Every miss but one of the first run was a refusal, for want of *regni autem nostri anno*.

In numbers 1, 9 and 10 the clerk's year is one away from the usual count, once above it and twice below; two of these are known only from later copies. Number 12 puts the year before the day, and the reader asks which Charles is meant.

`norway.csv` has 17 dates counted by the years of kings of Norway. The reader has not been run on them: they show that the years were used, but no source has been found for the day on which each king's years began.

## 156 dates of Japan and China

| When | Right | Missed |
|---|---|---|
| First run of the reader, 29 December 2026 | 128 | 28 |
| After the faults it showed were mended, the same day | 142 | 14 |

Each has the year, month and day of the moon with the western day beside it, from pages of the Japanese and Chinese Wikipedia (95 and 61 dates; at most three from a page). They were collected without a converter, by a helper that had not seen the reader. The reader was already written; the dates were pushed before it was run on them.

Seven of the 142 are right only if the page used the Gregorian calendar carried back before 1582. They are 5 to 7 days from the Julian date, and the pages do not say.

The first run showed three faults: the Emperors Tenji, Tenmu and Jitō, whose years were counted before eras were in regular use, were missing; a day with its sign in the cycle of sixty (初九丁巳) was refused; and so was the simplified character 闰.

The 14 that are missed:

- Numbers 12, 24, 55, 64, 104, 138 and 153: the page's two dates do not belong together. Number 64, for example, gives the day of a man's death with the western date of his birth.
- Numbers 2, 96 and 97: before the first table of months for that country.
- Numbers 122, 129 and 130: years of rulers of the Liao and the Mongols before their first eras, for which there is no table here.
- Number 105: words of the sentence stand before the date.
