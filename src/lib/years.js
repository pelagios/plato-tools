// Years before the common era. PLATO's are historical: -0500 is 500 BCE, -0001 is 1 BCE and the next year is 1 CE, so
// there is no year 0 (plato-tools#43). ISO 8601 and XSD 1.1 (xsd:gYear, xsd:date, xsd:dateTime), and so
// Linked Places Format and schema.org, count astronomically: 0000 is 1 BCE and -0499 is 500 BCE. A date is
// turned from one to the other here, wherever it crosses, and nowhere else.
//
// Deep time is left alone: a year of -100000 or earlier is a round figure ("575 million years ago"), the
// same in both (plato-tools#43 reports that the World Historical Gazetteer does the same; not checked here). So PLATO's dates always come back from the other
// numbering as they went; of the other's, only -99999 does not (it is read as -100000, and stays so).
import { literal } from './ntriples.js';

const XSD = 'http://www.w3.org/2001/XMLSchema#';
const DEEP = 100000;
// A year of four digits or more, alone or with a month, a day, a time and a zone. Anything else is not a date, and is given back as it came.
const DATE = /^(-?)(\d{4,})((?:-\d{2}(?:-\d{2}(?:T.*)?)?)?(?:Z|[+-]\d{2}:\d{2})?)$/;
const write = (y, rest) => (y < 0 ? '-' : '') + String(Math.abs(y)).padStart(4, '0') + rest;

/** A PLATO date as ISO 8601 has it: '-0500' -> '-0499', '-0001' -> '0000'. The year 0, which PLATO does not have, is not guessed at. */
export function toAstronomical(s) {
  const m = typeof s === 'string' ? DATE.exec(s) : null, y = m ? Number(m[2]) : 0;
  return m && m[1] && y > 0 && y < DEEP ? write(1 - y, m[3]) : s;
}
/** An ISO 8601 date as PLATO has it: '-0499' -> '-0500', '0000' -> '-0001'. */
export function toHistorical(s) {
  const m = typeof s === 'string' ? DATE.exec(s) : null, y = m ? Number(m[2]) : NaN;
  return m && (m[1] || y === 0) && y < DEEP ? write(-y - 1, m[3]) : s;
}
/** True for a date in the year 0. */
export const inYearZero = (s) => { const m = typeof s === 'string' ? DATE.exec(s) : null; return !!m && Number(m[2]) === 0; };

// ---- as a person reads them ---------------------------------------------------------------------------
// '-0500' is how a year is stored. On a page it is "500 BCE", with a month or a day "15 March 44 BCE"; the year
// is PLATO's, so nothing is added or taken away. A date of the common era is written as it is stored, and so are
// deep time and the year 0. Never for a file, an attribute a program reads, or a box a year is typed into.
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const PART = /^-(\d{2})(?:-(\d{2})(?:T(\d{2}:\d{2}.*))?)?$/;
/** A PLATO date (or a year as a number) BCE as { text, plain }: in words without its era, and whether it is a year alone. Null for any other. */
function bce(x) {
  const m = DATE.exec(typeof x === 'number' && x < 0 ? write(x, '') : typeof x === 'string' ? x : ''), y = m ? Number(m[2]) : 0;
  if (!m || !m[1] || !y || y >= DEEP) return null;
  if (!m[3]) return { text: `${y} BCE`, plain: true };
  const p = PART.exec(m[3]), month = p && MONTHS[Number(p[1]) - 1], day = p?.[2] && Number(p[2]);
  if (!month || (p[2] && (day < 1 || day > 31))) return null;   // no such date: left as it is, to be seen
  return { text: `${day ? `${day} ` : ''}${month} ${y} BCE${p[3] ? `, ${p[3]}` : ''}`, plain: false };
}
const isDeep = (x) => /^-\d{6,}/.test(String(x)) && Number(/^-(\d+)/.exec(String(x))[1]) >= DEEP;
/** A stored date as a person reads it: '-0500' -> '500 BCE', '-0044-03-15' -> '15 March 44 BCE'; any other as it came. */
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
 * bounds ('-500', '-0500', '-0500--0200') is the stored form again, and is written as they are.
 */
