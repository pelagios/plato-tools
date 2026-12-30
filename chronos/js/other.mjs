// Calendars other than the Julian and Gregorian: the days of their years, and dates in them.
// The same program as python/historical_dates/other.py: see the notes there.
import { table } from "./tables.mjs";
import * as c from "./calendars.mjs";
import * as east from "./east.mjs";
import * as indian from "./indian.mjs";
import { reignsOn } from "./regnal.mjs";

const div = (a, b) => Math.floor(a / b);
const mod = (a, b) => a - b * Math.floor(a / b);
const numbers = text => { const minus = text.startsWith("-"), [y, m, d] = text.replace(/^-/, "").split("-").map(Number); return [minus ? -y : y, m, d]; };
const gregorian = text => c.toJdn("gregorian", ...numbers(text));

let cache = new Map(), cacheFor = null;
function once(key, make) {
  if (cacheFor !== table("calendars")) { cache = new Map(); cacheFor = table("calendars"); }
  if (!cache.has(key)) cache.set(key, make());
  return cache.get(key);
}

export const calendarRow = id => table("calendars").find(r => r.id === id);
const monthRows = id => once(`months ${id}`, () => table("months").filter(r => r.calendar === calendarRow(id).months_of));
const epochOf = text => once(`epoch ${text}`, () => { const [calendar, date] = text.split(" "); return c.toJdn(calendar, ...numbers(date)); });

function hebrewDays(year) {
  const months = div(235 * year - 234, 19), parts = 12084 + 13753 * months;
  const day = 29 * months + div(parts, 25920);
  return mod(3 * (day + 1), 7) < 3 ? day + 1 : day;
}

function hebrewStart(epoch, year) {
  const [before, now, after] = [year - 1, year, year + 1].map(hebrewDays);
  return epoch + now + (after - now === 356 ? 2 : now - before === 382 ? 1 : 0);
}

export function yearStart(id, year) {
  const row = calendarRow(id), [rule, detail] = row.rule.split(" ");
  if (rule === "table") {
    const start = table("year_starts").find(r => r.calendar === id && Number(r.year) === year);
    if (!start) {
      const years = table("year_starts").filter(r => r.calendar === id).map(r => Number(r.year)).sort((a, b) => a - b);
      throw new c.ImpossibleDate(`the ${row.name} calendar was used only in the years ${years[0]} to ${years.at(-2)} and in ${years.at(-1)}`);
    }
    return gregorian(start.begins);
  }
  if (rule === "offset") return c.toJdn("gregorian", year + Number(detail), 1, 1);
  if (rule === "thai") return c.toJdn("gregorian", year - 543, year >= 2484 ? 1 : 4, 1);
  if (rule === "saka") return c.toJdn("gregorian", year + 78, 3, c.isLeap("gregorian", year + 78) ? 21 : 22);
  const epoch = epochOf(row.epoch);
  if (rule === "islamic") return epoch + 354 * (year - 1) + div(11 * year + 3, 30);
  if (rule === "coptic") return epoch + 365 * (year - 1) + div(year, 4);
  if (rule === "persian33") return epoch + 365 * (year - 1) + div(8 * year - 12, 33);
  if (rule === "persian2820") {
    const cycle = div(year - 474, 2820), rest = mod(year - 474, 2820) + 474;
    return epoch + 1029983 * cycle + 365 * (rest - 1) + div(31 * rest - 5, 128);
  }
  if (rule === "hebrew") return hebrewStart(epoch, year);
  throw new Error(`unknown rule: ${rule}`);
}

export function yearEnd(id, year) {
  const start = table("year_starts").find(r => r.calendar === id && Number(r.year) === year && r.ends);
  return start ? gregorian(start.ends) : yearStart(id, year + 1) - 1;
}

