// Dates as PLATO stores them: strict ISO 8601 (decided 29 December 2026, reversing plato-tools#43's historical
// years). Years are astronomical: 0000 is 1 BCE, -0001 is 2 BCE and -0499 is 500 BCE. Days are in the Gregorian
// calendar, carried back before 1582 (proleptic). Linked Places Format, XSD (xsd:gYear, xsd:date, xsd:dateTime),
// EDTF, schema.org and a IIIF navDate count the same way, so a stored date crosses to each of them, and back,
// exactly as it is: nothing here converts a year. What is here is how a stored date is shown to a person, the
// datatype its shape gives it, and the recognition of a file written while PLATO's years were historical.
//
// Deep time: a year of -100000 or earlier is a round figure ("575 million years ago"), and is shown as stored.
import { literal } from './ntriples.js';

const XSD = 'http://www.w3.org/2001/XMLSchema#';
const DEEP = 100000;
// A year of four digits or more, alone or with a month, a day, a time and a zone. Anything else is not a date, and is given back as it came.
const DATE = /^(-?)(\d{4,})((?:-\d{2}(?:-\d{2}(?:T.*)?)?)?(?:Z|[+-]\d{2}:\d{2})?)$/;
const write = (y, rest) => (y < 0 ? '-' : '') + String(Math.abs(y)).padStart(4, '0') + rest;

// ---- as a person reads them ---------------------------------------------------------------------------
// '-0499' is how 500 BCE is stored. On a page it is "500 BCE", with a month or a day "15 March 44 BCE" (stored
// -0043-03-15), and '0000' is "1 BCE": one is added to the stored year's size, since ISO 8601 has a year 0 and the
// eras do not. A date of the common era is written as it is stored, and so is deep time. Never for a file, an
// attribute a program reads, or a box a year is typed into.
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const PART = /^-(\d{2})(?:-(\d{2})(?:T(\d{2}:\d{2}.*))?)?$/;
/** A stored date (or a year as a number) before the common era as { text, plain }: in words without its era, and whether it is a year alone. Null for any other. */
function bce(x) {
  const m = DATE.exec(typeof x === 'number' && Number.isInteger(x) && x <= 0 ? write(x, '') : typeof x === 'string' ? x : '');
  if (!m) return null;
  const y = Number(m[2]);
  if ((!m[1] && y !== 0) || y >= DEEP) return null;
  const n = y + 1;   // the year 0 is 1 BCE, and the year -499 is 500 BCE
  if (!m[3]) return { text: `${n} BCE`, plain: true };
  const p = PART.exec(m[3]), month = p && MONTHS[Number(p[1]) - 1], day = p?.[2] && Number(p[2]);
  if (!month || (p[2] && (day < 1 || day > 31))) return null;   // no such date: left as it is, to be seen
  return { text: `${day ? `${day} ` : ''}${month} ${n} BCE${p[3] ? `, ${p[3]}` : ''}`, plain: false };
}
const isDeep = (x) => /^-\d{6,}/.test(String(x)) && Number(/^-(\d+)/.exec(String(x))[1]) >= DEEP;
/** A stored date as a person reads it: '-0499' -> '500 BCE', '0000' -> '1 BCE', '-0043-03-15' -> '15 March 44 BCE'; any other as it came. */
export const displayDate = (x) => bce(x)?.text ?? String(x ?? '');
/**
 * The two ends of a range, each to stand alone, as on an axis: beside a year BCE, a year of the common era says so
 * ('50 BCE', '70 CE'). A range that begins in deep time is left as it is stored, at both ends.
 */
export function displayEnds(from, to) {
  const a = bce(from), b = bce(to);
  if ((!a && !b) || isDeep(from) || isDeep(to)) return [String(from ?? ''), String(to ?? '')];
  const other = (x) => (/^\d+$/.test(String(x)) && Number(x) > 0 ? `${Number(x)} CE` : String(x ?? ''));
  return [a?.text ?? other(from), b?.text ?? other(to)];
}
/** A range: '500–200 BCE', '50 BCE–70 CE', one year once ('500 BCE'); of the common era, the two as stored with `sep` between. */
export function displayDates(from, to, sep = '–') {
  const a = bce(from), b = bce(to), [x, y] = displayEnds(from, to);
  if (a && b && x === y) return x;
  return a?.plain && b?.plain ? `${x.slice(0, -4)}${sep}${y}` : `${x}${sep}${y}`;
}
/**
 * A date's label as a person reads it. Words are the source's, and stay; a label that only repeats the
 * bounds ('-499', '-0499', '-0499--0199') is the stored form again, and is written as they are.
 */
