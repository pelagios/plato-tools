// Methodos on the page: the small pieces the interview and the tracker are drawn with: an element made, one shown and
// focused, and a list of steps, row by row. No state (page.js puts the parts together).
import { stepMark } from './layout.js';
import { STAGES, stagesOf } from '../engine/plain-flow.js';

/**
 * A step's tool and what it does, in a row of a list of steps: "Hermes: Match the columns to PLATO"; in a workflow in plain
 * words (a recipe's `plain`), the act alone (Stephen, 22 December 2026): the tools' own names are in the list of tools.
 */
export function stepWords(s, plain) {
  const act = el('span', { className: 'track-act', textContent: s.title });
  return !s.tool || plain ? [act] : [el('span', { className: 'track-tool', textContent: s.tool }), ': ', act];
}

/**
 * One step of a list, as a row: a disabled checkbox (ticked when done, marked when current: layout.js,
 * stepMark), labelled by the step, whose state is also said in words, visually hidden, for a screen reader.
 * The state stays in li[data-step][data-state], which the browser checks read.
 */
export function stepRow(id, st, ...body) {
  const m = stepMark(st);
  const li = el('li', { className: `track-step is-${st}` });
  li.dataset.step = id; li.dataset.state = st;
  if (m.current) li.setAttribute('aria-current', 'step');
  const box = el('input', { type: 'checkbox', className: 'track-check', disabled: true, checked: m.checked });
  if (m.current) box.dataset.current = '';
  li.append(el('label', { className: 'track-label' }, box,
    el('span', { className: 'track-body' }, el('span', { className: 'track-state visually-hidden', textContent: m.words }), ' ', ...body)));
  return li;
}
/** The heading a workflow in plain words lists its next steps under (plain-flow.js, STAGES), before the row `n` of `rows` where it changes; or null. */
export function stageRow(rows, n) {
  const at = stagesOf(rows.map((r) => r.op));
  if (n && at[n] === at[n - 1]) return null;
  const li = el('li', { className: 'track-stage', textContent: STAGES[at[n]] });
  li.dataset.stage = STAGES[at[n]];
  return li;
}
/** What a workflow cannot carry (its recipe's `cannot`), each sentence a list item. */
export const cannotItems = (cannot) => cannot.map((c) => el('li', { textContent: c }));

export const reduceMotion = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
export const el = (tag, props = {}, ...kids) => { const e = document.createElement(tag); Object.assign(e, props); e.append(...kids.filter((k) => k != null)); return e; };
export const show = (node) => { node.scrollIntoView({ behavior: reduceMotion() ? 'auto' : 'smooth', block: 'start' }); node.focus({ preventScroll: true }); };

/**
 * A list of a workflow's steps, each with its state in words (not only in colour): done, now, to come,
 * or not yet available and why (skipped, and not counted); the last says what was not done (`notes`).
 */
export function stepList(list, steps, at, done, notes = [], plain = false) {
  list.replaceChildren();
  list.classList.toggle('plain', plain);
  for (const [n, s] of steps.entries()) {
    const st = s.available !== true ? 'unavailable' : done.includes(s.id) ? 'done' : s.id === at ? 'current' : 'todo';
    if (plain) list.append(...[stageRow(steps, n)].filter(Boolean));
    list.append(stepRow(s.id, st, ...stepWords(s, plain),
      st === 'unavailable' ? el('span', { className: 'track-why', textContent: s.available }) : null,
      n === steps.length - 1 && notes.length ? el('span', { className: 'track-end', textContent: notes.join(' ') }) : null));
  }
}
/** The element `sel` of `root`. */
export const q = (root, sel) => root.querySelector(sel);
