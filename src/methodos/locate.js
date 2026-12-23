// Methodos on the page: the step that takes the matched places' locations (page.js puts the parts together).
import * as runner from '../engine/methodos/runner.js';
import { LOCATE_TEXT } from '../engine/words.js';
import { keptFor } from './seams.js';
import { FLOW } from '../engine/plain-flow.js';
import { problemOf } from './steps.js';
import { el } from './rows.js';

/** The locate step: its counts, its one press, the ways on without and back, and its controls. */
export function mountLocate(ctx) {
  const { page, tMsg, outs, heldFor, chain, say, plainWf, atStep, keep, names, sameRefs } = ctx;

  // ---- The matched places' locations, taken together (the step "Use the locations of the places you matched";
  // src/engine/chora/locate.js). The tracker first says what would be done, in counts (asked of the engine once for the
  // dataset and the review the step takes, both the workflow's own, held in this browser: nothing is chosen in step 1, and
  // nothing is asked of any other site), and waits for one press. Sources whose licence is not stated are used only if the
  // box is ticked, which the engine writes into the note of each such location. Undone, while it is the last step done, the
  // workflow is back at the step with the dataset as it was (the dataset written with the locations is a file of its own).
  const locEl = el('div', { id: 'methodos-locate', className: 'methodos-locate', hidden: true });
  const locUnknown = el('input', { type: 'checkbox', id: 'methodos-locate-unknown' });
  const locUnknownWords = el('span');
  const locUnknownP = el('p', { className: 'methodos-locate-unknown', hidden: true }, el('label', {}, locUnknown, ' ', locUnknownWords), ' ', el('span', { className: 'warn', textContent: LOCATE_TEXT.unknownWarning }));
  const locGoB = el('button', { type: 'button', id: 'methodos-locate-go', className: 'primary', hidden: true });
  const locSkipB = el('button', { type: 'button', id: 'methodos-locate-skip', hidden: true });
  const locAgainB = el('button', { type: 'button', id: 'methodos-locate-again', hidden: true, textContent: 'Count again' });
  const locUndoB = el('button', { type: 'button', id: 'methodos-locate-undo', hidden: true, textContent: 'Undo: take those locations out again' });
  // In whose name the locations will be recorded, said beside the button before it is pressed.
  const locWho = el('p', { id: 'methodos-locate-who', className: 'methodos-locate-who', hidden: true });
  locEl.append(locUnknownP, el('p', { className: 'methodos-buttons' }, locGoB, ' ', locSkipB, ' ', locAgainB, ' ', locUndoB), locWho);
  tMsg.after(locEl);
  /** The dataset and the review the locate step `s` takes: their references, and the files held here (null where one is no longer held). */
  function locateInputs(s) {
    let inputs;
    try { inputs = runner.inputsOf(ctx.wf, s.id); } catch { return null; }
    const files = (inputs.dataset || []).map(heldFor), work = inputs.work?.[0] ? heldFor(inputs.work[0]) : null;
    return { refs: inputs.dataset, key: [...inputs.dataset, ...(inputs.work || [])].map((r) => r.sha256).join(' '), files: files.length && files.every(Boolean) ? files : null, work: work || null };
  }
  /** What the step would do, asked of the engine once for its dataset and review (nothing is written); the tracker is drawn again with the answer. */
  function locateAsk(s) {
    const inp = locateInputs(s), key = inp?.key ?? `none ${s.id}`;
    if (ctx.loc?.key === key) return;
    locUnknown.checked = false;
    if (!inp?.files || !inp.work || !page.locate) {
      ctx.loc = { key, state: 'failed', refs: inp?.refs || null, files: null,
        words: 'The dataset and the review this step takes are no longer held in this browser, so the locations cannot be counted: go back a step (“Back a step”) and record the decisions again; or go on without them.' };
      return;
    }
    const mine = ctx.loc = { key, state: 'asking', refs: inp.refs, files: inp.files };
    inp.work.text().then((text) => { mine.text = text; return page.locate(inp.files, text, { planOnly: true }); }).then((r) => {
      if (ctx.loc !== mine) return;
      const problem = problemOf(r);
      if (problem || !r.plan) Object.assign(mine, { state: 'failed', words: `The locations could not be counted: ${problem?.words || 'the engine gave no answer.'}` });
      else Object.assign(mine, { state: 'ready', plan: r.plan, withUnknown: r.withUnknown, withUnknownPlan: r.withUnknownPlan || { leftWhy: {}, unknownUsed: 0 }, reviewer: r.reviewer || null });
      ctx.render(false);
      // No location to take, and none that a tick would add: there is nothing to ask, and a workflow in plain words goes on.
      if (plainWf() && ctx.cameTo === s.id && mine.state === 'ready' && !mine.plan.counts.use && !(mine.withUnknownPlan.unknownUsed > 0)) locSkip();
    }, (e) => {
      if (ctx.loc !== mine) return;
      Object.assign(mine, { state: 'failed', words: e?.kind === 'busy' ? 'Another run is under way, so the locations are not counted yet: press “Count again” when it has ended.' : `The locations could not be counted: ${e?.message || e}` });
      ctx.render(false);
    });
  }
  /** The locate step, when the workflow is at it and it is not running; else null. */
  const atLocate = () => { const s = ctx.wf && !ctx.changed && !ctx.viewing ? atStep() : null; return s && s.op === 'locate' && s.state !== 'running' ? s : null; };
  /** The counts as they stand: with the sources whose licence is not stated, if the box is ticked. */
  const locCounts = () => (ctx.loc?.state === 'ready' ? (locUnknown.checked ? ctx.loc.withUnknown : ctx.loc.plan.counts) : null);
  /** The locate step taken (running), as began() takes a step for a run of the page's. */
  function locateTake(s) {
    let w = ['stopped', 'failed', 'cancelled'].includes(s.state) ? runner.invalidate(ctx.wf, s.id) : ctx.wf;
    w = w.status === 'waiting' && w.current === s.id ? runner.resume(w, s.id) : runner.next(w);
    if (w.current !== s.id) throw new Error(`The workflow is not at the step “${s.title}”.`);
    return w;
  }
  locUnknown.addEventListener('change', () => ctx.render(false));
  locAgainB.addEventListener('click', () => { ctx.loc = null; ctx.render(false); });
  // Declined, or nothing to use: the dataset is handed on as it was.
  const locSkip = () => chain(async () => {
    const s = atLocate();
    if (!s || ctx.active) return;
    const went = ctx.loc?.refs || locateInputs(s)?.refs;
    if (!went) return;
    const c = ctx.loc?.plan?.counts, alreadyThere = !!c?.located && c.located === c.matched;   // every match has a location of its own already
    ctx.wf = runner.complete(locateTake(s), s.id, { dataset: went }, { result: { locate: { taken: 0, why: 'declined' }, ...(plainWf() ? { said: alreadyThere ? FLOW.kept : FLOW.located(0) } : {}) } });
    ctx.loc = null;
    say(plainWf() ? null : `No location was taken from the matches: the workflow goes on with ${names(went)}, as it was.`);
    ctx.arrive(); await keep(); ctx.render(false); await ctx.carryOn();
  });
  locSkipB.addEventListener('click', locSkip);
  // The one press: the locations counted are taken, in the name the page holds for the reviewer (asked once, for the review:
  // not asked again here); with none held, the engine takes the review's own reviewer, and with neither stops, saying so.
  // Not so with the box ticked: using a source with no licence stated is recorded in the name held on this page at this
  // press, never one taken from the review, so with none held nothing is run, and the tracker asks for it.
  locGoB.addEventListener('click', () => chain(async () => {
    const s = atLocate(), mine = ctx.loc, counts = locCounts();
    if (!s || ctx.active || !counts?.use) return;
    const allowUnknown = locUnknown.checked;
    const who = page.contributor?.() || undefined;
    if (allowUnknown && !who) { say(LOCATE_TEXT['no-name-for-choice'], true); ctx.render(false); return; }
    ctx.wf = locateTake(s); ctx.active = { id: s.id, op: 'locate' };
    say(null); ctx.render(false);
    const end = (fn) => chain(async () => {
      if (ctx.active?.id !== s.id || ctx.wf?.current !== s.id) return;
      ctx.active = null; ctx.loc = null;
      try { await fn(); } catch (e) { ctx.wf = runner.fail(ctx.wf, s.id, e); }
      await keep(); ctx.render(false);
    });
    page.locate(mine.files, mine.text, { allowUnknown, contributor: who }).then((r) => end(async () => {
      const problem = problemOf(r);
      if (problem) { ctx.wf = runner.stop(ctx.wf, s.id, problem); return; }
      const files = await Promise.all((r.outputs || []).map((o) => page.output(o.name)));
      const made = files.length ? await ctx.refsHeld(files, 'dataset') : mine.refs;
      // What was chosen is kept with the step, in the workflow's record (and so in a project file): whether a source with no
      // licence stated was used, how many, and in whose name; beside the note on each such location in the dataset itself.
      const b = r.batch;
      ctx.wf = runner.complete(ctx.wf, s.id, { dataset: made }, { result: { locate: b ? { taken: b.used.length, batch: b.id, by: b.contributor.name, allowUnknown: b.allowUnknown, unknown: b.unknown } : { taken: 0, why: 'nothing-usable' }, ...(plainWf() ? { said: FLOW.located(b?.used.length || 0) } : {}) } });
      const done = files.length ? LOCATE_TEXT.done(r.batch?.used?.length ?? counts.use, names(files), r.batch?.unknown || 0) : LOCATE_TEXT.nothing;
      say(plainWf() ? null : done);
      // Chosen in step 1, so that the next step takes it and the map, opened, shows it; what the tracker says of the file
      // chosen (chosen(), next in the queue) is said after what was done here, not in place of it. The copy kept for the
      // workflow is the one chosen, not the run's own file, which the next run (Check) removes before it reads it (keptFor).
      ctx.arrive(); ctx.bringing = ctx.going;   // (the file is chosen here; what comes next carries on once it is recognised)
      if (files.length) { page.choose(keptFor(made, files, heldFor)); chain(async () => { if (!ctx.wf || plainWf()) return; say(`${done}${ctx.note?.words && ctx.note.words !== done ? ` ${ctx.note.words}` : ''}`, !!ctx.note?.warn); ctx.render(false); }); }
      else chain(ctx.carryOn);
    }), (e) => end(async () => { ctx.wf = runner.fail(ctx.wf, s.id, e); }));
  }));
  /** The locate step, when it is the last step done and it added locations: it can be undone. Else null. */
  function locateUndoable() {
    if (!ctx.wf || ctx.changed || ctx.viewing || ctx.active || ctx.wf.current) return null;
    const last = ctx.wf.steps.filter((x) => x.state === 'done').pop();
    if (!last || last.op !== 'locate') return null;
    let went = null;
    try { went = runner.inputsOf(ctx.wf, last.id).dataset; } catch { return null; }
    return sameRefs(went, last.outputs?.dataset) ? null : last;
  }
  locUndoB.addEventListener('click', () => chain(async () => {
    const last = locateUndoable();
    if (!last) return;
    const made = last.outputs?.dataset || [];
    let went = null;
    try { went = runner.inputsOf(ctx.wf, last.id).dataset; } catch { went = null; }
    ctx.wf = runner.invalidate(ctx.wf, last.id); ctx.loc = null; ctx.asIs = null;
    // Step 1 has the dataset with the locations chosen (the copy kept, which is let go here): the dataset as it was
    // before them is chosen in its place, where it is held, so that no file whose bytes are gone is left chosen.
    const before = keptFor(went, null, heldFor), words = LOCATE_TEXT.undone(last.title);
    await outs.drop(made);
    say(words); await keep(); ctx.render(false);
    if (before) { page.choose(before); chain(async () => { if (!ctx.wf) return; say(`${words}${ctx.note?.words && ctx.note.words !== words ? ` ${ctx.note.words}` : ''}`, !!ctx.note?.warn); ctx.render(false); }); }
  }));

  Object.assign(ctx, { locEl, locUnknown, locUnknownWords, locUnknownP, locGoB, locSkipB, locAgainB, locUndoB, locWho,
    locateAsk, locCounts, locateTake, locateUndoable });
}
