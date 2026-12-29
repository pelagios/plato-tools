// The older calendars of India: months of the moon with added months, and months of the sun.
// The same program as python/historical_dates/indian.py.
import { table } from "./tables.mjs";
import * as c from "./calendars.mjs";

const FIRST = 300, LAST = 1900;     // the years AD for which R. Sewell and S. B. Dikshit give tables
const START = 588466;               // the JDN of 18 February 3102 BC, where the Kali age begins
const HOUR = 1 / 24;
const mod = (a, n) => ((a % n) + n) % n;

let kept = new Map(), of = null;
function once(name, make) {
  if (of !== table("indian_rules")) { kept = new Map(); of = table("indian_rules"); }     // other tables were loaded
  if (!kept.has(name)) kept.set(name, make());
  return kept.get(name);
}

const rules = name => once(`rules ${name}`, () => Object.fromEntries(table("indian_rules").filter(r => r.rule === name)
  .map(r => [r.key, r.key === "follows" ? r.value : Number(r.value)])));

// Places in the sky, in turns of the circle. A moment is a number of days from the midnight at
// Ujjain that began 18 February 3102 BC, so that sunrise is a quarter of a day after midnight.

const sines = () => once("sines", () => Array.from({ length: 25 }, (_, i) => rules("sine")[i]));

function sine(turns) {
  let sign = 1;
  turns = mod(turns, 1);
  if (turns >= 0.5) { turns -= 0.5; sign = -1; }
  if (turns > 0.25) turns = 0.5 - turns;
  const s = sines(), place = turns * 96, i = Math.min(Math.trunc(place), 23);
  return sign * (s[i] + (s[i + 1] - s[i]) * (place - i)) / s[24];
}

function arc(value) {
  const s = sines(), wanted = Math.abs(value) * s[24];
  let i = 1;
  while (s[i] < wanted) i++;
  const turns = (i - 1 + (wanted - s[i - 1]) / (s[i] - s[i - 1])) / 96;
  return value >= 0 ? turns : -turns;
}

function truePlace(mean, apsis, size, change) {
  const s = sine(mean - apsis);
  return mod(mean - arc(s * (size - Math.abs(s) * change)), 1);
}

export function sun(moment, school = "surya") {
  const r = rules(school), mean = mod((moment - r.starts) * r.years / r.days, 1);
  if (school === "arya") return truePlace(mean, r.sun_apsis_place / 360, r.sun_epicycle / 360, 0);
  const apsis = mod(r.ages_before * r.sun_apsis, 1) + moment * r.sun_apsis / r.days;
  return truePlace(mean, apsis, r.sun_epicycle / 360, r.epicycle_change / 21600);
}

export function moon(moment) {
  const r = rules("surya"), turns = moment > r.later_from ? r.moon_apsis_later : r.moon_apsis;
  const apsis = r.moon_apsis_start + mod(moment * turns / r.days, 1);
  return truePlace(mod(moment * r.moon / r.days, 1), apsis, r.moon_epicycle / 360, r.epicycle_change / 21600);
}

// How far the moon is ahead of the sun: 0 at new moon, 0.5 at full moon.
const phase = moment => mod(moon(moment) - sun(moment), 1);

// The moment between two others at which something in the sky reaches a place.
function when(place, wanted, low, high) {
  for (let i = 0; i < 40; i++) {
    const middle = (low + high) / 2;
    if (mod(place(middle) - wanted + 0.5, 1) < 0.5) low = middle; else high = middle;
  }
  return high;
}

const monthLength = () => { const r = rules("surya"); return r.days / (r.moon - r.years); };
const yearLength = (school = "surya") => rules(school).days / rules(school).years;

const newMoon = number => once(`moon ${number}`, () => {
  const near = number * monthLength();
  return when(phase, 0, near - 1.5, near + 1.5);
});

// Months of the moon, from new moon to new moon.

// [year of the Kali age expired, month, whether added] of the month after a new moon.
export const lunation = number => once(`lunation ${number}`, () => {
  const begins = newMoon(number), place = sun(begins), after = sun(newMoon(number + 1));
  const sign = Math.trunc(place * 12), month = (sign + 1) % 12 + 1;
  const year = Math.floor(begins / yearLength() - place + 0.5) + (month === 1 ? 1 : 0);
  return [year, month, sign === Math.trunc(after * 12)];
});

