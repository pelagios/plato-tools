// The converter: import { load, read } from this file.
//
//   await load();
//   read("the eve of St Bartholomew, 12 Edward III").readings[0].date_from   // "1338-08-23"
//
// README.md says what it can and cannot do.
import { loadTables, table } from "./tables.mjs";
import * as c from "./calendars.mjs";
import * as f from "./feasts.mjs";
import * as regnal from "./regnal.mjs";
import { read, find, longDate, oldYear, yearSpan } from "./reader.mjs";
import { formats, writeIn } from "./other.mjs";
import { VERSION } from "./version.mjs";

export { read, find, formats, writeIn };
export const reignsOn = regnal.reignsOn;

export async function load(where) { await loadTables(where); }

export const version = () => VERSION;

export const sources = () => table("sources").map(row => ({ ...row }));

// Rulers in order of time, each with the years a date can be given in. `called` is a name that
// means this ruler and no other, as "James I of Scotland"; `place` is a place from places().
export function rulers() {
  return table("rulers").map(row => {
    const pair = regnal.doubleSeries(row.id), called = row.title.replace(/^the /, "") || row.name;
    let years = [...regnal.series(row.id).keys()].map(n => ({ label: String(n), value: n }));
    const [start, end] = regnal.wholeReign(row.id);
    const imperial = regnal.series(row.id, "imperial");
    if (imperial.size && imperial.get([...imperial.keys()][0])[0] !== start) {     // two counts, so say which
      years = [["king", regnal.series(row.id)], ["emperor", imperial]].flatMap(([kind, count]) => [...count.keys()]
        .map(n => ({ label: `${n} as ${kind}`, value: `${n} as ${kind}, ${called}` })));
    }
    if (row.id === "philip-mary") years = doubles(row, pair);
    if (end === null) years = years.filter(y => regnal.series(row.id).get(y.value)[0] <= today());
    if (!years.length) years = [{ label: "The whole reign", value: `the reign of ${called}` }];
    return { id: row.id, name: row.name, called, place: row.place, years, start };
  }).sort((a, b) => a.start - b.start).map(({ start, ...ruler }) => ruler);
}

// The places whose change of calendar is known, and the ways a year was begun.
export const places = () => [...new Map(table("reforms").map(r => [r.place, r.name]))]
  .map(([id, name]) => ({ id, name: name[0].toUpperCase() + name.slice(1) })).sort((a, b) => a.name.localeCompare(b.name, "en"));

export const yearStyles = () => table("year_styles").map(r => ({ id: r.begins, name: r.name }));

const today = () => Math.floor(Date.now() / 86400000) + 2440588;

function doubles(row, pair) {
  const out = [];
  for (const [n, one] of regnal.series(row.id, pair.first_series)) {
    for (const [m, two] of regnal.series(row.id, pair.second_series)) {
      const start = Math.max(one[0], two[0]);
      if (start <= Math.min(one[1], two[1])) out.push({ label: `${n} & ${m}`, value: `${n} & ${m} ${row.name}`, start });
    }
  }
  return out.sort((a, b) => a.start - b.start).map(({ label, value }) => ({ label, value }));
}

// Feasts in order of their names.
export function feasts() {
  const plain = name => name.replace(/^(the |SS |St )+/, "").replace(/^(the |SS |St )+/, "");
  const seen = new Set();
  return table("feasts").filter(r => !seen.has(r.name) && seen.add(r.name))
    .map(r => ({ id: r.id, name: r.name[0].toUpperCase() + r.name.slice(1), key: plain(r.name) }))
    .sort((a, b) => a.key.localeCompare(b.key, "en")).map(({ id, name }) => ({ id, name }));
}

// Every day of a year, Old Style or New. 1752 is shown as England lived it, without the lost days.
export function yearCalendar(calendar, year) {
  const kept = f.style(year === 1752 ? "england" : calendar);
  const marked = f.feastsIn(year, kept), months = [];
  for (let month = 1; month <= 12; month++) {
    const name = table("months").find(r => Number(r.month) === month).name, days = [];
    const length = c.daysInMonth(kept.calendar(year, month, 1), year, month);
    for (let day = 1; day <= length; day++) {
      let jdn;
      try { jdn = kept.jdn(year, month, day); } catch { continue; }
      days.push({ day, weekday: c.WEEKDAYS[c.weekday(jdn)], feasts: marked.get(jdn) ?? [] });
    }
    months.push({ name, days });
  }
  return { months, regnal: regnalYears(kept, year), easter: c.iso(kept.calendar(year, 3, 21), kept.easter(year)) };
}

