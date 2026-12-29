"""Make data/UNVERIFIED.md, the list of what has not been verified, from the tables in data/.

    python tools/build.py           write it
    python tools/build.py --check   fail if it is out of date

What the page needs is made by tools/build.mjs.
"""
import csv
import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parents[1]
LIST = ROOT / "data" / "UNVERIFIED.md"


def tables():
    found = {}
    for path in sorted((ROOT / "data").glob("*.csv")):
        with open(path, encoding="utf-8", newline="") as handle:
            found[path.stem] = list(csv.DictReader(handle))
    return found


def label(name, row):
    return row.get("name") or row.get("phrase") or row.get("term") or " ".join(list(row.values())[:3])


def years_of(rows, status):
    """The years of the eastern tables of months with this status, table by table: 939-1279, 1645."""
    names, found = {r["id"]: r["name"] for r in tables()["east_month_tables"]}, {}
    for row in rows:
        if row["status"] == status:
            found.setdefault(row["table"], []).append(int(row["year"]))
    lines = []
    for table, years in found.items():
        runs = []
        for year in years:
            if runs and year == runs[-1][1] + 1:
                runs[-1][1] = year
            else:
                runs.append([year, year])
        said = ", ".join(f"{a}" if a == b else f"{a} to {b}" for a, b in runs)
        why = {"unverified": "only one table has been found", "disputed": "the tables differ"}.get(status, "")
        lines.append(f"- {names[table]} (`east_months.csv`): {why} for {said}")
    return lines


def unverified():
    lines = ["# What has not been verified", "",
             "Made by `tools/build.py` from the tables in this folder. A reading that depends on "
             "any of these says so.", ""]
    for status, heading, say in (
            ("unverified", "Unverified", "No source has been found that settles these."),
            ("disputed", "Disputed", "The sources differ. Each reading says how."),
            ("approximate", "Approximate", "The source gives only a year, or a rough date.")):
        lines += [f"## {heading}", "", say, ""]
        for name, rows in tables().items():
            if name == "east_months":
                lines += years_of(rows, status)
                continue
            for row in rows:
                if row.get("status") == status:
                    note = row.get("other_source") or row.get("note") or ""
                    if name == "around_feasts":
                        shown = f"“{row['phrase']}”"
                    elif name == "reigns":
                        shown = f"{row['ruler']}, from {row['begins']}"
                    elif name == "east_eras":
                        shown = f"{row['name']} {row['han'].split(';')[0]} ({row['country'].title()}), from {row['begins']}".strip()
                    else:
                        shown = label(name, row)
                    lines.append(f"- {shown} (`{name}.csv`)" + (f": {note}" if note else ""))
        lines.append("")
    return "\n".join(lines).rstrip() + "\n"


if __name__ == "__main__":
    for path, text in ((LIST, unverified()),):
        if "--check" not in sys.argv:
            path.write_text(text, encoding="utf-8")
        elif not path.exists() or path.read_text(encoding="utf-8") != text:
            sys.exit(f"{path.relative_to(ROOT)} is out of date: run python tools/build.py")
