// A run: the engine's worker started, told what to do and listened to; the buttons that start one, and Cancel.
// What each answer of the worker means is the module's whose question it answers (onMessage).
import { fmtBytes, progressText, summary, draftNote, POOL_BUSY, POOL_STUCK, CANCEL_RELEASING, KRISIS_WITHDRAW } from '../engine/words.js';
import { splitMatching } from '../engine/hermes/cluster.js';
import { targetList, decisionsSummary, ownPlaces, PLAIN_RECORDED } from '../engine/plain.js';
import { $, state, page, table, review, escapeHtml, isPlain } from './shared.js';
import { onDetected, files, input, targets } from './files.js';
import { noStorage } from './storage.js';
import { keepResult, renderReport, save, fail, resultOf, refuse } from './results.js';
import { columnsFrom, columnsSaved, mappingText, columnOptions, isTable, sheetOption, requestColumns, onColumns, onColumnsCount } from './columns.js';
import { lockColumns } from './column-offers.js';
import { spellings, onTeiKeys, readingOptions, readingProblem, readingMessage } from './reading.js';
import { gatePreview, clearPreview, onPreview } from './preview.js';
import { hermesChosen, chooseTool } from './tools.js';
import { methodos } from './methodos-host.js';
import { reviewer, reviewerProblem, matchOptions, matchProblem, resume, beginReview } from './review.js';
import { progressChanged } from './review-kept.js';
import { placesWaiting, onPlaces } from './lookup.js';
import { collecting, onCollected } from './wikidata.js';
import { regionNames } from './regions.js';

export let readingCaps = { editorial: false };   // what the engine's readers can do, as its worker says when it is ready (reading.js offers no more)
export let worker;
// The engine is ready (its first 'ready' message): a file Methodos chooses on load waits for it, or the
// page's 'ready' would come after, and over, the file's detection. An engine that fails settles it too,
// with false, so that nothing waits on it for ever.
// A fresh promise for each worker started (startWorker): one awaited before a Cancel follows the new worker.
export let engineReady = null, whenReady = null;
function renewReady() {
  const before = engineReady;
  whenReady = new Promise((r) => { engineReady = r; });
  before?.(whenReady);
}
renewReady();

// The commit of PLATO tools this page was built from (scripts/build-info.mjs writes it before the
// build), for the site's workflow to run the same; absent from a build made without it.
export const BUILD = Object.values(import.meta.glob('../build-info.json', { eager: true, import: 'default' }))[0] || {};
export const INPUT_TO_TARGET = { tables: 'tables', 'plato-json': 'plato-json', 'plato-jsonl': 'plato-jsonl', ntriples: 'ntriples', lpf: 'lpf', 'lpf-seq': 'lpf-seq' };

