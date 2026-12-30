// Regnal years. The same program as python/historical_dates/regnal.py: see the notes there.
import { table } from "./tables.mjs";
import * as c from "./calendars.mjs";
import { style } from "./feasts.mjs";

export class NoSuchYear extends Error {}

export function bounds(calendar, text) {
  if (text.includes("/")) {
    const [one, other] = text.split("/");
    return [bounds(calendar, one)[0], bounds(calendar, other)[1]];
  }
  const parts = text.split("-").map(Number);
  const first = c.toJdn(calendar, parts[0], parts[1] ?? 1, parts[2] ?? 1);
  if (parts.length === 3) return [first, first];
  const month = parts.length === 2 ? parts[1] : 12;
  return [first, c.toJdn(calendar, parts[0], month, c.daysInMonth(calendar, parts[0], month))];
}

export const ascension = (calendar, year) => c.easter(calendar, year) + 39;

function anniversary(calendar, year, rule) {
  if (rule === "ascension") return ascension(calendar, year);
  return c.toJdn(calendar, year, ...rule.split("-").map(Number));
}

const known = new Map();
let knownFor;

// A Map of number to [first JDN, last JDN, row].
export function series(ruler, name = "main") {
  if (knownFor !== table("reigns")) { known.clear(); knownFor = table("reigns"); }
  const key = `${ruler} ${name}`;
  if (known.has(key)) return known.get(key);
  const years = new Map();
  for (const row of table("reigns")) {
    if (row.ruler !== ruler || row.series !== name) continue;
    const calendar = row.calendar;
    let number = Number(row.first_year);
    let start = bounds(calendar, row.begins)[0];
    const last = row.ends ? bounds(row.ends_calendar, row.ends)[1] : null;
    if (!row.anniversary) { years.set(number, [start, last, row]); continue; }
    let civil = c.fromJdn(calendar, start)[0];
    while (last === null || start <= last) {
      let following = anniversary(calendar, civil, row.anniversary);
      if (following <= start) following = anniversary(calendar, ++civil, row.anniversary);
      let end = row.shared_day ? following : following - 1;
      if (last !== null) end = Math.min(end, last);
      years.set(number, [start, end, row]);
      start = following; number += 1; civil += 1;
      if (last === null && number > 200) break;
    }
  }
  known.set(key, years);
  return years;
}

export const ruler = id => table("rulers").find(r => r.id === id);
export const doubleSeries = id => table("double_years").find(d => d.ruler === id) ?? null;

export function regnalYear(id, first, second = null) {
  const name = ruler(id).name;
  if (second === null) {
    const main = series(id);
    if (!main.has(first)) throw new NoSuchYear(whyNot(name, first, main));
    const [start, end, row] = main.get(first);
    return [start, end, [row]];
  }
  const pair = doubleSeries(id);
  if (!pair) throw new NoSuchYear(`${name} did not count two years at once`);
  const one = series(id, pair.first_series).get(first);
  const two = series(id, pair.second_series).get(second);
  if (one && two) {
    const start = Math.max(one[0], two[0]), end = Math.min(one[1], two[1]);
    if (start <= end) return [start, end, [one[2], two[2]]];
  }
  throw new NoSuchYear(`no day fell in both years, ${first} and ${second}, of ${name}`);
}

function whyNot(name, number, years) {
  if (!years.size) return `no regnal years are recorded for ${name}, only the dates of the reign`;
  const numbers = [...years.keys()].sort((a, b) => a - b);
  const lowest = numbers[0], highest = numbers.at(-1);
  if (numbers.length === 1) return `${name} had no year ${number}, only year ${lowest}`;
  if (lowest < number && number < highest) {
    const before = Math.max(...numbers.filter(n => n < number));
    const after = Math.min(...numbers.filter(n => n > number));
    return `${name} had no year ${number}: after year ${before} the next was ${after}`;
  }
  return `${name} had no year ${number}: the years run from ${lowest} to ${highest}`;
}

export function wholeReign(id) {
  const rows = table("reigns").filter(r => r.ruler === id && ["main", "reign"].includes(r.series));
  const first = Math.min(...rows.map(r => bounds(r.calendar, r.begins)[0]));
  if (rows.some(r => !r.ends)) return [first, null, rows];
  return [first, Math.max(...rows.map(r => bounds(r.ends_calendar, r.ends)[1])), rows];
}

export function yearsOn(jdn, place = "england") {
  return table("rulers").filter(r => r.place === place).flatMap(r => [...series(r.id)]
    .filter(([, [start, end]]) => start <= jdn && jdn <= end).map(([number]) => [r.id, number]));
}

const DOUBT = { verified: "", approximate: " (approximate)", disputed: " (disputed)", unverified: " (not checked)" };

/**
 * A day in the years of every ruler whose year held it, as a clerk would date by them: [{ ruler, said, open }], in the
 * order of the table of rulers. `said` is such as "17 August, 12 Edward III", the day being that of the calendar then
 * used in the ruler's country. `open`: the reign has no end in the tables, so that a day still to come is a supposition.
 */
export function reignsOn(jdn) {
  const holding = (id, name) => [...series(id, name)].filter(([, [start, end]]) => start <= jdn && jdn <= end);
  return table("rulers").flatMap(r => {
    const main = holding(r.id, "main");
    if (!main.length) return [];
    const pair = doubleSeries(r.id), second = pair ? holding(r.id, pair.second_series) : [];
    const [, month, day] = style(r.place).date(jdn);
    const years = [main, second].filter(list => list.length).map(list => list.map(([number]) => number).join(" or ")).join(" and ");
    const status = [...main, ...second].map(([, [, , row]]) => row.status).find(s => s !== "verified") ?? "verified";
    const name = (r.title || r.name).replace(/^the /, "");
    return [{ ruler: r.id, said: `${day} ${table("months").find(m => Number(m.month) === month).name}, ${years} ${name}${DOUBT[status]}`,
      open: main.some(([, [, , row]]) => !row.ends) }];
  });
}
