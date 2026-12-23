// Hermes: the reading options of a TEI edition or a table of places, and the grouping of similar spellings (src/hermes-spellings.js).
import { READING_WORDS } from '../engine/words.js';
import { spellingsPanel } from '../hermes-spellings.js';
import { $, state, table, escapeHtml } from './shared.js';
import { worker, gateOnColumns, readingCaps } from './run.js';
import { files, input } from './files.js';
import { isTable, sheetOption, firstRowOption, requestColumns } from './columns.js';
import { gatePreview, clearPreview } from './preview.js';

// ---- Hermes: Reading options --------------------------------------------------------------------
// One fieldset, shown only for a format that has reading options: a TEI edition (its list of places,
// and a pattern for each prefix of its keys) or a table of places (rows with the same id as one
// place). Every control is off until chosen. The options that convert the editors' words (TEI header
// places and commentary places, marked plato:Editorial) are shown only while tei.js's EDITORIAL_IRI
// is set, as it is: the worker says so, when it is ready.
// A hint for an option, if one is ever added, is a data-tip (src/lib/tooltip.js), never a title
// attribute; for now the report says what each does.
export let teiKeys = null;
export const hasIdColumn = () => !!table.columns && Object.values(table.columns.mapping).includes('id');
// Hermes: "Group similar spellings…", below the Reading options for a table of places. Only the
// groups ticked are sent with a run or a preview; any change to them clears the preview.
export const spellings = spellingsPanel({ box: $('spellings'), ask: (m) => worker.postMessage({ ...m, files, ...sheetOption(), ...firstRowOption() }), changed: () => clearPreview(), publish: (s) => { state.spellings = s; } });
export function renderReading() {
  const R = READING_WORDS, box = $('reading'), tei = input?.format === 'tei';
  teiKeys = null;
  box.hidden = !(tei || isTable(input));
  if (box.hidden) { box.innerHTML = ''; readingState(); return; }
  const controls = tei ? ['listPlaces', ...(readingCaps.editorial ? ['headerPlaces', 'commentaryPlaces'] : [])] : ['sameId', ...(input.headingDoubt === true ? ['firstRowIsPlace'] : [])];
  // "The first row is a place" is ticked beforehand (it is shown only where the first row is no known heading), with why on hover.
  const before = (c) => (c === 'firstRowIsPlace' && firstRowOption().firstRowIsPlace ? ' checked' : ''), tip = (c) => (c === 'firstRowIsPlace' ? ` data-tip="${escapeHtml(R.firstRowTip)}"` : '');
  box.innerHTML = `<legend>${escapeHtml(R.legend)}</legend>`
    + controls.map((c) => `<label${tip(c)}><input type="checkbox" id="reading-${c}" data-reading="${c}"${before(c)}> ${escapeHtml(R[c])}</label>`).join('')
    + '<div id="reading-keys"></div><div id="reading-message" aria-live="polite"></div>';
  readingState();
}
export function requestTeiKeys() {
  const id = ++table.columnsAsked;             // the same count as the columns': a later choice makes it stale
  worker.postMessage({ cmd: 'tei-keys', id, files });
}
export function onTeiKeys(d) {
  if (d.id !== table.columnsAsked || input?.format !== 'tei') return;   // an answer about a file no longer chosen
  const R = READING_WORDS;
  // A file whose keys cannot be read: said here, briefly; the run reports what stops it, in full.
  teiKeys = d.error ? [] : d.prefixes;
  gatePreview();   // the keys are known: the preview may be made
  if (d.error) $('reading-keys').innerHTML = `<p class="warn" id="reading-keys-message">${escapeHtml(R.keysUnread(firstSentence(d.error)))}</p>`;
  else if (teiKeys.length) {
    const rows = teiKeys.map((k, i) => `<tr><th scope="row">${k.prefix ? `<code>${escapeHtml(k.prefix)}</code>` : `<em>${escapeHtml(R.noPrefix)}</em>`}</th>`
      + `<td>${k.count.toLocaleString('en-GB')}</td>`
      + `<td><ul class="examples">${k.examples.map((x) => `<li>${escapeHtml(x)}</li>`).join('')}</ul></td>`
      + `<td><label for="key-pattern-${i}" class="visually-hidden">${escapeHtml(R.keyPatternLabel(k.prefix))}</label><input type="text" id="key-pattern-${i}" data-key="${i}" value="${escapeHtml(k.suggested || '')}" size="34" spellcheck="false" autocomplete="off"></td>`
      + `<td><label for="key-use-${i}" class="visually-hidden">${escapeHtml(R.keyUseLabel(k.prefix))}</label><input type="checkbox" id="key-use-${i}" data-key-use="${i}"></td></tr>`).join('');
    $('reading-keys').innerHTML = `<div class="columns-scroll"><table class="columns-table reading-keys"><caption>${escapeHtml(R.keysCaption)}</caption>`
      + `<thead><tr><th scope="col">${R.keyPrefix}</th><th scope="col">${R.keyCount}</th><th scope="col">${R.keyExamples}</th><th scope="col">${R.keyPattern}</th><th scope="col">${R.keyUse}</th></tr></thead><tbody>${rows}</tbody></table></div>`;
  }
  readingState();
}
/** The first sentence of a message, for a short note (the report gives the rest). */
const firstSentence = (m) => { const t = String(m).split('\n')[0]; return (/^.*?\.(?=\s|$)/.exec(t) || [t])[0]; };
/** The patterns ticked for the keys' prefixes, as { prefix: pattern }. */
function keyPatterns() {
  const out = Object.create(null);
  (teiKeys || []).forEach((k, i) => { if ($(`key-use-${i}`)?.checked) out[k.prefix] = $(`key-pattern-${i}`).value.trim(); });
  return out;
}
/** The reading options chosen, for the run's options: only those that are on. */
export function readingOptions() {
  const on = (id) => !!$(`reading-${id}`)?.checked, o = {};
  if (input?.format === 'tei') {
    if (on('listPlaces')) o.listPlaces = true;
    if (readingCaps.editorial && on('headerPlaces')) o.headerPlaces = true;
    if (readingCaps.editorial && on('commentaryPlaces')) o.commentaryPlaces = true;
    const kp = keyPatterns();
    if (Object.keys(kp).length) o.keyPatterns = { ...kp };
  } else if (isTable(input)) {
    if (on('sameId')) o.sameId = true;
    Object.assign(o, firstRowOption());
  }
  return o;
}
/** Why the reading options chosen cannot be used, in words, or null. A pattern itself the engine checks, and refuses in the report. */
export function readingProblem() {
  if (isTable(input) && $('reading-sameId')?.checked && !hasIdColumn()) return READING_WORDS.sameIdNoId;
  if (isTable(input) && spellings.problem()) return spellings.problem();
  if (input?.format === 'tei') for (const [prefix, pattern] of Object.entries(keyPatterns())) if (!pattern) return READING_WORDS.keyEmpty(prefix);
  return null;
}
export function readingMessage(text) {
  const m = $('reading-message');
  if (m) m.innerHTML = text ? `<p class="warn">${escapeHtml(text)}</p>` : '';
  readingState();
}
function readingState() {
  const box = $('reading');
  state.reading = {
    shown: !box.hidden,
    controls: [...box.querySelectorAll('input[data-reading]')].map((x) => ({ id: x.dataset.reading, checked: x.checked })),
    keys: teiKeys && teiKeys.map((k, i) => ({ prefix: k.prefix, count: k.count, suggested: k.suggested || null, pattern: $(`key-pattern-${i}`)?.value ?? null, use: !!$(`key-use-${i}`)?.checked })),
    message: $('reading-message')?.textContent || '',
    keysMessage: $('reading-keys-message')?.textContent || '',
  };
}
export function wireReading() {
  $('reading').addEventListener('change', (e) => {
    clearPreview();
    if (e.target.id === 'reading-sameId' && e.target.checked && !hasIdColumn()) { e.target.checked = false; readingMessage(READING_WORDS.sameIdNoId); return; }
    // The first row a place, or a heading: the columns are another table's, so they are read again, and guessed afresh.
    if (e.target.id === 'reading-firstRowIsPlace') { firstRowOption(); table.firstRowOn = e.target.checked; table.columns = null; state.columns = null; spellings.reset(true); requestColumns(); gateOnColumns(); readingState(); return; }
    readingMessage('');
  });
  $('reading').addEventListener('input', () => { clearPreview(); readingState(); });
}