const moonKey = (month, added) => `${month}${added ? "+" : ""}`;

// {month and whether added: number of its new moon} for a Kali year expired, from Chaitra.
const yearOfMoons = year => once(`year ${year}`, () => {
  const near = Math.floor(year * yearLength() / monthLength()), found = new Map();
  for (let n = near - 3; n < near + 16; n++) if (lunation(n)[0] === year) found.set(moonKey(...lunation(n).slice(1)), n);
  return found;
});

function tithiBegins(number, tithi) {
  if (tithi > 30) return newMoon(number + 1);
  if (tithi === 1) return newMoon(number);
  const first = newMoon(number), last = newMoon(number + 1), near = first + (tithi - 1) / 30 * (last - first);
  return when(phase, (tithi - 1) / 30, Math.max(first, near - 1.5), Math.min(last, near + 1.5));
}

// [[JDN], moment it began, moment it ended]: the days at whose sunrise a tithi was running. One that
// began and ended between two sunrises gives the day it fell in, and one that met two gives both.
export function daysOfTithi(number, tithi) {
  const begins = tithiBegins(number, tithi), ends = tithiBegins(number, tithi + 1);
  const first = START + Math.ceil(begins - 0.25), days = [first, first + 1].filter(n => n - START + 0.25 < ends);
  return [days.length ? days : [first - 1], begins, ends];
}

// [Kali year expired, month, whether added, tithi 1 to 30] at sunrise, months from new moon.
function lunarFromJdn(jdn) {
  const moment = jdn - START + 0.25;
  let number = Math.floor(moment / monthLength()) + 1;
  while (newMoon(number) > moment) number--;
  return [...lunation(number), Math.min(30, Math.trunc(phase(moment) * 30) + 1)];
}

// Months of the sun.

// The moment at which the sun enters a sign, in a Kali year expired.
function entry(year, month, school) {
  const near = rules(school).starts + (year + (month - 1) / 12) * yearLength(school);
  return when(t => sun(t, school), (month - 1) / 12, near - 4, near + 4);
}

// [JDN of the first day of a month, whether an hour could have moved it].
export const solarMonth = (rule, year, month) => once(`${rule} ${year} ${month}`, () => {
  const r = rules(rule), moment = entry(year, month, r.follows) - 0.25 + r.minutes / 1440;
  const day = Math.floor(moment), gone = mod(moment, 1), late = gone >= r.limit;
  const close = Math.min(Math.abs(gone - r.limit), gone + 1 - r.limit) < HOUR;
  return [START + day + r.days_after + (late ? 1 : 0), close];
});

// [Kali year expired, month from Mesha, day].
function solarFromJdn(rule, jdn) {
  let count = Math.floor((jdn - START) / yearLength(rules(rule).follows) * 12) + 1;
  for (;; count--) {
    const year = Math.floor(count / 12), month = count % 12 + 1, [first] = solarMonth(rule, year, month);
    if (first <= jdn) return [year, month, jdn - first + 1];
  }
}

// Eras.

const eraRow = id => table("indian_eras").find(r => r.id === id);

const startOf = (era, year, state) => year + Number(era.ad_offset)
  + (state === era.usual ? 0 : state === "expired" ? 1 : -1);
// The Kali year expired in which a month of an era's year fell.
const kaliOf = (era, year, month, state) => startOf(era, year, state) + 3101 + (month < Number(era.first_month) ? 1 : 0);

const monthName = (kind, number) => table("indian_words").find(r => r.kind === kind && Number(r.number) === number).name;
const fortnight = tithi => `${monthName("fortnight", tithi <= 15 ? 1 : 2)} ${tithi <= 15 ? tithi : tithi - 15}`;

export const WRITTEN = { indian: "saka", bengali: "bengali", tamil: "saka-tamil", kollam: "kollam-south" };

export const formats = () => [["indian", "Indian months of the moon, Śaka years"], ["bengali", "Bengali San"],
  ["tamil", "Tamil months, Śaka years"], ["kollam", "Kollam, of south Malabar"]];