// Started again after Cancel, the page is busy (`page.busy`, which every way to the worker checks) until the
// new worker says it is ready, having removed what the run it replaced had begun writing and found the
// working files free (worker.js, afterCancel). If they were still held when it gave up waiting, it says
// so (`releasing`), and so does the page, beside the buttons, until a run finishes.
let restarting = false, releasing = false;
const saysReleasing = (on) => { releasing = on; $('releasing').textContent = on ? CANCEL_RELEASING : ''; $('releasing').hidden = !on; };
/** `clear`: after Cancel, the new worker removes what the run it ended had begun writing (worker.js, init). */
export function startWorker({ clear = false } = {}) {
  restarting = clear;
  if (clear) renewReady();
  worker = new Worker(new URL('../engine/worker.js', import.meta.url), { type: 'module' });
  worker.onmessage = onMessage;
  worker.onerror = (e) => fail(`The engine stopped: ${e.message || 'unknown error'}`);
  worker.postMessage({ cmd: 'init', base: new URL('./', location.href).href, ...(clear ? { clear: true } : {}) });
}
function onMessage({ data }) {
  if (data.type === 'ready') {
    const v = data.version;
    $('plato-version').innerHTML = `${v.versionInfo} at <a href="${v.repository}/tree/${v.commit}">${v.commit.slice(0, 7)}</a>`
      // A pin to a branch other than main is a draft of PLATO, and says so wherever the pin is shown.
      + (v.draft ? ` <strong class="draft">${draftNote(v)}</strong>` : '');
    readingCaps = { editorial: !!data.reading?.editorial };
    Object.assign(state, { phase: 'ready', platoCommit: v.commit, platoDraft: v.draft ? v.ref : null });
    engineReady(true);
    if (restarting) { restarting = false; page.busy = false; saysReleasing(!!data.releasing); buttons(false); }
  } else if (data.type === 'detected') onDetected(data);
  else if (data.type === 'progress') onProgress(data);
  else if (data.type === 'done') onDone(data);
  else if (data.type === 'columns') onColumns(data);
  else if (data.type === 'columns-count') onColumnsCount(data);
  else if (data.type === 'tei-keys') onTeiKeys(data);
  else if (data.type === 'places') onPlaces(data);   // Krisis: gazetteer lookup
  else if (data.type === 'located') locating?.settle(data);   // the workflow's step that takes the matched places' locations (locateRun)
  else if (data.type === 'error' && locating) locating.settle(null, new Error(data.message));
  else if (data.type === 'wikidata-collect') onCollected(data);   // Krisis: Wikidata items
  else if (data.type === 'error' && placesWaiting) onPlaces({ subjects: null, places: null, reason: data.message });
  else if (data.type === 'error' && collecting) onCollected({ records: null, gazetteer: null, reason: data.message });   // the panel asks again at its next draw
  else if (data.type === 'preview') onPreview(data);
  else if (data.type === 'cluster') spellings.answer(data);   // Hermes: groups of similar spellings
  // Another tab of the main page is running: said in words, and the run may be tried again.
  else if (data.type === 'error' && data.kind === 'pool-busy') fail(data.message, releasing ? CANCEL_RELEASING : POOL_BUSY);
  // This tab could not let go of the working files: no other tab is to blame, and a reload frees them.
  else if (data.type === 'error' && data.kind === 'pool-stuck') fail(data.message, POOL_STUCK);
  else if (data.type === 'error') fail(data.message);
}

