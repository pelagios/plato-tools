// Step 1: the files chosen (picked, dropped or pasted), looked at by the worker, and what they were recognised as.
import { fmtBytes, formatName, PASTE_WORDS } from '../engine/words.js';
import { PLAIN_COLUMNS, plainFile } from '../engine/plain-columns.js';
import { chosenWords } from '../methodos/layout.js';
import { $, state, table, escapeHtml, isPlain } from './shared.js';
import { worker, gateOnColumns, fillTargets } from './run.js';
import { storageCheck } from './storage.js';
import { isTable, requestColumns, countedWords } from './columns.js';
import { pastedKept, pastedOf, isPasted, choosePasted } from './column-offers.js';
import { spellings, renderReading, requestTeiKeys } from './reading.js';
import { clearPreview } from './preview.js';
import { keptOffer, keepChoice } from './kept.js';
import { tool, chooseTool } from './tools.js';
import { choraShown, chora } from './chora-panel.js';
import { methodos } from './methodos-host.js';
import { foldFiles, stepHead, showNext } from './workflow-layout.js';
import { refreshPreview } from './lookup.js';

// The files chosen in step 1; what they were recognised as, once the worker has looked; and the formats they can be written in.
export let files = [], input = null, targets = {};

export function choose(list) {
  files = [...list];
  if (!files.length) return;
  keptOffer(null);   // a file chosen: the kept one is no longer offered
  methodos.chosen(files);   // a workflow followed begins with them, or checks they are its step's
  chora?.chosen(files);     // Chora, if shown, opens them (src/chora/app.js)
  // A previous release chosen for another dataset is not this one's: it is chosen again, or not.
  $('previous').value = '';
  $('only').value = '';   // and so is a list of its places to publish
  const c = $('chosen'); c.hidden = false;
  c.innerHTML = `<ul>${files.map((f) => `<li><span class="name">${escapeHtml(f.name)}</span> <span class="count">${fmtBytes(f.size)}</span></li>`).join('')}</ul><p>Looking at it…</p>`;
  $('chosen-line').querySelector('.chosen-what').textContent = chosenWords(files);
  $('action').hidden = true; $('result').hidden = true; $('review').hidden = true;
  clearPreview();
  Object.assign(state, { phase: 'detecting' });
  worker.postMessage({ cmd: 'detect', files });
}
/** The line for the file chosen: what it is; for a table of places, how many places and columns it has, once they are counted (onColumnsCount). */
export function sayChosen() {
  const counted = isTable(input) ? countedWords() : null, plain = isPlain() ? plainFile(input) : null;
  const listed = isPlain() && isPasted() && pastedOf?.file === files[0] && pastedOf.names.length;
  $('chosen-line').querySelector('.chosen-what').textContent = listed ? PLAIN_COLUMNS.pasted.line(listed) : isPlain() && (counted || plain) ? `${(!counted && methodos?.tableName()) || files.map((f) => f.name).join(', ')}: ${counted || plain}` : `${chosenWords(files)}: ${formatName(input)}${counted ? `: ${counted}` : ''}`;
  const p = $('chosen').querySelector('p'), said = p?.querySelector('.table-count');
  if (said) said.textContent = counted ? ` ${counted.charAt(0).toUpperCase()}${counted.slice(1)}.` : '';
}
export function onDetected({ input: inp, targets: t }) {
  input = inp; targets = t;
  const p = $('chosen').querySelector('p');
  // Not recognised, or recognised and refused with a reason (a IIIF Georeference Annotation): input.js, readable().
  if (!inp.format || inp.reason !== undefined) { foldFiles(false); p.innerHTML = `<span class="warn">${escapeHtml(inp.reason)}</span>`; Object.assign(state, { phase: 'unrecognised', reason: inp.reason }); methodos.tableRead(false); return; }
  const what = formatName(inp);
  sayChosen();
  // Escaped: a workbook's sheet, named in it, is the file's own text.
  p.innerHTML = `This looks like <span class="detected">${escapeHtml(what)}</span>.<span class="table-count"></span>`;
  fillTargets();
  if (tool) chooseTool(tool);   // a tool chosen first: narrowed again for this file (Arithmos: N-Triples, now that it is offered)
  methodos.detected();   // Methodos: a step writing the file in its own format offers it to download
  document.querySelector('[data-for="tables-input"]').hidden = inp.format !== 'tables';
  // Hermes: a table of places shows which column holds what before it is run, and the web address
  // its place ids are made under.
  document.querySelector('[data-for="generic-input"]').hidden = !isTable(inp);
  // Every detection makes any answer about the columns of an earlier file stale, a table or not.
  table.columns = null; state.columns = null; table.columnsAsked++;
  if (isTable(inp)) { document.querySelector('[data-for="tables-input"]').hidden = false; requestColumns(); }
  // The reading options this format has, if any, all off; a TEI file's keys are looked for.
  renderReading();
  spellings.reset(isTable(inp));   // and nothing grouped
  if (inp.format === 'tei') requestTeiKeys();
  clearPreview();
  gateOnColumns();
  $('action').hidden = false;
  // In a workflow, step 1 has done its part: it folds to one line. Either way, what is to be done next
  // (step 2) is brought into view, and given the focus if the user is not busy elsewhere.
  if (document.body.dataset.workflow || choraShown()) foldFiles(true);
  showNext($('action-h'), { from: stepHead() });
  Object.assign(state, { phase: 'detected', format: inp.format, profile: inp.profile || null });
  storageCheck();
  if ($('lookup').open) refreshPreview();   // Krisis: gazetteer lookup
  if (!isTable(inp)) methodos.tableRead(false);   // a workflow in plain words begins with a table; a table is told of once its columns are read (onColumns)
}
export function wirePicker() {
  // Cleared once read, so that choosing the same file again (after editing it) is a change too.
  $('picker').onchange = (e) => { const list = [...e.target.files]; choose(list); keepChoice(list); e.target.value = ''; };
  // Hermes: a pasted list of names, read as a one-column CSV file (src/engine/hermes/pasted.js) handed
  // in as a dropped file is, through the usual detection and matching of columns.
  {
    const P = PASTE_WORDS;
    $('paste').innerHTML = `<summary>${escapeHtml(P.summary)}</summary>`
      + `<label for="paste-text">${escapeHtml(P.label)}</label><textarea id="paste-text" rows="6" spellcheck="false" aria-describedby="paste-note"></textarea>`
      + `<p class="actions"><button type="button" id="paste-use">${escapeHtml(P.use)}</button> <small id="paste-note">${escapeHtml(P.note)}</small></p><p id="paste-message" class="warn" aria-live="polite"></p>`;
    $('paste-use').onclick = () => {
      pastedKept.clear();
      $('paste-message').textContent = choosePasted($('paste-text').value) ? '' : P.empty;
    };
  }
}
export function wireDrop() {
  const drop = $('drop');
  drop.ondragover = (e) => { e.preventDefault(); drop.classList.add('over'); };
  drop.ondragleave = () => drop.classList.remove('over');
  drop.ondrop = (e) => {
    e.preventDefault(); drop.classList.remove('over');
    // Methodos: a file dropped gives a handle too where the browser can (Chromium's getAsFileSystemHandle,
    // asked for during the event, as it must be), for one-click resume. A folder, a refusal or a browser
    // without it gives none, and the drop goes on as before.
    const list = [...e.dataTransfer.files];
    try {
      const item = [...(e.dataTransfer.items || [])].find((i) => i.kind === 'file');
      const asked = item && typeof item.getAsFileSystemHandle === 'function' ? item.getAsFileSystemHandle() : null;
      if (asked && list.length === 1) methodos.dropped(Promise.resolve(asked).catch(() => null), list[0]);
    } catch { /* no handle: chosen again on resume */ }
    choose(list); keepChoice(list);
  };
}