// [year, month, whether added, day], or null outside the years offered.
export function fromJdn(id, jdn) {
  if (jdn < c.toJdn("julian", FIRST, 4, 1) || jdn > c.toJdn("gregorian", LAST, 12, 31)) return null;
  const era = eraRow(WRITTEN[id]);
  let kali, month, added = false, day;
  if (era.kind === "lunar") [kali, month, added, day] = lunarFromJdn(jdn);
  else [kali, month, day] = solarFromJdn(era.rule, jdn);
  const year = kali - 3101 - (month < Number(era.first_month) ? 1 : 0) - Number(era.ad_offset);
  return year > 0 ? [year, month, added, day] : null;
}

export function toJdns(id, year, month, added, day) {
  const era = eraRow(WRITTEN[id]), kali = kaliOf(era, year, month, era.usual);
  if (era.kind === "lunar") return daysOfTithi(yearOfMoons(kali).get(moonKey(month, added)), day)[0];
  return [solarMonth(era.rule, kali, month)[0] + day - 1];
}

export function writeIn(id, jdn) {
  const date = fromJdn(id, jdn);
  if (!date) return null;
  const [year, month, added, day] = date, era = eraRow(WRITTEN[id]), name = monthName(era.months, month);
  if (era.kind === "lunar") return `${added ? "adhika " : ""}${name} ${fortnight(day)}, Śaka ${year} expired`;
  return `${day} ${name} ${year}${id === "tamil" ? " Śaka expired" : ""}`;
}

// Reading.

function fold(text) {
  text = text.normalize("NFKD").toLowerCase().replace(/\p{M}/gu, "").replace(/[^a-z ]/g, "");
  for (const [old, now] of [["chh", "ch"], ["sh", "s"], ["th", "t"], ["dh", "d"], ["ph", "f"], ["aa", "a"], ["ee", "i"],
    ["oo", "u"], ["w", "v"]]) text = text.replaceAll(old, now);
  return text.replace(/(?<=[a-z]{3})a\b/g, "");
}

// {folded words: [[kind, number or era id]]}.
const vocabulary = () => once("words", () => {
  const found = new Map(), add = (word, kind, value) => {
    if (!found.has(word)) found.set(word, []);
    if (!found.get(word).some(([k, v]) => k === kind && v === value)) found.get(word).push([kind, value]);
  };
  for (const row of table("indian_words")) {
    for (const word of [row.name, ...row.other_names.split(";")]) if (word) add(fold(word), row.kind, Number(row.number));
  }
  for (const row of table("indian_eras")) for (const word of row.words.split(";")) add(fold(word), "era", row.id);
  return found;
});

const SMALL = new Set(["the", "of", "on", "in", "day", "year", "month", "era", "date", "at", "and", "samvatsara"]);
const DAYS = c.WEEKDAYS.map(d => d.toLowerCase());

// {kind: [...]} for words that all belong to an Indian date, or null.
function parse(words, number) {
  const got = {}, numbers = [];
  let at = null;
  for (let i = 0; i < words.length;) {
    const value = number(words[i]);
    if (value !== null) { numbers.push([i, value]); i++; continue; }
    const size = [3, 2, 1].find(n => i + n <= words.length && vocabulary().has(fold(words.slice(i, i + n).join(" "))));
    if (size) {
      const means = vocabulary().get(fold(words.slice(i, i + size).join(" ")));
      for (const kind of new Set(means.map(([k]) => k))) {
        if (kind in got && kind !== "filler") return null;
        got[kind] = means.filter(([k]) => k === kind).map(([, n]) => n);
        if (kind === "era") at = [i, i + size];
      }
      i += size;
      continue;
    }
    if (DAYS.includes(words[i])) got.weekday = [DAYS.indexOf(words[i])];
    else if (!SMALL.has(words[i])) return null;
    i++;
  }
  if (!at || !numbers.length) return null;
  // The year stands next to the era: after it, or else before it.
  const spot = numbers.find(n => n[0] === at[1]) ?? numbers.find(n => n[0] === at[0] - 1)
    ?? numbers.reduce((a, b) => b[1] > a[1] ? b : a);
  numbers.splice(numbers.indexOf(spot), 1);
  if (numbers.length > 1) return null;
  got.year = spot[1];
  got.number = numbers.length ? numbers[0][1] : null;
  return got;
}