// How a place began a year, as rows of data/year_begins.csv. None if it is not recorded.
const beginnings = (place, year) => table("year_begins").filter(r => r.place === place
  && Number(r.used_from || -9999) <= year && year <= Number(r.used_until || 9999));

// The calendar of a place in a year, if the place then used the calendar shown; otherwise that calendar alone.
// Only the place's own calendar knows that 1751 ended early in England, and that 1752 lost eleven days.
function calendarOf(place, calendar, year) {
  const own = f.style(place);
  return own.calendarOn(own.onOrAfter(year, 1, 1)) === calendar ? own : f.style(calendar);
}

// A year as it was begun then: every month that it touches, with the days before and after it marked `outside`.
// Without `begins` it is begun as was usual in the place.
export function historicYear(calendar, year, begins = "", place = "england") {
  const kept = calendarOf(place, calendar, year), usedThere = kept.place === place, rows = usedThere ? beginnings(place, year) : [];
  const customs = [...new Set(rows.map(r => r.begins))];
  const chosen = begins || customs[0] || "01-01";
  const [first, last] = yearSpan(chosen, year, kept), months = [], easters = [], shown = new Map();
  let [y, m] = kept.date(first);
  const [lastYear, lastMonth] = kept.date(last);
  for (; y < lastYear || (y === lastYear && m <= lastMonth); m === 12 ? (y++, m = 1) : m++) {
    if (!shown.has(y)) {
      shown.set(y, f.feastsIn(y, kept));
      const easter = kept.easter(y);
      if (easter >= first && easter <= last) easters.push(c.iso(kept.calendar(y, 3, 21), easter));
    }
    const days = [];
    for (let day = 1; day <= 31; day++) {
      let jdn;
      try { jdn = kept.jdn(y, m, day); } catch { continue; }
      const outside = jdn < first ? "before" : jdn > last ? "after" : "";
      days.push({ day, weekday: c.WEEKDAYS[c.weekday(jdn)], feasts: outside ? [] : shown.get(y).get(jdn) ?? [], ...(outside && { outside }) });
    }
    months.push({ name: table("months").find(r => Number(r.month) === m).name, year: y, label: y > year ? oldYear(y) : String(y), days });
  }
  const plainYear = chosen === "01-01";
  return { begins: chosen, customs, recorded: rows.length > 0, usedThere, place: f.style(place).name,
    note: rows.find(r => r.begins === chosen)?.note ?? "", months, easters, first: longDate(kept, first), last: longDate(kept, last),
    regnal: regnalYears(kept, year, first, last, plainYear, place) };
}

// The year to open in the calendar so that a day (YYYY-MM-DD, in the calendar shown) is in it.
export function yearHolding(calendar, date, place = "england") {
  const [y, m, d] = date.split("-").map(Number);
  for (const year of [y, y - 1, y + 1]) {
    const kept = calendarOf(place, calendar, year), begins = kept.place === place ? beginnings(place, year)[0]?.begins : null;
    let jdn;
    try { jdn = kept.jdn(y, m, d); } catch { continue; }
    const [first, last] = yearSpan(begins ?? "01-01", year, kept);
    if (jdn >= first && jdn <= last) return { year };
  }
  return { year: y, begins: "01-01" };
}

function regnalYears(kept, year, first = kept.jdn(year, 1, 1), last = kept.jdn(year, 12, 31), short = true, place = "england") {
  const found = [];
  const say = jdn => { const words = longDate(kept, jdn); return short ? words.split(" ").slice(0, 2).join(" ") : words; };
  for (const row of table("rulers").filter(r => r.place === place)) {
    const own = [...regnal.series(row.id)];
    const spans = own.length ? own.map(([n, [a, b]]) => [`${n} ${row.name}`, a, b])
      : [[row.name, ...regnal.wholeReign(row.id).slice(0, 2)]];
    for (const [label, a, b] of spans) {
      if (a > last || b < first) continue;
      const ends = [a > first ? `from ${say(a)}` : "", b < last ? `${a > first ? "to" : "until"} ${say(b)}` : ""];
      found.push([a, `${label}${ends.some(Boolean) ? ", " : ""}${ends.filter(Boolean).join(" ")}`]);
    }
  }
  return found.sort((x, y) => x[0] - y[0]).map(([, text]) => text);
}
