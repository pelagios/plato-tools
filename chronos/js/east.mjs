// Dates of Japan, China, Korea and Vietnam: the year of an era or a ruler, a month of the moon,
// a day. The same program as python/historical_dates/east.py.
import { table } from "./tables.mjs";
import * as c from "./calendars.mjs";

export const COUNTRIES = { japan: "Japan", china: "China", korea: "Korea", vietnam: "Vietnam" };
export const HAN = /[\u3005\u3007\u3400-\u9fff\uf900-\ufaff]/;
const WORST = ["verified", "approximate", "disputed", "unverified"];
const worse = (a, b) => WORST.indexOf(b) > WORST.indexOf(a) ? b : a;
const mod = (a, n) => ((a % n) + n) % n;

let kept = new Map(), of = null;
function once(name, make) {
  if (of !== table("east_eras")) { kept = new Map(); of = table("east_eras"); }     // other tables were loaded
  if (!kept.has(name)) kept.set(name, make());
  return kept.get(name);
}

const REFORM = 2299161;             // 15 October 1582 in the Gregorian calendar

function toDay(text) {
  const sign = text.startsWith("-") ? -1 : 1;
  const [y, month, day] = text.replace(/^-/, "").split("-").map(Number), year = sign * y;
  const late = year - 1582 || month - 10 || day - 15;
  return c.toJdn(late >= 0 ? "gregorian" : "julian", year, month, day);
}

const monthName = month => table("months").find(r => Number(r.month) === month).name;

function shown(jdn) {
  const [year, month, day] = c.fromJdn(jdn >= REFORM ? "gregorian" : "julian", jdn);
  return `${day} ${monthName(month)} ${year > 0 ? year : `${1 - year} BC`}`;
}

export function ordinal(n) {
  return `${n}${[11, 12, 13].includes(n % 100) ? "th" : { 1: "st", 2: "nd", 3: "rd" }[n % 10] ?? "th"}`;
}

// The months.

const years = () => once("years", () => new Map(table("east_months").map(r => [`${r.table} ${Number(r.year)}`, r])));

// [[month, whether a leap month, first JDN, last JDN]] of a year, or null.
export function months(name, year) {
  const key = `${name} ${year}`;
  return once(`months ${key}`, () => {
    const row = years().get(key);
    if (!row) return null;
    const out = [];
    let start = toDay(row.begins);
    for (const piece of row.months.split(" ")) {
      const size = piece.endsWith("L") ? 30 : 29;
      out.push([parseInt(piece, 10), piece.includes("+"), start, start + size - 1]);
      start += size;
    }
    return out;
  });
}

const tables = () => once("tables", () => new Map(table("east_month_tables").map(r => [r.id, r])));
const others = name => table("east_month_tables").filter(r => r.other_of === name).map(r => r.id);
// {Chinese word: month}, where a table has names of its own for some months.
const named = name => new Map(tables().get(name).named.split(";").filter(Boolean)
  .map(p => [p.split("=")[0], Number(p.split("=")[1])]));

const parts = era => era.months.split(";").map(part => {
  const at = part.lastIndexOf(" ");
  return [at < 0 ? null : Number(part.slice(0, at)), part.slice(at + 1)];
});

// The table for a year: an era may pass from one to another.
export function monthTable(era, year) {
  let found = "";
  for (const [start, name] of parts(era)) if (start === null || year >= start) found = name;
  return found;
}

// The eras.

const eras = () => once("eras", () => new Map(table("east_eras").map(r => [r.id, r])));

// [first JDN, last JDN or null, last year of the calendar or null] of an era.
function reach(id) {
  return once(`reach ${id}`, () => {
    const era = eras().get(id), first = toDay(era.begins);
    if (!era.ends) return [first, null, null];
    const last = toDay(era.ends);
    return [first, last, Math.max(Number(era.first_year), yearOf(era, last))];
  });
}

// The year of the calendar in which a day fell.
function yearOf(era, jdn) {
  const near = c.fromJdn("gregorian", jdn)[0];
  for (const year of [near + 1, near, near - 1]) {
    const rows = months(monthTable(era, year), year);
    if (rows && rows[0][2] <= jdn && jdn <= rows.at(-1)[3]) return year;
  }
  return near;
}

