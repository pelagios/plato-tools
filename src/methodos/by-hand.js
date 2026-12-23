// Methodos on the page: the steps only the user can do: the result of each taken from the page as it stands when it is said to
// be done, or from what Chora or the map-image tool saved (page.js puts the parts together).
import { OPERATIONS } from '../engine/methodos/operations.js';
import * as runner from '../engine/methodos/runner.js';
import { refsOf } from '../engine/methodos/handoffs.js';
import { currentInput } from './seams.js';
import { regionsSettled, notReviewed, columnsProblem } from '../engine/methodos/containment.js';
import { PLAIN_MAP } from '../engine/plain.js';
import { FLOW } from '../engine/plain-flow.js';
import { VIEW, onMap, georefOpen } from './steps.js';
import { el, q } from './rows.js';

/** The interactive steps: "This step is done", a save or a map made in Chora, and a file saved from the map-image tool. */
export function mountByHand(ctx) {
  const { tracker, page, doneB, chain, say, plainWf, atStep, keep, names, sameRefs } = ctx;

  // ---- What only the user can say: an interactive step's result, taken from the page as it stands.
  /** The columns as they are matched on the page, with how the table is read where that is not simply; or null. */
  function matchingNow() { const m = page.mapping(), reading = m && page.reading?.(); return m ? (reading ? { columns: m, reading } : m) : null; }
  async function resultOf(s) {
    if (s.op === 'read.columns') {
      const m = page.mapping();
      if (!m) throw new Error('Choose the table in step 1 and match its columns first: there is no matching of columns yet.');
      // A table the steps after could not use is told so here, with the remedy, not three steps on (simple S1, robust R-07).
      const why = columnsProblem(m, { recipe: ctx.wf.recipe?.key, numbered: !!page.numbered?.() });
      if (why) throw new Error(why);
      // With how the table is read (its sheet, the row of its headings), where that was not simply its first row: the steps after read it so too.
      return { mapping: await ctx.refsHeld([new File([JSON.stringify(matchingNow(), null, 2)], 'columns.json', { type: 'application/json' })], 'mapping') };
    }
    if (s.op === 'lookup.levels') {
      // The region review open on the page, of the dataset this step takes, with every region settled.
      const r = page.review();
      if (!r) throw new Error(`There is no review open: begin the region review (press "${plainWf() ? 'Find the regions' : 'Review the regions level by level'}", below) on the dataset, and settle every region first.`);
      const work = JSON.parse(r.text);
      const other = notReviewed(work, runner.inputsOf(ctx.wf, s.id).subjects || []);
      if (other.length) throw new Error(`The review open was not made of ${other.join(', ')}, the dataset this step takes: choose it in step 1, and begin the region review on it.`);
      regionsSettled(work);
      return { work: await ctx.refsHeld([new File([r.text], r.name, { type: 'application/json' })], 'work.krisis') };
    }
    if (s.op === 'review') {
      const r = page.review();
      if (!r) throw new Error('There is no review open: look the places up, and decide on the candidates, first.');
      const why = ctx.notTheMatch(s, r);
      if (why) throw new Error(`${why} ${ctx.reviewInput(s) ? `Open the review the match made (“Open the review (${ctx.reviewInput(s).name})”), and decide there.` : 'Do the match again with the files it took.'}`);
      return { work: await ctx.refsHeld([new File([r.text], r.name, { type: 'application/json' })], 'work.krisis') };
    }
    if (s.op === 'wikidata.items') {
      // Issue #36: the review open, with whatever the "Wikidata items" panel recorded in it (the search, the batch, the
      // Q-ids), is the step's result: optional, so a review with nothing minted is handed on as it is, and said so.
      const r = page.review();
      if (!r) throw new Error('There is no review open: open the review this workflow made (“Open the review”), and use its panel “Wikidata items”; or say the step is done with the review open, if there is no item to make.');
      const work = JSON.parse(r.text);
      const other = notReviewed(work, runner.inputsOf(ctx.wf, s.id).subjects || []);
      if (other.length) throw new Error(`The review open was not made of ${other.join(', ')}, the dataset this step takes: open the review this workflow made.`);
      const minted = Object.keys(work.mint?.qids || {}).length;
      say(minted ? `${minted} Wikidata ${minted === 1 ? 'item' : 'items'} recorded in the review: the next step writes ${minted === 1 ? 'it' : 'them'} into the dataset.` : 'No Wikidata item was recorded in the review: the workflow goes on with the review as it is.');
      return { work: await ctx.refsHeld([new File([r.text], r.name, { type: 'application/json' })], 'work.krisis') };
    }
    if (s.op === 'place') {
      // By hand: the dataset saved in Chora, chosen in step 1 (as its save chooses it), or another.
      const files = page.files();
      if (!files.length) throw new Error(plainWf() ? PLAIN_MAP.chooseSaved : 'Choose the dataset you saved in Chora in step 1 first.');
      // The very dataset that went to Chora (still chosen in step 1, as Chora shows it) is not taken as the step's result
      // unasked: nothing drawn there is in it. Two plain ways on: the file saved there, or "Nothing to draw".
      const went = currentInput(ctx.wf, s), refs = await refsOf(files, 'dataset');
      if (went && sameRefs(went, refs)) {
        ctx.asIs = s.id;
        throw new Error(plainWf() ? PLAIN_MAP.unchanged(names(went)) : `${names(went)} is the dataset that went to Chora, as it was: nothing drawn there is in it. Save it in Chora once you have drawn, or choose the file you saved there in “Choose your data”; or, if there was nothing to draw, say so (“Nothing to draw: go on with this dataset”).`);
      }
      return { dataset: await ctx.refsHeld(files, 'dataset', { own: true }) };
    }
    if (s.op === 'trace') {
      // By hand: the dataset traced and saved in Chora, chosen in step 1 (as its save chooses it). Nothing went to
      // this step: its dataset is made there, from the map.
      const files = page.files();
      if (!files.length) throw new Error('Trace the places in Chora and save the dataset there first: its save chooses it in “Choose your data”, and does this step.');
      return { dataset: await ctx.refsHeld(files, 'dataset', { own: true }) };
    }
    if (s.op === VIEW) {
      // Seen, and said so: the dataset that was shown is handed on as it is (one saved on the map from it does the step by itself: placed).
      const went = currentInput(ctx.wf, s);
      if (!went) throw new Error(`The step “${s.title}” has no dataset to hand on: an earlier step is not done.`);
      return { dataset: went };
    }
    if (s.op === 'map.export') throw new Error('Make the map in Chora (“Make a map”, under its places) and download it there: its download does this step.');
    if (s.op === 'georeference') {
      // Said done: only once the tool has an image and has fitted it (the image and its points are the tool's, kept by it; nothing is handed on).
      const g = page.georef?.();
      if (!g?.image) throw new Error(`${georefOpen()}, choose the map image there and place its control points first: the step is done once the image is fitted.`);
      if (!g.fitted) throw new Error(`${g.image} is not fitted yet (${g.points === 1 ? '1 control point' : `${g.points} control points`}): place points in the tool until it says how the image is fitted, then say the step is done.`);
      return {};
    }
    if (s.op === 'georeference.save') {
      const g = page.georef?.();
      if (!g?.saved?.length) throw new Error('No file has been saved from the tool since this page was loaded: save the ones you want there (“Save the georeference”, under the control points). The first one saved does this step.');
      return {};
    }
    throw new Error(`The step “${s.title}” is done by the tools, when its run finishes.`);
  }
  async function finishInteractive(s, outputs) {
    const tally = plainWf() && s.op === 'review' ? page.reviewTally?.() : null;
    let w = ctx.wf.status === 'idle' ? runner.next(ctx.wf) : ctx.wf;
    if (w.current !== s.id) throw new Error(`The workflow is not at the step “${s.title}”.`);
    ctx.wf = runner.complete(w, s.id, outputs, tally ? { result: { decided: tally.decided, matched: tally.matched } } : {});
    ctx.asIs = null;
    if (s.op !== 'wikidata.items') say(null);   // its result says what it recorded (resultOf)
    ctx.arrive();
    await keep(); ctx.render(false);
  }
  /**
   * The dataset a save in Chora wrote (`files`, as chosen in step 1 by the page), from the dataset Chora
   * had open (`base`): with the workflow at its step "place", and `base` the dataset that went to that
   * step, the step's result, and the step is done (kept like a run's output). Saved from another dataset,
   * the step is not done, and both here and under the save it is said why. Resolves with what to say of it
   * under Chora's save, in words, or null when the workflow is not at that step.
   */
  function placed(files, base, { traced = false } = {}) {
    return new Promise((resolve) => chain(async () => {
      const s = ctx.wf && !ctx.changed ? atStep() : null;
      // Chora's two steps: drawing on a dataset that went to it ("place"), or tracing a map into a new one ("trace").
      // And the step at which the places are seen on the map: a dataset saved there from the one shown (a place put there by hand) is its result.
      if (!s || !onMap(s.op)) { resolve(null); return; }
      // The step "trace" takes no dataset to guard by: it is done only by a save of places traced from a map.
      if (s.op === 'trace' && !traced) {
        const why = `It was not saved from a map traced into a new dataset (it adds no place traced from a map), so the step “${s.title}” is not done with it.`;
        say(`${why} Trace the map into a new dataset in Chora (“Trace into a new dataset”), and save there; or choose a dataset you traced and saved there, and say the step is done.`, true); ctx.render(false);
        resolve(why); return;
      }
      const went = currentInput(ctx.wf, s);
      if (went && base && !sameRefs(went, await refsOf([...base], 'dataset'))) {
        const why = `It was saved from ${[...base].map((f) => f.name).join(', ')}, not from ${names(went)}, the dataset that went to the step “${s.title}”, so the step is not done with it.`;
        say(`${why} ${plainWf() ? PLAIN_MAP.notFromIt(names(went)) : `Open ${names(went)} in Chora and save there, or choose a file saved from it and say the step is done.`}`, true); ctx.render(false);
        resolve(why); return;
      }
      try { await finishInteractive(s, { dataset: await ctx.refsHeld([...files], 'dataset') }); } catch (e) { say(e.message, true); ctx.render(false); resolve(null); return; }
      chain(ctx.carryOn);
      const next = atStep();
      say(plainWf() ? PLAIN_MAP.saved(names(files), s.title) : `${names(files)}, saved in Chora: the step “${s.title}” is done with it.`); ctx.render(false);
      resolve(`The workflow's step “${s.title}” is done with it${next ? `, and the workflow goes on to “${next.title}”: leave the map to carry on` : ''}.`);
    }).then(() => resolve(null)));
  }
  /**
   * A map made in Chora and downloaded (`files`: the SVG or the PNG, #37), from the dataset Chora had open (`base`):
   * with the workflow at its step "map.export", and `base` the dataset that went to that step, the step's result, a
   * hand-off of type `map`, and the step is done. Made from another dataset, it is not, and both here and under the
   * download it is said why. Resolves with what to say of it, in words, or null when the workflow is not at that step.
   */
  function mapped(files, base) {
    return new Promise((resolve) => chain(async () => {
      const s = ctx.wf && !ctx.changed ? atStep() : null;
      // The step done already by one download (the SVG, say), and the other (the PNG) downloaded after: both are its result.
      const last = ctx.wf && !ctx.changed && !s ? [...ctx.wf.steps].reverse().find((x) => x.state === 'done') : null;
      if (last?.op === 'map.export') {
        try { ctx.wf = runner.addOutputs(ctx.wf, last.id, { map: await ctx.refsHeld([...files], 'map') }); await keep(); }
        catch (e) { say(e.message, true); ctx.render(false); resolve(null); return; }
        say(`${names(files)}, made in Chora: kept with the step “${last.title}”, beside what it gave before.`); ctx.render(false);
        resolve(`It is kept with the workflow's step “${last.title}”, beside the map downloaded before.`); return;
      }
      if (!s || s.op !== 'map.export') { resolve(null); return; }
      const went = currentInput(ctx.wf, s);
      if (went && base && !sameRefs(went, await refsOf([...base], 'dataset'))) {
        const why = `It was made from ${[...base].map((f) => f.name).join(', ')}, not from ${names(went)}, the dataset that went to the step “${s.title}”, so the step is not done with it.`;
        say(`${why} Open ${names(went)} in Chora, and make the map from it.`, true); ctx.render(false);
        resolve(why); return;
      }
      try { await finishInteractive(s, { map: await ctx.refsHeld([...files], 'map') }); } catch (e) { say(e.message, true); ctx.render(false); resolve(null); return; }
      say(`${names(files)}, made in Chora: the step “${s.title}” is done with it.`); ctx.render(false);
      resolve(`The workflow's step “${s.title}” is done with it.`);
    }).then(() => resolve(null)));
  }
  /**
   * A file of the georeference saved in the map-image tool (`name`): with the workflow at its step "georeference.save", the
   * step is done (the file is the user's, on their computer: the workflow keeps no copy and hands nothing on). Resolves with
   * what to say of it under the save, in words, or null when the workflow is not at that step.
   */
  function georefSaved(kind, name) {
    return new Promise((resolve) => chain(async () => {
      const s = ctx.wf && !ctx.changed ? atStep() : null;
      if (!s || s.op !== 'georeference.save') { resolve(null); return; }
      try { await finishInteractive(s, {}); } catch (e) { say(e.message, true); ctx.render(false); resolve(null); return; }
      say(`${name}, saved from the tool: the step “${s.title}” is done. The other files can still be saved there.`); ctx.render(false);
      resolve(`The workflow's step “${s.title}” is done with it.`);
    }).then(() => resolve(null)));
  }
  // "Nothing to draw: go on with this dataset": offered once "This step is done" found the dataset that
  // went to Chora unchanged; the step is done with it, as it went, said in words.
  const asIsB = el('button', { type: 'button', id: 'methodos-as-is', hidden: true, textContent: 'Nothing to draw: go on with this dataset' });
  doneB.after(' ', asIsB);
  asIsB.addEventListener('click', () => chain(async () => {
    const s = atStep();
    if (!s || s.op !== 'place' || ctx.asIs !== s.id) return;
    const went = currentInput(ctx.wf, s);
    if (!went) return;
    await finishInteractive(s, { dataset: went });
    say(plainWf() ? PLAIN_MAP.nothingDrawn(names(went)) : `Nothing drawn in Chora: the workflow goes on with ${names(went)}, as it went there.`); ctx.render(false);
    await ctx.carryOn();
  }));
  /** The step at hand said done. `sure`: the places still open in the review have been asked about. */
  async function sayDone(sure = false) {
    const s = atStep();
    if (!s || OPERATIONS[s.op].kind !== 'interactive') return;
    const open = !sure && plainWf() && s.op === 'review' ? page.reviewTally?.()?.open || 0 : 0;
    if (open) {
      const w = FLOW.stillOpen(open);
      ctx.ask({ kind: 'still-open', head: w.head, text: w.text, acts: [{ act: 'yes', words: w.yes, primary: true, run: () => sayDone(true) }, { act: 'no', words: w.no, run: () => page.toReview?.() }] });
      return;
    }
    try { await finishInteractive(s, await resultOf(s)); } catch (e) { say(e.message, true); if (s.op === 'read.columns' && ctx.note) ctx.note.columns = true; ctx.render(false); return; }
    if (ctx.wf.earlier && s.op === 'lookup.levels') { ctx.wf.earlier.work = ctx.wf.steps.find((x) => x.id === s.id).outputs.work; await keep(); }
    if (!atStep()) q(tracker, '#methodos-leave').focus();
    await ctx.carryOn();
  }
  doneB.addEventListener('click', () => chain(() => sayDone()));
  /** The columns are not as they were (one chosen, the rows numbered): what was said of them when the step was refused is said no more. */
  const columnsChanged = () => { if (!ctx.centred || atStep()?.op !== 'read.columns') return; if (ctx.note?.columns) say(null); ctx.reviewChanged(); };

  Object.assign(ctx, { matchingNow, placed, mapped, georefSaved, asIsB, columnsChanged });
}
