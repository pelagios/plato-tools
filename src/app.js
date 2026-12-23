// The page: choose files, check or convert them, or compare them with an earlier version; show
// progress and the report, save the output.
// The work happens in a worker (src/engine/worker.js). The page publishes its own state on
// window.__plato for automated tests; nothing else reads it.
import { fmtBytes, formatName, progressText, summary, groups, draftNote, explainedLines } from './engine/words.js';
import { COLUMN_CHOICES, COLUMN_WORDS, columnWarnings, columnProblem, READING_WORDS, PASTE_WORDS } from './engine/words.js';
import { mappingToSave, levelChoices, ROW_NUMBER, ROW_NUMBER_REASON, rowNumberId, noDegrees, commaWords } from './engine/hermes/columns.js';
import { ownNumbers, PLAIN_COLUMNS, PLAIN_CHOICES, choiceGroups, plainReason, plainWarning, plainFile, whgMissing, regionColumns } from './engine/plain-columns.js';
import { pastedListFile, pastedLines, pastedDoubts, pastedFrom, linesOf, PASTED_FILE_NAME } from './engine/hermes/pasted.js';
// Hermes: grouping similar spellings for lookup, a panel of its own (src/hermes-spellings.js).
import { spellingsPanel } from './hermes-spellings.js';
import { splitMatching } from './engine/hermes/cluster.js';
import { review as OWN_REVIEW, POOL_BUSY, POOL_STUCK, PREVIEW_WORDS, CANCEL_RELEASING, CHORA_HANDOVER, NO_STORAGE, storageRefused, NOT_DOWNLOADED, downloadFailed, NO_ENGINE_STORAGE, engineStorageLacking, NO_ROOM, noRoom, GEOREF_WORDS } from './engine/words.js';
// The review's words, the ones here and in the lookup, the guards and the rows: plain in a scholar-facing workflow, the tools' own outside one.
import { REVIEW_SAID as W, GUARD_SAID as GW, ROW_SAID as RW, LOOKUP_SAID as LW, KEPT_SAID as REVIEW_KEPT, CARD, givenLabel, savedAs } from './engine/plain-review.js';
const REVIEW_WORDS = OWN_REVIEW;   // the review's words, where W names the words for the columns
import { progressStore, recordOf as progressRecord, recordSlowly as progressRecordSlowly, onOpen as progressOnOpen, reviewKey, recordChars, SLOWLY_FROM } from './lib/review-progress.js';
import { readable } from './engine/input.js';
import { readWork, serialiseWork, decide, decisionOf, decideAgain, reviewPlaces, candidatesOf, isReviewed, reviewProgress, filesDiffer, checkReviewer, checkMatchOptions, flag, noteOn, setRowState, kindOfCandidate, acceptedFor } from './engine/krisis/work.js';
import { QUALIFIER_LISTS } from './engine/krisis/qualifiers.js';
import { exportCandidates, readCandidateSet, serialiseCandidateSet } from './engine/krisis/candidates.js';
import { datasetAddress, baseDiffers, unexported } from './engine/methodos/containment.js';
import { STAND_IN_BASE } from './engine/agora/address.js';
import { acceptGuarded, undoBatch, guardOf, guardsFirst, planGuarded } from './engine/krisis/guards.js';
import { KRISIS_CANDIDATES, KRISIS_WITHDRAW, variantWords as VW } from './engine/words.js';
import { keptFileStore, keptLine, sameAbout, onChange as keptChanged } from './lib/kept-file.js';
import { takeReloadFlag as georefReloadFlag, forgetUnlessKept as georefForgetUnlessKept } from './lib/georef-kept.js';
import { storageNeed } from './engine/storage.js';
import * as permissions from './lib/permissions.js';
import { keepNotes, restoreNotes } from './lib/typed-notes.js';
import { RELOAD_LOSES } from './lib/permission-words.js';
// Krisis: gazetteer lookup, run on this thread (never the worker), through the permissions module, with
// the token from its one keeper (permissions.token).
import { LOOKUP_WORDS, TOKEN_FIELD, SCOPE_WORDS } from './engine/words.js';
import { createLookup, WHG_ENDPOINT, isWhg, whgLang } from './engine/gazetteer/index.js';
import { languageCombobox } from './krisis/lang-combobox.js';
import { showTokenView, giveToken, rememberToken, forgetToken, noteInput, tokenHelpHtml, tokenRefused } from './lib/token-field.js';
import { runLookup, planLookup, gazetteerPermission, permittedFetch, serviceOf, iriFromTemplate, iriVia, manifestSettings, newWork, defaultChoice, licenceOf, PLACE_CHOICES, WHG_REQUESTS_A_DAY } from './engine/krisis/lookup.js';
import { mountWikidata } from './krisis/wikidata-panel.js';
import { candidateSource } from './engine/krisis/identity.js';
// Krisis: region review (Methodos #28, stages 3 and 4), run on this thread as the lookup is, through the same shared WHG lookup.
import { runLevel, runPlaces, countryCheck } from './engine/krisis/lookup.js';
import { seedRegions, levelsOf, regionNodes, decideRegion, settleRegion, undo as undoRegion, selectLevel, matchesOf, lastQueryOf } from './engine/krisis/regions.js';
import { REGION_WORDS } from './engine/words.js';
// The panels' words in a scholar-facing workflow (plain-panels.js): the tools' own outside one.
import { REGION_SAID as RP, ONE_LEVEL, USE_BOTH, PAGE_REPORT, pageWords, PLAIN_SUGGESTIONS, PLAIN_SUGGESTIONS_REPORT, plainExported } from './engine/plain-panels.js';
import { shows, regionOffer, lookUpRegions, regionsOpen, regionsLooked, regionsDecided, reviewTally, runsItself } from './engine/plain-flow.js';
import { levelNames, levelLabel, navigator as levelNavigator, firstOpen, chainOf, placeChain, constraintLine, shownConstraint, notesOf, relaxOptions, costOf, levelRegions, unsettledOf, placesToLook, lockedPlaces, wouldClear, priorOf, restorePrior, nameOf, regionDomId, certaintyChoices, CERTAINTY_DEFAULT, regionMatchOptions, chooseRegion } from './krisis/region-page.js';
import { tallyOf } from './engine/krisis/tally.js';
import { namedApart, sameSpot } from './krisis/map-fit.js';
import { mountMethodos } from './methodos/page.js';
import { version as TOOLS_VERSION } from '../package.json';
import { mountScope, aatLabels, BUNDLED_AAT_LABELS } from './scope-page.js';
import { normaliseScope, isEmptyScope } from './engine/krisis/scope.js';
import { kindFit, candidateTypes, typeWord } from './engine/krisis/kinds.js';
import { workflowStore } from './methodos/store.js';
import { whgProjects } from './methodos/whg.js';
import { workbench, sharedToken, isId } from './engine/workbench.js';
import { chosenWords, wentOn, resultLabel } from './methodos/layout.js';
import { outcome, targetList, PLAIN_TOOLS, PLAIN_REPORT, decisionsSummary, ownPlaces, DECISION_HINT, COUNTRY_HINT, TYPE_CODE, EXPERT_SUMMARY, EXPERT_NOTE,
  PLAIN_FINISH, PLAIN_PARTS, FINISH_EXPERT_SUMMARY, FINISH_EXPERT_NOTE, LOOKUP_EXPERT_SUMMARY, LOOKUP_EXPERT_NOTE, LOOKUP_SENT, ALLOW_WHG, plainCites, PLAIN_RECORDED } from './engine/plain.js';
import { lookupSends, lookUpButton, doneWords, PLAIN_WHICH, PLAIN_PANEL, tokenKept } from './engine/plain-steps.js';
import { isCountryHeading } from './engine/hermes/columns.js';
const $ = (id) => document.getElementById(id);
const state = (window.__plato = { phase: 'loading' });
let worker, files = [], input = null, targets = {}, busy = false;
let chora = null;   // Chora, the map, once mounted (openChora, below): told the files chosen in step 1
let runOp = null;   // the Methodos operation of the run under way (src/methodos/page.js), told when it ends
// Methodos (mounted far below, mountMethodos). Declared here, above everything that runs as the page starts: chooseTool,
// called then, reads it (expertFold), and a `let` read before its own line stops the module under the dev server, where
// nothing is bundled (the built page, whose bundler writes it as a `var`, went on). Null until it is mounted, and while it
// is being: onStep may be called before mountMethodos returns.
let methodos = null;
// The engine is ready (its first 'ready' message): a file Methodos chooses on load waits for it, or the
// page's 'ready' would come after, and over, the file's detection. An engine that fails settles it too,
// with false, so that nothing waits on it for ever.
// A fresh promise for each worker started (startWorker): one awaited before a Cancel follows the new worker.
let engineReady = null, whenReady = null;
function renewReady() {
  const before = engineReady;
  whenReady = new Promise((r) => { engineReady = r; });
  before?.(whenReady);
}
renewReady();

// The commit of PLATO tools this page was built from (scripts/build-info.mjs writes it before the
// build), for the site's workflow to run the same; absent from a build made without it.
const BUILD = Object.values(import.meta.glob('./build-info.json', { eager: true, import: 'default' }))[0] || {};
const INPUT_TO_TARGET = { tables: 'tables', 'plato-json': 'plato-json', 'plato-jsonl': 'plato-jsonl', ntriples: 'ntriples', lpf: 'lpf', 'lpf-seq': 'lpf-seq' };

