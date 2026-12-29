# 100 dates as English sources write them

A test of whether the reader understands real wording. **The answers were worked out by hand and committed before any reader was written.** The commit that added this folder shows it.

## Where they come from

Six printed editions, all on archive.org. In each, the editor prints the modern date beside the original.

| Letters | Edition | Dates |
|---|---|---|
| A | I. H. Jeayes, *Descriptive Catalogue of Derbyshire Charters* (1906) | 30 |
| B | I. H. Jeayes, *Charters and Muniments of the Lyttelton Family* (1893) | 8 |
| C | I. H. Jeayes, *Charters and Muniments of the Gresley Family* (1895) | 8 |
| L | *Abstracts of Final Concords, temp. Richard I, John and Henry III* (Lincolnshire, 1896) | 22 |
| F | *Final Concords of the County of Lancaster*, part 2 (1899) | 14 |
| P | J. Gairdner, *The Paston Letters*, vol. 2 (1896 printing) | 18 |

They were drawn by chance, not chosen: `draw.py` lists every date that fits a pattern, shuffles the list with a fixed seed, and takes from the top. `skipped.csv` lists the six draws passed over, and why.

They cover 1200 to 1481. They do not cover law terms by name, double years, the change of 1752, or the wording of fairs. Those have their own tests.

## The columns of `england.csv`

- `printed`: the machine-read text of the page, errors and all. `page_link` opens the page image.
- `wording`: what the reader is given. Misread letters are mended, place-names left out, and the catalogues' abbreviations written out ("T. a. F. of St. Michael" becomes "Tuesday after the Feast of St Michael"). The spelling of the Paston Letters is kept.
- `year_given`: the Paston Letters seldom state a year, so the reader is told the editor's.
- `expected`: the day meant, in the Julian calendar, with the year begun on 1 January.
- `agrees_with_editor`: eight answers differ from the editor's date. `note` says why.

Where the wording gives a day of the week, the catalogues print the date of the feast, not of the day meant. The day was then worked out by hand from the feast.

Two libraries written by others, `convertdate` and `dateutil`, supplied days of the week and dates of Easter.

## How it is scored

A date is right if `expected` is among the readings given. The number of readings is published too, since a reader that offers every day in the year would always be right. Failures are published with the rest. An answer in this file is changed only if it is shown to be wrong, and `corrections.md` then records the old answer, the new one and the reason.

## Other sets

- `europe.csv`, `france.csv`, `south.csv` (Castile, Portugal, Sicily, Naples, Byzantium) and `hungary.csv`: clauses from printed editions, with the edition and page of each.
- `norway.csv`: 17 dates from the *Diplomatarium Norvegicum*, volume 1, kept for the day when a source is found for the first day of each king's years.
- `east.csv`: 156 dates of Japan and China, each with the western day, from pages of Wikipedia. `quote` is the text that holds both.

## The emperors: `empire.csv`

42 dates from charters and letters of German kings and emperors, 1037 to 1307, in the *Constitutiones et acta publica* of the Monumenta Germaniae historica (volumes 1 to 4). The documents also give the year of grace. It is left out here, so that the regnal years must decide. They were collected and committed before the reader knew any emperor.

They were taken in the order in which they stand in the volumes, wherever the clause gave a day and a regnal year and the editor's heading gave the same day. In some of them the year counted as king and the year counted as emperor cannot both be right. They were kept in, since that is how real documents are.
