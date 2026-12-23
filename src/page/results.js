// What a run came to: its summary and report, the files it wrote and saving them, and a failure in plain words; and, in a
// workflow, the results of the steps before, put away and shown again.
import { groups, explainedLines, NO_STORAGE, storageRefused, NOT_DOWNLOADED, downloadFailed, NO_ENGINE_STORAGE, engineStorageLacking, NO_ROOM, noRoom } from '../engine/words.js';
import { PAGE_REPORT, pageWords, PLAIN_SUGGESTIONS_REPORT } from '../engine/plain-panels.js';
import { resultLabel } from '../methodos/layout.js';
import { outcome, PLAIN_REPORT } from '../engine/plain.js';
import { $, state, page, escapeHtml, isPlain } from './shared.js';
import { engineReady, buttons, locating } from './run.js';
import { methodos } from './methodos-host.js';
import { showNext } from './workflow-layout.js';

// The results of the steps of a scholar-facing workflow, by step: shown again from the step's row in the rail (methodos/page.js). For this visit alone.
export const stepResults = new Map();
/** A step's result put away in its row, as it stands (no buttons to save it: the workflow holds its files). */
export function keepResult(id) {
  if ($('result').hidden) return;
  if (!$('result').dataset.of && $('summary').textContent.trim()) stepResults.set(id, { summary: $('summary').innerHTML, outcome: $('outcome').hidden ? null : { html: $('outcome').innerHTML, tone: $('outcome').dataset.tone, kind: $('outcome').dataset.kind }, report: $('report').innerHTML });
  $('result').hidden = true; delete $('result').dataset.of; page.lingering = page.parked = null; resultOf(null);
}
export function showResult(id) {
  const r = stepResults.get(id);
  if (!r) return;
  if (!$('result').hidden && $('result').dataset.of === id) { $('result').hidden = true; delete $('result').dataset.of; return; }   // pressed again: put away
  $('summary').innerHTML = r.summary; $('saves').innerHTML = ''; $('report').innerHTML = r.report;
  $('outcome').hidden = !r.outcome; if (r.outcome) { $('outcome').innerHTML = r.outcome.html; Object.assign($('outcome').dataset, { tone: r.outcome.tone, kind: r.outcome.kind }); }
  $('result').dataset.of = id; $('result').hidden = false;
  const rows = [...$('methodos-track').querySelectorAll('li.track-step')], at = rows.findIndex((li) => li.dataset.step === id);
  resultOf(at < 0 ? '' : resultLabel(`Step ${at + 1} of ${rows.length}: ${rows[at].querySelector('.track-act')?.textContent || ''}`));
  showNext($('result-h'), { asked: true });
}
export function renderReport(report) { $('report').innerHTML = reportHtml(report, state.action); renderOutcome(report); }
/**
 * What came of writing the result, in plain words above the report (src/engine/plain.js, outcome): for Linked Places
 * Format v2, how many places WHG would accept, and for the rest each reason with its first examples and its remedy;
 * for the flat table, what it is and how many places have no match recorded. Nothing for any other run.
 */
