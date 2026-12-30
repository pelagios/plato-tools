// A table of dates opened from a file (CSV, or a sheet of a workbook) with the tools' own reader of tables, and written again as CSV.
import Papa from 'papaparse';
import { detect, readable, DataError } from '../input.js';
import { openTable, withSheet, withReading } from '../hermes/generic.js';
export { yearsOf as plainDate } from '../hermes/columns.js';

export const MOST_ROWS = 100000;   // the rows are held in memory, with what is made of them

/** { headers, rows, sheets, sheet, notes } of a file. What is not a table is a DataError that says what it is. */
export async function openDates(file, { sheet, headingRow, withoutRows } = {}) {
  let input = await detect([file]);
  if (input?.format !== 'csv') throw new DataError(`${file.name} is not a table that Chronos can read: give it a CSV file, or a workbook (.xlsx or .ods).${input?.reason ? ` ${input.reason}` : ''}`);
  if (!readable(input) && input.container !== 'workbook') throw new DataError(input.reason);
  input = withReading(withSheet(input, sheet), { headingRow, withoutRows });
  const t = await openTable(input);
  if (t.empty) throw new DataError(`The table in ${file.name} has no rows.`);
  const rows = [], notes = [];
  let extra = 0;
  for await (const r of t.rows()) {
    if (!r.row) continue;
    if (r.extra?.length) extra++;
    rows.push(r.row);
    if (rows.length > MOST_ROWS) throw new DataError(`${file.name} has more than ${MOST_ROWS.toLocaleString('en-GB')} rows, which is more than Chronos reads at once. Divide it, and read each part.`);
  }
  if (extra) notes.push(`${extra} ${extra === 1 ? 'row has' : 'rows have'} more cells than the headings, and the cells beyond them are not in the file saved.`);
  for (const p of t.headProblems ?? []) notes.push(p.example);
  return { headers: t.headers, rows, sheets: (input.sheets ?? []).map((s) => s.name), sheet: input.sheet ?? null, notes };
}

export const asCsv = ({ fields, data }) => '\ufeff' + Papa.unparse({ fields, data }, { newline: '\r\n' }) + '\r\n';
export const savedName = (name) => `${name.replace(/\.[^.]+$/, '')}-dates.csv`;
