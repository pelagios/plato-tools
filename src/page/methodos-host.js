// The page as Methodos, the workflow manager, uses it: what a workflow may ask of the page and is told by it, and what the page does
// as the workflow comes to each step (onStep).
import { splitMatching } from '../engine/hermes/cluster.js';
import { readable } from '../engine/input.js';
import { serialiseWork, candidatesOf } from '../engine/krisis/work.js';
import * as permissions from '../lib/permissions.js';
import { reviewTally } from '../engine/plain-flow.js';
import { firstOpen } from '../krisis/region-page.js';
import { mountMethodos } from '../methodos/page.js';
import { version as TOOLS_VERSION } from '../../package.json';
import { mountScope } from '../scope-page.js';
import { workflowStore } from '../methodos/store.js';
import { whgProjects } from '../methodos/whg.js';
import { workbench } from '../engine/workbench.js';
import { wentOn, resultLabel } from '../methodos/layout.js';
import { $, state, page, table, review, isPlain, reduceMotion } from './shared.js';
import { whenReady, BUILD, INPUT_TO_TARGET, columnsPending, start, locateRun, fillTargets } from './run.js';
import { choose, files, input } from './files.js';
import { stepResults, keepResult, showResult, saveFile, resultOf } from './results.js';
import { columnOptions, isTable, readingKept, applyReading, requestColumns, columnsAsPlaces } from './columns.js';
import { idsBox, isPasted, pastedKeep } from './column-offers.js';
import { kept, keepChoice } from './kept.js';
import { LOOKUP_STEPS, chooseTool, setHash, tool, hermesChosen } from './tools.js';
import { setOptionsBase, choraShown, leaveChora } from './chora-panel.js';
import { georef } from './georef-panel.js';
import { workflowMode, stepHead, showNext } from './workflow-layout.js';
import { sharedHeld, sharedRetry } from './share-link.js';
import { workName, REVIEW_HELD, reviewer, reviewerProblem, resume, toDecide, tally, goTo, reviewAtStep, finishReview } from './review.js';
import { keptProgress, keepTimer, keepWriting, keepProgress, clearAllProgress } from './review-kept.js';
import { fillChoices, refreshPreview } from './lookup.js';
import { whgLookup, showWhgToken } from './lookup-service.js';
import { hasRegions, drawRegions } from './regions.js';

