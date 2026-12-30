// Hermes: the columns of a table of places: the worker's guess at what each holds, shown and changed, saved and loaded.
import { formatName, COLUMN_CHOICES, COLUMN_WORDS, columnWarnings, columnProblem, READING_WORDS, review as OWN_REVIEW } from '../engine/words.js';
import { mappingToSave, ROW_NUMBER, noDegrees, commaWords } from '../engine/hermes/columns.js';
import { ownNumbers, PLAIN_COLUMNS, choiceGroups, plainReason, plainWarning } from '../engine/plain-columns.js';
import { splitMatching } from '../engine/hermes/cluster.js';
import { label } from '../lib/press.js';
import { $, state, table, escapeHtml, isPlain } from './shared.js';
import { worker, gateOnColumns } from './run.js';
import { sayChosen, files, input } from './files.js';
import { idsUnder, rowsNumbered, rowNumberExamples, numberRows, canGoOn, removeRowNumbers, columnsFold, renderColumnOffers, lockColumns } from './column-offers.js';
import { daysSaid, wireDays } from './column-dates.js';
import { usedLevels, extraControls, refreshExtras, splitDefault, closeUpLevels, chooseLevel, chooseSplit } from './column-levels.js';
import { hasIdColumn, spellings, readingMessage } from './reading.js';
import { clearPreview } from './preview.js';
import { methodos, workflowStep } from './methodos-host.js';