// Tenshō 10, 6th month, day 2.
export function say(era, year, month = 0, leap = false, day = 0, name = null) {
  const called = era.name || era.han.split(";")[0];
  if (name === "gregorian" && month) return `${called} ${year}, ${day ? `${day} ` : ""}${monthName(month)}`;
  let text = `${called} ${year}`;
  if (month) {
    const own = tables().has(name) ? [...named(name)].find(([, v]) => v === month)?.[0] : null;
    text += own && month > 12 ? `, ${own}月` : `, ${leap ? "leap " : ""}${ordinal(month)} month`;
  }
  return text + (day ? `, day ${day}` : "");
}

// [year, month, whether leap, day] of a day in a table of months, or null.
function inTable(name, jdn) {
  if (name === "gregorian") {
    const [year, month, day] = c.fromJdn("gregorian", jdn);
    return [year, month, false, day];
  }
  const until = tables().get(name).used_until;
  if (until && jdn > toDay(until)) return null;
  const near = c.fromJdn("gregorian", jdn)[0];
  for (const year of [near + 1, near, near - 1]) {
    for (const [month, leap, first, last] of months(name, year) ?? []) {
      if (first <= jdn && jdn <= last) return [year, month, leap, jdn - first + 1];
    }
  }
  return null;
}

const byCountry = country => once(`country ${country}`, () =>
  table("east_eras").filter(r => r.country === country).map(r => [r, ...reach(r.id).slice(0, 2)]));

// [[era id, year, month, whether leap, day]]: more than one where there were rival courts.
export function fromJdn(country, jdn) {
  const found = [];
  for (const [era, first, last] of byCountry(country)) {
    if (first > jdn || (last !== null && jdn > last)) continue;
    for (const [, name] of parts(era).reverse()) {
      const date = inTable(name, jdn);
      if (date && monthTable(era, date[0]) === name) {
        if (date[0] >= Number(era.first_year)) {
          found.push([era.id, date[0] - Number(era.first_year) + 1, ...date.slice(1)]);
        }
        break;
      }
    }
  }
  return found;
}

export function toJdn(id, year, month, leap, day) {
  const era = eras().get(id), western = Number(era.first_year) + year - 1;
  return dayOf(era, year, western, monthTable(era, western), month, leap, day);
}

// The day in the eras of a country, or null. Where courts were rivals, up to four are given.
export function writeIn(country, jdn) {
  let out = fromJdn(country, jdn).map(([id, year, month, leap, day]) => {
    const era = eras().get(id);
    return say(era, year, month, leap, day, monthTable(era, Number(era.first_year) + year - 1))
      + (era.state ? ` (${era.state})` : "");
  });
  if (out.length > 4) out = [...out.slice(0, 4), "and others"];
  return out.join("; ") || null;
}

// Reading.

const variants = () => once("variants", () => new Map(table("han_variants").map(r => [r.variant, r.standard])));
const standard = text => [...text].map(x => variants().get(x) ?? x).join("");

const signs = () => once("signs", () => {
  const [stems, branches] = ["stem", "branch"].map(kind => table("stems_branches").filter(r => r.kind === kind));
  const found = new Map();
  for (let n = 0; n < 60; n++) {
    const stem = stems[n % 10], branch = branches[n % 12];
    found.set(standard(stem.han + branch.han), n).set(stem.name + branch.name, n);
  }
  return found;
});

const hanNumbers = () => once("numbers", () =>
  new Map(table("numerals").filter(r => r.language === "han").map(r => [standard(r.word), Number(r.value)])));

// 廿三 is 23, 三十 is 30, 一三 is 13; null if it is not a number.
function hanNumber(text) {
  if (/^\d+$/.test(text)) return Number(text);
  const values = [...text].map(x => hanNumbers().get(x));
  if (!values.length || values.includes(undefined)) return null;
  if (!values.includes(10) && !([20, 30].includes(values[0]) && values.length > 1)) {
    return values.every(v => v < 10) ? Number(values.join("")) : values[0];
  }
  let total = 0, unit = 0;
  for (const value of values) {
    if (value === 10) { total += 10 * (unit || 1); unit = 0; } else if (value > 10) total += value;
    else unit = value;
  }
  return total + unit;
}

const hanNames = () => once("han names", () => {
  const found = new Map();
  for (const era of table("east_eras")) {
    for (const name of era.han.split(";").map(standard)) {
      if (!found.has(name)) found.set(name, []);
      found.get(name).push(era);
    }
  }
  return found;
});