// Methodos, once mounted (mountWorkflows). Null until it is, and while it is being: onStep may be called before mountMethodos
// returns, and a tool is chosen (chooseTool) before it is mounted at all.
export let methodos = null;
export let workflowStep = null;   // the step of a Methodos workflow the user is at, if they follow one: { id, n, title, tool, text, link, op }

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
export let scopeUi = null;   // Scope (Issue #33; src/scope-page.js), mounted once Methodos is (mountWorkflows)
/** Methodos mounted, given what it needs of the page; then Scope, which follows it. */
export function mountWorkflows() {
  methodos = mountMethodos({
    banner: $('methodos-banner'), interview: $('methodos'), tracker: $('methodos-tracker'), tools: $('toolbox'), store: methodosStore,
    page: {
      files: () => files,
      toolChosen: () => !!tool || hermesChosen,
      choose: (list) => { const dt = new DataTransfer(); for (const f of list) dt.items.add(f); $('picker').files = dt.files; choose(list); },
      pick: () => $('picker').click(),
      ready: () => whenReady,
      output: async (name) => (await (await (await navigator.storage.getDirectory()).getDirectoryHandle('outputs')).getFileHandle(name)).getFile(),
      mapping: () => (isTable(input) && table.columns && !table.columns.error ? columnOptions() : null),
      // The format chosen beside Convert; and the version check run against files the workflow holds, as "Compare with the earlier version…" runs it on files chosen.
      target: () => $('target').value,
      compareWith: (earlier) => start('compare', earlier),
      // The matching a workflow's step kept, shown again for the table chosen, as "Use a saved matching…" shows one: not while the file is still being looked at.
      applyMapping: (m, name) => { if (!isTable(input) || state.phase === 'detecting') return false; const { columns: mapping, reading } = splitMatching(m); applyReading(reading); requestColumns(mapping, name); return true; },
      reading: readingKept,
      review: () => (review.work ? { text: serialiseWork(review.work), name: workName } : null),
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
      reviewShown: () => !!review.work && !$('review').hidden,
      openWork: (f) => resume(f),
      pickWork: () => $('workfile').click(),
      forgetKept: () => { clearAllProgress(); pastedKeep(null); return kept.forget(); },   // "Clear them" lets the kept file go too, and the reviews' progress kept (review-progress.js)
      letGo: (list) => keepChoice(list, { force: true }),   // a workflow let go hands its user's file over: one copy at a time
      ownTarget: () => (input && readable(input) ? INPUT_TO_TARGET[input.format] ?? null : null),
      base: () => $('base').value,
      // As if typed in Options: its own listeners (the preview made under it is let go) hear 'input' and 'change'.
      setBase: (v) => setOptionsBase(v),
      parked: () => page.parked,
      // ---- For a workflow in plain words (src/engine/plain-flow.js; page.js acts on it) ----
      // What the file chosen is: 'table' once its columns are read, 'other' for data that is no table, 'none' where it cannot be read, null while it is looked at.
      table: () => (state.phase === 'detecting' || !input ? null : !readable(input) ? 'none' : !isTable(input) ? 'other' : state.columns?.error ? 'none' : table.columns ? 'table' : null),
      headings: () => table.columns?.headers || [],
      // How many places the table chosen has, once counted, where each row is one; else null (the opening's offer to put them on a map).
      placesCounted: () => columnsAsPlaces()?.places ?? null,
      // Whether a column is read as the places' names: a table of anything else is not offered to be put on a map.
      hasNames: () => !!table.columns && (Object.values(table.columns.mapping).includes('name') || Object.values(table.columns.splits).some((x) => x.firstIsName)),
      // Whether a run may begin now: nothing running, and the file chosen recognised, its columns read.
      idle: () => !page.busy && !page.looking && state.phase !== 'detecting' && !columnsPending(),
      run: (op) => { if (op === 'apply') { finishReview(); return; } if (op === 'convert') fillTargets(); start(op); },
      saveFile: (f, name) => saveFile(f, name),
      convertTo: (target) => { $('target').value = target; start('convert'); },
      otherFormats: () => { $('expert').open = true; showNext($('expert').querySelector('summary'), { asked: true }); $('target').focus(); },
      resultOf: (id) => stepResults.has(id), showResult,
      // The review: counted; put away with the table it was of; come back to, at the first place left open, or every place (`all`).
      reviewTally: () => (review.work && !$('review').hidden && review.order.length ? { ...reviewTally(review.work), open: tally().open } : null),
      putAwayReview: () => { if (keepTimer || keepWriting) keepProgress(true); $('review').hidden = true; stepResults.clear(); },
      toReview: ({ all = false } = {}) => {
        if (!review.work || $('review').hidden) return;
        $('review-filter').value = all ? 'all' : 'undecided';
        const i = review.order.findIndex((iri) => (all ? !candidatesOf(review.work, iri).some((c) => c.decision?.kind === 'match') : toDecide(iri)));
        goTo(Math.max(0, i));
      },
      lookupSaid: () => $('lookup-progress').classList.contains('failed'),
      regionsBegun: () => hasRegions() && !$('review').hidden,
      regionsSettled: () => hasRegions() && !$('review').hidden && Object.values(review.work.regions).every((r) => r.outcome !== null),
      needsIds: () => !!idsBox.parentElement,
      pasted: () => isPasted(),
      // Nothing is to be pressed under the title: regions are to be decided on, in their panel below.
      panelLeads: () => hasRegions() && !$('review').hidden && workflowStep?.op === 'lookup.levels' && firstOpen(review.work) !== 'places' && $('regions-go').hidden,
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
      reopenResult: () => { if (!page.parked) return; page.lingering = page.parked; page.parked = null; $('result').hidden = false; resultOf(page.lingering.label); methodos.detected(); showNext($('result-h'), { asked: true }); },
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
      if (page.saidDone && step && step.id !== was?.id) { page.saidDone = false; if (step.tool && choraShown()) leaveChora(); }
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
      if (step && (page.lingering?.step === step.id || page.parked?.step === step.id)) { $('result').hidden = false; page.lingering = page.parked = null; resultOf(null); }
      // Gone on to the next step: the last run's result stays in view, labelled as the step's it was, until the
      // user first acts on the new step (park()); what the new step needs is brought into view, as at a file chosen.
      if (wentOn(was, step)) {
        if (!$('result').hidden && !page.lingering) { page.lingering = { step: was.id, words: $('summary').textContent.trim(), label: resultLabel(was.title) }; resultOf(page.lingering.label); }
        showNext(!$('action').hidden && !isPlain() ? $('action-h') : $('workflow-title'), { from: stepHead() });
      }
      // Gone on from a step whose result is the review as it stands (the lookup's answers, the decisions said done, or
      // what Finish wrote): the workflow holds them now, so leaving the page loses none of them (the guard on leaving, leaving.js).
      if (wentOn(was, step) && REVIEW_HELD.has(was?.op)) review.handedOver = review.unsaved;
      // At the review step (the lookup has ended, or the step is come back to): the review is the one thing to do, so the
      // lookup's panel is closed, "Match with another dataset" and "Resume a review" are put away (src/styles.css,
      // body[data-review-step]), and the review, where it is open, is brought to the top with the focus in it.
      // What the regions' panel offers follows the step (the places are looked up at the lookup, not while the regions are settled).
      if (isPlain() && hasRegions() && workflowStep?.op !== was?.op && !$('review').hidden) { review.regionLevel = null; drawRegions(); if (workflowStep?.op === 'lookup') refreshPreview(); }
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
  // edited in the centre column. Every WHG lookup takes it (lookupOptions, regionRun).
  scopeUi = mountScope({ methodos, lookup: () => whgLookup(), token: permissions.token, onChange: () => { refreshPreview(); georef?.scopeChanged(); }, state });
}