// [{ first, last, reasons, notes, status }] for a date in one of these eras, or null.
// ImpossibleDate says why there is none.
export function match(words, number) {
  const got = parse(words, number);
  if (!got) return null;
  const solar = ["bengali", "tamil", "malayalam"].some(k => k in got), lunar = "fortnight" in got || "tithi" in got || "new" in got;
  if ((!lunar && !solar) || (lunar && !("lunar" in got))) return null;
  const eras = got.era.map(eraRow);
  let tries;
  if (lunar) tries = eras.filter(e => e.kind === "lunar").flatMap(e => lunarTries(e, got));
  else {
    if (got.era.includes("saka") && got.era.includes("saka-bengal") && got.year >= 1879) return null;   // the national calendar
    tries = eras.filter(e => e.kind === "solar" && e.months in got)
      .flatMap(e => states(e, got).map(([state, said]) => () => solarDay(e, got, state, said)));
  }
  if (!tries.length) return null;
  let out = [], refusal = null;
  for (const one of tries) {
    try { out.push(...one()); } catch (error) {
      if (!(error instanceof c.ImpossibleDate)) throw error;
      refusal ??= error;
    }
  }
  if (!out.length) throw refusal;
  // The less usual way of counting the years is tried only if the usual one does not fit the weekday.
  const rare = x => x.notes.some(n => n.includes("less usual"));
  if ("weekday" in got) {
    const [wanted] = got.weekday, fitting = out.filter(x => x.first === x.last && c.weekday(x.first) === wanted);
    if (!fitting.length) {
      const days = [...new Set(out.filter(x => x.first === x.last && !rare(x)).map(x => c.WEEKDAYS[c.weekday(x.first)]))];
      throw new c.ImpossibleDate(`that day was not a ${c.WEEKDAYS[wanted]}, but a ${days.join(" or a ")}`);
    }
    const likely = fitting.filter(x => !rare(x));
    out = likely.length ? likely : fitting;
  }
  // Where two ways of counting give one day, only what both assume is said.
  const days = new Map();
  for (const x of out) {
    const key = `${x.first} ${x.last}`, old = days.get(key);
    days.set(key, old ? { ...old, notes: old.notes.filter(n => x.notes.includes(n)),
      status: [old.status, x.status].includes("verified") ? "verified" : "approximate" } : x);
  }
  return [...days.values()];
}

function states(era, got) {
  if ("state" in got) return [[["expired", "current"][got.state[0]], []]];
  const usual = [era.usual, [`The years of this era are usually given ${era.usual === "expired" ? "after they had ended" : "while they ran"}, and are taken so.`]];
  if (!("weekday" in got)) return [usual];
  const other = era.usual === "expired" ? "current" : "expired";
  return [usual, [other, [`The year is taken as ${other}, which was less usual, because the weekday then fits.`]]];
}

function check(era, year, state) {
  const start = startOf(era, year, state);
  if (start < FIRST || start > LAST) throw new c.ImpossibleDate(`these calendars are offered here for the years from AD ${FIRST} to ${LAST}`);
}

function lunarTries(era, got) {
  const month = got.lunar[0];
  let half, day;
  if ("new" in got || "tithi" in got) {
    [day] = got.new ?? got.tithi;
    half = "new" in got ? 2 : day === 15 ? 1 : got.fortnight?.[0] ?? 0;
    if (got.number !== null && got.number !== day && !(half === 2 && [15, 30].includes(got.number))) return [];
  } else {
    [half] = got.fortnight;
    day = got.number;
    if (day === null) return [];
    if (half === 2 && day === 15) day = 30;
  }
  if (!half || !((day >= 1 && day <= 15) || (half === 2 && day === 30))) throw new c.ImpossibleDate("a fortnight has 15 tithis at most");
  const tithi = half === 1 || day === 30 ? day : day + 15;
  return states(era, got).flatMap(([state, said]) => (half === 2 ? era.schemes.split(";") : [""])
    .map(scheme => () => lunarDay(era, got, state, said, scheme, month, tithi)));
}

const NEAR = "Worked out for Ujjain, the time falls within an hour of the limit, so another place could have had this day.";

