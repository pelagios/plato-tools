// Run every shared case in tests/vectors/ through the JavaScript module.
// The Python package runs the same files (tests/python/test_vectors.py).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const folder = new URL("../vectors/", import.meta.url);
const cases = fs.readdirSync(folder).filter(f => f.endsWith(".json")).sort()
  .flatMap(f => JSON.parse(fs.readFileSync(new URL(f, folder), "utf8")).cases
    .map(c => ({ file: f, ...c })));

test("there are cases", () => assert.ok(cases.length >= 24));

for (const c of cases) {
  test(`${c.file}: ${c.id}`, async () => {
    const { load, read } = await import("../../js/chronos.mjs");
    await load();
    const options = {};
    for (const k of ["year_begins", "place", "year_given", "fair", "law_term", "home"]) if (k in c) options[k] = c[k];
    const result = read(c.wording, options);
    const key = r => [r.calendar, r.date_from ?? r.from, r.date_to ?? r.to].join(" ");
    const got = [...new Set(result.readings.map(key))].sort();
    const want = c.expect.map(key).sort();
    if (c.refuse) assert.ok(got.length === 0 && result.refusal, "must refuse, and say why");
    else if (c.match === "includes") for (const w of want) assert.ok(got.includes(w), w);
    else assert.deepEqual(got, want);
  });
}