const REST = "帝?(?<year>[^年]{1,4})年(?:歲次|歲在)?(?<ys>[^月日年]{2})?(?:(?:春|夏|秋|冬)?(?<leap>閏)?(?<month>[^月日]{1,2})月[大小]?"
  + "(?:初?(?<both>[^日朔晦初]{1,3})日?(?<bs>SIGN)日?|初?(?<day>[^日朔晦初]{1,3})日?(?<fresh>朔)?|(?<edge>朔|晦)日?)?)?";
// What may follow the name of an era, with the letters as `standard` writes them.
const restOf = () => once("rest", () => new RegExp(`^(?:${REST.replace("SIGN", [...signs().keys()].filter(n => HAN.test(n)).join("|"))
  .replaceAll("閏", standard("閏")).replaceAll("歲", standard("歲"))})$`, "u"));

function matchHan(text) {
  text = standard(text.normalize("NFKC").replace(/[\s,.、，。・()（）]/g, ""));
  const rest = restOf();
  const letters = [...text], out = [];
  for (let size = 6; size > 0; size--) {
    for (let start = 0; start < letters.length - size; start++) {
      const named = hanNames().get(letters.slice(start, start + size).join(""));
      if (!named) continue;
      const found = rest.exec(letters.slice(start + size).join("")), made = found && hanParts(found.groups);
      if (made) out.push(...named.filter(era => fits(era, letters.slice(0, start).join(""))).map(era => ({ era: era.id, ...made })));
    }
    if (out.length) return out;
  }
  return out;
}

function hanParts(found) {
  const year = hanNumber(found.year);
  let day = 0, sign = -1, yearSign = -1;
  if (found.ys) {
    yearSign = signs().get(found.ys) ?? -1;
    if (yearSign < 0) return null;
  }
  if (!year) return null;
  if (!found.month) return { year, month: 0, leap: false, day: 0, sign, yearSign, gregorian: false, hanMonth: "" };
  const month = hanNumber(found.month);
  if (month === null) return null;
  if (found.edge) day = found.edge === "朔" ? 1 : -1;
  else if (found.both) {
    day = hanNumber(found.both);
    sign = signs().get(found.bs) ?? -1;
    if (day === null || sign < 0) return null;
  } else if (found.day) {
    day = hanNumber(found.day);
    if (day === null) {
      day = 0;
      sign = signs().get(found.day) ?? -1;
      if (sign < 0) return null;
    }
    if (found.fresh) day = 1;
  }
  return { year, month, leap: Boolean(found.leap), day, sign, yearSign, gregorian: false, hanMonth: found.month };
}

// Whether the words before the name of an era (country, state, ruler) belong to it.
function fits(era, before) {
  if (!before) return true;
  const state = standard(era.state_han), country = { japan: "日本", china: "中國", korea: "朝鮮", vietnam: "越南" }[era.country];
  const words = [standard(country), state, [...state].at(-1) ?? "", standard(era.ruler), standard("皇帝"), "帝", "大", "王"];
  for (const word of [...new Set(words)].filter(Boolean).sort((a, b) => [...b].length - [...a].length)) before = before.replace(word, "");
  return !before;
}

const SMALL = new Set(["the", "of", "on", "in", "era", "period", "reign", "nengo", "emperor", "king", "dynasty", "court",
  "empire", "s", "and", "lunar", "calendar"]);
const LEAP = new Set(["leap", "intercalary"]);
const LABELS = new Map([["year", "year"], ["years", "year"], ["month", "month"], ["moon", "month"], ["day", "day"]]);
const PEOPLE = new Map([["japan", "japan"], ["japanese", "japan"], ["china", "china"], ["chinese", "china"], ["korea", "korea"],
  ["korean", "korea"], ["vietnam", "vietnam"], ["vietnamese", "vietnam"], ["annam", "vietnam"]]);

const bare = text => text.replace(/[Đđ]/g, "d").normalize("NFKD").toLowerCase().replace(/\p{M}/gu, "");

// One spelling for the many ways of writing a name in Roman letters.
function fold(text, country) {
  text = bare(text).replace(/[^a-z]/g, "");
  if (country === "japan") {
    // Kwan-yei, Tem-po, Kyouhou
    text = text.replace(/m(?=[bpm])/g, "n").replaceAll("kw", "k").replaceAll("gw", "g").replaceAll("ye", "e")
      .replaceAll("ou", "o").replaceAll("oo", "o").replaceAll("uu", "u").replaceAll("dz", "z");
  }
  return text;
}