// [[month number, first JDN, last JDN]] in the order they came.
export function yearMonths(id, year) {
  return once(`year ${id} ${year}`, () => {
    const row = calendarRow(id), out = [];
    let first = yearStart(id, year);
    const last = yearEnd(id, year);
    if (row.months_of === "gregorian") {
      while (first <= last) {
        const [y, month] = c.fromJdn("gregorian", first);
        out.push([month, first, first + c.daysInMonth("gregorian", y, month) - 1]);
        first = out.at(-1)[2] + 1;
      }
      return out;
    }
    const rows = monthRows(id), length = last - first + 1, hebrew = row.rule === "hebrew";
    const leap = length > rows.reduce((sum, r) => sum + Number(r.days), 0) + (hebrew ? 5 : 0);
    for (const month of rows) {
      const number = Number(month.month);
      let days = Number(month[leap ? "days_leap" : "days"]);
      if (hebrew && number === 2 && length % 10 === 5) days++;
      if (hebrew && number === 3 && length % 10 === 3) days--;
      if (days && first <= last) { out.push([number, first, Math.min(first + days - 1, last)]); first += days; }
    }
    return out;
  });
}

function checkYear(row, year) {
  if (year < Number(row.valid_from) || year > Number(row.valid_to)) {
    throw new c.ImpossibleDate(`the ${row.name} calendar is offered here for the years ${row.valid_from} to ${row.valid_to}`);
  }
}

export function toJdn(id, year, month, day) {
  const row = calendarRow(id);
  checkYear(row, year);
  const found = yearMonths(id, year).find(m => m[0] === month);
  if (!found) throw new c.ImpossibleDate(`year ${year} had no month ${monthName(id, year, month)} in the ${row.name} calendar`);
  const length = found[2] - found[1] + 1;
  if (!(day >= 1 && day <= length)) {
    throw new c.ImpossibleDate(`${monthName(id, year, month)} ${year} had ${length} days in the ${row.name} calendar`);
  }
  return found[1] + day - 1;
}

export function fromJdn(id, jdn) {
  const row = calendarRow(id);
  let low = Number(row.valid_from), high = Number(row.valid_to), years;
  if (row.rule === "table") {
    years = table("year_starts").filter(r => r.calendar === id).map(r => Number(r.year));
  } else {
    if (jdn < yearStart(id, low) || jdn > yearEnd(id, high)) return null;
    while (low < high) {
      const middle = div(low + high + 1, 2);
      if (yearStart(id, middle) <= jdn) low = middle; else high = middle - 1;
    }
    years = [low];
  }
  for (const year of years) {
    if (yearStart(id, year) > jdn || jdn > yearEnd(id, year)) continue;
    const month = yearMonths(id, year).find(([, first, last]) => first <= jdn && jdn <= last);
    if (month) return [year, month[0], jdn - month[1] + 1];
  }
  return null;
}

export function monthName(id, year, month) {
  const { name } = monthRows(id).find(r => Number(r.month) === month);
  return name === "Adar" && yearMonths(id, year).length === 13 ? "Adar I" : name;
}

function roman(n) {
  let out = "";
  for (const [value, letters] of [[100, "C"], [90, "XC"], [50, "L"], [40, "XL"], [10, "X"], [9, "IX"], [5, "V"], [4, "IV"], [1, "I"]]) {
    while (n >= value) { out += letters; n -= value; }
  }
  return out;
}

export function say(id, year, month, day) {
  const row = calendarRow(id);
  let text = day ? row.pattern : row.pattern.replace("{day} ", "");
  if (!month) text = text.replace("{month} ", "");
  const values = { day, month: month && monthName(id, year, month), year, roman: year < 400 ? roman(year) : year, era: row.era };
  return text.replace(/\{(\w+)\}/g, (_, name) => values[name]);
}

// One day written in many ways.