function lunarDay(era, got, state, said, scheme, month, tithi) {
  check(era, got.year, state);
  const added = got.leap?.[0] ?? null, moved = scheme === "purnimanta" && added !== 1;
  const amanta = moved ? (month + 10) % 12 + 1 : month, moons = yearOfMoons(kaliOf(era, got.year, amanta, state));
  const name = monthName("lunar", month);
  if (added === 1 && !moons.has(moonKey(amanta, true))) {
    const extra = [...moons.keys()].find(k => k.endsWith("+"));
    throw new c.ImpossibleDate(`there was no added ${name} in that year. `
      + (extra ? `The added month was ${monthName("lunar", parseInt(extra, 10))}` : "It had no added month"));
  }
  if (!moons.has(moonKey(amanta, added === 1))) throw new c.ImpossibleDate(`the month ${name} was left out of that year`);
  let ways = [[added === 1, []]];
  if (added === null && !moved && moons.has(moonKey(amanta, true))) {
    ways = [[false, ["The year had two months of this name. The ordinary one is taken."]],
      [true, ["The year had two months of this name. The added one is taken."]]];
  }
  const notes = [...said];
  if (era.schemes.includes(";") && scheme) {
    notes.push({ amanta: "The month is taken to run from new moon to new moon, as in the south and west.",
      purnimanta: "The month is taken to run from full moon to full moon, as in the north." }[scheme]);
  }
  if (era.id.startsWith("vikrama")) {
    notes.push({ vikrama: "The Vikrama year is taken to begin with Chaitra, as in the north.",
      "vikrama-karttika": "The Vikrama year is taken to begin with Kārttika, as in Gujarat." }[era.id]);
  }
  const out = [];
  for (const [leap, more] of ways) {
    const [days, begins, ends] = daysOfTithi(moons.get(moonKey(amanta, leap)), tithi);
    const reason = `${leap ? "Adhika " : ""}${name} ${fortnight(tithi)}, ${era.name.split(",")[0]} ${got.year} ${state}.`;
    let extra = START + Math.ceil(begins - 0.25) > days[0]
      ? ["The tithi began and ended between two sunrises, and is given the day in which it fell."] : [];
    if (days.length === 2) extra = ["The tithi was running at two sunrises, so both days bear its number."];
    for (const jdn of days) out.push({ first: jdn, last: jdn, reasons: [reason, ...extra], notes: [...notes, ...more], status: "verified" });
    // Sunrise and the length of the tithi differ a little from place to place.
    for (const [moment, near] of [[begins, days[0] - 1], [ends, days.at(-1) + 1]]) {
      if (Math.abs(moment - (near - START + 0.25)) < HOUR && !(extra.length && days.length === 1)) {
        out.push({ first: near, last: near, reasons: [reason], notes: [...notes, ...more, NEAR], status: "approximate" });
      }
    }
  }
  return out;
}

function solarDay(era, got, state, said) {
  check(era, got.year, state);
  const [month] = got[era.months], { rule } = era, kali = kaliOf(era, got.year, month, state);
  const [first, close] = solarMonth(rule, kali, month);
  const [after, afterClose] = solarMonth(rule, kali + Math.floor(month / 12), month % 12 + 1);
  const name = monthName(era.months, month), given = got.number ? `${got.number} ` : "";
  const way = { bengal: "Bengal", orissa: "Orissa", tamil: "the Tamil country", malabar: "Malabar" }[rule];
  const reasons = [`${given}${name}, ${era.name}, ${got.year} ${state}.`,
    `By the rule of ${way} the month began on ${shown(first)} and had ${after - first} days.`];
  if (got.number === null) return [{ first, last: after - 1, reasons, notes: said, status: close || afterClose ? "approximate" : "verified" }];
  if (got.number < 1 || got.number > after - first + (close || afterClose ? 1 : 0)) {
    throw new c.ImpossibleDate(`${name} ${got.year} had ${after - first} days`);
  }
  const jdn = first + got.number - 1, out = [{ first: jdn, last: jdn, reasons, notes: said, status: "verified" }];
  if (close) {
    const r = rules(rule), gone = mod(entry(kali, month, r.follows) - 0.25 + r.minutes / 1440, 1);
    const near = gone >= r.limit || (gone < HOUR && r.limit === 1) ? jdn - 1 : jdn + 1;
    out.push({ first: near, last: near, reasons: reasons.slice(0, 1), notes: [...said, NEAR], status: "approximate" });
  }
  return out;
}

function shown(jdn) {
  const [year, month, day] = c.fromJdn(jdn >= c.toJdn("gregorian", 1582, 10, 15) ? "gregorian" : "julian", jdn);
  return `${day} ${table("months").find(r => Number(r.month) === month).name} ${year}`;
}
