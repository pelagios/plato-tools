// Hermes: the preview of the first records of the file chosen, as it would be converted.
import { PREVIEW_WORDS } from '../engine/words.js';
import { $, state, page, table, escapeHtml } from './shared.js';
import { worker } from './run.js';
import { files, input } from './files.js';
import { noStorage } from './storage.js';
import { reportHtml } from './results.js';
import { columnOptions, isTable, sheetOption } from './columns.js';
import { teiKeys, spellings, readingOptions, readingProblem, readingMessage } from './reading.js';
import { label } from '../lib/press.js';

// ---- Hermes: the preview of the first records -------------------------------------------------------
// For a table of places, a TEI edition or W3C Web Annotations (the formats src/engine/hermes/preview.js
// previews, named here so that the page need not load the engine to know them): the first records as
// a run reads them, shown as escaped JSON, with the losses so far, grouped as the report groups them.
// The worker writes nothing and opens no database for it. It waits for the columns to be answered (a
// table) or the keys looked for (TEI), and is cleared whenever the matching, the sheet, the reading
// options or the base address change, so that what it shows is never of another reading.
const PREVIEWED = new Set(['csv', 'geojson', 'tei', 'w3c-annotations']);
const PREVIEW_N = 10;
let previewAsked = 0;
const previewable = () => PREVIEWED.has(input?.format) && input.reason === undefined;
function previewReady() {
  if (!previewable()) return false;
  if (isTable(input)) return !!table.columns;
  if (input.format === 'tei') return teiKeys !== null;
  return true;
}
export function gatePreview() {
  const b = $('preview');
  label(b, PREVIEW_WORDS.button(PREVIEW_N));
  b.setAttribute('data-tip', PREVIEW_WORDS.tip);
  b.closest('.previewing').hidden = !previewable();
  b.disabled = page.busy || noStorage || !!page.looking || !!state.previewPending || !previewReady();   // Krisis: nor while a lookup runs
  state.previewReady = !b.disabled;
}
export function clearPreview() {
  previewAsked++;
  state.previewPending = false; state.preview = null;
  const box = $('preview-result'); box.hidden = true; box.innerHTML = '';
  gatePreview();
}
function startPreview() {
  if (page.busy || page.looking || state.previewPending || !previewReady()) return;
  const refused = readingProblem();
  if (refused) { readingMessage(refused); return; }
  clearPreview();
  const id = previewAsked;
  state.previewPending = true;
  const box = $('preview-result'); box.hidden = false; box.innerHTML = `<p>${escapeHtml(PREVIEW_WORDS.pending)}</p>`;
  gatePreview();
  const base = $('base').value.trim() || undefined;
  worker.postMessage({ cmd: 'preview', id, files, limit: PREVIEW_N,
    options: { base, ...(isTable(input) && table.columns ? { columns: columnOptions() } : {}), ...sheetOption(), ...readingOptions(), ...(isTable(input) ? spellings.options() : {}) } });
}
export function onPreview(d) {
  if (d.id !== previewAsked) return;              // an answer about a reading changed since
  state.previewPending = false;
  const box = $('preview-result'), P = PREVIEW_WORDS;
  if (d.error) {
    box.innerHTML = `<p class="warn">${escapeHtml(P.failed(d.error))}</p>`;
    state.preview = { error: d.error };
    gatePreview();
    return;
  }
  const values = d.items.map((ev) => ev.value);
  // The notice that the preview is partial is its why, said under the heading: not said twice.
  const losses = { ...d.report, items: d.report.items.filter((i) => i.kind !== 'preview-partial') };
  box.innerHTML = `<h3 id="preview-h">${escapeHtml(P.heading)}: ${escapeHtml(d.line)}</h3>`
    + (d.why ? `<p id="preview-why">${escapeHtml(d.why)}</p>` : '')
    + (values.length ? `<pre class="preview-json" tabindex="0" aria-label="${escapeHtml(P.jsonLabel)}">${escapeHtml(JSON.stringify(values, null, 2))}</pre>` : `<p>${escapeHtml(P.none)}</p>`)
    + `<h4>${escapeHtml(P.losses)}</h4><div id="preview-losses">${losses.items.length ? reportHtml(losses, 'check') : `<p>${escapeHtml(P.noLosses)}</p>`}</div>`;
  state.preview = { line: d.line, complete: d.complete, total: d.total, why: d.why, read: d.read, profile: d.profile, header: d.header, items: values, report: d.report };
  gatePreview();
}
export function wirePreview() {
  $('preview').onclick = startPreview;
  $('base').addEventListener('input', clearPreview);
}
