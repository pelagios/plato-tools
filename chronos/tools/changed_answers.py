"""Ask the reader as last committed, and the reader as it stands now, the same questions.

    python tools/changed_answers.py [how many] [commit]

Prints every answer that has changed. A change is not a fault, but each one should be meant:
a mend in one place has more than once spoilt an answer in another. Run it before each commit
that touches the reader or the tables.
"""
import json
import pathlib
import subprocess
import sys
import tempfile

ROOT = pathlib.Path(__file__).resolve().parents[1]
ASK = """
import json, sys
sys.path.insert(0, sys.argv[1])
from historical_dates import read
out = []
for text, options in json.load(sys.stdin):
    try:
        r = read(text, **options)
        out.append([r.refusal, sorted([x.jdn_from, x.jdn_to] for x in r.readings)])
    except Exception as error:
        out.append(["CRASHED " + repr(error), []])
json.dump(out, sys.stdout)
"""


def answers(folder, asked):
    done = subprocess.run([sys.executable, "-c", ASK, str(folder / "python")], input=json.dumps(asked),
                          capture_output=True, text=True, check=True)
    return json.loads(done.stdout)


def main(count, commit):
    sys.path.insert(0, str(ROOT / "tools"))
    from agree_reader import questions
    asked = [[text, options] for text, options in questions(count)]
    with tempfile.TemporaryDirectory() as folder:
        folder = pathlib.Path(folder)
        packed = subprocess.run(["git", "archive", commit, "python", "data"], cwd=ROOT,
                                capture_output=True, check=True).stdout
        subprocess.run(["tar", "x", "-C", str(folder)], input=packed, check=True)
        before, now = answers(folder, asked), answers(ROOT, asked)
    kinds = {"answered before, refused now": [], "refused before, answered now": [], "different days": []}
    for (text, options), old, new in zip(asked, before, now):
        if old[1] == new[1]:
            continue
        kind = "different days" if old[1] and new[1] else \
            "answered before, refused now" if old[1] else "refused before, answered now"
        kinds[kind].append(f"  {text!r} {options or ''}\n      was {old[0] or old[1]}\n      now {new[0] or new[1]}")
    print(f"{len(asked)} questions, compared with {commit}")
    for kind, lines in kinds.items():
        print(f"{kind}: {len(lines)}")
        print("\n".join(lines[:40]))


if __name__ == "__main__":
    main(int(sys.argv[1]) if len(sys.argv) > 1 else 5000, sys.argv[2] if len(sys.argv) > 2 else "HEAD")