export const buttons = (disabled) => { for (const id of ['check', 'check-candidates', 'datacube', 'convert', 'compare', 'revise', 'publish', 'match', 'resume', 'finish', 'preview', 'regions-start']) $(id).disabled = disabled || noStorage; if (!disabled) gateOnColumns(); };
// Krisis: a table of places is matched, and its review finished, by the matching of its columns: until
// the worker's answer about them arrives, Match and Finish wait, or the table would be read by the guess.
export const columnsPending = () => isTable(input) && !table.columns && !state.columns?.error;
export function gateOnColumns() { regionNames(); if (page.busy) return; const wait = columnsPending(); $('match').disabled = wait || noStorage; $('finish').disabled = wait || noStorage; state.columnsPending = wait; gatePreview(); }
export function start(action, earlier) {
  if (page.busy || page.looking || !input?.format || input.reason !== undefined) return;   // Krisis: nor while a lookup runs
  // The dataset as it is, chosen among the formats of a scholar-facing workflow's last step: downloaded, not converted into itself.
  if (action === 'convert' && isPlain() && $('target').value === INPUT_TO_TARGET[input.format]) { methodos.asIs(); return; }
  if (hermesChosen) chooseTool(null);   // a file's action chosen: Hermes has done its part, and its card is no longer marked
  // A reading option that cannot be used is said plainly, and nothing is run.
  const readingRefused = action === 'check' || action === 'convert' ? readingProblem() : null;
  if (readingRefused) { readingMessage(readingRefused); return refuse(readingRefused); }
  page.busy = true;
  page.parked = null; page.lingering = null; resultOf(null);   // a new run: the result of an earlier step's, kept or put away, is about to be replaced
  const target = action === 'convert' ? $('target').value : null;
  $('progress').hidden = false; $('result').hidden = true; delete $('result').dataset.of;
  buttons(true);
  $('phase').textContent = 'Starting…';
  Object.assign(state, { phase: 'running', action, target, report: null, outputs: null, error: null, said: null });
  const base = $('base').value.trim() || undefined;
  // Krisis: a review on the page is put away (and its keys with it) while anything but its own finishing runs.
  if (action !== 'apply') { $('review').hidden = true; lockColumns(); }
  // Methodos: the run is told, as the operation a workflow's step names, with the files it runs on.
  page.runOp = action === 'publish' ? `publish.${$('part').value}` : action === 'datacube' ? 'check.cube' : action;
  // A match, with the other dataset (a workflow may choose it at this step); a Finish, with what it makes ('dataset' or 'attestations').
  // Mneme's revision and the version check: the files chosen are the new (later) version, and `earlier` the previous release, which
  // a workflow chooses at the revise step and takes again at its compare and its publishing (the "Previous release" under Options).
  // Publishing a published dataset again, one address given twice is a warning at the workflow's own check (methodos/operations.js, repeatsAt).
  const at = methodos.step(), repeats = (at?.op === page.runOp && at.repeats) || undefined;
  methodos.began({ op: page.runOp, files, ...(action === 'match' ? { others: [...earlier] } : action === 'apply' ? { output: earlier } : action === 'revise' || action === 'compare' ? { earlier: [...earlier] } : action === 'publish' ? { previous: [...$('previous').files] } : {}) });
  // The version check: the files chosen are the later version, and `earlier` the one it is compared with.
  if (action === 'compare') worker.postMessage({ cmd: 'compare', earlier, later: files, options: { base } });
  // Mneme's revision (src/engine/revise.js): the retractions in the reviewer's name, the release name from Options; a table by the matching of its columns shown.
  else if (action === 'revise') worker.postMessage({ cmd: 'revise', earlier, later: files, options: { base, release: $('release').value.trim() || undefined, reviewer: reviewer(), ...sheetOption(), ...(isTable(input) && table.columns ? { columns: columnOptions() } : {}) } });
  else if (action === 'publish') onlyKeys().then(
    (only) => worker.postMessage({ cmd: 'publish', part: $('part').value, files, previous: [...$('previous').files], options: { base, ...publishOptions(), only } }),
    (e) => fail(`the list of places to include could not be read (${e.message || e}).`));
  // Match review (Krisis): the files chosen are the subjects, and `earlier` the other dataset; to finish, the review is applied to them.
  // A table of places is matched by the matching of its columns shown, as chosen (Hermes), which the work file keeps for finishing.
  else if (action === 'match') worker.postMessage({ cmd: 'match', subjects: files, others: earlier, options: { ...matchOptions(), base, ...sheetOption(), ...(isTable(input) && table.columns ? { columns: columnOptions() } : {}) } });
  // The title in the options is cited only when the review has none but a file's name: one left there from an earlier match must not replace the review's own.
  // The candidate set exported on the page, and the earlier sets given, are what the answers point into (promotedFrom).
  else if (action === 'apply') worker.postMessage({ cmd: 'apply', subjects: files, work: review.work, options: { output: earlier, reviewer: reviewer(), othersTitle: review.work.others?.titleFrom === 'file-name' ? matchOptions().othersTitle : undefined, base, ...sheetOption(),
    draftAnswers: document.querySelector('input[name="draft-answers"]:checked')?.value || 'withdraw',
    candidates: [review.exportedSet, ...review.earlierSets].filter(Boolean),
    // A table is finished by the review's own matching of its columns, unless another has been loaded since: that is sent, and said to differ.
    ...(isTable(input) && table.columns && table.reviewMapping !== undefined && mappingText(columnOptions()) !== table.reviewMapping ? { columns: columnOptions() } : {}) } });
  // Elenchos: a check given candidate sets (`earlier`), one file for each, to check the files chosen with.
  // The spreadsheet a workflow ends in gives the user's own columns first, so it is sent the table they came from.
  else if (target === 'table-flat' && isPlain()) methodos.ownTable().then((t) => { const m = t && splitMatching(t.kept); runNow(m ? { files: t.files, columns: m.columns, names: t.names, ...m.reading } : undefined); });
  else runNow();
  function runNow(ownTable) { worker.postMessage({ cmd: 'run', files, action, target, candidates: action === 'check' && earlier?.length ? earlier : undefined, options: { base, repeats, ...(ownTable ? { ownTable } : {}), typing: $('typing').checked, cube: target === 'ntriples' && $('cube').checked, gzip: action === 'convert' && $('gzip').checked, authorityLinks: action === 'convert' && /^lpf/.test(target) && $('authority-links').checked,
    // Hermes: the matching of columns shown, as chosen (the same JSON as the command line's --columns,
    // a pattern column in its object form), and the reading options chosen.
    ...(isTable(input) && table.columns ? { columns: columnOptions() } : {}), ...sheetOption(), ...readingOptions(), ...(isTable(input) ? spellings.options() : {}),
    // Map your data, the table said to give regions: with no base address they are minted under the temporary stand-in, as the places are (generic.js).
    // (the check too, which would say otherwise that they are not used).
    ...((action === 'convert' || action === 'check') && methodos.step()?.answers?.['has-regions'] === true ? { standInRegions: true } : {}) } }); }
}
// Agora's options, from the Options panel: only those given are sent.
function publishOptions() {
  const v = (id) => $(id).value.trim() || undefined;
  const maintainers = (v('maintainers') || '').split(/[\s,]+/).map((m) => m.replace(/^@/, '')).filter(Boolean);
  return { release: v('release'), conceptDoi: v('concept-doi'), repo: v('repo'), siteUrl: v('site-url'), maintainers, turtle: $('turtle').checked, name: tablesFolder(), toolsCommit: BUILD.commit || undefined };
}
// The subset of places for the site (Options, "Only these places"): a text file of place keys, one
// to a line, read as the command line reads --only (each line trimmed, blank ones skipped), so the
// engine is given the same array from either. No file chosen is no subset: undefined, not [].
async function onlyKeys() {
  const f = $('only').files[0];
  if (!f) return undefined;
  return (await f.text()).split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
}
// Spreadsheet tables chosen as a folder (or dropped as one) know its name, as the command line
// does: the site's zip and the workflow's path are named after it. Chosen file by file they do
// not, and the site names them after the dataset's short name instead, and says so.
function tablesFolder() {
  if (input?.format !== 'tables' || input.container !== 'csv') return undefined;
  const dirs = new Set(files.map((f) => (f.webkitRelativePath || '').split('/').slice(0, -1).join('/')));
  const [dir] = dirs;
  return dirs.size === 1 && dir ? dir.split('/').pop() : undefined;
}
// The workflow's step that takes the matched places' locations (src/engine/chora/locate.js), run from the tracker
// (src/methodos/page.js): the dataset and the review it takes are the workflow's own, held in this browser, not the
// files chosen in step 1, so it is not one of start()'s runs. One at a time with them all the same: the engine runs
// one command at a time (worker.js). A promise of the engine's result ({ report, outputs, plan, withUnknown, batch }).
export let locating = null;
export function locateRun(list, workText, options = {}) {
  if (page.busy || page.looking || locating) return Promise.reject(Object.assign(new Error('Another run is under way: wait for it to end, and try again.'), { kind: 'busy' }));
  page.busy = true; buttons(true);
  return new Promise((resolve, reject) => {
    locating = { settle: (data, err) => { locating = null; page.busy = false; buttons(false); if (err) reject(err); else resolve(data); } };
    worker.postMessage({ cmd: 'locate', subjects: list, work: workText, options });
  });
}
function onProgress(p) {
  $('phase').textContent = progressText(p);
  Object.assign(state, { progress: p });
}
function onDone({ report, outputs, work: found, incomplete }) {
  page.busy = false;
  if (releasing) saysReleasing(false);
  if (page.runOp) { methodos.ended({ op: page.runOp, report, target: state.target, outputs: outputs || [], incomplete: !!incomplete }); page.runOp = null; }
  buttons(false);
  $('progress').hidden = true; $('result').hidden = false;
  const { problems, counted, warn } = (isPlain() && state.action === 'apply' && decisionsSummary(report)) || summary(isPlain() ? ownPlaces(report) : report, state.action);
  $('summary').innerHTML = `<span class="${report.errors || warn ? 'warn' : 'good'}">${escapeHtml(problems)}</span> ` + escapeHtml(counted);
  const saves = $('saves'); saves.innerHTML = '';
  for (const o of outputs || []) {
    const b = document.createElement('button'); b.className = 'primary';
    b.textContent = `Save ${o.name} (${fmtBytes(o.size)})`;
    b.onclick = () => save(o.name);
    saves.appendChild(b);
  }
  renderReport(report);
  Object.assign(state, { phase: 'done', report, outputs });
  // The file a scholar-facing workflow's last step writes is downloaded by the same press (methodos/page.js), so no result is shown to save it from.
  const last = isPlain() && state.action === 'convert' && !report.errors && !incomplete && methodos.targetAt?.();
  if (last?.choices?.length) keepResult(last.step);
  if (state.action === 'match' && found) beginReview(found, outputs?.find((o) => /\.krisis\.json$/.test(o.name))?.name);
  // Krisis: a Finish that wrote something is recorded in the review (withdraw.js), with the choice for drafts:
  // kept in the review on the page, which asks to be saved again so that a later Finish can tell its dataset.
  if (state.action === 'apply' && found && review.work && !incomplete) {
    Object.assign(review.work, { finished: found.finished, draft_answers: found.draft_answers });
    // Said with the result, not in the review's warning, which is for what is wrong with this Finish (a base address that differs).
    review.unsaved++; $('summary').insertAdjacentText('beforeend', ' ' + (isPlain() ? PLAIN_RECORDED : KRISIS_WITHDRAW.recorded));
    progressChanged();
  }
}
/**
 * The list of formats beside Convert, for the file chosen (never its own format). At a workflow's step that writes the
 * result, the formats its recipe offers come first, in its order and in plain words, and the one the workflow was begun
 * for is chosen (src/methodos/page.js, targetAt); at a step that makes a named format, that one is chosen. The user may
 * still choose another: the list is set as the step says when the step is come to, or its file is recognised, and not again.
 */
