// Methodos on the page: what its parts share (page.js puts them together). One object, `ctx`: the host's elements and
// functions (as mountMethodos was given them), the workflow's state, which any part may read and set, and the functions
// of each part that another calls, which the part adds as it is mounted.
//
// How a part reads it: what is made here, and an element or another constant of a part mounted before it, is taken by name
// at its top, as neither changes; the state is always read and set on the object (`ctx.wf`), never taken by name, which would
// be a copy; and another part's function is called on it too (`ctx.render()`), so that a call may go to a part mounted
// later. Only page.js, which mounts them all and then answers the host, takes the parts' functions by name.
import { RECIPES } from '../engine/methodos/recipes/index.js';
import * as runner from '../engine/methodos/runner.js';
import { atBoundary } from '../engine/methodos/record.js';
import { outputStore } from './outputs.js';
import { stepAt } from './seams.js';
import { PASTED_FILE_NAME } from '../engine/hermes/pasted.js';
import { PLAIN_COLUMNS } from '../engine/plain-columns.js';
import { MAIN } from './steps.js';
import { q } from './rows.js';

/** The object the parts share, from what the host gave (page.js, mountMethodos): with the tracker's elements, the state, and the functions every part asks of it. */
export function sharedContext(host) {
  const { banner, tracker, store, outputs } = host;
  const ctx = {
    ...host,
    // The workflow
    pending: null,   // the workflow chosen before any file: { key, answers, id, … }
    wf: null,   // the runner's state, as a record ({ id, name, created, saved, ...state })
    wfScope: null,   // the workflow's Scope (Issue #33), kept beside the runner's state and written with it (keep())
    changed: null,   // a record the version rule would not carry on: { record, words } (reconcile's 'changed' or 'refuse')
    note: null,   // what the tracker says beside the steps: { words, warn }
    active: null,   // the run under way that is the current step's: { id, op }
    viewing: null,   // a workflow shared from WHG, shown read-only: { read, blob, name, title, version }
    // The files chosen
    chosenRefs: null,   // the files chosen in step 1, as references
    handle: null, handleFile: null,   // the FileSystemFileHandle the workflow's file was chosen through, if any (Chromium)
    keptHandle: null,   // the handle kept for a resumed workflow
    ownMissed: [],   // the user's own files that could not be kept in this browser, and why
    putBack: null,   // a matching of columns to be shown again once its table is recognised: { mapping, name }
    // Carrying on by itself (carry-on.js)
    going: null,   // the step come to from one that ended cleanly, to be run if it asks nothing of anybody
    bringing: null,   // the step whose file was chosen for it, and is on its way
    cameTo: null,   // the step come to by going on (not back, nor after a reload), for the locations' step, which counts before it knows whether it asks anything
    // The step at hand
    asIs: null,   // the step "place" whose "This step is done" found the dataset unchanged
    loc: null,   // what the engine said it would do: { key, state: 'asking' | 'ready' | 'failed', refs, files, text, plan, withUnknown, words }
    quest: null,   // what is asked in the centre: { kind, head, text, acts: [{ act, words, primary, run }] }
    centred: false,   // the step's own buttons and words are in the centre (a workflow in plain words: centre.js)
    // The result (result.js)
    made: null,   // the result made and not yet downloaded: { id, outputs, file, name, target, counts }
    extra: null,   // the last file written after every step was done: { name, target }
    wanted: null,   // the format asked for of a dataset still being looked at
    // The project in WHG (whg-panel.js)
    whgLink: null, whgLinkFor: null,   // the link of the workflow shown to its project in WHG (store.js), and that workflow's id
  };
  // ---- The tracker: the workflow's steps, done, now, and to come, in the workflow rail. ------------
  // Before a file is chosen the workflow is `pending` (its recipe and answers, for this tab): the
  // runner starts when step 1's file is chosen (chosen()), and from then on the workflow is the
  // runner's state, kept as a record (src/engine/methodos/record.js) at every step boundary.
  const tList = q(tracker, '#methodos-track'), tTitle = q(tracker, '#methodos-tracker-title'), tWhere = q(tracker, '#methodos-tracker-where');
  const tSaid = q(tracker, '#methodos-said'), tMsg = q(tracker, '#methodos-message');
  const doneB = q(tracker, '#methodos-done'), backB = q(tracker, '#methodos-back'), pickB = q(tracker, '#methodos-pick');
  // The project file's (project-file.js): looked up here, as render() draws them.
  const projectEl = q(tracker, '#methodos-project'), projectWhat = q(tracker, '#methodos-project-what');
  const ownBox = q(tracker, '#methodos-project-own'), ownWords = q(tracker, '#methodos-project-own-words');
  const saveP = q(tracker, '#methodos-save-project'), openP = q(tracker, '#methodos-open-project');
  const replaceEl = q(tracker, '#methodos-replace'), replaceWords = q(tracker, '#methodos-replace-words');
  const openBanner = banner.querySelector('#methodos-open-banner');
  const downloadB = q(tracker, '#methodos-download');
  const choraB = q(tracker, '#methodos-chora');   // Chora's step: "Open Chora" (#chora), in the tracker as under the centre's title
  const cannotEl = q(tracker, '#methodos-cannot');
  const useB = q(tracker, '#methodos-use'), reopenB = q(tracker, '#methodos-reopen'), restartB = q(tracker, '#methodos-restart');
  const leaveB = q(tracker, '#methodos-leave'), keptEl = q(tracker, '#methodos-kept'), clearB = q(tracker, '#methodos-clear-kept');
  const sharedEl = q(tracker, '#methodos-shared');

  const outs = outputs || outputStore();   // the files the steps made, by SHA-256, to hand on to the next step (src/methodos/outputs.js)
  const heldFor = (r) => outs.held(r);
  let queue = Promise.resolve();
  const chain = (fn) => (queue = queue.then(fn).catch((e) => { say(e.message || String(e), true); ctx.render(false); }));
  const say = (words, warn = false) => { ctx.note = words ? { words, warn } : null; };
  const recipeOf = (r) => RECIPES[r.recipe?.key];
  /** A step's title as it is shown: the columns of a list pasted here are names to look over, which its user never put in columns. (No `state` yet: the workflow is planned, and waits for its file.) */
  const titleOf = (state, s) => (state && s.op === 'read.columns' && recipeOf(state)?.plain && state.files[fileKey(recipeOf(state))]?.[0]?.name === PASTED_FILE_NAME ? PLAIN_COLUMNS.pasted.title : s.title);
  /** Whether the workflow followed is one said in plain words (a recipe's `plain`: Map your data). */
  const plainWf = () => !!(ctx.wf && recipeOf(ctx.wf)?.plain);
  // The key of the files a workflow begins with, step 1's; undefined for a recipe that begins from none (Trace a historical map).
  const fileKey = (recipe) => Object.keys(recipe?.files || {}).find((k) => !recipe.files[k].late);

  /** The step the workflow is at: the one running or waiting, else the one that stopped, failed or was cancelled, else the next to do. */
  const atStep = (state = ctx.wf) => stepAt(state);
  const followed = (state) => state.steps.filter((s) => s.state !== 'skipped');
  /**
   * The references the step at hand takes from the files chosen in step 1 (its main input), or null; throws in words if an
   * earlier step is not done. Worked out without the files chosen at the step itself (a match's other dataset, not chosen
   * yet: runner.inputsOf, late 'leave'), so that the dataset the match takes, which an earlier step made and only this
   * browser holds, is offered ("Use …") and chosen again before the other one is.
   */
  function mainInput(state, s) {
    const slot = MAIN[s.op];
    if (!slot) return null;
    return runner.inputsOf(state, s.id, { late: 'leave' })[slot] || null;
  }
  async function keep() {
    if (!ctx.wf || !atBoundary(ctx.wf)) return;
    // The Scope is the page's own copy (wfScope), never a transition's: a step's run that began before the Scope
    // was changed, and ends after, writes its state without losing the change.
    const state = { ...ctx.wf };
    delete state.scope;
    const { record, kept } = await store.save(ctx.wfScope ? { ...state, scope: ctx.wfScope } : state, { name: ctx.wf.name || (ctx.chosenRefs?.[0]?.name) });
    ctx.wf = record;
    tracker.dataset.kept = kept;
    // The handle is kept only for the file the workflow began with (a later file chosen is a step's, not this).
    if (ctx.handle && ctx.handleFile && kept === 'browser' && sameRefs(ctx.chosenRefs, ctx.wf.files[fileKey(recipeOf(ctx.wf) || { files: {} })])) await store.keepHandle?.(ctx.wf.id, ctx.handle);
  }

  const names = (refs) => refs.map((r) => r.name).join(', ');
  const fromWhere = (state, s, refs) => {
    const by = state.steps.find((x) => x.state === 'done' && Object.values(x.outputs || {}).flat().some((r) => refs.some((m) => m.sha256 === r.sha256)));
    return by ? ` (made by the step “${by.title}”)` : '';
  };
  const notTheFiles = (s, main, differ) => `These are not the files the step “${s.title}” takes: ${differ.join(', ')} ${differ.length === 1 ? 'differs' : 'differ'}. Choose ${names(main)}${fromWhere(ctx.wf, s, main)} in step 1, as ${main.length === 1 ? 'it was' : 'they were'}, and run it again; a run on other files is not counted.`;

  const sameRefs = (a, b) => !!a && !!b && a.length === b.length && a.every((r) => b.some((x) => x.sha256 === r.sha256 && x.size === r.size));
  // The files a step takes that are chosen at it (a recipe's `late` files, by its slot and the files' key): [[slot, key]].
  const lateOf = (state, s) => Object.entries(s.from).map(([slot, ref]) => [slot, ref.startsWith('$') ? ref.slice(1) : null])
    .filter(([, key]) => key && recipeOf(state)?.files?.[key]?.late);

  return Object.assign(ctx, { tList, tTitle, tWhere, tSaid, tMsg, doneB, backB, pickB, projectEl, projectWhat, ownBox, ownWords,
    saveP, openP, replaceEl, replaceWords, openBanner, downloadB, choraB, cannotEl, useB, reopenB, restartB, outs, heldFor,
    chain, say, recipeOf, titleOf, plainWf, fileKey, atStep, followed, mainInput, keep, names, fromWhere, notTheFiles, leaveB,
    keptEl, clearB, sameRefs, lateOf, sharedEl });
}
