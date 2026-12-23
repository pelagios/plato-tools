// Methodos on the page: the review of the candidates, as the workflow has it: whether the one open is the step's, how many
// decisions it holds, and opening it again after a reload, another run, or a step gone back to (page.js puts the parts together).
import * as runner from '../engine/methodos/runner.js';
import { reviewDiffers } from '../engine/methodos/containment.js';
import { reviewTally, anyAnswer } from '../engine/plain-flow.js';
import { RECORDS, WHG_STEPS } from './steps.js';
import { el } from './rows.js';

/** The review the workflow's steps take and give, opened again where it was put away. */
export function mountReview(ctx) {
  const { page, reopenB, onB, outs, heldFor, chain, say, plainWf, atStep, keep, names, sameRefs } = ctx;

  // The review a step waits for, opened again from the work file the step before made, once another run has put it away
  // (the check of a match's other dataset, between the match and its review), on the dataset it was made of.
  const reviewB = el('button', { type: 'button', id: 'methodos-open-review', hidden: true });
  reopenB.after(' ', reviewB);

  /** Whether anything was looked up in this workflow, or a review of it is open: what going back past the lookup, or another table, would lose. */
  const lookedUp = () => !!ctx.wf && (!!page.reviewShown?.() || !!ctx.wf.earlier || !!ctx.wf.reviewing || ctx.wf.steps.some((x) => (WHG_STEPS.has(x.op) || x.op === 'review') && (x.state === 'done' || !!x.partial)));
  /**
   * How many decisions the review of this workflow holds: the one open; else counted from the one kept (a workflow begun
   * under an earlier version has no count of its own). Null where there is a review and its decisions cannot be told: the
   * lookup's own file, as the decisions made since are in the review alone.
   */
  async function decisionsMade() {
    const open = page.reviewTally?.();
    if (open) return open.decided;
    const done = ctx.wf?.steps.find((x) => x.op === 'review' && x.state === 'done');
    if (Number.isInteger(done?.result?.decided)) return done.result.decided;
    const ref = done?.outputs?.work?.[0] || ctx.wf?.earlier?.work?.[0];
    try { const f = ref && (heldFor(ref) || await outs.get(ref)); if (f) return reviewTally(JSON.parse(await f.text())).decided; } catch { /* not to be read: not known */ }
    return lookedUp() ? null : 0;
  }

  /** The review as it now is, to be kept with the workflow while the lookup `to` is gone back to: { work: references, answered: whether any place has an answer in it }; or null. */
  async function reviewNow(to) {
    const r = page.reviewShown?.() ? page.review() : null, done = ctx.wf.steps.find((x) => x.op === 'review' && x.state === 'done');
    const work = r ? await ctx.refsHeld([new File([r.text], r.name, { type: 'application/json' })], 'work.krisis') : done?.outputs?.work || ctx.wf.earlier?.work || to?.outputs?.work;
    const f = work?.[0] && (heldFor(work[0]) || await outs.get(work[0]));
    if (!f) return null;
    try { return { work, answered: anyAnswer(JSON.parse(await f.text())) }; } catch { return null; }
  }
  /** At a lookup gone back to: the review kept is open, so that what is looked up is added to it (after a reload too: src/app.js, reopenReview). */
  async function openEarlier() {
    const s = atStep();
    if (!ctx.wf || ctx.changed || ctx.viewing || !s || !WHG_STEPS.has(s.op) || page.reviewShown?.()) return;
    // Else the review its regions are decided in, which no step has given yet: as this browser keeps it while it is made
    // (`reviewing`, its key: holdReview), or as the regions' step gave it.
    const settled = ctx.wf.steps.find((x) => x.op === 'lookup.levels' && x.state === 'done')?.outputs?.work?.[0], ref = ctx.wf.earlier?.work?.[0] || settled;
    const f = (ref && heldFor(ref)) || (ctx.wf.reviewing && await page.reviewKept?.(ctx.wf.reviewing));
    if (f) await openKept(f);
  }
  /** The regions' review has begun: its key kept with the workflow, so that a reload finds it again, and that one alone. */
  function holdReview(key) {
    const s = atStep();
    if (!plainWf() || !s || s.op !== 'lookup.levels' || ctx.wf.reviewing === key) return;
    ctx.wf.reviewing = key; chain(keep);
  }
  onB.addEventListener('click', () => chain(async () => {
    const s = atStep();
    if (!plainWf() || s?.op !== 'lookup' || ctx.active || ctx.changed || ctx.viewing) return;
    const now = await reviewNow();
    if (!now) return;
    ctx.wf = runner.complete(ctx.locateTake(s), s.id, { work: now.work });
    delete ctx.wf.earlier;
    say(null); await keep();
    if (!page.reviewShown?.()) await openKept(heldFor(now.work[0]));
    ctx.render(false);
  }));

  /**
   * Words for a review open (page.review()) that is not of the files the match before step `s` took (its
   * dataset and the other dataset recorded: containment.js reviewDiffers), or null. Only after a match: a
   * lookup's review has no other dataset to be mistaken for.
   */
  function notTheMatch(s, r) {
    let made;
    try { const [id] = String(s.from.work || '').split('.'); made = ctx.wf.steps.find((x) => x.id === id); } catch { made = null; }
    if (!made || made.op !== 'match' || made.state !== 'done') return null;
    let work;
    try { work = JSON.parse(r.text); } catch { return 'The review open cannot be read.'; }
    let inputs;
    try { inputs = runner.inputsOf(ctx.wf, made.id); } catch { return null; }
    return reviewDiffers(work, { subjects: inputs.subjects, others: inputs.others });
  }
  /** The work file the review step at hand takes, kept in this browser, or null. */
  function reviewInput(s = ctx.wf && !ctx.changed && !ctx.viewing ? atStep() : null) {
    // At a step that records the decisions too (robust R-08): the review the step takes, decisions and all, which a
    // reload put away, so that Finish is there to press again; also after a Finish that was not counted, or failed.
    const records = !!s && RECORDS.has(s.op);
    if (ctx.viewing || !s || !(records || ['review', 'wikidata.items'].includes(s.op)) || !(records ? s.state !== 'running' && s.state !== 'done' : ['pending', 'waiting'].includes(s.state))) return null;
    let ref;
    try { [ref] = runner.inputsOf(ctx.wf, s.id).work; } catch { return null; }
    return ref && heldFor(ref) ? ref : null;
  }
  /** The review kept as the file `f` opened, on the dataset it was made of (chosen first, where it is held): that dataset's references, or none. */
  async function openKept(f) {
    let made = [];
    try { made = JSON.parse(await f.text()).subjects?.files || []; } catch { /* opened as it is: Krisis says what is wrong */ }
    const subjects = made.map((r) => heldFor(r)).filter(Boolean);
    const all = subjects.length === made.length ? subjects : [];
    if (all.length && !sameRefs(ctx.chosenRefs, made)) page.choose(all);
    await page.openReview?.(f, all);
    return { made, all };
  }
  reviewB.addEventListener('click', () => chain(async () => {
    const ref = reviewInput();
    if (!ref) return;
    const f = heldFor(ref), { made, all } = await openKept(f);
    const records = RECORDS.has(atStep()?.op);
    if (plainWf()) say(records ? 'Your review is open again, with the decisions you made.' : 'Your review is open again.');   // what to press comes after it, as the step's own words
    else say(`${f.name} is open again${all.length ? `, on ${names(made)}` : ''}${records ? `, with the decisions you made: press Finish, below the review, to record them.` : ': decide on the candidates, and say when the step is done.'}`); ctx.render(false);
  }));
  reopenB.addEventListener('click', () => {
    const s = atStep();
    const [ref] = s?.partial ? Object.values(s.partial).flat() : [];
    const f = ref && heldFor(ref);
    if (f) { page.openWork(f); say(`${f.name} is open again: the lookup done again begins from it, and asks only for the places not yet answered.`); ctx.render(false); }
    else page.pickWork();
  });

  Object.assign(ctx, { reviewB, lookedUp, decisionsMade, reviewNow, openEarlier, holdReview, notTheMatch, reviewInput, openKept });
}
