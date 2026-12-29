// Feasts and the rules that place them. The same program as python/historical_dates/feasts.py.
import { table } from "./tables.mjs";
import * as c from "./calendars.mjs";

const mod = (a, n) => ((a % n) + n) % n;
const cmp = (a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
export const DAYS = c.WEEKDAYS.map(d => d.toLowerCase());

const ymd = text => text.split("-").map(Number);
function say(kind, date) {
  const name = table("months").find(r => Number(r.month) === date[1]).name;
  return `${c.WEEKDAYS[c.weekday(c.toJdn(kind, ...date))]} ${date[2]} ${name}`;
}

export class Style {
  constructor(name, fair = false, calendar = null) {
    this.place = name;
    this.fair = fair;
    const rows = table("reforms").filter(r => r.place === name);
    this.name = rows.length ? rows[0].name : name;
    this.moved = rows.length ? Number(rows[0].fairs || 0) : 0;
    const changes = calendar || c.CALENDARS.includes(name) ? [] : rows;
    this.parts = [];                       // [calendar, first day, last day]
    let first = null;
    for (const row of changes) {
      this.parts.push([row.old, first, ymd(row.last_old)]);
      first = ymd(row.first_new);
    }
    this.parts.push([calendar || (changes.length ? changes.at(-1).new : name), first, null]);
    this.ends = this.parts.filter(p => p[2]).map(([kind, , last]) => c.toJdn(kind, ...last));
  }
  calendar(year, month, day) {
    const date = [year, month, day];
    let before = null;
    for (const [kind, first, last] of this.parts) {
      if (first && cmp(date, first) < 0) {
        throw new c.ImpossibleDate(`there was no such day: ${say(...before)} ${before[1][0]} was followed by `
          + say(kind, first) + (first[0] !== before[1][0] ? ` ${first[0]}` : ""));
      }
      if (!last || cmp(date, last) <= 0) return kind;
      before = [kind, last];
    }
    throw new Error("the last calendar of a place has no end");
  }
  jdn(year, month, day) { return c.toJdn(this.calendar(year, month, day), year, month, day); }
  onOrAfter(year, month, day) {
    try { return this.jdn(year, month, day); } catch (error) {
      if (!(error instanceof c.ImpossibleDate)) throw error;
      return Math.min(...this.parts.filter(p => p[1] && cmp(p[1], [year, month, day]) >= 0)
        .map(([kind, first]) => c.toJdn(kind, ...first)));
    }
  }
  fixed(year, month, day) {
    if (!this.fair || !this.moved || !this.ends.length || cmp([year, month, day], this.parts[0][2]) <= 0) {
      return this.jdn(year, month, day);
    }
    if (cmp([year, month, day], this.parts[1][1]) < 0) return c.toJdn("julian", year, month, day);
    return this.jdn(year, month, day) + this.moved;
  }
  calendarOn(jdn) { return this.parts[this.ends.filter(end => jdn > end).length][0]; }
  date(jdn) { return c.fromJdn(this.calendarOn(jdn), jdn); }
  easter(year) {
    const row = table("easters").find(r => r.place === this.place && Number(r.year) === year);
    if (row) return this.jdn(year, ...ymd(row.easter));
    const kind = this.calendar(year, 3, 21);
    return c.easter(kind === "swedish" ? "julian" : kind, year);
  }
}

export const style = (name, fair = false, calendar = null) => new Style(name, fair, calendar);

export function place(rule, year, kept) {
  const words = rule.split(" ");
  if (words[0].startsWith("easter")) return kept.easter(year) + Number(words[0].slice(6) || 0);
  if (DAYS.includes(words[0])) {
    const [month, day] = words[2].split("-").map(Number);
    const base = kept.jdn(year, month, day), wanted = DAYS.indexOf(words[0]);
    if (words[1] === "nearest") return base - 3 + mod(wanted - (base - 3), 7);
    return base + 1 + mod(wanted - base - 1, 7) + 7 * ((words[3] ? Number(words[3]) : 1) - 1);
  }
  let [month, day] = words[0].split("-").map(Number);
  if (words[1] === "leap" && c.isLeap(kept.calendar(year, 2, 1), year)) [month, day] = words[2].split("-").map(Number);
  const base = kept.fixed(year, month, day) + (words.includes("longer-by-easter") ? easterDays(year, kept) : 0);
  return words.at(-1) === "not-sunday" && c.weekday(base) === 6 ? base + 1 : base;
}

// How many days, from Good Friday to Easter Tuesday, fell in the Easter term of the Act of 1830.
function easterDays(year, kept) {
  const easter = kept.easter(year), first = kept.jdn(year, 4, 15), last = kept.jdn(year, 5, 8);
  return [-2, -1, 1, 2].filter(n => first <= easter + n && easter + n <= last).length;
}

export function feastDay(row, year, kept) {
  if (row.used_from && year < Number(row.used_from)) return null;
  if (row.used_until && year > Number(row.used_until)) return null;
  return place(row.rule, year, kept);
}

export function feastsIn(year, kept) {
  const days = new Map();
  for (const row of table("feasts")) {
    let jdn;
    try { jdn = feastDay(row, year, kept); } catch (error) {
      if (error instanceof c.ImpossibleDate) continue;     // it fell among the days lost in 1752
      throw error;
    }
    if (jdn === null) continue;
    if (!days.has(jdn)) days.set(jdn, []);
    if (!days.get(jdn).includes(row.name)) days.get(jdn).push(row.name);
  }
  return days;
}
