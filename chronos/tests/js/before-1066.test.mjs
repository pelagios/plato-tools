// Reigns before 1066, against Wallis, p. 74.
import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import { load, read } from "../../js/chronos.mjs";

await load();

test("the first and last day of each reign before 1066", () => {
  const lines = fs.readFileSync(new URL("../data/wallis_before_1066.csv", import.meta.url), "utf8").trim().split("\n").slice(1);
  assert.equal(lines.length, 22);
  for (const line of lines) {
    const cells = line.split(","), wording = cells[2], [earliest, latest] = cells.slice(-2);
    assert.ok(read(wording).readings.some(r => r.date_from === earliest && r.date_to === latest), wording);
  }
});