const REVIEW_WORDS = OWN_REVIEW;   // the review's words, where W names the words for the columns
// ---- Hermes: which column of a table of places holds what -------------------------------------------
// The worker reads the columns and guesses (src/engine/hermes/columns.js); the page shows the guess,
// one choice for each column, with three examples and the reason for the guess, and the run is given
// the matching as it stands. The matching can be saved as JSON and loaded again.
export let columnsFrom, columnsSaved;
// A matching as text, in the file's order, to compare two by.
export const mappingText = (m) => JSON.stringify(table.columns.headers.map((h) => [h, m[h]]));
// The column options a run is given (Hermes's run, Krisis's match and finish): the matching shown, a pattern column in its object form.
export const columnOptions = () => mappingToSave(table.columns.mapping, table.columns.patterns, table.columns.levels, table.columns.splits);
export const isTable = (inp) => inp?.format === 'csv' || inp?.format === 'geojson';
// A workbook read as a table of places: the sheet read (the first not hidden, until another is
// chosen), sent with every command that reads the table.
const isSheet = (inp) => inp?.format === 'csv' && inp.container === 'workbook';
export const sheetOption = () => ({ ...(isSheet(input) && input.sheet !== undefined ? { sheet: input.sheet } : {}), ...(headingFor === input && headingRow ? { headingRow } : {}), ...(table.totalFor === input && table.withoutRows.length ? { withoutRows: table.withoutRows } : {}) });
// The row the headings are in, once the user has said (the engine's own reading of it otherwise: hermes/heading-row.js),
// for the file detected and the sheet read; sent with the sheet, by every command that reads the table.
let headingFor = null, headingRow = null, headingBefore = null, headingFault = null;
/** How the table is read, for a workflow to keep with its columns: only what a run could not tell for itself, or null. */
export function readingKept() {
  if (!isTable(input)) return null;
  const { sheet, ...rows } = sheetOption(), r = { ...(input.sheets?.length > 1 ? { sheet } : {}), ...rows, ...(input.headingDoubt === true ? firstRowOption() : {}) };
  return Object.keys(r).length ? r : null;
}
/** A table read again as a workflow kept it (readingKept). */
export function applyReading(r) {
  if (!r) return;
  if (isSheet(input) && input.sheets.some((s) => s.name === r.sheet)) input.sheet = r.sheet;
  if (Number.isInteger(r.headingRow)) { headingFor = input; headingRow = r.headingRow; }
  if (Array.isArray(r.withoutRows)) { table.totalFor = input; table.withoutRows = [...r.withoutRows]; table.totalKept = false; }
  if (typeof r.firstRowIsPlace === 'boolean') { firstRowOption(); table.firstRowOn = r.firstRowIsPlace; if ($('reading-firstRowIsPlace')) $('reading-firstRowIsPlace').checked = table.firstRowOn; }
}
// A table of one column that may have no heading row (input.js, headingDoubt): its first row is read as
// a place while the Reading option says so, as it does until it is unticked. Sent with every command
// that reads the table's columns, and with a run's options (readingOptions).
// The choice is kept for the file detected (a new detection is a new `input`, and starts ticked): the
// columns are asked for before the Reading options are drawn again, so the box itself may be another file's.
let firstRowFor = null;
export const firstRowOption = () => {
  if (firstRowFor !== input) { firstRowFor = input; table.firstRowOn = true; }
  return input?.headingDoubt === true ? { firstRowIsPlace: table.firstRowOn } : {};
};
// The choice of sheet, above the columns table, when the workbook has more than one.
function sheetControl() {
  if (!isSheet(input) || !(input.sheets?.length > 1)) return '';
  const W = COLUMN_WORDS;
  const options = input.sheets.map((s) => `<option value="${escapeHtml(s.name)}"${s.name === input.sheet ? ' selected' : ''}>${escapeHtml(s.hidden ? W.sheetHidden(s.name) : s.name)}</option>`).join('');
  return `<p class="sheet-choice"><label for="columns-sheet">${escapeHtml(W.sheetLabel)}</label> <select id="columns-sheet" data-tip="${escapeHtml(W.sheetTip)}">${options}</select></p>`;
}
export function requestColumns(saved, from) {
  const id = ++table.columnsAsked;
  if (saved === undefined) $('columns').innerHTML = `<h3 id="columns-h">${COLUMN_WORDS.heading}</h3>${sheetControl()}<p>${COLUMN_WORDS.looking}</p>`;
  // The table with its days added by Chronos (column-dates.js): what was said of the first one's columns is said of these.
  const carried = saved === undefined && table.carried?.file === files[0] ? table.carried : null;
  if (carried) saved = carried.columns;
  columnsFrom = from; columnsSaved = saved;
  state.sheet = sheetOption().sheet ?? null;
  clearPreview();   // the matching is being read again (another sheet, a matching loaded)
  worker.postMessage({ cmd: 'columns', id, files, saved, ...sheetOption(), ...firstRowOption() });
  if (carried) sameColumns = { id, was: { reasons: carried.reasons, first: carried.first, messages: [] }, carried };
}
export function onColumns(d) {
  if (d.id !== table.columnsAsked) return;                    // an answer about a file no longer chosen
  const W = COLUMN_WORDS;
  // The row given for the headings cannot be read from: said beside the field, and the table is as it was.
  if (d.error && headingFor === input && headingRow) { headingRow = headingBefore; headingBefore = null; headingFault = d.error; requestColumns(columnsSaved, columnsFrom); return; }
  if (d.error) {
    $('columns').innerHTML = `<h3 id="columns-h">${W.heading}</h3>${sheetControl()}<p class="warn">${escapeHtml(W.cannotRead(d.error))}</p>`;
    state.columns = { error: d.error };
    gateOnColumns();
    methodos.tableRead(false);
    return;
  }
  // With no prototype, so that a column called "__proto__" is a column like any other (columns.js).
  const own = (o) => Object.assign(Object.create(null), o);
  table.columns = { headers: d.headers, examples: own(d.examples), fields: d.fields, mapping: own(d.mapping), reasons: own(d.reasons), gazetteer: d.gazetteer || [],
    // A column of a gazetteer's ids: the pattern suggested for it, and the patterns confirmed (or saved).
    patterns: own(d.patterns || {}), suggested: own(d.suggested || {}), first: own(d.mapping),
    // The columns of values that look like dates, and the row the headings were read from.
    dated: own(d.dated || {}), worded: own(d.worded || {}), renamed: d.renamed || [], demoted: own(d.demoted || {}), heading: d.heading || null,
    // A region's level ("within"), and a column split into levels, as the engine read them (columns.js).
    levels: own(d.levels || {}), splits: own(Object.fromEntries(Object.entries(d.splits || {}).map(([h, x]) => [h, { ...x, levels: [...x.levels] }]))) };
  // A saved matching that numbers the rows (columns.js, ROW_NUMBER): the made column is shown last, as "Number the rows" adds it.
  if (d.mapping[ROW_NUMBER] === 'id' && !d.headers.includes(ROW_NUMBER)) { table.columns.headers = [...d.headers, ROW_NUMBER]; table.columns.examples[ROW_NUMBER] = rowNumberExamples(); }
  // A column the saved matching gives, and the engine took as given, says so in the page's words;
  // one it could not take keeps the engine's reason.
  if (d.saved && !(sameColumns?.id === d.id && sameColumns.carried)) for (const h of d.headers) if (d.reasons[h] && d.problems.every((p) => p.example !== h && !String(p.example).startsWith(`${h}: `))) table.columns.reasons[h] = W.saved;
  // The same table without its total: the columns are as they were left, and nothing is said of a matching loaded.
  const carried = sameColumns?.id === d.id ? sameColumns.carried : null;
  if (sameColumns?.id === d.id) { const { was } = sameColumns; Object.assign(table.columns, { reasons: carried ? own({ ...table.columns.reasons, ...was.reasons }) : was.reasons, first: carried ? own({ ...table.columns.first, ...was.first }) : was.first, messages: was.messages }); sameColumns = null; }
  else table.columns.messages = d.saved ? [W.loaded(columnsFrom || ''), ...d.problems.map(columnProblem)] : [];
  if (carried) {
    table.columns.days = carried.days;
    if (carried.sameId && $('reading-sameId')) $('reading-sameId').checked = true;
    if (Object.keys(carried.clusters).length) spellings.load(carried.clusters);
  }
  renderColumns();
  spellings.columns(table.columns.headers, table.columns.headers.find((h) => table.columns.mapping[h] === 'name'));
  // Krisis: the matching a resumed review was made with, as read for the file chosen, is the one its Finish compares with.
  if (d.id === table.reviewColumnsAsked) { table.reviewMapping = mappingText(columnOptions()); state.reviewColumns = Object.assign(Object.create(null), table.columns.mapping); }
  gateOnColumns();
  methodos.tableRead(true);
  if (carried) { $('columns-days').scrollIntoView({ block: 'center' }); $('columns-days').focus({ preventScroll: true }); }
}
/** How many rows the table has (the engine counts them after the columns are shown; not for a large file). */
export function onColumnsCount(d) {
  if (d.id !== table.columnsAsked || !table.columns || d.rows === undefined) return;
  table.columns.counts = { rows: d.rows, empty: d.empty, numbered: d.numbered || [], total: d.total || null, filled: Object.assign(Object.create(null), d.filled) };
  if (table.totalFor === input && table.withoutRows.length) table.withoutRows = d.without || [];   // (one that no longer holds what it did, the file changed since, is read: it is not said to be left out)
  sayChosen();
  renderColumnWarnings();   // (a total at the foot, and a column of numbers, are known once every row is read)
  state.columns.counted = countedWords();
  methodos.offerMap();
}
/**
 * The table in a few words: "12 places, 5 columns (1 empty row skipped)". Each row is a place where one column is the
 * name and none the address (rows of one address are one place); otherwise the rows are counted as rows.
 */
