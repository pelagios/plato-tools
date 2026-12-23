// Methodos on the page: the workflow's result: made at its last step, put on the computer, counted, and the card a
// workflow in plain words ends on (page.js puts the parts together).
import * as runner from '../engine/methodos/runner.js';
import { splitMatching } from '../engine/hermes/cluster.js';
import { writesItself } from '../engine/methodos/containment.js';
import { lower } from './layout.js';
import { lossyWords, outcome } from '../engine/plain.js';
import { FLOW, reviewTally, downloadName, flatTally, brief, endCard } from '../engine/plain-flow.js';
import { identitiesIn } from './counts.js';
import { el } from './rows.js';

/** The result: the file made and downloaded, in this format or another, and the card at the end. */
export function mountResult(ctx) {
  const { page, saveP, downloadB, outs, heldFor, chain, say, recipeOf, plainWf, fileKey, atStep, followed, mainInput, keep,
    names, sameRefs } = ctx;

  const endEl = el('section', { id: 'methodos-end', className: 'flow-end', hidden: true });
  endEl.setAttribute('aria-labelledby', 'methodos-end-h');

  /** Whether step `s` writes the workflow's result, in the format chosen beside its button. */
  const writesResult = (s) => s.op === 'convert' && recipeOf(ctx.wf)?.steps.find((r) => r.id === s.id)?.options?.target === '$target';

  // ---- What it made, put on the computer: the last step's one press ------------------------------------------
  const tableName = () => ctx.wf?.files[fileKey(recipeOf(ctx.wf))]?.[0]?.name;
  /** What is in the file, counted: the spreadsheet's own rows, or else the review's decisions; null where neither can be read. */
  async function countsOf(file, target) {
    try {
      if (target === 'table-flat' && !/\.gz$/i.test(file.name) && file.size < 40e6) {
        const kept = (await ownTable())?.kept, of = kept && splitMatching(kept).columns;   // the heading the user's table has its names under
        return brief(flatTally(await file.text(), of ? Object.keys(of).find((h) => of[h] === 'name') : null, of ? Object.keys(of).filter((h) => of[h] === 'within') : []));
      }
      const by = ctx.wf.steps.find((x) => x.op === 'review' && x.state === 'done'), ref = by?.outputs?.work?.[0], f = ref && (heldFor(ref) || await outs.get(ref));
      return f ? brief(reviewTally(JSON.parse(await f.text()))) : null;
    } catch { return null; }
  }
  /** What format `target` cannot hold (lossyWords): in plain words the button beside the list is Download, so the list is not said to be beside Convert. */
  const lossWords = (target, n) => (plainWf() ? lossyWords(target, n, ctx.madeHere(n)).replace(/, (?:the format )?chosen beside Convert,/, (_, at, all) => (all.slice(0, at).includes(',') ? ',' : '')) : lossyWords(target, n, ctx.madeHere(n)));
  /** How many decisions the dataset the result was written from records (the convert step's own input). */
  const identitiesWritten = async () => {
    const s = followed(ctx.wf).find(writesResult);
    let n = 0;
    try { for (const r of runner.inputsOf(ctx.wf, s.id).files) n += await identitiesIn(heldFor(r)); } catch { return null; }
    return n;
  };
  /** What a file made leaves out, or what WHG would say of it (outcome, plain.js), in sentences. */
  const leavesOut = async (target, report) => {
    const o = report && outcome(report);
    return o ? [...(o.kind === 'whg' ? [o.head, ...o.reasons.map((r) => `${r.words}${r.remedy ? ` ${r.remedy}` : ''}`)] : []), ...o.notes, o.scope].filter(Boolean) : [lossWords(target, await identitiesWritten())].filter(Boolean);
  };
  async function madeFile(id, outputs, target, report = null) {
    const ref = Object.values(outputs).flat()[0], file = heldFor(ref), leaves = await leavesOut(target, report);
    return { id, outputs, file, target, leaves, name: downloadName(tableName(), ref.name, target), counts: await countsOf(file, target) };
  }
  async function deliver() {
    const s = atStep();
    if (!ctx.made || !s || s.id !== ctx.made.id) { ctx.made = null; return; }
    if (!await page.saveFile(ctx.made.file, ctx.made.name)) { say(FLOW.download.notYet(ctx.made.name), true); ctx.render(false); return; }
    const { outputs, name, target, counts, leaves } = ctx.made;
    ctx.made = null; ctx.extra = null;
    ctx.wf = runner.complete(ctx.wf.status === 'waiting' ? runner.resume(ctx.wf, s.id) : ctx.wf, s.id, outputs, { result: { file: name, target: target || '', ...(counts ? { counts } : {}), ...(leaves.length ? { leaves } : {}) } });
    say(null); ctx.arrive(); await keep(); ctx.render(false); await ctx.carryOn();
  }
  async function deliverMore(run) {
    const f = await page.output(run.outputs[0].name), name = downloadName(tableName(), f.name, run.target);
    if (await page.saveFile(f, name)) ctx.extra = { name, target: run.target, leaves: await leavesOut(run.target, run.report) };
    ctx.render(false);
  }

  /** Every step done: the result in another format, `target`, from the dataset the last step took (chosen again first, where another is). */
  function writeToo(target) {
    const last = lastWritten(), main = last && runner.inputsOf(ctx.wf, last.id).files;
    if (!main?.every((r) => !!heldFor(r))) { say(`Choose ${names(main || [])} again first, in “Choose your data”.`, true); ctx.render(false); return; }
    if (sameRefs(main, ctx.chosenRefs)) { ctx.wanted = null; page.convertTo?.(target); return; }
    ctx.wanted = target; page.choose(main.map(heldFor));
  }
  const lastWritten = () => followed(ctx.wf).find((x) => writesResult(x) && x.state === 'done') || null;
  const nameOnly = (r) => ({ file: r?.name, target: ctx.wf.answers?.target });
  /** The card a workflow in plain words ends on: what was downloaded and what is in it, and what may be done next (plain-flow.js, endCard). */
  function drawEnd(on) {
    const last = on && ctx.wf && !atStep() ? lastWritten() : null;
    endEl.hidden = !last;
    if (!last) { endEl.replaceChildren(); delete endEl.dataset.key; return; }
    const out = last.outputs && Object.values(last.outputs).flat()[0], r = last.result?.file ? last.result : nameOnly(out), c = endCard(r), key = JSON.stringify([r, ctx.extra]);
    if (endEl.dataset.key === key) return;   // as it is: the focus, and the fold, stay
    endEl.dataset.key = key;
    const b = (act, textContent, className = '') => { const x = el('button', { type: 'button', textContent, className }); x.dataset.act = act; return x; };
    const isFull = /^plato-json/.test(r.target || '');
    const also = [...(isFull ? [] : [b('full', c.also.full)]), ...(r.target === 'table-flat' ? [] : [b('sheet', c.also.sheet)]), b('map', c.also.map), ...(/^lpf2/.test(r.target || '') ? [] : [b('whg', c.also.whg)]), b('other', c.also.other)];
    endEl.replaceChildren(el('h2', { id: 'methodos-end-h', tabIndex: -1, textContent: c.head }),
      el('p', { className: 'end-main methodos-buttons' }, b('again', c.again, 'primary')),
      ...(c.counted ? [el('p', { className: 'end-counted', textContent: c.counted })] : []), ...(c.missed ? [el('p', { className: 'end-missed', textContent: c.missed })] : []),
      ...(ctx.extra ? [el('p', { className: 'end-extra good', role: 'status', textContent: `Downloaded too: ${ctx.extra.name}.` }), ...(ctx.extra.leaves?.length ? [el('ul', { className: 'end-extra-leaves' }, ...ctx.extra.leaves.map((w) => el('li', { textContent: w })))] : [])] : []),
      el('h3', { textContent: 'Also' }), el('p', { className: 'end-also methodos-buttons' }, ...also.flatMap((x) => [x, ' '])), ...(isFull ? [] : [el('p', { className: 'track-note', textContent: c.also.fullNote })]),
      el('h3', { textContent: 'Next' }), el('p', { className: 'end-next methodos-buttons' }, ...(c.back ? [b('back', c.back), ' '] : []), b('save', c.save), ' ', b('another', c.another)), el('p', { className: 'track-note', textContent: `${c.save}: ${lower(c.saveNote)}` }),
      ...(r.leaves?.length ? [el('details', { className: 'end-leaves', open: /^lpf2/.test(r.target || '') }, el('summary', { textContent: c.leaves }), el('ul', {}, ...r.leaves.map((w) => el('li', { textContent: w }))))] : []));
  }
  endEl.addEventListener('click', (e) => {
    const act = e.target.closest('button[data-act]')?.dataset.act;
    if (!act || !ctx.wf) return;
    if (act === 'save') { saveP.click(); return; }
    if (act === 'map') { location.hash = '#chora'; return; }
    if (act === 'other') { page.otherFormats?.(); return; }
    if (act === 'another') { const again = () => ctx.quickStart(); chain(async () => { if (!await ctx.askDiscard(again)) ctx.leave(again); }); return; }
    chain(async () => {
      const last = lastWritten();
      if (!last) return;
      if (act === 'whg') { writeToo('lpf2'); return; }
      if (act === 'sheet') { writeToo('table-flat'); return; }
      if (act === 'back') { await ctx.goBackTo('review', { then: () => page.toReview?.({ all: true }) }); return; }
      const ref = act === 'full' ? runner.inputsOf(ctx.wf, last.id).files[0] : Object.values(last.outputs).flat()[0], f = heldFor(ref) || await outs.get(ref);
      if (!f) { say(`${ref.name} is no longer kept in this browser: go back a step to make it again.`, true); ctx.render(false); return; }
      const name = act === 'full' ? downloadName(tableName(), ref.name) : last.result?.file || ref.name;
      if (await page.saveFile(f, name) && act === 'full') ctx.extra = { name, target: 'plato-json' };
      ctx.render(false);
    });
  });

  // A step that writes its file in the format it already has: the file chosen, downloaded as it is, is the step's output.
  downloadB.addEventListener('click', () => chain(async () => {
    const s = atStep();
    const files = page.files();
    if (ctx.wf && s && ctx.made?.id === s.id) { await deliver(); return; }
    if (!ctx.wf || !s || !files.length || !writesItself(s, page.ownTarget?.())) return;
    const main = mainInput(ctx.wf, s);
    if (!main || !sameRefs(main, ctx.chosenRefs)) return;
    if (plainWf()) { ctx.made = await madeFile(s.id, { dataset: await ctx.refsHeld(files, 'dataset', { own: true }) }, page.ownTarget?.()); ctx.wf = runner.waiting(ctx.locateTake(s), s.id, 'the file to be downloaded.'); await keep(); await deliver(); return; }
    const url = URL.createObjectURL(files[0]);
    const a = el('a', { href: url, download: files[0].name });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    let w = ctx.wf.status === 'idle' ? runner.next(ctx.wf) : ctx.wf;
    if (w.current !== s.id) throw new Error(`The workflow is not at the step “${s.title}”.`);
    ctx.wf = runner.complete(w, s.id, { dataset: await ctx.refsHeld(files, 'dataset', { own: true }) });
    say(`${names(main)}: downloaded as it is. The step is done.`);
    await keep(); ctx.render(false);
  }));

  /**
   * The table the workflow began with and the columns as they were matched, for its result to give back (hermes/generic.js,
   * ownTable), and the names its matches have in the gazetteer, from the reviews made ({ address: name }: a match recorded
   * has no place for one); null when they are not held.
   */
  async function ownTable() {
    const made = ctx.wf && !ctx.changed && !ctx.viewing ? ctx.wf.steps.find((x) => x.op === 'read.columns' && x.state === 'done') : null, ref = made?.outputs?.mapping?.[0];
    if (!ref) return null;
    const held = async (r) => heldFor(r) || await outs.get(r);
    try {
      const files = await Promise.all(runner.inputsOf(ctx.wf, made.id).files.map(held)), kept = await held(ref);
      if (!kept || !files.every(Boolean)) return null;
      const names = {};
      for (const x of ctx.wf.steps) for (const r of (x.state === 'done' && x.outputs?.work) || []) {
        const f = await held(r);
        for (const c of (f && JSON.parse(await f.text()).candidates) || []) if (c.decision?.kind === 'match' && c.other?.label) names[c.candidate_candidate] = c.other.label;
      }
      return { files, kept: JSON.parse(await kept.text()), names };
    } catch { return null; }
  }

  Object.assign(ctx, { endEl, writesResult, tableName, lossWords, madeFile, deliver, deliverMore, drawEnd, ownTable });
}
