// The other calendars in JavaScript, against the same outside dates as the Python tests.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { load, read, find, formats, writeIn, reignsOn, places, yearStyles } from "../../js/chronos.mjs";
import * as other from "../../js/other.mjs";
import { toJdn, WEEKDAYS, weekday } from "../../js/calendars.mjs";

await load();
const data = name => JSON.parse(fs.readFileSync(new URL(`../data/${name}.json`, import.meta.url), "utf8"));
const FROM_NISAN = [0, 8, 9, 10, 11, 12, 13, 1, 2, 3, 4, 5, 6, 7];

test("the dates of Calendrical Calculations", () => {
  for (const row of data("calendar_dates").dates) {
    assert.equal(WEEKDAYS[weekday(row.jdn)], row.weekday);
    const [y, m, d] = row.hebrew;
    const wanted = { coptic: row.coptic, ethiopic: row.ethiopic, islamic: row.islamic, hebrew: [y, FROM_NISAN[m], d],
      persian: row.persian_astronomical, "persian-2820": row.persian_2820 };
    for (const [id, date] of Object.entries(wanted)) {
      const valid = other.calendarRow(id);
      if (date[0] < Number(valid.valid_from) || date[0] > Number(valid.valid_to)) continue;
      assert.deepEqual(other.fromJdn(id, row.jdn), date, id);
      assert.equal(other.toJdn(id, ...date), row.jdn, id);
    }
  }
});

test("the other outside dates, and days that never were", () => {
  const { dates, impossible } = data("other_dates");
  for (const row of dates) {
    assert.equal(other.toJdn(row.calendar, ...row.date), toJdn("gregorian", ...row.gregorian.split("-").map(Number)));
  }
  for (const row of impossible) assert.throws(() => other.toJdn(row.calendar, ...row.date), /./, JSON.stringify(row));
});

test("every form can write a day, and what it writes in another calendar is read back", () => {
  const jdn = toJdn("gregorian", 1799, 11, 9);
  assert.equal(writeIn("republican", jdn), "18 Brumaire an VIII");
  for (const { id, name } of formats()) {
    assert.ok(name);
    const said = writeIn(id, jdn);
    if (said && other.calendarRow(id)) assert.ok(read(said).readings.some(r => r.jdn_from === jdn), `${id}: ${said}`);
  }
});

test("a day in the years of the rulers of its time, each of which is read back as that day", () => {
  assert.equal(writeIn("regnal", toJdn("gregorian", 2027, 1, 1)), "1 January, 5 Charles III");
  assert.match(writeIn("regnal", toJdn("julian", 1338, 8, 17)), /^17 August, 12 Edward III; 17 August, 4 Pope Benedict XII; .*17 August, 38 Charles I of Hungary \(approximate\)/);
  assert.match(writeIn("regnal", toJdn("julian", 1286, 11, 20)), /^20 November, 14 or 15 Edward I;/, "his years changed at noon");
  assert.match(writeIn("regnal", toJdn("julian", 1605, 1, 1)), /^1 January, 2 and 38 James I; 11 January, 13 Pope Clement VIII/, "each day by the calendar of its country");
  assert.equal(writeIn("regnal", toJdn("julian", 500, 1, 1)), null);
  assert.deepEqual(reignsOn(toJdn("gregorian", 2027, 1, 1)).map(r => r.open), [true]);
  assert.deepEqual(reignsOn(toJdn("gregorian", 1999, 1, 1)).map(r => r.open), [false]);
  let read_ = 0;
  for (let jdn = toJdn("julian", 1067, 1, 1); jdn < toJdn("gregorian", 2027, 1, 2); jdn += 1409) for (const { said } of reignsOn(jdn)) {
    if (said.includes(" or ")) continue;
    read_++;
    assert.ok(read(said.replace(/ \(.*/, "")).readings.some(r => r.jdn_from === jdn), `${jdn}: ${said}`);
  }
  assert.ok(read_ > 900, `only ${read_} read`);
});

test("dates in a sentence, places and year styles", () => {
  const text = "Inquisition taken on Monday after St Edmund the King, 20 Edward I (1291).";
  const [[start, end, result]] = find(text).map(f => [f.start, f.end, f.result]);
  assert.equal(text.slice(start, end).startsWith("Monday"), true);
  assert.equal(result.readings[0].date_from, "1291-11-26");
  assert.ok(places().length > 30 && yearStyles().length >= 7);
});

// Bond, Handy-Book, p. 91. The same cases as tests/python/test_assumptions.py.
test("an assumption is stated only where it makes a difference", () => {
  for (const words of ["18 Sep 1066", "14 October 1066", "1 May 1000", "18 September 1300"]) {
    const { readings } = read(words);
    assert.equal(readings.length, 1, words);
    assert.deepEqual([readings[0].assumptions, readings[0].status], [[], "verified"], words);
  }
  for (const { assumptions } of read("10 January 1066").readings) assert.doesNotMatch(assumptions.join(" "), /1 January/);
  assert.match(read("10 February 1565", { place: "france" }).readings[0].assumptions[0], /Parliament of Paris/);
  assert.deepEqual(read("10 June 1565", { place: "france" }).readings[0].assumptions, []);
  assert.deepEqual(read("26 December 1050").readings.map(r => r.date_from).sort(), ["1049-12-26", "1050-12-26"]);
});

test("dates worked out by other people's programs", () => {
  const { dates } = data("outside_dates");
  assert.ok(dates.length >= 400);
  for (const { calendar, gregorian, date } of dates) {
    const jdn = toJdn("gregorian", ...gregorian.split("-").map(Number));
    assert.deepEqual(other.fromJdn(calendar, jdn), date, `${calendar} ${gregorian}`);
    assert.equal(other.toJdn(calendar, ...date), jdn, `${calendar} ${gregorian}`);
  }
});
