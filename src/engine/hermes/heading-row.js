// Where a table's headings are, and which sheet of a workbook is the table (plato-tools#42). A spreadsheet
// often has a title above its headings ("Places in the Whalley Coucher Book"), and a workbook a sheet of
// notes before its table: read as they stand, the title is the heading of the first column, the headings
// become a place, and the notes are taken for the table. Pure: rows are lists of cells, as text.
import { knownHeading, plainHeading, namesPlace } from './columns.js';

/** The rows looked at, from the top, for the headings. */
export const HEAD_ROWS = 20;
const filled = (cells) => (cells || []).map((c) => String(c ?? '').trim()).filter(Boolean);
const isText = (c) => /\p{L}/u.test(c) && c.length <= 60 && !/^https?:/i.test(c);

/**
 * Which of `rows` (from the file's first row, blank ones included) holds the headings, as
 * { at, seems, above }: `at` the index of the row to read as the headings (-1 when every row is blank),
 * `seems` the index of another row that may be them, for the user to say, or undefined, and `above` what
 * stands above `at`. They are the first row that is not blank, except where that row and each one after
 * it fill one cell (a title, a note) until a row that fills several with different words. Such a row is
 * taken only when it cannot well be a place: it has a heading that is hardly ever a value (plainHeading:
 * "latitude", "place name"), or two that these tools know with rows of another kind under them. "Whalley,
 * town" is a place although "town" is a heading elsewhere: any other such row only seems to be the
 * headings, and one with a word that comes again under it is a row like the rest, and is not asked about.
 */
export function headingRow(rows) {
  const first = rows.findIndex((r) => filled(r).length);
  const none = { at: first, seems: undefined, above: [] };
  if (first < 0 || filled(rows[first]).length !== 1 || knownHeading(filled(rows[first])[0])) return none;
  const at = rows.findIndex((r, i) => i > first && i < HEAD_ROWS && filled(r).length > 1);
  if (at < 0) return none;
  const heads = filled(rows[at]);
  // A row that is not all different words, or with nothing under it, is not a row of headings.
  if (!heads.every(isText) || new Set(heads).size !== heads.length || !rows.slice(at + 1).some((r) => filled(r).length)) return none;
  const under = rows.slice(at + 1).filter((r) => filled(r).length), cell = (r, j) => String(r[j] ?? '').trim();
  if (rows[at].some((_, j) => cell(rows[at], j) && under.some((r) => cell(r, j) === cell(rows[at], j)))) return none;
  const like = (r) => Array.from({ length: rows[at].length }, (_, j) => (!cell(r, j) ? '-' : /\d/.test(cell(r, j)) ? '0' : 'a')).join('');
  const told = heads.some(plainHeading) || (heads.filter(knownHeading).length > 1 && !under.every((r) => like(r) === like(rows[at])));
  if (!told) return { ...none, seems: at };
  return { at, seems: undefined, above: rows.slice(first, at).flatMap(filled) };
}

/**
 * How much the first rows of a sheet look like a table of places: 3 for a row of headings one of which
 * names the place (or its address), of several columns, with rows under it; 2 for one such column alone;
 * 1 for any other table of several columns; 0 for none (a sheet of notes, an empty sheet).
 */
export function tableLikeness(rows) {
  const { at, seems } = headingRow(rows);
  if (at < 0) return 0;
  const heads = filled(rows[seems ?? at]), under = rows.slice((seems ?? at) + 1).filter((r) => filled(r).length);
  if (!under.length) return 0;
  if (heads.some(namesPlace)) return heads.length > 1 ? 3 : 2;
  return heads.length > 1 && under.some((r) => filled(r).length > 1) ? 1 : 0;
}
/** The sheet to read of a workbook's `sheets` ([{ name, hidden, rows }], rows the first of each): the first of those most like a table of places, none hidden unless all are. */
export function likeliestSheet(sheets) {
  const seen = sheets.filter((s) => !s.hidden), from = seen.length ? seen : sheets;
  let best;
  for (const s of from) { const k = tableLikeness(s.rows || []); if (!best || k > best.k) best = { s, k }; }
  return best?.s;
}
