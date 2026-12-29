// The fixed points in tests/calendars.json, run through the JavaScript calendars.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { loadTables } from "../../js/tables.mjs";
import * as c from "../../js/calendars.mjs";

await loadTables();
const points = JSON.parse(fs.readFileSync(new URL("../calendars.json", import.meta.url), "utf8"));

for (const p of points.days) {
  test(`${p.calendar} ${p.date}`, () => {
    const jdn = c.toJdn(p.calendar, ...p.date.split("-").map(Number));
    if ("jdn" in p) assert.equal(jdn, p.jdn);
    if (p.weekday) assert.equal(c.WEEKDAYS[c.weekday(jdn)], p.weekday);
    if (p.same_day_as) assert.equal(c.iso(p.same_day_as[0], jdn), p.same_day_as[1]);
  });
}

for (const [calendar, ...date] of points.impossible) {
  test(`${calendar} ${date.join("-")} is refused`, () => {
    assert.throws(() => c.toJdn(calendar, ...date), c.ImpossibleDate);
  });
}
