"""Run every shared case in tests/vectors/ through the Python package.

The JavaScript module runs the same files (tests/js/vectors.test.mjs).
"""
import json
import pathlib
import sys

import pytest

ROOT = pathlib.Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "python"))

CASES = [
    (path.stem, case)
    for path in sorted((ROOT / "tests" / "vectors").glob("*.json"))
    for case in json.loads(path.read_text(encoding="utf-8"))["cases"]
]


def test_there_are_cases():
    assert len(CASES) >= 24


@pytest.mark.parametrize("name,case", CASES, ids=[f"{n}:{c['id']}" for n, c in CASES])
def test_every_case_has_a_source(name, case):
    assert case["source"].strip() and case["source_place"].strip()


@pytest.mark.parametrize("name,case", CASES, ids=[f"{n}:{c['id']}" for n, c in CASES])
def test_case(name, case):
    from historical_dates import read

    options = {k: case[k] for k in ("year_begins", "place", "year_given", "fair", "law_term", "home") if k in case}
    result = read(case["wording"], **options)
    got = {(r.calendar, r.date_from, r.date_to) for r in result.readings}
    want = {(e["calendar"], e["from"], e["to"]) for e in case["expect"]}
    if case.get("refuse"):
        assert not got and result.refusal, "must refuse, and say why"
    elif case.get("match") == "includes":
        assert want <= got
    else:
        assert got == want