export const formats = () => [["julian", "Julian (Old Style)"], ["gregorian", "Gregorian (New Style)"],
  ["kalends", "Kalends, Nones and Ides (Julian)"], ["regnal", "Regnal years (kings, queens, popes and emperors)"], ["byzantine", "Byzantine, from the Creation"],
  ...table("calendars").map(r => [r.id, r.name]),
  ...Object.entries(east.COUNTRIES).map(([id, name]) => [id, `${name}, eras and months of the moon`]), ...indian.formats(), ["iso", "ISO 8601"], ["jdn", "Julian Day Number"]]
  .map(([id, name]) => ({ id, name, sunset: calendarRow(id)?.day_begins === "sunset" }));

const roman12 = month => table("months").find(r => Number(r.month) === month).name;
const shown = year => year > 0 ? String(year) : `${1 - year} BC`;

export function writeIn(id, jdn) {
  if (id === "jdn") return String(jdn);
  if (id === "iso") return c.iso("gregorian", jdn);
  if (id === "regnal") return reignsOn(jdn).map(r => r.said).join("; ") || null;
  if (c.CALENDARS.includes(id)) { const [y, m, d] = c.fromJdn(id, jdn); return `${d} ${roman12(m)} ${shown(y)}`; }
  if (id in east.COUNTRIES) return east.writeIn(id, jdn);
  if (id in indian.WRITTEN) return indian.writeIn(id, jdn);
  const [year, month, day] = c.fromJdn("julian", jdn);
  if (id === "byzantine") {
    const count = year - Number(table("eras").find(r => r.id === "byzantine").ad_less_era) + (month >= 9 ? 1 : 0);
    return count > 0 ? `${day} ${roman12(month)} ${count}` : null;
  }
  if (id === "kalends") return kalends(year, month, day);
  const date = fromJdn(id, jdn);
  return date ? say(id, ...date) : null;
}

function kalends(year, month, day) {
  const long = [3, 5, 7, 10].includes(month), leap = month === 2 && c.isLeap("julian", year);
  let text = shown(year), count, mark, of = roman12(month);
  const hit = [["Kalends", 1], ["Nones", long ? 7 : 5], ["Ides", long ? 15 : 13]].find(([, base]) => day <= base);
  if (hit) { mark = hit[0]; count = hit[1] - day + 1; } else {
    if (leap && (day === 24 || day === 25)) return `6 Kalends March ${text}${day === 25 ? " (the second of two)" : ""}`;
    const length = month === 2 ? 28 : c.daysInMonth("julian", year, month);
    count = length - (leap && day >= 25 ? day - 1 : day) + 2;
    mark = "Kalends";
    of = roman12(month % 12 + 1);
    if (month === 12) text += " (the Kalends fell in the next year)";
  }
  if (count === 1) return `${mark} of ${of} ${text}`;
  return count === 2 ? `the day before the ${mark} of ${of} ${text}` : `${count} ${mark} ${of} ${text}`;
}

// Reading a date in one of these calendars.

const SMALL = new Set("the of on in le la du de day jour year annee anno month mois die a".split(" "));
const bare = text => text.normalize("NFKD").toLowerCase().replace(/\p{M}/gu, "").replace(/[^a-z0-9]+/g, " ").trim().split(" ");

const vocabulary = id => once(`words ${id}`, () => {
  const row = calendarRow(id), found = [];
  const rows = row.months_of === "gregorian" ? [...monthRows(id), ...table("months").filter(r => r.calendar === "julian")] : monthRows(id);
  const months = new Map();
  for (const r of rows) for (const name of [r.name, ...r.abbreviations.split(";")].filter(Boolean)) months.set(bare(name).join(" "), Number(r.month));
  for (const [name, month] of months) found.push([name.split(" "), "month", month]);
  for (const phrase of row.phrases.split(";")) {
    found.push([phrase.split(" "), "era", phrase]);
    if (phrase.length === 2) found.push([[...phrase], "era", phrase]);
  }
  row.ignored.split(";").filter(Boolean).forEach((name, n) => found.push([[name], "ten", n]));
  c.WEEKDAYS.forEach((name, n) => found.push([[name.toLowerCase()], "weekday", n]));
  return found.sort((a, b) => b[0].length - a[0].length);
});