const romanNames = () => once("roman names", () => {
  const found = new Map();
  for (const era of table("east_eras")) {
    for (const name of [era.name, ...era.other_names.split(";")].filter(Boolean)) {
      const key = `${era.country} ${fold(name, era.country)}`;
      if (!found.has(key)) found.set(key, []);
      if (!found.get(key).includes(era)) found.get(key).push(era);
    }
  }
  return found;
});

const stateWords = () => once("state words", () => new Set(table("east_eras").flatMap(r => bare(r.state).match(/[a-z]+/g) ?? [])));

function matchRoman(words, number, monthNames) {
  words = words.flatMap(word => /^\d+([/-]\d+)+$/.test(word) ? word.split(/[/-]/) : [word]);
  const out = [];
  for (let size = 5; size > 0; size--) {
    for (let start = 0; start <= words.length - size; start++) {
      const piece = words.slice(start, start + size);
      if (piece.some(w => /^\d+$/.test(w))) continue;
      const named = Object.keys(COUNTRIES).flatMap(land => romanNames().get(`${land} ${fold(piece.join(""), land)}`) ?? []);
      if (named.length) out.push(...romanParts(named, words, start, start + size, number, monthNames));
    }
    if (out.length) return out;
  }
  return out;
}

function romanParts(found, words, start, end, number, monthNames) {
  const rest = words.map((w, i) => [i, w]).filter(([i]) => i < start || i >= end);
  if (words.slice(start, end).join("").length < 4
      && !rest.some(([, w]) => w === "era" || w === "period" || stateWords().has(w))) return [];   // "Wu 3" is too little
  const numbers = new Map(), labels = [], wanted = new Set(), lands = new Set();
  let leap = false, month = 0, sign = -1;
  for (const [i, word] of rest) {
    const value = number(word);
    if (value !== null) numbers.set(i, value);
    else if (LABELS.has(word)) labels.push([i, LABELS.get(word)]);
    else if (LEAP.has(word)) leap = true;
    else if (signs().has(word)) sign = signs().get(word);
    else if (PEOPLE.has(word)) lands.add(PEOPLE.get(word));
    else if (monthNames.has(word) && !month) month = monthNames.get(word);
    else if (stateWords().has(word) && !SMALL.has(word)) wanted.add(word);
    else if (!SMALL.has(word)) return [];
  }
  const got = {}, used = new Set();
  for (const [i, label] of labels) {
    const spot = [i - 1, i + 1].find(j => numbers.has(j) && !used.has(j));
    if (spot === undefined) {
      if (label === "day" && sign >= 0) continue;
      return [];
    }
    if (label in got) return [];
    got[label] = numbers.get(spot);
    used.add(spot);
  }
  const free = [...numbers.keys()].filter(i => !used.has(i));
  if (!("year" in got) && free.length) {
    const spot = [end, end + 1, start - 1, start - 2].find(i => free.includes(i)) ?? free[0];
    got.year = numbers.get(spot);
    free.splice(free.indexOf(spot), 1);
  }
  if (month) {
    if ("month" in got || leap) return [];
    got.month = month;
  }
  for (const label of ["month", "day"]) if (!(label in got) && free.length) got[label] = numbers.get(free.shift());
  if (free.length || !got.year || got.month === 0 || got.day === 0
      || (("day" in got || leap || sign >= 0) && !("month" in got))) return [];
  return found.filter(e => (!lands.size || lands.has(e.country))
      && [...wanted].every(w => (bare(e.state).match(/[a-z]+/g) ?? []).includes(w)))
    .map(e => ({ era: e.id, year: got.year, month: got.month ?? 0, leap, day: got.day ?? 0, sign, yearSign: -1,
      gregorian: Boolean(month), hanMonth: "" }));
}

// Every way of reading the whole text as a date of one of these countries.
export function match(text, plain, number, monthNames) {
  return HAN.test(text) ? matchHan(text) : matchRoman(plain(text.replace(/[Đđ]/g, "d")), number, monthNames);
}

// Where dates stand in Chinese or Japanese text, which has no spaces: [[start, end]].
export function findHan(text) {
  const out = [];
  for (let start = 0; start < text.length;) {
    const near = text.indexOf("年", start);
    if (near < 0) break;
    start = Math.max(start, near - 12);
    let found = null;
    for (; start < near && !found; start++) {
      for (let end = Math.min(text.length, near + 20); end > near && !found; end--) {
        if (HAN.test(text[start]) && HAN.test(text[end - 1]) && matchHan(text.slice(start, end)).length) found = [start, end];
      }
    }
    if (found) out.push(found);
    start = found ? found[1] : near + 1;
  }
  return out;
}

