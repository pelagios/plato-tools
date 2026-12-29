"""Ask the Python and JavaScript readers the same questions and compare every word of the answers.

    python tools/agree_reader.py [how many]

This shows only that the two agree, not that either is right.
"""
import concurrent.futures
import csv
import dataclasses
import json
import pathlib
import random
import subprocess
import sys

ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "python"))
from historical_dates import read  # noqa: E402
from historical_dates.tables import table  # noqa: E402

JS = """
import fs from "node:fs";
import { loadTables } from "%s/js/tables.mjs";
import { read } from "%s/js/reader.mjs";
await loadTables();
const asked = JSON.parse(fs.readFileSync(0, "utf8"));
process.stdout.write(JSON.stringify(asked.map(([text, options]) => read(text, options))));
""" % (ROOT.as_uri(), ROOT.as_uri())


def questions(count, seed=1338):
    pick = random.Random(seed)
    names = [n for r in table("feasts") for n in (r["names"] + ";" + r["other_names"]).split(";") if n]
    rulers = [n for r in table("rulers") for n in [r["name"], *r["aliases"].split(";")] if n]
    around = [r["phrase"] for r in table("around_feasts")]
    months = [n for r in table("months") if r["calendar"] == "julian"
              for n in (r["name"], r["name"], *r["abbreviations"].split(";"))]
    others = [r for r in table("months") if r["calendar"] not in ("julian", "gregorian")]
    emperors = [r["name"] for r in table("rulers") if r["place"] == "empire"]
    counts = [p for r in table("calendars") for p in r["phrases"].split(";")]
    begins = [r["begins"] for r in table("year_styles")]
    styles = [p for r in table("year_styles") for p in r["phrases"].split(";")]
    eras = [p for r in table("eras") for p in r["phrases"].split(";")]
    places = sorted({r["place"] for r in table("reforms")})
    days = "Monday Tuesday Wednesday Thursday Friday Saturday Sunday".split()
    eastern = [n for r in table("east_eras") for n in (r["name"], *r["other_names"].split(";"), *r["han"].split(";")) if n]
    indian = [n for r in table("indian_words") for n in (r["name"], *r["other_names"].split(";")) if n]
    indian_eras = [w for r in table("indian_eras") for w in r["words"].split(";")]
    han = "元一二三四五六七八九十"
    spoil = "abcdefghijklmnopqrstuvwxyz"
    with open(ROOT / "tests" / "real_dates" / "england.csv", encoding="utf-8") as handle:
        for row in csv.DictReader(handle):
            yield row["wording"], {"year_given": int(row["year_given"])} if row["year_given"] else {}
    for name in ("europe", "empire", "france", "south", "hungary"):
        with open(ROOT / "tests" / "real_dates" / f"{name}.csv", encoding="utf-8") as handle:
            for row in csv.DictReader(handle):
                yield row["wording"], {"place": row["place"]} if row["place"] in places else {}
    with open(ROOT / "tests" / "real_dates" / "east.csv", encoding="utf-8") as handle:
        for row in csv.DictReader(handle):
            yield row["wording"], {}
    for path in sorted((ROOT / "tests" / "vectors").glob("*.json")):
        for case in json.loads(path.read_text(encoding="utf-8"))["cases"]:
            yield case["wording"], {k: case[k] for k in OPTIONS if k in case}
    for _ in range(count):
        feast = pick.choice(names)
        day = pick.choice([
            feast, f"the feast of St {feast}", f"{pick.choice(days)} after {feast}",
            f"{pick.choice(days)} next before the feast of {feast}",
            f"the {pick.choice(around)} of {feast}", f"{feast} {pick.choice(around)}",
            f"{pick.choice(days)}, the feast of {feast}", f"the {pick.randint(1, 7)}th Sunday after {feast}",
            f"{pick.randint(1, 31)} {pick.choice(months)}", f"{pick.choice(months)} {pick.randint(1, 31)}",
            f"{pick.choice(days)} {pick.randint(1, 31)} {pick.choice(months)}",
            f"{pick.choice(['pridie', 'iij', 'vj', 'xix', '8', ''])} {pick.choice(['Kal.', 'Non.', 'Id.'])} {pick.choice(months)}",
            f"{pick.choice(['Hilary', 'Easter', 'Trinity', 'Michaelmas'])} term", "", f"Old {feast}",
            f"the vigil, the feast and the morrow of {feast} and {pick.randint(1, 9)} days following",
            f"{pick.randint(1, 30)} days after {feast}", f"{pick.choice(months)}",
            f"{pick.randint(1, 17)} die {pick.choice(['intrante', 'exeunte'])} mense {pick.choice(months)}",
            f"{pick.choice(days)} in the {pick.randint(1, 7)}th week of Lent", f"{pick.choice(days)} before Lent",
            f"{pick.choice(days)} after {feast}, {pick.randint(1, 31)} {pick.choice(months)}",
            f"the last {pick.choice(days)} {pick.choice(['in', 'of'])} {pick.choice(months)}",
            f"every {pick.choice(days)}", f"{feast} unless a Sunday, then the {pick.choice(days)}"])
        year = pick.choice([
            f"{pick.randint(1, 60)} {pick.choice(rulers)}", f"{pick.randint(1, 60)} {pick.choice(rulers)}",
            f"{pick.randint(1, 20)} & {pick.randint(1, 20)} {pick.choice(rulers)}",
            f"{pick.randint(850, 2100)}", f"{pick.randint(1155, 1760)}", f"{pick.choice([1751, 1752, 1753])}",
            f"{pick.randint(1000, 1500)} {pick.choice(styles)}",
            f"{pick.randint(1000, 1500)}, indiction {pick.randint(1, 15)}",
            f"{pick.choice(eras)} {pick.randint(1200, 6900)}",
            f"{pick.choice(['c. ', 'circa ', 'temp. '])}{pick.choice([pick.randint(900, 1700), pick.choice(rulers)])}",
            f"anno regni regis {pick.choice(rulers)} {pick.randint(1, 40)}",
            f"anno regni eius {pick.randint(1, 30)}, {pick.choice(['imperii', 'imperii vero', 'hungarie', 'bohemie'])} "
            f"{pick.randint(1, 30)} {pick.choice(emperors)}", f"imperii {pick.randint(1, 30)} {pick.choice(emperors)}",
            f"{(y := pick.randint(1155, 1751))}/{str(y + 1)[-pick.randint(1, 2):]}", f"{pick.choice(rulers)}"])
        text = f"{day}, {year}"
        if pick.random() < 0.05:
            text = pick.choice([year, f"{pick.randint(1100, 1400)}-{pick.randint(1250, 1500)}"])
        if pick.random() < 0.15:        # a date in one of the other calendars
            month = pick.choice(others)
            name = pick.choice([month["name"], *filter(None, month["abbreviations"].split(";"))])
            count_ = pick.choice(["", pick.choice(counts), pick.choice(counts).upper()])
            number = pick.choice([pick.randint(1, 15), pick.randint(1, 2600), pick.randint(4000, 5900)])
            text = pick.choice([f"{pick.randint(1, 31)} {name} {number} {count_}", f"{name} {number} {count_}",
                                f"{pick.choice(days)} {pick.randint(1, 31)} {name} {count_} {number}",
                                f"{number} {count_}", f"{pick.randint(1, 31)} {pick.choice(months)} {number} {count_}"])
        if pick.random() < 0.15:        # Japan, China, Korea and Vietnam
            era, y, m, d = pick.choice(eastern), pick.randint(1, 30), pick.randint(1, 13), pick.randint(1, 31)
            text = pick.choice([
                f"{era} {y}", f"{era} {y}, {pick.choice(['', '', 'leap '])}{m}th month, day {d}", f"{era} {y}.{m}.{d}",
                f"{era}{y}年", f"{era}{pick.choice(han)}年{pick.choice(['', '', '閏'])}{pick.choice(han)}月{pick.choice(han)}日",
                f"{d}th day of the {m}th month of {era} {y}"])
        elif pick.random() < 0.1:       # the older calendars of India
            text = (f"{pick.choice([pick.choice(days), '', '', ''])} {pick.choice(indian)} {pick.choice(indian)} "
                    f"{pick.randint(1, 31)}, {pick.choice(indian_eras)} {pick.randint(1, 5000)}")
        if pick.random() < 0.15:
            at = pick.randrange(len(text))
            text = text[:at] + pick.choice(spoil) + text[at + pick.randint(0, 1):]
        options = {}
        if pick.random() < 0.3:
            options["year_begins"] = pick.choice(begins)
        if pick.random() < 0.1:
            options["place"] = pick.choice(places)
        if pick.random() < 0.1:
            options["fair"] = True
        if pick.random() < 0.15:
            options["home"] = pick.choice(places)
        if pick.random() < 0.1:
            options["law_term"] = True
        yield text, options