export function columnsAsPlaces() {
  const c = table.columns?.counts;
  if (!c) return null;
  const read = (f) => table.columns.headers.filter((h) => table.columns.mapping[h] === f), [name] = read('name');
  const each = name !== undefined && !read('address').length && !read('alternativeNames').length && !$('reading-sameId')?.checked;
  return { c, each, places: each ? c.filled[name] : undefined };
}
export function countedWords() {
  const counted = columnsAsPlaces();
  if (!counted) return null;
  const { c, each, places } = counted;
  return COLUMN_WORDS.counted({ places, rows: c.rows, columns: table.columns.headers.filter((h) => h !== ROW_NUMBER).length, empty: c.empty, unnamed: each ? c.rows - places : 0 });
}
/** The headings read from another row: the table is then another, so its columns are read again and guessed afresh. */
function useHeadings(row) {
  headingBefore = headingFor === input ? headingRow : null; headingFault = null;
  headingFor = input; headingRow = row;
  table.totalFor = null; table.withoutRows = [];
  table.columns = null; state.columns = null;
  spellings.reset(true);
  requestColumns();
  gateOnColumns();
}
// Another sheet of the workbook: its columns are asked for again, and guessed afresh.
function chooseSheet(name) {
  if (!isSheet(input) || !input.sheets.some((s) => s.name === name)) return;
  input.sheet = name;
  headingRow = null; table.totalFor = null; table.withoutRows = [];   // another sheet's headings, and its total, are its own
  $('chosen').querySelector('p').innerHTML = `This looks like <span class="detected">${escapeHtml(formatName(input))}</span>.`;
  table.columns = null; state.columns = null;
  spellings.reset(true);   // groups found in another sheet are not this one's
  requestColumns();
  gateOnColumns();
}
/** The total at the foot of the table left out, or put back: the table is read again, its columns as they are. */
let sameColumns = null;
export function leaveOut(rows) {
  if (!table.columns || state.columnsLocked) return;
  if (table.totalFor !== input) table.totalFor = input;
  table.withoutRows = rows; table.totalKept = !rows.length;
  const was = table.columns;
  requestColumns(columnOptions(), columnsFrom);
  sameColumns = { id: table.columnsAsked, was };
}
export const totalAsked = () => !!columnsStep() && !!table.columns?.counts?.total && !(table.totalFor === input && table.totalKept);
export const columnsStep = () => (isPlain() && workflowStep?.op === 'read.columns' && table.columns ? workflowStep : null);
function choiceOptions(chosen) {
  const keys = [...Object.keys(COLUMN_CHOICES).filter((k) => table.columns.fields[k] || k === 'note' || k === 'skip'),
    ...Object.keys(table.columns.fields).filter((k) => !COLUMN_CHOICES[k])];     // a field these words do not yet name
  const option = (k, words) => `<option value="${k}"${k === chosen ? ' selected' : ''}>${escapeHtml(words)}</option>`;
  // In a scholar-facing workflow the few that most tables need come first, in plain words, and the rest under "More".
  if (isPlain()) return choiceGroups(keys).map(([h, ks]) => `<optgroup label="${h}">${ks.map(([k, words]) => option(k, words)).join('')}</optgroup>`).join('');
  return keys.map((k) => option(k, COLUMN_CHOICES[k] || k)).join('');
}
export function renderColumns() {
  const c = table.columns, geojson = input.format === 'geojson', plain = isPlain(), W = plain ? { ...COLUMN_WORDS, ...PLAIN_COLUMNS } : COLUMN_WORDS;
  const why = (h) => escapeHtml(plain ? plainReason(c.reasons[h] || '') : c.reasons[h] || '');
  const rows = c.headers.map((h, i) => {
    const ex = c.examples[h] || [];
    // The made column of row numbers: named as made up, read as the id and nothing else, with a button to take it away.
    if (h === ROW_NUMBER && rowsNumbered()) {
      return `<tr class="column-made"><th scope="row">${escapeHtml(W.rowNumberColumn)}</th>`
        + `<td><ul class="examples">${ex.map((v) => `<li>${escapeHtml(v)}</li>`).join('')}</ul></td>`
        + `<td>${escapeHtml(COLUMN_CHOICES.id)} <button type="button" id="columns-unnumber">${escapeHtml(W.removeNumbers)}</button></td>`
        + `<td id="column-why-${i}" class="why-guess">${plain ? escapeHtml(PLAIN_COLUMNS.numbered) : why(h)}</td></tr>`;
    }
    return `<tr><th scope="row"><code>${escapeHtml(h)}</code></th>`
      + `<td>${ex.length ? `<ul class="examples">${ex.map((v) => `<li>${escapeHtml(v.length > 60 ? v.slice(0, 59) + '…' : v)}</li>`).join('')}</ul>` : `<em>${W.noExamples}</em>`}</td>`
      + `<td><label for="column-${i}" class="visually-hidden">${escapeHtml(W.selectLabel(h))}</label><select id="column-${i}" data-column="${i}" aria-describedby="column-why-${i}">${choiceOptions(c.mapping[h])}</select>${patternControl(h, i)}<span id="column-extra-${i}" class="column-extra">${extraControls(h, i)}</span></td>`
      + `<td id="column-why-${i}" class="why-guess">${why(h)}</td></tr>`;
  }).join('');
  $('columns').innerHTML = `<h3 id="columns-h">${W.heading}</h3>${sheetControl()}<p>${escapeHtml(plain ? W.intro : `${W.intro(geojson)} ${W.base}`)}</p>`
    + headingControl()
    + `<p id="columns-locked" class="columns-locked" hidden>${escapeHtml(REVIEW_WORDS.columnsLocked)}</p>`
    + daysSaid() + `<div class="columns-scroll"><table class="columns-table"><caption>${escapeHtml(W.caption(files[0]?.name || '', geojson))}</caption>`
    + `<thead><tr><th scope="col">${W.column}</th><th scope="col">${W.examples}</th><th scope="col">${W.readAs}</th><th scope="col">${W.why}</th></tr></thead><tbody>${rows}</tbody></table></div>`
    + `<div id="columns-messages" aria-live="polite">${c.messages.map((m) => `<p>${escapeHtml(m)}</p>`).join('')}</div>`
    + `<div id="columns-warnings" aria-live="polite"></div><p id="columns-whg" class="columns-hint" hidden></p>`
    + headingField() + `<div class="actions columns-files"><button type="button" id="columns-save">${W.save}</button><button type="button" id="columns-load">${W.load}</button>`
    + `<input type="file" id="columns-file" accept=".json,application/json" hidden aria-label="${W.loadLabel}"><small>${escapeHtml(W.saveNote)}</small></div>`;
  if ($('columns-heading-read')) {
    const use = () => { const n = Number($('columns-heading-row').value); if (Number.isInteger(n) && n >= 1) useHeadings(n); };
    $('columns-heading-read').onclick = use; $('columns-heading-row').onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); use(); } };
  }
  $('columns-save').onclick = saveMatching;
  $('columns-load').onclick = () => $('columns-file').click();
  $('columns-file').onchange = (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) loadMatching(f); };
  // On a narrow screen each column is a card (styles.css), which takes a table's meaning from it unless it is said.
  if (plain) {
    const t = document.querySelector('#columns .columns-table'), role = (sel, r) => { for (const e of t.querySelectorAll(sel)) e.setAttribute('role', r); };
    t.classList.add('as-cards'); t.setAttribute('role', 'table');
    role('thead, tbody', 'rowgroup'); role('tr', 'row'); role('td', 'cell'); role('thead th', 'columnheader'); role('tbody th', 'rowheader');
  }
  columnsFold();
  renderColumnWarnings();
  lockColumns();
}
/** The row of the headings, for the user to give where these tools have it wrong and did not ask. A faulty one is said, and the fold it is in opened. */
function headingField() {
  if (!table.columns.heading) return '';
  const W = COLUMN_WORDS, fault = headingFor === input ? headingFault : null;
  if (fault) $('columns-expert').open = true;
  return `<p class="columns-heading"><label>${escapeHtml(W.headingsField)} <input type="number" id="columns-heading-row" min="1" step="1" value="${table.columns.heading.row}"></label> <button type="button" id="columns-heading-read">${escapeHtml(W.headingsRead)}</button> <span class="warn" role="status">${escapeHtml(fault || '')}</span></p>`;
}
/** The row the headings were read from, where it is not simply the first, or may be another: said, with one press for each (hermes/heading-row.js). */
function headingControl() {
  const g = table.columns.heading, W = COLUMN_WORDS;
  if (!g || (g.row === 1 && !g.other)) return '';
  // Asked only until it is answered; the way back stays.
  const answered = headingFor === input && headingRow === g.row, asks = !answered && g.other > g.row, use = (row, words) => `<button type="button" data-heading-row="${row}">${escapeHtml(words)}</button>`;
  return `<p id="columns-headings" class="columns-offer">${escapeHtml(asks ? W.headingsSeem(g.other) : W.headingsFrom(g.row))} ${asks ? `${use(g.other, W.headingsUse(g.other))} ${use(g.row, W.headingsKeep(g.row))}` : use(g.other || 1, W.headingsUse(g.other || 1))}</p>`;
}
// A column of a gazetteer's ids, with a pattern suggested (or confirmed): a box to tick to make its
// web addresses with the pattern, unticked until the user confirms it.
function patternControl(h, i) {
  const c = table.columns, pattern = Object.hasOwn(c.patterns, h) ? c.patterns[h] : c.suggested[h]?.pattern;
  if (!pattern) return '';
  return `<label class="use-pattern"><input type="checkbox" id="column-pattern-${i}" data-pattern-column="${i}"${Object.hasOwn(c.patterns, h) ? ' checked' : ''}> ${escapeHtml(COLUMN_WORDS.usePattern)} <code>${escapeHtml(pattern)}</code></label>`;
}
export function renderColumnWarnings() {
  const warnings = columnWarnings(table.columns.mapping, table.columns.gazetteer, table.columns.suggested, table.columns.patterns, table.columns.levels, table.columns.splits);
  // Coordinates the table seems to have, kept as notes because they could not be read: said, unless something else gives the location.
  const read = Object.values(table.columns.mapping), locates = ['wkt', 'geometry', 'gridref'].some((f) => read.includes(f)) || (read.includes('latitude') && read.includes('longitude'));
  const kept = Object.entries(table.columns.demoted).filter(([h]) => table.columns.mapping[h] === 'note');
  if (!locates && kept.length) warnings.push(COLUMN_WORDS.coordinatesKept(Object.fromEntries(kept)));
  // A column chosen as a latitude or longitude, none of whose examples is one: every location would be lost, which is said here, where it can be put right.
  for (const h of table.columns.headers) if (noDegrees(table.columns.examples[h] || [], table.columns.mapping[h])) warnings.push(COLUMN_WORDS.noDegrees(h, table.columns.mapping[h], table.columns.examples[h][0]));
  // No ids: in place of the warning's sentence, what it means and the one press that puts it right.
  const W = COLUMN_WORDS, plain = isPlain(), P = PLAIN_COLUMNS;
  if (state.columns) state.columns.warnings = warnings;
  else state.columns = { warnings };
  // (In a scholar-facing workflow that press is the step's one button, under its title, and goes on by itself: #columns-ids.)
  const noIds = warnings.includes(W.noIds) && !table.columns.headers.includes(ROW_NUMBER), under = plain && workflowStep?.op === 'read.columns' && noIds;
  idsUnder(under);
  const html = warnings.map((w) => (w === W.noIds && noIds && plain ? '' : w === W.noIds && noIds
    ? `<p class="warn" id="columns-no-ids">${escapeHtml(W.noIdsOffer)} <button type="button" id="columns-number" data-tip="${escapeHtml(W.numberRowsTip)}">${escapeHtml(W.numberRows)}</button> <small>${escapeHtml(W.numberRowsNote)}</small></p>`
    : `<p class="warn">${escapeHtml(plain ? plainWarning(w) : w)}</p>`)).join('');
  // Drawn again only when it says something else, and the button's words changed on the button there: this is called at every
  // drawing of the step, and a press begun on one button and ended on another put in its place is no press.
  const box = $('columns-warnings'), number = () => $('columns-number');
  if (box.dataset.drawn !== html) { box.innerHTML = html; box.dataset.drawn = html; if (plain) methodos?.columnsChanged(); }
  if (number() && plain) {
    // A column that may hold the table's own numbers is asked about first; the rows are numbered instead only if it does not.
    const own = ownNumbers(table.columns.mapping, table.columns.counts?.numbered), ask = $('columns-own-ask'), use = $('columns-own'), said = own === null ? P.noIds : P.ownNumbersNote;
    ask.hidden = use.hidden = own === null; use.disabled = !!state.columnsLocked;
    if (own !== null && ask.textContent !== P.ownNumbers(own)) { ask.textContent = P.ownNumbers(own); label(use, P.useOwn); }
    if ($('columns-no-ids').textContent !== said) $('columns-no-ids').textContent = said;
    const go = canGoOn(), words = own !== null ? P.numberInstead : go ? P.numberAndGo : P.number;
    label(number(), words);
    number().toggleAttribute('data-go-on', go);
    // The one button marked is worked out again now that these are as they stand: the question about the table's own numbers
    // may come later than the words above it (the rows are counted after the columns are read), with nothing else drawn again.
    methodos?.onePrimary();
  }
  if (number()) number().disabled = !!state.columnsLocked;
  renderColumnOffers();
  state.columns = { headers: [...table.columns.headers], mapping: Object.assign(Object.create(null), table.columns.mapping), reasons: Object.assign(Object.create(null), table.columns.reasons), examples: table.columns.examples, warnings, messages: [...table.columns.messages],
    patterns: Object.assign(Object.create(null), table.columns.patterns), suggested: Object.assign(Object.create(null), table.columns.suggested),
    levels: Object.assign(Object.create(null), table.columns.levels), splits: JSON.parse(JSON.stringify(table.columns.splits)) };
}
// A choice for one column. A field one column only can be (the name, the id…) is taken from the
// column that had it, which is then kept as a note, and says why.
export function chooseColumn(i, field) {
  const W = COLUMN_WORDS, h = table.columns.headers[i];
  // A column of the file's own as the id or the address: the rows' numbers go (the made column is last, so `i` stands).
  if ((field === 'id' || field === 'address') && h !== ROW_NUMBER && rowsNumbered()) { removeRowNumbers(); $(`column-${i}`).value = field; }
  if (table.columns.fields[field]?.single) {
    table.columns.headers.forEach((other, j) => {
      if (j === i || table.columns.mapping[other] !== field) return;
      table.columns.mapping[other] = 'note'; table.columns.reasons[other] = W.movedTo(COLUMN_CHOICES[field] || field, h);
      $(`column-${j}`).value = 'note'; $(`column-why-${j}`).textContent = table.columns.reasons[other];
      dropPattern(other, j);
    });
  }
  const before = table.columns.mapping[h];
  table.columns.mapping[h] = field; table.columns.reasons[h] = [W.youChose, field === 'latitude' || field === 'longitude' ? commaWords(table.columns.examples[h] || []) : ''].filter(Boolean).join('; ');
  clearPreview();
  $(`column-why-${i}`).textContent = table.columns.reasons[h];
  // A region takes the next level; one no longer a region gives its level up. A split starts from its examples.
  if (field !== 'within' && Object.hasOwn(table.columns.levels, h)) { delete table.columns.levels[h]; closeUpLevels(); }
  if (field !== 'split') delete table.columns.splits[h];
  if (field === 'within' && before !== 'within') table.columns.levels[h] = Math.max(0, ...usedLevels()) + 1;
  if (field === 'split' && before !== 'split') table.columns.splits[h] = splitDefault(h);
  refreshExtras();
  // A pattern makes web addresses: it goes with the address, and with nothing else.
  if (field !== 'address') dropPattern(h, i);
  // Rows with the same id are one place only while a column is the id.
  if ($('reading-sameId')?.checked && !hasIdColumn()) { $('reading-sameId').checked = false; readingMessage(READING_WORDS.sameIdNoId); }
  renderColumnWarnings();
  sayChosen();
  methodos.offerMap();   // (a table is offered to be put on a map once a column holds its places' names)
}
function dropPattern(h, i) {
  delete table.columns.patterns[h];
  const box = $(`column-pattern-${i}`); if (box) box.checked = false;
}
// The box beside a suggested pattern: ticked, the column is the place's web address, made with it;
// unticked, the column goes back to what it was first read as (an address column without the pattern).
function choosePattern(i, on) {
  const h = table.columns.headers[i], pattern = Object.hasOwn(table.columns.patterns, h) ? table.columns.patterns[h] : table.columns.suggested[h]?.pattern;
  if (on && pattern) {
    $(`column-${i}`).value = 'address';
    chooseColumn(i, 'address');
    table.columns.patterns[h] = pattern;
  } else {
    const back = table.columns.first[h] === 'address' ? 'address' : 'note';
    $(`column-${i}`).value = back;
    chooseColumn(i, back);
    dropPattern(h, i);
  }
  renderColumnWarnings();
}
function saveMatching() {
  const a = document.createElement('a');
  // In the file's order, which an object would not keep for a column whose heading is a number.
  // A column made into web addresses through a pattern is saved in its object form (mappingToSave).
  const saved = mappingToSave(table.columns.mapping, table.columns.patterns, table.columns.levels, table.columns.splits);
  const mapped = table.columns.headers.map((h) => `${JSON.stringify(h)}: ${JSON.stringify(saved[h])}`);
  // With groups of spellings ticked, the mapping and the groups side by side ({ columns, clusters },
  // src/engine/hermes/cluster.js): never inside the mapping, where any key could be a column's heading.
  const groups = spellings.confirmed(), { sheet: _, ...rows } = sheetOption();
  // The row of the headings, where the user has said it, is saved beside them ({ columns, reading }).
  const beside = { ...(Object.keys(groups).length ? { clusters: groups } : {}), ...(Object.keys(rows).length ? { reading: rows } : {}) };
  const text = Object.keys(beside).length
    ? `{\n  "columns": {\n${mapped.map((l) => `    ${l}`).join(',\n')}\n  }${Object.entries(beside).map(([k, v]) => `,\n  "${k}": ${JSON.stringify(v, null, 2).replace(/\n/g, '\n  ')}`).join('')}\n}\n`
    : `{\n${mapped.map((l) => `  ${l}`).join(',\n')}\n}\n`;
  a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  a.download = (files[0]?.name || 'table').replace(/\.gz$/i, '').replace(/\.[^.]+$/, '') + '-columns.json';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
async function loadMatching(file) {
  let saved;
  try { saved = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer())); } catch { saved = undefined; }
  if (!saved || typeof saved !== 'object' || Array.isArray(saved)) {
    $('columns-messages').innerHTML = `<p class="warn">${escapeHtml(COLUMN_WORDS.notJson(file.name))}</p>`;
    state.columns = { ...state.columns, messages: [COLUMN_WORDS.notJson(file.name)] };
    return;
  }
  // A matching saved with groups of spellings: the mapping is read as before, and the groups shown, ticked as saved.
  const { columns: mapping, clusters, reading } = splitMatching(saved);
  applyReading(reading);
  if (clusters !== undefined) {
    try { spellings.load(clusters); }
    catch (e) { $('columns-messages').innerHTML = `<p class="warn">${escapeHtml(e.message)}</p>`; return; }
  }
  requestColumns(mapping, file.name);
}
export function wireColumns() {
  wireDays();
  $('columns').addEventListener('click', (e) => {
    if (e.target.id === 'columns-number') numberRows({ goOn: 'goOn' in e.target.dataset });
    else if (e.target.dataset.headingRow) useHeadings(Number(e.target.dataset.headingRow));
    else if (e.target.dataset.dateColumn) { const i = Number(e.target.dataset.dateColumn); $(`column-${i}`).value = 'date'; chooseColumn(i, 'date'); $(`column-${i}`).focus(); }
    else if (e.target.dataset.namesColumn) { const i = Number(e.target.dataset.namesColumn); $(`column-${i}`).value = 'alternativeNames'; chooseColumn(i, 'alternativeNames'); $(`column-${i}`).focus(); }
    else if (e.target.id === 'columns-unnumber') removeRowNumbers();
  });
  $('columns').addEventListener('change', (e) => {
    if (e.target.id === 'columns-sheet') chooseSheet(e.target.value);
    else if (e.target.matches('select[data-column]')) chooseColumn(Number(e.target.dataset.column), e.target.value);
    else if (e.target.matches('input[data-pattern-column]')) { choosePattern(Number(e.target.dataset.patternColumn), e.target.checked); clearPreview(); }
    else if (e.target.matches('select[data-level-column]')) { chooseLevel(Number(e.target.dataset.levelColumn), Number(e.target.value)); clearPreview(); }
    else if (e.target.matches('[data-split-column]')) { chooseSplit(Number(e.target.dataset.splitColumn), e.target.dataset.split, e.target); clearPreview(); }
  });
}