function renderOutcome(report) {
  const o = state.action === 'convert' ? outcome(report) : null, box = $('outcome');
  box.hidden = !o; box.dataset.kind = o?.kind || ''; box.dataset.tone = o?.tone || '';
  // "No problems found." directly above "None of the 6 places would be accepted by WHG" would be read as WHG's word: it is said whose rules found none.
  const found = $('summary').querySelector('.good');
  if (o?.kind === 'whg' && o.tone === 'warn' && found) { found.textContent = "The file was written, and by PLATO's rules nothing is wrong with it."; found.dataset.said = 'plato-rules'; }
  if (!o) { box.innerHTML = ''; return; }
  const examples = (list) => (list.length ? `<span class="outcome-examples">For example: ${list.slice(0, 3).map((e) => escapeHtml(e)).join('; ')}${list.length > 3 ? ' (more in the report below)' : ''}.</span>` : '');
  box.innerHTML = `<p class="outcome-head ${o.tone}">${escapeHtml(o.head)}</p>`
    + (o.reasons.length ? `<ul class="outcome-reasons">${o.reasons.map((r) => `<li><strong>${escapeHtml(r.words)}</strong> ${examples(r.examples)}${r.remedy ? ` <span class="outcome-remedy">${escapeHtml(r.remedy)}</span>` : ''}</li>`).join('')}</ul>` : '')
    + o.notes.map((w) => `<p class="outcome-note">${escapeHtml(w)}</p>`).join('')
    + (o.scope ? `<p class="outcome-scope">${escapeHtml(o.scope)}</p>` : '');
}
/** A report's findings, group by group, as the page shows them. */
export function reportHtml(report, action) {
  const out = [];
  for (const { severity: sev, title, intro } of groups(action)) {
    const items = report.items.filter((i) => i.severity === sev);
    if (!items.length) continue;
    // In a scholar-facing workflow an item with a plain sentence (plain.js PLAIN_REPORT) says that first; the engine's own words, in full, open with it.
    // An item whose own words name the command line (a flag the page has not) is said for the page, in a workflow or not (plain-panels.js PAGE_REPORT).
    const said = (i) => (isPlain() && (PLAIN_REPORT[i.kind] || PLAIN_SUGGESTIONS_REPORT[i.kind])) || PAGE_REPORT[i.kind] || null;
    out.push(`<div class="report-group ${sev}"><h3>${title}</h3><p>${intro}</p>` + items.map((i) =>
      `<details class="item" data-kind="${escapeHtml(String(i.kind ?? ''))}"><summary>${escapeHtml(said(i) || pageWords(i.message))}${i.count > 1 ? `<span class="count">× ${i.count.toLocaleString('en-GB')}</span>` : ''}</summary>${said(i) ? `<p class="in-full">${escapeHtml(pageWords(i.message))}</p>` : ''}${i.examples.length ? `<ul>${i.examples.map((e) => `<li>${escapeHtml(String(e))}${explained(i, e)}</li>`).join('')}</ul>` : ''}</details>`).join('') + '</div>');
  }
  return out.join('');
}
// What changed in an example of a version check: the statements only one version makes.
function explained(item, example) {
  const lines = (item.explained || []).filter((x) => x.example === example).flatMap(explainedLines);
  return lines.length ? `<ul class="changes">${lines.map((l) => `<li>${escapeHtml(l)}</li>`).join('')}</ul>` : '';
}
export async function save(name) {
  const root = await navigator.storage.getDirectory();
  await saveFile(await (await (await root.getDirectoryHandle('outputs')).getFileHandle(name)).getFile(), name);
}
/** A file put on the computer under `name`: true once it is, false where the browser's save dialogue was closed without choosing. */
export async function saveFile(file, name) {
  if (window.showSaveFilePicker && !window.__plato_forceDownload) {
    try {
      const h = await window.showSaveFilePicker({ suggestedName: name });
      await file.stream().pipeTo(await h.createWritable());   // disk to disk, nothing held in memory
      return true;
    } catch (e) { if (e.name === 'AbortError') return false; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  return true;
}
export function fail(message, words) {
  // Two faults that are not the data's, in plain words (words.js): the browser's refusal of its file storage, said as
  // the page says it at load (storageProbe), and the engine's own files not arriving (on a dropped connection SQLite
  // said "Build with -sASSERTIONS for more info"): nothing is stuck, and the button pressed again runs.
  // And two more: a browser without the storage the engine writes through (said at load too, engineProbe), and the
  // browser's allowance used up while the result was written (output-file.js), where the result was once cut short.
  if (locating) { locating.settle(null, new Error(words || message)); return; }   // the tracker says it, at the step
  words ||= storageRefused(message) ? NO_STORAGE : engineStorageLacking(message) ? NO_ENGINE_STORAGE : noRoom(message) ? NO_ROOM : downloadFailed(message) ? NOT_DOWNLOADED : undefined;
  page.busy = false;
  engineReady(false);
  if (page.runOp) { methodos.ended({ op: page.runOp, error: words || message }); page.runOp = null; }
  buttons(false);
  $('progress').hidden = true; $('result').hidden = false;
  $('summary').innerHTML = `<span class="warn">${escapeHtml(words || `Something went wrong: ${message}`)}</span>`;
  $('saves').innerHTML = ''; $('report').innerHTML = '';
  Object.assign(state, { phase: 'error', error: message, said: words || null });
}
/** The label that says which step a result shown was of (#result-of), or none. */
export function resultOf(label) { $('result-of').textContent = label || ''; $('result-of').hidden = !label; }
/** The user acts on the step at hand: a result still shown from an earlier step is put away, summed up in its row. */
function park() {
  if (!page.lingering) return;
  page.parked = page.lingering; page.lingering = null;
  $('result').hidden = true; resultOf(null);
  methodos.detected();   // the tracker drawn again, with the row's summary
}
export function wireResults() {
  window.__plato_save = save;
  $('action').addEventListener('click', park, true);
}
/** Say plainly why something cannot be done, where results are shown. */
export function refuse(message) {
  resultOf(null);
  $('result').hidden = false; $('saves').innerHTML = ''; $('report').innerHTML = '';
  $('summary').innerHTML = `<span class="warn">${escapeHtml(message)}</span>`;
  Object.assign(state, { phase: 'error', error: message });
}

/** Save something made in the page, not by the engine: as save() does, to disk or as a download. */
export async function saveBlob(blob, name) {
  if (window.showSaveFilePicker && !window.__plato_forceDownload) {
    try {
      const h = await window.showSaveFilePicker({ suggestedName: name });
      const w = await h.createWritable(); await w.write(blob); await w.close();
      return;
    } catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name; a.rel = 'noopener'; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
