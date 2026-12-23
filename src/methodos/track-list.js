// Methodos on the page: the tracker's list of steps in the workflow rail: each step's row, how its run went, and the groups of
// steps done, folded where the list is longer than the room (page.js puts the parts together).
import { plan } from '../engine/methodos/interview.js';
import { RECIPES } from '../engine/methodos/recipes/index.js';
import { FLOW } from '../engine/plain-flow.js';
import { stepWords, stepRow, stageRow, el } from './rows.js';

/** The list of the workflow's steps (#methodos-track). */
export function mountTrackList(ctx) {
  const { page, tList } = ctx;

  const RUN_WORDS = {
    running: () => 'Running.',
    waiting: (s) => `Waiting: ${s.why}`,
    stopped: (s) => `Stopped: ${s.problem.words}${s.problem.errors ? ` (${s.problem.errors} ${s.problem.errors === 1 ? 'error' : 'errors'})` : ''} Put it right and run this step again.`,
    failed: (s) => `Failed: ${s.error}${/[.!?]$/.test(s.error) ? '' : '.'} Nothing is lost: run this step again.${s.partial ? ' What it had done is kept, to begin from.' : ''}`,
    cancelled: (s) => `Stopped by you: run this step again when you are ready.${s.partial ? ' What it had done is kept, to begin from.' : ''}`,
  };

  /** What a step done with a report found (runner.complete's findings). */
  const findingsWords = (f) => `Done, with a report: ${f.words.trim().replace(/[.]+$/, '')}${f.errors ? ` (${f.errors} ${f.errors === 1 ? 'problem' : 'problems'})` : ''}. This does not stop the workflow.`;
  const pendingNotes = (state) => (state ? (!RECIPES[state.recipe.key] ? [] : state.steps.filter((s) => s.unavailable).map((s) => plan(state.recipe.key, state.answers).notes[plan(state.recipe.key, state.answers).unavailable.indexOf(s.id)]).filter(Boolean))
    : plan(ctx.pending.key, ctx.pending.answers).notes);

  /** In the rail the list scrolls where it is longer than the room: a heading whose first step is below the edge would head nothing, and is not shown until it does. */
  function headings() {
    const edge = tList.getBoundingClientRect().bottom, all = [...tList.querySelectorAll('.track-stage')];
    const cut = all.map((h) => !!h.nextElementSibling && h.nextElementSibling.getBoundingClientRect().top + 12 > edge && tList.scrollHeight > tList.clientHeight + 1);
    all.forEach((h, i) => h.classList.toggle('is-cut', cut[i]));
  }
  tList.addEventListener('scroll', headings, { passive: true });
  if (typeof ResizeObserver === 'function') new ResizeObserver(foldDone).observe(tList);
  // In the rail, where the list of steps is longer than the room, the groups whose every step is done are folded to one line each, the
  // earliest first and no more than it takes, so that the steps to come are in view; opened by hand, a group stays open.
  const opened = { wf: null, stages: new Set(), of(id) { if (id !== this.wf) { this.wf = id; this.stages.clear(); } } };
  function foldDone() {
    const heads = tList.classList.contains('plain') && ctx.centred ? [...tList.querySelectorAll('.track-stage')] : [];
    const groups = heads.map((h) => { const of = []; for (let x = h.nextElementSibling; x && !x.classList.contains('track-stage'); x = x.nextElementSibling) of.push(x); return { h, of, done: of.every((x) => x.dataset.state === 'done' && !x.querySelector('.track-reopen')) }; });   // (a result put away while it ran keeps its row in sight)
    const fold = ({ h, of }, on) => {
      for (const x of of) x.hidden = on;
      h.classList.toggle('is-folded', on);
      h.style.counterIncrement = on ? `track ${of.filter((x) => !x.matches('.is-unavailable')).length}` : '';   // (the steps after keep their numbers)
      h.replaceChildren(h.dataset.stage);
      if (!on && !opened.stages.has(h.dataset.stage)) return;
      const b = el('button', { type: 'button', className: 'link', textContent: on ? 'Show' : 'Hide' });
      b.setAttribute('aria-expanded', String(!on)); b.setAttribute('aria-label', `${on ? 'Show' : 'Hide'} the steps of “${h.dataset.stage}”`);
      h.append(...[on ? el('span', { className: 'stage-done', textContent: ': done' }) : null, ' ', b].filter(Boolean));
    };
    for (const g of groups) if (g.done || g.h.querySelector('button')) fold(g, false);
    const over = () => tList.scrollHeight > tList.clientHeight + 1;
    for (const g of groups) { if (!over()) break; if (g.done && !opened.stages.has(g.h.dataset.stage)) fold(g, true); }
    headings();
  }
  tList.addEventListener('click', (e) => {
    const h = e.target.closest('.track-stage button')?.closest('.track-stage');
    if (!h) return;
    const stage = h.dataset.stage, on = opened.stages.has(stage);
    if (on) opened.stages.delete(stage); else opened.stages.add(stage);
    foldDone();
    [...tList.querySelectorAll('.track-stage')].find((x) => x.dataset.stage === stage)?.querySelector('button')?.focus({ preventScroll: true });
  });

  /** The tracker's list: each step with its checkbox and its state in words, and the step at hand with how its run went. */
  function trackList(list, rows, notes, plain = false) {
    list.replaceChildren();
    list.classList.toggle('plain', plain);
    if (plain) opened.of(ctx.wf?.id || ctx.pending?.id);
    for (const [n, s] of rows.entries()) {
      const words = s.run && RUN_WORDS[s.run.state] ? (plain && ctx.centred ? FLOW.state[s.run.state] : RUN_WORDS[s.run.state](s.run)) : '';
      if (plain) list.append(...[stageRow(rows, n)].filter(Boolean));
      const li = stepRow(s.id, s.st, ...stepWords(s, plain),
        s.st === 'unavailable' ? el('span', { className: 'track-why', textContent: s.available }) : null,
        words ? el('span', { className: `track-run${['stopped', 'failed'].includes(s.run.state) ? ' warn' : ''}`, textContent: words }) : null,
        s.findings ? el('span', { className: 'track-findings warn', textContent: findingsWords(s.findings) }) : null,
        n === rows.length - 1 && notes.length ? el('span', { className: 'track-end', textContent: notes.join(' ') }) : null);
      if (s.run && s.run.state !== 'pending') li.dataset.run = s.run.state;
      // In plain words a step done is summed up in its row, with its result behind a button; and the columns may be gone back to (asked first, once anything was looked up: goBackTo).
      if (plain && ctx.centred && s.st === 'done' && s.op) {
        const kept = page.resultOf?.(s.id), acts = [];
        if (kept) { const b = el('button', { type: 'button', className: 'link track-see', textContent: FLOW.seeResult }); b.dataset.step = s.id; acts.push(b); }
        if (s.op === 'read.columns' && ctx.wf?.status !== 'running' && !ctx.active) { const b = el('button', { type: 'button', className: 'link track-columns', textContent: FLOW.changeColumns }); acts.push(b); }
        if (s.said || acts.length) li.append(el('span', { className: 'track-result' }, ...(s.said ? [`${s.said} `] : []), ...acts.flatMap((b) => [b, ' '])));
      }
      list.append(li);
    }
    foldDone();
  }

  Object.assign(ctx, { RUN_WORDS, pendingNotes, headings, foldDone, trackList });
}
