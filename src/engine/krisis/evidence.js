// Krisis: what a place's own row says of it, for the review to show beside the suggestions (Map your data: two rows
// called Newton, one in Lancashire and one in Cheshire, were drawn alike). Read from the place's record as it is
// gathered (match.js), so that it is there whether the dataset is the table itself or the PLATO document made from it,
// whose notes keep each column the reader had no field for as "First mentioned: 1259" (hermes/columns.js).
//
// Kept in the work file (work.js, places[iri].given), for the review alone: no gazetteer is sent it, and
// no decision, nor anything written to a dataset, takes it. It is part of the review, and goes where the review goes: into
// the file downloaded, and into any project that holds the review, one saved to WHG or shared by a link among them.
import { chainOfNote } from '../hermes/within.js';
import { displayDate, displayDates, displayLabel } from '../../lib/years.js';

/** How much is kept of one place: this many facts, each this long; and with them the row it is, which is no fact of it. */
export const FACTS = 8, FACT_CHARS = 240;
/** The facts with no heading of their own in the record, each under a key the page words (plain-panels.js, GIVEN_WORDS). */
export const GIVEN_KEYS = ['row', 'within', 'date', 'source', 'description', 'note'];

const text = (v) => (typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '');
const cut = (s) => (s.length > FACT_CHARS ? `${s.slice(0, FACT_CHARS - 1).trimEnd()}…` : s);
/** A timespan in words: as the table wrote it, else its first and last year ("1212", "1212 to 1259", "from 1212", "until 1259"); a year BCE as "500 BCE", though the table wrote -499 (ISO 8601's year, as PLATO stores it). */
function when(t) {
  if (!t || typeof t !== 'object') return '';
  const from = text(t.startEarliest) || text(t.startLatest), to = text(t.endLatest) || text(t.endEarliest);
  if (text(t.sourceLabel)) return displayLabel(text(t.sourceLabel), from, to, ' to ');
  return from && to && from !== to ? displayDates(from, to, ' to ') : from ? (to ? displayDate(from) : `from ${displayDate(from)}`) : to ? `until ${displayDate(to)}` : '';
}
// A table with no column of sources is itself given as the source of its rows, by its file's name (columns.js).
const FILE_NAME = /\.(csv|tsv|txt|xlsx?|ods|geojson|json|jsonl|gz)$/i;
// A note's line "Heading: value", as a column with no field of its own is kept; not a web address ("https://…"), nor a sentence with a colon far into it.
const LINE = /^([^:\n]{1,60}): (\S.*)$/;
// A column with no heading leaves its values after a colon alone (": check").
const NO_HEADING = /^:\s+(\S.*)$/;
// Where the file is its own source, the row it cites is the place's own, counted as a spreadsheet counts it.
const ROW = /^row (\d+)(?:,|$)/;

/**
 * What the record says of the place, but for its names and its location, which the review shows of their own:
 * [[key, value], …], the key one of GIVEN_KEYS or a column's own heading, in the order a reader looks for them
 * (where it lies, then what the table's other columns say, then the source). `chain` is the regions the place lies in
 * where the reader gave them ([{ value }], widest first); without it they are read back from the note that keeps them.
 * A negated attestation says what is not so, and a source that is the table itself ("my places.csv") tells
 * nobody anything: neither is among them, but for the row it cites (['row', '8']), which is the place's own. A line of the
 * notes that begins no column is the rest of the cell above it (a cell of several lines). Empty when there is nothing.
 */
export function givenOf(record, { chain = null } = {}) {
  const facts = [], add = (k, v) => { const s = cut(text(v)); if (s && !facts.some(([a, b]) => a === k && b === s)) facts.push([k, s]); };
  let within = (chain || []).map((c) => text(c.value)).filter(Boolean);
  const dates = [], columns = [], sources = [];
  let row = '';
  const put = (list, k, v) => { if (text(v)) list.push([k, v]); };
  for (const a of Array.isArray(record?.attestations) ? record.attestations : []) {
    if (!a || typeof a !== 'object' || a.negated) continue;
    for (const t of Array.isArray(a.timespans) ? a.timespans : []) put(dates, 'date', when(t));
    for (const p of Array.isArray(a.properties) ? a.properties : []) if (p && /\/description$/.test(String(p.property))) put(columns, 'description', p.value);
    let cell = null;   // the column whose cell the lines after it carry on
    for (const line of text(a.notes).split('\n')) {
      const lies = chainOfNote(line, record.label);
      if (lies) { if (!within.length) within = lies; continue; }
      const m = LINE.exec(line.trim()), bare = NO_HEADING.exec(line.trim());
      if (m) put(columns, m[1].trim(), m[2]); else if (bare) put(columns, 'note', bare[1]);
      else if (cell && text(line)) { cell[1] = `${cell[1]} ${text(line)}`; continue; } else put(columns, 'note', line);
      cell = m || bare ? columns.at(-1) : null;
    }
    for (const c of Array.isArray(a.citations) ? a.citations : []) {
      const title = text(c?.source?.title);
      if (!row && FILE_NAME.test(title)) row = ROW.exec(text(c.locator))?.[1] || '';
      if (title && !FILE_NAME.test(title)) put(sources, 'source', text(c.locator) ? `${title}, ${text(c.locator)}` : title);
    }
  }
  if (within.length) add('within', [...within].reverse().join(', '));
  for (const [k, v] of [...dates, ...columns, ...sources]) add(k, v);
  // Where there is more than is kept, the source stays: it is what the reader checks a match against.
  const at = row ? [['row', row]] : [];
  return facts.length <= FACTS ? [...at, ...facts] : [...at, ...facts.filter(([k]) => k !== 'source').slice(0, FACTS - 1), ...facts.filter(([k]) => k === 'source').slice(0, 1)];
}
/** Whether `v` is what givenOf() makes, as a work file is checked to hold it. */
export const isGiven = (v) => Array.isArray(v) && v.every((f) => Array.isArray(f) && f.length === 2 && f.every((x) => typeof x === 'string'));