// Started again after Cancel, the page is busy (`busy`, which every way to the worker checks) until the
// new worker says it is ready, having removed what the run it replaced had begun writing and found the
// working files free (worker.js, afterCancel). If they were still held when it gave up waiting, it says
// so (`releasing`), and so does the page, beside the buttons, until a run finishes.
let restarting = false, releasing = false;
const saysReleasing = (on) => { releasing = on; $('releasing').textContent = on ? CANCEL_RELEASING : ''; $('releasing').hidden = !on; };
/** `clear`: after Cancel, the new worker removes what the run it ended had begun writing (worker.js, init). */
function startWorker({ clear = false } = {}) {
  restarting = clear;
  if (clear) renewReady();
  worker = new Worker(new URL('./engine/worker.js', import.meta.url), { type: 'module' });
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
    if (restarting) { restarting = false; busy = false; saysReleasing(!!data.releasing); buttons(false); }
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

function choose(list) {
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
function sayChosen() {
  const counted = isTable(input) ? countedWords() : null, plain = isPlain() ? plainFile(input) : null;
  const listed = isPlain() && isPasted() && pastedOf?.file === files[0] && pastedOf.names.length;
  $('chosen-line').querySelector('.chosen-what').textContent = listed ? PLAIN_COLUMNS.pasted.line(listed) : isPlain() && (counted || plain) ? `${(!counted && methodos?.tableName()) || files.map((f) => f.name).join(', ')}: ${counted || plain}` : `${chosenWords(files)}: ${formatName(input)}${counted ? `: ${counted}` : ''}`;
  const p = $('chosen').querySelector('p'), said = p?.querySelector('.table-count');
  if (said) said.textContent = counted ? ` ${counted.charAt(0).toUpperCase()}${counted.slice(1)}.` : '';
}
function onDetected({ input: inp, targets: t }) {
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
  columns = null; state.columns = null; columnsAsked++;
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
// The browser's private file storage, which every run writes its working files to (src/engine/worker.js),
// asked for once as the page loads. Refused (Firefox in a private window: "Security error when calling
// GetDirectory") or not there at all, nothing can run: the page says so at once, in plain words, above
// step 1, and the run buttons stay off, where a visitor used to choose a file, see it recognised, and
// meet the browser's own words at every Check and Convert. fail() says the same of a run that meets the
// refusal anyway, and Chora of its own (src/chora/app.js). window.__plato.storage is 'ok' or 'refused'.
let noStorage = false;
async function storageProbe() {
  // No navigator.storage at all (GNOME Web and other WebKitGTK browsers, as they come): not a private window's
  // refusal, and an ordinary window would not mend it.
  if (typeof navigator.storage?.getDirectory !== 'function') return engineLacking('this browser has no navigator.storage.getDirectory');
  try { await navigator.storage.getDirectory(); } catch { noStorage = true; }
  state.storage = noStorage ? 'refused' : 'ok';
  if (!noStorage) return engineProbe();
  const w = $('storage-warning');
  w.textContent = NO_STORAGE; w.hidden = false;
  buttons(true);
}
// The storage answers the page; whether it has what the engine's worker needs of it (a synchronous access handle,
// which a page cannot ask for) is asked of a small worker (src/engine/storage-probe.js) as the page loads. Lacking
// (WebKitGTK: "Backend does not support this operation"), every Check and Convert would fail in the browser's words:
// the page says at once that this browser cannot run the tools, and the run buttons stay off, as for a refusal.
// Only the browser's plain "no" is taken for a lack (NotSupportedError; a TypeError, where the call or the storage is
// not there): a probe that does not arrive (the connection), does not answer, or meets anything else (no room, a file
// in use, a refusal the page's own asking did not meet) leaves the buttons on, and a run says what it meets (fail()).
// window.__plato.engineStorage is 'ok', 'lacking' or 'unknown'; .storage becomes 'unsupported' where it is lacking.
const LACKING = new Set(['NotSupportedError', 'TypeError']);
function engineLacking(why) {
  noStorage = true;
  Object.assign(state, { storage: 'unsupported', engineStorage: 'lacking', engineStorageWhy: why });
  const w = $('storage-warning');
  w.textContent = NO_ENGINE_STORAGE; w.hidden = false;
  buttons(true);
}
function engineProbe() {
  let probe, timer;
  const done = (answer) => {
    clearTimeout(timer); try { probe?.terminate(); } catch { /* gone */ }
    if (state.engineStorage) return;
    if (answer && answer.ok === false && LACKING.has(answer.name)) engineLacking(`${answer.name}: ${answer.message}`);
    else state.engineStorage = answer?.ok ? 'ok' : 'unknown';
  };
  try {
    probe = new Worker(new URL('./engine/storage-probe.js', import.meta.url), { type: 'module' });
    probe.onmessage = ({ data }) => done(data);
    probe.onerror = () => done(null);
    timer = setTimeout(() => done(null), 15000);
    probe.postMessage('probe');
  } catch { done(null); }
}
async function storageCheck() {
  const w = $('storage-warning');
  if (noStorage) return;   // the refusal is said there already, and no allowance is the matter
  try {
    const { quota } = await navigator.storage.estimate();
    const need = storageNeed(input, files);   // room for the working database and the output, generously
    w.hidden = quota > need;
    if (!w.hidden) w.textContent = `This browser allows the page only ${fmtBytes(quota)} of storage, which may not be enough for this file. A private window keeps its storage in memory and allows very little; for large files, use an ordinary window.`;
  } catch { w.hidden = true; }
}

const buttons = (disabled) => { for (const id of ['check', 'check-candidates', 'datacube', 'convert', 'compare', 'revise', 'publish', 'match', 'resume', 'finish', 'preview', 'regions-start']) $(id).disabled = disabled || noStorage; if (!disabled) gateOnColumns(); };
// Krisis: a table of places is matched, and its review finished, by the matching of its columns: until
// the worker's answer about them arrives, Match and Finish wait, or the table would be read by the guess.
const columnsPending = () => isTable(input) && !columns && !state.columns?.error;
function gateOnColumns() { regionNames(); if (busy) return; const wait = columnsPending(); $('match').disabled = wait || noStorage; $('finish').disabled = wait || noStorage; state.columnsPending = wait; gatePreview(); }
function start(action, earlier) {
  if (busy || looking || !input?.format || input.reason !== undefined) return;   // Krisis: nor while a lookup runs
  // The dataset as it is, chosen among the formats of a scholar-facing workflow's last step: downloaded, not converted into itself.
  if (action === 'convert' && isPlain() && $('target').value === INPUT_TO_TARGET[input.format]) { methodos.asIs(); return; }
  if (hermesChosen) chooseTool(null);   // a file's action chosen: Hermes has done its part, and its card is no longer marked
  // A reading option that cannot be used is said plainly, and nothing is run.
  const readingRefused = action === 'check' || action === 'convert' ? readingProblem() : null;
  if (readingRefused) { readingMessage(readingRefused); return refuse(readingRefused); }
  busy = true;
  parked = null; lingering = null; resultOf(null);   // a new run: the result of an earlier step's, kept or put away, is about to be replaced
  const target = action === 'convert' ? $('target').value : null;
  $('progress').hidden = false; $('result').hidden = true; delete $('result').dataset.of;
  buttons(true);
  $('phase').textContent = 'Starting…';
  Object.assign(state, { phase: 'running', action, target, report: null, outputs: null, error: null, said: null });
  const base = $('base').value.trim() || undefined;
  // Krisis: a review on the page is put away (and its keys with it) while anything but its own finishing runs.
  if (action !== 'apply') { $('review').hidden = true; lockColumns(); }
  // Methodos: the run is told, as the operation a workflow's step names, with the files it runs on.
  runOp = action === 'publish' ? `publish.${$('part').value}` : action === 'datacube' ? 'check.cube' : action;
  // A match, with the other dataset (a workflow may choose it at this step); a Finish, with what it makes ('dataset' or 'attestations').
  // Mneme's revision and the version check: the files chosen are the new (later) version, and `earlier` the previous release, which
  // a workflow chooses at the revise step and takes again at its compare and its publishing (the "Previous release" under Options).
  // Publishing a published dataset again, one address given twice is a warning at the workflow's own check (methodos/operations.js, repeatsAt).
  const at = methodos.step(), repeats = (at?.op === runOp && at.repeats) || undefined;
  methodos.began({ op: runOp, files, ...(action === 'match' ? { others: [...earlier] } : action === 'apply' ? { output: earlier } : action === 'revise' || action === 'compare' ? { earlier: [...earlier] } : action === 'publish' ? { previous: [...$('previous').files] } : {}) });
  // The version check: the files chosen are the later version, and `earlier` the one it is compared with.
  if (action === 'compare') worker.postMessage({ cmd: 'compare', earlier, later: files, options: { base } });
  // Mneme's revision (src/engine/revise.js): the retractions in the reviewer's name, the release name from Options; a table by the matching of its columns shown.
  else if (action === 'revise') worker.postMessage({ cmd: 'revise', earlier, later: files, options: { base, release: $('release').value.trim() || undefined, reviewer: reviewer(), ...sheetOption(), ...(isTable(input) && columns ? { columns: columnOptions() } : {}) } });
  else if (action === 'publish') onlyKeys().then(
    (only) => worker.postMessage({ cmd: 'publish', part: $('part').value, files, previous: [...$('previous').files], options: { base, ...publishOptions(), only } }),
    (e) => fail(`the list of places to include could not be read (${e.message || e}).`));
  // Match review (Krisis): the files chosen are the subjects, and `earlier` the other dataset; to finish, the review is applied to them.
  // A table of places is matched by the matching of its columns shown, as chosen (Hermes), which the work file keeps for finishing.
  else if (action === 'match') worker.postMessage({ cmd: 'match', subjects: files, others: earlier, options: { ...matchOptions(), base, ...sheetOption(), ...(isTable(input) && columns ? { columns: columnOptions() } : {}) } });
  // The title in the options is cited only when the review has none but a file's name: one left there from an earlier match must not replace the review's own.
  // The candidate set exported on the page, and the earlier sets given, are what the answers point into (promotedFrom).
  else if (action === 'apply') worker.postMessage({ cmd: 'apply', subjects: files, work, options: { output: earlier, reviewer: reviewer(), othersTitle: work.others?.titleFrom === 'file-name' ? matchOptions().othersTitle : undefined, base, ...sheetOption(),
    draftAnswers: document.querySelector('input[name="draft-answers"]:checked')?.value || 'withdraw',
    candidates: [exportedSet, ...earlierSets].filter(Boolean),
    // A table is finished by the review's own matching of its columns, unless another has been loaded since: that is sent, and said to differ.
    ...(isTable(input) && columns && reviewMapping !== undefined && mappingText(columnOptions()) !== reviewMapping ? { columns: columnOptions() } : {}) } });
  // Elenchos: a check given candidate sets (`earlier`), one file for each, to check the files chosen with.
  // The spreadsheet a workflow ends in gives the user's own columns first, so it is sent the table they came from.
  else if (target === 'table-flat' && isPlain()) methodos.ownTable().then((t) => { const m = t && splitMatching(t.kept); runNow(m ? { files: t.files, columns: m.columns, names: t.names, ...m.reading } : undefined); });
  else runNow();
  function runNow(ownTable) { worker.postMessage({ cmd: 'run', files, action, target, candidates: action === 'check' && earlier?.length ? earlier : undefined, options: { base, repeats, ...(ownTable ? { ownTable } : {}), typing: $('typing').checked, cube: target === 'ntriples' && $('cube').checked, gzip: action === 'convert' && $('gzip').checked, authorityLinks: action === 'convert' && /^lpf/.test(target) && $('authority-links').checked,
    // Hermes: the matching of columns shown, as chosen (the same JSON as the command line's --columns,
    // a pattern column in its object form), and the reading options chosen.
    ...(isTable(input) && columns ? { columns: columnOptions() } : {}), ...sheetOption(), ...readingOptions(), ...(isTable(input) ? spellings.options() : {}),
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
let locating = null;
function locateRun(list, workText, options = {}) {
  if (busy || looking || locating) return Promise.reject(Object.assign(new Error('Another run is under way: wait for it to end, and try again.'), { kind: 'busy' }));
  busy = true; buttons(true);
  return new Promise((resolve, reject) => {
    locating = { settle: (data, err) => { locating = null; busy = false; buttons(false); if (err) reject(err); else resolve(data); } };
    worker.postMessage({ cmd: 'locate', subjects: list, work: workText, options });
  });
}
function onProgress(p) {
  $('phase').textContent = progressText(p);
  Object.assign(state, { progress: p });
}
function onDone({ report, outputs, work: found, incomplete }) {
  busy = false;
  if (releasing) saysReleasing(false);
  if (runOp) { methodos.ended({ op: runOp, report, target: state.target, outputs: outputs || [], incomplete: !!incomplete }); runOp = null; }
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
  if (state.action === 'apply' && found && work && !incomplete) {
    Object.assign(work, { finished: found.finished, draft_answers: found.draft_answers });
    // Said with the result, not in the review's warning, which is for what is wrong with this Finish (a base address that differs).
    unsaved++; $('summary').insertAdjacentText('beforeend', ' ' + (isPlain() ? PLAIN_RECORDED : KRISIS_WITHDRAW.recorded));
    progressChanged();
  }
}
// The results of the steps of a scholar-facing workflow, by step: shown again from the step's row in the rail (methodos/page.js). For this visit alone.
const stepResults = new Map();
/** A step's result put away in its row, as it stands (no buttons to save it: the workflow holds its files). */
function keepResult(id) {
  if ($('result').hidden) return;
  if (!$('result').dataset.of && $('summary').textContent.trim()) stepResults.set(id, { summary: $('summary').innerHTML, outcome: $('outcome').hidden ? null : { html: $('outcome').innerHTML, tone: $('outcome').dataset.tone, kind: $('outcome').dataset.kind }, report: $('report').innerHTML });
  $('result').hidden = true; delete $('result').dataset.of; lingering = parked = null; resultOf(null);
}
function showResult(id) {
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
function renderReport(report) { $('report').innerHTML = reportHtml(report, state.action); renderOutcome(report); }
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
/**
 * The list of formats beside Convert, for the file chosen (never its own format). At a workflow's step that writes the
 * result, the formats its recipe offers come first, in its order and in plain words, and the one the workflow was begun
 * for is chosen (src/methodos/page.js, targetAt); at a step that makes a named format, that one is chosen. The user may
 * still choose another: the list is set as the step says when the step is come to, or its file is recognised, and not again.
 */
function fillTargets() {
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
/** A report's findings, group by group, as the page shows them. */
function reportHtml(report, action) {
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
async function save(name) {
  const root = await navigator.storage.getDirectory();
  await saveFile(await (await (await root.getDirectoryHandle('outputs')).getFileHandle(name)).getFile(), name);
}
/** A file put on the computer under `name`: true once it is, false where the browser's save dialogue was closed without choosing. */
async function saveFile(file, name) {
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
window.__plato_save = save;
function fail(message, words) {
  // Two faults that are not the data's, in plain words (words.js): the browser's refusal of its file storage, said as
  // the page says it at load (storageProbe), and the engine's own files not arriving (on a dropped connection SQLite
  // said "Build with -sASSERTIONS for more info"): nothing is stuck, and the button pressed again runs.
  // And two more: a browser without the storage the engine writes through (said at load too, engineProbe), and the
  // browser's allowance used up while the result was written (output-file.js), where the result was once cut short.
  if (locating) { locating.settle(null, new Error(words || message)); return; }   // the tracker says it, at the step
  words ||= storageRefused(message) ? NO_STORAGE : engineStorageLacking(message) ? NO_ENGINE_STORAGE : noRoom(message) ? NO_ROOM : downloadFailed(message) ? NOT_DOWNLOADED : undefined;
  busy = false;
  engineReady(false);
  if (runOp) { methodos.ended({ op: runOp, error: words || message }); runOp = null; }
  buttons(false);
  $('progress').hidden = true; $('result').hidden = false;
  $('summary').innerHTML = `<span class="warn">${escapeHtml(words || `Something went wrong: ${message}`)}</span>`;
  $('saves').innerHTML = ''; $('report').innerHTML = '';
  Object.assign(state, { phase: 'error', error: message, said: words || null });
}
// ---- Hermes: which column of a table of places holds what -------------------------------------------
// The worker reads the columns and guesses (src/engine/hermes/columns.js); the page shows the guess,
// one choice for each column, with three examples and the reason for the guess, and the run is given
// the matching as it stands. The matching can be saved as JSON and loaded again.
let columns = null, columnsAsked = 0, columnsFrom, columnsSaved;
// Krisis: the request for the columns of a resumed review, and the matching the review was made with, as text (undefined: not known yet).
let reviewColumnsAsked = 0, reviewMapping;
// A matching as text, in the file's order, to compare two by.
const mappingText = (m) => JSON.stringify(columns.headers.map((h) => [h, m[h]]));
// The column options a run is given (Hermes's run, Krisis's match and finish): the matching shown, a pattern column in its object form.
const columnOptions = () => mappingToSave(columns.mapping, columns.patterns, columns.levels, columns.splits);
const isTable = (inp) => inp?.format === 'csv' || inp?.format === 'geojson';
// A workbook read as a table of places: the sheet read (the first not hidden, until another is
// chosen), sent with every command that reads the table.
const isSheet = (inp) => inp?.format === 'csv' && inp.container === 'workbook';
const sheetOption = () => ({ ...(isSheet(input) && input.sheet !== undefined ? { sheet: input.sheet } : {}), ...(headingFor === input && headingRow ? { headingRow } : {}), ...(totalFor === input && withoutRows.length ? { withoutRows } : {}) });
// The rows the user says are no places (the total at the table's foot), each { row, cells }: its number in the file and what it held; and whether the total found was kept.
let totalFor = null, withoutRows = [], totalKept = false;
// The row the headings are in, once the user has said (the engine's own reading of it otherwise: hermes/heading-row.js),
// for the file detected and the sheet read; sent with the sheet, by every command that reads the table.
let headingFor = null, headingRow = null, headingBefore = null, headingFault = null;
/** How the table is read, for a workflow to keep with its columns: only what a run could not tell for itself, or null. */
function readingKept() {
  if (!isTable(input)) return null;
  const { sheet, ...rows } = sheetOption(), r = { ...(input.sheets?.length > 1 ? { sheet } : {}), ...rows, ...(input.headingDoubt === true ? firstRowOption() : {}) };
  return Object.keys(r).length ? r : null;
}
/** A table read again as a workflow kept it (readingKept). */
function applyReading(r) {
  if (!r) return;
  if (isSheet(input) && input.sheets.some((s) => s.name === r.sheet)) input.sheet = r.sheet;
  if (Number.isInteger(r.headingRow)) { headingFor = input; headingRow = r.headingRow; }
  if (Array.isArray(r.withoutRows)) { totalFor = input; withoutRows = [...r.withoutRows]; totalKept = false; }
  if (typeof r.firstRowIsPlace === 'boolean') { firstRowOption(); firstRowOn = r.firstRowIsPlace; if ($('reading-firstRowIsPlace')) $('reading-firstRowIsPlace').checked = firstRowOn; }
}
// A table of one column that may have no heading row (input.js, headingDoubt): its first row is read as
// a place while the Reading option says so, as it does until it is unticked. Sent with every command
// that reads the table's columns, and with a run's options (readingOptions).
// The choice is kept for the file detected (a new detection is a new `input`, and starts ticked): the
// columns are asked for before the Reading options are drawn again, so the box itself may be another file's.
let firstRowFor = null, firstRowOn = true;
const firstRowOption = () => {
  if (firstRowFor !== input) { firstRowFor = input; firstRowOn = true; }
  return input?.headingDoubt === true ? { firstRowIsPlace: firstRowOn } : {};
};
// The choice of sheet, above the columns table, when the workbook has more than one.
function sheetControl() {
  if (!isSheet(input) || !(input.sheets?.length > 1)) return '';
  const W = COLUMN_WORDS;
  const options = input.sheets.map((s) => `<option value="${escapeHtml(s.name)}"${s.name === input.sheet ? ' selected' : ''}>${escapeHtml(s.hidden ? W.sheetHidden(s.name) : s.name)}</option>`).join('');
  return `<p class="sheet-choice"><label for="columns-sheet">${escapeHtml(W.sheetLabel)}</label> <select id="columns-sheet" data-tip="${escapeHtml(W.sheetTip)}">${options}</select></p>`;
}
function requestColumns(saved, from) {
  const id = ++columnsAsked;
  if (saved === undefined) $('columns').innerHTML = `<h3 id="columns-h">${COLUMN_WORDS.heading}</h3>${sheetControl()}<p>${COLUMN_WORDS.looking}</p>`;
  columnsFrom = from; columnsSaved = saved;
  state.sheet = sheetOption().sheet ?? null;
  clearPreview();   // the matching is being read again (another sheet, a matching loaded)
  worker.postMessage({ cmd: 'columns', id, files, saved, ...sheetOption(), ...firstRowOption() });
}
function onColumns(d) {
  if (d.id !== columnsAsked) return;                    // an answer about a file no longer chosen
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
  columns = { headers: d.headers, examples: own(d.examples), fields: d.fields, mapping: own(d.mapping), reasons: own(d.reasons), gazetteer: d.gazetteer || [],
    // A column of a gazetteer's ids: the pattern suggested for it, and the patterns confirmed (or saved).
    patterns: own(d.patterns || {}), suggested: own(d.suggested || {}), first: own(d.mapping),
    // The columns of values that look like dates, and the row the headings were read from.
    dated: own(d.dated || {}), renamed: d.renamed || [], demoted: own(d.demoted || {}), heading: d.heading || null,
    // A region's level ("within"), and a column split into levels, as the engine read them (columns.js).
    levels: own(d.levels || {}), splits: own(Object.fromEntries(Object.entries(d.splits || {}).map(([h, x]) => [h, { ...x, levels: [...x.levels] }]))) };
  // A saved matching that numbers the rows (columns.js, ROW_NUMBER): the made column is shown last, as "Number the rows" adds it.
  if (d.mapping[ROW_NUMBER] === 'id' && !d.headers.includes(ROW_NUMBER)) { columns.headers = [...d.headers, ROW_NUMBER]; columns.examples[ROW_NUMBER] = rowNumberExamples(); }
  // A column the saved matching gives, and the engine took as given, says so in the page's words;
  // one it could not take keeps the engine's reason.
  if (d.saved) for (const h of d.headers) if (d.reasons[h] && d.problems.every((p) => p.example !== h && !String(p.example).startsWith(`${h}: `))) columns.reasons[h] = W.saved;
  // The same table without its total: the columns are as they were left, and nothing is said of a matching loaded.
  if (sameColumns?.id === d.id) { Object.assign(columns, { reasons: sameColumns.was.reasons, first: sameColumns.was.first, messages: sameColumns.was.messages }); sameColumns = null; }
  else columns.messages = d.saved ? [W.loaded(columnsFrom || ''), ...d.problems.map(columnProblem)] : [];
  renderColumns();
  spellings.columns(columns.headers, columns.headers.find((h) => columns.mapping[h] === 'name'));
  // Krisis: the matching a resumed review was made with, as read for the file chosen, is the one its Finish compares with.
  if (d.id === reviewColumnsAsked) { reviewMapping = mappingText(columnOptions()); state.reviewColumns = Object.assign(Object.create(null), columns.mapping); }
  gateOnColumns();
  methodos.tableRead(true);
}
/** How many rows the table has (the engine counts them after the columns are shown; not for a large file). */
function onColumnsCount(d) {
  if (d.id !== columnsAsked || !columns || d.rows === undefined) return;
  columns.counts = { rows: d.rows, empty: d.empty, numbered: d.numbered || [], total: d.total || null, filled: Object.assign(Object.create(null), d.filled) };
  if (totalFor === input && withoutRows.length) withoutRows = d.without || [];   // (one that no longer holds what it did, the file changed since, is read: it is not said to be left out)
  sayChosen();
  renderColumnWarnings();   // (a total at the foot, and a column of numbers, are known once every row is read)
  state.columns.counted = countedWords();
  methodos.offerMap();
}
/**
 * The table in a few words: "12 places, 5 columns (1 empty row skipped)". Each row is a place where one column is the
 * name and none the address (rows of one address are one place); otherwise the rows are counted as rows.
 */
function columnsAsPlaces() {
  const c = columns?.counts;
  if (!c) return null;
  const read = (f) => columns.headers.filter((h) => columns.mapping[h] === f), [name] = read('name');
  const each = name !== undefined && !read('address').length && !read('alternativeNames').length && !$('reading-sameId')?.checked;
  return { c, each, places: each ? c.filled[name] : undefined };
}
function countedWords() {
  const counted = columnsAsPlaces();
  if (!counted) return null;
  const { c, each, places } = counted;
  return COLUMN_WORDS.counted({ places, rows: c.rows, columns: columns.headers.filter((h) => h !== ROW_NUMBER).length, empty: c.empty, unnamed: each ? c.rows - places : 0 });
}
/** The headings read from another row: the table is then another, so its columns are read again and guessed afresh. */
function useHeadings(row) {
  headingBefore = headingFor === input ? headingRow : null; headingFault = null;
  headingFor = input; headingRow = row;
  totalFor = null; withoutRows = [];
  columns = null; state.columns = null;
  spellings.reset(true);
  requestColumns();
  gateOnColumns();
}
// Another sheet of the workbook: its columns are asked for again, and guessed afresh.
function chooseSheet(name) {
  if (!isSheet(input) || !input.sheets.some((s) => s.name === name)) return;
  input.sheet = name;
  headingRow = null; totalFor = null; withoutRows = [];   // another sheet's headings, and its total, are its own
  $('chosen').querySelector('p').innerHTML = `This looks like <span class="detected">${escapeHtml(formatName(input))}</span>.`;
  columns = null; state.columns = null;
  spellings.reset(true);   // groups found in another sheet are not this one's
  requestColumns();
  gateOnColumns();
}
/** The total at the foot of the table left out, or put back: the table is read again, its columns as they are. */
let sameColumns = null;
function leaveOut(rows) {
  if (!columns || state.columnsLocked) return;
  if (totalFor !== input) totalFor = input;
  withoutRows = rows; totalKept = !rows.length;
  const was = columns;
  requestColumns(columnOptions(), columnsFrom);
  sameColumns = { id: columnsAsked, was };
}
const totalAsked = () => !!columnsStep() && !!columns?.counts?.total && !(totalFor === input && totalKept);
const columnsStep = () => (isPlain() && workflowStep?.op === 'read.columns' && columns ? workflowStep : null);
// ---- Hermes: "Number the rows" (D1, 13 November 2026) ---------------------------------------------
// A table with no column of ids or addresses is offered one press that gives each row a plain id,
// row-1, row-2… by its place in the file. It is a made column, "(row number)" in the matching (so a
// saved matching keeps it, and the command line reads it), shown last in the table as made up, with
// a button to take it away. Nothing is made from a name, and nothing unasked. Choosing a column of
// the file as the id or the address takes the numbers away: one column only can be either.
const idsBox = Object.assign(document.createElement('div'), { id: 'columns-ids', className: 'columns-ids' });
function idsUnder(on) {
  if (on === !!idsBox.parentElement) return;
  if (on) { idsBox.innerHTML = '<p id="columns-own-ask" hidden></p><button type="button" id="columns-own" hidden></button> <button type="button" id="columns-number"></button><p id="columns-no-ids"></p>'; $('step-own').prepend(idsBox); } else { idsBox.remove(); idsBox.replaceChildren(); }
  $('step-own').hidden = !$('step-own').children.length;
  methodos?.columnsChanged();
}
const rowsNumbered = () => !!columns && columns.mapping[ROW_NUMBER] === 'id' && columns.headers.includes(ROW_NUMBER);
// As many examples as the file's own columns show (three, or fewer for a short file).
const rowNumberExamples = () => Array.from({ length: Math.max(1, ...columns.headers.filter((h) => h !== ROW_NUMBER).map((h) => (columns.examples[h] || []).length)) }, (_, k) => rowNumberId(k + 1));
// In a scholar-facing workflow (`goOn`) the numbers are what the step was waiting for: the step is said done by the same
// press, unless something else on it still needs an answer.
function numberRows({ goOn = false } = {}) {
  if (!columns || rowsNumbered() || columns.headers.includes(ROW_NUMBER) || state.columnsLocked) return;
  columns.headers.push(ROW_NUMBER);
  columns.mapping[ROW_NUMBER] = 'id'; columns.reasons[ROW_NUMBER] = ROW_NUMBER_REASON; columns.examples[ROW_NUMBER] = rowNumberExamples();
  clearPreview();
  renderColumns();
  gateOnColumns();
  const done = $('methodos-done');
  // (That button is not shown while the rows need numbers: src/methodos/page.js.)
  if (goOn && canGoOn() && done && !done.disabled) done.click();
}
/** The table's own column of numbers taken as its ids, and the step gone on from, as "Number the rows and continue" does. */
function useOwnNumbers() {
  const h = ownNumbers(columns?.mapping, columns?.counts?.numbered), go = canGoOn(), i = columns?.headers.indexOf(h);
  if (h === null || h === undefined || state.columnsLocked) return;
  $(`column-${i}`).value = 'id'; chooseColumn(i, 'id'); gateOnColumns();
  const done = $('methodos-done');
  if (go && done && !done.disabled) done.click();
}
/** Whether nothing but the rows' numbers stands between the columns and the next step: no other warning, and no question about regions open. */
const canGoOn = () => !!regionStep() && !regionsAsked() && !totalAsked() && !state.columns.warnings.some((w) => w !== COLUMN_WORDS.noIds);
function removeRowNumbers() {
  if (!rowsNumbered()) return;
  columns.headers = columns.headers.filter((h) => h !== ROW_NUMBER);
  for (const o of [columns.mapping, columns.reasons, columns.examples, columns.first]) delete o[ROW_NUMBER];
  if ($('reading-sameId')?.checked && !hasIdColumn()) { $('reading-sameId').checked = false; readingMessage(READING_WORDS.sameIdNoId); }
  clearPreview();
  renderColumns();
  gateOnColumns();
}
function choiceOptions(chosen) {
  const keys = [...Object.keys(COLUMN_CHOICES).filter((k) => columns.fields[k] || k === 'note' || k === 'skip'),
    ...Object.keys(columns.fields).filter((k) => !COLUMN_CHOICES[k])];     // a field these words do not yet name
  const option = (k, words) => `<option value="${k}"${k === chosen ? ' selected' : ''}>${escapeHtml(words)}</option>`;
  // In a scholar-facing workflow the few that most tables need come first, in plain words, and the rest under "More".
  if (isPlain()) return choiceGroups(keys).map(([h, ks]) => `<optgroup label="${h}">${ks.map(([k, words]) => option(k, words)).join('')}</optgroup>`).join('');
  return keys.map((k) => option(k, COLUMN_CHOICES[k] || k)).join('');
}
function renderColumns() {
  const c = columns, geojson = input.format === 'geojson', plain = isPlain(), W = plain ? { ...COLUMN_WORDS, ...PLAIN_COLUMNS } : COLUMN_WORDS;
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
    + `<div class="columns-scroll"><table class="columns-table"><caption>${escapeHtml(W.caption(files[0]?.name || '', geojson))}</caption>`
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
  if (!columns.heading) return '';
  const W = COLUMN_WORDS, fault = headingFor === input ? headingFault : null;
  if (fault) $('columns-expert').open = true;
  return `<p class="columns-heading"><label>${escapeHtml(W.headingsField)} <input type="number" id="columns-heading-row" min="1" step="1" value="${columns.heading.row}"></label> <button type="button" id="columns-heading-read">${escapeHtml(W.headingsRead)}</button> <span class="warn" role="status">${escapeHtml(fault || '')}</span></p>`;
}
/** The row the headings were read from, where it is not simply the first, or may be another: said, with one press for each (hermes/heading-row.js). */
function headingControl() {
  const g = columns.heading, W = COLUMN_WORDS;
  if (!g || (g.row === 1 && !g.other)) return '';
  // Asked only until it is answered; the way back stays.
  const answered = headingFor === input && headingRow === g.row, asks = !answered && g.other > g.row, use = (row, words) => `<button type="button" data-heading-row="${row}">${escapeHtml(words)}</button>`;
  return `<p id="columns-headings" class="columns-offer">${escapeHtml(asks ? W.headingsSeem(g.other) : W.headingsFrom(g.row))} ${asks ? `${use(g.other, W.headingsUse(g.other))} ${use(g.row, W.headingsKeep(g.row))}` : use(g.other || 1, W.headingsUse(g.other || 1))}</p>`;
}
// In a scholar-facing workflow what is not needed to check the columns (the reading options, groups of spellings, the
// preview, saving the matching and loading one) is in a fold under them, and put back where it was outside one. The
// reading options stay in sight where one of them is a question about this file (a list whose first row may be a name).
const COLUMN_PARTS = ['reading', 'spellings', 'preview', 'preview-result'].map((id) => (id === 'preview' ? document.querySelector('#action > .previewing') : $(id)));
const columnMarks = new Map();
function columnsFold() {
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
  const s = regionStep(), cols = s && columns ? regionColumns(columns.mapping, isCountryHeading) : [];
  if (!cols.length) return null;
  const on = s.answers['has-regions'];
  return { cols, on, refused: !on && regionsRefused === methodos.id() };   // open until one is pressed
}
const regionsAsked = () => { const o = regionsOffered(); return !!o && !o.on && !o.refused; };
// Both questions, the total's and the regions', stand under the step's title, before its button: neither is needed to go on, and each says what follows if it is passed over.
const asksBox = Object.assign(document.createElement('div'), { className: 'columns-asks', innerHTML: '<div id="columns-pasted" class="columns-pasted" hidden></div><div id="columns-total" class="columns-offer" aria-live="polite" hidden></div><div id="columns-regions" class="columns-offer" aria-live="polite" hidden></div>' });
function renderColumnOffers() {
  const [list, sums, box] = asksBox.children, hint = $('columns-whg');
  if (!hint || !columns) return;
  const o = regionsOffered(), P = PLAIN_COLUMNS, step = columnsStep(), press = (act, words) => `<button type="button" data-total="${act}">${escapeHtml(words)}</button>`;
  const left = step && totalFor === input && withoutRows.length, total = step ? columns.counts?.total : null;
  const totals = [left ? `<p>${escapeHtml(P.totalGone(withoutRows.flatMap((x) => x.cells)))} ${press('back', P.totalBack)}</p>` : '',
    !total ? '' : totalAsked() ? `<p>${escapeHtml(P.total(total.cells))}</p><p>${press('out', P.totalOut)} ${press('keep', P.totalKeep)}</p>` : `<p>${escapeHtml(P.totalKept)} ${press('out', P.totalOut)}</p>`].join('');
  sums.hidden = !totals;
  if (sums.innerHTML !== totals) sums.innerHTML = totals;
  box.hidden = !o;
  const html = !o ? '' : o.refused ? `<p>${escapeHtml(P.regionsNotUsed)} <button type="button" data-regions="yes">${escapeHtml(P.regionsUse)}</button></p>` : o.on ? `<p>${escapeHtml(P.regionsOn(o.cols))} <button type="button" data-regions="no">${escapeHtml(P.regionsOff)}</button></p>`
    : `<p>${escapeHtml(P.regions(o.cols))}</p><p><button type="button" data-regions="yes">${escapeHtml(P.regionsYes)}</button> <button type="button" data-regions="no">${escapeHtml(P.regionsNo)}</button></p>`;
  if (box.innerHTML !== html) box.innerHTML = html;
  drawPasted(list, !!step);
  asksUnder(!list.hidden || !sums.hidden || !box.hidden);
  const missing = regionStep() ? whgMissing(columns.mapping) : [];
  hint.hidden = !missing.length; hint.textContent = missing.length ? P.whg(missing) : '';
}
// A list pasted here has columns its user never made ("id", "name"): its names are shown in their place, with the two things
// a list has that no name does, a number before it and a region after it, each asked about and never taken off unasked.
const pastedKept = new Set();   // what was asked of the list and answered "Keep": for this list, until another is pasted
let pastedOf = null, pastedTable = false;   // of the list chosen, { file, text, unlisted, regions, names, within }: what was pasted, how it is read (pastedFrom), and the names and regions that gives; whether its table of columns is shown
const PASTED_KEY = 'plato-tools.pasted';   // what was pasted, kept for this tab alone, so that after a reload too what was taken off can be put back
const isPasted = () => files.length === 1 && files[0].name === PASTED_FILE_NAME && !!columns && columns.headers[0] === 'id' && columns.headers[1] === 'name';
const pastedKeep = (v) => { try { if (v) sessionStorage.setItem(PASTED_KEY, JSON.stringify(v)); else sessionStorage.removeItem(PASTED_KEY); } catch { /* no storage: put back until the page is left */ } pastedNow = v; };
let pastedNow = null;
const pastedHeld = () => { if (pastedNow) return pastedNow; try { return JSON.parse(sessionStorage.getItem(PASTED_KEY)); } catch { return null; } };
/** A list pasted, or read otherwise as the user has said: made from what was pasted, never from what an answer before made of it. */
function choosePasted(text, how = {}) {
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
function asksUnder(on) {
  const title = $('workflow-title');
  if (on && title.nextElementSibling !== asksBox) title.after(asksBox);
  if (!on) asksBox.remove();
}
// Krisis: while a review is shown, the columns are read as the review was made, and cannot be chosen
// one by one; a saved matching can still be loaded, and Finish then sends it, and says it differs.
function lockColumns() {
  const reviewing = !!work && !$('review').hidden;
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
// A column of a gazetteer's ids, with a pattern suggested (or confirmed): a box to tick to make its
// web addresses with the pattern, unticked until the user confirms it.
function patternControl(h, i) {
  const c = columns, pattern = Object.hasOwn(c.patterns, h) ? c.patterns[h] : c.suggested[h]?.pattern;
  if (!pattern) return '';
  return `<label class="use-pattern"><input type="checkbox" id="column-pattern-${i}" data-pattern-column="${i}"${Object.hasOwn(c.patterns, h) ? ' checked' : ''}> ${escapeHtml(COLUMN_WORDS.usePattern)} <code>${escapeHtml(pattern)}</code></label>`;
}
// ---- Hermes: the regions a place lies in ("within" columns, and a column split into levels) -------
// A "within" column has a level beside its choice (1 the widest); a split column, its separator, its
// levels (narrowest first) and whether its first part is the place's name. Levels are positional:
// a column newly read as a region takes the next level; choosing a level another column has swaps
// the two; a column no longer a region gives its level up, and the rest close up (columns.js, within.js).
const usedLevels = () => {
  const out = [];
  for (const [h, f] of Object.entries(columns.mapping)) {
    if (f === 'within' && Object.hasOwn(columns.levels, h)) out.push(columns.levels[h]);
    else if (f === 'split' && Object.hasOwn(columns.splits, h)) out.push(...columns.splits[h].levels);
  }
  return out;
};
function extraControls(h, i) {
  const W = COLUMN_WORDS, c = columns;
  if (c.mapping[h] === 'note' && Object.hasOwn(c.dated, h) && !Object.values(c.mapping).some((f) => ['date', 'start', 'end'].includes(f))) {
    return `<small class="column-hint" data-hint="date">${escapeHtml(W.datesLook)} <button type="button" data-date-column="${i}" aria-label="${escapeHtml(W.datesUseLabel(h))}">${escapeHtml(W.datesUse)}</button></small>`;
  }
  if (c.mapping[h] === 'note' && c.renamed.includes(h)) {
    return `<small class="column-hint" data-hint="names">${escapeHtml(W.namesLook)} <button type="button" data-names-column="${i}" aria-label="${escapeHtml(W.namesUseLabel(h))}">${escapeHtml(W.namesUse)}</button></small>`;
  }
  if (c.mapping[h] === 'within' && Object.hasOwn(c.levels, h)) {
    const options = levelChoices(c.levels[h], usedLevels()).map((l) => `<option value="${l}"${l === c.levels[h] ? ' selected' : ''}>${l}</option>`).join('');
    // A column headed as a country is also the lookup's country hint (hermes/columns.js isCountryHeading), said beside it.
    const hint = isCountryHeading(h) ? `<small class="column-hint" data-hint="country">${escapeHtml(COUNTRY_HINT)}</small>` : '';
    // One region has nothing to be put in order with.
    if (isPlain() && Object.values(c.mapping).filter((f) => f === 'within' || f === 'split').length < 2) return hint;
    return hint + ` <label class="column-level" data-tip="${escapeHtml(W.levelTip)}">${escapeHtml(W.level)} <select id="column-level-${i}" data-level-column="${i}" aria-label="${escapeHtml(W.levelLabel(h))}">${options}</select></label>`;
  }
  if (c.mapping[h] === 'split' && Object.hasOwn(c.splits, h)) {
    const sp = c.splits[h];
    return `<span class="column-split" data-tip="${escapeHtml(W.splitTip)}">`
      + `<label>${escapeHtml(W.splitOn)} <input type="text" id="column-split-sep-${i}" data-split-column="${i}" data-split="separator" value="${escapeHtml(sp.separator)}" size="4" spellcheck="false" autocomplete="off" aria-label="${escapeHtml(W.splitOnLabel(h))}"></label> `
      + `<label>${escapeHtml(W.splitLevels)} <input type="text" id="column-split-levels-${i}" data-split-column="${i}" data-split="levels" value="${escapeHtml(sp.levels.join(', '))}" size="8" spellcheck="false" autocomplete="off" aria-label="${escapeHtml(W.splitLevelsLabel(h))}"></label> `
      + `<label><input type="checkbox" id="column-split-name-${i}" data-split-column="${i}" data-split="firstIsName"${sp.firstIsName ? ' checked' : ''}> ${escapeHtml(W.splitName)}</label></span>`;
  }
  return '';
}
function refreshExtras() {
  columns.headers.forEach((h, i) => { const el = $(`column-extra-${i}`); if (el) el.innerHTML = extraControls(h, i); });
  lockColumns();
}
// The parts of a column's examples, at most: the levels a split is first given, numbered widest (the last part) first.
function splitDefault(h) {
  const separator = ', ';
  const most = Math.max(1, ...(columns.examples[h] || []).map((v) => v.split(separator.trim()).filter((x) => x.trim()).length));
  return { separator, levels: Array.from({ length: most }, (_, k) => most - k), firstIsName: false };
}
// The "within" columns renumbered 1 to n in their order, once one has gone (with no split, whose levels are typed).
function closeUpLevels() {
  if (Object.values(columns.mapping).includes('split')) return;
  const within = columns.headers.filter((h) => columns.mapping[h] === 'within' && Object.hasOwn(columns.levels, h)).sort((a, b) => columns.levels[a] - columns.levels[b]);
  within.forEach((h, k) => { columns.levels[h] = k + 1; });
}
function chooseLevel(i, level) {
  const h = columns.headers[i], was = columns.levels[h];
  const other = columns.headers.find((o) => o !== h && columns.mapping[o] === 'within' && columns.levels[o] === level);
  columns.levels[h] = level;
  columns.reasons[h] = COLUMN_WORDS.youChose;
  if (other !== undefined) {
    columns.levels[other] = was;
    columns.reasons[h] = COLUMN_WORDS.levelSwapped(other, level);
    const j = columns.headers.indexOf(other);
    columns.reasons[other] = COLUMN_WORDS.levelSwapped(h, was);
    $(`column-why-${j}`).textContent = columns.reasons[other];
  }
  $(`column-why-${i}`).textContent = columns.reasons[h];
  refreshExtras();
  renderColumnWarnings();
}
function chooseSplit(i, what, el) {
  const W = COLUMN_WORDS, h = columns.headers[i], sp = columns.splits[h];
  if (what === 'firstIsName') sp.firstIsName = el.checked;
  else if (what === 'separator') {
    if (el.value === '') { $(`column-why-${i}`).textContent = W.splitSeparatorEmpty; el.value = sp.separator; return; }
    sp.separator = el.value;
  } else {
    const ls = el.value.split(/[\s,;]+/).filter(Boolean).map(Number);
    if (!ls.length || !ls.every((l) => Number.isInteger(l) && l >= 1) || new Set(ls).size !== ls.length) { $(`column-why-${i}`).textContent = W.splitLevelsBad; el.value = sp.levels.join(', '); return; }
    sp.levels = ls;
  }
  columns.reasons[h] = W.youChose;
  $(`column-why-${i}`).textContent = W.youChose;
  renderColumnWarnings();
}
function renderColumnWarnings() {
  const warnings = columnWarnings(columns.mapping, columns.gazetteer, columns.suggested, columns.patterns, columns.levels, columns.splits);
  // Coordinates the table seems to have, kept as notes because they could not be read: said, unless something else gives the location.
  const read = Object.values(columns.mapping), locates = ['wkt', 'geometry', 'gridref'].some((f) => read.includes(f)) || (read.includes('latitude') && read.includes('longitude'));
  const kept = Object.entries(columns.demoted).filter(([h]) => columns.mapping[h] === 'note');
  if (!locates && kept.length) warnings.push(COLUMN_WORDS.coordinatesKept(Object.fromEntries(kept)));
  // A column chosen as a latitude or longitude, none of whose examples is one: every location would be lost, which is said here, where it can be put right.
  for (const h of columns.headers) if (noDegrees(columns.examples[h] || [], columns.mapping[h])) warnings.push(COLUMN_WORDS.noDegrees(h, columns.mapping[h], columns.examples[h][0]));
  // No ids: in place of the warning's sentence, what it means and the one press that puts it right.
  const W = COLUMN_WORDS, plain = isPlain(), P = PLAIN_COLUMNS;
  if (state.columns) state.columns.warnings = warnings;
  else state.columns = { warnings };
  // (In a scholar-facing workflow that press is the step's one button, under its title, and goes on by itself: #columns-ids.)
  const noIds = warnings.includes(W.noIds) && !columns.headers.includes(ROW_NUMBER), under = plain && workflowStep?.op === 'read.columns' && noIds;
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
    const own = ownNumbers(columns.mapping, columns.counts?.numbered), ask = $('columns-own-ask'), use = $('columns-own'), said = own === null ? P.noIds : P.ownNumbersNote;
    ask.hidden = use.hidden = own === null; use.disabled = !!state.columnsLocked;
    if (own !== null && ask.textContent !== P.ownNumbers(own)) { ask.textContent = P.ownNumbers(own); use.textContent = P.useOwn; }
    if ($('columns-no-ids').textContent !== said) $('columns-no-ids').textContent = said;
    const go = canGoOn(), words = own !== null ? P.numberInstead : go ? P.numberAndGo : P.number;
    if (number().textContent !== words) number().textContent = words;
    number().toggleAttribute('data-go-on', go);
  }
  if (number()) number().disabled = !!state.columnsLocked;
  renderColumnOffers();
  state.columns = { headers: [...columns.headers], mapping: Object.assign(Object.create(null), columns.mapping), reasons: Object.assign(Object.create(null), columns.reasons), examples: columns.examples, warnings, messages: [...columns.messages],
    patterns: Object.assign(Object.create(null), columns.patterns), suggested: Object.assign(Object.create(null), columns.suggested),
    levels: Object.assign(Object.create(null), columns.levels), splits: JSON.parse(JSON.stringify(columns.splits)) };
}
// A choice for one column. A field one column only can be (the name, the id…) is taken from the
// column that had it, which is then kept as a note, and says why.
function chooseColumn(i, field) {
  const W = COLUMN_WORDS, h = columns.headers[i];
  // A column of the file's own as the id or the address: the rows' numbers go (the made column is last, so `i` stands).
  if ((field === 'id' || field === 'address') && h !== ROW_NUMBER && rowsNumbered()) { removeRowNumbers(); $(`column-${i}`).value = field; }
  if (columns.fields[field]?.single) {
    columns.headers.forEach((other, j) => {
      if (j === i || columns.mapping[other] !== field) return;
      columns.mapping[other] = 'note'; columns.reasons[other] = W.movedTo(COLUMN_CHOICES[field] || field, h);
      $(`column-${j}`).value = 'note'; $(`column-why-${j}`).textContent = columns.reasons[other];
      dropPattern(other, j);
    });
  }
  const before = columns.mapping[h];
  columns.mapping[h] = field; columns.reasons[h] = [W.youChose, field === 'latitude' || field === 'longitude' ? commaWords(columns.examples[h] || []) : ''].filter(Boolean).join('; ');
  clearPreview();
  $(`column-why-${i}`).textContent = columns.reasons[h];
  // A region takes the next level; one no longer a region gives its level up. A split starts from its examples.
  if (field !== 'within' && Object.hasOwn(columns.levels, h)) { delete columns.levels[h]; closeUpLevels(); }
  if (field !== 'split') delete columns.splits[h];
  if (field === 'within' && before !== 'within') columns.levels[h] = Math.max(0, ...usedLevels()) + 1;
  if (field === 'split' && before !== 'split') columns.splits[h] = splitDefault(h);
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
  delete columns.patterns[h];
  const box = $(`column-pattern-${i}`); if (box) box.checked = false;
}
// The box beside a suggested pattern: ticked, the column is the place's web address, made with it;
// unticked, the column goes back to what it was first read as (an address column without the pattern).
function choosePattern(i, on) {
  const h = columns.headers[i], pattern = Object.hasOwn(columns.patterns, h) ? columns.patterns[h] : columns.suggested[h]?.pattern;
  if (on && pattern) {
    $(`column-${i}`).value = 'address';
    chooseColumn(i, 'address');
    columns.patterns[h] = pattern;
  } else {
    const back = columns.first[h] === 'address' ? 'address' : 'note';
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
  const saved = mappingToSave(columns.mapping, columns.patterns, columns.levels, columns.splits);
  const mapped = columns.headers.map((h) => `${JSON.stringify(h)}: ${JSON.stringify(saved[h])}`);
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
  } else if (total === 'out') leaveOut([...(totalFor === input ? withoutRows : []), columns.counts.total]);
  else if (total === 'back') leaveOut([]);
  else if (total === 'keep') { if (totalFor !== input) { totalFor = input; withoutRows = []; } totalKept = true; renderColumnWarnings(); }
});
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

// ---- Hermes: Reading options --------------------------------------------------------------------
// One fieldset, shown only for a format that has reading options: a TEI edition (its list of places,
// and a pattern for each prefix of its keys) or a table of places (rows with the same id as one
// place). Every control is off until chosen. The options that convert the editors' words (TEI header
// places and commentary places, marked plato:Editorial) are shown only while tei.js's EDITORIAL_IRI
// is set, as it is: the worker says so, when it is ready.
// A hint for an option, if one is ever added, is a data-tip (src/lib/tooltip.js), never a title
// attribute; for now the report says what each does.
let readingCaps = { editorial: false }, teiKeys = null;
const hasIdColumn = () => !!columns && Object.values(columns.mapping).includes('id');
// Hermes: "Group similar spellings…", below the Reading options for a table of places. Only the
// groups ticked are sent with a run or a preview; any change to them clears the preview.
const spellings = spellingsPanel({ box: $('spellings'), ask: (m) => worker.postMessage({ ...m, files, ...sheetOption(), ...firstRowOption() }), changed: () => clearPreview(), publish: (s) => { state.spellings = s; } });
function renderReading() {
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
function requestTeiKeys() {
  const id = ++columnsAsked;             // the same count as the columns': a later choice makes it stale
  worker.postMessage({ cmd: 'tei-keys', id, files });
}
function onTeiKeys(d) {
  if (d.id !== columnsAsked || input?.format !== 'tei') return;   // an answer about a file no longer chosen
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
function readingOptions() {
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
function readingProblem() {
  if (isTable(input) && $('reading-sameId')?.checked && !hasIdColumn()) return READING_WORDS.sameIdNoId;
  if (isTable(input) && spellings.problem()) return spellings.problem();
  if (input?.format === 'tei') for (const [prefix, pattern] of Object.entries(keyPatterns())) if (!pattern) return READING_WORDS.keyEmpty(prefix);
  return null;
}
function readingMessage(text) {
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
$('reading').addEventListener('change', (e) => {
  clearPreview();
  if (e.target.id === 'reading-sameId' && e.target.checked && !hasIdColumn()) { e.target.checked = false; readingMessage(READING_WORDS.sameIdNoId); return; }
  // The first row a place, or a heading: the columns are another table's, so they are read again, and guessed afresh.
  if (e.target.id === 'reading-firstRowIsPlace') { firstRowOption(); firstRowOn = e.target.checked; columns = null; state.columns = null; spellings.reset(true); requestColumns(); gateOnColumns(); readingState(); return; }
  readingMessage('');
});
$('reading').addEventListener('input', () => { clearPreview(); readingState(); });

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
  if (isTable(input)) return !!columns;
  if (input.format === 'tei') return teiKeys !== null;
  return true;
}
function gatePreview() {
  const b = $('preview');
  b.textContent = PREVIEW_WORDS.button(PREVIEW_N);
  b.setAttribute('data-tip', PREVIEW_WORDS.tip);
  b.closest('.previewing').hidden = !previewable();
  b.disabled = busy || noStorage || !!looking || !!state.previewPending || !previewReady();   // Krisis: nor while a lookup runs
  state.previewReady = !b.disabled;
}
function clearPreview() {
  previewAsked++;
  state.previewPending = false; state.preview = null;
  const box = $('preview-result'); box.hidden = true; box.innerHTML = '';
  gatePreview();
}
function startPreview() {
  if (busy || looking || state.previewPending || !previewReady()) return;
  const refused = readingProblem();
  if (refused) { readingMessage(refused); return; }
  clearPreview();
  const id = previewAsked;
  state.previewPending = true;
  const box = $('preview-result'); box.hidden = false; box.innerHTML = `<p>${escapeHtml(PREVIEW_WORDS.pending)}</p>`;
  gatePreview();
  const base = $('base').value.trim() || undefined;
  worker.postMessage({ cmd: 'preview', id, files, limit: PREVIEW_N,
    options: { base, ...(isTable(input) && columns ? { columns: columnOptions() } : {}), ...sheetOption(), ...readingOptions(), ...(isTable(input) ? spellings.options() : {}) } });
}
function onPreview(d) {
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
$('preview').onclick = startPreview;
$('base').addEventListener('input', clearPreview);

function escapeHtml(s) { return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]); }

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
// ---- The kept file (src/lib/kept-file.js; Stephen, 12 October 2026) --------------------------------
// While "Keep my working data" is on, the latest file (or files) the user chose here, dropped, picked or
// pasted (or saved in Chora), is kept in this browser until they forget it, clear the workflow's files,
// turn the setting off, or choose another. Kept by the user's own choices only (keepChoice), never by a
// file the page or a workflow chose for them; and not while a workflow is followed, which keeps its own
// copy and hands it here when it is let go (letGo), so that there is one copy at a time. On a new visit
// or a reload it is offered, above the drop zone ("Kept from last time: … Use it / Forget it"), never
// chosen silently.
const kept = keptFileStore({ keep: () => permissions.keepWorkingData() });
let shownOffer = null;   // the kept file as the offer shows it
/** Show the kept file's line: `what` is { offer: about } (the offer), { said: words } (a warning), or null (hidden). */
function keptOffer(what) {
  const p = $('kept-file');
  p.hidden = !what;
  p.classList.toggle('warn', !!what?.said);
  p.querySelector('.kept-what').textContent = what?.offer ? `Kept from last time: ${keptLine(what.offer)}.` : what?.said || '';
  for (const b of p.querySelectorAll('button')) b.hidden = !what?.offer;
  shownOffer = what?.offer || null;
  state.keptOffer = what?.offer ? what.offer.files.map((f) => f.name) : null;
}
let latestChoice = 0;
/**
 * The user chose `list` (dropped, picked, pasted, or "Use it"): kept in place of what was, where working
 * data is kept; a file that cannot be kept is said. While a workflow is followed, nothing is written here
 * (the workflow keeps its own copy) and an earlier choice goes, as it is no longer the latest; `force`
 * is the workflow handing its file over when it is let go. A result for a choice no longer the latest
 * is not said. The promise settles with the result.
 */
async function keepChoice(list, { force = false } = {}) {
  list = [...list];
  if (!list.length || !permissions.keepWorkingData()) return null;
  const mine = ++latestChoice;
  // In a workflow: an earlier choice goes; but the kept file itself, chosen again ("Use it"), is not
  // taken from under the workflow while it reads it (both copies stay, until either is let go).
  if (!force && methodos.following()) { if (!list.every((f) => kept.isKept(f))) await kept.forget(); return 'workflow'; }
  const r = await kept.keep(list);
  if (mine !== latestChoice) return r;
  state.kept = r;
  if (r === 'short' || r === 'failed') keptOffer({ said: `${list.map((f) => f.name).join(', ')} could not be kept in this browser (${r === 'short' ? 'it has not room enough' : 'it would not keep it'}): after a reload, choose ${list.length === 1 ? 'it' : 'them'} again.` });
  else if (r === 'kept' && $('kept-file').classList.contains('warn')) keptOffer(null);
  return r;
}
/** As the page starts: the kept file offered, unless a workflow taken up chooses its own file, or a file is chosen meanwhile. */
async function keptAtStart() {
  if (!permissions.keepWorkingData()) { kept.forget(); return; }   // nothing is kept (a keep left in flight goes too), and nothing offered
  if (await whenReady === false) return;
  await methodos.takenUp();                     // a workflow taken up chooses its own file first
  if (files.length) return;
  const about = await kept.about();
  if (!about || files.length || !permissions.keepWorkingData()) return;
  keptOffer({ offer: about });
}
$('kept-use').onclick = async () => {
  const list = await kept.files();
  // Another tab changed it since the offer was drawn: the offer is drawn again, and nothing is chosen.
  if (!list || !sameAbout(list.about, shownOffer)) { keptOffer(list ? { offer: list.about } : null); return; }
  const dt = new DataTransfer(); for (const f of list) dt.items.add(f); $('picker').files = dt.files;
  choose(list); keepChoice(list);   // as if just dropped
};
$('kept-forget').onclick = async () => {
  await kept.forget();
  $('files-h').focus({ preventScroll: true });
};
// Forgotten or replaced, here (the Permissions panel) or in another tab: the offer is drawn again as it stands.
keptChanged(() => { if (!$('kept-file').hidden && !$('kept-file').classList.contains('warn')) kept.about().then((a) => { if (!files.length) keptOffer(a ? { offer: a } : null); }); });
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
$('check').onclick = () => start('check');
$('datacube').onclick = () => start('datacube');   // Arithmos: the Data Cube's constraints and the figures' checks (src/engine/cubecheck.js)
$('convert').onclick = () => start('convert');
// Comparing asks for one more file, the earlier version, and starts once it is chosen.
$('compare').onclick = () => $('earlier').click();
// Checking with candidate sets asks for them, and starts once they are chosen.
$('check-candidates').onclick = () => $('candidate-sets').click();
$('candidate-sets').onchange = (e) => { const sets = [...e.target.files]; e.target.value = ''; if (sets.length) start('check', sets); };
$('earlier').onchange = (e) => { const earlier = [...e.target.files]; e.target.value = ''; if (earlier.length) start('compare', earlier); };
// Revising asks for one more file, the previous release, and starts once it is chosen; the retractions it writes are
// in the reviewer's name (Krisis's, remembered in this browser), so a name is asked for first.
const REVISE_NAME = "Revising withdraws what the new version deleted or changed, in your name as reviewer: give your name under Krisis's review (\"Your name\", kept in this browser), then revise.";
$('revise').onclick = () => { if (!reviewer()) return refuse(REVISE_NAME); const problem = reviewerProblem(); if (problem) return refuse(problem); $('earlier-revise').click(); };
$('earlier-revise').onchange = (e) => { const earlier = [...e.target.files]; e.target.value = ''; if (earlier.length) start('revise', earlier); };
$('publish').onclick = () => start('publish');
// Cancel ends the worker, which stops its run at once, even in a long SQLite step, where a stop between
// records (run()'s options.signal, which Methodos's adapters pass on) would wait for the step to end: a
// worker busy in a run takes no message until it yields. Methodos is told the step was cancelled. The new
// worker removes the half-written output, and waits for the ended worker's working files to be free,
// before it says it is ready, when the buttons come back: a run begun sooner was refused those files.
$('cancel').onclick = () => { worker.terminate(); busy = true; if (runOp) { methodos.ended({ op: runOp, cancelled: true }); runOp = null; } $('progress').hidden = true; clearPreview(); buttons(true); Object.assign(state, { phase: 'cancelled' }); startWorker({ clear: true });
  // Krisis: an answer about the columns still being worked out went with the worker: it is asked for again, as it was
  // (for a resumed review, by the matching the review was made with), or Match and Finish would wait for it for ever.
  if (columnsPending()) { const forReview = reviewColumnsAsked === columnsAsked; requestColumns(columnsSaved, columnsFrom); if (forReview) reviewColumnsAsked = columnsAsked; } };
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

// ---- The tools, chosen first or not at all -------------------------------------------------------
// The data can be chosen first, and step 2 then offers everything that can be done with it, Chora's
// map included; or a tool's card can be chosen, before the data or after, and step 2 is narrowed to
// what that tool does (each part of step 2 names, in data-tools, the tools it is for). The choice is
// kept in the address as #tool=<key>, replaced rather than added to the history, so that a reload or
// a link keeps it. The keys are not the ids of step 2's buttons (#check would scroll to the button,
// not choose the tool). Hermes, the readers, narrows nothing: its card goes to the drop zone. Chora's
// card is a link to #chora, which opens it here, with the files chosen (openChora, below).
const GUIDE = 'https://plato.pelagios.org/guide/tools.html';
const TOOLS = {
  check: { name: 'Elenchos', what: 'the check', heading: 'Check it', guide: ['checking', 'What it checks'] },
  convert: { name: 'Metaphrasis', what: 'conversion', heading: 'Convert it', guide: ['converting', 'What each format keeps'] },
  figures: { name: 'Arithmos', what: 'statistical figures, converted to N-Triples with the RDF Data Cube option (ticked, under Options), and the Data Cube checked', heading: 'Convert its figures to RDF Data Cube, or check its Data Cube', guide: ['converting', 'Converting, in the guide'] },
  versions: { name: 'Mneme', what: 'the version check, and revising a new version against the earlier one: choose the new version here, and you will be asked for the earlier one', heading: 'Compare it with the earlier version, or revise it against the earlier one', guide: ['comparing-two-versions', 'What it reports'] },
  publish: { name: 'Agora', what: 'publishing', heading: 'Prepare it for publishing', guide: ['publishing-your-dataset', 'What publishing takes'] },
  match: { name: 'Krisis', what: 'match review', heading: 'Match it with another dataset', guide: ['match-review', 'How to review matches'] },
};
const EVERY_ACTION = $('action-what').textContent;
// A workflow's steps whose action is the lookup's panel (#lookup, among Krisis's parts of step 2), and step 2's heading
// at each: the step's own action is then what the centre shows, the panel open (onStep) and not called optional, and
// the buttons that match with another dataset, which are not the step's, hidden.
const LOOKUP_STEPS = { lookup: 'Look its places up in a gazetteer', 'lookup.levels': 'Identify the regions its places are in' };
let tool = null;
// Hermes chosen: it narrows nothing, and is not kept in the address, but its card is marked and #for-tool
// says what it reads, until another card or a file's action is chosen.
let hermesChosen = false;
const HERMES = 'For <strong>Read my table</strong> <span class="greek-name">Hermes</span>, the readers: your file is read when you drop it, whether annotations from Recogito, a TEI edition, a CSV file or workbook, or GeoJSON. Then choose what to do with it.';
let workflowStep = null;   // the step of a Methodos workflow the user is at, if they follow one: { id, n, title, tool, text, link, op }
// The result of the run that did an earlier step, once the workflow has gone on (workflowMode): `lingering`
// while it is still shown, labelled as that step's, until the user first acts on the new step; then `parked`,
// put away and summed up in its step's row of the tracker. Each { step, words, label }.
let lingering = null, parked = null;
// The fragment holds the tool chosen (#tool=<key>), or, while Chora is shown, #chora.
const hashParam = (name) => { try { return new URLSearchParams(location.hash.replace(/^#/, '')).get(name); } catch { return null; } };
const toolFromHash = () => { const k = hashParam('tool'); return k && /^[a-z]+$/.test(k) && TOOLS[k] ? k : null; };
const reduceMotion = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
/** Whether the workflow followed is a scholar-facing one, said in plain words (a recipe's `plain`: src/methodos/page.js sets the tracker's data-plain). */
const isPlain = () => document.body.dataset.plain !== undefined;
// What step 2 holds besides a workflow step's own action, by a key: in a scholar-facing workflow each is put into the fold
// "More options (for experts)" (#expert) unless it is the step's own, and put back where it was when the workflow is left.
const EXPERT_PARTS = {
  main: '#action > .actions[data-tools="check convert figures"]', cubing: '#action > .actions.cubing', candidates: '#action > .actions.candidates', versions: '#action > .actions.versions',
  publishing: '#action > .actions.publishing', matching: '#action > .actions.matching', mapping: '#action > .actions.mapping', lookup: '#lookup', options: '#options',
};
const expertNodes = Object.fromEntries(Object.entries(EXPERT_PARTS).map(([k, sel]) => [k, document.querySelector(sel)]));
const movedMarks = new Map();
/** `node` put into `into` (a fold, the place under the step's title), or, with none, back where it was. */
function put(node, into = null) {
  const mark = movedMarks.get(node);
  if (into) { if (!mark) { const m = document.createComment('moved'); node.before(m); movedMarks.set(node, m); } if (node.parentElement !== into) into.append(node); }
  else if (mark) { mark.replaceWith(node); movedMarks.delete(node); }
}
// The parts of the box of step 2 that are one step's own in a scholar-facing workflow, by the keys of plain-flow.js (SHOWS): hidden at every other step.
const STEP_PARTS = { columns: ['#columns'], reading: ['#reading'], spellings: ['#spellings'], preview: ['#action > .previewing', '#preview-result'] };
const stepNodes = Object.entries(STEP_PARTS).map(([k, sels]) => [k, sels.map((x) => document.querySelector(x))]);
const LOOKUP_GO = ['lookup-allow-card', 'regions-offer', 'regions-go', 'regions-open', 'lookup-permission', 'lookup-go', 'lookup-progress'];   // what a lookup is run with, put under the step's title
// The folds within a step's own panel, in a scholar-facing workflow: in the lookup, the service, the other names and spellings, the language, the
// filters and the queries exactly as sent (which places, and the button, are the choices left); at the review's end, the two ways of treating a
// changed decision and the candidate set (which the save makes for itself where the workflow needs it: finishReview). Each part is put into its
// fold, closed, and put back where it was when the workflow is left.
const INNER_FOLDS = [
  { box: 'lookup-expert', body: 'lookup-expert-body', summary: LOOKUP_EXPERT_SUMMARY, note: LOOKUP_EXPERT_NOTE, parts: ['#lookup .lookup-service', '#lookup-advanced', '#lookup-which'] },
  { box: 'finish-expert', body: 'finish-expert-body', summary: FINISH_EXPERT_SUMMARY, note: FINISH_EXPERT_NOTE, parts: ['#save-review', '#save-review-note', '.review-end .draft-answers', '.review-end .candidate-export'] },
].map((f) => ({ ...f, nodes: f.parts.map((sel) => document.querySelector(sel)) }));
const innerMarks = new Map();
// The page's own words for what a scholar-facing workflow says in plain ones (index.html, data-plain-words; the list beside "Prepare").
$('lookup-variants-text').textContent = VW.option;
const OWN_WORDS = new Map([...document.querySelectorAll('[data-plain-words]')].map((e) => [e, e.textContent]));
const OWN_PARTS = new Map([...document.querySelectorAll('#part option')].map((o) => [o, o.textContent]));
let plainShown = false;
/** Whether a part of a fold is folded now: which places are looked up is a choice only once some have been. */
const foldsNow = (node) => !(node.id === 'lookup-which' && reviewWork()?.lookups?.length && !hasRegions());
function foldParts(plain) {
  for (const f of INNER_FOLDS) {
    const box = $(f.box), body = $(f.body);
    for (const node of f.nodes) {
      const fold = plain && foldsNow(node);
      if (fold && node.parentElement !== body) { const mark = document.createComment('expert'); node.before(mark); innerMarks.set(node, mark); body.append(node); }
      if (!fold && node.parentElement === body) { innerMarks.get(node).replaceWith(node); innerMarks.delete(node); }
    }
    box.hidden = !plain;
    if (!plain) box.open = false;
    box.querySelector('summary').textContent = f.summary; box.querySelector('.expert-note').textContent = f.note;
  }
}
/** The lookup's and the review's own parts in plain words, their expert's choices folded (a scholar-facing workflow), or as they are (outside one). */
function plainWords(plain) {
  foldParts(plain);
  for (const [e, own] of OWN_WORDS) e.textContent = plain ? (PLAIN_PANEL[e.dataset.plainWords] ?? PLAIN_FINISH[e.dataset.plainWords] ?? PLAIN_SUGGESTIONS[e.dataset.plainWords]) : own;
  $('convert').textContent = plain && methodos?.targetAt?.()?.choices?.length ? 'Download' : 'Convert';
  for (const [o, own] of OWN_PARTS) o.textContent = plain ? PLAIN_PARTS[o.value] : own;
  finishWords(plain);
  // The preview puts the queries exactly as sent where they belong (the fold, or under its own words), and a review open says what saving cites in the
  // words of the page as it now is: both drawn again when that changes (once the page's own script has run to its end: this is first called before it has).
  if (plain !== plainShown) { plainShown = plain; queueMicrotask(() => { scopeUi?.show(); tokenHelp(); fillChoices(); if (columns && isTable(input)) { renderColumns(); sayChosen(); } else columnsFold(); refreshPreview(); if (work) $('finish-cites').textContent = (plain ? plainCites : LW.cites)(citedSources()); regionIdentityWords(); if (!$('regions').hidden) drawRegions(); wikidata.refresh(); redrawReview(); }); }
}
/**
 * In a scholar-facing workflow, step 2 shows what is the step's own and nothing else, by the list in plain-flow.js (shows):
 * the columns at the first step alone, the token and the places at the lookup; what runs the step is under its title (#step-own).
 * The rest (Check and Convert, which run by themselves, the Data Cube, candidate sets, the version check and revision,
 * publishing, matching with another dataset, the options, the map's link) is in one fold, closed, "More options (for
 * experts)". Outside such a workflow every part is where it was.
 */
function expertFold() {
  const plain = isPlain(), op = workflowStep?.op || '', body = $('expert-body'), box = $('expert'), mine = shows(op), under = $('step-own');
  const writing = plain && op === 'convert' && !!methodos?.targetAt?.()?.choices?.length, asks = plain && LOOKUP_STEPS[op];
  // Under the title: the format and Download, at the step that writes the result; Prepare, at a publishing step; Send, and what is said of it, at a lookup.
  const own = { main: writing, publishing: mine.includes('publishing'), lookup: mine.includes('lookup') || mine.includes('token'), options: mine.includes('options') || mine.includes('base') };
  for (const [key, node] of Object.entries(expertNodes)) {
    if (!node) continue;
    put(node, !plain ? null : !own[key] ? body : key === 'main' || key === 'publishing' ? under : null);
  }
  for (const id of LOOKUP_GO) put($(id), asks ? under : null);
  $('lookup').classList.toggle('token-only', plain && op === 'lookup.levels');
  for (const [key, nodes] of stepNodes) for (const n of nodes) n?.classList.toggle('off-step', plain && !mine.includes(key));
  // Nothing of the box is the step's own: what is left of it is the fold.
  $('action').classList.toggle('only-more', plain && !mine.length);
  under.hidden = !under.children.length;
  // Everything put in the fold is there to be used, whatever tool the step has (chooseTool shows the parts of one tool alone).
  if (plain) for (const n of [...body.children, ...body.querySelectorAll('[data-tools]')]) n.hidden = false;
  box.hidden = !plain || !body.children.length;
  if (!plain) box.open = false;
  box.querySelector('summary').textContent = EXPERT_SUMMARY; box.querySelector('.expert-note').textContent = EXPERT_NOTE;
  plainWords(plain);
  if (!plain || op !== 'read.columns' || !columns) { idsUnder(false); asksUnder(false); $('columns').classList.remove('is-pasted'); }
  if (columns && $('columns-warnings')) renderColumnWarnings();   // what is said of the columns follows the step, and the answer on regions
  // The step is said in the centre's title: step 2's own heading ("Check it, convert it, …") is for the tools used on their own.
  $('action-h').hidden = plain;
  methodos?.onePrimary?.();
}
function chooseTool(key) {
  const was = tool;
  tool = TOOLS[key] ? key : null;
  hermesChosen = key === 'read';
  if (was === 'figures' && tool !== 'figures') leaveFigures();
  // Arithmos with a file that is already N-Triples: there is nothing to convert it to that carries the
  // Data Cube, so the step offers the check instead, and says why; and "Check the Data Cube" (shown for Arithmos
  // anyway, and marked cube-check so that it is shown here, where the other parts are for Elenchos's check).
  const asCheck = tool === 'figures' && input?.format === 'ntriples';
  const shownFor = asCheck ? 'check' : tool;
  for (const el of document.querySelectorAll('#action [data-tools]')) {
    const for_ = el.dataset.tools.split(' ');
    el.hidden = !!tool && !for_.includes(shownFor) && !(asCheck && for_.includes('cube-check'));
  }
  const looksUp = (tool === 'match' && LOOKUP_STEPS[workflowStep?.op]) || null;
  if (looksUp) document.querySelector('#action .actions.matching').hidden = true;
  $('lookup-optional').hidden = !!looksUp;
  // Convert stands alone when Check is not shown, and is then the step's main button.
  $('convert').classList.toggle('primary', shownFor === 'convert' || shownFor === 'figures');
  $('action-what').textContent = asCheck ? 'Check it: it is already N-Triples' : looksUp || (tool ? TOOLS[tool].heading : EVERY_ACTION);
  $('action').classList.toggle('narrowed', !!tool);
  for (const a of document.querySelectorAll('#toolbox .tool-link[data-tool]')) {
    if (a.dataset.tool === (hermesChosen ? 'read' : tool)) a.setAttribute('aria-current', 'true'); else a.removeAttribute('aria-current');
  }
  const note = $('for-tool');
  note.hidden = !tool && !hermesChosen && !(workflowStep && (workflowStep.text || workflowStep.link));
  note.textContent = '';
  if (workflowStep?.text || workflowStep?.link) {   // a Methodos workflow's step, said first (src/methodos/page.js)
    const w = document.createElement('span');
    w.className = 'workflow-step'; w.textContent = workflowStep.text;
    if (workflowStep.link) {
      // The step's link ("Open Chora"), with its full stop: hidden while what it opens is shown (styles.css).
      const a = document.createElement('a'); a.href = workflowStep.link.href; a.textContent = workflowStep.link.words;
      const s = document.createElement('span'); s.className = 'step-link'; s.append(a, '.');
      w.append(' ', s);
    }
    note.append(w, ' ');
  }
  if (tool && isPlain()) {
    // A scholar-facing workflow: the step is said in its title; here only where the guide explains it. No tool is named (Stephen, 22 December 2026).
    const [anchor, words] = TOOLS[tool].guide;
    // (No help is offered under a step that runs by itself: there is nothing to do there to be helped with.)
    if (!runsItself($('methodos-tracker').dataset.recipe, workflowStep?.id)) note.insertAdjacentHTML('beforeend', `<a href="${GUIDE}#${anchor}">${words}</a>`);
    note.hidden = !note.textContent.trim();
  } else if (tool) {
    const [anchor, words] = TOOLS[tool].guide, name = TOOLS[tool].name;
    note.insertAdjacentHTML('beforeend', `For <strong>${escapeHtml(PLAIN_TOOLS[name])}</strong> <span class="greek-name">${name}</span>, ${escapeHtml(TOOLS[tool].what)}. <a href="${GUIDE}#${anchor}">${words}</a>. `);
    const all = document.createElement('button');
    all.type = 'button'; all.className = 'link'; all.id = 'every-action'; all.textContent = 'Show every action';
    all.onclick = () => { chooseTool(null); setHash(null); focusStep1(); };
    note.appendChild(all);
    if (tool === 'figures' && !asCheck) presetFigures();
  }
  expertFold();
  if (hermesChosen) note.insertAdjacentHTML('beforeend', HERMES);
  // In a workflow #for-tool sits under the step's title (workflowMode): the two shown or hidden together.
  if (note.parentElement === $('workflow-head')) $('workflow-head').hidden = $('workflow-title').hidden && note.hidden && !isPlain();
  Object.assign(state, { tool });
}
// Arithmos: Convert to N-Triples, with the Data Cube option (in Options) ticked. Applied again when a
// file is detected, since the list of formats to convert to is made then. Leaving Arithmos for another
// tool, or for every action, undoes both: the format chosen before it (or the first offered) comes
// back, and the Data Cube option is cleared, so that a later conversion adds no Data Cube unasked.
let beforeFigures = null;
function presetFigures() {
  const sel = $('target');
  if (beforeFigures === null) beforeFigures = sel.value;
  if ([...sel.options].some((o) => o.value === 'ntriples')) { sel.value = 'ntriples'; sel.onchange(); }
  $('cube').checked = true;
}
function leaveFigures() {
  const sel = $('target');
  $('cube').checked = false;
  if (sel.options.length) {
    sel.value = [...sel.options].some((o) => o.value === beforeFigures) ? beforeFigures : sel.options[0].value;
    sel.onchange();
  }
  beforeFigures = null;
}
function setHash(key) {
  // While Chora is on screen the address is #chora, so that a reload or a link comes back to it.
  const hash = choraShown() ? '#chora' : georefShown() ? '#georef' : key ? `#tool=${key}` : '';
  if (hash === location.hash) return;   // as it is: no entry rewritten for nothing
  try { history.replaceState(history.state, '', location.pathname + location.search + hash); } catch {}
}
function focusStep1() {
  // Step 1 folded to its one line (in a workflow, its file chosen): step 2, which the tool narrowed, instead.
  const h = $('files').classList.contains('folded') && !$('action').hidden ? $('action-h') : $('files-h');
  h.scrollIntoView({ behavior: reduceMotion() ? 'auto' : 'smooth', block: 'start' });
  h.focus({ preventScroll: true });
}
$('toolbox').addEventListener('click', (e) => {
  // A first tap on a card's name shows its tooltip, and goes no further (src/lib/tooltip.js).
  if (e.defaultPrevented) return;
  const a = e.target.closest('.tool-link[data-tool]');
  if (!a || e.ctrlKey || e.metaKey || e.shiftKey || e.button) return;
  e.preventDefault();
  leaveChora(); leaveGeoref();               // a tool chosen while the map (or the map-image tool) is shown: back to the steps
  if (a.dataset.tool === 'read') {          // Hermes: to the drop zone, with every action still offered
    chooseTool('read'); setHash(null);
    $('drop').scrollIntoView({ behavior: reduceMotion() ? 'auto' : 'smooth', block: 'center' });
    $('picker').focus({ preventScroll: true });
    return;
  }
  chooseTool(a.dataset.tool); setHash(a.dataset.tool); focusStep1();
});
window.addEventListener('hashchange', () => {
  if (/whg-shared=/.test(location.hash)) { openShared(sharedFromAddress()); return; }   // a share link pasted into the address bar
  if (choraInHash()) { openChora(); return; }
  if (georefInHash()) { openGeoref(); return; }
  if (choraShown()) leaveChora();
  if (georefShown()) leaveGeoref();
  chooseTool(toolFromHash()); if (location.hash === '#methodos') methodos.open();
});
chooseTool(toolFromHash());

// ---- Chora, the map, in the centre column (src/chora/app.js) -----------------------------------------
// Opened at #chora (its card, step 2's "Show on the map", the workflow's "Open Chora", or the address).
// The module, and with it MapLibre, Terra Draw and Allmaps, is loaded the first time it is opened, and
// only then (a chunk of its own: vite.config.js); it is mounted once, and shown and hidden after that, so
// that what it has open stays as it was. It shows the files chosen in step 1, and a dataset saved in it is
// chosen there (choraSaved). While it is shown, the rest of the centre is hidden but for the workflow's
// title and step 1, folded to its line once a file is chosen.
let choraLoading = null;
/** The base address in Options set, as if typed there: its own listeners (the preview made under it is let go) hear 'input' and 'change'. */
function setOptionsBase(v) { if ($('base').value === v) return; $('base').value = v; for (const t of ['input', 'change']) $('base').dispatchEvent(new Event(t, { bubbles: true })); }
const choraShown = () => !$('chora').hidden;
const choraInHash = () => { try { return new URLSearchParams(location.hash.replace(/^#/, '')).has('chora'); } catch { return false; } };
async function openChora() {
  if (choraShown()) return;
  $('chora').hidden = false; document.body.dataset.chora = ''; toolsShown(false); methodos?.mapShown();
  leaveGeoref();   // one of the two in the centre at a time
  $('toolbox').querySelector('.tool-link[href="#chora"]')?.setAttribute('aria-current', 'true');   // its card marked, as a tool's is when chosen
  if (files.length && input?.format && input.reason === undefined) foldFiles(true);   // step 1, its file recognised: one line above the map
  setHash(tool);
  // From the workflow's title, or step 1's line, down: what the map shows is said above it.
  const top = [$('workflow-head'), $('files'), $('chora')].find((e) => !e.hidden && e.getClientRects().length);
  top.scrollIntoView({ behavior: reduceMotion() ? 'auto' : 'smooth', block: 'start' });
  $('chora-h').focus({ preventScroll: true });
  // Said where the map will be while its module and the map libraries arrive (some 20 s on a slow connection, the box
  // empty until then): the mount replaces it, or the failure below.
  if (!chora) { const p = document.createElement('p'); p.setAttribute('role', 'status'); p.textContent = 'Loading the map…'; $('chora-root').replaceChildren(p); }
  try {
    choraLoading ??= import('./chora/app.js').then((m) => (chora = m.mountChora($('chora-root'), {
      files: () => files,
      choose: (list) => { const dt = new DataTransfer(); for (const f of list) dt.items.add(f); $('picker').files = dt.files; choose(list); },
      saved: choraSaved,
      // A map made in Chora and downloaded ("Make a map", #37), from the files Chora had open: in a workflow at its step
      // "Make the map", that step's result (Methodos's mapped). A promise of what to say, in words, or null.
      exported: (files, base) => methodos.mapped(files, base),
      // The workflow's Scope (Methodos's), for adopting a location from WHG.
      scope: () => methodos.scope(),
      // WHG's lookup, the page's one (one queue, whoever asks); and what it does when a request is refused.
      lookup: () => whgLookup(), onRefused: (f) => refusedToo.add(f),
      settled: () => methodos.takenUp(),
      // Tracing a map into a new dataset: the workflow's step at hand (its step "trace" is done in Chora), the base
      // address in Options (its one store), the dataset made from the map kept as the user's own choice is, and the
      // map's outline made the workflow's lookup Scope (said in the tracker's Scope line).
      step: () => methodos.step(),
      base: () => $('base').value,
      setBase: (v) => setOptionsBase(v),
      keep: (list) => keepChoice(list),
      setScopeArea: (area) => methodos.setScope({ ...normaliseScope(methodos.scope()), where: { mode: 'area', area } }),
    })));
    await choraLoading;
  } catch (e) {
    choraLoading = null;
    // Said where the map would be. The browser keeps a module that failed to load as failed for the page's
    // life (Chromium: opened again, the same import fails at once), so the way to try again is a reload, which
    // comes back to the map (#chora).
    const said = Object.assign(document.createElement('p'), { className: 'warn', textContent: `The map could not be loaded (${e.message}). Reload the page to try again: it opens at the map.` });
    const again = Object.assign(document.createElement('button'), { type: 'button', textContent: 'Reload the page' });
    again.onclick = () => location.reload();
    $('chora-root').replaceChildren(said, again);
    return;
  }
  if (choraShown()) chora.show();
}
function leaveChora() {
  if (!choraShown()) return;
  chora?.hide();
  $('chora').hidden = true; delete document.body.dataset.chora; toolsShown(false); methodos?.mapShown();
  $('toolbox').querySelector('.tool-link[href="#chora"]')?.removeAttribute('aria-current');
  if (!document.body.dataset.workflow) foldFiles(false);   // step 1 open again, as outside a workflow it is
  setHash(tool);
}
/**
 * A dataset saved in Chora: the page's from now, chosen in step 1 as if just dropped (and kept, as the
 * user's own choice is), so that the other tools take it; and, in a workflow at Chora's step, that step's
 * result (Methodos's placed), when `base`, the dataset Chora had open, is the one that went to the step.
 * Returns what to say of it, in words.
 */
async function choraSaved(file, base, how = {}) {
  const dt = new DataTransfer(); dt.items.add(file); $('picker').files = dt.files;
  choose([file]); keepChoice([file]);
  const step = await methodos.placed([file], base, how);
  return [CHORA_HANDOVER.chosen(file.name), step].filter(Boolean).join(' ');
}
/**
 * The tools while the map is shown: folded away (the centre takes their rail from 78rem, and below it
 * their grid of cards is not shown under the map), or shown again with "Tools ▸", in their rail beside
 * the map, or below it. Leaving the map folds nothing: the page is as it was.
 */
function toolsShown(on) {
  if (on) document.body.dataset.choraTools = ''; else delete document.body.dataset.choraTools;
  $('chora-tools').setAttribute('aria-expanded', String(on));
}
$('chora-tools').addEventListener('click', () => {
  const on = !document.body.hasAttribute('data-chora-tools');
  toolsShown(on);
  if (on && !$('toolbox').getBoundingClientRect().width) return;
  // Below 78rem the cards are under the map: brought into view.
  if (on && $('toolbox').getBoundingClientRect().top > innerHeight) $('toolbox').scrollIntoView({ behavior: reduceMotion() ? 'auto' : 'smooth', block: 'start' });
});
$('chora-leave').addEventListener('click', () => { leaveChora(); focusStep1(); });
// The tracker's "This step is done" pressed (methodos/page.js does what it says): remembered until the workflow goes on to another
// step (onStep), or for a few seconds, so that leaving the map follows saying so and nothing else.
let saidDone = false, saidDoneTimer;
$('methodos-done').addEventListener('click', () => { saidDone = true; clearTimeout(saidDoneTimer); saidDoneTimer = setTimeout(() => { saidDone = false; }, 8000); });
if (choraInHash()) openChora();

// ---- A map image placed on the world map, in the centre column (src/georef/app.js) --------------------
// Opened at #georef (its card, or the address), as Chora is at #chora: the module, and with it the map
// libraries, is loaded the first time it is opened, and only then; it is mounted once, and shown and hidden
// after that, so that what it has open stays as it was. While it is shown (body[data-georef]) the rest of
// the centre and the tools are hidden; "Leave" gives the page back. It takes no file from step 1: the image
// is chosen in the tool, and kept by it (src/georef/store.js). Its name, in its card and heading, is written
// into the page as it is built or served (scripts/vite-tool-name.mjs), from the one place it is kept.
let georef = null, georefLoading = null;
// What the tool keeps (its image and control points) honours "Keep my working data" whether or not the tool is opened
// in this visit: as the page starts it is let go, without loading the tool, unless working data is kept or this load
// is the reload that follows allowing a permission (src/lib/georef-kept.js), as the kept file is (keptAtStart).
const georefReloaded = georefReloadFlag();
const georefForgotten = georefForgetUnlessKept({ keeping: permissions.keepWorkingData(), reloaded: georefReloaded });
function georefShown() { return !$('georef').hidden; }
const georefInHash = () => { try { return new URLSearchParams(location.hash.replace(/^#/, '')).has('georef'); } catch { return false; } };
async function openGeoref() {
  if (georefShown()) return;
  $('georef').hidden = false; document.body.dataset.georef = '';
  leaveChora();   // one of the two in the centre at a time
  // The workflow rail is hidden while the tool is shown (it has the page's width): with a workflow followed, "Back to your workflow" is beside "Leave".
  $('georef-back-workflow').hidden = $('methodos-tracker').hidden;
  $('toolbox').querySelector('.tool-link[href="#georef"]')?.setAttribute('aria-current', 'true');
  setHash(tool);
  $('georef').scrollIntoView({ behavior: reduceMotion() ? 'auto' : 'smooth', block: 'start' });
  $('georef-h').focus({ preventScroll: true });
  if (!georef) { const p = document.createElement('p'); p.setAttribute('role', 'status'); p.textContent = GEOREF_WORDS.loading; $('georef-root').replaceChildren(p); }
  try {
    georefLoading ??= import('./georef/app.js').then((m) => {
      $('georef-root').replaceChildren();
      georef = m.mountGeoref($('georef-root'), {
        // The name route asks WHG through the page's one lookup (one queue, whoever asks; made with permissions.fetch), and is told when a request is refused.
        lookup: () => whgLookup(), onRefused: (f) => refusedToo.add(f),
        // Within the Scope in force (the workflow's while one is followed, else this tab's), edited in the page's own Scope editor.
        scope: () => scopeUi?.current() ?? null, editScope: (from) => scopeUi?.open(from),
        // A file saved there: in a workflow at its step for the tool's files, that does the step (Methodos's georefSaved).
        saved: (kind, name) => methodos?.georefSaved?.(kind, name) ?? null,
        // What the page did as it started with what the tool had kept (above): whether this load follows a reload for a permission, and the removal, if any, to wait for.
        reloaded: georefReloaded, forgotten: georefForgotten,
      });
    });
    await georefLoading;
  } catch (e) {
    georefLoading = null;
    // As for the map: a module that failed to load stays failed for the page's life, so the way to try again is a reload, which comes back here (#georef).
    const said = Object.assign(document.createElement('p'), { className: 'warn', textContent: `The tool could not be loaded (${e.message}). Reload the page to try again: it opens here.` });
    const again = Object.assign(document.createElement('button'), { type: 'button', textContent: 'Reload the page' });
    again.onclick = () => location.reload();
    $('georef-root').replaceChildren(said, again);
    return;
  }
  if (georefShown()) georef.show();
}
/** The tool's card says, once the tool has been left with a map in hand, that the map is still kept in this browser (its name, and how many control points). */
function georefCardKept() {
  const card = $('toolbox').querySelector('.tool-link[href="#georef"]')?.closest('.tool');
  if (!card) return;
  const s = georef?.summary() ?? null, had = card.querySelector('.tool-kept');
  if (!s?.kept) { had?.remove(); return; }
  const p = had ?? Object.assign(document.createElement('p'), { className: 'tool-kept' });
  p.textContent = GEOREF_WORDS.cardKept(s.image, s.points);
  if (!had) card.querySelector('.tool-link').after(p);
}
function leaveGeoref() {
  if (!georefShown()) return;
  georef?.hide();
  georefCardKept();
  $('georef').hidden = true; delete document.body.dataset.georef;
  $('toolbox').querySelector('.tool-link[href="#georef"]')?.removeAttribute('aria-current');
  setHash(tool);
}
$('georef-leave').addEventListener('click', () => { leaveGeoref(); focusStep1(); });
$('georef-back-workflow').addEventListener('click', () => { leaveGeoref(); $('methodos-tracker').scrollIntoView({ block: 'nearest', behavior: 'auto' }); $('methodos-tracker-h').focus({ preventScroll: true }); });
if (georefInHash()) openGeoref();

// The project file's destination, asked for at the click "Save the project": where the browser has a save
// dialogue (Chromium), the zip is written straight into the file chosen, a chunk at a time; elsewhere it
// is gathered and downloaded, as "Save the review" does. A promise of { write, close, abort }, or of null
// when the dialogue was closed.
function projectTarget(name) {
  const download = () => {
    let parts = [];
    return { write: (c) => { parts.push(c); }, abort: () => { parts = []; },
      close: () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(parts, { type: 'application/zip' })); parts = []; a.download = name; a.rel = 'noopener'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); } };
  };
  if (!window.showSaveFilePicker || window.__plato_forceDownload) return Promise.resolve(download());
  return window.showSaveFilePicker({ suggestedName: name, types: [{ description: 'PLATO tools project', accept: { 'application/zip': ['.platoproj'] } }] })
    .then(async (h) => { const w = await h.createWritable(); return { write: (c) => w.write(c), close: () => w.close(), abort: () => w.abort() }; })
    .catch((e) => (e?.name === 'AbortError' ? null : download()));
}
/**
 * What a project must never hold (src/engine/methodos/project.js searches every part for each): the WHG
 * token, the keys of language-model services held for this tab, the CARTO key this build was given, and the values in the addresses of the basemaps pasted in
 * Chora (`chora-basemaps`, where a key such as ?api_key=… is kept), read as plain text, never acted on.
 * The project refuses anything 8 characters or longer, so short values (z, x, y) are not searched for.
 */
function projectSecrets() {
  // The share links' tokens seen in this tab, made here or opened (a share link is a capability: src/methodos/page.js).
  const out = [permissions.token.get(), ...permissions.llmKeys.secrets(), import.meta.env?.VITE_CARTO_API_KEY, ...(methodos?.shareTokens?.() || []), sharedHeld, sharedRetry];
  try {
    const pasted = JSON.parse(localStorage.getItem('chora-basemaps') || '[]');
    for (const b of Array.isArray(pasted) ? pasted : []) {
      for (const a of [b?.url, b?.tiles]) {
        if (typeof a !== 'string') continue;
        try { for (const [, v] of new URL(a.replace(/[{}]/g, '_')).searchParams) out.push(v); } catch { /* not an address */ }
      }
    }
  } catch { /* none kept */ }
  return out.filter((s) => typeof s === 'string' && s.length >= 8);
}
/** Settled once the files chosen are recognised, or found not to be (state.phase), or when none is being looked at. */
function detectionSettled() {
  return new Promise((resolve) => { const t = () => (state.phase === 'detecting' ? setTimeout(t, 50) : resolve()); t(); });
}

// ---- Methodos: the interview and the tracker (src/methodos/page.js) ------------------------------
// Opened from its card (or an address ending #methodos); until then the page is as it was. Each step
// the workflow comes to chooses that step's tool, as its card would, and is said in #for-tool.
const methodosStore = workflowStore();
// Methodos's projects kept in WHG's Workbench (src/engine/workbench.js, src/methodos/whg.js; plan #34, item A1):
// every request through permissions.fetch under collaborate:whg, the token from its one keeper, sent in the
// Authorization header and nowhere else.
const whgWorkbench = workbench({ fetch: (url, init) => permissions.fetch(url, { cat: 'collaborate', subj: 'whg', ...init }), token: () => permissions.token.get() });
let scopeUi = null;   // Scope (Issue #33; src/scope-page.js), mounted below, once Methodos is
let reviewOffered = null;   // the review kept in this browser that is offered as the page opens (reviewOffer, below), or null
methodos = mountMethodos({
  banner: $('methodos-banner'), interview: $('methodos'), tracker: $('methodos-tracker'), tools: $('toolbox'), store: methodosStore,
  page: {
    files: () => files,
    choose: (list) => { const dt = new DataTransfer(); for (const f of list) dt.items.add(f); $('picker').files = dt.files; choose(list); },
    pick: () => $('picker').click(),
    ready: () => whenReady,
    output: async (name) => (await (await (await navigator.storage.getDirectory()).getDirectoryHandle('outputs')).getFileHandle(name)).getFile(),
    mapping: () => (isTable(input) && columns && !columns.error ? columnOptions() : null),
    // The format chosen beside Convert; and the version check run against files the workflow holds, as "Compare with the earlier version…" runs it on files chosen.
    target: () => $('target').value,
    compareWith: (earlier) => start('compare', earlier),
    // The matching a workflow's step kept, shown again for the table chosen, as "Use a saved matching…" shows one: not while the file is still being looked at.
    applyMapping: (m, name) => { if (!isTable(input) || state.phase === 'detecting') return false; const { columns: mapping, reading } = splitMatching(m); applyReading(reading); requestColumns(mapping, name); return true; },
    reading: readingKept,
    review: () => (work ? { text: serialiseWork(work), name: workName } : null),
    // The map-image tool, once opened (src/georef/app.js): its image's name, its points, whether they are fitted, the files saved; null until it is.
    georef: () => georef?.summary() ?? null,
    // The World Historical Gazetteer, asked for as a workflow is begun (src/methodos/whg-ask.js): how its permission stands; allowed by
    // the card's click and the page loaded again (permissions.reload keeps what is open, and asks first if anything would be lost).
    whg: () => ({ state: permissions.state('gazetteer', 'whg'), inPolicy: permissions.allowed('gazetteer', 'whg'), enforced: permissions.canaryState()?.enforced !== false }),
    allowWhg: () => { permissions.set('gazetteer', 'whg', 'allowed'); return permissions.reload(); },
    reloadPage: () => permissions.reload(),
    // The matched places' locations (the step "Use the locations of the places you matched"): counted, then taken, by the engine;
    // and who takes them, the reviewer's name the page already holds (asked once, for the review), or null with why.
    locate: (list, workText, options) => locateRun(list, workText, options),
    contributor: () => (reviewer() && !reviewerProblem() ? reviewer() : null),
    reviewShown: () => !!work && !$('review').hidden,
    openWork: (f) => resume(f),
    pickWork: () => $('workfile').click(),
    forgetKept: () => { clearAllProgress(); pastedKeep(null); return kept.forget(); },   // "Clear them" lets the kept file go too, and the reviews' progress kept (review-progress.js)
    letGo: (list) => keepChoice(list, { force: true }),   // a workflow let go hands its user's file over: one copy at a time
    ownTarget: () => (input && readable(input) ? INPUT_TO_TARGET[input.format] ?? null : null),
    base: () => $('base').value,
    // As if typed in Options: its own listeners (the preview made under it is let go) hear 'input' and 'change'.
    setBase: (v) => setOptionsBase(v),
    parked: () => parked,
    // ---- For a workflow in plain words (src/engine/plain-flow.js; page.js acts on it) ----
    // What the file chosen is: 'table' once its columns are read, 'other' for data that is no table, 'none' where it cannot be read, null while it is looked at.
    table: () => (state.phase === 'detecting' || !input ? null : !readable(input) ? 'none' : !isTable(input) ? 'other' : state.columns?.error ? 'none' : columns ? 'table' : null),
    headings: () => columns?.headers || [],
    // How many places the table chosen has, once counted, where each row is one; else null (the opening's offer to put them on a map).
    placesCounted: () => columnsAsPlaces()?.places ?? null,
    // Whether a column is read as the places' names: a table of anything else is not offered to be put on a map.
    hasNames: () => !!columns && (Object.values(columns.mapping).includes('name') || Object.values(columns.splits).some((x) => x.firstIsName)),
    // Whether a run may begin now: nothing running, and the file chosen recognised, its columns read.
    idle: () => !busy && !looking && state.phase !== 'detecting' && !columnsPending(),
    run: (op) => { if (op === 'apply') { finishReview(); return; } if (op === 'convert') fillTargets(); start(op); },
    saveFile: (f, name) => saveFile(f, name),
    convertTo: (target) => { $('target').value = target; start('convert'); },
    otherFormats: () => { $('expert').open = true; showNext($('expert').querySelector('summary'), { asked: true }); $('target').focus(); },
    resultOf: (id) => stepResults.has(id), showResult,
    // The review: counted; put away with the table it was of; come back to, at the first place left open, or every place (`all`).
    reviewTally: () => (work && !$('review').hidden && order.length ? { ...reviewTally(work), open: tally().open } : null),
    putAwayReview: () => { if (keepTimer || keepWriting) keepProgress(true); $('review').hidden = true; stepResults.clear(); },
    toReview: ({ all = false } = {}) => {
      if (!work || $('review').hidden) return;
      $('review-filter').value = all ? 'all' : 'undecided';
      const i = order.findIndex((iri) => (all ? !candidatesOf(work, iri).some((c) => c.decision?.kind === 'match') : toDecide(iri)));
      goTo(Math.max(0, i));
    },
    lookupSaid: () => $('lookup-progress').classList.contains('failed'),
    regionsBegun: () => hasRegions() && !$('review').hidden,
    regionsSettled: () => hasRegions() && !$('review').hidden && Object.values(work.regions).every((r) => r.outcome !== null),
    needsIds: () => !!idsBox.parentElement,
    pasted: () => isPasted(),
    // Nothing is to be pressed under the title: regions are to be decided on, in their panel below.
    panelLeads: () => hasRegions() && !$('review').hidden && workflowStep?.op === 'lookup.levels' && firstOpen(work) !== 'places' && $('regions-go').hidden,
    // The project file (src/engine/methodos/project.js): where it is saved, asked at the click; what it must never hold; a review read from it.
    saveTarget: projectTarget,
    secrets: projectSecrets,
    // The project in WHG: whether the token is held; its own token field shown, the focus in it; the permission's line; the page's address, for a share link.
    hasToken: () => permissions.token.get() !== null,
    askToken: () => { showWhgToken(); $('whgp-token').focus(); },
    collaborate: (el) => permissions.needs(el, 'collaborate', 'whg'),
    shareBase: () => location.href,
    // The review of this key as this browser keeps it (review-progress.js), as a file to open; null where it keeps none.
    reviewKept: async (key) => { let r = null; try { r = await keptProgress.get(key); } catch { /* none kept */ } return r ? new File([serialiseWork(r.work)], r.name, { type: 'application/json' }) : null; },
    openReview: async (f, list) => {
      if (list.length && !files.length && await whenReady !== false) { const dt = new DataTransfer(); for (const x of list) dt.items.add(x); $('picker').files = dt.files; choose(list); }
      await detectionSettled();
      await resume(f);
      if (LOOKUP_STEPS[workflowStep?.op]) { fillChoices(); await refreshPreview(); }   // counted with its answers in view: what is already looked up is not offered to be sent again
    },
    // Shown again, with its label, until the user next acts on the step at hand.
    reopenResult: () => { if (!parked) return; lingering = parked; parked = null; $('result').hidden = false; resultOf(lingering.label); methodos.detected(); showNext($('result-h'), { asked: true }); },
  },
  build: { version: TOOLS_VERSION, commit: BUILD.commit || null },
  projectFile: $('methodos-project-file'), projectSaid: $('methodos-project-said'),
  whg: whgProjects({ client: whgWorkbench, store: methodosStore }),
  // The workflow's Scope is shown again whenever the tracker is drawn (begun, taken up, left).
  onScope: () => scopeUi?.show(),
  onStep(step) {
    workflowMode(step);
    if (!step && !workflowStep) return;
    const was = workflowStep;
    // The step's operation, from Methodos (step(): of a workflow followed; a plan not yet begun has none).
    const at = step ? methodos?.step() : null;
    workflowStep = step && { ...step, op: at?.id === step.id ? at.op : null, next: at?.id === step.id ? at.next : null };
    document.body.dataset.stepOp = workflowStep?.op || '';
    // A step of a scholar-facing workflow gone on from (or the last one done): its result is put away in its row at once. A publishing step's is not: its files are saved from it.
    const onward = was?.op && isPlain() && !was.op.startsWith('publish.') && (step ? wentOn(was, step) : true);
    if (onward) keepResult(was.id);
    // Said done, from inside the map ("See your places on a map": This step is done), and gone on to a step of one of the page's
    // own tools (Convert, in the last step of Map your data): the map is left, or the step's own button (Press Convert below)
    // stays hidden behind it. Only when said: a save in Chora also does a step, and its result (the file to download, what the
    // version check found) is to be seen where it was made, in the map.
    if (saidDone && step && step.id !== was?.id) { saidDone = false; if (step.tool && choraShown()) leaveChora(); }
    chooseTool(step?.tool ?? null); setHash(step?.tool ?? null);
    // Come to a step (gone on, gone back, or taken up again after a reload), what the step's run needs is set as the
    // step says, once, so that the user may still change it: Agora's part ("What to prepare", which stayed at its
    // first entry, so that Prepare ran the report whatever the step); and the lookup's panel, opened.
    if (workflowStep?.op && (workflowStep.id !== was?.id || !was.op)) {
      const part = /^publish\.(.+)$/.exec(workflowStep.op)?.[1];
      if (part && [...$('part').options].some((o) => o.value === part)) $('part').value = part;
      if (LOOKUP_STEPS[workflowStep.op]) $('lookup').open = true;
      // The format a converting step writes: the list beside Convert set as the step says (fillTargets), once.
      if (workflowStep.op === 'convert') fillTargets();
    }
    // Back at the step a result was of (Back a step): it is that step's result again, shown, unlabelled.
    if (step && (lingering?.step === step.id || parked?.step === step.id)) { $('result').hidden = false; lingering = parked = null; resultOf(null); }
    // Gone on to the next step: the last run's result stays in view, labelled as the step's it was, until the
    // user first acts on the new step (park()); what the new step needs is brought into view, as at a file chosen.
    if (wentOn(was, step)) {
      if (!$('result').hidden && !lingering) { lingering = { step: was.id, words: $('summary').textContent.trim(), label: resultLabel(was.title) }; resultOf(lingering.label); }
      showNext(!$('action').hidden && !isPlain() ? $('action-h') : $('workflow-title'), { from: stepHead() });
    }
    // Gone on from a step whose result is the review as it stands (the lookup's answers, the decisions said done, or
    // what Finish wrote): the workflow holds them now, so leaving the page loses none of them (the guard on leaving, below).
    if (wentOn(was, step) && REVIEW_HELD.has(was?.op)) handedOver = unsaved;
    // At the review step (the lookup has ended, or the step is come back to): the review is the one thing to do, so the
    // lookup's panel is closed, "Match with another dataset" and "Resume a review" are put away (src/styles.css,
    // body[data-review-step]), and the review, where it is open, is brought to the top with the focus in it.
    // What the regions' panel offers follows the step (the places are looked up at the lookup, not while the regions are settled).
    if (isPlain() && hasRegions() && workflowStep?.op !== was?.op && !$('review').hidden) { regionLevel = null; drawRegions(); if (workflowStep?.op === 'lookup') refreshPreview(); }
    const reviewing = workflowStep?.op === 'review';
    if (reviewing) document.body.dataset.reviewStep = ''; else delete document.body.dataset.reviewStep;
    if (reviewing && (workflowStep.id !== was?.id || !was.op)) {
      $('lookup').open = false;
      if (!$('review').hidden && !$('review').getClientRects().length) return;   // what is said of it is shown in its place (no suggestion at all)
      if (!$('review').hidden) {
        // (In a scholar-facing workflow from the step's title, whose button says the review is done.)
        ((isPlain() && stepHead()) || $('review')).scrollIntoView({ behavior: reduceMotion() ? 'auto' : 'smooth', block: 'start' });
        ($('review-who').hidden ? $('review-place') : $('review-name')).focus({ preventScroll: true });
      }
    }
    reviewAtStep();
  },
});
// Scope: the workflow's while one is followed, else this tab's; its chips in the rail and the lookup panel,
// edited in the centre column. Every WHG lookup below takes it (lookupOptions, regionRun).
scopeUi = mountScope({ methodos, lookup: () => whgLookup(), token: permissions.token, onChange: () => { refreshPreview(); georef?.scopeChanged(); }, state });
// ---- The page's layout while a workflow is followed (Issue #33; src/styles.css, body[data-workflow]) -----
// One numbering: the page's own section numbers are hidden and the centre is titled with the workflow's
// step; #for-tool goes under that title; step 1 folds to one line once its file is chosen; and the
// result of a step's run is put away when the workflow goes on (`parked`, offered again from the tracker).
let railAt = null;   // the step the tracker's list was last scrolled to
function workflowMode(step) {
  const tracker = $('methodos-tracker'), on = !tracker.hidden, note = $('for-tool'), head = $('workflow-head');
  const began = on && !document.body.dataset.workflow;
  if (on) document.body.dataset.workflow = tracker.dataset.recipe || 'workflow'; else delete document.body.dataset.workflow;
  if (on && tracker.dataset.plain !== undefined) document.body.dataset.plain = ''; else delete document.body.dataset.plain;
  if (began && reviewOffered) reviewOffer(null);   // a workflow is followed now: it holds its own review, and the one kept from before is not offered over it
  if (on && note.parentElement !== head) head.append(note);
  if (!on && note.parentElement === head) $('files-h').after(note);
  $('workflow-title').textContent = on && step ? step.title : '';
  $('workflow-title').hidden = !(on && step);
  head.hidden = !on || ($('workflow-title').hidden && note.hidden && !isPlain());
  // A workflow followed with its file already chosen and recognised (dropped first, then followed): step 1 folds at once.
  if (began && files.length && input?.format && input.reason === undefined && state.phase !== 'detecting') foldFiles(true);
  if (!on) {
    // Left: step 1 open again, and a result put away shown again, as the page's own.
    foldFiles(false);
    if (parked) $('result').hidden = false;
    lingering = parked = null; resultOf(null); railAt = null; stepResults.clear();
  }
  // The list of steps scrolls on its own in the rail when it is longer than the room: the step at hand is
  // brought into sight in it when the workflow comes to another step (the list alone, never the page).
  const now = $('methodos-track').querySelector('li[aria-current]');
  if (on && now && now.dataset.step !== railAt) { railAt = now.dataset.step; stepInSight(); }
  expertFold();   // a scholar-facing workflow begun or left: step 2's other parts folded away, or put back
}
/** The step at hand brought into sight in the list of steps, where the list scrolls and the step is out of it. */
function stepInSight() {
  const list = $('methodos-track'), now = list.querySelector('li[aria-current]');
  if (!now || list.scrollHeight <= list.clientHeight) return;
  const r = list.getBoundingClientRect(), n = now.getBoundingClientRect();
  if (n.top < r.top || n.bottom > r.bottom) list.scrollTop += n.top - r.top - r.height / 3;
}
// The list is given less room without the workflow coming to another step, when what is under it grows (a step's
// message, the box and the warning of the locations' step, a shorter window): the step at hand, in sight when the
// workflow came to it, was then left above or below what the list showed (seen at 1280 x 800, November 2026).
if (typeof ResizeObserver === 'function') new ResizeObserver(() => stepInSight()).observe($('methodos-track'));
/** The label that says which step a result shown was of (#result-of), or none. */
function resultOf(label) { $('result-of').textContent = label || ''; $('result-of').hidden = !label; }
/** The user acts on the step at hand: a result still shown from an earlier step is put away, summed up in its row. */
function park() {
  if (!lingering) return;
  parked = lingering; lingering = null;
  $('result').hidden = true; resultOf(null);
  methodos.detected();   // the tracker drawn again, with the row's summary
}
$('action').addEventListener('click', park, true);
/** Step 1 folded to one line (the files chosen, and "Change"), or opened again. */
function foldFiles(on) {
  $('files').classList.toggle('folded', on);
  $('chosen-line').hidden = !on;
}
$('change-file').addEventListener('click', () => { foldFiles(false); showNext($('files-h'), { asked: true }); });
/** In a workflow, the centre's title, shown: what is scrolled to, so that the step's title is seen with what it needs. */
const stepHead = () => (document.body.dataset.workflow && !$('workflow-head').hidden ? $('workflow-head') : undefined);
/**
 * What is to be done next, brought into view and given the focus, as an accordion opens its next panel:
 * politely, only when the user is not busy elsewhere (the focus on the page itself, in step 1, the
 * workflow's rail or title, or on a button of steps 2 to 4), unless `asked` (a click that asked for it).
 * The view is scrolled to `from` (the heading's section, unless given: a workflow's title above it).
 */
function showNext(heading, { asked = false, from } = {}) {
  // Step 2's own heading is not shown at a step of a scholar-facing workflow that narrows to no tool (expertFold): the step's title stands for it.
  if (heading === $('action-h') && heading.hidden && !$('workflow-title').hidden) heading = $('workflow-title');
  if (!heading || !heading.getClientRects().length) return;
  const a = document.activeElement;
  // A field being typed in (the pasted list in step 1, a field of Options) keeps the focus, and the view.
  const typing = !!a?.matches?.('textarea, select, [contenteditable], input:not([type=file]):not([type=checkbox]):not([type=radio]):not([type=button]):not([type=submit])');
  const free = asked || !a || a === document.body || (!typing && !!a.closest('#files, #workflow-rail, #workflow-head'))
    || (!!a.closest('#action, #progress, #result') && a.matches('button, summary'));
  if (!free) return;
  // At a phone's width the tracker's strip, if opened, is closed, so that it does not cover what is shown.
  $('methodos-tracker').classList.remove('open'); $('methodos-strip').setAttribute('aria-expanded', 'false');
  // In a workflow, from the step's title down; outside one, only as far as needed, so that step 1's line
  // saying what the file is stays in view with step 2 where both fit.
  const block = asked || document.body.dataset.workflow ? 'start' : 'nearest';
  (from || heading.closest('section') || heading).scrollIntoView({ behavior: reduceMotion() ? 'auto' : 'smooth', block });
  heading.focus({ preventScroll: true });
}
// The tools rail (from 78rem) shows each card's name and label: its sentence is shown again at the head of
// its "More" (styled to show only there), so that it can still be read.
for (const li of document.querySelectorAll('#toolbox .tool')) {
  const p = li.querySelector(':scope > .tool-link > p:not(.label), :scope > p:not(.label)'), body = li.querySelector('.more-body');
  if (p && body) { const copy = p.cloneNode(true); copy.className = 'more-lede'; body.prepend(copy); }
}
// Methodos: the interview's base address field shows Options' base address, the one store of it.
$('base').addEventListener('input', () => methodos.baseChanged());
for (const id of ['methodos-card', 'methodos-ask']) $(id).addEventListener('click', (e) => {
  if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.shiftKey || e.button) return;   // a first tap on the card's name shows its tooltip (src/lib/tooltip.js)
  e.preventDefault(); leaveChora(); leaveGeoref(); methodos.open();   // the interview is in the centre, where the map is while it is shown
});
if (location.hash === '#methodos') methodos.open();
// ---- A share link (#whg-shared=<token>; src/methodos/page.js viewShared) ------------------------------
// The token is a capability: whoever has it reads the project. It is taken out of the address at once
// (replaceState: in no later entry of the history, and not in a bookmark or a link copied from this page),
// never logged, and held in sessionStorage only across the reload the permission may need (the page's
// policy is written at load), then cleared. WHG is asked with no token of the user's.
const SHARED_HELD = 'plato-tools.whg-shared';
let sharedHeld = null;
// A link whose read failed for now (WHG not reached): held in this tab's memory only, for "Try again". It is no
// longer in the address, so a reload loses it, and the page says to paste it again.
let sharedRetry = null;
/** The share token in the address, which is removed from it; null when there is none. */
function sharedFromAddress() {
  const t = sharedToken(location.hash);
  if (/whg-shared=/.test(location.hash)) { try { history.replaceState(history.state, '', location.pathname + location.search); } catch { /* kept as it was */ } }
  return t;
}
/** Read the shared workflow once the page may ask WHG; until then, say what it is, and ask for the permission. */
function openShared(t) {
  if (t) sharedHeld = t;
  if (!sharedHeld) return;
  if (permissions.allowed('collaborate', 'whg')) {
    const go = sharedHeld;
    sharedHeld = null;
    try { sessionStorage.removeItem(SHARED_HELD); } catch { /* none kept */ }
    $('whg-shared-ask').hidden = true; $('whg-shared-retry').hidden = true; permissions.unneed($('whg-shared-needs'));
    sharedRetry = null;
    methodos.viewShared(go).then((r) => {
      if (!r?.retry) return;
      sharedRetry = go;
      $('whg-shared-ask-words').textContent = 'The workflow shared with you could not be read from WHG just now. Try again; the link is no longer in the address, so if you reload this page, paste the link again.';
      $('whg-shared-retry').hidden = false; $('whg-shared-ask').hidden = false;
    });
    return;
  }
  const st = permissions.needs($('whg-shared-needs'), 'collaborate', 'whg');
  // Held across the reload the permission may need; never once it is set to Never, which no reload changes.
  try { if (st === 'never') sessionStorage.removeItem(SHARED_HELD); else sessionStorage.setItem(SHARED_HELD, sharedHeld); } catch { /* for this load only */ }
  $('whg-shared-retry').hidden = true;
  $('whg-shared-ask-words').textContent = `This address opens a workflow someone shared with you through the World Historical Gazetteer, to read. To read it, this page asks WHG for it, which needs your permission: nothing of yours is sent, not even your token.${st === 'never' ? ' The World Historical Gazetteer Workbench is set to Never in Permissions: change it there to read it.' : ''}`;
  $('whg-shared-ask').hidden = false;
}
$('whg-shared-retry').onclick = () => { const t = sharedRetry; sharedRetry = null; openShared(t); };
$('whg-shared-not-now').onclick = () => {
  sharedHeld = null; sharedRetry = null;
  try { sessionStorage.removeItem(SHARED_HELD); } catch { /* none kept */ }
  $('whg-shared-ask').hidden = true; permissions.unneed($('whg-shared-needs'));
};
{
  let held = null;
  try { held = sessionStorage.getItem(SHARED_HELD); } catch { held = null; }
  openShared(sharedFromAddress() || (isId(held) ? held : null));
}
// Allowed: read now; set to Never: let go of the copy held for the reload, and say so.
permissions.onChange(() => { if (sharedHeld) openShared(); });
// "Keep working data" turned off in the Permissions panel: Methodos's records go at once, not at its next save.
let keptBefore = permissions.keepWorkingData();
permissions.onChange(() => { const now = permissions.keepWorkingData(); if (now !== keptBefore) { keptBefore = now; methodos.keepChanged(now); progressKeepChanged(); if (!now) { kept.forget(); keptOffer(null); if (!georef && !georefLoading) georefForgetUnlessKept({ keeping: false }); } } });   // (the tool, once loaded, sees to its own: src/georef/app.js)
// A permission decided, here or in the panel: the workflow's question about the World Historical Gazetteer follows it.
permissions.onChange(() => methodos?.permissionsChanged());
// The kept file, offered (keptAtStart, above).
keptAtStart();

// Krisis: match review. One subject place at a time, with its candidates; each decision is written
// into the work object at once (decide() in engine/krisis/work.js), which "Save the review" saves
// and Finish hands to the engine to make the attestations.
let work = null, workName = 'review.krisis.json', order = [], cursor = 0, current = 0, basisFor = null, allDone = false;
let unsaved = 0;   // decisions made since the review began or was last saved (a reload would lose them)
let saves = 0;     // how many times it has been saved (Krisis × Methodos: with unsaved, whether the guards' plan may be stale)
// How many of `unsaved` a workflow already holds: the count as it stood when the workflow last went on from a step whose
// result is the review (onStep, above). Decisions made since are in this page alone.
let handedOver = 0;
// The review's progress, kept in this browser as it is made (src/lib/review-progress.js), so that a reload or a
// closed tab loses no decision: the review as "Save the review" would write it, kept a moment after each change
// (changes close together are kept once), put back when the same review is opened here again (resume, below), and
// said in one line under "Save the review", with a way to clear it. It is sent nowhere. The questions asked before
// leaving or reloading (below) are as they were: they are about what no file and no workflow has.
const keptProgress = progressStore({ keep: () => permissions.keepWorkingData() });
// keptMark: the review as last kept (or as begun: nothing to keep yet). keptSaid: what the line says. offeredFile:
// the file opened while other progress is kept, for "Use what is kept".
let keptMark = null, keepTimer = 0, keepCost = 0, keptSaid = null, offeredFile = null;
// A large review (SLOWLY_FROM candidates or more) is written out in pieces, the page answering between them, and the
// writing is given up and begun again when the review changes under it (a record of two states of a review is never
// kept): keepPass numbers the writings, so that one given up says nothing; unkeptSince is when the review first
// changed and was not yet kept, and after STALE of that (decisions made faster than the writing, for that long) the
// review is written out at once, the page held for it, rather than left unkept longer.
// keepWriting is the review being written out in pieces, as it stood when the writing began: it is not begun again
// for a drawing of the page that changed nothing.
let keepPass = 0, unkeptSince = 0, keepWriting = null;
const STALE = 30000;
const progressSig = () => `${unsaved}|${saves}|${work.candidates.length}|${(work.lookups || []).length}`;
const markProgress = () => { keptMark = work ? { work, sig: progressSig() } : null; };
const keptWhere = () => (permissions.keepWorkingData() ? 'browser' : 'tab');
function sayKept(said) {
  keptSaid = said;
  const K = REVIEW_KEPT;
  $('review-kept').hidden = !said;
  $('review-kept').classList.toggle('warn', said?.kind === 'too-big' || said?.kind === 'not-kept');   // a warning where the review is not kept: it is not to be missed
  state.reviewKept = said ? { ...said } : null;   // for the tests: what the line says, and of what
  if (!said) return;
  $('review-kept-text').textContent = said.kind === 'restored' ? K.restored(said, said.where) : said.kind === 'offered' ? K.offered(said, said.where)
    : said.kind === 'reopened' ? K.reopened(said, said.where) : said.kind === 'cleared' ? K.cleared : said.kind === 'not-kept' ? K.notKept : said.kind === 'too-big' ? K.tooBig(said) : K.kept(said.where);
  const use = $('review-kept-use'), clear = $('review-kept-clear');
  use.textContent = K.use; use.hidden = said.kind !== 'offered';
  clear.textContent = K.clear; clear.hidden = said.kind === 'cleared' || said.kind === 'not-kept' || said.kind === 'too-big';
}
/**
 * Keep the review as it stands. `atOnce`: now, the page held while it is written out (the page is leaving, or the
 * review has gone unkept too long); otherwise a large review is written out in pieces, and kept when it is written.
 */
function keepProgress(atOnce = false) {
  clearTimeout(keepTimer); keepTimer = 0;
  const pass = ++keepPass;   // a writing under way is given up
  keepWriting = null;
  if (!work) return;
  const w = work, t0 = performance.now(), sig = progressSig(), at = cursor, name = workName;
  // What no file has, and whether it is a workflow's, go with the record: a review that is unsaved and no workflow's is offered when the page next opens.
  const flags = { unsaved: unsaved > 0, workflow: !!methodos?.following() };
  const kept = (record) => {
    keptMark = { work: w, sig }; unkeptSince = 0; offeredFile = null;
    const said = (where) => { keepCost = performance.now() - t0; if (work === w) sayKept(where === 'page' ? { kind: 'not-kept' } : where === 'too-big' ? { kind: 'too-big', chars: recordChars(record), reviewed: record.reviewed } : { kind: 'kept', where, at: record.at, reviewed: record.reviewed, key: record.key }); };
    keptProgress.put(record, { atOnce }).then(said, () => said('page'));
  };
  if (atOnce || w.candidates.length < SLOWLY_FROM || (unkeptSince && t0 - unkeptSince > STALE)) {
    let record;
    try { record = progressRecord(w, { name, cursor: at, ...flags }); } catch { return; }
    kept(record);
    return;
  }
  const changed = () => pass !== keepPass || work !== w || progressSig() !== sig;
  keepWriting = { work: w, sig };
  progressRecordSlowly(w, { name, cursor: at, changed, ...flags }).then((record) => {
    state.reviewKeptSlowly = { pass, givenUp: !record };   // for the tests: the last writing in pieces, and whether it was given up
    if (pass !== keepPass) return;   // given up for another keeping, which has its own end
    keepWriting = null;
    if (record) kept(record);
    else if (work === w) { keepCost = performance.now() - t0; progressChanged(); }   // the review changed under it: again, in a moment
  }, () => { if (pass === keepPass) keepWriting = null; });
}
/** The review may have changed (it is asked at every drawing of it): if it has since it was last kept, it is kept again in a moment, the longer the larger it is. */
function progressChanged() {
  if (!work || (keptMark?.work === work && keptMark.sig === progressSig())) return;
  if (!unkeptSince) unkeptSince = performance.now();
  if (keepWriting?.work === work && keepWriting.sig === progressSig()) return;   // it is being written out as it stands
  if (!keepTimer) keepTimer = setTimeout(keepProgress, Math.min(5000, Math.max(250, keepCost * 10)));
}
// The page going (a reload, a tab closed or put in the background): what was to be kept in a moment, or was being
// written out in pieces, is kept now, at once.
const keepBeforeLeaving = () => { progressChanged(); if (keepTimer || keepWriting) keepProgress(true); };
window.addEventListener('pagehide', keepBeforeLeaving);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') keepBeforeLeaving(); });
/** "Keep my working data" changed: turned off, what was kept between visits is cleared at once; the review open is kept again where it now may be. */
function progressKeepChanged() {
  if (!permissions.keepWorkingData()) keptProgress.forgetKept();
  if (work && (keepTimer || keepWriting || ['kept', 'restored', 'reopened'].includes(keptSaid?.kind))) keepProgress();
  if (!permissions.keepWorkingData()) reviewOffer(null);   // nothing is kept between visits now, so nothing is offered
}
/** What is kept of the review open is cleared ("Clear what is kept"); the page's own review stays, and is kept again from its next change. */
async function clearProgress(all = false) {
  clearTimeout(keepTimer); keepTimer = 0; keepPass++; keepWriting = null; unkeptSince = 0;   // and a writing under way is given up: it would keep what is being cleared
  const w = work;
  try { if (all) await keptProgress.forgetAll(); else if (w) await keptProgress.forget(reviewKey(w)); } catch { /* none kept */ }
  if (work !== w) return;
  markProgress(); offeredFile = null;
  if (w && (!all || keptSaid)) sayKept({ kind: 'cleared' });
}
const clearAllProgress = () => clearProgress(true);
$('review-kept-clear').onclick = async () => { await clearProgress(); $('save-review').focus(); };
$('review-kept-use').onclick = () => { if (offeredFile && !busy && !looking) resume(offeredFile, { useKept: true }); };
// A review kept here and never saved, offered as the page opens (review-progress.js latestOffer: a match review begun
// outside a workflow, holding what no file has): a card above step 1, with when it was left and how far it had gone,
// and three ways on: open it (it is put back as it was kept, with no file chosen), not now (it stays kept, and is
// offered at the next visit), or discard it (it is cleared from this browser). Nothing is offered with "keep working
// data" off, to a page that has a review or a workflow, or of a review a workflow holds (the workflow brings its own back).
function reviewOffer(record, said = '') {
  const O = REVIEW_KEPT.offer;
  reviewOffered = record || null;
  $('review-offer').hidden = !record;
  $('review-offer-said').textContent = said; $('review-offer-said').hidden = !said;
  state.reviewOffer = record ? { key: record.key, name: record.name, at: record.at, reviewed: record.reviewed, total: record.total } : null;
  state.reviewOfferSaid = said || null;
  if (!record) return;
  $('review-offer-h').textContent = O.heading; $('review-offer-what').textContent = O.what(record);
  $('review-offer-open').textContent = O.open; $('review-offer-later').textContent = O.later; $('review-offer-discard').textContent = O.discard;
}
async function reviewOfferAtStart() {
  try {
    if (!permissions.keepWorkingData()) return;
    if (await whenReady === false) return;
    await methodos.takenUp();                     // a workflow taken up brings its own review back
    let r = null;
    try { r = await keptProgress.latestOffer(); } catch { /* none kept */ }
    if (r && !work && !methodos.following() && permissions.keepWorkingData()) reviewOffer(r);
  } finally { state.reviewOfferChecked = true; }   // for the tests: whether there is an offer has been settled
}
$('review-offer-open').onclick = async () => {
  const r = reviewOffered;
  if (!r || busy || looking) return;
  // Read again: it may have been cleared, or gone further in another tab, since it was offered.
  let now = null;
  try { now = await keptProgress.get(r.key); } catch { /* none kept */ }
  if (!now) { reviewOffer(null, REVIEW_KEPT.offer.gone); return; }
  reviewOffer(null);
  $('result').hidden = true; $('others-title').value = '';
  beginReview(now.work, now.name);
  unsaved = 1;   // no file has it: it counts as not saved, as when it was decided
  markProgress();
  sayKept({ kind: 'reopened', where: keptWhere(), at: now.at, reviewed: now.reviewed, key: now.key });
  $('review').scrollIntoView({ block: 'start' });
  reviewAgainstFiles(now.work);
};
$('review-offer-later').onclick = () => { reviewOffer(null, REVIEW_KEPT.offer.laterSaid); $('files-h').focus({ preventScroll: true }); };
$('review-offer-discard').onclick = async () => {
  const r = reviewOffered;
  if (!r) return;
  try { await keptProgress.forget(r.key); } catch { /* none kept */ }
  reviewOffer(null, REVIEW_KEPT.offer.discarded(r.name));
  $('files-h').focus({ preventScroll: true });
};
reviewOfferAtStart();
const REVIEW_HELD = new Set(['lookup', 'lookup.levels', 'review', 'wikidata.items', 'apply', 'relate.containment']);
const REVIEWER_KEY = 'plato-tools.reviewer';
/**
 * The reviewer remembered, checked again on load by the engine's own rule (checkReviewer), as before a
 * save: a name, and an ORCID only if it is one. What is kept here can be written by any page of the
 * site's origin (DEVELOPERS.md, "The shared origin"), so an ORCID that is not one is dropped, not shown.
 */
function remembered() {
  let r;
  try { r = JSON.parse(localStorage.getItem(REVIEWER_KEY)); } catch { return {}; }
  if (!r || typeof r !== 'object' || typeof r.name !== 'string') return {};
  const out = { name: r.name };
  if (typeof r.orcid === 'string') { try { checkReviewer({ name: r.name, orcid: r.orcid }); out.orcid = r.orcid; } catch { /* not an ORCID: dropped */ } }
  return out;
}
function remember() {
  const r = reviewer() || {};
  if (r.orcid && reviewerProblem()) delete r.orcid;   // an ORCID that is not one is not remembered
  try { localStorage.setItem(REVIEWER_KEY, JSON.stringify(r)); } catch {}
}
/** The reviewer, as a PLATO contributor ({ name, orcid? }), or null until a name is given. */
function reviewer() {
  const name = $('reviewer').value.trim();
  // An ORCID is recorded in full, as a web address; one given as its sixteen digits is written so.
  let orcid = $('orcid').value.trim();
  if (/^\d{4}-\d{4}-\d{4}-\d{3}[\dX]$/.test(orcid)) orcid = 'https://orcid.org/' + orcid;
  return name ? { name, ...(orcid ? { orcid } : {}) } : null;
}
/** What is wrong with the reviewer given, in words, or null: the engine's own rule (checkReviewer), so the page never saves what a resumed review would refuse. */
function reviewerProblem() {
  const r = reviewer();
  if (!r) return null;
  try { checkReviewer(r); return null; } catch (e) { return /@/.test(e.message) ? e.message : W.badOrcid; }
}
// The lists of qualifiers (engine/krisis/qualifiers.js), a checkbox each in the options, with its
// language, "unmeasured" where it is, and what it holds; those on by default are checked.
$('qualifier-lists').innerHTML = `<legend>${escapeHtml(W.qualifierLegend)}</legend>`
  + QUALIFIER_LISTS.map((l) => `<label><input type="checkbox" name="qualifiers" value="${escapeHtml(l.id)}"${l.on ? ' checked' : ''}> ${escapeHtml(W.qualifierList(l))}</label>`
    + `<small>${escapeHtml(l.description)}</small>`).join('')
  + `<small>${escapeHtml(W.qualifierNote)}</small>`;
function matchOptions() {
  const num = (id) => { const v = parseFloat($(id).value); return Number.isFinite(v) ? v : undefined; };
  const qualifiers = [...document.querySelectorAll('#qualifier-lists input[name="qualifiers"]:checked')].map((b) => b.value);
  return { threshold: num('threshold'), maxDistanceKm: num('max-distance'), qualifiers, othersTitle: $('others-title').value.trim() || undefined };
}
/** What is wrong with the matching options, in the engine's own words (checkMatchOptions), or null. */
function matchProblem() { try { checkMatchOptions(matchOptions()); return null; } catch (e) { return e.message; } }
/** Say plainly why something cannot be done, where results are shown. */
function refuse(message) {
  resultOf(null);
  $('result').hidden = false; $('saves').innerHTML = ''; $('report').innerHTML = '';
  $('summary').innerHTML = `<span class="warn">${escapeHtml(message)}</span>`;
  Object.assign(state, { phase: 'error', error: message });
}
async function resume(file, { useKept = false } = {}) {
  let w;
  try { w = readWork(await file.text()); } catch (e) { refuse(e.message); return; }
  // What this browser keeps of this review's progress (review-progress.js onOpen): changed after everything the file
  // records, it is put back (the page reloaded, or come back to); not, the file is shown and what is kept is offered
  // ("Use what is kept": useKept). So too when this review is the one on the page now: its file was chosen over it.
  let found = { action: 'none', record: null };
  if (keepTimer || keepWriting) keepProgress(true);   // the review open now may be this one: what is read of it is then its latest
  const open = !!work && reviewKey(work) === reviewKey(w);
  try { found = progressOnOpen(w, await keptProgress.get(reviewKey(w)), { use: useKept, open }); } catch { /* none kept */ }
  const restored = found.action === 'restore';
  if (restored) w = found.record.work;
  $('result').hidden = true;
  // The other dataset's title typed for an earlier match is not this review's: put away, it cannot be taken for this one's at finishing.
  $('others-title').value = '';
  beginReview(w, file.name);
  // What was put back is in no file yet: it counts as not saved, as when it was decided.
  if (restored) unsaved = Math.max(1, found.differing);
  markProgress();
  if (found.record) {
    const r = found.record;
    sayKept({ kind: restored ? 'restored' : found.action === 'offer' ? 'offered' : 'kept', where: keptWhere(), at: r.at, reviewed: r.reviewed, key: r.key, ...(found.action === 'none' ? {} : { fileReviewed: found.fileReviewed }) });
    offeredFile = found.action === 'offer' ? file : null;
  }
  reviewAgainstFiles(w);
}
/** A review opened is set against the files chosen now: made from others, it is still opened, with a warning; with none chosen, it says so. */
async function reviewAgainstFiles(w) {
  if (!files.length) { showWarning(W.noDatasetYet); return; }
  if (!readable(input)) { showWarning(W.notRecognisedYet); return; }
  // A table of places is shown as the review read it, by the matching kept in the work file (or by the guess, if it keeps none).
  if (isTable(input)) { columns = null; state.columns = null; gateOnColumns(); requestColumns(w.match_parameters.columns, workName); reviewColumnsAsked = columnsAsked; }
  try { const differ = await filesDiffer(w.subjects, files); showWarning(differ.length ? W.differs(differ) : ''); } catch { showWarning(''); }
}
function beginReview(w, name, { focus = true } = {}) {
  if (keepTimer || keepWriting) keepProgress(true);   // the review this one takes the place of, as it stood
  work = w; workName = name || workName; basisFor = null; findFor = null; allDone = false; unsaved = 0; handedOver = 0;
  exportedSet = null; earlierSets = []; candidatesStatus('');
  lastDecision = null; browsing = null; openFolds.clear(); tallied = null; searchedAgain = null;
  wikidata.reset();   // Krisis: Wikidata items (#36): a new review, nothing of the last one's kept
  // Krisis: what a Finish does with an earlier answer in a draft, as the review last chose (withdraw.js).
  for (const r of document.querySelectorAll('input[name="draft-answers"]')) r.checked = r.value === (work.draft_answers || 'withdraw');
  order = placeOrder(); lastBulk = null;
  cursor = Math.min(Math.max(0, work.cursor || 0), Math.max(0, order.length - 1));
  // A place with no candidates has nothing to review: start at the first that has some.
  if (order.length && !candidatesOf(work, order[cursor]).length) cursor = Math.max(0, order.findIndex((iri) => candidatesOf(work, iri).length));
  if (isPlain() && order.length && !toDecide(order[cursor])) { const i = order.findIndex(toDecide); if (i >= 0) cursor = i; }
  if (!work.reviewer?.name && !reviewer()) { const r = remembered(); $('reviewer').value = r.name || ''; $('orcid').value = r.orcid || ''; }
  if (work.reviewer?.name && !reviewer()) { $('reviewer').value = work.reviewer.name; $('orcid').value = work.reviewer.orcid || ''; }
  $('review').hidden = false; showWarning('');
  // The matching of columns a review is finished by is the one shown when it begins: after Match, the one it was matched by.
  reviewColumnsAsked = 0; reviewMapping = isTable(input) && columns ? mappingText(columnOptions()) : undefined;
  lockColumns();
  askName(!reviewer() && order.length > 0);
  markProgress(); offeredFile = null; sayKept(null);   // nothing of it is kept yet: its first change is
  reviewOffer(null);   // a review is on the page now: the one kept from before is no longer offered (it stays kept)
  goTo(cursor, focus);
}
function showWarning(text) { $('review-warning').textContent = text; $('review-warning').hidden = !text; }
let afterName = null;   // what the name was asked for, done once it is given
function askName(show, why, then = null) {
  const f = $('review-who'); f.hidden = !show; afterName = show ? then : null;
  if (show) { $('review-name').value = $('reviewer').value; if (why) showWarning(why); $('review-name').focus(); }
}
const undecided = (iri) => candidatesOf(work, iri).findIndex((c) => !c.decision);
// A place still to decide has candidates, none of them decided; one with no candidates has nothing to decide.
// (In a scholar-facing workflow, one still open: with some set aside and others not yet judged, it is still to decide.)
const toDecide = (iri) => (isPlain() ? tally().at.get(iri) === 'open' : !isReviewed(work, iri) && candidatesOf(work, iri).length > 0);
/** Where each place stands (krisis/tally.js), read once until the review changes. */
let tallied = null;
function tally() {
  const key = progressSig();
  if (tallied?.work !== work || tallied.key !== key) tallied = { work, key, ...tallyOf(work) };
  return tallied;
}
function goTo(i, focus = true) {
  cursor = i; basisFor = null; findFor = null;
  const u = order.length ? undecided(order[cursor]) : -1;
  current = u < 0 ? 0 : u;
  render(focus);
}
/** The next (step 1) or previous (step -1) place the filter shows, or null. */
function step(dir) {
  const show = $('review-filter').value;
  for (let i = cursor + dir; i >= 0 && i < order.length; i += dir) if (show === 'all' || (show === 'none' ? tally().at.get(order[i]) === 'none' : toDecide(order[i]))) return i;
  return null;
}
function move(dir) {
  lastDecision = null;
  const i = step(dir);
  allDone = i === null && dir > 0 && $('review-filter').value === 'undecided' && !order.some(toDecide);
  if (i !== null) goTo(i); else render(true);
}
// When the page last went on by itself to another place: a key pressed before the reader can have seen it (typed ahead, or
// pressed twice) was meant for the place before, and decides nothing here.
let wentAt = -Infinity;
const UNSEEN = 700;
/** On to the next place still to decide, from here round to the first (a scholar-facing workflow); with none left, that is said. */
function onward() {
  if ($('review-filter').value !== 'undecided') { const i = step(1); if (i !== null) return goTo(i); }
  const k = order.findIndex((iri, i) => i > cursor && toDecide(iri)), i = k >= 0 ? k : order.findIndex(toDecide);
  allDone = i < 0;
  if (i >= 0) goTo(i); else render(true);
  wentAt = performance.now();
}
function decideOn(id, kind, basis) {
  if (isPlain() && !reviewer()) return askName(true, W.nameNeeded, () => { if (candidatesOf(work, order[cursor]).some((c) => c.id === id)) decideOn(id, kind, basis); });
  const cands = candidatesOf(work, order[cursor]), was = [decisionOf(work, id)];
  decide(work, id, kind, { identityType: kind === 'distinct' ? 'exactMatch' : $('identity-type').value, basis });
  unsaved++;
  basisFor = null;
  const u = undecided(order[cursor]);
  allDone = false;
  if (isPlain()) {
    // One suggestion accepted answers for the place: on to the next, with what was decided said there, and Undo.
    const iri = order[cursor], c = cands.find((x) => x.id === id);
    lastDecision = kind && (kind === 'match' || u < 0) ? { iri, was, what: kind === 'match' ? CARD.lastSame(candLabel(c), cands.length > 1 ? cands.indexOf(c) + 1 : 0, toldBy(c, cands.length > 1)) : W.decision(c.decision).replace(/^You decided: /, '') } : null;
    if (lastDecision) return onward();
  }
  if (kind && u < 0) return move(1);   // every candidate of this place decided: on to the next
  current = kind ? u : Math.max(0, cands.findIndex((c) => c.id === id));
  render(true);
}
// ---- The review in a scholar-facing workflow (Map your data): each place headed by what its own row says, its suggestions
// numbered on a small map, two answers for each, and the rest of what is known under Details ------------------------
let lastDecision = null, browsing = null;   // the decision just moved on from ({ iri, was, what }: was, the decisions as they stood before it); the review looked at place by place although nothing was found
const openFolds = new Set();                // the Details open, by suggestion ('place:…' for a place's own), kept open when the review is drawn again
const candLabel = (c) => c?.other?.label || work.places[c?.candidate_candidate]?.label || c?.candidate_candidate || '';
const countryNames = (() => { let d = null; try { d = new Intl.DisplayNames(['en-GB'], { type: 'region' }); } catch { /* the codes alone */ } return (codes) => (codes || []).map((c) => { try { return d?.of(c) || c; } catch { return c; } }); })();
/** What a place is called besides its name: its row in the table (a working id made of it), or its own id; null for an address of its own. */
function placeId(iri) {
  if (!iri.startsWith(STAND_IN_BASE)) return null;
  let id = iri.slice(STAND_IN_BASE.length).replace(/^.*\//, '');
  try { id = decodeURIComponent(id); } catch { /* as it stands */ }
  const row = /^row-(\d+)$/.exec(id), at = work.places[iri]?.given?.find(([k]) => k === 'row')?.[1];
  return row ? (at ? CARD.sheetRow(at) : CARD.row(Number(row[1]))) : id ? CARD.id(id) : null;
}
const givenHtml = (place) => (place.given?.some(([k]) => k !== 'row') ? `<dl class="given">${place.given.filter(([k]) => k !== 'row').map(([k, v]) => `<div><dt>${escapeHtml(givenLabel(k))}</dt><dd>${escapeHtml(v)}</dd></div>`).join('')}</dl>` : '');
const foldHtml = (key, summary, body, open = false) => `<details class="review-more" data-fold="${escapeHtml(key)}"${open || openFolds.has(key) ? ' open' : ''}><summary>${escapeHtml(summary)}</summary>${body}</details>`;
const noteForm = (c) => `<form class="note" data-id="${escapeHtml(c.id)}"><label>${escapeHtml(RW.noteLabel)} <input type="text" name="note" value="${escapeHtml(c.note || '')}" autocomplete="off"></label>`
  + `<button type="submit">${escapeHtml(RW.noteSave)}</button></form>`;
const flagButton = (c) => `<button type="button" data-act="flag" data-id="${escapeHtml(c.id)}" aria-pressed="${!!c.flagged}">${escapeHtml(c.flagged ? RW.flagged : RW.flag)}</button>`;
const basisForm = (c, d) => (basisFor === c.id ? `<form class="basis" data-id="${escapeHtml(c.id)}"><label for="basis-input">${escapeHtml(W.basisLabel)}</label>`
  + `<input id="basis-input" type="text" value="${escapeHtml(d?.basis || '')}" autocomplete="off">`
  + `<button type="submit" class="primary">Record as different places</button><button type="button" data-act="cancel-basis">Cancel</button>`
  + `<p class="warn" id="basis-warn" hidden>${escapeHtml(W.basisNeeded)}</p></form>` : '');
/** What tells a suggestion from the others: its country, its kind, what WHG says of it (but for the country again), how far it is from the place's own point. */
/** WHG's description of a suggestion, less the country's code it begins with (the card says the country): '' where there is nothing else. */
const describedAs = (c, most = 140) => { const said = String(c.gazetteer?.description || '').trim().replace(/^Countr(y|ies):\s*[A-Z]{2}(\s*,\s*[A-Z]{2})*\s*(;\s*|$)/, ''); return said.length > most ? `${said.slice(0, most - 1)}…` : said; };
/** What tells a suggestion from another of its name, for the line that says it was chosen: WHG's description, or (`several` there) where it is. */
const toldBy = (c, several) => { const p = (c.other || work.places[c.candidate_candidate])?.point; return describedAs(c, 60) || (several && Array.isArray(p) ? W.point(p) : ''); };
function factsOf(c) {
  const o = c.other || work.places[c.candidate_candidate] || {};
  return [countryNames(o.ccodes).join(', '), candidateTypes(c).map(kindName).filter(Boolean).join(', '), describedAs(c),
    Number.isFinite(c.distance_km) ? CARD.apart(c.distance_km) : ''].filter(Boolean).join(' · ');
}
function plainCandidateHtml(c, i, all) {
  const o = c.other || work.places[c.candidate_candidate] || {}, d = c.decision, id = escapeHtml(c.id);
  const btn = (act, text, more = '') => `<button type="button"${more} data-act="${act}" data-id="${id}" aria-pressed="${d?.kind === act}">${escapeHtml(text)}</button>`;
  const country = c.lookup ? countryCheck(work.places[c.candidate_source], c) : null, clear = c.lookup && guardOf(c).pass;
  const tie = clear && [...guardedPlan().tied, ...guardedPlan().named].some((t) => t.id === c.id);
  // Two that read the same are told apart by where they are, one from the other.
  const from = namedApart(all.map((x) => ({ name: `${candLabel(x)}|${factsOf(x)}`, at: (x.other || work.places[x.candidate_candidate])?.point })))[i];
  const pointOf = (x) => (x.other || work.places[x.candidate_candidate])?.point, under = sameSpot(all.map(pointOf))[i];
  const facts = [factsOf(c), under ? CARD.sameSpot(under) : from ? CARD.from(from) : '', c.lookup && !Array.isArray(pointOf(c)) ? CARD.nowhere : ''].filter(Boolean);
  return `<li class="candidate${i === current ? ' current' : ''}${d ? ' decided' : ''}" data-id="${id}" tabindex="-1"${i === current ? ' aria-current="true"' : ''}>`
    + `<div class="cand-row"><div class="cand-what"><h4><span class="n cand-n">${i + 1}</span>${escapeHtml(o.label || c.candidate_candidate)}</h4>`
    + (facts.length ? `<p class="facts">${escapeHtml(facts.join(' · '))}</p>` : '')
    + (c.far ? `<p class="far">${escapeHtml(LW.far(lookupOf(c.lookup)?.parameters?.maxDistanceKm ?? 50))}</p>` : '')
    + (country?.agrees === false ? `<p class="far">${escapeHtml(CARD.elsewhere(country))}</p>` : '')
    + (clear && !tie && !d ? `<p class="badge good">${escapeHtml(CARD.clear)}</p>` : '')
    + (d ? `<p class="decision">${escapeHtml(W.decision(d))}</p>` : '') + '</div>'
    + `<div class="acts">${btn('match', CARD.same, d ? '' : ' class="primary"')}${btn('not-this', CARD.not)}`
    + (d ? `<button type="button" data-act="undo" data-id="${id}">${escapeHtml(CARD.undo)}</button>` : '') + '</div></div>'
    + basisForm(c, d)
    + foldHtml(c.id, CARD.details, (W.names(o.label, o.names) ? `<p>${escapeHtml(W.names(o.label, o.names))}</p>` : '')
      + `<p>${escapeHtml(OWN_REVIEW.facts(c))}; ${escapeHtml(W.point(o.point))}</p>`
      + (c.lookup ? gazetteerHtml(c, { far: false }) + guardHtml(c, { tie: false }) : otherHtml(c))
      + `<p class="iri">${escapeHtml(c.candidate_candidate)}</p>`
      + `<div class="acts">${btn('distinct', CARD.distinct)}${flagButton(c)}</div><p class="acts-hint">${escapeHtml(DECISION_HINT)}</p>` + noteForm(c))
    + '</li>';
}
/** The suggestions of the place with a point, and the place's own, for the map: null when there is nothing to show on one. */
function mapOf(place, cands) {
  const at = (p) => (Array.isArray(p) && p.length === 2 && p.every(Number.isFinite) && Math.abs(p[1]) <= 85 ? p : null);
  const items = cands.map((c, i) => ({ n: i + 1, id: c.id, at: at((c.other || work.places[c.candidate_candidate])?.point), label: `${i + 1}: ${candLabel(c)}` })).filter((x) => x.at);
  return items.length ? { own: at(place.point), items } : null;
}
// The map is made when it is first shown, once, and put back into its place at each drawing of the review. It is shown from the
// start in a scholar-facing workflow (whose reader cannot read coordinates in degrees), and when asked for outside one.
let mapWanted = null, mapMade = null, mapNode = null;
const mapShown = () => mapWanted ?? isPlain();
const mapHtml = (m) => (m ? `<div class="review-map-box"><button type="button" class="link" data-act="map" aria-expanded="${mapShown()}">${escapeHtml(mapShown() ? CARD.map.hide : CARD.map.show)}</button><div id="review-map-slot"></div></div>` : '');
function drawMap(m) {
  const slot = $('review-map-slot');
  if (!slot || !m || !mapShown()) { state.reviewMap = null; return; }
  if (!mapNode) {
    mapNode = document.createElement('div'); mapNode.className = 'review-map';
    mapNode.innerHTML = '<div class="review-map-canvas" role="group"></div><p class="note" role="status"></p>';
    mapNode.firstChild.setAttribute('aria-label', CARD.map.label);
  }
  const canvas = mapNode.firstChild, said = mapNode.lastChild;
  slot.append(mapNode);
  const pick = (id) => { const i = candidatesOf(work, order[cursor]).findIndex((c) => c.id === id); if (i < 0) return; current = i; render(false); $('review-place').querySelector(`li.candidate[data-id="${CSS.escape(id)}"]`)?.focus(); };
  const show = (made) => { if (!mapNode.isConnected) return; const now = mapOf(work.places[order[cursor]] || {}, candidatesOf(work, order[cursor])); if (!now) return; made.show({ ...now, onPick: pick }); said.textContent = CARD.map.key(!!now.own, made.farOf(now)); state.reviewMap = { phase: 'ready', own: now.own, markers: made.markers() }; };
  if (!mapMade) {
    said.textContent = CARD.map.loading; state.reviewMap = { phase: 'loading' };
    mapMade = import('./krisis/review-map.js').then((x) => x.reviewMap(canvas, CARD.map.noWebgl)).then((api) => { window.__review_map = api.map; return { api }; }, (e) => ({ why: e?.message || String(e) }));
  }
  mapMade.then(({ api, why }) => {
    canvas.hidden = !api;
    if (api) return show(api);
    if (why !== CARD.map.noWebgl) mapMade = null;   // not loaded (the connection, say): tried again when the review is next drawn
    said.textContent = CARD.map.failed(why); state.reviewMap = { phase: 'failed', why };
  });
}
/** Whether a whole lookup has been answered and nothing was suggested for any place. */
const nothingFound = () => { const t = tally(); return t.total > 0 && !looking && t.none === t.total; };
/** What a search again, with every form of the names, would ask for these places: how many queries (0 while it cannot be said). */
function searchesFor(iris) { try { const svc = lookupService(); return svc.problem ? 0 : planFor(svc, lookupOptions({ places: 'all', only: iris, allNames: true, variants: true }), gathered?.places ?? null).preview.queries; } catch { return 0; } }
const noneOf = () => order.filter((iri) => tally().at.get(iri) === 'none');
function drawNone() {
  const box = $('review-none'), t = isPlain() && order.length ? tally() : null;
  const again = t && searchedAgain, some = t && work.lookups?.length && !looking && t.none < t.total && (t.none || again);
  box.hidden = !some;
  if (!some) { box.replaceChildren(); return; }
  const none = noneOf(), first = none.slice(0, 6), may = mayLookUp(lookupService()), untried = none.filter((iri) => !triedAgain(iri));
  box.innerHTML = (again ? `${escapeHtml(CARD.foundAgain(again.found.map((iri) => work.places[iri]?.label || iri), again.asked))} ` : '');
  if (none.length) box.innerHTML += `${escapeHtml(again ? CARD.stillNone : CARD.someNone)} `
    + first.map((iri) => `<button type="button" class="link" data-to="${escapeHtml(iri)}">“${escapeHtml(work.places[iri].label || iri)}”</button>`).join(', ')
    + (none.length > first.length ? ` ${escapeHtml(CARD.andMore(none.length - first.length))}` : '') + '.'
    + (may && untried.length ? ` <button type="button" data-again="none">${escapeHtml(CARD.tryNone(untried.length))}</button>` : '');
}
let searchedAgain = null;   // what searching again for places with no suggestion came to: { asked, found }
/** Whether a place has been searched for already by every form of its names. */
const triedAgain = (iri) => (work.lookups || []).some((l) => l.parameters?.variants && l.parameters?.allNames && l.queries?.[iri]?.state === 'answered');
function zeroHtml() {
  const n = searchesFor(order), scoped = !isEmptyScope(scopeUi?.current()), may = mayLookUp(lookupService());
  return `<div class="review-zero"><h3 id="review-subject">${escapeHtml(CARD.zero(order.length))}</h3>${searchedAgain ? `<p>${escapeHtml(CARD.foundAgain([], searchedAgain.asked))}</p>` : ''}<p>${escapeHtml(CARD.zeroWhy(scoped))}</p><div class="review-foot">`
    + (may && n && !order.every(triedAgain) ? `<button type="button" data-again="all">${escapeHtml(CARD.again(n))}</button>` : '')
    + (scoped ? `<button type="button" data-again="scope">${escapeHtml(CARD.scope)}</button>` : '')
    + `<button type="button" class="primary" data-again="without">${escapeHtml(CARD.without)}</button>`
    + `<button type="button" class="link" data-again="browse">${escapeHtml(CARD.oneByOne)}</button></div></div>`;
}
$('review').addEventListener('click', (e) => {
  const to = e.target.closest('button[data-to]'), b = e.target.closest('button[data-again]');
  if (to) { const i = order.indexOf(to.dataset.to); if (i >= 0) { allDone = false; goTo(i); } return; }
  if (!b || busy || looking) return;
  const what = b.dataset.again;
  if (what === 'none' || what === 'all') lookUp({ only: what === 'all' ? [...order] : noneOf().filter((iri) => !triedAgain(iri)), allNames: true, variants: true });
  else if (what === 'scope') scopeUi?.open();
  else if (what === 'without') $('finish').click();
  else if (what === 'browse') { browsing = work; $('review-filter').value = 'all'; goTo(0); }
});
$('review-place').addEventListener('toggle', (e) => { const k = e.target.dataset?.fold; if (k) openFolds[e.target.open ? 'add' : 'delete'](k); }, true);
function plainPlaceHtml(iri, place, cands) {
  const id = placeId(iri), open = tally().at.get(iri) === 'open';
  const find = lookupPlaceHtml(iri, place), more = `place:${iri}`;
  const others = tally().open > (open ? 1 : 0), tie = guardedPlan().tied.find((t) => cands.some((c) => c.id === t.id)), named = guardedPlan().named.find((t) => t.place === iri);
  return (lastDecision && work.places[lastDecision.iri] ? `<p class="review-last">${escapeHtml(CARD.last(work.places[lastDecision.iri].label || lastDecision.iri, lastDecision.what))} <button type="button" class="link" data-act="undo-last">${escapeHtml(CARD.undo)}</button></p>` : '')
    + (allDone ? `<div class="review-all-done"><p class="good">${escapeHtml(W.allDone)}</p>${workflowStep?.op === 'review' ? `<button type="button" data-again="without">${escapeHtml(goOnLabel())}</button>` : ''}</div>` : '')
    + `<div class="subject"><h3 id="review-subject">${escapeHtml(place.label || iri)}</h3>` + (id ? `<p class="row-of">${escapeHtml(id)}</p>` : '')
    + givenHtml(place) + (W.names(place.label, place.names) ? `<p>${escapeHtml(W.names(place.label, place.names))}</p>` : '')
    + placeRegionHtml(iri, place) + refCheckHtml(place) + '</div>'
    + (cands.length ? '' : find) + (tie && open ? `<p class="namesakes">${escapeHtml(GW.namesakes(tie.count, tie.region))}</p>` : '')
    + (named && open ? `<p class="namesakes">${escapeHtml(CARD.otherNamed(cands.findIndex((c) => c.id === named.other) + 1, named.name))}</p>` : '') + mapHtml(mapOf(place, cands))
    + (cands.length ? `<ol class="candidates">${cands.map((c, i) => plainCandidateHtml(c, i, cands)).join('')}</ol>` : '')
    + `<div class="review-foot">${open && cands.length > 1 ? `<button type="button" data-act="none-of">${escapeHtml(CARD.noneOf)}</button>` : ''}`
    + (open && others ? `<button type="button" data-act="later">${escapeHtml(CARD.later)}</button>` : '') + (open && !others && tally().total > 1 ? `<p class="note last-open">${escapeHtml(CARD.lastOpen)}</p>` : '') + '</div>'
    + foldHtml(more, CARD.placeDetails, `<p>${escapeHtml(W.point(place.point))}</p><p class="iri">${escapeHtml(iri)}</p>` + rowStateHtml(place) + (cands.length ? find : ''), findFor === iri);
}
/** The one button at the review's end: at the review step it saves and goes on, and says how many; at the step that saves, it is that step's. */
function goOnLabel() {
  const n = work ? work.candidates.filter((c) => c.decision?.kind === 'match' && Object.hasOwn(work.places, c.candidate_source)).length : 0;
  // Where another step of the reader's own comes before the decisions are saved (Wikidata), the button only goes on to it.
  if (!['apply', 'relate.containment'].includes(workflowStep?.next)) return CARD.goOn;
  return n ? CARD.save(n) : work && savesSomething() ? CARD.saveDecisions : CARD.without;
}
/** Whether there is anything for "Save your decisions" to write: a match, a difference recorded, a place left out, or an earlier save to change. */
const savesSomething = () => work.candidates.some((c) => c.decision && c.decision.kind !== 'not-this') || Object.values(work.places).some((p) => p.rowState === 'exclude') || !!work.finished;
function finishWords(plain = isPlain()) {
  const note = $('finish-note'), reviewing = plain && workflowStep?.op === 'review';
  if (plain) $('finish').textContent = reviewing ? goOnLabel() : PLAIN_FINISH.button;
  // Not the thing to press first while there is everything still to decide.
  const lead = !(reviewing && work && tally().open && !savesSomething());
  // At the review it is under the step's title, where every step has its one button, once there is something to save or
  // nothing left to decide; until then, and elsewhere, at the review's end, as a way on without matches.
  const above = lead && reviewing && !!work && !$('review').hidden && !document.body.hasAttribute('data-review-zero');
  for (const e of [$('finish'), note]) put(e, above ? $('step-own') : null);
  $('step-own').hidden = !$('step-own').children.length;
  $('finish').classList.toggle('primary', lead);
  // Until then it is the clear matches, where there are any (the panel of them drawn or not yet).
  $('bulk-accept')?.classList.toggle('primary', reviewing && !$('finish').classList.contains('primary'));
  note.textContent = reviewing && work && tally().open ? CARD.still : ''; note.hidden = !note.textContent;
  $('review-from').hidden = !plain || !work?.lookups?.length || document.body.hasAttribute('data-review-zero'); $('review-from').textContent = CARD.whg;
}
// "Save my 8 matches and go on" says the review done in the workflow, which then saves the decisions by itself
// (src/methodos/page.js, carryOn), or first asks about the places still open.
let goingOn = false, drawnAt = null;
function saveAndGoOn() {
  if (savesSomething() && !reviewer()) return askName(true, W.nameNeeded);
  const problem = reviewerProblem(); if (problem) return showWarning(problem);
  showWarning('');
  goingOn = true;   // until the workflow has gone on (or said why not): a second press would do the next step too
  document.querySelector('input[name="review-output"][value="dataset"]').checked = true;   // the usual choice, which the next steps need; the other is offered at the step that saves
  $('methodos-done').click();
}
/** At each drawing of the workflow's step: the review's button and what it shows follow it. */
function reviewAtStep() {
  finishWords();
  if (!isPlain()) return;
  const op = workflowStep?.op;
  if (goingOn) setTimeout(() => { goingOn = false; }, UNSEEN);
  // What is drawn at the review step alone (nothing found for any place; the button under "You have decided…") is drawn again on coming to it, or leaving it.
  if (work && drawnAt !== op && !$('review').hidden) redrawReview();
}
/**
 * The page opened again (a reload, a visit another day) at a step that is about the review: the review the workflow kept is
 * opened by itself, as "Open the review" does. Only then: a project opened later brings its own review, with its own decisions.
 */
async function reopenReview() {
  if (await whenReady === false) return;
  await methodos.takenUp();
  if (isPlain() && !work && !busy && !looking && LOOKUP_STEPS[workflowStep?.op]) { methodos.openEarlier(); return; }   // a lookup gone back to: what was found and decided is there to be added to
  const b = $('methodos-open-review');
  if (isPlain() && !work && !busy && !looking && ['review', 'wikidata.items', 'apply', 'relate.containment'].includes(workflowStep?.op) && !b.hidden && !b.closest('[hidden]')) b.click();
}
reopenReview();
/** The page has gone into, or out of, a scholar-facing workflow with a review open: drawn again in its words, what the page is doing left as it was. */
function redrawReview() {
  foldHow();
  if (!work || $('review').hidden) return;
  const phase = state.phase; tallied = null; render(false); state.phase = phase;
}
// How a match is recorded, the order of the places and the keys: in a scholar-facing workflow in one fold, closed (nothing in it need be touched), and outside one where they were.
const howMarks = new Map();
function foldHow() {
  const plain = isPlain(), box = $('review-how'), body = $('review-how-body');
  for (const node of [$('identity-type').closest('.field'), $('review-order')?.closest('.field'), document.querySelector('.bulk-as'), document.querySelector('.review-keys')]) {
    if (!node) continue;
    if (plain && node.parentElement !== body) { const mark = document.createComment('how'); node.before(mark); howMarks.set(node, mark); body.append(node); }
    if (!plain && node.parentElement === body) { howMarks.get(node).replaceWith(node); howMarks.delete(node); }
  }
  box.hidden = !plain; if (!plain) box.open = false;
  $('review-how-summary').textContent = CARD.how;
}
function render(focus) {
  const box = $('review-place');
  const p = reviewProgress(work), plain = isPlain();
  $('review-progress').textContent = W.progress(plain ? tally() : p, order.length ? cursor + 1 : 0);
  if (plain && $('review-how').hidden) foldHow();
  drawnAt = workflowStep?.op;
  $('review-prev').disabled = step(-1) === null; $('review-next').disabled = $('review-skip').disabled = step(1) === null;
  Object.assign(state, { phase: 'reviewing', work, review: { cursor, subject: order[cursor] || null, current, filter: $('review-filter').value, ...p } });
  $('finish-cites').textContent = (isPlain() ? plainCites : LW.cites)(citedSources());   // Krisis: gazetteer lookup, one attestation per source
  progressChanged();   // kept in this browser, if it has changed (review-progress.js)
  if (isPlain()) queueMicrotask(() => methodos.reviewChanged?.());   // what a scholar-facing workflow says of it
  drawBulk();   // Krisis × Methodos
  drawRegions();   // Krisis: region review
  wikidata.refresh();   // Krisis: Wikidata items (#36)
  drawNone(); finishWords();
  if (!order.length) { box.innerHTML = `<p>${escapeHtml(W.none)}</p>`; return; }
  const iri = order[cursor], place = work.places[iri] || {}, cands = candidatesOf(work, iri);
  const typed = keepTyped(iri), notes = keepNotes(box, document.activeElement);   // Krisis × Methodos: a note half-typed
  const zero = plain && workflowStep?.op === 'review' && browsing !== work && nothingFound(), map = zero ? null : mapOf(place, cands);
  document.body.toggleAttribute('data-review-zero', zero); finishWords();
  box.innerHTML = zero ? zeroHtml() : plain ? plainPlaceHtml(iri, place, cands) : (allDone ? `<p class="good">${escapeHtml(W.allDone)}</p>` : '')
    + `<div class="subject"><h3 id="review-subject">${escapeHtml(place.label || iri)}</h3>`
    + (W.names(place.label, place.names) ? `<p>${escapeHtml(W.names(place.label, place.names))}</p>` : '')
    + `<p>${escapeHtml(W.point(place.point))}</p>` + placeRegionHtml(iri, place) + `<p class="iri">${escapeHtml(iri)}</p>` + givenHtml(place) + refCheckHtml(place) + rowStateHtml(place) + lookupPlaceHtml(iri, place) + '</div>' + mapHtml(map)
    + (hasLookups() ? groupedHtml(cands)
      : `<p>${escapeHtml(W.candidates(cands.length))}</p><ol class="candidates">` + cands.map((c, i) => candidateHtml(c, i)).join('') + '</ol>');
  drawMap(map);
  restoreTyped(typed); restoreNotes(box, notes);
  drawPermission();   // Krisis: gazetteer lookup
  // A form newly opened takes the focus; one redrawn (by a lookup's batch) has it back only if it had it.
  if (findFor === iri) { if (!typed.find || typed.find.focused) $('find-query')?.focus(); return; }
  if (basisFor) { if (!typed.basis || typed.basis.focused) $('basis-input')?.focus(); return; }
  if (!$('review-who').hidden) { $('review-name').focus(); return; }   // while the name is asked, it keeps the focus
  if (notes.some((n) => n.focused) && box.contains(document.activeElement)) return;   // a note being typed keeps it
  if (focus) box.focus({ preventScroll: false });
  // Another place come to from the foot of a long one, as on a phone: from its name down, clear of the strip (styles.css, scroll-margin-top).
  if (focus && isPlain() && placeAt !== iri && box.getBoundingClientRect().top < (parseFloat(getComputedStyle(box).scrollMarginTop) || 0)) box.scrollIntoView({ block: 'start', behavior: 'auto' });
  placeAt = iri;
}
let placeAt = null;   // the place last drawn
/**
 * What is typed in the find form or the basis field that render() is about to draw again (each batch
 * of a lookup redraws the place): its text, where the cursor is, and whether it has the focus, kept
 * only when the same form is drawn again (the same place's find, the same candidate's basis).
 */
function keepTyped(iri) {
  const one = (el, same) => (el && same ? { value: el.value, start: el.selectionStart, end: el.selectionEnd, focused: document.activeElement === el } : null);
  const f = $('find-query'), b = $('basis-input');
  return { find: one(f, findFor === iri && f?.form?.dataset.for === iri), basis: one(b, basisFor && b?.form?.dataset.id === basisFor) };
}
function restoreTyped(typed) {
  for (const [id, t] of [['find-query', typed.find], ['basis-input', typed.basis]]) {
    const el = $(id);
    if (!el || !t) continue;
    el.value = t.value;
    if (t.focused) { el.focus({ preventScroll: true }); try { el.setSelectionRange(t.start, t.end); } catch {} }
  }
}
/**
 * A candidate of the other dataset: why it was ranked down, when its kind of place conflicts with yours
 * (work.js kindOfCandidate), and the other places of yours it is already accepted for (acceptedFor). Neither
 * holds a decision back.
 */
function otherHtml(c) {
  const fit = kindOfCandidate(work, c);
  const yours = fit.place && (fit.place.label || fit.place.id), theirs = fit.candidate && fit.candidate.id;
  const also = acceptedFor(work, c).map((iri) => work.places[iri]?.label || iri);
  return (fit.fit === 'conflict' ? `<p class="kind-why warn" data-fit="conflict">${escapeHtml(W.kindConflict(theirs, yours))}</p>` : '')
    + (also.length ? `<p class="accepted-for">${escapeHtml(W.acceptedFor(also))}</p>` : '');
}
function candidateHtml(c, i) {
  const o = c.other || (Object.hasOwn(work.places, c.candidate_candidate) ? work.places[c.candidate_candidate] : {}), d = c.decision, id = escapeHtml(c.id);
  const btn = (act, text, key) => `<button type="button" data-act="${act}" data-id="${id}" aria-pressed="${d?.kind === act}">${text}${i === current && key ? ` <kbd>${key}</kbd>` : ''}</button>`;
  return `<li class="candidate${i === current ? ' current' : ''}${d ? ' decided' : ''}" data-id="${id}" tabindex="-1"${i === current ? ' aria-current="true"' : ''}>`
    + `<h4><span class="n">${i + 1}</span>${escapeHtml(o.label || c.candidate_candidate)}</h4>`
    + (W.names(o.label, o.names) ? `<p>${escapeHtml(W.names(o.label, o.names))}</p>` : '')
    + `<p class="facts">${escapeHtml(W.facts(c))}; ${escapeHtml(W.point(o.point))}</p>`
    + (c.lookup ? gazetteerHtml(c) + guardHtml(c) : otherHtml(c))
    + `<p class="iri">${escapeHtml(c.candidate_candidate)}</p>`
    + `<p class="decision">${escapeHtml(W.decision(d))}</p>`
    + `<div class="acts">${btn('match', 'Same place', 'a')}${btn('not-this', 'Not this one', 'n')}${btn('distinct', 'Different places', 'd')}`
    + (d ? `<button type="button" data-act="undo" data-id="${id}">Undo</button>` : '')
    + flagButton(c) + '</div>'
    + (i === current ? `<p class="acts-hint">${escapeHtml(DECISION_HINT)}</p>` : '')
    + noteForm(c) + basisForm(c, d) + '</li>';
}
function openBasis(id) { basisFor = id; current = Math.max(0, candidatesOf(work, order[cursor]).findIndex((c) => c.id === id)); render(); }
$('review-place').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-act]'); if (!b || busy) return;
  // The second press of a double click falls on the place gone on to, under the same pointer: it decides nothing there.
  if (isPlain() && e.detail > 1 && e.timeStamp < wentAt + UNSEEN) return;
  const { act, id } = b.dataset;
  if (act === 'match' || act === 'not-this') decideOn(id, act);
  else if (act === 'distinct') openBasis(id);
  else if (act === 'undo') decideOn(id, null);
  else if (act === 'cancel-basis') { basisFor = null; render(true); }
  else if (act === 'map') { mapWanted = !mapShown(); render(false); $('review-place').querySelector('button[data-act="map"]')?.focus(); }
  else if (act === 'later') { lastDecision = null; onward(); }
  else if (act === 'none-of') {
    const iri = order[cursor];
    if (!reviewer()) return askName(true, W.nameNeeded, () => { if (order[cursor] === iri) $('review-place').querySelector('button[data-act="none-of"]')?.click(); });
    const ids = candidatesOf(work, iri).filter((c) => !c.decision).map((c) => c.id);
    const was = ids.map((x) => decisionOf(work, x));
    for (const x of ids) decide(work, x, 'not-this', {});
    unsaved++; basisFor = null; lastDecision = { iri, was, what: CARD.lastNone };
    onward();
  } else if (act === 'undo-last') {
    if (!lastDecision) return;
    const { iri, was } = lastDecision; lastDecision = null; allDone = false;
    for (const x of was) decideAgain(work, x);   // the answer there before, if there was one
    unsaved++;
    goTo(Math.max(0, order.indexOf(iri)));
  } else if (act === 'flag') { const c = work.candidates.find((x) => x.id === id); flag(work, id, !c?.flagged); unsaved++; render(false); }
});
$('review-place').addEventListener('submit', (e) => {
  e.preventDefault();
  if (e.target.matches('form.note')) return keepNote(e.target);   // Krisis × Methodos
  if (!e.target.matches('form.basis')) return;   // Krisis: gazetteer lookup has a form of its own here
  const basis = $('basis-input').value.trim();
  if (!basis) { $('basis-warn').hidden = false; $('basis-input').focus(); return; }
  decideOn(e.target.dataset.id, 'distinct', basis);
});
$('review-place').addEventListener('keydown', (e) => { if (e.key === 'Escape' && basisFor) { basisFor = null; render(true); } else if (e.key === 'Escape' && findFor) { findFor = null; render(true); } });
// The keys act only while the review is shown, and never while typing (or choosing from a list).
document.addEventListener('keydown', (e) => {
  if ($('review').hidden || !$('review').getClientRects().length || busy || !work || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.target.closest?.('input, textarea, select, [contenteditable]')) return;
  if (e.target.closest?.('#lookup, form.find-form, #regions')) return;   // Krisis: nor in the lookup panel, token field and all, nor in the region review
  const cands = order.length ? candidatesOf(work, order[cursor]) : [], c = cands[current];
  const k = e.key;
  if (k === 'j' || k === 's') move(1);
  else if (k === 'k') move(-1);
  // A decision is one press: a key held down makes none, and in a scholar-facing workflow nor does one meant for the place
  // before, or on a place that has its answer (its buttons change it).
  else if (/^[and1-9]$/.test(k) && (e.repeat || (isPlain() && (e.timeStamp < wentAt + UNSEEN || tally().at.get(order[cursor]) !== 'open' || (/[1-9]/.test(k) ? cands[+k - 1] : c)?.decision)))) { /* not taken */ }
  else if (k === 'a' && c) decideOn(c.id, 'match');
  else if (/^[1-9]$/.test(k) && cands[+k - 1]) { current = +k - 1; decideOn(cands[current].id, 'match'); }
  else if (k === 'n' && c) decideOn(c.id, 'not-this');
  else if (k === 'd' && c) openBasis(c.id);
  else return;
  e.preventDefault();
});
$('review-prev').onclick = () => move(-1);
$('review-next').onclick = $('review-skip').onclick = () => move(1);
$('review-filter').onchange = () => {
  allDone = false;
  // "places with no suggestion" goes to the first of them: the place on the page is not one.
  const first = $('review-filter').value === 'none' && tally().at.get(order[cursor]) !== 'none' ? order.findIndex((iri) => tally().at.get(iri) === 'none') : -1;
  if (first >= 0) goTo(first); else render();
};
$('review-who').onsubmit = (e) => {
  e.preventDefault();
  const name = $('review-name').value.trim(); if (!name) return;
  $('reviewer').value = name; remember(); const then = afterName; askName(false); showWarning(''); render(true);
  then?.();   // the answer pressed before the name was given
  if (isPlain() && workflowStep?.op === 'apply') finishReview();   // asked for by the saving, which goes on with it
};
for (const id of ['reviewer', 'orcid']) $(id).addEventListener('change', () => { remember(); if (isPlain() && work && !$('review').hidden) { if (reviewer()) askName(false); render(false); } });
{ const r = remembered(); $('reviewer').value = r.name || ''; $('orcid').value = r.orcid || '';
  // Written back as checked (remembered), so that an ORCID that is not one is not kept, nor listed in the panel; nothing usable, nothing kept.
  try { if (localStorage.getItem(REVIEWER_KEY) !== null) { if (r.name) localStorage.setItem(REVIEWER_KEY, JSON.stringify(r)); else localStorage.removeItem(REVIEWER_KEY); } } catch {} }
$('save-review').onclick = () => {
  if (!work) return;
  const problem = reviewerProblem(); if (problem) return showWarning(problem);
  work.cursor = cursor;
  const who = reviewer(); if (who) work.reviewer = who;
  saveBlob(new Blob([serialiseWork(work)], { type: 'application/json' }), workName);
  Object.assign(state, { reviewSaved: workName });
  unsaved = 0; handedOver = 0; saves++;
  progressChanged();   // what is kept in this browser is the review as saved (the file may not have been: a save can be cancelled)
};
$('finish').onclick = () => {
  if (!work) return;
  if (isPlain() && goingOn) return;
  if (isPlain() && workflowStep?.op === 'review') return saveAndGoOn();
  finishReview();
};
function finishReview() {
  if (!readable(input)) return showWarning(files.length ? W.notRecognisedAtFinish : W.noDataset);
  if (!reviewer()) return askName(true, W.nameNeeded);
  const problem = reviewerProblem(); if (problem) return showWarning(problem);
  work.cursor = cursor; work.reviewer = reviewer();
  // Said, not acted on: the review's saved address is what Finish writes for.
  showWarning(baseDiffers(work, $('base').value) || '');
  // With the regions, each answer must say which suggestion it answers: in a scholar-facing workflow the list of them is made
  // here, without a word or a file to keep (it can be saved from the fold at the review's end), and the step is one press.
  if (isPlain() && workflowStep?.op === 'relate.containment' && unexported(work)) { const why = exportSuggestions({ quietly: true }); if (why) return showWarning(why); }
  start('apply', document.querySelector('input[name="review-output"]:checked').value);
}
// Krisis: the suggestions exported as a candidate set (engine/krisis/candidates.js), made here on the
// page from the work object, which then stores each candidate's address (saved with the review). The
// earlier sets given are left out of it, and Finish passes both to apply.
let exportedSet = null, earlierSets = [];
function candidatesStatus(text, warn = false) { const p = $('candidates-status'); p.textContent = text; p.hidden = !text; p.classList.toggle('warn', warn); }
$('earlier-candidates').onclick = () => $('earlier-candidates-file').click();
$('earlier-candidates-file').onchange = async (e) => {
  const chosen = [...e.target.files]; e.target.value = '';
  if (!chosen.length) return;
  try { earlierSets = await Promise.all(chosen.map(async (f) => readCandidateSet(await f.text(), f.name))); candidatesStatus(KRISIS_CANDIDATES.earlierGiven(earlierSets.length)); }
  catch (err) { earlierSets = []; candidatesStatus(err.message, true); }
  state.earlierCandidateSets = earlierSets.map((s) => s.candidateSet['@id']);
};
$('export-candidates').onclick = () => { if (work && !busy) exportSuggestions(); };
/** The export: a file saved and said, or `quietly`, only the addresses it gives the review's suggestions. Returns why it could not be made, or null. */
function exportSuggestions({ quietly = false } = {}) {
  let x;
  // A table converted under a base address is that dataset (as Agora takes it): with no address of its
  // own, its candidates are exported for the base address given in Options, and the review keeps it.
  // With no base address, a review with regions (minted under the temporary stand-in base, with the places) is exported for that base: minting moves it to the real one.
  const typed = datasetAddress($('base').value);
  const forBase = !work.subjects.uri && (typed || (Object.keys(work.regions || {}).length > 0 && STAND_IN_BASE));
  if (forBase) Object.assign(work.subjects, { uri: forBase, uriFrom: typed ? 'base' : 'stand-in' });
  // Every suggestion in the list last made: that list again, as it was (its date and its address), not another of the same.
  const last = work.candidate_sets?.at(-1), again = last && work.candidates.every((c) => c.iri?.startsWith(`${last['@id']}#`)) ? { setIri: last['@id'], issued: last.issued } : {};
  try { x = exportCandidates(work, { previousSets: earlierSets, ...again }); }
  catch (err) { if (forBase) { delete work.subjects.uri; delete work.subjects.uriFrom; } if (err?.name !== 'DataError') throw err; candidatesStatus(err.message, true); return err.message; }
  work = x.work; exportedSet = x.set;
  if (quietly) return null;
  const { problems, counted } = summary(x.report, 'candidates');
  candidatesStatus(isPlain() ? plainExported(x.report.counts) : `${problems} ${counted} ${KRISIS_CANDIDATES.saveReviewToo}`);
  const name = workName.replace(/\.krisis\.json$/i, '').replace(/\.json$/i, '') + '.candidates.json';
  if (x.set) saveBlob(new Blob([serialiseCandidateSet(x.set)], { type: 'application/json' }), name);
  Object.assign(state, { candidates: { setIri: x.setIri, leftOut: x.leftOut, set: x.set, name: x.set ? name : null } });
  render();
  return null;
}
// ---- Krisis × Methodos (#28): WHG's guards, the bulk accept, flags, notes and row states ------------------
// Nothing is accepted for the reviewer: the bulk accept runs only when its button is pressed, takes the
// identity type chosen beside it (closeMatch by default), and can be undone at once (undoBatch, which
// keeps any decision changed since). The order "WHG's guards first" puts the places with a candidate
// that passes first; the candidates of a place keep their own order.
let lastBulk = null;
// planGuarded() reads every candidate: drawn on every render(), it is worked out again only when the
// work may have changed (another work, a decision or flag or row state since, a save, a lookup's batch).
let bulkPlan = null;
function guardedPlan() {
  const key = `${unsaved}|${saves}|${work.candidates.length}|${(work.lookups || []).length}`;
  if (bulkPlan?.work !== work || bulkPlan.key !== key) bulkPlan = { work, key, plan: planGuarded(work) };
  return bulkPlan.plan;
}
/** The places in the order chosen. */
function placeOrder() { return $('review-order')?.value === 'guards' ? guardsFirst(work, reviewPlaces(work)) : reviewPlaces(work); }
/** The order again (a lookup's batch, a new order chosen), the place on screen kept. */
function reorder() { const at = order[cursor]; order = placeOrder(); const i = order.indexOf(at); if (i >= 0) cursor = i; }
function drawBulk() {
  const box = $('review-bulk');
  if (!box) return;
  if (!box.firstChild) {
    // Each label with its own list in one .field, and the button with the list that says what it accepts as: a row that wraps never parts them.
    box.innerHTML = `<span class="field"><label for="review-order">${escapeHtml(GW.orderLabel)}</label><select id="review-order">`
      + Object.entries(GW.orders).map(([k, t]) => `<option value="${k}">${escapeHtml(t)}</option>`).join('') + '</select></span>'
      + '<span class="field"><button id="bulk-accept" type="button"></button>'
      + `<span class="bulk-as field"><label for="bulk-type">${escapeHtml(GW.typeLabel)}</label><select id="bulk-type">`
      + ['closeMatch', 'exactMatch', 'related'].map((t) => `<option value="${t}"${t === 'closeMatch' ? ' selected' : ''}>${escapeHtml($('identity-type').querySelector(`option[value="${t}"]`)?.textContent || t)}</option>`).join('') + '</select></span></span>'
      + '<p id="bulk-clear" class="note" hidden></p><p id="bulk-result" aria-live="polite"></p><div id="bulk-list" class="bulk-list" hidden></div>';
    $('bulk-type').addEventListener('change', () => { if (isPlain()) drawBulk(); });
    $('review-order').onchange = () => { reorder(); render(false); };
    $('bulk-accept').onclick = bulkAccept;
    $('review-bulk').addEventListener('click', (e) => { if (e.target.id === 'bulk-undo') bulkUndo(); else if (e.target.dataset.undoOne) undoOne(e.target.dataset.undoOne); });
  }
  const plan = guardedPlan(), n = plan.accept.length;
  const plain = isPlain();
  // Said again at each drawing, in the words of the page as it now is.
  document.querySelector('label[for="review-order"]').textContent = GW.orderLabel; document.querySelector('label[for="bulk-type"]').textContent = GW.typeLabel;
  for (const o of $('review-order').options) o.textContent = GW.orders[o.value];
  if (plain) foldHow();
  $('bulk-accept').textContent = GW.accept(n);
  $('bulk-accept').disabled = !n || busy || !!looking;
  $('bulk-accept').hidden = plain && !n;
  $('bulk-clear').hidden = !plain || !n; $('bulk-clear').textContent = plain && n ? `${savedAs($('bulk-type').value, n)} ${GW.clear}` : '';
  // What the press accepted, by its candidates, not by the batch their decisions name: one confirmed since, by hand, is a decision of its own, and still a match.
  const res = $('bulk-result'), of = plain && lastBulk?.ids ? work.candidates.filter((c) => lastBulk.ids.has(c.id)) : [], mine = of.filter((c) => c.decision?.kind === 'match');
  if (of.length && lastBulk.undone === undefined && of.every((c) => !c.decision)) lastBulk = { ...lastBulk, undone: of.length };   // each taken back by itself
  drawAccepted(mine);
  if (lastBulk?.undone !== undefined) res.textContent = GW.undone(lastBulk.undone);
  else if (lastBulk) {
    res.innerHTML = (lastBulk.batch ? `${escapeHtml(GW.accepted(plain ? mine.length : lastBulk.accepted))} ${!plain || mine.some((c) => c.decision.batch === lastBulk.batch) ? `<button type="button" id="bulk-undo" class="link">${escapeHtml(GW.undo)}</button> ` : ''}` : `${escapeHtml(GW.none)} `)
      + escapeHtml(GW.leftOut(lastBulk.leftOut, lastBulk.several, lastBulk.tied, lastBulk.flagged, lastBulk.named));
  } else res.textContent = plain ? '' : GW.leftOut(plan.leftOut, plan.several, plan.tied.map((t) => t.count), plan.flagged.length, plan.named.length);
}
/** In a scholar-facing workflow, what the one press accepted: each place, the record it was matched to, and an Undo of its own; the first six in sight. */
function drawAccepted(mine) {
  const box = $('bulk-list'), was = box.contains(document.activeElement);
  box.hidden = !mine.length; if (!mine.length) { box.replaceChildren(); return; }
  const open = box.querySelector('details')?.open ? ' open' : '';
  // Two of the table's places of one name are told apart by their rows, as their cards are.
  const nameAt = (iri) => work.places[iri]?.label || iri, times = new Map(); for (const iri of Object.keys(work.places)) times.set(nameAt(iri), (times.get(nameAt(iri)) || 0) + 1);
  const row = (c) => { const iri = c.candidate_source, name = nameAt(iri), apart = times.get(name) > 1 ? placeId(iri) : null, place = apart ? CARD.apart(name, apart) : name, told = toldBy(c, false);
    return `<li>${escapeHtml(CARD.acceptedAs(place, candLabel(c), name))}${told ? ` <span class="note">(${escapeHtml(told)})</span>` : ''} <button type="button" class="link" data-undo-one="${escapeHtml(c.id)}" aria-label="${escapeHtml(CARD.undoOne(place))}">${escapeHtml(CARD.undo)}</button></li>`; };
  box.innerHTML = `<ul>${mine.slice(0, 6).map(row).join('')}</ul>` + (mine.length > 6 ? `<details${open}><summary>${escapeHtml(CARD.moreAccepted(mine.length - 6))}</summary><ul>${mine.slice(6).map(row).join('')}</ul></details>` : '');
  if (was) (box.querySelector('button') || $('bulk-undo'))?.focus({ preventScroll: true });
}
/** One of them taken back, by itself: its place is to decide again, and is shown. */
function undoOne(id) {
  const c = work?.candidates.find((x) => x.id === id); if (!c || busy || looking) return;
  decide(work, id, null); unsaved++; allDone = false; tallied = null;
  reorder(); const i = order.indexOf(c.candidate_source); if (i >= 0) goTo(i, false); else render(false);
}
function bulkAccept() {
  if (!work || busy || looking) return;
  if (!reviewer()) return askName(true, W.nameNeeded, isPlain() ? bulkAccept : null);
  const problem = reviewerProblem(); if (problem) return showWarning(problem);
  lastBulk = acceptGuarded(work, { reviewer: reviewer(), identityType: $('bulk-type').value });
  if (lastBulk.batch) lastBulk.ids = new Set(work.candidates.filter((c) => c.decision?.batch === lastBulk.batch).map((c) => c.id));
  unsaved += lastBulk.accepted;
  Object.assign(state, { bulk: { ...lastBulk } });
  reorder();
  // In a scholar-facing workflow, on to what is left: the place on the page has its answer.
  if (isPlain()) { lastDecision = null; const at = order.findIndex(toDecide); allDone = at < 0; if (at >= 0) goTo(at, false); else render(false); } else render(false);
  $('bulk-undo')?.focus();
}
function bulkUndo() {
  if (!lastBulk?.batch) return;
  const n = undoBatch(work, lastBulk.batch);
  lastBulk = { ...lastBulk, undone: n };
  unsaved++; allDone = false;
  Object.assign(state, { bulk: { ...lastBulk } });
  reorder(); render(false);
}
/** A looked-up candidate's badge: that it passes WHG's guard, and on what; or why not. */
function guardHtml(c, { tie: said = true } = {}) {
  const v = guardOf(c);
  const how = c.gazetteer?.how ? `<p class="gazetteer">${escapeHtml(VW.foundBy(c.gazetteer.query, c.gazetteer.how))}</p>` : '';
  // #31: a passing candidate with namesakes where its place was looked for is left to the reviewer, and says so.
  const tie = v.pass ? guardedPlan().tied.find((t) => t.id === c.id) : null;
  const other = v.pass ? guardedPlan().named.find((t) => t.id === c.id) : null;
  if (!said && (tie || other)) return how + `<p class="badge">${escapeHtml(GW.fails(tie ? 'namesakes' : 'other-name'))}</p>`;   // (said in full at the head of the place)
  return how + (v.pass ? `<p class="badge good">${escapeHtml(GW.passes(v))}</p>` : `<p class="badge">${escapeHtml(GW.fails(v.reason))}</p>`)
    + (tie ? `<p class="badge namesakes">${escapeHtml(GW.namesakes(tie.count, tie.region))}</p>` : '')
    + (other && said ? `<p class="badge namesakes">${escapeHtml(GW.otherNamed(other.name))}</p>` : '');
}
/** The check of the place's own gazetteer address against WHG (lookup.js refCheck), if one was made: flagged when they disagree. */
function refCheckHtml(place) {
  const r = place.ref;
  if (!r || typeof r !== 'object') return '';
  return `<p class="ref-check" data-ref="${escapeHtml(String(r.state))}">${escapeHtml(LW.refCheck(r))}</p>`;
}
/** The place's row state: reconcile (none), keep without reconciling (filter), leave out of the dataset (exclude). */
function rowStateHtml(place) {
  const now = place.rowState || 'reconcile';
  return `<label class="row-state">${escapeHtml(RW.stateLabel)} <select data-row-state>`
    + Object.entries(RW.states).map(([k, t]) => `<option value="${k}"${k === now ? ' selected' : ''}>${escapeHtml(t)}</option>`).join('') + '</select></label>';
}
function keepNote(form) {
  const input = form.querySelector('input[name="note"]'), c = work.candidates.find((x) => x.id === form.dataset.id);
  if (!c || input.value.trim() === (c.note || '')) return;   // nothing new (a change and a focusout both bring it)
  noteOn(work, c.id, input.value); unsaved++; progressChanged();
}
$('review-place').addEventListener('change', (e) => {
  if (!work) return;
  if (e.target.matches('select[data-row-state]')) { setRowState(work, order[cursor], e.target.value === 'reconcile' ? null : e.target.value); unsaved++; render(false); }
  else if (e.target.matches('form.note input[name="note"]')) keepNote(e.target.form);
});
// A note put back after a redraw (restoreNotes) and left without more typing fires no change: kept on leaving it.
$('review-place').addEventListener('focusout', (e) => { if (work && e.target.matches?.('form.note input[name="note"]') && e.target.isConnected) keepNote(e.target.form); });

/** Save something made in the page, not by the engine: as save() does, to disk or as a download. */
async function saveBlob(blob, name) {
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
// The Permissions panel, from the header's button; and the proof that the page's policy is enforced
// (state.canary), without which no other site is asked from this page.
permissions.mount({ state });
// A reload for a permission cannot keep the files chosen here (the browser gives a page no way back to
// a file without the user choosing it again): it says so in the panel first, and may be cancelled.
// A tool that keeps more (Krisis's review) says what it would lose the same way, with onBeforeReload.
// Chora, shown with these files open, keeps them across the reload, and they are chosen here again
// (src/chora/resume.js); while it is starting, or its engine is in another tab, they are lost as on any reload.
// So does a workflow (src/methodos/outputs.js): the table it began with and every file its steps made are kept in this
// browser while working data is kept, and chosen again as it is taken up after the reload, so nothing is said to be lost.
const workflowKeepsFiles = () => !!workflowStep && !!methodos?.id() && permissions.keepWorkingData();
permissions.onBeforeReload(() => {}, { loses: () => (files.length && !(choraShown() && chora?.holds(files)) && !workflowKeepsFiles() ? RELOAD_LOSES.files(files.map((f) => f.name)) : null) });
// (Not the page's own reading of the places, which a change of permission itself sets off and the next load does again: it is no run of the user's.)
permissions.onBeforeReload(() => {}, { loses: () => (busy && !placesWaiting ? RELOAD_LOSES.running : null) });
permissions.onBeforeReload(() => {}, { loses: () => (work && unsaved ? RELOAD_LOSES.review(unsaved) : null) });
// Leaving the page, reloading it or closing the tab (robust-R-02, R-06): the browser asks first, in its own words, while
// a review on screen holds decisions that neither a saved file nor a workflow has, and while a lookup is running, whose
// answers so far are in this page alone; and while the map-image tool has control points that this browser has not kept, or a file made and not
// yet saved (src/georef/app.js, unsaved). A reload for a permission has asked already, in the panel (above), and is let through.
let leaveAsked = false;
const leaveLoses = () => (looking ? 'lookup' : work && !$('review').hidden && unsaved > handedOver ? 'review' : georef?.unsaved() ? 'georef' : null);
permissions.onBeforeReload(() => { leaveAsked = true; });
window.addEventListener('beforeunload', (e) => {
  if (leaveAsked || !leaveLoses()) return;
  e.preventDefault(); e.returnValue = true;
});
// Krisis: gazetteer lookup (online, optional). The places of the dataset are looked up in WHG, or
// another reconciliation service, and what is found is added to the review on screen (or begins one).
// It runs HERE, on the page's thread, never in the worker (which is not under the page's policy), so
// that every request goes through the permissions module, and the token (permissions.token, its one
// keeper; the page holds no copy) goes nowhere but the Authorization header of a request to WHG: not
// into window.__plato, a work file, an address, the console or the words of an error. The page hands
// it to the shared WHG lookup when it changes (setToken; Forget calls clearToken), and never passes it
// anywhere else. The answers are merged into the work object after each batch, so "Save the review"
// works at any moment.
// Send is offered only once the service's permission ('gazetteer', 'whg' or its site) is allowed;
// until then the module's one line ("Needs permission: …", which opens the Permissions panel) is shown
// in its place, and the preview of what would be sent is still shown. A request the module refuses
// stops the lookup (permittedFetch aborts it with the PermissionError, runLookup words it).
let gathered = null, placesWaiting = null, looking = null, findFor = null, afterStop = null;
// What another service's manifest said (manifestSettings), by its address, once a lookup has read it: the preview then shows its type.
const manifests = new Map();
const token = permissions.token;
/** The fetch every lookup is made with, the same function for all (the shared lookup keeps its first): Krisis's and Chora's adoption's. */
const refusedToo = new Set();   // what else stops when a request is refused for want of permission (Chora's adoption: onRefused)
// A request with no answer is sent again by the lookup (gazetteer.js): the same body twice running, which is said while it waits.
let lastSent = null;
const gazetteerFetch = permittedFetch(async (url, init) => {
  const body = init?.body ? String(init.body) : null;
  if (looking && body && body === lastSent && isPlain()) lookupSay(LOOKUP_WORDS.retrying);
  lastSent = body;
  const r = await permissions.fetch(url, init);
  if (r.ok) lastSent = null;
  return r;
}, (e) => { looking?.abort(e); for (const f of refusedToo) f(e); });
/** WHG's lookup: the one shared in the page (one request in flight, whoever asks). */
const whgLookup = () => createLookup({ endpoint: WHG_ENDPOINT, fetch: gazetteerFetch });
/** Whether the permissions module allows a lookup of this service now (allowed, and in this load's policy). */
const mayLookUp = (svc) => !svc.problem && permissions.allowed('gazetteer', gazetteerPermission(svc.service.endpoint));
/**
 * The one line for this service's permission, in `el`: the module's ("Needs permission: …", which opens
 * Permissions; nothing once it is allowed), or, while it is set to Never (where the module says nothing,
 * and a lookup would otherwise just vanish), "Not allowed: … is set to Never in Permissions." with a
 * button that opens the panel at that permission. Drawn again on every change of permission.
 */
function needsLine(el, svc) {
  if (svc.problem) return permissions.unneed(el);
  const subj = gazetteerPermission(svc.service.endpoint), name = svc.whg ? undefined : svc.service.title;
  // Asked of the module in every state, so that the panel lists this service under its name.
  if (permissions.needs(el, 'gazetteer', subj, { name }) !== 'never') return;
  permissions.unneed(el);
  const key = permissions.keyOf('gazetteer', subj), b = document.createElement('button');
  b.type = 'button'; b.className = 'link'; b.textContent = LW.openPermissions;
  b.onclick = () => permissions.open({ focus: key });
  el.dataset.permission = key; el.classList.add('needs-permission'); el.hidden = false;
  el.append(LW.never(name || permissions.nameOf('gazetteer', subj)), ' — ', b);
}
/** The shared lookup takes the keeper's token, or none: at start (a token kept from before) and on every change. */
const passToken = () => { const t = token.get(); if (t) whgLookup().setToken(t); else whgLookup().clearToken(); };
/** The token's part of the panel, drawn from its keeper as Chora's is (src/lib/token-field.js). */
const showTokenState = () => showTokenView(token, { field: $('whg-token'), remember: $('whg-remember'), forget: $('whg-forget'), state: $('whg-token-state') });
/** WHG is the service chosen (its button, or another service's address that is WHG's). */
const whgChosen = () => document.querySelector('input[name="lookup-service"]:checked')?.value !== 'other' || isWhg($('lookup-endpoint').value.trim());
// The region review looks up in WHG whatever service is chosen: when it asks for the token, the field is shown until the service is chosen again.
let tokenAsked = false;
/** The token field and its buttons are shown only while WHG is the service (or the region review asks for the token). */
function showTokenBox() { $('lookup-token').hidden = !(whgChosen() || tokenAsked); }
/** Open the panel at the token field, shown, with the focus in it. */
function focusToken() { if ($('expert').contains($('lookup'))) $('expert').open = true; $('lookup').open = true; tokenAsked = !whgChosen(); showTokenBox(); $('whg-token').focus(); }
/** The review on screen, which a lookup adds to; null when none is (a lookup then begins one). */
const reviewWork = () => (work && !$('review').hidden ? work : null);
const hasLookups = () => !!work && ((work.lookups || []).length > 0 || work.others === null);
const shortName = (service) => (isWhg(service.endpoint) ? LW.whg : service.title);
const lookupOf = (id) => (work.lookups || []).find((l) => l.id === id);
/** Text cleaned of the token, for what the gazetteer module does not word itself (a fault's stack). The module cleans its own errors and a query's. */
const scrub = (text) => { const t = token.get(); return t ? String(text).split(t).join('[token]') : String(text); };
function lookupSay(text, warn = false) { const p = $('lookup-progress'); p.textContent = text; p.classList.toggle('warn', warn); p.classList.remove('failed'); }
/** A lookup that failed, in a scholar-facing workflow: what happened, what to do, and what the service said of it, folded. */
function lookupFailed({ head, rest, details }) {
  const p = $('lookup-progress'), el = (tag, text) => Object.assign(document.createElement(tag), { textContent: text });
  p.replaceChildren(el('strong', head), ` ${rest}`);
  if (details) { const d = document.createElement('details'); d.append(el('summary', LOOKUP_WORDS.details), el('p', details)); p.append(d); }
  p.classList.add('warn', 'failed');
  methodos.reviewChanged?.();
}
/** Whether a lookup of this review has had any answer. */
const anyAnswer = (w) => (w.lookups || []).some((l) => Object.values(l.queries || {}).some((x) => x.state === 'answered'));
function lookupState(more) { state.lookup = { ...(state.lookup || {}), ...more }; }

// Krisis: Wikidata items for the places no gazetteer knows (Issue #36; src/krisis/wikidata-panel.js). The panel
// under the review: its searches and reads go through the permissions module (gazetteer:wikidata), on this
// thread; the dataset's records it plans from come from the worker (wikidata-collect); what it records goes
// into the work object, which "Save the review" saves and Finish writes.
let collecting = null;
function onCollected(data) {
  const c = collecting; collecting = null;
  busy = false; buttons(!!looking);
  c?.resolve(data.records ? { gazetteer: data.gazetteer || {}, records: new Map(data.records) } : null);
}
const wikidata = mountWikidata({
  el: $('wikidata'), state,
  work: () => reviewWork(), workName: () => workName,
  places: async () => { const g = await gatherPlaces(); return g?.places ? g : null; },
  collect: (places) => {
    if (collecting) return collecting.promise;
    if (busy || !readable(input)) return Promise.resolve(null);
    busy = true; buttons(true);
    let resolve;
    const promise = new Promise((r) => { resolve = r; });
    collecting = { promise, resolve };
    const base = $('base').value.trim() || undefined, cols = isTable(input) && columns ? columnOptions() : undefined;
    worker.postMessage({ cmd: 'wikidata-collect', subjects: files, places, options: { base, ...(cols ? { columns: cols } : {}) } });
    return promise;
  },
  reviewer: () => reviewer(), askName: () => askName(true, W.nameNeeded),
  fetch: (controller) => permittedFetch(permissions.fetch, (e) => controller?.abort(e)),
  needsLine: (el, svc) => needsLine(el, svc), mayAsk: (svc) => mayLookUp(svc),
  base: () => $('base').value.trim() || undefined, saveBlob: (blob, name) => saveBlob(blob, name),
  changed: () => { if (!work) return; unsaved++; bulkPlan = null; reorder(); render(false); },
  rerender: () => { if (work) { bulkPlan = null; reorder(); render(false); } },
  busy: () => busy || !!looking,
});

// The places of the dataset, with the links it states, read by the worker (gather()); once per choice of files.
function gatherPlaces() {
  const base = $('base').value.trim() || undefined;
  // A table of places is read by the matching of its columns chosen, as Match reads it.
  // With the levels of its "within" columns (Krisis: region review), as Match sends them.
  const cols = isTable(input) && columns ? columnOptions() : undefined, colsText = cols ? mappingText(cols) : undefined;
  if (gathered && gathered.files === files && gathered.base === base && gathered.cols === colsText) return Promise.resolve(gathered);
  if (placesWaiting) return placesWaiting.promise;
  if (busy || !readable(input)) return Promise.resolve(null);
  busy = true; buttons(true);
  lookupSay(LW.reading);
  let resolve;
  const promise = new Promise((r) => { resolve = r; });
  placesWaiting = { promise, resolve, files, base, cols: colsText };
  worker.postMessage({ cmd: 'places', subjects: files, options: { base, ...(cols ? { columns: cols } : {}) } });
  return promise;
}
function onPlaces(data) {
  const w = placesWaiting; placesWaiting = null;
  busy = false; buttons(!!looking);   // a lookup running keeps them disabled
  if (!looking && hasRegions() && !$('review').hidden && $('regions-level').querySelector('button:disabled')) drawRegions();   // (a review opened again while the places were being read was drawn with its buttons off)
  gathered = { files: w.files, base: w.base, cols: w.cols, subjects: data.subjects || null, places: data.places || null, regions: data.regions || [],
    unaddressed: data.places ? data.report?.counts?.unaddressed || 0 : 0 };   // the places with no id, which no lookup can take (S2, robust-R-07)
  lookupSay('');
  w.resolve(gathered);
}

/** The service chosen: WHG's, or another's by its address (and a template for its candidates' addresses). */
function lookupService() {
  // The dataset's language is WHG's alone: one that is not a code refuses the lookup, as the command line's --lang does.
  if (document.querySelector('input[name="lookup-service"]:checked')?.value !== 'other') { const bad = langProblem(); return bad ? { problem: bad } : { service: serviceOf(WHG_ENDPOINT), whg: true }; }
  const endpoint = $('lookup-endpoint').value.trim();
  let service;
  try { if (!/^https:\/\//i.test(endpoint)) throw new Error(); service = serviceOf(endpoint); } catch { return { problem: LW.badEndpoint }; }
  if (isWhg(endpoint)) { const bad = langProblem(); return bad ? { problem: bad } : { service: serviceOf(WHG_ENDPOINT), whg: true }; }
  const t = $('lookup-iri').value.trim();
  if (t) { try { iriFromTemplate(t); } catch { return { problem: LW.badTemplate }; } }
  return { service, whg: false, template: t || null };
}
function lookupOptions(extra = {}) {
  const km = parseFloat($('lookup-near-km').value), apart = parseFloat($('lookup-disagree-km').value);
  return { places: $('lookup-places').value, allNames: $('lookup-all-names').checked, variants: $('lookup-variants').checked, countries: $('lookup-countries').checked,
    ...(apart > 0 ? { disagreeKm: apart } : {}),
    nearKm: $('lookup-near').checked && km > 0 ? km : null, maxDistanceKm: matchOptions().maxDistanceKm, lang: lookupLang(), scope: scopeUi?.current() ?? null, ...extra };
}
/** The dataset's language, as typed in the lookup panel, or null: the lookup sends WHG its code (whg.js whgLang). */
function lookupLang() {
  const v = $('lookup-lang').value.trim();
  return v && whgLang(v) ? v : null;
}
/** The words refusing the dataset's language when it is typed and is not a code WHG can be sent, or null. */
function langProblem() {
  const v = $('lookup-lang').value.trim();
  return v && !whgLang(v) ? LW.badLang(v) : null;
}
/** Put text into el, the example codes it names (en, la, ang) shown as code, as in the field's label. */
function withCodes(el, text) {
  // Only the words' own phrase, the last in the text (a typed value, quoted before it, is never chipped, even if it holds the phrase).
  const t = String(text), at = t.lastIndexOf(LW.langExamplesText);
  if (at < 0) return el.replaceChildren(t);
  const chip = (code) => { const c = document.createElement('code'); c.className = 'code-chip'; c.textContent = code; return c; };
  const [a, b, c] = LW.langExamples;
  el.replaceChildren(t.slice(0, at), chip(a), ', ', chip(b), ' or ', chip(c), t.slice(at + LW.langExamplesText.length));
}
/**
 * Say beside the field, as it is typed, whether the dataset's language can be sent; not while the
 * typeahead offers languages for what is typed (a name being typed to find its code is not yet wrong),
 * but once it offers none, and when the field is left.
 */
function showLangProblem() {
  const bad = langProblem(), el = $('lookup-lang-problem'), finding = $('lookup-lang').getAttribute('aria-expanded') === 'true';
  withCodes(el, bad && !finding ? bad : ''); el.hidden = !bad || finding;
  $('lookup-lang').setAttribute('aria-invalid', bad ? 'true' : 'false');
}
/**
 * The places a lookup would take and what it would send, planned by runLookup()'s own planLookup, in
 * requests of the size of the lookup that would send them: WHG's shared one (whose size is the first
 * caller's, Chora's perhaps), or for another service the module's default, as lookUp() makes it.
 */
function planFor(svc, opts, places) {
  return planLookup({ lookup: svc.whg ? whgLookup() : null, work: reviewWork(), places,
    options: { ...opts, service: svc.service, type: svc.whg ? undefined : manifests.get(svc.service.endpoint)?.type || undefined } });
}

// Scope's types (each with its narrower ones) can be hundreds of ids: a query shows them as "[241 AAT ids]",
// and the ids themselves are listed once below the queries, folded (what is sent is unchanged).
const shortTypes = (q) => (Array.isArray(q.types) && q.types.length > 3 ? { ...q, types: SCOPE_WORDS.typesElided(q.types.length) } : q);
function typesSent(first) {
  const lists = [...new Set(first.filter((q) => Array.isArray(q.types) && q.types.length > 3).map((q) => q.types.join(' ')))];
  return lists.map((l) => { const ids = l.split(' '); return `<details class="lookup-types"><summary>${escapeHtml(SCOPE_WORDS.typesSent(ids.length))}</summary><code>${escapeHtml(ids.join(', '))}</code></details>`; }).join('');
}
// The choice of places: after a match, those it found nothing for; once a lookup has run, those not answered.
function fillChoices() {
  const sel = $('lookup-places'), want = defaultChoice(reviewWork()), words = isPlain() ? PLAIN_WHICH : LOOKUP_WORDS.choices;
  sel.innerHTML = PLACE_CHOICES.map((k) => `<option value="${k}"${k === want ? ' selected' : ''}>${escapeHtml(words[k])}</option>`).join('');
  foldParts(isPlain());
}
/** The preview: places, queries, requests, the share of WHG's allowance, and the first queries exactly as sent. */
// Each refresh is numbered: one overtaken while it waited for the places draws nothing, so an older
// preview (made before the dataset's language was refused, say) never covers a newer one.
let previewRun = 0;
const existingReview = () => !!reviewWork() && !$('review').hidden;
/**
 * In a scholar-facing workflow, a lookup whose gazetteer is not yet allowed has one button, under the step's title: to allow
 * it (or, set to Never, to open Permissions, where that was said; or, allowed but not yet in this load's policy, to load the
 * page again), with what allowing it does. Elsewhere the module's one line stands (needsLine).
 */
function allowShown(svc) {
  const card = $('lookup-allow-card'), on = isPlain() && !!LOOKUP_STEPS[workflowStep?.op] && !svc.problem && !mayLookUp(svc) && !!svc.whg;
  card.hidden = !on;
  if (!on) return;
  const st = permissions.state('gazetteer', 'whg'), w = ALLOW_WHG[st === 'never' ? 'never' : st === 'allowed' ? 'reload' : 'allow'];
  $('lookup-allow').textContent = w.button; $('lookup-allow-why').textContent = w.why(permissions.keepWorkingData());
  // Allowed by this click and no other, in the one place the page records it (the host's allowWhg, below).
  $('lookup-allow').onclick = () => (st === 'never' ? permissions.open({ focus: permissions.keyOf('gazetteer', 'whg') }) : methodos.allowWhgHere(st !== 'allowed'));
  methodos?.onePrimary?.();
}
async function refreshPreview() {
  const box = $('lookup-preview'), send = $('lookup-send'), run = ++previewRun;
  if (!$('lookup').open) return;
  const svc = lookupService();
  send.disabled = true;
  // Send is offered once the permission allows it; until then, the module's one line in its place.
  needsLine($('lookup-permission'), svc);
  // (In a scholar-facing workflow one button is offered: not Send beside the one that looks up the rest, nor before the regions are settled, nor beside theirs.)
  allowShown(svc);
  send.hidden = !mayLookUp(svc) || (isPlain() && (!$('lookup-resume').hidden || workflowStep?.op === 'lookup.levels' || (hasRegions() && !$('review').hidden)));
  methodos?.onePrimary?.();
  if (svc.problem) { const w = document.createElement('p'); w.className = 'warn'; withCodes(w, svc.problem); box.replaceChildren(w); $('lookup-expert-sent').replaceChildren(); return; }
  if (!readable(input) && !reviewWork()) { box.innerHTML = `<p>${escapeHtml(LW.noDataset)}</p>`; $('lookup-expert-sent').replaceChildren(); return; }
  const g = await gatherPlaces();
  if (run !== previewRun) return;
  const places = g?.places ?? null;
  if (!places && !reviewWork()) { box.innerHTML = `<p class="warn">${escapeHtml(busy ? LW.busy : LW.placesNotRead)}</p>`; return; }
  showRegionOffer(g);   // Krisis: region review
  const planned = planFor(svc, lookupOptions(), places), p = planned.preview;
  const lines = LOOKUP_WORDS.preview(p);
  // In a scholar-facing workflow the queries are in the lookup's fold, under a line of its own.
  const folded = isPlain();
  if (svc.whg) lines.splice(1, 0, LW.share(p.requests, WHG_REQUESTS_A_DAY));
  if (!places) lines.push(LOOKUP_WORDS.linksUnknown);
  // Places the table gave no id are not among `places`: said, with how many, and what to do, where the lookup shows it.
  const noIds = places ? g?.unaddressed || 0 : 0;
  if (noIds && places.length) lines.push(LOOKUP_WORDS.someNoIds(noIds));
  const nothing = noIds && !places.length ? LOOKUP_WORDS.allNoIds(noIds) : LOOKUP_WORDS.noPlaces;
  // The dataset's language, where the preview names it, is shown as code.
  const said = lines.map(escapeHtml).join(' '), at = p.lang ? ` sent as ${escapeHtml(p.lang)}, ` : null;
  // The queries exactly as sent: under the preview's words; in a scholar-facing workflow, in the lookup's fold (plainWords), under a line that says what they are.
  const queries = p.first.length ? `<ol class="lookup-queries">${p.first.map((q) => `<li><code>${escapeHtml(JSON.stringify(shortTypes(q)))}</code></li>`).join('')}</ol>` + typesSent(p.first) : '';
  box.innerHTML = `<p>${at ? said.replace(at, ` sent as <code class="code-chip">${escapeHtml(p.lang)}</code>, `) : said}</p>`
    + (p.first.length ? (folded ? '' : queries) : `<p${nothing === LOOKUP_WORDS.noPlaces ? '' : ' class="warn" id="lookup-no-ids"'}>${escapeHtml(nothing)}</p>`);
  $('lookup-expert-sent').innerHTML = folded && queries ? `<p class="lookup-sent">${escapeHtml(LOOKUP_SENT)}</p>${queries}` : '';
  send.textContent = LW.send(p.queries, shortName(svc.service));
  // In a scholar-facing workflow: what leaves the computer said whole and once, beside the button; the rest folded (plain-steps.js, lookupSends).
  if (folded && p.queries) {
    const keys = [...new Set(planned.queries.flatMap((q) => Object.keys(q.params || {})))];
    const w = lookupSends(p, { keys, whg: !!svc.whg, name: shortName(svc.service), perDay: svc.whg ? WHG_REQUESTS_A_DAY : null, within: hasRegions() && workflowStep?.op === 'lookup' }), para = (t) => (t ? `<p>${escapeHtml(t)}</p>` : '');
    box.innerHTML = `<p class="lookup-sends">${escapeHtml(w.sent)}</p>${para([w.wait, w.cost].filter(Boolean).join(' '))}${para([...w.notes, noIds ? LOOKUP_WORDS.someNoIds(noIds) : ''].filter(Boolean).join(' '))}`
      + `<details class="lookup-more"><summary>Details</summary><ul>${w.details.map((t) => `<li>${escapeHtml(t)}</li>`).join('')}</ul></details>`;
    send.textContent = lookUpButton(p.places, shortName(svc.service));
  }
  send.disabled = !p.queries || !!looking;
  // Gone back to with its answers kept: with nothing left to ask, the way on is "Go on to your suggestions", not a Send of nothing.
  if (isPlain() && !p.queries && existingReview()) { send.hidden = true; methodos?.onePrimary?.(); }
  // `scope`: the keys of the Scope this preview was drawn with, so that a check can wait for the preview of the Scope in force (it is drawn again, asynchronously, after each change).
  lookupState({ preview: { places: p.places, queries: p.queries, requests: p.requests, first: p.first, scope: p.scope?.keys ?? [], noIds } });
}

/**
 * Look places up. With nothing given, as the panel says; `only` (IRIs) for one place from the review
 * screen, with `query` the name to send instead of its label, or `allNames` to send its other names.
 */
async function lookUp({ only = null, query = null, allNames, variants, which, unscoped = false } = {}) {
  if (looking) return;
  if ($('whg-token').value.trim()) commitToken();
  const svc = lookupService();
  if (svc.problem) { $('lookup').open = true; return lookupSay(svc.problem, true); }
  // Not allowed (not decided, or Never): nothing is sent; the panel shows the one line, whose button opens Permissions.
  if (!mayLookUp(svc)) {
    // Methodos: a workflow at its lookup waits for the permission, and says so.
    if (!only) { methodos.began({ op: 'lookup', files }); methodos.ended({ op: 'lookup', waiting: 'the gazetteer to be allowed in the Permissions panel; then look the places up again.' }); }
    $('lookup').open = true; lookupSay('');
    needsLine($('lookup-permission'), svc); allowShown(svc);
    ($('lookup-allow-card').hidden ? $('lookup-permission').querySelector('button') : $('lookup-allow'))?.focus();
    return;
  }
  if (svc.whg && !token.get()) { lookupSay(LW.needToken, true); focusToken(); return; }
  const g = await gatherPlaces();
  const places = g?.places ?? null;
  const existing = reviewWork();
  if (!existing && !g?.subjects) return lookupSay(readable(input) ? LW.placesNotRead : LW.noDataset, true);
  // A name typed for one place is sent instead of its label, and what it finds is added beside the place's candidates (runLookup's query).
  // "Look it up again without Scope" (one place, asked for by the user, never done by itself): nothing of the Scope is sent.
  const opts = lookupOptions({ ...(which ? { places: which } : {}), ...(only ? { places: 'all', only } : {}), ...(allNames !== undefined ? { allNames } : {}), ...(variants !== undefined ? { variants } : {}), ...(only && query ? { query } : {}), ...(only && unscoped ? { scope: null } : {}) });
  let lookup;
  // Another service's candidates' addresses: by the template given, else by its manifest's view.url (read below).
  const template = { template: svc.template ?? null };
  try {
    // WHG's is the shared lookup, which already has the token (passToken); another service is sent none.
    lookup = svc.whg ? whgLookup() : createLookup({ endpoint: svc.service.endpoint, token: null, shared: false, iri: iriVia(template), fetch: gazetteerFetch });
  } catch (e) { return lookupSay(scrub(e.message), true); }
  const w = existing || newWork(g.subjects, { reviewer: reviewer() });
  // Krisis: region review. A plain lookup seeds no regions: they are seeded when the region review is begun
  // (startRegions), so a place looked up here is never shown waiting for regions it was not looked up within.
  const name = existing ? workName : `${(files[0]?.name || 'review').replace(/\.gz$/i, '').replace(/\.[^.]+$/, '')}.krisis.json`;
  const before = new Set(w.candidates.map((c) => c.id));
  const service = shortName(svc.service);
  looking = new AbortController();
  afterStop = null;
  if (!only) methodos.began({ op: 'lookup', files });   // Methodos: a whole lookup is the lookup step's run; one place's is not
  $('lookup-send').disabled = true; $('lookup-stop').hidden = false; $('lookup-resume').hidden = true;
  buttons(true);   // as while the worker runs: Match, Check, Resume and the rest would take the review away under the lookup
  lookupSay(LW.sending(service));
  lookupState({ running: true, done: 0, total: null, stopped: null, summary: null, single: !!only });
  const show = () => {
    if (isPlain() && !only && !existing && !anyAnswer(w)) return;   // nothing answered: there is nothing to review, and no review is opened
    bulkPlan = tallied = null; if (work !== w || $('review').hidden) beginReview(w, name, { focus: false }); else { reorder(); render(false); }
  };
  let result = null, fault = false, settings = null;
  if (!svc.whg) {
    // Its type, and its address template unless one was given, from its manifest (asked for without a token).
    try { settings = await manifestSettings(lookup, { signal: looking.signal }); } catch { settings = null; }
    if (settings?.read) manifests.set(svc.service.endpoint, settings);
    if (settings?.template && !template.template) template.template = settings.template;
  }
  try {
    result = await runLookup({ lookup, work: w, places, options: { ...opts, service: svc.service, ...(settings?.type ? { type: settings.type } : {}) }, signal: looking.signal,
      onBatch: ({ done, total }) => { lookupSay(LW.progress({ done, total }, service)); lookupState({ done, total }); show(); } });
  } catch (e) {
    fault = true;
    console.error('Krisis lookup:', scrub(e?.stack || e?.message || e));
  } finally {
    looking = null;
    $('lookup-stop').hidden = true;
    buttons(busy);
  }
  if (isPlain() && only && variants && !query && result && !result.stopped) { const has = new Set(w.candidates.map((c) => c.candidate_source)); searchedAgain = { asked: only.length, found: only.filter((iri) => has.has(iri)) }; }
  show();
  const stopped = fault ? { kind: 'fault', message: null } : result.stopped;
  const failed = stopped && isPlain() ? LOOKUP_WORDS.failure(stopped, result?.record.counts, service, refusedAt(stopped)) : null;
  // Methodos: the lookup's work, as a file, is the step's result; stopped part-way, it is what the step had done.
  if (!only) {
    const made = new File([serialiseWork(w)], name, { type: 'application/json' });
    const partial = failed && !anyAnswer(w) ? undefined : made;   // (nothing answered: nothing done to begin from)
    if (!stopped) methodos.ended({ op: 'lookup', work: made, report: { errors: 0, items: [] } });
    else if (stopped.kind === 'stopped') methodos.ended({ op: 'lookup', cancelled: true, partial });
    else if (stopped.kind === 'permission') methodos.ended({ op: 'lookup', waiting: 'the gazetteer to be allowed in the Permissions panel; then look the places up again.' });
    else methodos.ended({ op: 'lookup', error: failed?.head || LOOKUP_WORDS.stopped(stopped), partial });
  }
  const said = [];
  if (settings && !settings.read) said.push(LOOKUP_WORDS.noManifest);
  if (result) { const sum = LOOKUP_WORDS.summary(result.record.counts, svc.service.title); said.push(sum.problems, sum.counted); }
  // A stop's message is the gazetteer module's, which it has cleaned of the token.
  if (stopped) said.push(LOOKUP_WORDS.stopped(stopped), LW.kept);
  if (failed) lookupFailed(failed); else lookupSay(said.join(' '), !!stopped);
  lookupState({ running: false, stopped: stopped?.kind || null, summary: failed ? `${failed.head} ${failed.rest}` : said.join(' '), counts: result?.record.counts || null });
  fillChoices();
  // One button to go on with: the places not answered, where some were; else Send, as it was.
  if (stopped && stopped.kind !== 'fault' && !(failed && !anyAnswer(w))) await offerResume(svc);
  await refreshPreview();
  if (stopped?.kind === 'auth') focusToken();   // a field in a closed panel cannot take the focus
  // After one place's lookup, the focus goes to the first new candidate, if any.
  if (only && order[cursor] && only.includes(order[cursor])) {
    const fresh = candidatesOf(work, order[cursor]).findIndex((c) => !before.has(c.id));
    if (fresh >= 0) { current = fresh; render(false); $('review-place').querySelector(`li.candidate[data-id="${CSS.escape(candidatesOf(work, order[cursor])[fresh].id)}"]`)?.focus(); }
  }
}
/**
 * After a stop: Resume takes the places not yet answered, with the same settings. It is shown only while
 * the permission allows a lookup (after a 'permission' stop, not until it is allowed again: called again
 * on every change of permission), so that it is never a button that does nothing.
 */
async function offerResume(svc) {
  const g = await gatherPlaces();
  if (looking) return;   // Send pressed while the places were gathered: Resume stays hidden during the run
  const p = planFor(svc, lookupOptions({ places: 'pending' }), g?.places ?? null).preview;
  const b = $('lookup-resume');
  if (!p.queries) { b.hidden = true; return; }
  afterStop = true;
  b.textContent = isPlain() ? LOOKUP_WORDS.others(p.places) : LW.resume(p.queries); b.hidden = !mayLookUp(svc);
}
/** Give what was typed in the token field (never what a browser filled in: token-field.js), for the tab. */
function commitToken() { giveToken(token, $('whg-token')); }

// Places and candidates on the review screen.
/** The latest lookup's word on a place, or null if it was never looked up. */
function lastQuery(iri) {
  let found = null;
  for (const l of work.lookups || []) if (l.queries[iri]) found = { l, q: l.queries[iri] };
  return found;
}
function lookupPlaceHtml(iri, place) {
  const svc = lookupService(), service = svc.problem ? LW.whg : shortName(svc.service), last = lastQuery(iri);
  const cands = candidatesOf(work, iri).filter((c) => c.lookup && lookupOf(c.lookup)?.service.endpoint === last?.l.service.endpoint);
  // Not allowed (or not decided): no button that would send, and in their place the module's one line,
  // drawn by drawPermission() once the place is on screen. (A service mistyped says so when Find is pressed.)
  const may = !!svc.problem || mayLookUp(svc);
  let out = '';
  if (last && !(last.q.state === 'answered' && cands.length)) {
    out += `<p class="lookup-state${last.q.state === 'answered' ? '' : ' warn'}">${escapeHtml(LW.state(shortName(last.l.service), last.q))}</p>`;
    const others = [...new Set((place.names || []).filter((n) => n && n.trim().toLowerCase() !== (place.label || '').trim().toLowerCase()))];
    if (may && last.q.state === 'answered' && !last.q.found && last.q.sent.length === 1 && others.length) out += `<button type="button" data-look="names">${escapeHtml(LW.tryNames(1 + others.length))}</button> `;
    if (may && last.q.state !== 'answered') out += `<button type="button" data-look="again">${escapeHtml(LW.again)}</button> `;
    // Scope: a place a scoped lookup found nothing for (or could not filter) may be asked again without it, by the user.
    if (may && last.q.scoped?.length && ((last.q.state === 'answered' && !last.q.found) || last.q.failedClosed || last.q.suspect)) out += `<button type="button" data-look="unscoped">${escapeHtml(LW.unscoped)}</button> `;
  }
  if (!may) return `<div class="find">${out}<p class="lookup-permission"></p></div>`;
  out += `<button type="button" data-look="find">${escapeHtml(LW.find(service))}</button>`;
  if (findFor === iri) {
    out += `<form class="find-form" data-for="${escapeHtml(iri)}"><label for="find-query">${escapeHtml(LW.findLabel(lookupLang() ? whgLang(lookupLang()) : null))}</label>`
      + `<input id="find-query" type="text" value="${escapeHtml(place.label || '')}" autocomplete="off" spellcheck="false">`
      + `<button type="submit" class="primary">${escapeHtml(LW.findSend)}</button><button type="button" data-look="cancel">Cancel</button></form>`;
  }
  return `<div class="find">${out}</div>`;
}
/** The module's one line on the review screen, where lookupPlaceHtml() left room for it. */
function drawPermission() {
  const el = $('review-place').querySelector('.find .lookup-permission');
  if (el) needsLine(el, lookupService());
}
/** Candidates grouped by where they came from, each group in the order it was ranked in (never by name). */
function groupedHtml(cands) {
  const groups = [];
  cands.forEach((c, i) => {
    const l = c.lookup ? lookupOf(c.lookup) : null, key = l ? l.service.endpoint : '';
    let g = groups.find((x) => x.key === key);
    if (!g) groups.push(g = { key, title: l ? LW.from(l.service.title) : LW.fromOthers(work.others?.title || c.other?.source?.title || ''), items: [] });
    g.items.push(candidateHtml(c, i));
  });
  // A place with none, that a lookup has had its word on (not found, not answered), says only that.
  if (!cands.length && lastQuery(order[cursor])) return '';
  return `<p>${escapeHtml(LW.candidates(cands.length))}</p>`
    + groups.map((g) => `<section class="source-group" aria-label="${escapeHtml(g.title)}"><h4 class="source">${escapeHtml(g.title)}</h4><ol class="candidates">${g.items.join('')}</ol></section>`).join('');
}
/** What a looked-up candidate adds: far or not, the service's own figures (as its own), and its source's licence. */
// Krisis (#20): the labels of AAT kinds of place, WHG's (GET /types/vocab/, asked once WHG is allowed, and
// kept in this browser for a week by scope-page.js aatLabels), else those Scope bundles for its shortlist.
let kindLabels = { labels: BUNDLED_AAT_LABELS, from: 'bundled', at: null }, kindLabelsAt = 0;
function askKindLabels() {
  if (kindLabels.from !== 'bundled' || Date.now() - kindLabelsAt < 60_000 || !permissions.allowed('gazetteer', 'whg')) return;
  kindLabelsAt = Date.now();
  aatLabels().then((r) => {
    if (r.from === 'bundled') return;
    kindLabels = r; state.kindLabels = { from: r.from, at: r.at, count: r.labels.size };
    if (work && !$('review').hidden) render(false);
  });
}
const aatName = (id) => (typeof id === 'string' && /^aat:\d+$/.test(id) && kindLabels.labels.get(id)) || null;
const kindName = (t) => aatName(t) || typeWord(t);
/**
 * A looked-up candidate's kind of place (#20): each of its types, an AAT id by its label with the id as a
 * code, a source's code as a code; "type unknown" when it has none. Then, when the place says what kind it
 * is, why the candidate was ranked up (of that kind, or narrower) or down (a conflicting kind, never accepted
 * in bulk), as kinds.js kindFit judged it for the ranking.
 */
function kindHtml(c) {
  askKindLabels();
  const types = candidateTypes(c), chip = (t) => `<code class="code-chip">${escapeHtml(t)}</code>`;
  // By its name where there is one (WHG's label for an AAT id; kinds.js typeWord for a Wikidata class or a source's own word),
  // the code small beside it; a code with no name is shown as one, and said to be ("type code").
  const named = kindName;
  const items = types.map((t) => (named(t) ? `<span class="kind-name">${escapeHtml(named(t))}</span> ${chip(t)}` : `<span class="type-code">${escapeHtml(TYPE_CODE)} ${chip(t)}</span>`));
  const place = work.places[c.candidate_source], fit = kindFit(place, types);
  // The place's kind in the dataset's own word where it has one: a type given by address and label is one type.
  const own = Array.isArray(place?.types) && place.types.length === 1 ? place.types[0] : null;
  const theirs = (k) => aatName(k.id) || k.id, yours = (k) => k.label || own || aatName(k.aat) || k.id;
  const why = fit.fit === 'match' ? `<p class="kind-why good">${escapeHtml(LW.kindMatch(theirs(fit.candidate), yours(fit.place)))}</p>`
    : fit.fit === 'conflict' ? `<p class="kind-why warn">${escapeHtml(LW.kindConflict(theirs(fit.candidate), yours(fit.place)))}</p>` : '';
  return `<p class="kind" data-kind="${types.length ? 'known' : 'unknown'}" data-fit="${fit.fit}">${escapeHtml(LW.kindLabel)} `
    + (items.length ? items.join(', ') : `<span class="kind-unknown">${escapeHtml(LW.kindUnknown)}</span>`) + '</p>' + why;
}
/** Whether the candidate is in the country the place's table gives (lookup.js countryCheck); nothing when the table gives none. */
function countryHtml(c) {
  const k = countryCheck(work.places[c.candidate_source], c);
  return k ? `<p class="gazetteer country-hint${k.agrees === false ? ' warn' : ''}" data-agrees="${k.agrees === null ? 'unknown' : k.agrees}">${escapeHtml(LW.country(k))}</p>` : '';
}
function gazetteerHtml(c, { far = true } = {}) {
  const l = lookupOf(c.lookup), g = c.gazetteer || {}, service = l ? shortName(l.service) : LW.whg;
  const km = l?.parameters?.maxDistanceKm ?? 50;
  const lic = licenceOf(l?.attribution ?? null, g.namespace ?? null);
  return kindHtml(c) + (far && c.far ? `<p class="far">${escapeHtml(LW.far(km))}</p>` : '')
    + (LW.figures(g, service) ? `<p class="gazetteer">${escapeHtml(LW.figures(g, service))}</p>` : '')
    + (g.description ? `<p class="gazetteer">${escapeHtml(LW.described(service, g.description))}</p>` : '')
    + countryHtml(c)
    + `<p class="licence${LW.licenceWarns(lic) ? ' warn' : ''}">${escapeHtml(LW.licence(lic))}</p>`;
}
/** The sources the attestations would cite, one per source (identity.js candidateSource, as Finish uses). */
function citedSources() {
  const out = new Map();
  for (const c of work.candidates) {
    if (!c.decision || c.decision.kind === 'not-this') continue;
    const s = candidateSource(work, c);
    out.set(s.title + '\n' + (s['@id'] || ''), s);
  }
  return [...out.values()];
}

$('review-place').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-look]'); if (!b) return;
  const iri = order[cursor], look = b.dataset.look;
  if (look === 'find') { findFor = iri; basisFor = null; render(); }
  else if (look === 'cancel') { findFor = null; render(true); }
  else if (look === 'names') lookUp({ only: [iri], allNames: true });
  else if (look === 'again') lookUp({ only: [iri] });
  else if (look === 'unscoped') lookUp({ only: [iri], unscoped: true });
});
$('review-place').addEventListener('submit', (e) => {
  if (!e.target.matches('form.find-form')) return;
  e.preventDefault();
  const query = $('find-query').value.trim(), iri = order[cursor];
  if (!query) return $('find-query').focus();
  findFor = null;
  lookUp({ only: [iri], query });
});
$('lookup').addEventListener('toggle', () => { if ($('lookup').open) { fillChoices(); refreshPreview(); } });
// One click for "places without a gazetteer link" (lookup.js 'nolink'); the preview then says how many.
$('lookup-only-unlinked').textContent = LW.onlyUnlinked;
$('lookup-only-unlinked').onclick = () => { $('lookup-places').value = 'nolink'; refreshPreview(); };
$('lookup').addEventListener('change', (e) => {
  if (e.target.id === 'whg-token') return commitToken();
  // Another choice than the one that stopped: Send takes it, and "Look up the other …" goes.
  if (isPlain() && e.target.id !== 'whg-token') { afterStop = null; $('lookup-resume').hidden = true; }
  if (e.target.name === 'lookup-service') { document.querySelector('.lookup-other').hidden = e.target.value !== 'other'; tokenAsked = false; showTokenBox(); }
  refreshPreview();
});
$('lookup').addEventListener('input', (e) => {
  if (e.target.id === 'whg-token') return noteInput(e);   // only what is typed or pasted is taken, never a browser's autofill
  if (e.target.id === 'lookup-lang') showLangProblem();
  if (e.target.id === 'lookup-endpoint') showTokenBox();
  if (e.target.type === 'number' || e.target.type === 'url' || e.target.id === 'lookup-iri' || e.target.id === 'lookup-lang') refreshPreview();
});
// Remember my token: the token typed (or the one kept for the tab) is kept in this browser, as the
// Permissions panel's "Remember my token in this browser" does; the field is emptied, and keeps the focus.
// Enter in the token field gives it for the tab (leaving the field does too, by its change event).
$('whg-token').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); commitToken(); } });
$('whg-remember').onclick = () => { rememberToken(token, $('whg-token')); $('whg-token').focus(); };
// Forget: the shared lookup sends no token from its next request, and the keeper forgets it and the
// choice to remember it, so that the panel is as before a token was given. No message: the field's empty
// state says it, and the advice on revoking a token is in the panel's help, not a message on Forget.
$('whg-forget').onclick = () => { forgetToken(token, whgLookup(), $('whg-token')); $('whg-token').focus(); };
// A token given or forgotten (here, in the Permissions panel, or in another tab) goes to the shared lookup.
token.onChange(() => { showTokenState(); passToken(); });
// A permission allowed or withdrawn (in the panel, or another tab): Send, and the review screen's buttons, follow.
permissions.onChange(() => {
  showTokenState();   // remembering the token (here or in the Permissions panel) is a change of permissions, not of the token
  if (looking) return;
  refreshPreview();
  if (afterStop) { const svc = lookupService(); if (mayLookUp(svc)) offerResume(svc); else $('lookup-resume').hidden = true; }
  if (work && !$('review').hidden && order.length) render(false);
});
// The token field's words, from the one place Chora's are from too.
document.querySelector('label[for="whg-token"]').textContent = TOKEN_FIELD.label;
$('whg-remember').textContent = TOKEN_FIELD.remember; $('whg-forget').textContent = TOKEN_FIELD.forget;
/** Under each of the page's token fields: where to get one, and how to give it (in a scholar-facing workflow, in fewer words). */
/** A lookup that stopped because WHG refused the token: said beside the field, in place of where it is kept; and the button that sends it again, by its words. */
function refusedAt(stopped) {
  if (stopped.kind === 'auth') { tokenRefused(token); showTokenState(); showWhgToken(); }
  return ['regions-go', 'regions-start', 'lookup-resume', 'lookup-send'].map($).find((b) => b?.closest('#step-own') && b.textContent.trim() && !b.hidden && !b.closest('[hidden]'))?.textContent.trim() || '';
}
function tokenHelp() {
  const has = token.get() !== null;
  for (const id of ['whg-token-help', 'whgp-token-help']) $(id).innerHTML = tokenHelpHtml(escapeHtml, { has, ...(isPlain() ? { help: has ? TOKEN_FIELD.revoke : tokenKept } : {}) });
}
tokenHelp();
token.onChange(tokenHelp);
// The project in WHG's own token field (index.html #whgp-token, in the tracker's "Save, open or share the project"), as the
// lookup panel's: only what is typed or pasted is taken, Enter gives it for the tab, and it is never put back.
function showWhgToken() { return showTokenView(token, { field: $('whgp-token'), remember: $('whgp-token-remember'), forget: $('whgp-token-forget'), state: $('whgp-token-state') }); }
document.querySelector('label[for="whgp-token"]').textContent = TOKEN_FIELD.label;
$('whgp-token-remember').textContent = TOKEN_FIELD.remember; $('whgp-token-forget').textContent = TOKEN_FIELD.forget;
$('whgp-token').addEventListener('input', noteInput);
$('whgp-token').addEventListener('change', () => giveToken(token, $('whgp-token')));
$('whgp-token').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); giveToken(token, $('whgp-token')); } });
$('whgp-token-remember').onclick = () => { rememberToken(token, $('whgp-token')); $('whgp-token').focus(); };
$('whgp-token-forget').onclick = () => { forgetToken(token, whgLookup(), $('whgp-token')); $('whgp-token').focus(); };
token.onChange(() => { showWhgToken(); methodos.tokenGiven(); });
showWhgToken();
showTokenState();
showTokenBox();
passToken();
languageCombobox($('lookup-lang'), { onClose: showLangProblem });
$('lookup-send').onclick = () => lookUp();
$('lookup-stop').onclick = () => looking?.abort();
$('lookup-resume').onclick = () => { $('lookup-resume').hidden = true; if (afterStop) lookUp({ which: 'pending' }); };
// Krisis: region review (Methodos #28, stages 3 and 4). The regions a table's places lie in (Hermes's
// "within" columns) are looked up level by level from the widest, each within the match of the region
// above (lookup.js runLevel, through the shared WHG lookup and the permissions module, as the lookup
// above is); then the places within their regions (runPlaces). What is shown is worked out by
// src/krisis/region-page.js from the work object, which every decision changes at once. A change to a
// settled region that would clear what lies below it is asked on the page first, and can be undone.
let regionLevel = null, regionChange = null, regionCleared = null, regionStatus = null;
const regionShown = new Map();   // how many regions of each level are shown
const REGION_PAGE_SIZE = 25;
const whgService = () => ({ service: serviceOf(WHG_ENDPOINT), whg: true });
const hasRegions = () => !!work && Object.keys(work.regions || {}).length > 0;
// The levels by the names of the table's columns; in a scholar-facing workflow still by them once the places made from the table are the file chosen.
let namesHeld = null;
const regionNames = () => { if (columns) namesHeld = columns.levels; return levelNames((columns || !isPlain() ? columns?.levels : namesHeld) || {}); };
const freshPlaces = () => (gathered && gathered.files === files ? gathered.places : null);
const batchSize = () => whgLookup().batchSize ?? 25;
function regionSay(text, warn = false) { regionStatus = text ? { text, warn } : null; }

/** The lookup panel's offer of a region review, once the dataset is read and gives regions. */
function showRegionOffer(g) {
  const box = $('regions-offer'), n = g?.regions?.length || 0;
  // (In a scholar-facing workflow the regions have a step of their own, and are offered there alone.)
  box.hidden = !n || (hasRegions() && !$('review').hidden) || (isPlain() && workflowStep?.op !== 'lookup.levels');
  methodos?.onePrimary?.();
  if (box.hidden) return;
  const levels = new Set(g.regions.map((r) => r.level)).size;
  const names = regionNames();
  $('regions-offer-text').textContent = isPlain() ? regionOffer(n, [...new Set(g.regions.map((r) => r.level))].sort((a, b) => a - b).map((l) => levelLabel(l, names))) : RP.offer(n, levels);
  const byLevel = [...new Set(g.regions.map((r) => r.level))].sort((a, b) => a - b);
  $('regions-start').textContent = isPlain() ? lookUpRegions(g.regions.filter((r) => r.level === byLevel[0]).length, levels > 1 ? levelLabel(byLevel[0], names) : '') : RP.start;
  $('regions-start').hidden = !$('lookup-allow-card').hidden;
  // At a workflow's regions step this is the one thing to press: the primary button, brought into view once as the step is come to.
  const here = workflowStep?.op === 'lookup.levels' ? workflowStep.id : null;
  $('regions-start').classList.toggle('primary', !!here);
  if (here && !isPlain() && regionOfferShown !== here) box.scrollIntoView({ behavior: reduceMotion() ? 'auto' : 'smooth', block: 'center' });
  regionOfferShown = here;
}
let regionOfferShown = null;   // the regions step the offer was last brought into view for
/** Begin the region review: the dataset's regions into the review on screen, or into a new one. */
async function startRegions() {
  if (busy || looking) return;
  // Asked twice: a reading already under way (begun with other columns or another base address) is
  // awaited first, and the second call reads again only if what it was read with has changed since.
  await gatherPlaces();
  const g = await gatherPlaces();
  if (!g?.regions?.length) return lookupSay(g?.subjects ? RP.noRegions : readable(input) ? LW.placesNotRead : LW.noDataset, true);
  const existing = reviewWork();
  const w = existing || newWork(g.subjects, { reviewer: reviewer() });
  seedRegions(w, g);
  regionLevel = firstOpen(w); regionChange = null; regionCleared = null; regionSay('');
  if (existing) render(false);
  else beginReview(w, `${(files[0]?.name || 'review').replace(/\.gz$/i, '').replace(/\.[^.]+$/, '')}.krisis.json`, { focus: false });
  $('regions-offer').hidden = true;
  methodos.holdReview?.(reviewKey(w));   // so that a reload opens it again, with what is decided in it
  methodos.reviewChanged?.();
  $('regions-h').focus();
}

/** The region review, drawn again from the work object: the navigator, the level chosen (or the places), the confirmation and the status line. */
function drawRegions() {
  const box = $('regions');
  if (!hasRegions()) { box.hidden = true; state.regions = null; return; }
  box.hidden = false;
  const plain = isPlain(), levels = levelsOf(work), several = levels.length > 1;
  // (In a scholar-facing workflow the regions are drawn at their own step alone: the places' lookup and their review need no panel of them.)
  box.classList.toggle('off-step', plain && workflowStep?.op !== 'lookup.levels');
  $('regions-h').textContent = RP.heading; $('regions-how').textContent = plain && !several ? ONE_LEVEL : RP.how;
  $('region-identity-label').textContent = RP.identityLabel;
  $('region-certainty-label').textContent = RP.certaintyLabel;
  const names = regionNames(), nav = levelNavigator(work, names).filter((n) => !plain || n.level !== 'places');
  if (regionLevel === null || !nav.some((n) => n.level === regionLevel)) regionLevel = firstOpen(work);
  if (plain && regionLevel === 'places') regionLevel = levels.at(-1);
  const navBox = $('regions-nav');
  navBox.hidden = plain && !several;
  navBox.setAttribute('aria-label', RP.nav.label);
  navBox.innerHTML = nav.map((n) => `<button type="button" class="region-level" data-rlevel="${n.level}" aria-pressed="${n.level === regionLevel}">${escapeHtml(n.text)}</button>`).join('<span class="sep" aria-hidden="true">·</span>');
  const svc = whgService(), may = mayLookUp(svc);
  needsLine($('regions-permission'), svc);
  const cf = $('regions-confirm');
  cf.hidden = !regionChange;
  cf.innerHTML = regionChange ? `<p>${escapeHtml(RP.confirm(regionChange.counts.decisions, regionChange.counts.candidates, nameOf(work, regionChange.key)))}</p>`
    + `<button type="button" class="primary" data-rconfirm="yes">${escapeHtml(RP.confirmYes)}</button> <button type="button" data-rconfirm="no">${escapeHtml(RP.confirmNo)}</button>` : '';
  const st = $('regions-status');
  st.innerHTML = regionStatus ? `<span${regionStatus.warn ? ' class="warn"' : ''}>${escapeHtml(regionStatus.text)}</span>` + (regionCleared ? ` <button type="button" data-rundo="1">${escapeHtml(RP.undo)}</button>` : '') : '';
  $('regions-stop').textContent = RP.stop; $('regions-stop').hidden = !looking;
  $('regions-level').innerHTML = regionLevel === 'places' ? placesLevelHtml(may) : levelHtml(regionLevel, names, may);
  regionsLead(names, may);
  state.regions = { level: regionLevel, nav: nav.map((n) => n.text), confirm: regionChange ? cf.querySelector('p').textContent : null, status: regionStatus?.text ?? null, undo: !!regionCleared };
}
/**
 * In a scholar-facing workflow, under the step's title: the one button (this level's regions looked up, or the places inside
 * them), and while regions are open, how many, by name, and what to do; and at the foot of a level that is done, kept in the
 * window while the list is, that it is done and the way on.
 */
function regionsLead(names, may) {
  const go = $('regions-go'), open = $('regions-open'), foot = $('regions-foot'), op = workflowStep?.op, here = isPlain() && !!LOOKUP_STEPS[op] && !$('review').hidden;
  const levels = levelsOf(work), at = firstOpen(work), called = (l) => (levels.length > 1 ? levelLabel(l, names) : '');
  const ready = !here || !may || looking ? [] : op === 'lookup' ? placesToLook(work, { places: freshPlaces() }) : at === 'places' ? [] : selectLevel(work, at).map((n) => n.key);
  go.hidden = !ready.length; go.disabled = !!busy;
  go.textContent = !ready.length ? '' : op === 'lookup' ? lookUpButton(ready.length, LW.whg) : lookUpRegions(ready.length, called(at));
  const left = here && op === 'lookup.levels' && !looking ? regionNodes(work).filter((n) => n.state === 'review') : [];
  open.hidden = !left.length;
  if (left.length) {
    const w = regionsOpen(left.length, left[0].level === levels[0] ? 1 : 2);
    open.innerHTML = `${escapeHtml(w.head)} ${left.slice(0, 6).map((n) => `<button type="button" class="link" data-ropen="${escapeHtml(n.key)}">${escapeHtml(n.names[0])}</button>`).join(', ')}${left.length > 6 ? ` ${escapeHtml(CARD.andMore(left.length - 6))}` : ''}. ${escapeHtml(w.tail)}`;
  } else open.replaceChildren();
  // The level just finished: the last, or the one above the level still to be looked up.
  // (While it is looked up, or where it cannot be, there is no way on to offer.)
  const done = !here || looking || op !== 'lookup.levels' || left.length || (at !== 'places' && !ready.length) ? null : at === 'places' ? levels.at(-1) : levels[levels.indexOf(at) - 1] ?? null;
  foot.hidden = done === null;
  foot.innerHTML = done === null ? '' : `<p role="status">${escapeHtml(regionsDecided(at === 'places' ? Object.keys(work.regions).length : levelRegions(work, done).length, at === 'places' ? '' : called(done)))}</p><button type="button" data-rfoot="1"${off()}>${escapeHtml(at === 'places' ? doneWords(op) : go.textContent)}</button>`;
  methodos?.onePrimary?.();
}
const regionsLeadOn = () => {
  if (busy || looking || !work) return;
  if (workflowStep?.op === 'lookup') return regionRun('places');
  const at = firstOpen(work);
  if (at === 'places') return $('methodos-done').click();
  regionLevel = at;
  return regionRun('level', { level: at });
};
const off = () => (busy || looking ? ' disabled' : '');
const costed = (text, keys, opts = {}) => { const c = costOf(work, keys, { batchSize: batchSize(), ...opts }); return RP.cost(text, c, c.fetches); };
function relaxButtons(keys, scope) {
  return relaxOptions(work, keys).map((o) => `<button type="button" data-rrelax="${o.relax}" data-rscope="${scope}"${off()}>${escapeHtml(costed(o.text, keys, { relax: o.relax }))}</button>`).join(' ');
}
function levelHtml(level, names, may) {
  const name = levelLabel(level, names), nodes = levelRegions(work, level), ready = selectLevel(work, level).map((n) => n.key), unsettled = unsettledOf(work, level);
  const plain = isPlain();
  let out = plain && levelsOf(work).length < 2 ? '' : `<h4 class="region-level-name">${escapeHtml(name)}</h4>`;
  if (may) {
    out += plain ? '' : ready.length ? `<p><button type="button" class="primary" data-rgo="level"${off()}>${escapeHtml(costed(RP.lookLevel(name, ready.length), ready))}</button></p>` : `<p class="note">${escapeHtml(RP.noneReady(name))}</p>`;
    const relax = unsettled.length ? relaxButtons(unsettled, 'level') : '';
    if (relax) out += `<div class="region-relax"><p>${escapeHtml(RP.relaxLevel(name, unsettled.length))}</p>${relax}</div>`;
  }
  const shown = regionShown.get(level) || REGION_PAGE_SIZE;
  out += nodes.slice(0, shown).map((n) => regionHtml(n, may)).join('');
  if (nodes.length > shown) out += `<p><button type="button" data-rmore="1">${escapeHtml(RP.more(Math.min(REGION_PAGE_SIZE, nodes.length - shown)))}</button></p>`;
  return out;
}
/** Whether a region is of the widest level and was looked for as such, with nothing to keep it to. */
const topAsIs = (key) => { const { c } = shownConstraint(work, key); return !chainOf(work, key) && !(c.kinds || []).length && !c.relaxed; };
/** The answers for one suggestion of a region; where another is chosen already, a scholar-facing workflow offers to use both. */
function regionActs(c, d, cands) {
  const id = escapeHtml(c.id), btn = (act, text) => `<button type="button" data-ract="${act}" data-rcand="${id}" aria-pressed="${d?.kind === act}"${off()}>${escapeHtml(text)}</button>`;
  return `<div class="acts">${btn('match', RP.buttons.match)}${isPlain() && !d && cands.some((x) => x.decision?.kind === 'match') ? `<button type="button" class="link" data-ract="both" data-rcand="${id}"${off()}>${escapeHtml(USE_BOTH)}</button>` : ''}${btn('not-this', RP.buttons.notThis)}${d ? `<button type="button" data-ract="undo" data-rcand="${id}"${off()}>${escapeHtml(RP.buttons.undo)}</button>` : ''}</div>`;
}
function regionHtml(n, may) {
  const key = n.key, k = escapeHtml(key), cands = candidatesOf(work, key), st = n.state, settled = st === 'settled', plain = isPlain();
  const hid = regionDomId(key);
  let out = `<article class="region region-${st}" data-rkey="${k}" tabindex="-1" aria-labelledby="${hid}"><h5 id="${hid}">${escapeHtml(n.names[0])}</h5>`
    + (plain ? `<p class="region-where">${escapeHtml([chainOf(work, key), RP.places(n.count), st === 'locked' || st === 'ready' ? RP.states[st] : ''].filter(Boolean).join(' · '))}</p>`
      : `<p class="region-where">${escapeHtml(chainOf(work, key))} · ${escapeHtml(RP.places(n.count))} · <span class="region-state">${escapeHtml(RP.states[st])}</span></p>`);
  if (st === 'locked') return out + '</article>';
  // (A region of the widest level is looked for everywhere, as anybody expects: not said in plain words, unless it was asked more widely.)
  if (!plain || !topAsIs(key)) out += `<p class="region-constraint">${escapeHtml(constraintLine(work, key))}</p>`;
  out += notesOf(work, key).map((x) => `<p class="region-note${x.kind === 'union' ? '' : ' warn'}" data-note="${x.kind}">${escapeHtml(x.text)}</p>`).join('');
  if (settled && work.regions[key].outcome === 'no-match') out += `<p class="region-none">${escapeHtml(RP.settledNone)}</p><button type="button" data-ract="reopen"${off()}>${escapeHtml(RP.buttons.reopen)}</button>`;
  if (cands.length) {
    out += `<p>${escapeHtml(RP.candidates(cands.length))}</p><ol class="candidates">` + cands.map((c) => {
      const o = c.other || {}, d = c.decision, id = escapeHtml(c.id);
      if (plain) {
        return `<li class="candidate${d ? ' decided' : ''}" data-id="${id}"><h6>${escapeHtml(o.label || c.candidate_candidate)}</h6>${factsOf(c) ? `<p class="facts">${escapeHtml(factsOf(c))}</p>` : ''}`
          + (c.far ? `<p class="far">${escapeHtml(LW.far(lookupOf(c.lookup)?.parameters?.maxDistanceKm ?? 50))}</p>` : '') + (d ? `<p class="decision">${escapeHtml(RP.decided[d.kind] || W.decision(d))}</p>` : '') + regionActs(c, d, cands)
          + foldHtml(`region:${c.id}`, CARD.details, (W.names(o.label, o.names) ? `<p>${escapeHtml(W.names(o.label, o.names))}</p>` : '') + (c.lookup ? gazetteerHtml(c, { far: false }) : '') + `<p class="iri">${escapeHtml(c.candidate_candidate)}</p>`) + '</li>';
      }
      return `<li class="candidate${d ? ' decided' : ''}" data-id="${id}"><h6>${escapeHtml(o.label || c.candidate_candidate)}</h6>`
        + (W.names(o.label, o.names) ? `<p>${escapeHtml(W.names(o.label, o.names))}</p>` : '')
        + (c.lookup ? gazetteerHtml(c) : '') + `<p class="iri">${escapeHtml(c.candidate_candidate)}</p>`
        + `<p class="decision">${escapeHtml(d ? RP.decided[d.kind] || W.decision(d) : W.decision(d))}</p>`
        + regionActs(c, d, cands) + '</li>';
    }).join('') + '</ol>';
  } else if (lastQueryOf(work, key)?.state === 'answered' && !lastQueryOf(work, key).stale) out += `<p>${escapeHtml(RP.candidates(0))}</p>`;
  if (!settled) out += `<div class="acts"><button type="button" data-ract="none"${off()}>${escapeHtml(RP.buttons.none)}</button>${plain ? '' : ` <button type="button" data-ract="skip">${escapeHtml(RP.buttons.skip)}</button>`}</div>`;
  if (may && (st === 'ready' || st === 'review')) {
    if (st === 'ready') out += `<p><button type="button" data-rgo="one"${off()}>${escapeHtml(costed(RP.lookOne, [key]))}</button></p>`;
    const relax = relaxButtons([key], 'one');
    if (relax) out += `<div class="region-relax"><p>${escapeHtml(RP.relaxOne)}</p>${relax}</div>`;
  }
  return out + '</article>';
}
function placesLevelHtml(may) {
  const places = freshPlaces(), ready = placesToLook(work, { places }), locked = lockedPlaces(work), names = regionNames();
  let out = `<h4 class="region-level-name">${escapeHtml(RP.placesHeading)}</h4><p class="note">${escapeHtml(RP.placesHow)}</p>`;
  if (may) out += ready.length ? `<p><button type="button" class="primary" data-rgo="places"${off()}>${escapeHtml(costed(RP.lookPlaces(ready.length), ready, { places }))}</button></p>` : `<p class="note">${escapeHtml(RP.noPlacesReady)}</p>`;
  if (locked.length) {
    out += `<p>${escapeHtml(RP.locked(locked.length))}</p><ul class="region-locked">` + locked.slice(0, 20).map((p) => `<li data-place="${escapeHtml(p.iri)}">${escapeHtml(p.label)}: `
      + `${escapeHtml(RP.lockedReason(nameOf(work, p.region), levelLabel(work.regions[p.region].level, names)))}`
      + (may ? ` <button type="button" data-runc="${escapeHtml(p.iri)}"${off()}>${escapeHtml(RP.unconstrained)}</button>` : '') + '</li>').join('') + '</ul>'
      + (locked.length > 20 ? `<p>${escapeHtml(RP.andMore(locked.length - 20))}</p>` : '')
      + (may ? `<p><button type="button" data-runc-all="1"${off()}>${escapeHtml(costed(RP.unconstrainedAll(locked.length), locked.map((p) => p.iri), { unconstrained: true, places }))}</button></p>` : '');
  }
  return out;
}
/** On the review screen of places: where the place lies, what it was looked up within, and the notes that go with it. */
function placeRegionHtml(iri, place) {
  if (isPlain()) {
    // Searched for since by its names alone (one place, or those with no suggestion): the regions had no part in that, and nor has what follows of them.
    const q = lastQuery(iri)?.q;
    if (q?.state === 'answered' && !q.constraint && (hasRegions() || q.sent?.length > 1)) return `<p class="region-constraint">${escapeHtml(CARD.everywhere([...new Set(q.sent)], !!q.scoped?.length))}</p>`;
  }
  if (!hasRegions() || typeof place.within !== 'string') return '';
  return (isPlain() && place.given?.some(([k]) => k === 'within') ? '' : `<p class="region-where">${escapeHtml(RP.placeWithin(placeChain(work, iri)))}</p>`)   // (said already by the row's own "In")
    + (lastQueryOf(work, iri) ? `<p class="region-constraint">${escapeHtml(constraintLine(work, iri))}</p>` + notesOf(work, iri).map((x) => `<p class="region-note warn" data-note="${x.kind}">${escapeHtml(x.text)}</p>`).join('') : '');
}
/** A region's card brought into the list (however long it is) and into view. */
function showRegion(key) {
  const i = levelRegions(work, work.regions[key].level).findIndex((n) => n.key === key), shown = regionShown.get(regionLevel) || REGION_PAGE_SIZE;
  if (i >= shown) { regionShown.set(regionLevel, Math.ceil((i + 1) / REGION_PAGE_SIZE) * REGION_PAGE_SIZE); drawRegions(); }
  focusRegion(key);
}
function focusRegion(key) { $('regions-level').querySelector(`[data-rkey="${CSS.escape(key)}"]`)?.focus({ preventScroll: false }); }

/**
 * Change a region's review: `act(work)` decides (decideRegion) or settles it (settleRegion) and gives
 * the snapshot of what it cleared. Tried on a copy first: a change that would clear decisions or
 * candidates below is asked on the page, never with window.confirm.
 */
function changeRegion(key, act, said = '') {
  regionChange = null;
  let counts;
  try { counts = wouldClear(work, act); } catch (e) { regionSay(e.message, true); return drawRegions(); }
  if (counts) { regionChange = { key, act, counts, said }; drawRegions(); $('regions-confirm').querySelector('[data-rconfirm="no"]')?.focus(); return; }
  commitRegion(key, act, said);
}
function commitRegion(key, act, said = '') {
  const prior = priorOf(work, key), snap = act(work);
  unsaved++;
  if (snap && (snap.counts.decisions || snap.counts.candidates)) { regionCleared = { key, snapshot: snap, prior }; regionSay([said, RP.cleared(snap.counts.decisions, snap.counts.candidates, nameOf(work, key))].filter(Boolean).join(' ')); }
  else if (said) { regionCleared = { key, snapshot: null, prior }; regionSay(said); }
  else { regionCleared = null; regionSay(''); }
  render(false); focusRegion(key);
}
/** Undo: what the change cleared (invalidate's snapshot, regions.js undo), and the change itself. */
function undoRegionChange() {
  const c = regionCleared; if (!c) return;
  if (c.snapshot) undoRegion(work, c.snapshot);
  restorePrior(work, c.key, c.prior);
  regionCleared = null; unsaved++;
  regionSay(RP.undone(nameOf(work, c.key)));
  render(false); focusRegion(c.key);
}

/**
 * Look up a level's regions (runLevel) or the places within (runPlaces), as the command line's lookup
 * --levels does, with the same options: WHG's shared lookup, which the permissions module gates and
 * which has the token; the request size its own.
 */
async function regionRun(kind, { level, relax, only, unconstrained = false } = {}) {
  if (looking || busy || !work) return;
  if ($('whg-token').value.trim()) commitToken();
  const svc = whgService();
  // A dataset's language that is not a code: nothing is sent until it is put right (as lookUp, through lookupService).
  const badLang = langProblem();
  if (badLang) { showLangProblem(); $('lookup').open = true; lookupSay(badLang, true); regionSay(badLang); $('lookup-lang').focus(); return; }
  // Methodos: looking up every place within its settled regions is the lookup step's run (one place's, or one unconstrained, is not).
  const whole = kind === 'places' && !only && !unconstrained;
  if (!mayLookUp(svc)) {
    // As the plain lookup: a workflow at its lookup waits for the permission, and says so.
    if (whole) { methodos.began({ op: 'lookup', files }); methodos.ended({ op: 'lookup', waiting: 'the gazetteer to be allowed in the Permissions panel; then look the places up again.' }); }
    drawRegions(); $('regions-permission').querySelector('button')?.focus(); return;
  }
  if (!token.get()) { lookupSay(LW.needToken, true); focusToken(); return; }
  const g = kind === 'places' ? (await gatherPlaces(), await gatherPlaces()) : null;   // twice: as startRegions
  const w = work, service = LW.whg;
  looking = new AbortController();
  if (whole) methodos.began({ op: 'lookup', files });
  regionCleared = null; regionChange = null;
  buttons(true); $('lookup-stop').hidden = false;
  regionSay(LW.sending(service)); lookupSay(LW.sending(service));
  lookupState({ running: true, done: 0, total: null, stopped: null, summary: null, single: false, regions: kind === 'places' ? 'places' : level });
  drawRegions();
  const how = { lookup: whgLookup(), relax, only, options: { service: svc.service, maxDistanceKm: matchOptions().maxDistanceKm, lang: lookupLang(), scope: scopeUi?.current() ?? null }, reviewer: reviewer(), signal: looking.signal,
    onBatch: ({ done, total }) => { regionSay(LW.progress({ done, total }, service)); if (isPlain()) lookupSay(LW.progress({ done, total }, service)); lookupState({ done, total }); if (work === w) render(false); } };
  let result = null, fault = false;
  try { result = kind === 'places' ? await runPlaces(w, { ...how, places: g?.places ?? null, unconstrained }) : await runLevel(w, level, how); }
  catch (e) { fault = true; console.error('Krisis region lookup:', scrub(e?.stack || e?.message || e)); }
  finally { looking = null; $('lookup-stop').hidden = true; buttons(busy); }
  unsaved++;
  const stopped = fault ? { kind: 'fault', message: null } : result.stopped;
  const said = [];
  if (result && !result.record) said.push(REGION_WORDS.nothingReady);
  else if (result) { const sum = LOOKUP_WORDS.summary(result.record.counts, svc.service.title); if (isPlain() && kind === 'level') said.push(regionsLooked(result.looked.length)); else said.push(REGION_WORDS.ran(kind === 'places' ? 'places' : level, result.looked.length, result.record.counts.failedClosed || 0), sum.problems); }
  const failed = stopped && isPlain() ? LOOKUP_WORDS.failure(stopped, result?.record?.counts, service, refusedAt(stopped)) : null;
  if (failed) said.splice(0, said.length, failed.head, failed.rest);
  else if (stopped) said.push(LOOKUP_WORDS.stopped(stopped), LW.kept);
  regionSay(said.join(' '), !!stopped);
  if (failed) lookupFailed(failed); else lookupSay(isPlain() ? '' : said.join(' '), !!stopped);   // (in a scholar-facing workflow what was found is said in the panel, once)
  if (whole) {
    const made = new File([serialiseWork(w)], workName, { type: 'application/json' });
    if (!stopped) methodos.ended({ op: 'lookup', work: made, report: { errors: 0, items: [] } });
    else if (stopped.kind === 'stopped') methodos.ended({ op: 'lookup', cancelled: true, partial: made });
    else if (stopped.kind === 'permission') methodos.ended({ op: 'lookup', waiting: 'the gazetteer to be allowed in the Permissions panel; then look the places up again.' });
    else methodos.ended({ op: 'lookup', error: failed?.head || LOOKUP_WORDS.stopped(stopped), partial: made });
  }
  lookupState({ running: false, stopped: stopped?.kind || null, summary: said.join(' '), counts: result?.record?.counts || null, looked: result?.looked || [] });
  if (work === w) { reorder(); render(false); }
  if (stopped?.kind === 'auth') focusToken();
  else if (only?.length === 1 && kind !== 'places') focusRegion(only[0]);
  else if (isPlain() && kind === 'level' && !stopped) { const first = $('regions-level').querySelector('.region-review'); (first || $('regions-h')).focus({ preventScroll: !first }); }
}

// In a scholar-facing workflow the one press begins them and looks the widest up.
$('regions-start').onclick = async () => {
  if (isPlain() && !work && !busy && !looking) { await methodos.openEarlier(); if (hasRegions()) return; }   // (the review kept is being opened again, or was not yet: it is not begun anew over what was decided)
  await startRegions(); if (isPlain() && workflowStep?.op === 'lookup.levels' && hasRegions() && firstOpen(work) !== 'places') regionsLeadOn();
};
$('regions-go').onclick = regionsLeadOn;
$('regions-open').addEventListener('click', (e) => { const k = e.target.closest('[data-ropen]')?.dataset.ropen; if (!k || !work?.regions[k]) return; if (work.regions[k].level !== regionLevel) { regionLevel = work.regions[k].level; drawRegions(); } showRegion(k); });
$('regions-stop').onclick = () => looking?.abort();
$('regions').addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b || b.disabled) return;
  const d = b.dataset;
  if (d.rlevel !== undefined) { regionLevel = d.rlevel === 'places' ? 'places' : Number(d.rlevel); regionChange = null; drawRegions(); $('regions-level').querySelector('[data-rkey], button')?.focus(); return; }
  if (d.rconfirm) { const ch = regionChange; regionChange = null; if (!ch) return; if (d.rconfirm === 'yes') commitRegion(ch.key, ch.act, ch.said); else { drawRegions(); focusRegion(ch.key); } return; }
  if (d.rfoot) { $('workflow-title').focus({ preventScroll: true }); return regionsLeadOn(); }   // (from the step's title, so that the next step is shown from its own)
  if (d.rundo) return undoRegionChange();
  if (d.rmore) { regionShown.set(regionLevel, (regionShown.get(regionLevel) || REGION_PAGE_SIZE) + REGION_PAGE_SIZE); return drawRegions(); }
  if (busy || looking || !work) return;
  const art = b.closest('[data-rkey]'), key = art?.dataset.rkey;
  if (d.rgo === 'level') return regionRun('level', { level: regionLevel });
  if (d.rgo === 'one') return regionRun('level', { level: regionLevel, only: [key] });
  if (d.rrelax) return regionRun('level', { level: regionLevel, relax: d.rrelax, only: d.rscope === 'level' ? unsettledOf(work, regionLevel) : [key] });
  if (d.rgo === 'places') return regionRun('places');
  if (d.runc) return regionRun('places', { unconstrained: true, only: [d.runc] });
  if (d.runcAll) return regionRun('places', { unconstrained: true, only: lockedPlaces(work).map((p) => p.iri) });
  if (d.ract === 'skip') {
    const arts = [...$('regions-level').querySelectorAll('article.region:not(.region-settled):not(.region-locked)')];
    (arts[arts.indexOf(art) + 1] || arts[0])?.focus();
    return;
  }
  if (d.rcand && isPlain() && ['match', 'both'].includes(d.ract)) {
    const how = regionMatchOptions({ identityType: $('region-identity').value, certainty: $('region-certainty').value });
    // Of records kept together ("Use both"), the one pressed alone is used from now on: said, with the way back, as nothing else on the page would say it.
    const kept = matchesOf(work, key), others = d.ract === 'match' && kept.length > 1 ? kept.filter((c) => c.id !== d.rcand).map(candLabel) : [];
    changeRegion(key, (w) => chooseRegion(w, d.rcand, how, { both: d.ract === 'both' }), others.length ? RP.onlyThis(candLabel(work.candidates.find((c) => c.id === d.rcand)), others, nameOf(work, key)) : '');
    return;
  }
  if (d.rcand) {
    const kind = d.ract === 'undo' ? null : d.ract, how = regionMatchOptions({ identityType: $('region-identity').value, certainty: $('region-certainty').value });
    return changeRegion(key, (w) => decideRegion(w, d.rcand, kind, kind === 'match' ? how : {}).snapshot);
  }
  if (d.ract === 'none') {
    if (matchesOf(work, key).length) { regionSay(RP.noneButMatched, true); return drawRegions(); }
    return changeRegion(key, (w) => settleRegion(w, key, 'no-match'));
  }
  if (d.ract === 'reopen') return changeRegion(key, (w) => settleRegion(w, key, null));
});
$('regions').addEventListener('toggle', (e) => { const k = e.target.dataset?.fold; if (k) openFolds[e.target.open ? 'add' : 'delete'](k); }, true);
$('regions').addEventListener('keydown', (e) => { if (e.key === 'Escape' && regionChange) { const k = regionChange.key; regionChange = null; drawRegions(); focusRegion(k); } });
/** The list beside "This one means", in the words of the page as it now is (the tools' own, or plain ones), what is chosen kept. */
function regionIdentityWords() { const sel = $('region-identity'), was = sel.value; sel.innerHTML = ['closeMatch', 'exactMatch'].map((t) => `<option value="${t}">${escapeHtml(RP.identity[t])}</option>`).join(''); if (was) sel.value = was; }
regionIdentityWords();
{ const sel = $('region-certainty'); sel.innerHTML = certaintyChoices().map((c) => `<option value="${c.value}"${c.value === CERTAINTY_DEFAULT ? ' selected' : ''}>${escapeHtml(c.text)}</option>`).join(''); }
startWorker();
storageProbe();
