// Methodos on the page: a workflow in plain words carries on by itself from one step to the next (src/engine/plain-flow.js),
// and the comparison with a file an earlier step made (page.js puts the parts together).
import * as runner from '../engine/methodos/runner.js';
import { currentInput } from './seams.js';
import { FLOW, runsItself, reviewTally } from '../engine/plain-flow.js';
import { runOf, RECORDS } from './steps.js';
import { el } from './rows.js';

/** Going on: the file a step takes chosen for it, and a step that asks nothing of anybody run. */
export function mountCarryOn(ctx) {
  const { page, useB, outs, heldFor, chain, say, plainWf, atStep, mainInput, keep, names, fromWhere, sameRefs } = ctx;

  // The comparison a step asks for, with the file an earlier step made, which the workflow holds: one press, no file to find (simple S5).
  const compareB = el('button', { type: 'button', id: 'methodos-compare', className: 'primary', hidden: true });
  useB.after(' ', compareB);
  // In a workflow in plain words, a step that runs by itself and is not running (it stopped, the page was loaded again, it was gone back to): the button that runs it.
  const runB = el('button', { type: 'button', id: 'methodos-run', className: 'primary', hidden: true });
  const onB = el('button', { type: 'button', id: 'methodos-go-on', hidden: true });   // at a lookup gone back to: on to the review as it was (goBackTo)
  compareB.after(' ', runB, ' ', onB);
  /** The file(s) the compare step at hand compares with, when an earlier step made them and this browser holds every one; or null. */
  function compareInput(s) {
    if (!s || s.op !== 'compare' || !ctx.wf || ctx.changed || ctx.viewing || s.state === 'running') return null;
    let refs;
    try { refs = runner.inputsOf(ctx.wf, s.id, { late: 'leave' }).earlier; } catch { return null; }
    return refs?.length && refs.every((r) => !!heldFor(r)) && fromWhere(ctx.wf, s, refs) ? refs : null;
  }
  compareB.addEventListener('click', () => {
    const s = ctx.wf && !ctx.changed ? atStep() : null, refs = compareInput(s);
    if (!refs) return;
    let main = null;
    try { main = mainInput(ctx.wf, s); } catch { main = null; }
    if (main && !sameRefs(main, ctx.chosenRefs)) { say(`Choose ${names(main)} first (“Use ${names(main)}”): it is the file this step compares with ${names(refs)}.`, true); ctx.render(false); return; }
    page.compareWith?.(refs.map(heldFor));
  });

  // ---- A workflow in plain words carries on by itself (src/engine/plain-flow.js) ----------------------------
  // Come to a step from one that ended cleanly (`going`, that step's id), the file the step takes is chosen for it where
  // this browser holds it, and a step that asks nothing of anybody is run. A step gone back to, taken up after a reload,
  // or stopped, is not `going`: its button waits to be pressed, so that nothing runs over and over.
  let waitingTo = null;
  const arrive = () => { ctx.going = ctx.cameTo = plainWf() ? atStep()?.id ?? null : null; };
  /** The file(s) step `s` works on chosen in step 1, where they are held and another is chosen: true once they are on their way (detected() then carries on). */
  function bring(s) {
    const main = currentInput(ctx.wf, s);
    if (!main || sameRefs(main, ctx.chosenRefs) || !main.every((r) => !!heldFor(r))) return false;
    if (ctx.bringing !== s.id) { ctx.bringing = s.id; page.choose(main.map(heldFor)); }
    return true;
  }
  async function carryOn() {
    clearTimeout(waitingTo);
    if (!plainWf() || ctx.changed || ctx.viewing || ctx.active) return;
    const s = atStep();
    if (!s || ctx.going !== s.id) return;
    if (bring(s)) return;
    ctx.bringing = null;
    if (!runsItself(ctx.wf.recipe.key, s.id)) { ctx.going = null; return; }
    const main = currentInput(ctx.wf, s);
    if (!main || !sameRefs(main, ctx.chosenRefs)) { ctx.going = null; ctx.render(false); return; }   // not held here any more: asked for by its button
    // The decisions, where saving them would write nothing: not run, and no name is asked for them.
    if (s.op === 'apply') {
      let tally = null;
      try { const [ref] = runner.inputsOf(ctx.wf, s.id).work, f = heldFor(ref) || await outs.get(ref); tally = f ? reviewTally(JSON.parse(await f.text())) : null; } catch { tally = null; }
      if (tally && !tally.toSave) {
        ctx.wf = runner.complete(ctx.locateTake(s), s.id, { dataset: main }, { result: { said: FLOW.nothingToSave } });
        say(FLOW.nothingToSave); arrive(); await keep(); ctx.render(false); await carryOn(); return;
      }
    }
    // Still looking at the file, or at work: tried again when it is recognised, and after a moment.
    if (page.idle?.() === false) { waitingTo = setTimeout(() => chain(carryOn), 150); return; }
    ctx.going = null;
    await runStep(s);
  }
  /** Step `s` run as its own button would run it. */
  async function runStep(s) {
    if (s.op === 'compare') { const refs = compareInput(s); if (refs) page.compareWith?.(refs.map(heldFor)); else ctx.render(false); return; }
    // The review the decisions are in, open again first where it was put away.
    if (RECORDS.has(s.op) && !page.reviewShown?.()) { const ref = ctx.reviewInput(s); if (ref) await ctx.openKept(heldFor(ref)); }
    page.run?.(runOf(s.op));
    ctx.render(false);
  }
  runB.addEventListener('click', () => chain(async () => {
    const s = atStep();
    if (!plainWf() || !s || ctx.active || ctx.changed || ctx.viewing) return;
    say(null);
    ctx.going = s.id; await carryOn();
  }));

  // The files chosen are recognised (their format known): what the step at hand offers may change with it.

  const detected = () => chain(async () => {
    if (!ctx.wf) return;
    await ctx.restoreMatching(); ctx.render(false);
    if (ctx.wanted && !atStep()) { const t = ctx.wanted; ctx.wanted = null; page.convertTo?.(t); return; }
    await carryOn();
  });

  Object.assign(ctx, { compareB, runB, onB, compareInput, arrive, bring, carryOn, detected });
}
