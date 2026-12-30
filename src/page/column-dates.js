// A column of dates in the source's own words ("Michaelmas 14 Henry VI"), its days worked out by Chronos where the columns are matched.
// A year, two years or an ISO date gives its days already (hermes/columns.js, yearsOf); of anything else the table keeps the words alone,
// until "Work out the days" is pressed. The column is then read by Chronos's own Table view (src/chronos/table.js), out of sight, with
// its own settings. Where every wording has one reading or none it is done on this screen; where one has several, that view is opened
// for a person to choose. Either way the table with the days added is a file of its own, NAME-dates.csv, chosen in place of the first with
// what was said of the other columns kept: it is what the report names, and what "plato-tools dates --keep-plain" writes.
import { COLUMN_WORDS } from '../engine/words.js';
import { chronosColumn } from '../engine/hermes/columns.js';
import { $, state, table, escapeHtml, isPlain } from './shared.js';
import { files, input, choose } from './files.js';
import { columnOptions, sheetOption } from './columns.js';
import { isPasted } from './column-offers.js';
import { spellings } from './reading.js';
import { keepChoice } from './kept.js';
import { saveBlob } from './results.js';
import { chronosTable, openChronosTable, leaveChronos } from './chronos-panel.js';
import { methodos } from './methodos-host.js';

/** The hint under a column read as the date, where some of its values are not plain years and nothing gives the earliest and latest: or ''. */
export function datesHint(h, i) {
  const c = table.columns, W = COLUMN_WORDS;
  if (c.mapping[h] !== 'date' || !Object.hasOwn(c.worded, h) || Object.values(c.mapping).some((f) => f === 'start' || f === 'end')) return '';
  if (input?.format !== 'csv' || input.headingDoubt === true || files.length !== 1 || state.columnsLocked || isPlain() || isPasted() || methodos.following()) return '';
  return `<small class="column-hint" data-hint="days">${escapeHtml(W.datesWorded(c.worded[h]))} <button type="button" data-days-column="${i}" aria-label="${escapeHtml(W.datesWorkLabel(h))}">${escapeHtml(W.datesWork)}</button> <span class="warn" role="status" id="column-days-said"></span></small>`;
}

// What was handed to Chronos: { file, sheet…, column, and what was said of the columns }, to go back to ("Change how they are read").
let handed = null, busy = false;
export async function workOutDays(i) {
  if (busy) return;
  const h = table.columns.headers[i], button = document.querySelector('[data-days-column]'), W = COLUMN_WORDS;
  handed = { file: files[0], ...sheetOption(), column: h, columns: columnOptions(), headers: [...table.columns.headers], reasons: table.columns.reasons, first: table.columns.first,
    clusters: spellings.confirmed(), sameId: !!$('reading-sameId')?.checked };
  const mine = handed;
  busy = true; button.setAttribute('aria-disabled', 'true'); $('column-days-said').textContent = W.datesWorking;
  try {
    const view = await chronosTable(), n = await view.take(mine);
    if (files[0] !== mine.file || !table.columns) return;          // another file was chosen meanwhile
    if (n.toChoose) await openChronosTable(useDays); else await useDays();
  } catch (e) {
    console.error(e);
    if ($('column-days-said')) $('column-days-said').textContent = W.datesFailed(e.message);
  } finally { busy = false; document.querySelector('[data-days-column]')?.removeAttribute('aria-disabled'); }
}
/** Chronos's table, with the days as they now stand, chosen in place of the one handed to it. */
async function useDays() {
  const { text, name, added, n, home } = await (await chronosTable()).finish(), was = handed;
  leaveChronos();
  const file = new File([text], name, { type: 'text/csv' }), [earliest, latest, ...rest] = added, W = COLUMN_WORDS;
  const own = (o) => Object.assign(Object.create(null), o), columns = own(was.columns), reasons = own(was.reasons), first = own(was.first);
  for (const [h, field] of [[earliest, 'start'], [latest, 'end']]) { columns[h] = first[h] = field; reasons[h] = W.datesAdded; }
  for (const h of rest) { const { field, reason } = chronosColumn(h); columns[h] = first[h] = field; reasons[h] = reason; }
  table.carried = { file, columns, reasons, first, clusters: was.clusters, sameId: was.sameId, days: { name, n, home, file } };
  choose([file]); keepChoice([file]);
}
/** Above the columns, of a table whose days were worked out here: what came of it, and the ways to change or save it. */
export function daysSaid() {
  const d = table.columns.days, W = COLUMN_WORDS;
  if (!d) return '';
  return `<div id="columns-days" class="columns-days" tabindex="-1"><p>${escapeHtml(W.datesDone(d.name, d.n))}</p><p>${escapeHtml(W.datesHome(d.home))} <button type="button" id="columns-days-change">${escapeHtml(W.datesChange)}</button> <button type="button" id="columns-days-save">${escapeHtml(W.datesSave(d.name))}</button></p></div>`;
}
export function wireDays() {
  $('columns').addEventListener('click', async (e) => {
    if (e.target.dataset.daysColumn) workOutDays(Number(e.target.dataset.daysColumn));
    else if (e.target.id === 'columns-days-save') { const d = table.columns.days; saveBlob(d.file, d.name); }
    else if (e.target.id === 'columns-days-change' && handed && !busy) {
      busy = true;
      try { await (await chronosTable()).take(handed); await openChronosTable(useDays); } catch (err) { console.error(err); } finally { busy = false; }
    }
  });
}
