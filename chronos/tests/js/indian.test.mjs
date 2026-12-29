// The older calendars of India in JavaScript, against the same tables as tests/python/test_indian.py.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { load, writeIn } from "../../js/chronos.mjs";
import * as indian from "../../js/indian.mjs";
import { toJdn } from "../../js/calendars.mjs";

await load();
const book = JSON.parse(fs.readFileSync(new URL("../data/indian_years.json", import.meta.url), "utf8"));

test("the first day of Chaitra, 1516 to 1546", () => {
  assert.equal(book.years.length, 31);
  for (const row of book.years) {
    const day = toJdn("julian", ...row.chaitra_sukla_1.split("-").map(Number));
    const [saka, month, , tithi] = indian.fromJdn("indian", day);
    assert.deepEqual([saka, month, tithi], [row.kali_current - 3180, 1, 1], row.chaitra_sukla_1);
  }
});

test("the months added from 1134 to 1166", () => {
  const { first, last, months } = book.added_months, found = {};
  for (let day = toJdn("julian", first - 3102, 4, 20); day < toJdn("julian", last - 3101, 3, 1); day += 5) {
    const [saka, month, added] = indian.fromJdn("indian", day);
    if (added) found[saka + 3180] = month;
  }
  assert.deepEqual(found, months);
});

test("written the other way about", () => {
  assert.equal(writeIn("indian", toJdn("gregorian", 1776, 9, 12)), "adhika Bhādrapada krishṇa 15, Śaka 1698 expired");
  assert.equal(writeIn("kollam", toJdn("gregorian", 1848, 9, 2)), "19 Chingam 1024");
});
