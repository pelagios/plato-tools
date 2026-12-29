// Compare the other calendars with those of ICU, the Unicode Consortium's library, which comes with Node.
//
//     node tools/compare_icu.mjs           about 60,000 days in each calendar, evenly spread
//     node tools/compare_icu.mjs dates     print the dates from ICU that are kept in tests/data/outside_dates.json
//
// ICU was written by other people, so this is a second opinion. Every difference is explained:
// - Hebrew: ICU begins 18 of the years from 3000 to 5900 a day late. The rules worked out by hand,
//   and the library pyluach, both agree with us.
// - Persian: from 1503 ICU replaces the 33-year rule in some years by a table of equinoxes. It does
//   not know the 2820-year rule at all, so that is not compared here.
// - Thai: ICU begins every year on 1 January. Before 1941 the year began on 1 April.
import { loadTables } from "../js/tables.mjs";
import * as other from "../js/other.mjs";
import * as c from "../js/calendars.mjs";

await loadTables();
const THEIRS = { islamic: "islamic-civil", "islamic-thursday": "islamic-tbla", hebrew: "hebrew", coptic: "coptic",
  ethiopic: "ethiopic", persian: "persian", thai: "buddhist", minguo: "roc", saka: "indian" };
const HEBREW_LATE = [3036, 3134, 3381, 3459, 3628, 3706, 3953, 4051, 4298, 4545, 4643, 4890, 4968, 5137, 5215, 5462, 5560, 5807];
const MONTHS = ["Tishri", "Heshvan", "Kislev", "Tevet", "Shevat", "Adar", "Nisan", "Iyar", "Sivan", "Tamuz", "Av", "Elul"];
const explained = {
  // The year before runs a day over, and so may the months that follow until the lengths come right again.
  hebrew: ([y]) => HEBREW_LATE.includes(y) || HEBREW_LATE.includes(y + 1),
  persian: ([y, , d]) => y === 1503 || y === 1602 || (y === 1502 || y === 1601) && d === 30,
  thai: ([y, m]) => y < 2483 && m <= 3,
};

function asker(id) {
  const format = new Intl.DateTimeFormat(`en-u-nu-latn-ca-${THEIRS[id]}`,
    { timeZone: "UTC", year: "numeric", month: id === "hebrew" ? "long" : "numeric", day: "numeric" });
  return jdn => {
    const p = Object.fromEntries(format.formatToParts(new Date((jdn - 2440588) * 864e5)).map(x => [x.type, x.value]));
    const year = Number(p.year ?? p.relatedYear);
    if (id !== "hebrew") return [year, Number(p.month), Number(p.day)];
    // Our months run from Tishri, and Nisan is the eighth in every year: Adar I is 6 and Adar II is 7.
    const month = p.month === "Adar I" ? 6 : p.month === "Adar II" ? 7 : MONTHS.indexOf(p.month) + 1;
    return [year, month + (month > 6 && p.month !== "Adar II" ? 1 : 0), Number(p.day)];
  };
}

let unexplained = 0;
const kept = [];
for (const id of Object.keys(THEIRS)) {
  const row = other.calendarRow(id), ask = asker(id);
  const first = other.yearStart(id, Number(row.valid_from)), last = other.yearEnd(id, Number(row.valid_to));
  const step = Math.max(1, Math.floor((last - first) / 60000)), years = new Set();
  let asked = 0, differ = 0;
  for (let jdn = first; jdn <= last; jdn += step) {
    const theirs = ask(jdn), ours = other.fromJdn(id, jdn);
    asked += 1;
    if (String(theirs) === String(ours)) continue;
    differ += 1; years.add(ours[0]);
    if (!explained[id]?.(ours)) { unexplained += 1; if (unexplained < 10) console.error(id, jdn, ours, theirs); }
  }
  if (process.argv[2] !== "dates") console.log(`${id}: ${asked} days compared, ${differ} differ, in ${years.size} years`);
  // The fixed dates: ICU's own first and last days of 14 years, and 12 days between.
  const inYear = [], start = Math.max(first, id === "thai" ? c.toJdn("gregorian", 1941, 1, 1) : 0);
  const end = id === "persian" ? other.yearEnd(id, 1500) : last;
  for (let i = 0; i < 14; i++) {
    let jdn = start + Math.floor((end - start - 800) * i / 13);
    while (ask(jdn)[0] === ask(jdn + 1)[0]) jdn += 1;
    inYear.push(jdn, jdn + 1);
  }
  for (let i = 1; i <= 12; i++) inYear.push(start + Math.floor((end - start) * i / 13));
  for (const jdn of inYear) if (!explained[id]?.(ask(jdn)))
    kept.push({ calendar: id, gregorian: c.iso("gregorian", jdn), date: ask(jdn), source: `ICU ${process.versions.icu}` });
}
if (process.argv[2] === "dates") console.log(JSON.stringify(kept));
else console.log(`${unexplained} differences without an explanation`);
process.exitCode = unexplained ? 1 : 0;
