// Read a date as an English source writes it. The same program as
// python/historical_dates/reader.py: the notes are there. tools/agree_reader.py compares them.
import { table } from "./tables.mjs";
import * as c from "./calendars.mjs";
import * as east from "./east.mjs";
import * as f from "./feasts.mjs";
import * as indian from "./indian.mjs";
import * as other from "./other.mjs";
import * as regnal from "./regnal.mjs";

export class CannotRead extends Error {}

const MOST = 100;
const WORST = ["verified", "approximate", "disputed", "unverified"];
const FILLER = new Set("the of a on upon at ye in feast day saint being next is ys his s to wit".split(" "));
const ROMAN = { i: 1, v: 5, x: 10, l: 50, c: 100, d: 500, m: 1000 };
const mod = (a, n) => ((a % n) + n) % n;
const worst = list => list.reduce((a, b) => WORST.indexOf(b) > WORST.indexOf(a) ? b : a);
const title = text => text.replace(/[a-z]+/gi, w => w[0].toUpperCase() + w.slice(1).toLowerCase());
const unique = list => [...new Set(list)];
const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
const within = (word, ...list) => list.includes(word);

// Everything worked out from the tables is kept until other tables are loaded.
let cache = new Map(), cacheFor = null;
function once(name, make) {
  if (cacheFor !== table("feasts")) { cache = new Map(); cacheFor = table("feasts"); }
  if (!cache.has(name)) cache.set(name, make());
  return cache.get(name);
}

// Step 1. Tidy the words.

export function roman(word) {
  const letters = [...word.replaceAll("j", "i")];
  if (!letters.length || letters.some(x => !Object.hasOwn(ROMAN, x))) return null;
  const values = letters.map(x => ROMAN[x]);
  return values.reduce((sum, v, i) => sum + (values[i + 1] > v ? -v : v), 0);
}

const phrases = () => once("phrases", () => {
  const found = new Map();
  for (const row of table("words")) {
    const words = row.phrase.split(" ");
    if (!found.has(words[0])) found.set(words[0], []);
    found.get(words[0]).push([words, row.means.split(" ").filter(Boolean)]);
  }
  for (const rows of found.values()) rows.sort((a, b) => b[0].length - a[0].length);
  return found;
});