// From a match to days.

// The JDN of a day in one table of months. ImpossibleDate says why there is none.
function dayOf(era, count, year, name, month, leap, day, sign = -1) {
  if (name === "gregorian") return c.toJdn("gregorian", year, month, day);
  const rows = months(name, year);
  if (!rows) throw new c.ImpossibleDate(`no table of the months of ${era.name} ${count} has been found`);
  const row = rows.find(r => r[0] === month && r[1] === leap), called = say(era, count);
  if (!row) {
    const leaps = rows.filter(r => r[1]).map(r => r[0]);
    if (leap) {
      throw new c.ImpossibleDate(leaps.length ? `${called} had no leap ${ordinal(month)} month. Its leap month followed the ${ordinal(leaps[0])}`
        : `${called} had no leap month`);
    }
    throw new c.ImpossibleDate(`${called} had no ${ordinal(month)} month`);
  }
  const [, , first, last] = row;
  let jdn;
  if (sign >= 0) {
    jdn = first + mod(sign - (first + 49), 60);
    if (jdn > last || (day > 0 && jdn !== first + day - 1)) {
      throw new c.ImpossibleDate(`that day of the cycle of sixty did not fall ${day > 0 ? "on that day" : "in that month"}`);
    }
  } else {
    jdn = day < 0 ? last : first + day - 1;
    if (jdn > last) {
      throw new c.ImpossibleDate(`the ${leap ? "leap " : ""}${ordinal(month)} month of ${called} had only ${last - first + 1} days`);
    }
  }
  const until = tables().get(name).used_until;
  if (until && jdn > toDay(until)) throw new c.ImpossibleDate(`this calendar was given up after ${shown(toDay(until))}`);
  return jdn;
}

// [first JDN, last JDN] in one table.
function span(era, count, year, name, found, month) {
  if (found.day || found.sign >= 0) {
    const jdn = dayOf(era, count, year, name, month, found.leap, found.day, found.sign);
    return [jdn, jdn];
  }
  if (name === "gregorian") {
    return month ? [c.toJdn("gregorian", year, month, 1), c.toJdn("gregorian", year, month, c.daysInMonth("gregorian", year, month))]
      : [c.toJdn("gregorian", year, 1, 1), c.toJdn("gregorian", year, 12, 31)];
  }
  const rows = months(name, year), until = tables().get(name).used_until;
  let first, last;
  if (month) {
    first = dayOf(era, count, year, name, month, found.leap, 1);
    last = rows.find(r => r[2] === first)[3];
  } else if (!rows) {
    throw new c.ImpossibleDate(`no table of the months of ${era.name} ${count} has been found`);
  } else [first, last] = [rows[0][2], rows.at(-1)[3]];
  return [first, until ? Math.min(last, toDay(until)) : last];
}

function reasonsFor(era, count, year, month, found, name, first, last) {
  const where = COUNTRIES[era.country] + (era.state ? `, ${era.state}` : "");
  const out = [`${say(era, count, month, found.leap, Math.max(found.day, 0), name)} (${where}).`];
  if (month && name !== "gregorian" && first === last) {
    const row = months(name, year).find(r => r[2] <= first && first <= r[3]);
    out.push(`The month began on ${shown(row[2])} and had ${row[3] - row[2] + 1} days.`);
  }
  const [starts, ends, lastYear] = reach(era.id);
  if (count === 1 && era.kind === "era" && era.status !== "approximate" && first <= starts) {
    out.push(`The name was adopted on ${shown(starts)}.${first < starts ? " The whole of that year was afterwards called by it." : ""}`);
  }
  if (month === 0 && lastYear === year && count > 1 && era.kind === "era" && !era.ends_known && ends < last) {
    out.push(`The name was given up on ${shown(ends + 1)}.`);
  }
  if (era.country === "japan" && era.state) {
    const mine = era.state.split(" and ");
    for (const [other, begins, finish] of byCountry("japan")) {
      if (other.state && !other.state.split(" and ").some(s => mine.includes(s)) && begins <= first && first <= finish) {
        out.push(`In the ${other.state} this year was ${say(other, year - Number(other.first_year) + 1)}.`);
      }
    }
  }
  return out;
}

