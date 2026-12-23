// Methodos on the page: a workflow kept from before taken up where it was left (page.js puts the parts together; the version
// rule is src/engine/methodos/record.js).
import { plan } from '../engine/methodos/interview.js';
import { RECIPES } from '../engine/methodos/recipes/index.js';
import { reconcile } from '../engine/methodos/record.js';
import { currentInput, keptBy } from './seams.js';
import { PLAIN_MAP } from '../engine/plain.js';

/** The workflow kept in this browser, carried on as the page loads, or as a project is opened. */
export function mountTakeUp(ctx) {
  const { store, page, outs, heldFor, chain, say, recipeOf, plainWf, atStep, keep, names, fromWhere } = ctx;

  // A workflow kept from before is taken up by the version rule (record.js, reconcile()), whose words the
  // tracker shows: the newest, begun or not.
  const takenUp = Promise.all([store.list(), store.pendings()]).then(([[r], [pd]]) => chain(async () => {
    if (ctx.wf || ctx.pending) return;
    if (pd && (!r || pd.saved > r.saved)) {
      if (!RECIPES[pd.key]) { await store.dropPending(pd.id); return; }
      try { plan(pd.key, pd.answers); } catch { await store.dropPending(pd.id); return; }
      ctx.pending = { id: pd.id, key: pd.key, answers: pd.answers, ...(pd.scope ? { scope: pd.scope } : {}) };
      say('Taken up where it was left: chosen before any file.');
      ctx.render(false); return;
    }
    if (!r) return;
    const v = reconcile(r, recipeOf(r));
    if (v.action === 'continue') { if (await takeUp(v, r)) return; } else ctx.changed = { action: v.action, record: r, words: v.words };
    ctx.render(false);
  })).catch(() => {});
  /**
   * Carry on with `v.state`, the version rule's 'continue' for the record `r` (kept from before, or read
   * from a project): the files kept in this browser are taken for the tab, and the file the step works
   * on, the user's own or a step's, is chosen again (seams.js currentInput): at Chora's step, the dataset
   * that went to the map, so that it is shown without choosing it. `opened` is said first (a project
   * opened, whose record is kept here from now). True once it has drawn the tracker and chosen the file.
   */
  async function takeUp(v, r, opened = '') {
    ctx.wf = v.state; ctx.wfScope = ctx.wf.scope ?? null;
    if (ctx.wf.status !== r.status || opened) await keep();   // a step the page was closed in is failed, and kept so
    ctx.keptHandle = await store.handleFor?.(ctx.wf.id) || null;
    for (const ref of keptBy(ctx.wf)) await outs.get(ref);   // the user's file and the steps' kept in this browser, for the tab
    const s = atStep();
    const main = currentInput(ctx.wf, s);
    const ready = main && main.every((x) => !!heldFor(x)) ? main.map(heldFor) : null;
    const chosenAgain = ready ? ` ${names(main)} is chosen again in “Choose your data”.` : '';
    const first = [opened, v.words].filter(Boolean).join(' ');
    if (s?.op === 'place') say([first, plainWf() ? PLAIN_MAP.takenUp(chosenAgain) : `At Chora's step:${chosenAgain} Open Chora to draw: its save does this step with the dataset it writes. Or choose a dataset you saved in Chora before, and say the step is done.`].filter(Boolean).join(' '));
    else if (s?.op === 'trace') say([first, 'At Chora\'s step: open Chora to trace the map. What you have traced and not yet saved is kept there; its save does this step with the dataset it writes.'].filter(Boolean).join(' '));
    else if (s?.op === 'map.export') say([first, `At Chora's step:${chosenAgain} Open Chora, frame the view and make the map there (“Make a map”): its download does this step.`].filter(Boolean).join(' '));
    else if (ready) say([first, `Taken up where it was left, with ${names(main)}${fromWhere(ctx.wf, s, main)}, kept in this browser: it is chosen in step 1 for you.`].filter(Boolean).join(' '));
    else say([first, main ? `Taken up where it was left. Choose ${names(main)} again in step 1 to carry on: the file is checked to be the one the workflow recorded.` : 'Taken up where it was left.'].filter(Boolean).join(' '));
    if (!ready) return false;
    ctx.render(false);
    if (plainWf()) say(opened || null);   // where it was left is where it is: said by the list, and by the step (what was opened, and that it was whole, is said)
    // Chosen for the step once the engine is ready, unless the user has chosen a file meanwhile.
    const ok = await page.ready?.();
    if (ok !== false && !ctx.chosenRefs && !page.files().length) {
      // What is said here stays: the user did not choose the file, so what the tracker says of it (chosen(), next in the queue) comes after, not in
      // its place. A project opened said that every part was checked, and what was left out of it, for a quarter of a second.
      const taken = ctx.note;
      page.choose(ready);
      chain(async () => { if (!ctx.wf || !taken?.words || ctx.note?.words === taken.words || (!ctx.note && !plainWf())) return; say([taken.words, ctx.note?.words].filter(Boolean).join(' '), taken.warn || ctx.note?.warn); ctx.render(false); });
    }
    return true;
  }

  Object.assign(ctx, { takenUp, takeUp });
}