export function plain(text) {
  text = text.replace(/[Ææ]/g, "ae").replace(/[Þþ]/g, "th");
  text = text.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();
  text = text.replace(/[\u2018\u2019\u02bc`]/g, "'").replace(/[\u2010-\u2015]/g, "-");
  text = text.replace(/'s\b|s'(?= |$)/g, m => (m === "s'" ? "s" : ""));
  text = text.replaceAll("&", " and ").replaceAll("'", "");
  text = text.replace(/\b(\d{3,4})-(\d{1,2})(?![\d-])/g, "$1/$2");
  text = text.replace(/[^a-z0-9/-]+/g, " ");
  text = text.replace(/(?<!\d)-|-(?!\d)/g, " ");
  text = text.replace(/\b(\d+)(st|nd|rd|th|d|er|e|i?es?me|me)\b/g, "$1");   // 4th; the French 4e, 4me
  return text.split(" ").filter(Boolean);
}

const numerals = () => once("numerals", () => {
  const found = new Map();
  for (const row of table("numerals")) {
    if (!found.has(row.word)) found.set(row.word, {});
    found.get(row.word)[row.language] = [Number(row.value), row.use === "times"];
  }
  return found;
});

const SMALL_ROMAN = /^(?:[xvij]+|x?l[xvij]*|xc[xvij]*)$/;

// A number in words, or in parted Roman numerals, as one figure: "mil quatre cens et huit" is 1408.
export function joinNumbers(words) {
  const out = [];
  for (let i = 0; i < words.length;) {
    const word = words[i];
    let best = [0, i];
    for (const language of ["latin", "french", "spanish"]) {
      const found = numberAt(words, i, language);
      if (found[1] > best[1]) best = found;
    }
    let [value, end] = best;
    // A single word that the other tables explain stays as it is.
    if (end === i + 1 && (knownWords().has(word) || value >= 1000)) end = i;
    if (end > i) { out.push(String(value)); i = end; continue; }
    // "anno XX secundo", but not "anno XX, secundo idus"
    const unit = numerals().get(words[i + 1])?.latin?.[0] ?? 0;
    if (within(word, "xx", "xxx", "xl", "l", "lx") && unit > 0 && unit < 10 && !/^(?:kal|non|id|die|dies)/.test(words[i + 2] ?? "")) {
      out.push(String(roman(word) + unit));
      i += 2;
      continue;
    }
    // The French XLIIe.
    const ordinalE = word.endsWith("e") && word !== "le" && !phrases().has(word) && SMALL_ROMAN.test(word.slice(0, -1));
    out.push(ordinalE ? word.slice(0, -1) : word);
    i++;
  }
  return out;
}

// [value, where it ends] of the number that begins at word i. It ends at i if there is none.
// Thousands, hundreds, tens and units each stand once, so "primo nono" is two numbers.
function numberAt(words, i, language) {
  let thousand = 0, hundred = 0, ten = 0, unit = 0, end = i;
  for (;;) {
    const j = end > i && (within(words[end], "et", "and", "y") || (words[end] === "e" && language === "spanish")) ? end + 1 : end;
    if (j >= words.length) break;
    const word = words[j], [value, times] = numerals().get(word)?.[language] ?? [0, false];
    if (times && !hundred && !ten) { hundred = 100 * (unit || 1); unit = 0; }                 // cent; quatre cens
    else if (value >= 1000 && end === i) thousand = 1000;
    else if (end === i && /^m+[cd]*$/.test(word)) thousand = roman(word);                      // mcccc xxx
    else if (value >= 100 && value < 1000 && !hundred && !ten && !unit) hundred = value;
    else if (value >= 20 && value < 100 && !ten && !unit) ten = value;
    else if (value === 20 && unit === 4 && !ten && language === "french") { ten = 80; unit = 0; }   // quatre vingt
    else if (value === 10 && unit > 2 && !ten && language === "latin") ten = 10;               // tertio decimo
    else if (value >= 10 && value < 20 && !unit && (!ten || (language === "french" && within(ten, 60, 80)))) {
      ten += 10; unit = value - 10;                                                            // soixante dix
    } else if (value > 0 && value < 10 && !unit && !times) unit = value;
    else if (value || !thousand || ten || unit) break;
    else if (!hundred && thousand % 1000 === 0 && /^[cd]+$/.test(word)) hundred = roman(word);   // m cccc xxxvii
    else if (!hundred && /^[ivxj]+c$/.test(word)) hundred = 100 * roman(word.slice(0, -1));    // mil iiiic
    else if (SMALL_ROMAN.test(word)) return [thousand + hundred + roman(word), j + 1];
    else break;
    end = j + 1;
  }
  return [thousand + hundred + ten + unit, end];
}

// Words that may stand inside a form of words or the name of a place.
const NAMED = new Set(["our", "and", "lord", "king", "de", "du", "given", "from", ...FILLER]);

// Words of the names of the places the tables know: rome, holland.
const placeWords = () => once("places", () => new Set(table("reforms").flatMap(r => plain(`${r.place} ${r.name}`))));

// [the words, a note]: without the place and form of words that open a dating clause, as in "Datum Rome
// apud Sanctum Petrum vij id. Januarii" and "Florentie die 2 Febr. 1470". `first` is how many words stand
// before the first comma. Only words that no table knows are ever left out, and the answer says which.
function dropPlace(words, first) {
  let end = 0, at = false;
  for (let i = 0; i < words.length; i++) {
    const word = words[i];
    if (at && within(word, "saint", "s") && i + 1 < words.length) { i++; end = i + 1; continue; }   // apud Sanctum Petrum
    const place = i > 0 && placeWords().has(word) && words[0] === "given";                     // Dat. Rome
    if (!place && (number(word) || (knownWords().has(word) && !NAMED.has(word)))) break;
    if (place || !NAMED.has(word)) {
      if (!place && respell([word])[1].length) break;       // an old spelling of something known
      end = i + 1;
    }
    at = word === "at" || (at && FILLER.has(word));
  }
  const rest = words.slice(end), comma = end === first;
  const formal = words[0] === "given" && rest.length > 1;
  const dated = rest.some(w => month([w]) !== null) && (comma || rest[0] === "day" || words[0] === "at");
  if (!end || !(formal || dated || (words[0] === "at" && comma))) return [words, ""];
  const out = words.slice(within(words[0], "given", "at", "from") ? 1 : 0, end).join(" ");
  return [rest, `“${out}” is taken as the place, or a form of words, and is not used.`];
}

export function tidy(words) {
  const known = phrases(), out = [];
  for (let i = 0; i < words.length;) {
    const hit = (known.get(words[i]) ?? []).find(([old]) => same(words.slice(i, i + old.length), old));
    if (hit) { out.push(...hit[1]); i += hit[0].length; } else out.push(words[i++]);
  }
  return out;
}

function skeleton(word) {
  word = word.replaceAll("y", "i").replaceAll("w", "u").replaceAll("v", "u").replaceAll("ck", "k");
  word = word.replaceAll("c", "k").replaceAll("ph", "f").replace(/(.)\1/g, "$1");
  return word.endsWith("e") && word.length > 3 ? word.slice(0, -1) : word;
}

function distance(a, b) {
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let last = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const old = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, last + (a[i - 1] !== b[j - 1] ? 1 : 0));
      last = old;
    }
  }
  return row.at(-1);
}

const GRAMMAR = ("after before next last penultimate following preceding every each unless then term exchequer year day days week weeks "
  + "month feast saint and king queen reign the of on in lent advent domini grace lord our dated given kalends "
  + "nones ides pridie within from regni regis regine sovereign lady law").split(" ");
const alpha = word => /^[a-z]+$/.test(word);

const knownWords = () => once("known", () => {
  const words = new Set([...GRAMMAR, ...Object.keys(COUNTS), ...FILLER, ...f.DAYS, ...monthNames().keys()]);
  const add = list => list.forEach(w => words.add(w));
  for (const row of table("feasts")) {
    for (const column of ["names", "other_names", "titles"]) add(tidy(plain(row[column].replaceAll(";", " "))));
  }
  for (const row of table("rulers")) add(tidy(plain(`${row.name} ${row.aliases.replaceAll(";", " ")}`)));
  for (const row of table("around_feasts")) add(row.phrase.split(" "));
  for (const row of table("words")) add(row.phrase.split(" "));
  for (const row of table("law_terms")) words.add(row.term);
  return new Set([...words].filter(alpha).sort());
});

function respell(words) {
  const known = knownWords(), out = [], notes = [];
  for (const word of words) {
    if (known.has(word) || !alpha(word) || word.length < 4 || roman(word)) { out.push(word); continue; }
    const bones = skeleton(word);
    const allowed = bones.length < 5 ? 0 : bones.length < 8 ? 1 : 2;
    const near = [...known].filter(k => k.length > 3 && k[0] === word[0])
      .map(k => [distance(bones, skeleton(k)), k]).filter(([d]) => d <= allowed);
    const least = Math.min(...near.map(n => n[0]));
    const nearest = unique(near.filter(n => n[0] === least).map(n => tidy([n[1]]).join(" ")));
    if (nearest.length === 1) {
      out.push(...nearest[0].split(" ").filter(Boolean));
      if (nearest[0] !== word) notes.push(`“${word}” is read as “${nearest[0]}”.`);
    } else out.push(word);
  }
  return [out, notes];
}

const number = word => word === undefined ? null : /^\d+$/.test(word) ? Number(word) : roman(word);
const pared = words => words.filter(w => !FILLER.has(w));

// Step 2. Find the year.

const rulerNames = () => once("rulers", () => {
  const names = new Map();
  for (const row of table("rulers")) {
    for (const name of [row.name, ...row.aliases.split(";").filter(Boolean)]) {
      const words = pared(tidy(plain(name)));
      if (words.length > 1 && month(words.slice(0, 1)) !== null) continue;       // "Julii III" is also the third of July
      const n = roman(words.at(-1)), keys = [words.join(" ")];
      if (n) keys.push([...words.slice(0, -1), String(n)].join(" "));
      for (const key of keys) {
        if (!names.has(key)) names.set(key, []);
        if (!names.get(key).includes(row.id)) names.get(key).push(row.id);
      }
    }
  }
  return [...names].map(([k, ids]) => [k.split(" "), ids]).sort((a, b) => b[0].length - a[0].length);
});

const REIGN = new Set(["king", "queen", "reign", "year", "regni", "regis", "regine", "our", "lord", "lady",
  "sovereign", "pope", ...FILLER]);
REIGN.delete("saint"); REIGN.delete("feast");
// Before a number these belong to a saint: "St Edmund the King, 20 Edward I".
const NOT_BEFORE = ["king", "queen", "our", "lord", "lady", "sovereign", "pope"];

function matchName(words, i, name) {
  for (let n = 0; n < name.length; n++) {
    while (n && i < words.length && within(words[i], "the", "of", "pope", "at") && words[i] !== name[n]) i++;
    if (i >= words.length) return null;
    if (words[i] !== name[n] && !(roman(name[n]) && roman(words[i]) === roman(name[n]))) return null;   // iiij is iv
    i++;
  }
  return i;
}

function reignAlone(before, name, others) {
  if (before.includes("saint")) return false;
  if (before.some(w => within(w, "reign", "king", "queen"))) return true;
  const left = pared(others);
  return !left.length || (left.length === 1 && findGrace(left) !== null && !feastRows(name).length);
}

const realms = () => once("realms", () => new Set(table("words").filter(w => w.kind === "realm").map(w => w.means)));

function findRuler(words) {
  const marks = realms(), passes = word => REIGN.has(word) || marks.has(word);
  let best = null;
  for (const [name, ids] of rulerNames()) {
    for (let i = 0; i <= words.length - name.length; i++) {
      const end = matchName(words, i, name);
      if (end === null || (best && i < best.end && end > best.start)) continue;
      // "Mar" is Queen Mary only after a number, and where no other year is given.
      if (month(name) !== null && (!i || !number(words[i - 1]) || findGrace(words))) continue;
      let left = i, right = end, numbers = [];
      let j = i - 1;
      while (j >= 0 && passes(words[j])) j--;
      // "Eugenii pape quarti anno secundo": a number that "year" brings in comes first.
      while (marks.has(words[right]) && words[right + 1] === "year") right++;
      if (words[right] === "year" && small(words[right + 1])) {
        numbers = [small(words[right + 1])]; right += 2;
      } else if (j >= 0 && small(words[j])) {
        numbers = [small(words[j])]; left = j;
        if (j >= 2 && words[j - 1] === "and" && small(words[j - 2])) {
          numbers = [small(words[j - 2]), small(words[j])]; left = j - 2;
        }
      } else if (right < words.length) {
        j = right;
        while (j < words.length && passes(words[j])) j++;
        if (j < words.length && small(words[j]) && month(words.slice(j + 1, j + 2)) === null) {
          numbers = [small(words[j])]; right = j + 1;
        }
      }
      const loose = left < i ? NOT_BEFORE : [];
      while (left > 0 && words[left - 1] !== "day" && !loose.includes(words[left - 1])
        && (passes(words[left - 1]) || words[left - 1] === "beginning")) left--;
      const others = [...words.slice(0, left), ...words.slice(right)];
      if (!numbers.length && !reignAlone(words.slice(0, i), name, others)) continue;
      const some = numbers.length > 0;
      if (!best || (some && !best.numbers.length) || (some === best.numbers.length > 0 && i > best.start)) {
        best = { ids, numbers, others, start: i, end };
      }
    }
  }
  return best;
}

function findGrace(words) {
  for (let i = words.length - 1; i >= 0; i--) {
    const whole = /^(\d{3,4})(?:\/(\d{1,4}))?$/.exec(words[i]);
    let year = whole ? Number(whole[1]) : null, second = null;
    if (!whole && words[i].length > 3 && (roman(words[i]) ?? 0) > 300) year = roman(words[i]);
    if (year === null) continue;
    if (whole?.[2]) {
      if (!String(year + 1).endsWith(whole[2])) {
        throw new CannotRead(`${words[i]} is not a pair of years that follow each other`);
      }
      second = year + 1;
    }
    let left = i, right = i + 1;
    while (left > 0 && within(words[left - 1], "year", "ad", "domini", "lord", "our", "grace", "of", "in", "the")) left--;
    while (right < words.length && within(words[right], "ad", "domini")) right++;
    return { year, second, others: [...words.slice(0, left), ...words.slice(right)] };
  }
  return null;
}

const makeWindow = ([first, last], reason, assumption = "", status = "verified") =>
  ({ first, last, reason, assumption, status });

const beginsName = code => table("year_styles").find(r => r.begins === code).name;

// [first, last] JDN of a year of grace begun in one of the ways in year_styles.csv.
export function yearSpan(begins, year, kept) {
  const nextYear = () => kept.onOrAfter(year + 1, 1, 1) - 1;
  if (begins === "01-01") return [kept.onOrAfter(year, 1, 1), nextYear()];
  if (begins === "easter-late") return [kept.onOrAfter(year + 1, 1, 1), kept.easter(year + 1) - 1];
  if (begins === "easter-early") return [kept.easter(year), nextYear()];
  let first, last;
  if (begins === "easter") {
    first = kept.easter(year);
    last = kept.easter(year + 1) - 1;
  } else {
    const [m, day] = begins.split("-").map(Number);
    const start = within(begins, "12-25", "03-25-before", "09-01-before") ? year - 1 : year;
    first = kept.onOrAfter(start, m, day);
    last = kept.onOrAfter(start + 1, m, day) - 1;
    if (start < year) return [first, last];
  }
  const rows = table("year_begins").filter(r => r.place === kept.place);
  if (rows.some(r => r.begins === begins && r.used_until === String(year))
    && rows.some(r => r.begins === "01-01" && r.used_from === String(year + 1))) last = nextYear();
  return [first, last];
}

function graceWindows(year, second, begins, kept) {
  if (second) {
    return [makeWindow(yearSpan("03-25", year, kept),
      `${oldYear(year + 1)} is the year from 25 March ${year} to 24 March ${second}.`)];
  }
  if (begins === "01-01") return [makeWindow(yearSpan(begins, year, kept), "")];
  if (begins) {
    if (!table("year_styles").some(r => r.begins === begins)) throw new CannotRead(`a year begun on ${begins} is not known here`);
    return [makeWindow(yearSpan(begins, year, kept), "", `The year was begun ${beginsName(begins)}.`)];
  }
  const rows = table("year_begins").filter(r => r.place === kept.place
    && Number(r.used_from || -9999) <= year && year <= Number(r.used_until || 9999));
  const others = rows.filter(r => r.begins !== "01-01");
  if (!others.length) {
    let note = "", status = "verified";
    if (!rows.length) {
      note = `When the year then began in ${kept.name} is not recorded here. It is taken to begin on 1 January.`;
    } else {
      status = rows[0].status;
      if (rows[0].note) {
        return [{ ...makeWindow(yearSpan("01-01", year, kept), "", `${rows[0].note}.`, status), settled: kept.easter(year) }];
      }
    }
    return [makeWindow(yearSpan("01-01", year, kept), "", note, status)];
  }
  const customs = unique(others.map(r => beginsName(r.begins))).join(", or ");
  return [makeWindow(yearSpan("01-01", year, kept), "", "The year is given as if it began on 1 January. "
    + `In ${kept.name} it then usually began ${customs}.`),
  ...others.map(r => ({ ...makeWindow(yearSpan(r.begins, year, kept), "", `The year was begun ${beginsName(r.begins)}, `
    + `as was then usual in ${kept.name}.${r.note ? ` ${r.note}.` : ""}`, r.status), custom: true }))];
}

// Years of the Spanish era, or from the Creation.
function findEra(words) {
  const names = table("eras").flatMap(row => row.phrases.split(";").map(p => [p.split(" "), row]));
  for (const [parts, row] of names.sort((a, b) => b[0].length - a[0].length)) {
    for (let i = 0; i <= words.length - parts.length; i++) {
      if (!same(words.slice(i, i + parts.length), parts)) continue;
      let after = i + parts.length;
      while (within(words[after], "of", "de")) after++;
      for (const at of [after, i - 1]) {        // the number may stand on either side
        const year = number(words[at]);
        if (year && year > 99) {
          return { row, year, others: [...words.slice(0, Math.min(i, at)), ...words.slice(Math.max(i + parts.length, at + 1))] };
        }
      }
    }
  }
  return null;
}

function eraWindow({ row, year }) {
  const kept = f.style(row.calendar), [first, last] = yearSpan(row.begins, year + Number(row.ad_less_era), kept);
  return makeWindow([first, last], `The year ${year} of ${row.name} ran from ${longDate(kept, first)} to ${longDate(kept, last)}.`);
}

function findIndiction(words) {
  const i = words.indexOf("indiction");
  if (i < 0) return null;
  let found, others;
  if (i + 1 < words.length && number(words[i + 1])) {
    found = number(words[i + 1]); others = [...words.slice(0, i), ...words.slice(i + 2)];
  } else if (i && number(words[i - 1])) {
    found = number(words[i - 1]); others = [...words.slice(0, i - 1), ...words.slice(i + 1)];
  } else throw new CannotRead("the indiction has no number");
  if (found > 15) throw new CannotRead("indictions run only from 1 to 15");
  return { found, others };
}

// The parts of each window that fall in the indiction, by each way of beginning it.
function indictionWindows(windows, wanted) {
  const kept = f.style("julian"), out = [];
  for (const window of windows) {
    const cuts = new Set([window.first, window.last + 1]), kinds = [];
    for (const row of table("indictions")) {
      const [m, day] = row.begins.split("-").map(Number);
      for (let y = kept.date(window.first)[0] - 1; y <= kept.date(window.last)[0]; y++) {
        const first = kept.jdn(y, m, day), last = kept.jdn(y + 1, m, day) - 1;
        if (mod((m === 1 ? y : y + 1) + 2, 15) + 1 === wanted && first <= window.last && last >= window.first) {
          kinds.push([Math.max(first, window.first), Math.min(last, window.last), row.name]);
          cuts.add(kinds.at(-1)[0]).add(kinds.at(-1)[1] + 1);
        }
      }
    }
    const sorted = [...cuts].sort((a, b) => a - b);
    for (let i = 0; i + 1 < sorted.length; i++) {
      const [first, end] = [sorted[i], sorted[i + 1]];
      const names = unique(kinds.filter(([a, b]) => a <= first && end - 1 <= b).map(k => k[2]));
      if (names.length) {
        out.push(makeWindow([first, end - 1], window.reason,
          [window.assumption, `Indiction ${wanted} fits ${names.join(" and ")}.`].filter(Boolean).join(" "), window.status));
      }
    }
  }
  if (!out.length) throw new CannotRead(`no part of that year was in indiction ${wanted}`);
  return out;
}

function regnalWindow(id, numbers) {
  const name = regnal.ruler(id).name;
  let label = `${numbers.join(" & ")} ${name}`, statute = "", found;
  try {
    if (!numbers.length) { found = regnal.wholeReign(id); label = `The reign of ${name}`; }
    else found = regnal.regnalYear(id, ...numbers);
  } catch (error) {
    if (!(error instanceof regnal.NoSuchYear)) throw error;
    found = twoYears(id, numbers);
    if (!found) throw new CannotRead(sentence(error.message));
    statute = "Two years joined are taken as the citation of a statute, from a session that ran through parts of both.";
  }
  const [first, last, rows] = found;
  if (last === null) throw new CannotRead(`${name} is still reigning: give a year of the reign`);
  const kept = f.style(regnal.ruler(id).place);
  const notes = [...rows.filter(r => r.note && r.status !== "verified").map(r => `${r.note}.`),
    ...rows.filter(r => r.other_source).map(r => `${r.other_source}.`)];
  return makeWindow([first, last], `${label} ran from ${longDate(kept, first)} to ${longDate(kept, last)}.`,
    [statute, ...notes].filter(Boolean).join(" "), worst(rows.map(r => r.status)));
}

// The same year as the ruler's own records count it, where they are known to differ.
const COUNTS = { main: "as king", imperial: "as emperor", sicilian: "as king of Sicily", jerusalem: "as king of Jerusalem",
  hungarian: "as king of Hungary", bohemian: "as king of Bohemia" };
const small = word => { const n = number(word ?? ""); return n && n < 100 ? n : null; };
const joined = (...parts) => parts.filter(Boolean).join(" ");

// [[[count, number], ...], the other words]: "imperii 3" is the third year as emperor.
function findCounts(all) {
  const found = new Map(), words = [...all];
  all.forEach((word, i) => {
    if (!Object.hasOwn(COUNTS, word)) return;
    let j = i + 1, start, end;
    while (within(words[j], "year", "vero", "regni", "our", "the", "of")) j++;
    if (j < words.length && small(words[j]) && !within(words[j + 1], "kalends", "nones", "ides")) {
      found.set(word, small(words[j])); [start, end] = [i, j + 1];
    } else if (i && small(words[i - 1])) {
      found.set(word, small(words[i - 1])); [start, end] = [i - 1, i + 1];
    } else throw new CannotRead(`the number of the year ${COUNTS[word]} is missing`);
    words.fill(null, start, end);
  });
  return [[...found], words.filter(w => w !== null)];
}

function countWindow(id, count, wanted) {
  const { name, place } = regnal.ruler(id), years = regnal.series(id, count), kept = f.style(place);
  if (!years.has(wanted)) {
    throw new CannotRead(!years.size ? `no years ${COUNTS[count]} are recorded for ${name}`
      : `${name} had no year ${wanted} ${COUNTS[count]}: the years run from ${Math.min(...years.keys())} to ${Math.max(...years.keys())}`);
  }
  const [first, last, row] = years.get(wanted);
  return makeWindow([first, last], `Year ${wanted} of ${name} ${COUNTS[count]} ran from ${longDate(kept, first)} to ${longDate(kept, last)}.`,
    row.note && row.status !== "verified" ? `${row.note}.` : "", row.status);
}

const noteWindow = (w, note) => ({ ...w, assumption: joined(w.assumption, note) });

// The days a regnal year could cover, when its ruler may have counted in more than one way.
// Each of two numbers must hold for the day meant. `apart` gives the days that fit either.
function reignWindows(id, numbers, counts, apart = false) {
  let own = numbers.length || !counts.length ? joinWindows([regnalWindow(id, numbers), ...recordsWindow(id, numbers)]) : [];
  if (numbers.length === 1 && !counts.length && regnal.series(id, "imperial").has(numbers[0])) {
    const other = countWindow(id, "imperial", numbers[0]);
    if (other.first > own.at(-1).last) {
      own = [...own.map(w => noteWindow(w, "The year is taken as counted from the beginning of the reign as king.")),
        noteWindow(other, "The year is taken as counted from the crowning as emperor.")];
    }
  }
  if (apart) {
    return [...own, ...counts.map(([count, wanted]) => countWindow(id, count, wanted))].map(w => ({
      ...noteWindow(w, "The numbers of the years do not agree with each other, so one of them is wrong."), status: "disputed" }));
  }
  for (const [count, wanted] of counts) {
    const next = countWindow(id, count, wanted);
    const both = own.map(w => makeWindow([Math.max(w.first, next.first), Math.min(w.last, next.last)], `${w.reason} ${next.reason}`,
      joined(w.assumption, next.assumption), worst([w.status, next.status]))).filter(w => w.first <= w.last);
    if (own.length && !both.length) return reignWindows(id, numbers, counts, true);
    own = both.length ? both : [next];
  }
  return own;
}

// Two ways of counting that overlap make one longer year.
function joinWindows(windows) {
  const [one, two] = windows;
  if (!two || two.first > one.last) return windows;
  return [makeWindow([Math.min(one.first, two.first), Math.max(one.last, two.last)], `${one.reason} ${two.reason}`,
    joined(one.assumption, two.assumption), worst([one.status, two.status]))];
}

function recordsWindow(id, numbers) {
  const found = numbers.length === 1 ? regnal.series(id, "records").get(numbers[0]) : null;
  if (!found) return [];
  const { name, place } = regnal.ruler(id), kept = f.style(place), [first, last, row] = found;
  return [makeWindow([first, last], `${numbers[0]} ${name}, as his records count it, ran from ${longDate(kept, first)} to ${longDate(kept, last)}.`,
    `${row.note || `The records of ${name} number the year so at that time`}.`, row.status)];
}

function twoYears(id, numbers) {
  const years = regnal.series(id);
  if (numbers.length !== 2 || numbers[1] !== numbers[0] + 1 || !numbers.every(n => years.has(n))) return null;
  const [one, two] = numbers.map(n => years.get(n));
  return [one[0], two[1], [one[2], two[2]]];
}

// Step 3. Turn the other words into days.

const makeRule = (days, reason, assumptions = [], status = "verified", usual = true) => ({ days, reason, assumptions, status, usual });
const but = (rule, days, reason, more = [], status = "verified") =>
  makeRule(days, reason, [...rule.assumptions, ...more.filter(Boolean)], worst([rule.status, status]), rule.usual);

const weekday = word => { const i = f.DAYS.indexOf(word); return i < 0 ? null : i; };

function monthNames() {
  return once("months", () => {
    const names = new Map();
    for (const row of table("months").filter(r => r.calendar === "julian")) {
      for (const name of [row.name.toLowerCase(), ...row.abbreviations.split(";")]) names.set(name, Number(row.month));
    }
    return names;
  });
}
const month = words => words.length === 1 ? monthNames().get(words[0]) ?? null : null;
const monthName = n => table("months").find(r => Number(r.month) === n).name;
const without = (words, ...list) => words.filter(w => !list.includes(w));

function readMonthDay(words, kept) {
  words = without(words, "the", "of", "on", "day", "in", "month", "a", "upon");
  if (words.includes("intrante") || words.includes("exeunte")) return readHalfMonth(words, kept);
  if (words.length === 1 && month(words)) {
    const m = month(words);
    return [makeRule(year => [[kept.jdn(year, m, 1),
      kept.jdn(year, m, c.daysInMonth(kept.calendar(year, m, 1), year, m))]], "")];
  }
  if (words.length === 2 && within(words[0], "last", "penultimate") && month(words.slice(1))) {
    const m = month(words.slice(1)), back = words[0] === "last" ? 1 : 2;
    return [makeRule(year => {
      const jdn = kept.jdn(year, m, c.daysInMonth(kept.calendar(year, m, 1), year, m)) + 1 - back;
      return [[jdn, jdn]];
    }, "")];
  }
  if (words.length !== 2) return null;
  let m = month(words.slice(1)), day = number(words[0]);
  if (m === null) { m = month(words.slice(0, 1)); day = number(words[1]); }
  if (m === null || !day) return null;
  const longest = kept.parts.some(p => p[0] === "swedish") ? 30 : 29;      // Sweden once had a 30 February
  if (day > 31 || (m !== 2 && day > c.daysInMonth("julian", 1300, m)) || (day > longest && m === 2)) {
    throw new CannotRead(`${monthName(m)} has no ${ordinal(day)} day`);
  }
  return [makeRule(year => { const jdn = kept.fixed(year, m, day); return [[jdn, jdn]]; }, "")];
}

// The third day exeunte September: counted back from the end. Nicolas, pp. 32, 119.
function readHalfMonth(words, kept) {
  const back = words.includes("exeunte");
  const rest = without(words, back ? "exeunte" : "intrante", "die", "mense", "mensis");
  const m = month(rest.slice(1)), count = number(rest[0]);
  if (rest.length !== 2 || !m || !count) return null;
  if (count > 16) throw new CannotRead("the days of a part of a month were numbered only to 15 or 16");
  return [makeRule(year => {
    const longest = c.daysInMonth(kept.calendar(year, m, 1), year, m);
    const jdn = kept.jdn(year, m, back ? longest + 1 - count : count);
    return [[jdn, jdn]];
  }, back ? "The days of the second part of the month were counted back from its last day, which was the first."
    : "The days of the first part of the month had their usual numbers.")];
}

function readRomanDay(words, kept) {
  words = without(words, "the", "of", "on", "before", "day");
  const where = words.flatMap((w, i) => within(w, "kalends", "nones", "ides") ? [i] : []);
  if (where.length !== 1 || where[0] > 1 || words.length !== where[0] + 2 || !month(words.slice(-1))) return null;
  const mark = words[where[0]], m = month(words.slice(-1)), before = where[0] ? words[0] : "";
  const count = !before ? 1 : before === "pridie" ? 2 : number(before);
  if (!count) return null;
  const long = within(m, 3, 5, 7, 10);
  const base = { kalends: 1, nones: long ? 7 : 5, ides: long ? 15 : 13 }[mark];
  if (count > { nones: long ? 6 : 4, ides: 8, kalends: 19 }[mark]) {
    throw new CannotRead(`there was no day ${count} before the ${title(mark)} of ${monthName(m)}`);
  }
  const days = year => {
    const start = kept.jdn(year, m, base);
    const jdn = mark === "kalends" && count > 1 && m === 1 ? kept.jdn(year, 12, 33 - count) : start - count + 1;
    return [[jdn, jdn]];
  };
  const reason = count === 1 ? `The ${title(mark)} of ${monthName(m)} is day ${base} of the month.`
    : `Counted back from the ${title(mark)} of ${monthName(m)}, with both ends counted.`;
  return [makeRule(days, reason, m === 3 && mark === "kalends" && count >= 6
    ? ["In a leap year the sixth day before the Kalends of March was counted twice. Here every day has its own number."]
    : [])];
}

const feastNames = () => once("feast names", () => {
  const found = new Map();
  table("feasts").forEach((row, n) => ["names", "other_names"].forEach((column, rank) => {
    for (const name of [...row[column].split(";"), rank === 0 ? row.name : ""].filter(Boolean)) {
      const words = tidy(plain(name));
      for (const key of new Set([words.join(" "), pared(words).join(" ")])) {
        if (!key) continue;
        if (!found.has(key)) found.set(key, []);
        if (!found.get(key).some(([r, k]) => r === rank && k === n)) found.get(key).push([rank, n]);
      }
    }
  }));
  for (const list of found.values()) list.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  return found;
});

const allTitles = () => once("titles", () => new Set(["and", ...table("feasts").flatMap(r => r.titles.split(/[; ]/).filter(Boolean))]));

// Every feast the words can name, the usual ones first.
const feastRows = words => rankedFeasts(words).map(found => found.row);

function rankedFeasts(words) {
  const names = feastNames(), rows = table("feasts"), bare = pared(words);
  const loose = bare.length > 1 ? bare : without(bare, "holy");
  for (const attempt of [words, without(words, "the", "feast", "of", "on"), loose]) {
    const hit = names.get(attempt.join(" "));
    if (hit && attempt.length) return hit.map(([rank, n]) => ({ row: rows[n], usual: rank === 0, extra: "" }));
  }
  for (const strict of [true, false]) {
    for (let size = loose.length - 1; size > 0; size--) {
      const found = [], more = without(loose.slice(size), "and");
      for (const [rank, n] of names.get(loose.slice(0, size).join(" ")) ?? []) {
        const titles = rows[n].titles.split(/[; ]/).filter(Boolean);
        const missing = more.filter(w => !titles.includes(w));
        if (!missing.length || (!strict && titles.length && more.every(w => allTitles().has(w)))) {
          found.push({ row: rows[n], usual: rank === 0, extra: strict ? "" : missing.join(" ") });
        }
      }
      if (found.length) return found;
    }
  }
  if (loose.length > 1 && within(loose[0], "apostle", "apostles", "archangel", "king", "bishop", "abbot", "virgin",
    "evangelist")) return rankedFeasts([...loose.slice(1), loose[0].replace(/s+$/, "")]);
  if (loose.length > 1 && loose.at(-1) === "apostles") return rankedFeasts([...loose.slice(0, -1), "apostle"]);
  return [];
}

function readFeast(words, kept) {
  const found = rankedFeasts(words);
  const rules = found.map(({ row, usual, extra }) => {
    const notes = [];
    if (found.length > 1) notes.push(`The feast meant is ${row.name}.${usual ? "" : " The name more often means another."}`);
    if (extra) notes.push(`The title “${extra}” is not recorded here for ${row.name}.`);
    if (row.status === "unverified") notes.push(`No source has been found yet for the day of ${row.name}.`);
    if (row.status === "disputed") notes.push(`The sources differ. ${row.other_source}.`);
    return makeRule(year => { const jdn = f.feastDay(row, year, kept); return jdn === null ? [] : [[jdn, jdn]]; },
      `${sentence(row.name)} is ${ruleInWords(row.rule)}.`, notes, row.status, usual);
  });
  return rules.length ? rules : null;
}

function ruleInWords(rule) {
  const words = rule.split(" ");
  if (rule === "easter+0") return "the first Sunday after the full moon of spring";
  if (words[0].startsWith("easter")) {
    const days = Number(words[0].slice(6)), n = Math.abs(days);
    const span = n % 7 === 0 ? `${n / 7} week${n > 7 ? "s" : ""}` : `${n} day${n > 1 ? "s" : ""}`;
    return `${span} ${days < 0 ? "before" : "after"} Easter Day`;
  }
  if (f.DAYS.includes(words[0])) {
    const [m, day] = words[2].split("-").map(Number);
    return `the ${words[3] ? `${ordinal(Number(words[3]))} ` : ""}${title(words[0])} `
      + `${words[1] === "nearest" ? "nearest to" : "after"} ${day} ${monthName(m)}`;
  }
  const say = text => { const [m, day] = text.split("-").map(Number); return `${day} ${monthName(m)}`; };
  return say(words[0]) + (words.includes("leap") ? `, or ${say(words[2])} in a leap year` : "");
}

const around = () => once("around", () => {
  const found = new Map();
  for (const row of table("around_feasts")) {
    const phrase = tidy(row.phrase.split(" ")).join(" ");
    if (!found.has(phrase)) found.set(phrase, []);
    const same = found.get(phrase);
    if (!same.some(r => r.kind === row.kind && r.from === row.from && r.to === row.to)) same.push(row);
  }
  return [...found].map(([k, rows]) => [k.split(" "), rows]).sort((a, b) => b[0].length - a[0].length);
});

function shift(rules, row) {
  const a = Number(row.from), b = Number(row.to);
  return rules.flatMap(rule => {
    if (row.kind === "week") {
      return [but(rule, year => rule.days(year).map(([first]) => {
        const start = first - (c.weekday(first) + 1) % 7;
        return [start, start + 6];
      }), rule.reason, [row.note], row.status)];
    }
    const out = [but(rule, year => rule.days(year).map(([first]) => [first + a, first + b]),
      `${rule.reason} ${sentence(row.name)} is ${shiftInWords(a, b)}.`)];
    if (a === -1 && b === -1) {
      out.push(but(rule, year => rule.days(year).filter(([first]) => c.weekday(first) === 0)
        .map(([first]) => [first - 2, first - 2]), `${rule.reason} The feast fell on a Monday.`,
      ["The vigil was kept on the Saturday, not the Sunday."]));
    }
    return out;
  });
}

function shiftInWords(a, b) {
  if (a !== b) return "from the feast itself to the seventh day after it";
  const days = Math.abs(a);
  return `${days === 1 ? "the day" : `${days} days`} ${a < 0 ? "before" : "after"} it`;
}

function readAround(words, kept) {
  words = without(words, "the");
  const cut = words.lastIndexOf("in");
  if (words[0] === "from" && cut > 0) words = [...words.slice(cut + 1), ...words.slice(1, cut)];   // from Easter in three weeks
  for (const [phrase, rows] of around()) {
    const n = phrase.length;
    if (words.length <= n) continue;
    if (same(words.slice(0, n), phrase)) {
      let rest = words.slice(n);
      while (rest.length && within(rest[0], "of", "after", "from", "the", "to", "feast", "next", "day")) rest = rest.slice(1);
      const rules = rest.length ? readDays(rest, kept) : null;
      if (rules) return rows.flatMap(row => shift(rules, row));
    }
    if (same(words.slice(-n), phrase)) {
      const rules = readFeast(words.slice(0, -n), kept);
      if (rules) return rows.flatMap(row => shift(rules, row));
    }
  }
  return null;
}

function readSpan(words, kept) {
  const names = new Map(around().filter(([p, r]) => p.length === 1 && r[0].kind === "shift"
    && Math.abs(Number(r[0].from)) === 1).map(([p, r]) => [p[0], Number(r[0].from)]));
  const shifts = [];
  let i = 0;
  while (i < words.length && (names.has(words[i]) || within(words[i], "the", "feast", "day", "and", "on", "of", "in"))) {
    if (names.has(words[i])) shifts.push(names.get(words[i]));
    else if (within(words[i], "feast", "day") && !words.slice(Math.max(0, i - 2), i).includes("of")) shifts.push(0);
    i++;
  }
  if (new Set(shifts).size < 2) return null;
  let rest = words.slice(i), extra = 0;
  if (rest.length > 4 && within(rest.at(-1), "following", "after") && within(rest.at(-2), "day", "days")
    && number(rest.at(-3)) && rest.at(-4) === "and") { extra = number(rest.at(-3)); rest = rest.slice(0, -4); }
  const rules = readFeast(rest, kept);
  if (!rules) return null;
  const a = Math.min(...shifts), b = Math.max(...shifts) + extra;
  const offset = d => d === 0 ? "the feast" : `${shiftInWords(d, d).slice(0, -3)} the feast`;
  return rules.map(rule => but(rule, year => rule.days(year).map(([x]) => [x + a, x + b]),
    `${rule.reason} The words cover ${b - a + 1} days, from ${offset(a)} to ${offset(b)}.`));
}

function readCounted(words, kept) {
  words = without(words, "the");
  if (words.length === 4 && words[0] === "last" && within(words[2], "in", "of") && month(words.slice(3))) {
    return readLastWeekday(weekday(words[1]), month(words.slice(3)), kept);
  }
  const count = words.length ? number(words[0]) : null;
  if (!count || words.length < 3) return null;
  const unit = words[1], day = weekday(unit), rest = without(words.slice(2), "next");
  if (within(unit, "day", "days", "week", "weeks") && within(rest[0], "after", "before", "from")) {
    const rules = readDays(rest.slice(1), kept);
    const step = count * (unit.startsWith("week") ? 7 : 1) * (rest[0] === "before" ? -1 : 1);
    return rules && rules.map(rule => but(rule, year => rule.days(year).map(([x, y]) => [x + step, y + step]),
      `${rule.reason} The day meant is ${shiftInWords(step, step)}.`));
  }
  const season = within(rest[0], "in", "of") ? seasonOf(rest.slice(1)) : null;
  if (season && (unit === "week" || day === 6)) {
    const week = unit === "week", most = season.name === "lent" ? 6 : 4, name = title(season.name);
    if (count > most) throw new CannotRead(`there are only ${most} ${week ? "weeks" : "Sundays"} in ${name}`);
    return [makeRule(year => {
      const start = f.place(season.weeks, year, kept) + 7 * count - 7;
      return [[start, start + (week ? 6 : 0)]];
    }, `The first Sunday in ${name} is ${ruleInWords(season.weeks)}.`, week ? [`${season.note}.`] : [])];
  }
  if (day === null) return null;
  if (within(rest[0], "after", "before")) {
    const rules = readDays(rest.slice(1), kept);
    return rules && rules.map(rule => near(rule, day, rest[0], count));
  }
  const m = within(rest[0], "in", "of") ? month(rest.slice(1)) : null;
  if (!m) return null;
  return [makeRule(year => {
    const first = kept.jdn(year, m, 1), jdn = first + mod(day - first, 7) + 7 * count - 7;
    return kept.date(jdn)[1] === m ? [[jdn, jdn]] : [];
  }, "")];
}

// The last Friday in October.
function readLastWeekday(day, m, kept) {
  if (day === null) return null;
  return [makeRule(year => {
    const last = kept.jdn(year + (m === 12 ? 1 : 0), m % 12 + 1, 1) - 1, jdn = last - mod(last - day, 7);
    return [[jdn, jdn]];
  }, "")];
}

const seasonOf = words => words.length === 1 ? table("seasons").find(r => r.name === words[0]) ?? null : null;

// Lent; Advent.
function readSeason(words, kept) {
  const row = seasonOf(without(words, "the"));
  return row && [makeRule(year => [[f.place(row.begins, year, kept), f.place(row.ends, year, kept)]],
    `${title(row.name)} began ${row.begins.startsWith("easter") ? "" : "on "}${ruleInWords(row.begins)}.`)];
}

function near(rule, day, side, count = 1) {
  const days = year => rule.days(year).map(([first, last]) => {
    const jdn = side === "after" ? last + 1 + mod(day - last - 1, 7) + 7 * count - 7
      : first - 1 - mod(first - 1 - day, 7) - 7 * count + 7;
    return [jdn, jdn];
  });
  return but(rule, days, `${rule.reason} The day meant is the ${count > 1 ? `${ordinal(count)} ` : ""}${
    c.WEEKDAYS[day]} ${side} it, not counting the day itself.`.trimStart());
}

function readWeekday(words, kept) {
  const day = words.length ? weekday(words[0]) : null;
  if (day === null) {
    return words.length > 1 && weekday(words.at(-1)) !== null && !readAround(words, kept)
      ? readWeekday([words.at(-1), ...words.slice(0, -1)], kept) : null;
  }
  let rest = words.slice(1);
  while (rest.length && within(rest[0], "next", "the", "on", "being")) rest = rest.slice(1);
  if (!rest.length) return null;
  if (within(rest[0], "after", "before", "following", "preceding")) {
    const side = { following: "after", preceding: "before" }[rest[0]] ?? rest[0];
    const rules = readDays(rest.slice(1), kept);
    return rules && rules.map(rule => near(rule, day, side));
  }
  const rules = readDays(rest, kept);
  return rules && rules.map(rule => but(rule, year => rule.days(year).flatMap(([x, y]) => {
    const out = [];
    for (let jdn = x + mod(day - x, 7); jdn <= y; jdn += 7) out.push([jdn, jdn]);
    return out;
  }), rule.reason));
}

function readTerm(words, kept) {
  if (!words.includes("term")) return null;
  const names = words.filter(w => !FILLER.has(w) && !within(w, "term", "law"));
  const name = names.length === 1 ? names[0] : "";
  const known = table("law_terms").map(r => r.term);
  if (names.length > 1 && names.some(w => known.includes(w))) {
    throw new CannotRead(`these words, beside the law term, are not known here: “${names.filter(w => !known.includes(w)).join(" ")}”`);
  }
  if (!known.includes(name)) throw new CannotRead("the law terms were Hilary, Easter, Trinity and Michaelmas");
  return termRules(name, kept);
}

function termRules(name, kept) {
  return table("law_terms").filter(r => r.term === name).map(row => makeRule(year => Number(row.used_from || 0) <= year && year <= Number(row.used_until || 9999)
    ? [[f.place(row.begins, year, kept), f.place(row.ends, year, kept)]] : [],
  `${title(name)} term, by the rule then in force. ${row.not_sat}`.trim()));
}

function readEvery(words, kept) {
  if (words.length !== 2 || !within(words[0], "every", "each") || weekday(words[1]) === null) return null;
  const day = weekday(words[1]);
  return [makeRule(year => {
    const first = kept.jdn(year, 1, 1), last = kept.jdn(year, 12, 31), out = [];
    for (let jdn = first + mod(day - first, 7); jdn <= last; jdn += 7) out.push([jdn, jdn]);
    return out;
  }, "")];
}

const UNLESS = "unless it be is falls fall a an on the then in which that case next following or and if when to".split(" ");

function readUnless(words, kept) {
  if (!words.includes("unless")) return null;
  const cut = words.indexOf("unless");
  const rules = readDays(words.slice(0, cut), kept);
  const named = words.slice(cut).map(weekday).filter(d => d !== null);
  if (!rules || named.length < 2 || words.slice(cut).some(w => weekday(w) === null && !UNLESS.includes(w))) return null;
  const bad = named.slice(0, -1), then = named.at(-1);
  return rules.map(rule => but(rule, year => rule.days(year).map(([x, y]) => {
    const moved = x + mod(then - x, 7);
    return bad.includes(c.weekday(x)) ? [moved, moved] : [x, y];
  }), `${rule.reason} If that day is a ${bad.map(d => c.WEEKDAYS[d]).join(" or ")}, the ${c.WEEKDAYS[then]} after it is taken.`
    .trimStart()));
}

function readOld(words, kept) {
  if (words[0] !== "old" || words.length < 2 || !kept.moved) return null;
  const rules = readDays(words.slice(1), f.style(kept.place, true));
  return rules && rules.map(rule => but(rule, year => year > 1752 ? rule.days(year) : [], rule.reason,
    ["“Old” is taken to mean eleven days later than the day in the New Style."]));
}

function readExactFeast(words, kept) {
  const key = without(words, "the", "feast", "of");
  return feastNames().has(key.join(" ")) ? readFeast(key, kept) : null;
}

// The day of the month, and the other words, of a date that gives its day twice.
function splitBoth(words, kept) {
  for (let cut = 1; cut < words.length; cut++) {
    for (let [one, two] of [[words.slice(cut), words.slice(0, cut)], [words.slice(0, cut), words.slice(cut)]]) {
      while (two.length && within(two.at(-1), "to", "wit", "on", "the")) two = two.slice(0, -1);
      while (two.length && within(two[0], "to", "wit")) two = two.slice(1);
      try {
        const dated = readRomanDay(one, kept) || readMonthDay(one, kept);
        const named = dated && pared(one).length > 1 && readDays(two, kept);
        if (named) return [dated, named];
      } catch (error) {
        if (!(error instanceof CannotRead)) throw error;
      }
    }
  }
  return null;
}

// Tuesday before Midsummer, 20 June: two ways of naming what must be the same day.
function readBoth(words, kept) {
  const parts = splitBoth(words, kept);
  return parts && parts[1].map(rule => but(rule, year => {
    const same = parts[0][0].days(year), wider = rule.days(year);
    return same.filter(([a, b]) => wider.some(([x, y]) => x <= a && b <= y));
  }, rule.reason));
}

const KINDS = [readEvery, readUnless, readOld, readExactFeast, readRomanDay, readMonthDay, readTerm, readBoth, readSpan,
  readCounted, readWeekday, readAround, readSeason, readFeast];

function readDays(words, kept) {
  const season = words[0] === "in" ? readSeason(words.slice(1), kept) : null;     // Advent alone is Advent Sunday
  if (season) return season;
  const start = without(words, "the").slice(0, 2);
  if (!(start[0] === "in" && within(start[1], "octave", "octaves"))) {
    while (words.length && within(words[0], "the", "on", "in", "upon", "at", "a", "ye", "of")) words = words.slice(1);
  }
  if (!words.length) return null;
  for (const kind of KINDS) {
    const rules = kind(words, kept);
    if (rules) return rules;
  }
  return null;
}

// Step 4. Keep the days that fall in the year.

const sentence = text => text.slice(0, 1).toUpperCase() + text.slice(1);

function ordinal(n) {
  const end = n % 100 >= 10 && n % 100 <= 20 ? "th" : { 1: "st", 2: "nd", 3: "rd" }[n % 10] ?? "th";
  return `${n}${end}`;
}

export function oldYear(year) {
  return `${year - 1}/${year % 100 === 0 ? year : year % 10 === 0 ? year % 100 : year % 10}`;
}

export function longDate(kept, jdn) {
  const [year, m, day] = kept.date(jdn);
  const old = (m < 3 || (m === 3 && day < 25)) && kept.calendarOn(jdn) === "julian" && table("year_begins").some(r =>
    r.place === kept.place && r.begins === "03-25" && r.status === "verified"
    && Number(r.used_from || 0) < year && year <= Number(r.used_until));
  return `${day} ${monthName(m)} ${old ? oldYear(year) : year > 0 ? year : `${1 - year} BC`}`;
}

const placeIds = () => once("place ids", () => new Set(table("reforms").map(r => r.place)));

function makeReading(first, last, kept, reasons, assumptions, status, usual = true) {
  const calendar = kept.calendarOn(first), calendar_to = kept.calendarOn(last), single = first === last;
  const mark = calendar !== calendar_to;
  const styles = { julian: " (Old Style)", gregorian: " (New Style)", swedish: " (Swedish Style)" };
  const day = c.WEEKDAYS[c.weekday(first)];
  return {
    calendar, calendar_to, date_from: c.iso(calendar, first), date_to: c.iso(calendar_to, last),
    weekday: single ? day : null,
    written: single ? `${day} ${longDate(kept, first)}`
      : `${longDate(kept, first)}${mark ? styles[calendar] : ""} to ${longDate(kept, last)}${mark ? styles[calendar_to] : ""}`,
    jdn_from: first, jdn_to: last, iso_from: c.iso("gregorian", first), iso_to: c.iso("gregorian", last),
    status, assumptions: unique(assumptions.filter(Boolean)), explanation: reasons.filter(Boolean).join(" "), usual,
    place: placeIds().has(kept.place) ? kept.place : null,
  };
}

export function read(text, options = {}) {
  const { year_begins = null, place = null, year_given = null, fair = false, law_term = false, home = "england" } = options;
  try {
    return { original: text, refusal: null,
      readings: readAll(text, year_begins || null, place || null, year_given || null, Boolean(fair), Boolean(law_term), home || "england") };
  } catch (error) {
    if (!(error instanceof CannotRead || error instanceof c.ImpossibleDate)) throw error;
    const message = sentence(error.message);
    return { original: text, refusal: message + (/[.?]$/.test(message) ? "" : "."), readings: [] };
  }
}

const CROSS = /(?<=\d) ?[x×] ?(?=\d)|(?<=\d) [x×] (?=\p{L}{3})(?!kal|non|id)/giu;

// 1250-1260, and nothing else: a dash has too many other uses.
const YEARS_WITH_A_DASH = /^\s*(\d{4}) ?[-\u2013] ?(\d{4})\s*$/;
const ABOUT = /^\s*(c\.?|ca\.?|circa|about|around) ?(?=\d{3,4}\b)/i;

// 1189x1199: some day not before the first date and not after the second.
function readBetween(sides, options, dash = false) {
  if (sides.length !== 2) throw new CannotRead("only two dates can be joined by a cross, as in 1189x1199");
  let [one, two] = sides.map(s => s.trim());
  if (/^\d{1,2}$/.test(two) && /\d{4}$/.test(one)) two = one.slice(-4, -two.length) + two;
  const before = readAll(one, ...options), after = readAll(two, ...options);
  const first = before.reduce((a, b) => b.jdn_from < a.jdn_from ? b : a);
  const last = after.reduce((a, b) => b.jdn_to > a.jdn_to ? b : a);
  if (last.jdn_to < first.jdn_from) throw new CannotRead("the second date is earlier than the first");
  const notes = [dash ? "The dash is taken to mean from the beginning of the first year to the end of the second."
    : "The cross is taken to mean some day not before the first date and not after the second, as editors of "
    + "charters now use it.", ...first.assumptions, ...last.assumptions];
  if (before.length > 1 || after.length > 1) notes.push("One of the dates has several readings. The widest span is given.");
  return [makeReading(first.jdn_from, last.jdn_to, f.style(options[1] || options[5], options[3]),
    [first.explanation, last.explanation],
    notes, worst([first.status, last.status]))];
}

// Take out the first phrase found of a table whose rows have `phrases`: [row, the rest].
function take(words, rows) {
  for (const row of rows) {
    for (const phrase of row.phrases.split(";")) {
      const parts = phrase.split(" ");
      for (let i = 0; i + parts.length <= words.length; i++) {
        if (same(words.slice(i, i + parts.length), parts)) return [row, [...words.slice(0, i), ...words.slice(i + parts.length)]];
      }
    }
  }
  return [null, words];
}

// Several rulers may share a name, as "James I".
// James I of Scotland. The rulers of England have no title of their own in the table.
const fullName = row => row.title || `${row.name} of ${f.style(row.place).name}`;

function chooseRulers(reign, words, place, home) {
  const { ids, others } = reign, of = id => regnal.ruler(id).place;
  const marks = realms();
  const named = words.filter(w => marks.has(w)), chosen = ids.filter(id => named.includes(of(id)));
  if (chosen.length) return [chosen, others.filter(w => !marks.has(w)), ""];
  const own = ids.filter(id => of(id) === (place || home));
  if (ids.length > 1 && own.length) {
    const rest = ids.filter(id => !own.includes(id)).map(id => fullName(regnal.ruler(id))).join(" and ");
    return [own, others, place || !rest ? "" : `The ruler of ${f.style(home).name} is meant. There was also ${rest}.`];
  }
  return [ids, others, ""];
}

const YEAR_OR_YEAR = /\b(\d{4}) or (\d{4})\b/;

// 1552 or 1553: the readings of each. One year may not fit the rest of the date.
function readEither(text, either, options) {
  const found = new Map();
  let refusal = null;
  for (const year of either.slice(1)) {
    try {
      for (const r of readAll(text.replace(either[0], year), ...options)) {
        const key = `${r.jdn_from} ${r.jdn_to}`;
        if (!found.has(key)) found.set(key, r);
      }
    } catch (error) {
      if (!(error instanceof CannotRead || error instanceof c.ImpossibleDate)) throw error;
      refusal ??= error;
    }
  }
  if (!found.size) throw refusal;
  return [...found.values()];
}

function readAll(text, begins, place, given, fair, lawTerm, home) {
  const sides = text.split(CROSS);
  if (sides.length > 1) return readBetween(sides, [begins, place, given, fair, lawTerm, home]);
  const years = YEARS_WITH_A_DASH.exec(text);
  if (years) return readBetween(years.slice(1), [begins, place, given, fair, lawTerm, home], true);
  const about = ABOUT.exec(text);
  if (about) {
    throw new CannotRead(`“${about[1]}” does not say how many years on either side are meant. `
      + "Give the earliest and latest years you would accept, as in 1240x1260");
  }
  const either = YEAR_OR_YEAR.exec(text);
  if (either) return readEither(text, either, [begins, place, given, fair, lawTerm, home]);
  for (const name of [place, home]) {
    if (name && !placeIds().has(name)) throw new CannotRead(`the calendar of ${name} is not known here yet`);
  }
  const eastern = readEast(text);
  if (eastern.length) return eastern;
  const indians = readIndian(text);
  if (indians.length) return indians;
  const pieces = text.replace(/[\u00b0\u00ba\u00aa]/g, " ").split(/[,;:()[\]]/).map(p => joinNumbers(plain(p))).filter(p => p.length);
  if (pieces[0]?.[0] === "d" && pieces[0].length > 1) pieces[0] = pieces[0].slice(1);     // D. for datum
  let words = pieces.flat();
  if (!words.length) throw new CannotRead("no date was given");
  const exact = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(words.join(" "));
  if (exact) {
    const kept = f.style(place || home, fair), jdn = kept.jdn(...exact.slice(1).map(Number));
    return [makeReading(jdn, jdn, kept, [], ["The year is taken to begin on 1 January."], "verified")];
  }
  if (/\d+[/-]\d+[/-]\d+/.test(words.join(" "))) {
    throw new CannotRead("a date in figures alone could be day and month in either order: write the month as a word");
  }
  const others = readOther(words, text, place);
  if (others && !others.shared) return others.readings;
  try {
    return [...(others?.readings ?? []), ...readWords(words, tidy(pieces[0]).length, begins, place, given, fair, lawTerm, home)];
  } catch (error) {
    if (!others || !(error instanceof CannotRead)) throw error;
    return others.readings;
  }
}

// A date of Japan, China, Korea or Vietnam, or an empty list.
function readEast(text) {
  let days = [];
  const refusals = [];
  for (const match of east.match(text, plain, eastNumber, monthNames())) {
    try { days.push(...east.daysOf(match)); } catch (error) {
      if (!(error instanceof c.ImpossibleDate)) throw error;
      refusals.push(error.message);
    }
  }
  // A name is stretched beyond its time only if nothing else of that name fits.
  if (days.some(d => !d.late)) days = days.filter(d => !d.late);
  const found = new Map();
  for (const one of days) {
    const kept = f.style(one.first >= c.toJdn("gregorian", 1582, 10, 15) ? "gregorian" : "julian"), key = `${one.first} ${one.last}`;
    if (!found.has(key)) found.set(key, makeReading(one.first, one.last, kept, one.reasons, one.notes, one.status));
  }
  if (found.size > MOST) {
    throw new CannotRead(`these words fit ${found.size} dates, for the name was used more than once. `
      + "Name the country or the dynasty, as in “Jianwu 3, Eastern Han”");
  }
  if (refusals.length && !found.size) {
    // Of several eras with one name, the one that lasted long enough is the one that is meant.
    const lasted = x => Number(/had only (\d+) year/.exec(x)?.[1] ?? 9999);
    throw new CannotRead(refusals.reduce((a, b) => lasted(b) > lasted(a) ? b : a));
  }
  if (!found.size && east.HAN.test(text)) throw new CannotRead("no era and year known here were found in these characters");
  return [...found.values()];
}

// A date in one of the older calendars of India, or an empty list.
function readIndian(text) {
  let found;
  try { found = indian.match(plain(text), eastNumber); } catch (error) {
    if (!(error instanceof c.ImpossibleDate)) throw error;
    throw new CannotRead(error.message);
  }
  const reform = c.toJdn("gregorian", 1582, 10, 15);
  return (found ?? []).map(x => makeReading(x.first, x.last, f.style(x.first >= reform ? "gregorian" : "julian"), x.reasons, x.notes, x.status));
}

// 3, or third: Roman numerals are not used in these dates.
function eastNumber(word) {
  if (/^\d+$/.test(word)) return Number(word);
  const means = phrases().get(word)?.find(([before]) => before.length === 1)?.[1];
  return means?.length === 1 && /^\d+$/.test(means[0]) ? Number(means[0]) : null;
}

// A date in one of the calendars of data/calendars.csv, if every word belongs to one.
function readOther(words, text, place) {
  const found = new Map();
  let refusal = null, shared = false;
  for (const match of other.match(words, text, number)) {
    const row = other.calendarRow(match.calendar);
    let first, last;
    try { [first, last] = other.daysOf(match); } catch (error) {
      if (!(error instanceof c.ImpossibleDate)) throw error;
      if (match.own) refusal ??= error;
      continue;
    }
    shared ||= !match.month && table("eras").some(r => r.phrases.split(";").includes(match.era));
    const kept = f.style(place || (first >= c.toJdn("gregorian", 1582, 10, 15) ? "gregorian" : "julian"));
    const reasons = [`${other.say(match.calendar, match.year, match.month, match.day)} in this calendar: ${row.name}.`];
    if (row.day_begins === "sunset") {
      reasons.push(first === last ? "Its days began at sunset, so this one began on the evening before." : "Its days began at sunset.");
    }
    // What is doubtful is an assumption; what is only useful to know goes with the explanation.
    const notes = [];
    if (row.note) (row.status === "verified" ? reasons : notes).push(`${row.note}.`);
    if (row.rule === "table") {
      notes.push(...table("year_starts").filter(r => r.note && r.calendar === match.calendar && Number(r.year) === match.year).map(r => `${r.note}.`));
    }
    const key = `${first} ${last}`;
    if (!found.has(key)) found.set(key, makeReading(first, last, kept, reasons, notes, row.status));
  }
  if (refusal && !found.size) throw new CannotRead(refusal.message);
  return found.size ? { readings: [...found.values()], shared } : null;
}

function readWords(words, first, begins, place, given, fair, lawTerm, home) {
  for (let n = 0; n < 2; n++) {            // "more gallicano", and "ante pascha", which says more
    let style;
    [style, words] = take(words, table("year_styles"));
    if (style && !(style.begins === "easter" && (begins ?? "").startsWith("easter"))) begins = style.begins;
  }
  const [kept, dropped] = dropPlace(tidy(words), first);
  const [spelt, spelling] = respell(kept);
  if (dropped) spelling.unshift(dropped);
  words = tidy(spelt);
  const forced = { newstyle: "gregorian", oldstyle: "julian" }, mark = words.find(w => Object.hasOwn(forced, w));
  let calendar = mark ? forced[mark] : null;
  words = words.filter(w => !Object.hasOwn(forced, w));
  const exchequer = words.includes("exchequer");
  words = without(words, "exchequer");
  const pair = findPair(words);
  if (pair) { calendar = pair.calendar; words = pair.words; }
  const indiction = findIndiction(words);
  if (indiction) words = indiction.others;
  const options = { begins, given, calendar, exchequer, indiction: indiction?.found, spelling, lawTerm };
  const [counts, rest] = findCounts(words);
  let reign = findRuler(rest);
  if (counts.length && !reign) {           // only the second count is given: "imperii 3 Frederick II"
    reign = findRuler(["reign", ...rest]);
    if (!reign) throw new CannotRead(`the ruler whose year ${COUNTS[counts[0][0]]} is meant is not named`);
    reign.others = without(reign.others, "reign");
  }
  let readings = [];
  if (!reign) {
    readings = readWith(words, null, f.style(place || home, fair, calendar), options);
  } else {
    if (counts.length) {                   // an emperor's year cannot be that of a king of England
      const some = reign.ids.filter(id => regnal.series(id, counts[0][0]).size);
      if (some.length) reign.ids = some;
    }
    const [ids, others, otherRulers] = chooseRulers(reign, words, place, home);
    let refusal = null;
    for (const id of ids) {
      const row = regnal.ruler(id);
      const note = ids.length > 1 ? `The ruler meant is ${row.title || row.name}.` : otherRulers;
      try {
        readings.push(...readWith(words, { id, numbers: reign.numbers, others, counts }, f.style(place || row.place, fair, calendar),
          { ...options, spelling: [...spelling, note] }));
      } catch (error) {
        if (!(error instanceof CannotRead)) throw error;
        refusal ??= error;
      }
    }
    if (!readings.length) throw refusal;
  }
  if (pair) {
    readings = readings.map(r => checkPair(r, pair.other));
    if (readings.some(r => !r)) throw new CannotRead("the two days are not the same day in the two calendars");
  }
  return readings;
}

// 10/20 January 1650: one day in both calendars.
function findPair(words) {
  for (let i = 1; i < words.length - 1; i++) {
    const ends = words[i].split("/"), later = month(words.slice(i + 1, i + 2));
    if (ends.length === 2 && month(ends.slice(0, 1)) && /^\d{1,2}$/.test(ends[1]) && number(words[i - 1]) && later) {
      return { calendar: "julian", words: [...words.slice(0, i), ends[0], ...words.slice(i + 2)],
        other: ["gregorian", Number(ends[1]), later] };
    }
  }
  for (const [i, word] of words.entries()) {
    const both = /^(\d{1,2})\/(\d{1,2})$/.exec(word);
    if (both && (month(words.slice(i + 1, i + 2)) || (i && month(words.slice(i - 1, i))))) {
      const [old, late] = [Number(both[1]), Number(both[2])], forward = late > old;
      return { calendar: forward ? "julian" : "gregorian",
        words: [...words.slice(0, i), String(forward ? old : late), ...words.slice(i + 1)],
        other: forward ? ["gregorian", late, null] : ["julian", old, null] };
    }
  }
  return null;
}

function checkPair(reading, [kind, wanted, wantedMonth]) {
  const [, m, day] = c.fromJdn(kind, reading.jdn_from);
  if (day !== wanted || (wantedMonth || m) !== m) return null;
  const where = kind === "gregorian" ? "New Style" : "Old Style";
  return { ...reading, explanation: `${reading.explanation} The same day was ${day} ${monthName(m)} in the ${where}.`.trim() };
}

function readWith(words, reign, kept, { begins, given, calendar, exchequer, indiction, spelling, lawTerm }) {
  const twoCounts = reign?.counts.length > 0 && reign.numbers.length + reign.counts.length > 1;
  const look = apart => findWindows(words, reign, begins, given, kept, exchequer, apart);
  let windows, others;
  try { [windows, others] = look(false); } catch (error) {
    if (!twoCounts || !(error instanceof CannotRead)) throw error;
    [windows, others] = look(true);
  }
  if (indiction) windows = indictionWindows(windows, indiction);
  others = without(others, "dated", "given", "anno", "domini", "year");
  // "and" may be left over where a year has been taken out.
  others = others.filter((w, i) => w !== "and" || (i && others[i - 1] !== "and"));
  while (others.at(-1) === "and") others.pop();
  if (words.includes("beginning") && !others.includes("beginning")) {
    spelling = [...spelling, "“At the beginning of” the year has not been used to choose a day."];
  }
  if (!pared(others).length) {
    if (others.some(w => within(w, "day", "feast", "saint"))) throw new CannotRead("a day or a feast is mentioned, but its name is missing");
    return windows.map(w => makeReading(w.first, w.last, kept, [w.reason], [...spelling, w.assumption], w.status));
  }
  const bare = without(others, "the", "in", "of", "at");
  const isTerm = bare.length === 1 && table("law_terms").some(r => r.term === bare[0]);
  let rules = isTerm && lawTerm ? termRules(bare[0], kept) : readDays(others, kept);
  if (isTerm && reign && !lawTerm) {
    spelling = [...spelling, "The feast is meant. In a legal record the law term of the same name may be meant instead: "
      + "ask again with the word “term”."];
  }
  if (!rules) throw new CannotRead(`these words are not known here: “${others.join(" ")}”`);
  const notes = kept.fair && kept.moved ? [...spelling, "The day is that of a fair. From 14 September 1752 a fair fixed to a day "
    + "of the month was held eleven days later (24 Geo. II c. 23, s. 4)."] : spelling;
  rules = rules.map(rule => but(rule, rule.days, rule.reason, notes));
  let readings = fit(rules, windows, kept);
  if (!readings.length && twoCounts) readings = fit(rules, look(true)[0], kept);
  if (!readings.length) throw new CannotRead(whyNone(others, rules, windows, kept) + afterTheEnd(reign, rules, kept)
    + inANeighbour(reign, rules, kept));
  return readings;
}

const LATE = 60;       // days for which clerks may have gone on using the year of a ruler who had died

// A clerk may have used the year of a ruler not yet known to be dead: name the day.
function afterTheEnd(reign, rules, kept) {
  if (!reign || reign.counts.length || reign.numbers.length !== 1 || regnal.series(reign.id).has(reign.numbers[0] + 1)) return "";
  const end = regnal.wholeReign(reign.id)[1];
  const late = end === null ? [] : fit(rules, [makeWindow([end + 1, end + LATE], "")], kept);
  return late.length ? `. But if the year was still in use after the reign had ended, the day was ${
    late.slice(0, 4).map(r => r.written).join(" or ")}.` : "";
}

// A clerk may have named the year before or after by mistake: say so if the words fit it.
function inANeighbour(reign, rules, kept) {
  if (!reign || reign.counts.length || reign.numbers.length !== 1) return "";
  const years = regnal.series(reign.id), found = [];
  for (const number of [reign.numbers[0] - 1, reign.numbers[0] + 1]) {
    if (!years.has(number)) continue;
    const [first, last] = years.get(number);
    found.push(...fit(rules, [makeWindow([first, last], "")], kept).slice(0, 2).map(r => `${r.written} in year ${number}`));
  }
  return found.length ? `. The words would fit ${found.join(" or ")}, if the wrong year was written.` : "";
}

function whyNone(others, rules, windows, kept) {
  const words = without(others, "the", "on");
  if (words.length > 1 && weekday(words[0]) !== null && !within(words[1], "after", "before", "next", "in")) {
    const plainRules = readDays(words.slice(1), kept);
    const days = plainRules ? fit(plainRules, windows, kept).map(r => r.written) : [];
    if (days.length) return `the day of the week does not fit. The day was ${days.slice(0, 4).join(" or ")}`;
  }
  const parts = splitBoth(words, kept);
  if (parts) {
    const [dated, named] = parts.map(p => fit(p, windows, kept).map(r => r.written).slice(0, 4).join(" or "));
    if (dated && named) return `the day is given twice, and the two do not agree. One is ${dated}, and the other is ${named}`;
  }
  const where = unique(windows.map(w => w.reason).filter(Boolean)).join(" ") || unique(windows
    .map(w => `The year can run from ${longDate(kept, w.first)} to ${longDate(kept, w.last)}.`)).join(" ");
  return `no such day fell in that year. ${where} ${unique(rules.map(r => r.reason).filter(Boolean)).join(" ")}`.trim();
}

// A year of the Exchequer, from one Michaelmas to the next: Wallis, p. 83.
function exchequerWindow(id, numbers, kept) {
  const name = regnal.ruler(id).name, rows = table("exchequer_years"), at = rows.findIndex(r => r.ruler === id);
  if (at < 0 || !rows[at].year) throw new CannotRead(`no source has been found for the numbers of the Exchequer years of ${name}`);
  if (numbers.length !== 1) throw new CannotRead("give one year of the Exchequer, as in “Exchequer year 10 Edward II”");
  const begins = Number(rows[at].begins.slice(0, 4)), next = rows[at + 1];
  const start = begins + numbers[0] - Number(rows[at].year);
  const end = next ? Number(next.begins.slice(0, 4)) - (next.year === "2" ? 1 : 0) : 1800;
  if (start >= end || start < begins - 1) throw new CannotRead(`${name} had no Exchequer year ${numbers[0]} that ended at Michaelmas`);
  let first = kept.jdn(start, 9, 29), note = "", status = "verified";
  const last = kept.jdn(start + 1, 9, 28);
  if (start < begins) {
    first = regnal.wholeReign(id)[0];
    status = "approximate";
    note = "The first Exchequer year is taken from the first day of the reign to Michaelmas.";
  }
  return makeWindow([first, last], `The Exchequer year ${numbers[0]} ${name} ran from ${longDate(kept, first)} to ${longDate(kept, last)}.`, note, status);
}

// Where a year of one count overlaps the years of another.
function meet(ones, windows) {
  const both = ones.flatMap(one => windows.map(w => makeWindow([Math.max(one.first, w.first), Math.min(one.last, w.last)],
    [one.reason, w.reason].filter(Boolean).join(" "), [one.assumption, w.assumption].filter(Boolean).join(" "),
    worst([one.status, w.status])))).filter(w => w.first <= w.last);
  if (!both.length) throw new CannotRead(`the two years do not agree. ${ones[0].reason}`);
  return both;
}

function findWindows(words, reign, begins, given, kept, exchequer, apart = false) {
  let others = reign ? reign.others : words, windows = [];
  const era = findEra(others);
  if (era) { others = era.others; windows = [eraWindow(era)]; }
  const grace = findGrace(others);
  if (grace) {
    others = grace.others;
    const years = graceWindows(grace.year, grace.second, begins, kept);
    windows = era ? meet(windows, years) : years;
  } else if (given && !reign) {
    windows = [makeWindow([kept.jdn(Number(given), 1, 1), kept.jdn(Number(given), 12, 31)], "",
      "The year was supplied, and is taken to begin on 1 January.")];
  }
  if (reign) {
    const counts = exchequer ? [exchequerWindow(reign.id, reign.numbers, kept)]
      : reignWindows(reign.id, reign.numbers, reign.counts, apart);
    return [windows.length ? meet(counts, windows) : counts, others];
  }
  if (!windows.length) {
    const name = words.find(w => within(w, "edward", "henry", "richard", "william", "george", "james", "charles"));
    if (name) throw new CannotRead(`which ${title(name)} is meant? Give the number, as in “3 ${title(name)} I”`);
    throw new CannotRead("no year was found. Give a year, such as 1338, or a ruler's year, such as 12 Edward III");
  }
  return [windows, others];
}

function fit(rules, windows, kept) {
  const found = new Map();
  let missing = null;
  for (const rule of rules) {
    for (const span of windows) {
      for (let year = kept.date(span.first)[0] - 1; year <= kept.date(span.last)[0] + 1; year++) {
        let days;
        try { days = rule.days(year); } catch (error) {
          if (!(error instanceof c.ImpossibleDate)) throw error;
          if (error.message.includes("no such day")) missing = error.message;
          continue;
        }
        for (const [first, last] of days) {
          if (first < span.first || first > span.last) continue;
          // From the settled day on, the assumption makes no difference.
          const doubt = span.settled && first >= span.settled ? "" : span.assumption;
          const made = makeReading(first, last, kept, [span.reason, rule.reason],
            [...rule.assumptions, doubt], worst([rule.status, span.status]), rule.usual);
          const key = `${first} ${last}`, old = found.get(key);
          if (!old || (made.usual !== old.usual ? made.usual : made.assumptions.length < old.assumptions.length)) found.set(key, made);
        }
      }
    }
  }
  if (windows.length > 1) {
    const doubts = windows.map(w => w.assumption);
    for (const reading of found.values()) {
      if (windows.every(w => w.first <= reading.jdn_from && reading.jdn_from <= w.last)) {
        reading.assumptions = reading.assumptions.filter(a => !doubts.includes(a));
      }
      // If a real custom gives the same days as 1 January, name the custom.
      const real = windows.find(w => w.custom && w.first <= reading.jdn_from && reading.jdn_to <= w.last);
      if (real && !windows[0].custom && reading.assumptions.includes(doubts[0])) {
        reading.assumptions = reading.assumptions.map(a => a === doubts[0] ? real.assumption : a);
        reading.status = worst([reading.status, real.status]);
      }
    }
  }
  if (!found.size && missing) throw new CannotRead(missing);
  if (found.size > MOST) throw new CannotRead(`these words fit ${found.size} days: give a single year`);
  return [...found.values()];
}

// The dates in a sentence: [{ start, end, result }]. Each is the longest run of words that read() can read.
const LONGEST = 16;
export function find(text, options = {}) {
  const words = [...text.matchAll(/\S+/g)], out = [];
  for (const [start, end] of east.findHan(text)) {
    const result = read(text.slice(start, end), options);
    if (result.readings.length) out.push({ start, end, result });
  }
  for (let i = 0; i < words.length; i++) {
    for (let j = Math.min(words.length, i + LONGEST); j > i; j--) {
      const from = words[i].index, piece = text.slice(from, words[j - 1].index + words[j - 1][0].length)
        .replace(/^[()[\],;:. ]+|[()[\],;:. ]+$/g, "");
      if (!mayBeDate(piece)) continue;
      const result = read(piece, options);
      if (!result.readings.length) continue;
      const start = text.indexOf(piece, from);
      out.push({ start, end: start + piece.length, result });
      i = j - 1;
      break;
    }
  }
  return out.sort((a, b) => a.start - b.start || a.end - b.end);
}

function mayBeDate(piece) {
  if (east.HAN.test(piece)) return false;          // find() has looked for these already
  const words = plain(piece);
  if (!words.length || within(words[0], "the", "of", "on", "in", "at", "and", "or", "a", "upon", "to")
      || within(words.at(-1), "the", "of", "on", "in", "at", "and")) return false;
  if (words.length === 1) return /^(\d{4}(\/\d{1,4})?|\d{4}-\d\d-\d\d)$/.test(piece);
  return tidy(words).some(w => number(w));
}
