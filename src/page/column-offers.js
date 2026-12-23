// Hermes: what is asked or offered beside the columns, in a scholar-facing workflow above all: numbering the rows, the
// regions the places lie in, the total at the table's foot, the pasted list put right; and the columns locked under a review.
import { COLUMN_WORDS, READING_WORDS } from '../engine/words.js';
import { ROW_NUMBER, ROW_NUMBER_REASON, rowNumberId, isCountryHeading } from '../engine/hermes/columns.js';
import { ownNumbers, PLAIN_COLUMNS, whgMissing, regionColumns } from '../engine/plain-columns.js';
import { pastedListFile, pastedLines, pastedDoubts, pastedFrom, linesOf, PASTED_FILE_NAME } from '../engine/hermes/pasted.js';
import { $, state, table, review, escapeHtml, isPlain } from './shared.js';
import { gateOnColumns } from './run.js';
import { choose, sayChosen, files, input } from './files.js';
import { isTable, leaveOut, totalAsked, columnsStep, renderColumns, renderColumnWarnings, chooseColumn } from './columns.js';
import { hasIdColumn, readingMessage } from './reading.js';
import { clearPreview } from './preview.js';
import { keepChoice } from './kept.js';
import { methodos } from './methodos-host.js';

// ---- Hermes: "Number the rows" (D1, 13 November 2026) ---------------------------------------------
// A table with no column of ids or addresses is offered one press that gives each row a plain id,
// row-1, row-2… by its place in the file. It is a made column, "(row number)" in the matching (so a
// saved matching keeps it, and the command line reads it), shown last in the table as made up, with
// a button to take it away. Nothing is made from a name, and nothing unasked. Choosing a column of
// the file as the id or the address takes the numbers away: one column only can be either.
export const idsBox = Object.assign(document.createElement('div'), { id: 'columns-ids', className: 'columns-ids' });
export function idsUnder(on) {
  if (on === !!idsBox.parentElement) return;
  if (on) { idsBox.innerHTML = '<p id="columns-own-ask" hidden></p><button type="button" id="columns-own" hidden></button> <button type="button" id="columns-number"></button><p id="columns-no-ids"></p>'; $('step-own').prepend(idsBox); } else { idsBox.remove(); idsBox.replaceChildren(); }
  $('step-own').hidden = !$('step-own').children.length;
  methodos?.columnsChanged();
}
export const rowsNumbered = () => !!table.columns && table.columns.mapping[ROW_NUMBER] === 'id' && table.columns.headers.includes(ROW_NUMBER);
// As many examples as the file's own columns show (three, or fewer for a short file).
export const rowNumberExamples = () => Array.from({ length: Math.max(1, ...table.columns.headers.filter((h) => h !== ROW_NUMBER).map((h) => (table.columns.examples[h] || []).length)) }, (_, k) => rowNumberId(k + 1));
// In a scholar-facing workflow (`goOn`) the numbers are what the step was waiting for: the step is said done by the same
// press, unless something else on it still needs an answer.
export function numberRows({ goOn = false } = {}) {
  if (!table.columns || rowsNumbered() || table.columns.headers.includes(ROW_NUMBER) || state.columnsLocked) return;
  table.columns.headers.push(ROW_NUMBER);
  table.columns.mapping[ROW_NUMBER] = 'id'; table.columns.reasons[ROW_NUMBER] = ROW_NUMBER_REASON; table.columns.examples[ROW_NUMBER] = rowNumberExamples();
  clearPreview();
  renderColumns();
  gateOnColumns();
  const done = $('methodos-done');
  // (That button is not shown while the rows need numbers: src/methodos/page.js.)
  if (goOn && canGoOn() && done && !done.disabled) done.click();
}
/** The table's own column of numbers taken as its ids, and the step gone on from, as "Number the rows and continue" does. */
function useOwnNumbers() {
  const h = ownNumbers(table.columns?.mapping, table.columns?.counts?.numbered), go = canGoOn(), i = table.columns?.headers.indexOf(h);
  if (h === null || h === undefined || state.columnsLocked) return;
  $(`column-${i}`).value = 'id'; chooseColumn(i, 'id'); gateOnColumns();
  const done = $('methodos-done');
  if (go && done && !done.disabled) done.click();
}
/** Whether nothing but the rows' numbers stands between the columns and the next step: no other warning, and no question about regions open. */
export const canGoOn = () => !!regionStep() && !regionsAsked() && !totalAsked() && !state.columns.warnings.some((w) => w !== COLUMN_WORDS.noIds);
export function removeRowNumbers() {
  if (!rowsNumbered()) return;
  table.columns.headers = table.columns.headers.filter((h) => h !== ROW_NUMBER);
  for (const o of [table.columns.mapping, table.columns.reasons, table.columns.examples, table.columns.first]) delete o[ROW_NUMBER];
  if ($('reading-sameId')?.checked && !hasIdColumn()) { $('reading-sameId').checked = false; readingMessage(READING_WORDS.sameIdNoId); }
  clearPreview();
  renderColumns();
  gateOnColumns();
}
// In a scholar-facing workflow what is not needed to check the columns (the reading options, groups of spellings, the
// preview, saving the matching and loading one) is in a fold under them, and put back where it was outside one. The
// reading options stay in sight where one of them is a question about this file (a list whose first row may be a name).
const COLUMN_PARTS = ['reading', 'spellings', 'preview', 'preview-result'].map((id) => (id === 'preview' ? document.querySelector('#action > .previewing') : $(id)));
const columnMarks = new Map();
export function columnsFold() {
  const plain = isPlain() && isTable(input), box = $('columns-expert'), body = $('columns-expert-body');
  for (const node of COLUMN_PARTS) {
    const fold = plain && !(node.id === 'reading' && input.headingDoubt === true);
    if (fold && node.parentElement !== body) { const mark = document.createComment('columns'); node.before(mark); columnMarks.set(node, mark); body.append(node); }
    if (!fold && node.parentElement === body) { columnMarks.get(node).replaceWith(node); columnMarks.delete(node); }
  }
  const files = document.querySelector('#columns .columns-files');
  if (plain && files) $('columns-expert-files').replaceChildren(...[document.querySelector('#columns .columns-heading'), files].filter(Boolean));
  if (!plain) { $('columns-expert-files').replaceChildren(); box.open = false; }
  box.hidden = !plain;
  box.querySelector('summary').textContent = PLAIN_COLUMNS.expertSummary; box.querySelector('.expert-note').textContent = PLAIN_COLUMNS.expertNote;
}
// The regions a table gives, offered at the columns of a scholar-facing workflow that asks about them ("has-regions",
// no by default): yes makes its plan again with the step that settles them (src/methodos/page.js, answer).
let regionsRefused = null;   // the workflow, by its id, whose user said no here
const regionStep = () => { const s = isPlain() ? methodos?.step() : null; return s?.op === 'read.columns' && typeof s.answers['has-regions'] === 'boolean' ? s : null; };
function regionsOffered() {
  const s = regionStep(), cols = s && table.columns ? regionColumns(table.columns.mapping, isCountryHeading) : [];
  if (!cols.length) return null;
  const on = s.answers['has-regions'];
  return { cols, on, refused: !on && regionsRefused === methodos.id() };   // open until one is pressed
}
const regionsAsked = () => { const o = regionsOffered(); return !!o && !o.on && !o.refused; };
// Both questions, the total's and the regions', stand under the step's title, before its button: neither is needed to go on, and each says what follows if it is passed over.
const asksBox = Object.assign(document.createElement('div'), { className: 'columns-asks', innerHTML: '<div id="columns-pasted" class="columns-pasted" hidden></div><div id="columns-total" class="columns-offer" aria-live="polite" hidden></div><div id="columns-regions" class="columns-offer" aria-live="polite" hidden></div>' });
export function renderColumnOffers() {
  const [list, sums, box] = asksBox.children, hint = $('columns-whg');
  if (!hint || !table.columns) return;
  const o = regionsOffered(), P = PLAIN_COLUMNS, step = columnsStep(), press = (act, words) => `<button type="button" data-total="${act}">${escapeHtml(words)}</button>`;
  const left = step && table.totalFor === input && table.withoutRows.length, total = step ? table.columns.counts?.total : null;
  const totals = [left ? `<p>${escapeHtml(P.totalGone(table.withoutRows.flatMap((x) => x.cells)))} ${press('back', P.totalBack)}</p>` : '',
    !total ? '' : totalAsked() ? `<p>${escapeHtml(P.total(total.cells))}</p><p>${press('out', P.totalOut)} ${press('keep', P.totalKeep)}</p>` : `<p>${escapeHtml(P.totalKept)} ${press('out', P.totalOut)}</p>`].join('');
  sums.hidden = !totals;
  if (sums.innerHTML !== totals) sums.innerHTML = totals;
  box.hidden = !o;
  const html = !o ? '' : o.refused ? `<p>${escapeHtml(P.regionsNotUsed)} <button type="button" data-regions="yes">${escapeHtml(P.regionsUse)}</button></p>` : o.on ? `<p>${escapeHtml(P.regionsOn(o.cols))} <button type="button" data-regions="no">${escapeHtml(P.regionsOff)}</button></p>`
    : `<p>${escapeHtml(P.regions(o.cols))}</p><p><button type="button" data-regions="yes">${escapeHtml(P.regionsYes)}</button> <button type="button" data-regions="no">${escapeHtml(P.regionsNo)}</button></p>`;
  if (box.innerHTML !== html) box.innerHTML = html;
  drawPasted(list, !!step);
  asksUnder(!list.hidden || !sums.hidden || !box.hidden);
  const missing = regionStep() ? whgMissing(table.columns.mapping) : [];
  hint.hidden = !missing.length; hint.textContent = missing.length ? P.whg(missing) : '';
}
// A list pasted here has columns its user never made ("id", "name"): its names are shown in their place, with the two things
// a list has that no name does, a number before it and a region after it, each asked about and never taken off unasked.
export const pastedKept = new Set();   // what was asked of the list and answered "Keep": for this list, until another is pasted
export let pastedOf = null, pastedTable = false;   // of the list chosen, { file, text, unlisted, regions, names, within }: what was pasted, how it is read (pastedFrom), and the names and regions that gives; whether its table of columns is shown
const PASTED_KEY = 'plato-tools.pasted';   // what was pasted, kept for this tab alone, so that after a reload too what was taken off can be put back
export const isPasted = () => files.length === 1 && files[0].name === PASTED_FILE_NAME && !!table.columns && table.columns.headers[0] === 'id' && table.columns.headers[1] === 'name';
export const pastedKeep = (v) => { try { if (v) sessionStorage.setItem(PASTED_KEY, JSON.stringify(v)); else sessionStorage.removeItem(PASTED_KEY); } catch { /* no storage: put back until the page is left */ } pastedNow = v; };
let pastedNow = null;
const pastedHeld = () => { if (pastedNow) return pastedNow; try { return JSON.parse(sessionStorage.getItem(PASTED_KEY)); } catch { return null; } };
/** A list pasted, or read otherwise as the user has said: made from what was pasted, never from what an answer before made of it. */
export function choosePasted(text, how = {}) {
  const f = pastedListFile(text, how);
  if (f) { pastedKeep({ text, unlisted: false, regions: false, ...how }); choose([f]); keepChoice([f]); }
  return !!f;
}
function drawPasted(box, step) {
  const on = step && isPasted(), P = PLAIN_COLUMNS.pasted;
  box.hidden = !on; $('columns').classList.toggle('is-pasted', on && !pastedTable);
  if (!on) return;
  if (pastedOf?.file !== files[0]) {
    const file = files[0];
    pastedOf = { file, names: [], within: null };
    file.text().then((t) => { if (pastedOf.file === file) { const l = pastedLines(t); Object.assign(pastedOf, pastedFrom(t, pastedHeld()), { names: l.names, within: l.regions }); renderColumnOffers(); sayChosen(); } });
  }
  const { names, within, unlisted, regions } = pastedOf, press = (act, words) => `<button type="button" data-pasted="${act}">${escapeHtml(words)}</button>`;
  if (!names.length) { box.innerHTML = ''; return; }
  // Of what was pasted: the names each question is about, every one, as no answer is right of a name it does not show.
  const { listed, followed } = pastedDoubts(linesOf(pastedOf.text)), item = (x) => `<li>${escapeHtml(x)}</li>`;
  const list = (xs) => `<ul class="pasted-asked">${xs.slice(0, 12).map(item).join('')}</ul>${xs.length > 12 ? `<details><summary>${escapeHtml(P.more(xs.length - 12))}</summary><ul class="pasted-asked">${xs.slice(12).map(item).join('')}</ul></details>` : ''}`;
  const offer = (asks, html) => `<div class="columns-offer" data-asks="${asks}">${html}</div>`;
  const about = (d, asks, { done, said, back, head, ask, yes, no }) => (!d ? '' : done ? offer(asks, `<p>${escapeHtml(said)} ${back}</p>`) : pastedKept.has(asks) ? '' : offer(asks, `<p>${escapeHtml(head)}</p>${list(d.names)}<p>${escapeHtml(ask)}</p><p>${yes} ${no}</p>`));
  const k = listed?.names.length, m = followed?.names.length;
  const asks = about(listed, 'listed', { done: unlisted, said: P.unlisted(k), back: press('relist', P.relist(k)), head: P.listed(k), ask: P.listedAsk, yes: press('unlist', P.unlist(k)), no: press('keep-listed', P.keepListed(k)) })
    + about(followed, 'followed', { done: regions, said: P.parted(m), back: press('rejoin', P.rejoin), head: P.followed(m), ask: P.followedAsk, yes: press('apart', P.apart), no: press('keep-followed', P.together) });
  const html = `<h3>${escapeHtml(P.head(names.length))}</h3><ul class="pasted-names">${names.slice(0, 12).map((n, i) => `<li>${escapeHtml(n)}${within?.[i] ? ` <span class="muted">(${escapeHtml(within[i])})</span>` : ''}</li>`).join('')}${names.length > 12 ? `<li class="muted">${escapeHtml(P.more(names.length - 12))}</li>` : ''}</ul>${asks}`
    + `<p><button type="button" class="link" data-pasted="table" aria-expanded="${pastedTable}" aria-controls="columns">${escapeHtml(pastedTable ? P.noTable : P.table)}</button></p>`;
  if (box.innerHTML !== html) box.innerHTML = html;
}
/** The list made again from what was pasted, read as the user has now said. */
const pastedAgain = (how) => choosePasted(pastedOf.text, { unlisted: !!pastedOf.unlisted, regions: !!pastedOf.regions, ...how });
export function asksUnder(on) {
  const title = $('workflow-title');
  if (on && title.nextElementSibling !== asksBox) title.after(asksBox);
  if (!on) asksBox.remove();
}
// Krisis: while a review is shown, the columns are read as the review was made, and cannot be chosen
// one by one; a saved matching can still be loaded, and Finish then sends it, and says it differs.
export function lockColumns() {
  const reviewing = !!review.work && !$('review').hidden;
  const selects = document.querySelectorAll('#columns select[data-column]');
  for (const sel of selects) sel.disabled = reviewing;
  // A region's level and a split's controls too.
  for (const el of document.querySelectorAll('#columns [data-level-column], #columns [data-split-column]')) el.disabled = reviewing;
  // The sheet too: a review was made of one sheet.
  if ($('columns-sheet')) $('columns-sheet').disabled = reviewing;
  // And the rows' numbers: a review's places are known by their ids.
  for (const id of ['columns-number', 'columns-unnumber']) if ($(id)) $(id).disabled = reviewing;
  // and says why, exactly when they are locked.
  const note = $('columns-locked'); if (note) note.hidden = !(reviewing && selects.length);
  state.columnsLocked = reviewing;
}
export function wireColumnOffers() {
  idsBox.addEventListener('click', (e) => { if (e.target.id === 'columns-number') numberRows({ goOn: 'goOn' in e.target.dataset }); else if (e.target.id === 'columns-own') useOwnNumbers(); });
  asksBox.addEventListener('click', (e) => {
    const { regions, total, pasted } = e.target.dataset;
    if (pasted) {
      if (pasted === 'unlist') pastedAgain({ unlisted: true });
      else if (pasted === 'apart') pastedAgain({ regions: true });
      else if (pasted === 'relist') pastedAgain({ unlisted: false });
      else if (pasted === 'rejoin') pastedAgain({ regions: false });
      else if (pasted === 'table') { pastedTable = !pastedTable; renderColumnOffers(); asksBox.querySelector('[data-pasted="table"]')?.focus(); }
      else { pastedKept.add(pasted.replace('keep-', '')); renderColumnOffers(); }
    } else if (regions) {
      const yes = regions === 'yes', s = regionStep();
      regionsRefused = yes ? null : methodos.id();
      if (s && s.answers['has-regions'] !== yes) methodos.answer('has-regions', yes);
      renderColumnWarnings();   // the offer goes, or says what was chosen once the plan is made again (onStep)
    } else if (total === 'out') leaveOut([...(table.totalFor === input ? table.withoutRows : []), table.columns.counts.total]);
    else if (total === 'back') leaveOut([]);
    else if (total === 'keep') { if (table.totalFor !== input) { table.totalFor = input; table.withoutRows = []; } table.totalKept = true; renderColumnWarnings(); }
  });
}