export function displayLabel(label, start, end, sep = '–') {
  if (typeof label !== 'string' || (!bce(start) && !bce(end))) return label;
  const same = (s, x) => s === x || (/^-?\d+$/.test(s) && /^-?\d+$/.test(String(x ?? '')) && Number(s) === Number(x));
  const one = [start, end].find((x) => same(label, x));
  if (one !== undefined) return displayDate(one);
  const two = /^(-?\d+(?:-\d{2}){0,2})\s*(?:-|–|—|\/|to)\s*(-?\d+(?:-\d{2}){0,2})$/.exec(label);
  return two && same(two[1], start) && same(two[2], end) ? displayDates(start, end, sep) : label;
}
/** An EDTF date, or two with '/' between, as a person reads it: '-0499/-0199' -> '500–200 BCE'. EDTF is part of ISO 8601, as the stored dates are. One with anything more to it, or of the common era, as it came. */
export function displayEdtf(s) {
  const ends = typeof s === 'string' ? s.split('/') : [];
  if (!ends.length || ends.length > 2 || !ends.some(bce) || !ends.every((x) => DATE.test(x))) return s;
  return ends.length === 2 ? displayDates(...ends) : displayDate(ends[0]);
}

/** The datatype a stored date is given by its shape (xsd:gYear, xsd:date, xsd:dateTime), or null: for a month, and for what is no date. */
export function boundDatatype(s) {
  if (/^-?\d{4,}$/.test(s)) return XSD + 'gYear';
  if (/^-?\d{4,}-\d{2}-\d{2}$/.test(s)) return XSD + 'date';
  if (/^-?\d{4,}-\d{2}-\d{2}T/.test(s)) return XSD + 'dateTime';
  return null;
}
/** A stored date as a literal typed by its shape, its value unchanged, or null where it has none. */
export function typedDate(s) { const dt = boundDatatype(s); return dt && literal(s, dt); }

// ---- files written while PLATO's years were historical ----------------------------------------------
// Until 29 December 2026 a PLATO file wrote 500 BCE as -0500 and 1 BCE as -0001, and had no year 0. Read now,
// each of its years before the common era is one year too early. (So is typed RDF or Linked Places Format that
// the tools wrote before 23 December 2026, which had the same years; what they wrote in those two formats
// between the two dates is ISO 8601's already.) Nothing in a file says which numbering it was written in, so no
// reader shifts a year: the version check and a revision only recognise such a file beside its other version.
const laterYear = (s) => {
  const m = typeof s === 'string' ? DATE.exec(s) : null, y = m ? Number(m[2]) : 0;
  return m && m[1] && y > 0 && y < DEEP ? write(1 - y, m[3]) : s;
};
const BOUND_KEYS = ['startEarliest', 'startLatest', 'endEarliest', 'endLatest'];
/**
 * `value` (a PLATO record, or part of one) with each bound before the common era one year later ('-0500' -> '-0499',
 * '-0001' -> '0000'): what a file written with historical years meant by the date now read from it. The value
 * itself, not a copy, where it has none. A source's words that are the year alone, as the LPF reader writes a
 * citation's, go with it.
 */
export function aYearLater(value) {
  if (Array.isArray(value)) { const out = value.map(aYearLater); return out.some((x, i) => x !== value[i]) ? out : value; }
  if (!value || typeof value !== 'object') return value;
  let out = value, moved = false;
  const set = (k, v) => { if (v !== value[k]) { if (out === value) out = { ...value }; out[k] = v; return true; } return false; };
  for (const k of Object.keys(value)) if (BOUND_KEYS.includes(k)) moved = set(k, laterYear(value[k])) || moved; else set(k, aYearLater(value[k]));
  if (moved && typeof value.sourceLabel === 'string' && /^-\d+$/.test(value.sourceLabel)) set('sourceLabel', String(Number(value.sourceLabel) + 1));
  return out;
}