OPTIONS = ("year_begins", "place", "year_given", "fair", "law_term", "home")


def compare_part(asked):
    """(how many had an answer, the differences)."""
    run = subprocess.run(["node", "--input-type=module", "-e", JS], input=json.dumps(asked),
                         capture_output=True, text=True, check=True)
    theirs, different, answered = json.loads(run.stdout), [], 0
    assert len(theirs) == len(asked)
    for (text, options), other in zip(asked, theirs):
        ours = json.loads(json.dumps(dataclasses.asdict(read(text, **options))))
        answered += bool(ours["readings"])
        if ours != other:
            different.append((text, options, ours, other))
    return answered, different


def compare(count, processes=5):
    """(how many were asked, how many had an answer, the differences)."""
    asked = list(questions(count))
    if count < 2000:
        parts = [compare_part(asked)]
    else:
        with concurrent.futures.ProcessPoolExecutor(processes) as pool:
            parts = list(pool.map(compare_part, [asked[n::processes] for n in range(processes)]))
    return len(asked), sum(p[0] for p in parts), [d for p in parts for d in p[1]]


if __name__ == "__main__":
    total, answered, different = compare(int(sys.argv[1]) if len(sys.argv) > 1 else 20000)
    print(f"{total} wordings asked, {answered} with an answer, {len(different)} differ")
    for text, options, ours, other in different[:8]:
        print("\n", text, options, "\n  Python:    ", json.dumps(ours, ensure_ascii=False)[:600],
              "\n  JavaScript:", json.dumps(other, ensure_ascii=False)[:600])
    sys.exit(bool(different))
