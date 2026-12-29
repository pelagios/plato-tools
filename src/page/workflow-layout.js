// The page's layout while a workflow is followed; and what is to be done next, brought into view.
import { $, state, page, isPlain, reduceMotion } from './shared.js';
import { files, input } from './files.js';
import { stepResults, resultOf } from './results.js';
import { expertFold } from './plain-folds.js';
import { leaveChora } from './chora-panel.js';
import { leaveGeoref } from './georef-panel.js';
import { leaveChronos } from './chronos-panel.js';
import { methodos } from './methodos-host.js';
import { reviewOffer, reviewOffered } from './review-kept.js';

// ---- The page's layout while a workflow is followed (Issue #33; src/styles.css, body[data-workflow]) -----
// One numbering: the page's own section numbers are hidden and the centre is titled with the workflow's
// step; #for-tool goes under that title; step 1 folds to one line once its file is chosen; and the
// result of a step's run is put away when the workflow goes on (`parked`, offered again from the tracker).
let railAt = null;   // the step the tracker's list was last scrolled to
export function workflowMode(step) {
  const tracker = $('methodos-tracker'), on = !tracker.hidden, note = $('for-tool'), head = $('workflow-head');
  const began = on && !document.body.dataset.workflow;
  if (on) document.body.dataset.workflow = tracker.dataset.recipe || 'workflow'; else delete document.body.dataset.workflow;
  if (on && tracker.dataset.plain !== undefined) document.body.dataset.plain = ''; else delete document.body.dataset.plain;
  if (began && reviewOffered) reviewOffer(null);   // a workflow is followed now: it holds its own review, and the one kept from before is not offered over it
  if (on && note.parentElement !== head) head.append(note);
  if (!on && note.parentElement === head) $('files-h').after(note);
  $('workflow-title').textContent = on && step ? step.title : '';
  $('workflow-title').hidden = !(on && step);
  head.hidden = !on || ($('workflow-title').hidden && note.hidden && !isPlain());
  // A workflow followed with its file already chosen and recognised (dropped first, then followed): step 1 folds at once.
  if (began && files.length && input?.format && input.reason === undefined && state.phase !== 'detecting') foldFiles(true);
  if (!on) {
    // Left: step 1 open again, and a result put away shown again, as the page's own.
    foldFiles(false);
    if (page.parked) $('result').hidden = false;
    page.lingering = page.parked = null; resultOf(null); railAt = null; stepResults.clear();
  }
  // The list of steps scrolls on its own in the rail when it is longer than the room: the step at hand is
  // brought into sight in it when the workflow comes to another step (the list alone, never the page).
  const now = $('methodos-track').querySelector('li[aria-current]');
  if (on && now && now.dataset.step !== railAt) { railAt = now.dataset.step; stepInSight(); }
  expertFold();   // a scholar-facing workflow begun or left: step 2's other parts folded away, or put back
}
/** The step at hand brought into sight in the list of steps, where the list scrolls and the step is out of it. */
function stepInSight() {
  const list = $('methodos-track'), now = list.querySelector('li[aria-current]');
  if (!now || list.scrollHeight <= list.clientHeight) return;
  const r = list.getBoundingClientRect(), n = now.getBoundingClientRect();
  if (n.top < r.top || n.bottom > r.bottom) list.scrollTop += n.top - r.top - r.height / 3;
}
/** Step 1 folded to one line (the files chosen, and "Change"), or opened again. */
export function foldFiles(on) {
  $('files').classList.toggle('folded', on);
  $('chosen-line').hidden = !on;
}
/** In a workflow, the centre's title, shown: what is scrolled to, so that the step's title is seen with what it needs. */
export const stepHead = () => (document.body.dataset.workflow && !$('workflow-head').hidden ? $('workflow-head') : undefined);
/**
 * What is to be done next, brought into view and given the focus, as an accordion opens its next panel:
 * politely, only when the user is not busy elsewhere (the focus on the page itself, in step 1, the
 * workflow's rail or title, or on a button of steps 2 to 4), unless `asked` (a click that asked for it).
 * The view is scrolled to `from` (the heading's section, unless given: a workflow's title above it).
 */
export function showNext(heading, { asked = false, from } = {}) {
  // Step 2's own heading is not shown at a step of a scholar-facing workflow that narrows to no tool (expertFold): the step's title stands for it.
  if (heading === $('action-h') && heading.hidden && !$('workflow-title').hidden) heading = $('workflow-title');
  if (!heading || !heading.getClientRects().length) return;
  const a = document.activeElement;
  // A field being typed in (the pasted list in step 1, a field of Options) keeps the focus, and the view.
  const typing = !!a?.matches?.('textarea, select, [contenteditable], input:not([type=file]):not([type=checkbox]):not([type=radio]):not([type=button]):not([type=submit])');
  const free = asked || !a || a === document.body || (!typing && !!a.closest('#files, #workflow-rail, #workflow-head'))
    || (!!a.closest('#action, #progress, #result') && a.matches('button, summary'));
  if (!free) return;
  // At a phone's width the tracker's strip, if opened, is closed, so that it does not cover what is shown.
  $('methodos-tracker').classList.remove('open'); $('methodos-strip').setAttribute('aria-expanded', 'false');
  // In a workflow, from the step's title down; outside one, only as far as needed, so that step 1's line
  // saying what the file is stays in view with step 2 where both fit.
  const block = asked || document.body.dataset.workflow ? 'start' : 'nearest';
  (from || heading.closest('section') || heading).scrollIntoView({ behavior: reduceMotion() ? 'auto' : 'smooth', block });
  heading.focus({ preventScroll: true });
}
export function wireLayout() {
  // The list is given less room without the workflow coming to another step, when what is under it grows (a step's
  // message, the box and the warning of the locations' step, a shorter window): the step at hand, in sight when the
  // workflow came to it, was then left above or below what the list showed (seen at 1280 x 800, November 2026).
  if (typeof ResizeObserver === 'function') new ResizeObserver(() => stepInSight()).observe($('methodos-track'));
  $('change-file').addEventListener('click', () => { foldFiles(false); showNext($('files-h'), { asked: true }); });
  // The tools rail (from 78rem) shows each card's name and label: its sentence is shown again at the head of
  // its "More" (styled to show only there), so that it can still be read.
  for (const li of document.querySelectorAll('#toolbox .tool')) {
    const p = li.querySelector(':scope > .tool-link > p:not(.label), :scope > p:not(.label)'), body = li.querySelector('.more-body');
    if (p && body) { const copy = p.cloneNode(true); copy.className = 'more-lede'; body.prepend(copy); }
  }
  // Methodos: the interview's base address field shows Options' base address, the one store of it.
  $('base').addEventListener('input', () => methodos.baseChanged());
  for (const id of ['methodos-card', 'methodos-ask']) $(id).addEventListener('click', (e) => {
    if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.shiftKey || e.button) return;   // a first tap on the card's name shows its tooltip (src/lib/tooltip.js)
    e.preventDefault(); leaveChora(); leaveGeoref(); leaveChronos(); methodos.open();   // the interview is in the centre, where the map is while it is shown
  });
  if (location.hash === '#methodos') methodos.open();
}