const alone = (name, year) => name !== "gregorian" && years().get(`${name} ${year}`).status === "unverified" ? "unverified" : "verified";

// [{first, last, reasons, notes, status, late}] for a match, the usual one first; `late` if the name
// was used after it had been given up. ImpossibleDate says why there is none.
export function daysOf(found) {
  const era = eras().get(found.era), count = found.year, year = Number(era.first_year) + count - 1;
  const name = monthTable(era, year), [, ends, lastYear] = reach(era.id), notes = [];
  let status = "verified", late = false;
  if (lastYear !== null && year > lastYear) {
    if (year > lastYear + 1 || (era.kind === "ruler" && !era.ends_known)) {
      const total = lastYear - Number(era.first_year) + 1;
      throw new c.ImpossibleDate(`${era.name || era.han.split(";")[0]} had only ${total} year${total > 1 ? "s" : ""}`);
    }
    notes.push(era.kind === "ruler" ? "The years of the next ruler begin with this one. This ruler is taken to have still reigned in part of it."
      : `The name had been given up ${era.ends_known ? "by" : "on"} ${shown(ends + 1)}. It is taken to have been still in use where the news had not come.`);
    late = true;
    status = "approximate";
  }
  if (era.other_first_year) {
    notes.push(`The sources disagree on the first year of this name: ${era.first_year} here, ${era.other_first_year} by another count.`);
    status = worse(status, "disputed");
  }
  if (found.yearSign >= 0 && mod(year - 4, 60) !== found.yearSign) {
    throw new c.ImpossibleDate("the sign of the year in the cycle of sixty does not fit its number");
  }
  if (found.gregorian && name !== "gregorian") {
    throw new c.ImpossibleDate(`${say(era, count)} was a year of the old calendar. Give the month by its number, as in “3rd month”`);
  }
  if (name !== "gregorian" && !months(name, year)) return [wholeYear(era, count, year, notes)];
  const month = found.month, own = name === "gregorian" ? new Map() : named(name);
  let tries = [month];
  if (own.size && month) {
    if (found.hanMonth) tries = [own.get(found.hanMonth) ?? month];
    else if (month === 1) tries = [...new Set([...own].filter(([k]) => hanNumber(k) === 1).map(([, v]) => v))].sort((a, b) => a - b);
    else if (month === 12) tries = [own.get(standard("臘")) ?? 12];
  }
  const out = [], seen = new Set();
  let refusal = null;
  for (const one of tries) {
    let mine = null;
    try { mine = span(era, count, year, name, found, one); } catch (error) {
      if (!(error instanceof c.ImpossibleDate)) throw error;
      refusal ??= error;
    }
    if (mine) {
      seen.add(mine.join(" "));
      const more = alone(name, year) === "unverified"
        ? ["Only one table of these months has been found, so the day has not been checked against another."] : [];
      out.push({ first: mine[0], last: mine[1], reasons: reasonsFor(era, count, year, one, found, name, ...mine),
        notes: [...notes, ...more], status: worse(status, alone(name, year)) });
    }
    for (const other of name === "gregorian" ? [] : others(name)) {
      if (!months(other, year)) continue;
      let theirs;
      try { theirs = span(era, count, year, other, found, one); } catch (error) {
        if (!(error instanceof c.ImpossibleDate)) throw error;
        continue;
      }
      if (seen.has(theirs.join(" "))) continue;
      seen.add(theirs.join(" "));
      if (mine && out.length) out[0].status = worse(out[0].status, "disputed");
      out.push({ first: theirs[0], last: theirs[1], reasons: reasonsFor(era, count, year, one, found, other, ...theirs),
        notes: [...notes, `This follows ${tables().get(other).name}, which differ here.`], status: "disputed" });
    }
  }
  if (!out.length) throw refusal;
  return out.map(one => ({ ...one, late }));
}

// No table of months: a marked range for the whole year.
function wholeYear(era, count, year, notes) {
  if (year <= 1582) throw new c.ImpossibleDate(`no table of the months of ${say(era, count)} has been found`);
  return { first: c.toJdn("gregorian", year, 1, 21), last: c.toJdn("gregorian", year + 1, 2, 20),
    reasons: [`${say(era, count)} (${COUNTRIES[era.country]}, ${era.state}).`],
    notes: [...notes, "No table of the months of this year has been found, so the whole year is given. It began at some new moon between 21 January and 20 February."],
    status: "approximate", late: false };
}
