// Python and JavaScript must give the same first and last day for every regnal year,
// single and double, and refuse the same ones. Python is tested against Wallis's table
// in tests/python/test_regnal.py, so agreement here carries that check across.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { loadTables, table } from "../../js/tables.mjs";
import { regnalYear, wholeReign } from "../../js/regnal.mjs";

await loadTables();
const root = fileURLToPath(new URL("../../", import.meta.url));
const python = `
import json, sys
sys.path.insert(0, "python")
from historical_dates import regnal
out = {}
for r in regnal.table("rulers"):
    out[r["id"]] = list(regnal.whole_reign(r["id"])[:2])
    pairs = [(n, None) for n in range(0, 72)]
    if regnal.double_series(r["id"]):
        pairs += [(n, m) for n in range(1, 60) for m in range(1, 62)]
    for n, m in pairs:
        try: v = list(regnal.regnal_year(r["id"], n, m)[:2])
        except regnal.NoSuchYear as e: v = str(e)
        out[f"{r['id']} {n} {m}"] = v
print(json.dumps(out))`;

test("every regnal year is the same in both languages", () => {
  const theirs = JSON.parse(execFileSync("python3", ["-c", python], { cwd: root, maxBuffer: 1e8 }));
  let compared = 0;
  for (const r of table("rulers")) {
    assert.deepEqual(wholeReign(r.id).slice(0, 2), theirs[r.id]);
    for (const key of Object.keys(theirs).filter(k => k.startsWith(`${r.id} `))) {
      const [, n, m] = key.split(" ");
      let ours;
      try { ours = regnalYear(r.id, Number(n), m === "None" ? null : Number(m)).slice(0, 2); }
      catch (e) { ours = e.message; }
      assert.deepEqual(ours, theirs[key], key);
      compared += 1;
    }
  }
  assert.ok(compared > 15000, String(compared));
});
