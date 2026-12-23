// Methodos on the page: the interview, and the tracker that keeps the user's place in the workflow
// it chooses (docs/plans/methodos.md, sections 3 and 4.4, and phase 3 of section 9). Two
// self-contained components, each mounted on an element the host gives it, so that where they sit on
// the page can change without changing them; the host (src/app.js) is told the step the workflow is
// at through onStep, and narrows step 2 to that step's tool (#tool=) and says the step in #for-tool.
// A visitor who never opens Methodos sees the page as it was: nothing here runs until they do, bar
// reading the store for a workflow kept from before.
//
// This file puts the parts together and answers the host; each part is a file of its own beside it, named for what it
// does, and what they share is in context.js.
import { repeatsAt } from '../engine/methodos/operations.js';
import * as runner from '../engine/methodos/runner.js';
import { doneWords } from '../engine/plain-steps.js';
import { mountInterview } from './interview.js';
import { mountCounts } from './counts.js';
import { mountRuns } from './runs.js';
import { mountCarryOn } from './carry-on.js';
import { mountResult } from './result.js';
import { mountChosen } from './chosen.js';
import { mountKept } from './kept.js';
import { mountReview } from './review.js';
import { mountByHand } from './by-hand.js';
import { mountLocate } from './locate.js';
import { mountCentre } from './centre.js';
import { mountBack } from './back.js';
import { mountWhgCard } from './whg-card.js';
import { mountTrackList } from './track-list.js';
import { mountTracker } from './tracker.js';
import { mountTakeUp } from './take-up.js';
import { mountProjectFile } from './project-file.js';
import { mountWhgPanel } from './whg-panel.js';
import { mountSharedView } from './shared-view.js';
import { sharedContext } from './context.js';
import { label } from '../lib/press.js';

/**
 * Mount Methodos: `banner` is the one line that opens the interview, hidden while the interview is
 * open or a workflow is followed; `interview` and `tracker` are the two components' elements
 * (index.html); `store` is phase 2's store (src/methodos/store.js, workflowStore()); `onStep(step)` is
 * told each step the workflow comes to, as { id, n, title, tool, text, link } (n: its place among the
 * steps followed, from 0; title: "Step n of N: Tool, what it does"; tool: a #tool= key or null; text: what
 * #for-tool says of the workflow, the step itself left to the title), and null
 * when it is left or every step is done. `page` is what the host gives of itself:
 *   files()          the files chosen in step 1;          choose(files)  choose these in step 1;
 *   pick()           open step 1's file picker;           output(name)   a File the last run wrote;
 *   ready()          a promise, settled when the engine is ready for a file;
 *   mapping()        the matching of columns shown, or null;
 *   reading()        optional: how the table is read, where a run must be told ({ sheet, headingRow, firstRowIsPlace }), or null;
 *   numbered()       optional: whether the rows of the table are numbered for ids ("Number the rows"), no column being the id;
 *   target()         the format chosen to convert to, as a conversion's target key;
 *   compareWith(files)  run the version check of the files chosen against `files`, as "Compare with the earlier version…" does once they are chosen;
 *   applyMapping(m, name)  show the matching `m` (as mapping() gave it, kept under `name`) for the table chosen, as a saved
 *                    matching loaded is; false when the file chosen is not a table, or is not recognised yet;
 *   review()         the review open, as { text, name }, or null;   reviewShown()  whether it is on the page;
 *   openWork(file)   open a Krisis work file, as "Resume a review" does;  pickWork()  choose one;
 *   ownTarget()      the format of the files chosen, as a conversion's target key, or null;
 *   base()           the base address in Options;  setBase(v)  write one there (the one store of it);
 *   forgetKept()     let the file kept from the main page go (src/lib/kept-file.js), with "Clear them";
 *   letGo(files)     a workflow is let go: keep the user's own files it held as the main page's kept file.
 *   parked()         the result of an earlier step's run, put away as the workflow went on, as { step, words }, or null;
 *   reopenResult()   show that result again.
 *   saveTarget(name) where a project is saved, asked for at the click: a promise of { write(chunk),
 *                    close(), abort() }, or of null when the user closed the save dialogue;
 *   secrets()        what a project must never hold (the WHG token), to refuse a part that does;
 *   openReview(file, files)  open a review read from a project, on `files` (chosen first, if none is).
 *   hasToken()       whether the WHG token is held;   askToken()  show the WHG section's token field, the focus in it;
 *   collaborate(el)  the "Needs permission" line for collaborate:whg, in `el`;   shareBase()  the page's own address.
 * `whg` is the page's dealings with WHG's Workbench (src/methodos/whg.js, whgProjects()), or null.
 * `build` is { version, commit } of these tools, written into a project; `projectFile` the input that chooses a project to
 * open, and `projectSaid` where what came of it is said while the tracker is not shown.
 * Returns { open(), chosen(files), placed(files), began(run), ended(run), keepChanged(on), id(), following(), viewShared(token),
 * openFromWhg(), shareTokens() }:
 * the host tells it the files chosen, the dataset a save in Chora wrote (placed), and each run of a tool as
 * it begins ({ op, files }) and ends ({ op, report, outputs, incomplete } or { op, error, partial } or
 * { op, waiting } or { op, cancelled }).
 */
