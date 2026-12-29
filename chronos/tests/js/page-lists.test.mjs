// The lists that the page offers: everything in them must be understood by the reader.
import test from "node:test";
import assert from "node:assert/strict";
import { load, read, rulers, feasts, yearCalendar, historicYear, yearHolding, sources, version } from "../../js/chronos.mjs";
import { feastDay, style } from "../../js/feasts.mjs";
import { table } from "../../js/tables.mjs";

await load();

test("every ruler and year in the list is read back as one reading", () => {
  let count = 0;
  for (const ruler of rulers()) {
    assert.ok(ruler.years.length, ruler.name);
    for (const { value } of ruler.years) {
      const words = typeof value === "number" ? `${value} ${ruler.called}` : value;
      const result = read(words);
      // The records of David II numbered his years differently after 1357: Nicolas, p. 337.
      const late = ruler.id === "scotland-davidii" && value >= 28 && value <= 41;
      assert.equal(result.readings.length, late ? 2 : 1, `${words}: ${result.refusal}`);
      for (const { explanation } of result.readings) assert.ok(explanation.includes(ruler.name), `${words}: ${explanation}`);
      count += 1;
    }
  }
  assert.ok(count > 900);
});

test("every feast in the list is read back, alone and with the words before it", () => {
  for (const { id, name } of feasts()) {
    const row = table("feasts").find(r => r.id === id);
    const year = Number(row.used_from) > 1500 ? Math.max(1700, Number(row.used_from)) : 1338;
    // The eve of 1 January 1339 is the eve that fell in 1338, so the next year's feast counts too.
    const day = [year, year + 1].map(y => feastDay(row, y, style("england")));
    for (const [near, days] of [["", 0], ["the eve of ", -1], ["the morrow of ", 1], ["the octave of ", 7]]) {
      const words = `${near}${name}, ${year}`;
      const result = read(words, { place: "england", year_begins: "" });
      assert.ok(result.readings.some(r => day.includes(r.jdn_from - days)),
        `${words}: ${result.refusal ?? result.readings.map(r => r.explanation).join(" / ")}`);
    }
  }
});

test("a year of 1338, against the calendar of Wallis", () => {
  const year = yearCalendar("julian", 1338);
  assert.equal(year.easter, "1338-04-12");                 // Wallis, p. 31
  assert.deepEqual(year.regnal, ["11 Edward III, until 24 January", "12 Edward III, from 25 January"]);
  assert.deepEqual(year.months.map(m => m.days.length), [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]);
  assert.equal(year.months[3].days[11].weekday, "Sunday");
  assert.ok(year.months[3].days[11].feasts.includes("Easter Day"));
});

test("1752 is shown without its lost days", () => {
  const september = yearCalendar("julian", 1752).months[8].days;
  assert.deepEqual(september.map(d => d.day).slice(0, 4), [1, 2, 14, 15]);
  assert.equal(september.length, 19);
  assert.equal(september[2].weekday, "Thursday");
});

test("sources and version", () => {
  assert.ok(sources().length > 10 && sources().every(s => s.title && /^https:/.test(s.url)));
  assert.match(version(), /^[0-9a-f]{10}$/);
});

// Bond, Handy-Book, p. 91: the English year began on 25 March from 1155 to 1751, and ended early in 1751.
const shape = year => year.months.map(m => [m.name, m.year, m.days.filter(d => !d.outside).length]);
const inside = year => year.months.flatMap(m => m.days.filter(d => !d.outside).map(d => `${m.year} ${m.name} ${d.day}`));

test("the year 1539 runs from 25 March to 24 March", () => {
  const year = historicYear("julian", 1539);
  assert.equal(year.begins, "03-25");
  assert.deepEqual(shape(year)[0], ["March", 1539, 7]);
  assert.deepEqual(shape(year).at(-1), ["March", 1540, 24]);
  assert.equal(year.months.length, 13);
  assert.equal(inside(year)[0], "1539 March 25");
  assert.equal(inside(year).at(-1), "1540 March 24");
  assert.equal(inside(year).length, 366);                  // 29 February 1540 falls in it
  assert.deepEqual(year.easters, ["1539-04-06"]);          // Wallis's table of Easter
});

test("years that began on 1 January, ended early, or had two customs", () => {
  for (const [calendar, number, first, last, days] of [
    ["julian", 1100, "1100 January 1", "1100 December 31", 366], ["julian", 1751, "1751 March 25", "1751 December 31", 282],
    ["julian", 1752, "1752 January 1", "1752 December 31", 355], ["gregorian", 1539, "1539 January 1", "1539 December 31", 365],
    ["julian", 1750, "1750 March 25", "1751 March 24", 365], ["julian", 1050, "1049 December 25", "1050 December 24", 365]]) {
    const all = inside(historicYear(calendar, number));
    assert.deepEqual([all[0], all.at(-1), all.length], [first, last, days], `${calendar} ${number}`);
  }
  assert.deepEqual(historicYear("julian", 1050).customs, ["12-25", "03-25"]);
  assert.equal(inside(historicYear("julian", 1539, "01-01"))[0], "1539 January 1");
});

test("the regnal years of a year begun in March", () => {
  // Wallis, p. 31: 13 Edward III began on 25 January 1338/9.
  assert.deepEqual(historicYear("julian", 1338).regnal, ["12 Edward III, until 24 January 1338/9", "13 Edward III, from 25 January 1338/9"]);
});

test("the year to open for a day", () => {
  assert.deepEqual(yearHolding("julian", "1540-02-10"), { year: 1539 });
  assert.deepEqual(yearHolding("julian", "1539-09-10"), { year: 1539 });
  assert.deepEqual(yearHolding("gregorian", "1540-02-10"), { year: 1540 });
  assert.deepEqual(yearHolding("julian", "1155-02-10"), { year: 1155, begins: "01-01" });   // between the two customs
});

test("the year in other places", () => {
  // Ginzel: Venice began the year on 1 March until 1797; Florence on 25 March until 1749. Bond, p. 91: Scotland from 1600 on 1 January.
  const ends = (...asked) => { const all = inside(historicYear(...asked)); return [all[0], all.at(-1)]; };
  assert.deepEqual(ends("julian", 1450, "", "venice"), ["1450 March 1", "1451 February 28"]);
  assert.deepEqual(ends("gregorian", 1700, "", "florence"), ["1700 March 25", "1701 March 24"]);
  assert.deepEqual(ends("julian", 1600, "", "scotland"), ["1600 January 1", "1600 December 31"]);
  assert.deepEqual(ends("julian", 1599, "", "scotland"), ["1599 March 25", "1599 December 31"]);
  assert.deepEqual(historicYear("julian", 1399, "", "scotland").regnal.map(r => r.split(",")[0]), ["9 Robert III", "10 Robert III"]);
  // Grotefend: in France 9 December 1582 was followed by 20 December.
  const december = historicYear("julian", 1582, "", "france").months.at(-1).days.map(d => d.day);
  assert.ok(december.includes(9) && !december.includes(10));
  // France did not use the Old Style in 1700.
  assert.equal(historicYear("julian", 1700, "", "france").usedThere, false);
  assert.deepEqual(yearHolding("gregorian", "1701-02-10", "florence"), { year: 1700 });
});
