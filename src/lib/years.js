// Years before the common era. PLATO's are historical: -0500 is 500 BCE, -0001 is 1 BCE and the next year is 1 CE, so
// there is no year 0 (plato-tools#43). ISO 8601 and XSD 1.1 (xsd:gYear, xsd:date, xsd:dateTime), and so
// Linked Places Format and schema.org, count astronomically: 0000 is 1 BCE and -0499 is 500 BCE. A date is
// turned from one to the other here, wherever it crosses, and nowhere else.
//
// Deep time is left alone: a year of -100000 or earlier is a round figure ("575 million years ago"), the
// same in both, as the World Historical Gazetteer has it. So PLATO's dates always come back from the other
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