export function mountMethodos({ banner, interview, tracker, store, onStep, onScope, tools, page, outputs = null, build = null, projectFile = null, projectSaid = null, whg = null }) {
  // What the parts share: the host's elements and functions, and the workflow's state (context.js). Each part adds its own functions to it.
  const ctx = sharedContext({ banner, interview, tracker, store, onStep, onScope, tools, page, outputs, build, projectFile, projectSaid, whg });
  mountInterview(ctx);
  mountCounts(ctx);
  mountRuns(ctx);
  mountCarryOn(ctx);
  mountResult(ctx);
  mountChosen(ctx);
  mountKept(ctx);
  mountReview(ctx);
  mountByHand(ctx);
  mountLocate(ctx);
  mountCentre(ctx);
  mountBack(ctx);
  mountWhgCard(ctx);
  mountTrackList(ctx);
  mountTracker(ctx);
  mountTakeUp(ctx);
  mountProjectFile(ctx);
  mountWhgPanel(ctx);
  mountSharedView(ctx);
  const { baseChanged, offerMap, open, endEl, doneB, downloadB, chain, say, recipeOf, atStep, followed, keep, began, ended,
    carryOn, tableName, tableRead, chosen, placed, mapped, georefSaved, columnsChanged, onMapNow, onePrimary, goBackTo,
    openEarlier, holdReview, dropped, keepChanged, redrawWhgAsk, render, takenUp, reviewChanged, detected, shareTokens,
    openFromWhg, tokenGiven, viewShared, ownTable } = ctx;

  // following(): a workflow is followed, begun or about to begin with the files chosen (pending): what is
  // chosen is the workflow's, so the main page does not choose its kept file over it on a return (src/app.js, keptAtStart).
  // takenUp(): settled once a workflow kept from before is taken up (and its file chosen again), or found to be none.
  // Scope (Issue #33): the workflow's, kept in its record (or with it while it is pending), saved when it is
  // changed, and gone with the workflow. scope() is the record's as kept, to be read through scope.js's
  // normaliseScope, or null; setScope(s) keeps a new one, refused (false) when no workflow can take it.
  // The new Scope is the workflow's at once (what is drawn next reads it); only the writing waits its turn.
  // A record the version rule would not carry on (`changed`) has its Scope too, edited and kept with it.
  const scopeNow = () => (ctx.wf ? ctx.wfScope : ctx.pending ? ctx.pending.scope : ctx.changed ? ctx.changed.record.scope : null) ?? null;
  function setScope(s) {
    if (!ctx.wf && !ctx.pending && !ctx.changed) return false;
    if (ctx.wf) ctx.wfScope = s;
    else if (ctx.pending) ctx.pending = { ...ctx.pending, scope: s };
    else ctx.changed = { ...ctx.changed, record: { ...ctx.changed.record, scope: s } };
    const was = { wf: !!ctx.wf, pending: ctx.pending, record: ctx.changed?.record };
    chain(async () => {
      if (was.wf) await keep();
      else if (was.pending) await store.savePending(was.pending);
      else if (was.record) await store.save(was.record);
      render(false);
    });
    return true;
  }

  // step(): the step at hand, { id, op, answers }, or null: Chora reads it (its step "trace" is done there, from the map).
  /**
   * The format the step at hand writes, for the list beside Convert (src/app.js, fillTargets): { step, value, choices },
   * or null where the step converts nothing. `value` is the format the step names, or the workflow's answer where the
   * recipe leaves it to the question "In what format do you want the result?"; `choices` that question's, in its order
   * (the formats listed first, in plain words), and none for a step whose format is fixed.
   */
  const targetAt = () => {
    if (!ctx.wf || ctx.changed || ctx.viewing) return null;
    const asks = (x) => recipeOf(ctx.wf)?.steps.find((r) => r.id === x.id)?.options?.target === '$target';
    const s = atStep();
    // Every step done, the last of them the one that wrote the result: the same list, so that the result can be written in another format too.
    if (!s) { const last = followed(ctx.wf).at(-1); return last?.op === 'convert' && last.state === 'done' && asks(last) ? { step: last.id, value: null, choices: recipeOf(ctx.wf).asks?.target?.choices || [], ended: true } : null; }
    if (s.op !== 'convert') return null;
    return { step: s.id, value: typeof s.options?.target === 'string' ? s.options.target : null, choices: asks(s) ? recipeOf(ctx.wf).asks?.target?.choices || [] : [] };
  };
  /**
   * An answer to one of the recipe's questions changed at the workflow's first step (the regions, offered at the columns
   * once the table is seen to give them), as if it had been given at the start: the plan is made again with it. Nothing is
   * done yet at that step, so nothing is lost; at any later step it changes nothing.
   */
  function answer(key, value) {
    chain(async () => {
      const recipe = ctx.wf && !ctx.changed && !ctx.viewing ? recipeOf(ctx.wf) : null, s = recipe && atStep();
      if (!s || s.id !== ctx.wf.steps[0].id || !Object.hasOwn(recipe.asks || {}, key) || ctx.wf.answers[key] === value) return;
      ctx.wf = { ...ctx.wf, ...runner.start(recipe, { ...ctx.wf.answers, [key]: value }, ctx.wf.files) };
      say(null); await keep(); render(false);
    });
  }

  const stepNow = () => { const s = ctx.wf && !ctx.changed && !ctx.viewing ? atStep() : null; return s ? { id: s.id, op: s.op, repeats: repeatsAt(ctx.wf.recipe.key, s.op), next: followed(ctx.wf)[followed(ctx.wf).indexOf(s) + 1]?.op ?? null, answers: { ...ctx.wf.answers } } : null; };
  /** The map opened, or left: the step's own button is said, and marked, as it now stands. */
  const mapShown = () => { if (ctx.centred) { label(doneB, doneWords(atStep()?.op, onMapNow())); onePrimary(); } };
  return { open, chosen, tableName, tableRead, offerMap, mapShown, onePrimary, reviewChanged, columnsChanged, allowWhgHere: (first) => (first ? page.allowWhg() : page.reloadPage()), openEarlier: () => chain(openEarlier), holdReview, asIs: () => (atStep() ? downloadB : endEl.querySelector('[data-act="full"]') || endEl.querySelector('[data-act="again"]'))?.click(), carryOn: () => chain(carryOn), goBackTo: (id, more) => chain(() => goBackTo(id, more)), placed, mapped, georefSaved, began, ended, dropped, keepChanged, permissionsChanged: () => redrawWhgAsk(), detected, baseChanged, targetAt, id: () => ctx.wf?.id || null, step: stepNow, answer, ownTable, following: () => !!(ctx.wf || ctx.pending || ctx.changed), takenUp: () => takenUp,
    scope: scopeNow, setScope, scoped: () => !!(ctx.wf || ctx.pending || ctx.changed), viewShared, openFromWhg, shareTokens: () => [...shareTokens], tokenGiven };
}
