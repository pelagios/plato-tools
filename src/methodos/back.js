// Methodos on the page: back a step, and the workflow stopped, left, or carried on under a recipe that changed (page.js puts
// the parts together).
import * as runner from '../engine/methodos/runner.js';
import { restartRemaining } from '../engine/methodos/record.js';
import { currentInput, startFiles, keptBy, distinct } from './seams.js';
import { FLOW, backTo as lastOwn } from '../engine/plain-flow.js';
import { WHG_STEPS } from './steps.js';
import { el } from './rows.js';

/** Going back to a step, and letting the workflow go. */
export function mountBack(ctx) {
  const { store, page, endEl, doneB, backB, saveP, restartB, outs, heldFor, chain, say, recipeOf, plainWf, fileKey, atStep,
    keep, names, leaveB, footEl, discardEl, sameRefs } = ctx;

  backB.addEventListener('click', () => chain(async () => {
    const last = ctx.wf && [...ctx.wf.steps].reverse().find((s) => s.state === 'done');
    if (!last) return;
    // In plain words, back to the last step that was the user's own: the ones that ran by themselves run again when it is done.
    if (plainWf()) { await goBackTo(lastOwn(ctx.wf.recipe.key, ctx.wf.steps.filter((x) => x.state === 'done').map((x) => x.id)) || last.id); return; }
    ctx.wf = runner.invalidate(ctx.wf, last.id); ctx.active = null; ctx.asIs = null;
    say(null); await keep(); ctx.render(false);
    if (backB.disabled) doneB.focus();
  }));
  /**
   * Back to the step `id`, in a workflow in plain words: it and what followed it are to be done again, with what the user
   * chose there as it was (the columns as they were matched; the review with its decisions), and its file chosen.
   * Back at a lookup, the review its answers were in is kept with the workflow (`earlier`), so that nothing decided is
   * lost: "Go on to your suggestions" goes on with it, and a lookup adds to it. Back before the lookup its answers
   * cannot stand, as they are of the places made from the columns: that is asked first (`sure`: it was).
   */
  async function goBackTo(id, { then = null, sure = false } = {}) {
    const to = ctx.wf?.steps.find((x) => x.id === id && x.state === 'done');
    if (!to || ctx.active) return;
    const loses = ctx.lookedUp() && ctx.wf.steps.indexOf(to) < ctx.wf.steps.findIndex((x) => WHG_STEPS.has(x.op) || x.op === 'review');
    if (loses && !sure) {
      const w = FLOW.goBack({ decided: await ctx.decisionsMade() });
      ctx.ask({ kind: 'go-back', head: w.head, text: w.text, acts: [{ act: 'no', words: w.no, primary: true }, { act: 'yes', words: w.yes, run: () => goBackTo(id, { then, sure: true }) }] });
      return;
    }
    const earlier = !loses && WHG_STEPS.has(to.op) ? await ctx.reviewNow(to) : null;
    const [ref] = to.op === 'read.columns' ? to.outputs?.mapping || [] : to.op === 'review' ? to.outputs?.work || [] : [], f = ref && (heldFor(ref) || await outs.get(ref));
    if (ctx.wf.status === 'waiting') ctx.wf = runner.cancel(ctx.wf, ctx.wf.current);
    ctx.wf = runner.invalidate(ctx.wf, id);
    if (earlier) ctx.wf.earlier = earlier; else delete ctx.wf.earlier;
    if (to.op === 'read.columns') ctx.wf.further = true;   // (no longer the beginning: another table here is asked about)
    if (loses) { page.putAwayReview?.(); delete ctx.wf.reviewing; }
    ctx.going = null; ctx.cameTo = null; ctx.bringing = null; ctx.asIs = null; ctx.loc = null; ctx.made = null; ctx.extra = null; ctx.quest = null;
    say(null); await keep(); ctx.render(false);
    if (to.op === 'read.columns') {
      if (f && !sameRefs(currentInput(ctx.wf, to), ctx.chosenRefs)) { try { ctx.putBack = { mapping: JSON.parse(await f.text()), name: ref.name }; } catch { ctx.putBack = null; } }
      ctx.bring(atStep());
    } else if (to.op === 'review') { if (f && !page.reviewShown?.()) await ctx.openKept(f); }
    else if (!ctx.bring(atStep())) await ctx.openEarlier();
    ctx.bringing = null;
    ctx.render(false); then?.();
    if (backB.disabled) doneB.focus();
  }

  // In a workflow in plain words, "Stop and discard…", at the foot of the rail: asked first, wherever anything would be lost, with a way to keep a copy.
  let afterDiscard = null;
  async function askDiscard(then = null) {
    const steps = ctx.wf ? ctx.wf.steps.filter((x) => x.state === 'done').length : 0, decided = plainWf() ? await ctx.decisionsMade() || 0 : 0;
    if (!plainWf() || (!steps && !decided)) return false;
    const mine = new Set(startFiles(ctx.wf).map((r) => r.sha256)), w = FLOW.discard({ decided, made: distinct(keptBy(ctx.wf)).filter((r) => !mine.has(r.sha256)).length });
    afterDiscard = then;
    const button = (act, words) => { const b = el('button', { type: 'button', textContent: words }); b.dataset.act = act; return b; };
    discardEl.replaceChildren(el('h3', { id: 'methodos-discard-h', textContent: w.head }), el('p', { textContent: w.text }), el('p', { className: 'methodos-buttons' }, button('save', w.save), ' ', button('yes', w.yes), ' ', button('no', w.no)));
    // Asked where it was pressed: under the card the workflow ends on, or at the foot of the rail (which is folded away at a phone's width).
    if (then) endEl.after(discardEl); else footEl.before(discardEl);
    discardEl.hidden = false; discardEl.scrollIntoView({ block: 'nearest', behavior: 'auto' }); discardEl.querySelector('[data-act="no"]').focus({ preventScroll: true });
    return true;
  }
  discardEl.addEventListener('click', (e) => {
    const act = e.target.closest('button[data-act]')?.dataset.act;
    if (!act) return;
    if (act === 'save') { saveP.click(); return; }   // asked still: the copy first, then the choice
    discardEl.hidden = true;
    if (act === 'yes') leave(afterDiscard); else (afterDiscard ? endEl.querySelector('[data-act="another"]') : leaveB)?.focus();
  });
  leaveB.addEventListener('click', () => chain(async () => { if (!await askDiscard()) leave(); }));
  const leave = (then = null) => chain(async () => {
    const id = ctx.wf?.id || ctx.changed?.record.id, was = ctx.pending?.id;
    if (ctx.wf || ctx.changed) await ctx.handOver(ctx.wf || ctx.changed.record);
    await outs.drop(keptBy(ctx.wf || ctx.changed?.record));
    ctx.wf = null; ctx.wfScope = null; ctx.pending = null; ctx.changed = null; ctx.active = null; ctx.note = null; ctx.handle = ctx.handleFile = ctx.keptHandle = null; ctx.asIs = null; ctx.ownMissed = [];
    ctx.whgLink = null; ctx.whgLinkFor = null; ctx.whgReset();
    if (id) await store.remove(id);
    if (was) await store.dropPending(was);
    ctx.going = null; ctx.made = null; ctx.extra = null; ctx.quest = null; ctx.putBack = null; discardEl.hidden = true;
    ctx.render(false); ctx.backTo();
    then?.();
  });
  restartB.addEventListener('click', () => chain(async () => {
    if (!ctx.changed || ctx.changed.action !== 'changed') return;
    ctx.wf = restartRemaining(ctx.changed.record, recipeOf(ctx.changed.record)); ctx.wfScope = ctx.wf.scope ?? null; ctx.changed = null;
    const again = ctx.wf.files[fileKey(recipeOf(ctx.wf))] || [];
    say(`Carried on under the recipe as it is now.${again.length ? ` Choose ${names(again)} again in step 1.` : ''}`);
    await keep(); ctx.render(false);
  }));

  Object.assign(ctx, { goBackTo, askDiscard, leave });
}
