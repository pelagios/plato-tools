// Methodos on the page: the files chosen: in step 1, which begin a workflow or are checked against its step's; another table
// in place of the first; those chosen at a step (the other dataset of a match); and the columns matched as they were, put
// back on the table chosen again (page.js puts the parts together).
import { OPERATIONS } from '../engine/methodos/operations.js';
import { RECIPES } from '../engine/methodos/recipes/index.js';
import * as runner from '../engine/methodos/runner.js';
import { refsOf, refsDiffer } from '../engine/methodos/handoffs.js';
import { splitMatching } from '../engine/hermes/cluster.js';
import { currentInput, startFiles, keptBy } from './seams.js';
import { FLOW } from '../engine/plain-flow.js';
import { PASTED_FILE_NAME } from '../engine/hermes/pasted.js';
import { onMap } from './steps.js';
import { el } from './rows.js';

/** The files chosen in step 1, or at a step, and what follows from each. */
export function mountChosen(ctx) {
  const { store, page, tList, pickB, useB, outs, heldFor, chain, say, recipeOf, plainWf, fileKey, atStep, mainInput, keep,
    names, notTheFiles, sameRefs } = ctx;

  // The files the workflow chooses at a step (the other dataset of a match), named below the steps until they are chosen, and after.
  const lateEl = el('div', { id: 'methodos-late', hidden: true });
  tList.after(lateEl);
  lateEl.addEventListener('click', (e) => {
    const b = e.target.closest('button.methodos-forget');
    if (!b) return;
    chain(async () => {
      if (!ctx.wf || ctx.changed) return;
      const key = b.dataset.late, was = ctx.wf.files[key];
      ctx.wf = runner.forget(ctx.wf, recipeOf(ctx.wf), key);
      const still = new Set(startFiles(ctx.wf).map((r) => r.sha256));
      await outs.drop((was || []).filter((r) => !still.has(r.sha256)));   // not the table, were it the same file
      say(`${names(was || [])} is forgotten: match with the other dataset you want, and it is recorded with the workflow.`);
      await keep(); ctx.render(false);
    });
  });

  // ---- Another table chosen (M1) ------------------------------------------------------------------------------
  /**
   * The file chosen in step 1 is recognised, for a workflow in plain words: `table`, its columns are read; else it is no table.
   * The workflow begins with a table and with nothing else; at the columns another table takes the place of the first
   * without a word where nothing has been made yet, nor ever was (`further`); else it is asked whether to start again with it.
   */
  function tableRead(table) {
    ctx.offerMap();
    return chain(async () => {
      if (ctx.viewing || ctx.changed || !ctx.chosenRefs) return;
      if (ctx.pending && RECIPES[ctx.pending.key]?.plain) {
        if (!table) say(FLOW.notATable, true);
        else await beginWith(page.files());
        ctx.render(false); return;
      }
      if (!plainWf()) return;
      const s = atStep(), first = ctx.wf.files[fileKey(recipeOf(ctx.wf))] || [], ours = keptBy(ctx.wf);
      if (ctx.chosenRefs.every((r) => ours.some((x) => x.sha256 === r.sha256))) return;   // the workflow's own
      if (!table) {
        // (A dataset saved from the map, or chosen for the step that sees or draws the places there, is no table, and is that step's.)
        if (s?.op === 'read.columns' || page.table?.() !== 'other') { say(FLOW.notATable, true); ctx.render(false); }
        else if (s && !onMap(s.op)) { say(FLOW.keptFirst(names(first)), false); ctx.going = null; ctx.render(false); ctx.bring(s); }
        return;
      }
      if (s?.op === 'read.columns' && !ctx.wf.further && !ctx.lookedUp()) { await startAgain(ctx.chosenRefs[0]?.name === PASTED_FILE_NAME ? null : FLOW.nowUsing(names(ctx.chosenRefs)), false); return; }
      const was = leftAs, decided = await ctx.decisionsMade() || 0, same = names(ctx.chosenRefs) === names(first);
      const w = FLOW.otherTable({ name: names(ctx.chosenRefs), first: names(first), same, decided });
      ctx.ask({ kind: 'other-table', head: w.head, text: w.text, acts: [
        { act: 'yes', words: w.yes, primary: true, run: () => startAgain(FLOW.startedAgain(names(ctx.chosenRefs)), true) },
        { act: 'no', words: w.no, run: async () => { const step = atStep(); ctx.bringing = null; if (step?.op === 'read.columns') ctx.putBack = was; if (step && !ctx.bring(step) && first.every((r) => !!heldFor(r))) page.choose(first.map(heldFor)); say(FLOW.keptFirst(names(first))); ctx.render(false); } }] });
    });
  }
  /** Begun with the files chosen: the workflow pending becomes the runner's state. */
  async function beginWith(files) {
    const recipe = RECIPES[ctx.pending.key];
    // Its Scope, if one was given before the file (src/engine/krisis/scope.js), goes into the record.
    ctx.wf = { ...runner.start(recipe, ctx.pending.answers, { [fileKey(recipe)]: ctx.chosenRefs }), id: ctx.pending.id };
    ctx.wfScope = ctx.pending.scope ?? null;
    ctx.pending = null;
    say(plainWf() ? null : `Begun with ${names(ctx.chosenRefs)}.`);
    await keep(); await store.dropPending(ctx.wf.id); await ctx.keepOwn(files);
  }
  /** The workflow begun again with the table chosen now, in place of the one it had; `columns`: the choices made for the first are kept where the headings are the same (how the first was read, its sheet and the row of its headings, is not: this table has its own). */
  async function startAgain(words, columns) {
    const old = ctx.wf, recipe = recipeOf(old), by = old.steps.find((x) => x.op === 'read.columns' && x.state === 'done'), ref = by?.outputs?.mapping?.[0];
    let mapping = null;
    if (columns && ref) { try { mapping = splitMatching(JSON.parse(await (heldFor(ref) || await outs.get(ref)).text())).columns; } catch { mapping = null; } }
    ctx.wf = { ...runner.start(recipe, old.answers, { [fileKey(recipe)]: ctx.chosenRefs }), id: old.id, ...(old.created ? { created: old.created } : {}) };
    ctx.active = null; ctx.going = null; ctx.loc = null; ctx.asIs = null; ctx.made = null; ctx.extra = null; ctx.ownMissed = []; matchingDue = false; ctx.putBack = null;
    page.putAwayReview?.();
    const now = new Set(ctx.chosenRefs.map((r) => r.sha256));
    await outs.drop(keptBy(old).filter((r) => !now.has(r.sha256)));
    say(words); await keep(); await ctx.keepOwn(page.files()); ctx.render(false);
    if (mapping) {
      const here = new Set(page.headings?.() || []), kept = Object.fromEntries(Object.entries(mapping).filter(([h]) => here.has(h)));
      if (Object.keys(kept).length) page.applyMapping?.(kept, ref.name);
    }
  }

  /** Files chosen in step 1: they begin a workflow that is pending, and are checked against the step's file in one under way. */
  function chosen(files) {
    // At the columns, the matching shown is held as another file takes its place: "Keep the first file" puts it back.
    if (plainWf() && atStep()?.op === 'read.columns' && sameRefs(currentInput(ctx.wf, atStep()), ctx.chosenRefs)) { const m = ctx.matchingNow(); leftAs = m ? { mapping: JSON.parse(JSON.stringify(m)), name: 'columns.json' } : null; }
    ctx.offerMap();
    chain(async () => {
      files = [...(files || [])];
      if (!files.length) return;
      if (ctx.handleFile && files[0] !== ctx.handleFile) { ctx.handle = null; ctx.handleFile = null; }
      ctx.chosenRefs = await refsOf(files, 'files');
      matchingDue = true;   // once they are recognised (detected()), a matching of columns a step kept for them is shown again
      ctx.quest = null;   // what was asked of the file chosen before is not asked of this one
      if (ctx.pending && !ctx.wf && fileKey(RECIPES[ctx.pending.key])) {
        // In plain words the workflow begins with a table, once it is known to be one (tableRead); a file already looked at is known now.
        if (RECIPES[ctx.pending.key].plain) { const known = page.table?.(); if (known) tableRead(known === 'table'); return; }
        await beginWith(files); ctx.render(false); return;
      }
      if (!ctx.wf || ctx.changed) return;
      await ctx.keepOwn(files);
      const s = atStep();
      if (!s) return;
      // In plain words, the step's own file needs no word said of it, and another is spoken of once it is known what it is (tableRead).
      if (plainWf()) { if (ctx.note?.warn && sameRefs(currentInput(ctx.wf, s), ctx.chosenRefs)) { say(null); ctx.render(false); } return; }
      let main = null;
      try { main = s.op === 'read.columns' ? runner.inputsOf(ctx.wf, s.id).files : mainInput(ctx.wf, s); } catch { main = null; }
      if (!main) return;
      const differ = await refsDiffer(main, files);
      say(differ.length ? notTheFiles(s, main, differ) : `${names(main)}: the file${main.length === 1 ? '' : 's'} this step takes.`, !!differ.length);
      ctx.render(false);
    });
  }

  /**
   * The table chosen again (after a reload, or by hand) once its columns' step is done: the matching that step kept
   * (columns.json, its result: resultOf) is put back in the Columns panel, as "Use a saved matching…" would, where the
   * page would otherwise show its guesses afresh and the steps after it run on them without a word (found 13 November
   * 2026: a reload made another dataset than the one the user specified). Once for each choice of the file, when it is
   * recognised; said in the tracker. Where the matching is no longer held (working data not kept, and the tab reloaded),
   * that is said instead, as a warning: the columns shown are then guesses, and a run takes the matching shown.
   */
  let matchingDue = false, leftAs = null;
  async function restoreMatching() {
    // Gone back to the columns: shown as they were matched, the step not being done any more.
    if (ctx.putBack && atStep()?.op === 'read.columns' && sameRefs(currentInput(ctx.wf, atStep()), ctx.chosenRefs)) { if (page.applyMapping?.(ctx.putBack.mapping, ctx.putBack.name)) ctx.putBack = null; matchingDue = false; return; }
    if (!matchingDue || !ctx.wf || ctx.changed || ctx.viewing) return;
    const made = ctx.wf.steps.find((x) => x.op === 'read.columns' && x.state === 'done');
    let table = null;
    try { table = made ? runner.inputsOf(ctx.wf, made.id).files : null; } catch { table = null; }
    if (!table || !sameRefs(table, ctx.chosenRefs)) return;
    const [ref] = made.outputs?.mapping || [];
    let kept;
    try { const f = ref && (heldFor(ref) || await outs.get(ref)); kept = f ? JSON.parse(await f.text()) : undefined; } catch { kept = undefined; }
    const lost = `The matching of columns made at the step “${made.title}” is no longer held in this browser, so the columns shown are guessed afresh: put them right in the Columns panel before a step is run, as a run takes the matching shown.`;
    if (!kept || typeof kept !== 'object' || Array.isArray(kept)) { matchingDue = false; say([ctx.note?.words, lost].filter(Boolean).join(' '), true); return; }
    // Not yet (the file is still being looked at): tried again when it is recognised. Never, for a file that is no table.
    if (!page.applyMapping?.(kept, ref.name)) return;
    matchingDue = false;
    if (plainWf() && atStep()?.op !== 'check') return;   // not a word of columns at a step that has none on it
    say([ctx.note?.words, `The columns are matched as you left them at the step “${made.title}” (${ref.name}, kept with the workflow), not guessed afresh.`].filter(Boolean).join(' '), !!ctx.note?.warn);
  }

  // Choosing the workflow's file from the tracker keeps its handle where the browser gives one, so that
  // resuming is one click; elsewhere it is step 1's own picker.
  pickB.addEventListener('click', () => chain(async () => {
    if (ctx.keptHandle) {
      try {
        const ok = (await ctx.keptHandle.queryPermission?.({ mode: 'read' })) === 'granted' || (await ctx.keptHandle.requestPermission?.({ mode: 'read' })) === 'granted';
        if (ok) { const f = await ctx.keptHandle.getFile(); ctx.handle = ctx.keptHandle; ctx.handleFile = f; page.choose([f]); return; }
      } catch { /* moved, or refused: chosen again */ }
      ctx.keptHandle = null; ctx.render(false);
    }
    if (typeof window.showOpenFilePicker === 'function') {
      try {
        const [h] = await window.showOpenFilePicker();
        const f = await h.getFile(); ctx.handle = h; ctx.handleFile = f; page.choose([f]);
      } catch (e) { if (e?.name !== 'AbortError') page.pick(); }
    } else page.pick();
  }));
  useB.addEventListener('click', () => {
    const s = atStep(), main = s && ctx.wf ? (() => { try { return mainInput(ctx.wf, s); } catch { return null; } })() : null;
    const files = main?.map(heldFor);
    if (files?.length && files.every(Boolean)) page.choose(files);
  });

  /**
   * A file dropped in step 1, with the handle the browser gave for it (a promise, of null when it gave
   * none): kept as the picker's is, if it is a file's handle (a folder's, or anything else, is not).
   * Told before chosen(), so that the handle is settled when the file is.
   */
  function dropped(asked, file) {
    chain(async () => {
      let h = null;
      try { h = await asked; } catch { h = null; }
      if (h && h.kind === 'file' && typeof h.getFile === 'function' && h.name === file.name) { ctx.handle = h; ctx.handleFile = file; }
      else if (ctx.handleFile !== file) { ctx.handle = null; ctx.handleFile = null; }
    });
  }

  /**
   * The files a workflow chooses at a step, said from the start: "The other dataset: not yet chosen…", or by
   * name once chosen, with a way to forget them while no step has been done with them (runner.forget).
   */
  function lateRows(state, pend) {
    const recipe = state ? recipeOf(state) : pend ? RECIPES[pend.key] : null;
    if (!recipe) return [];
    return Object.entries(recipe.files || {}).filter(([, f]) => f.late).map(([key, f]) => {
      const at = recipe.steps.find((s) => Object.values(s.from || {}).includes(`$${key}`));
      const got = state?.files?.[key];
      const p = el('p', { className: 'track-late', textContent: got ? `${f.words}: ${names(got)}.`
        : `${f.words}: not yet chosen. It is chosen at the step “${at?.title || OPERATIONS[at?.op]?.title}”${at?.op === 'match' ? ", with Krisis's “Match with another dataset…”" : at?.op === 'revise' ? ", with Mneme's “Revise against the earlier version…”" : ''}.` });
      p.dataset.late = key; p.dataset.chosen = String(!!got);
      // Not for a workflow shared from WHG, read-only: its files are not this browser's to forget.
      if (got && ctx.wf && !ctx.changed && !ctx.viewing && state === ctx.wf && runner.forgettable(state, key)) {
        const b = el('button', { type: 'button', className: 'link methodos-forget', textContent: `Forget ${names(got)}` });
        b.dataset.late = key;
        p.append(' ', b);
      }
      return p;
    });
  }

  Object.assign(ctx, { lateEl, tableRead, chosen, restoreMatching, dropped, lateRows });
}