export function fillTargets() {
  if (!input?.format || !targets) return;
  const at = methodos?.targetAt?.() || null, sel = $('target'), was = sel.value, own = INPUT_TO_TARGET[input.format] ?? null;
  sel.innerHTML = '';
  // (At a scholar-facing workflow's last step the dataset as it is is one of the formats: chosen, it is downloaded, not converted.)
  const asIs = isPlain() && at?.choices?.length > 0;
  for (const [k, label] of targetList(targets, at?.choices || [], asIs ? null : own)) {
    const o = document.createElement('option'); o.value = k; o.textContent = label; sel.appendChild(o);
  }
  const has = (k) => !!k && [...sel.options].some((o) => o.value === k);
  // The step's format; where that is the file's own (it is downloaded as it is, not converted), the format nearest it,
  // which loses nothing, so that the list does not open on one that does; else the one chosen before, if it is still offered.
  const want = has(at?.value) ? at.value : at?.value && at.value === own && !asIs ? ['plato-jsonl', 'plato-json'].find(has) : has(was) ? was : null;
  if (want) sel.value = want;
  sel.dataset.step = at?.step || '';
  // As if chosen by hand: the page's own listeners (the N-Triples options; the tracker's words on what the format cannot hold).
  // Once this has returned: it may be called while the tracker is being drawn, which the tracker's listener would draw again.
  if (sel.value !== was) queueMicrotask(() => sel.dispatchEvent(new Event('change')));
}
// Revising asks for one more file, the previous release, and starts once it is chosen; the retractions it writes are
// in the reviewer's name (Krisis's, remembered in this browser), so a name is asked for first.
const REVISE_NAME = "Revising withdraws what the new version deleted or changed, in your name as reviewer: give your name under Krisis's review (\"Your name\", kept in this browser), then revise.";
export function wireActions() {
  $('check').onclick = () => start('check');
  $('datacube').onclick = () => start('datacube');   // Arithmos: the Data Cube's constraints and the figures' checks (src/engine/cubecheck.js)
  $('convert').onclick = () => start('convert');
  // Comparing asks for one more file, the earlier version, and starts once it is chosen.
  $('compare').onclick = () => $('earlier').click();
  // Checking with candidate sets asks for them, and starts once they are chosen.
  $('check-candidates').onclick = () => $('candidate-sets').click();
  $('candidate-sets').onchange = (e) => { const sets = [...e.target.files]; e.target.value = ''; if (sets.length) start('check', sets); };
  $('earlier').onchange = (e) => { const earlier = [...e.target.files]; e.target.value = ''; if (earlier.length) start('compare', earlier); };
  $('revise').onclick = () => { if (!reviewer()) return refuse(REVISE_NAME); const problem = reviewerProblem(); if (problem) return refuse(problem); $('earlier-revise').click(); };
  $('earlier-revise').onchange = (e) => { const earlier = [...e.target.files]; e.target.value = ''; if (earlier.length) start('revise', earlier); };
  $('publish').onclick = () => start('publish');
  // Cancel ends the worker, which stops its run at once, even in a long SQLite step, where a stop between
  // records (run()'s options.signal, which Methodos's adapters pass on) would wait for the step to end: a
  // worker busy in a run takes no message until it yields. Methodos is told the step was cancelled. The new
  // worker removes the half-written output, and waits for the ended worker's working files to be free,
  // before it says it is ready, when the buttons come back: a run begun sooner was refused those files.
  $('cancel').onclick = () => { worker.terminate(); page.busy = true; if (page.runOp) { methodos.ended({ op: page.runOp, cancelled: true }); page.runOp = null; } $('progress').hidden = true; clearPreview(); buttons(true); Object.assign(state, { phase: 'cancelled' }); startWorker({ clear: true });
    // Krisis: an answer about the columns still being worked out went with the worker: it is asked for again, as it was
    // (for a resumed review, by the matching the review was made with), or Match and Finish would wait for it for ever.
    if (columnsPending()) { const forReview = table.reviewColumnsAsked === table.columnsAsked; requestColumns(columnsSaved, columnsFrom); if (forReview) table.reviewColumnsAsked = table.columnsAsked; } };
  // Matching asks for the other dataset, and starts once it is chosen; resuming asks for a saved review.
  // Options that matching would refuse are said plainly first, before the other dataset is asked for.
  $('match').onclick = () => { const problem = matchProblem(); if (problem) return refuse(problem); $('others').click(); };
  $('others').onchange = (e) => { const others = [...e.target.files]; e.target.value = ''; if (others.length) start('match', others); };
  $('resume').onclick = () => $('workfile').click();
  $('workfile').onchange = (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) resume(f); };
  $('target').onchange = () => {
    document.querySelector('[data-for="ntriples-output"]').hidden = $('target').value !== 'ntriples';
    document.querySelector('[data-for="lpf-output"]').hidden = !/^lpf/.test($('target').value);
  };
}