function partsOf(words, id, number) {
  const out = [];
  for (let i = 0; i < words.length;) {
    const hit = vocabulary(id).find(([phrase]) => phrase.every((w, k) => words[i + k] === w));
    if (hit) { out.push({ kind: hit[1], value: hit[2], said: hit[0].join(" ") }); i += hit[0].length; continue; }
    const word = words[i++].replace(/^(\d+)(er|e|eme|me|ere)$/, "$1");
    if (SMALL.has(word)) continue;
    if (!number(word)) return null;
    out.push({ kind: "number", value: number(word), said: word });
  }
  return out;
}

export const match = (words, text, number) => table("calendars").flatMap(row => matchOne(words, text, row, number));

function matchOne(words, text, row, number) {
  const parts = partsOf(words, row.id, number);
  if (!parts?.length) return [];
  const of = kind => parts.filter(p => p.kind === kind), at = kind => [...parts.keys()].filter(i => parts[i].kind === kind);
  const counts = at("number"), eras = at("era"), [month] = of("month");
  if (["month", "weekday", "ten"].some(kind => of(kind).length > 1) || counts.length < 1 || counts.length > 2) return [];
  const own = Boolean(month) && row.months_of !== "gregorian";
  if (!own) {
    const good = eras.map(i => parts[i].value).filter(v => v.length > 2 || v === "an"
      || new RegExp(`\\b${[...v.toUpperCase()].join("\\.? ?")}\\b`).test(text));
    const numeral = parts[counts[0]].said, only = good.every(v => v === "an");
    if (!good.length || (!month && only && (/^\d+$/.test(numeral) || numeral.length < 2 || !text.includes(numeral.toUpperCase())))) return [];
  }
  const near = eras.flatMap(e => [e - 1, e + 1]).filter(i => counts.includes(i));
  let year;
  if (near.length) year = near.reduce((a, b) => parts[b].value > parts[a].value ? b : a);
  else if (!own) return [];
  else if (counts.length === 1) {
    year = counts[0];
    if (parts[year].value < 32 && parts.indexOf(month) > year) return [];
  } else year = parts[counts[0]].value > 31 ? counts[0] : counts[1];
  const other = counts.find(i => i !== year), day = other === undefined ? 0 : parts[other].value;
  if (day && !month) return [];
  const made = { calendar: row.id, year: parts[year].value, month: month?.value ?? 0, day, own, phrase: month?.said ?? "",
    era: eras.length ? parts[eras[0]].value : "", weekday: of("weekday")[0]?.value ?? null, tenDay: of("ten")[0]?.value ?? null };
  const known = made.year >= Number(row.valid_from) && made.year <= Number(row.valid_to);
  return row.rule === "hebrew" && made.month === 6 && made.phrase === "adar" && known && yearMonths(row.id, made.year).length === 13
    ? [made, { ...made, month: 7 }] : [made];
}

export function daysOf(found) {
  const { calendar: id, year, month, day } = found, row = calendarRow(id);
  if (day) {
    const jdn = toJdn(id, year, month, day);
    if (found.tenDay !== null && (day - 1) % 10 !== found.tenDay) throw new c.ImpossibleDate("the day of the week of ten days does not fit");
    if (found.weekday !== null && c.weekday(jdn) !== found.weekday) {
      throw new c.ImpossibleDate(`the day of the week does not fit. The day was a ${c.WEEKDAYS[c.weekday(jdn)]}`);
    }
    if (row.rule === "hebrew" && month === 6 && found.phrase !== "adar" && yearMonths(id, year).length === 12) {
      throw new c.ImpossibleDate(`the year ${year} had only one month of Adar`);
    }
    return [jdn, jdn];
  }
  if (month) {
    const first = toJdn(id, year, month, 1);
    return [first, yearMonths(id, year).find(m => m[1] === first)[2]];
  }
  checkYear(row, year);
  return [yearStart(id, year), yearEnd(id, year)];
}