export function displayLabel(label, start, end, sep = '–') {
  if (typeof label !== 'string' || (!bce(start) && !bce(end))) return label;
  const same = (s, x) => s === x || (/^-?\d+$/.test(s) && /^-?\d+$/.test(String(x ?? '')) && Number(s) === Number(x));
  const one = [start, end].find((x) => same(label, x));
  if (one !== undefined) return displayDate(one);
  const two = /^(-?\d+(?:-\d{2}){0,2})\s*(?:-|–|—|\/|to)\s*(-?\d+(?:-\d{2}){0,2})$/.exec(label);
  return two && same(two[1], start) && same(two[2], end) ? displayDates(start, end, sep) : label;
}
/** An EDTF date, or two with '/' between, whose years are ISO 8601's, as a person reads it: '-0499/-0199' -> '500–200 BCE'. One with anything more to it, or of the common era, as it came. */
export function displayEdtf(s) {
  const ends = typeof s === 'string' ? s.split('/').map(toHistorical) : [];
  if (!ends.length || ends.length > 2 || !ends.some(bce) || !ends.every((x) => DATE.test(x))) return s;
  return ends.length === 2 ? displayDates(...ends) : displayDate(ends[0]);
}

/** The datatype a PLATO date is given by its shape (xsd:gYear, xsd:date, xsd:dateTime), or null: for a month, for what is no date, and for the year 0, which would then say 1 BCE. */
export function boundDatatype(s) {
  if (inYearZero(s)) return null;
  if (/^-?\d{4,}$/.test(s)) return XSD + 'gYear';
  if (/^-?\d{4,}-\d{2}-\d{2}$/.test(s)) return XSD + 'date';
  if (/^-?\d{4,}-\d{2}-\d{2}T/.test(s)) return XSD + 'dateTime';
  return null;
}
/** A PLATO date as a literal typed by its shape, in that datatype's numbering, or null where it has none. */
export function typedDate(s) { const dt = boundDatatype(s); return dt && literal(toAstronomical(s), dt); }
const DATED = new Set(['gYear', 'gYearMonth', 'date', 'dateTime', 'dateTimeStamp'].map((x) => XSD + x));
/** The PLATO date a literal gives: one of XSD's date types is astronomical; a plain string is as PLATO writes it. */
export const dateOf = (o) => (DATED.has(o.datatype) ? toHistorical(o.value) : o.value);

/** The formats of input whose dates are ISO 8601's, and which the tools wrote unconverted until December 2026. */
export const wasUnconverted = (format) => ['ntriples', 'nquads', 'turtle', 'lpf', 'lpf-seq'].includes(format);
const BOUND_KEYS = ['startEarliest', 'startLatest', 'endEarliest', 'endLatest'];
/**
 * `value` (a PLATO record, or part of one) with each bound BCE one year later: what a file written unconverted meant
 * by the date now read from it. The value itself, not a copy, where it has none. A source's words that are
 * the year alone, as the LPF reader writes a citation's, go with it.
 */
export function aYearLater(value) {
  if (Array.isArray(value)) { const out = value.map(aYearLater); return out.some((x, i) => x !== value[i]) ? out : value; }
  if (!value || typeof value !== 'object') return value;
  let out = value, moved = false;
  const set = (k, v) => { if (v !== value[k]) { if (out === value) out = { ...value }; out[k] = v; return true; } return false; };
  for (const k of Object.keys(value)) if (BOUND_KEYS.includes(k)) moved = set(k, toAstronomical(value[k])) || moved; else set(k, aYearLater(value[k]));
  if (moved && typeof value.sourceLabel === 'string' && /^-\d+$/.test(value.sourceLabel)) set('sourceLabel', String(Number(value.sourceLabel) + 1));
  return out;
}
