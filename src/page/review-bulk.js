// Krisis: WHG's guards on the review: the order of the places, the bulk accept and its undoing; and flags, notes and row states.
import { variantWords as VW } from '../engine/words.js';
import { REVIEW_SAID as W, GUARD_SAID as GW, ROW_SAID as RW, LOOKUP_SAID as LW, CARD, savedAs } from '../engine/plain-review.js';
import { decide, reviewPlaces, noteOn, setRowState } from '../engine/krisis/work.js';
import { acceptGuarded, undoBatch, guardOf, guardsFirst, planGuarded } from '../engine/krisis/guards.js';
import { $, state, page, review, escapeHtml, isPlain } from './shared.js';
import { saves, reviewer, reviewerProblem, showWarning, askName, toDecide, goTo, foldHow } from './review.js';
import { progressChanged } from './review-kept.js';
import { candLabel, placeId, toldBy, render } from './review-place.js';
import { label } from '../lib/press.js';

// ---- Krisis × Methodos (#28): WHG's guards, the bulk accept, flags, notes and row states ------------------
// Nothing is accepted for the reviewer: the bulk accept runs only when its button is pressed, takes the
// identity type chosen beside it (closeMatch by default), and can be undone at once (undoBatch, which
// keeps any decision changed since). The order "WHG's guards first" puts the places with a candidate
// that passes first; the candidates of a place keep their own order.
// planGuarded() reads every candidate: drawn on every render(), it is worked out again only when the
// work may have changed (another work, a decision or flag or row state since, a save, a lookup's batch).
export function guardedPlan() {
  const key = `${review.unsaved}|${saves}|${review.work.candidates.length}|${(review.work.lookups || []).length}`;
  if (review.bulkPlan?.work !== review.work || review.bulkPlan.key !== key) review.bulkPlan = { work: review.work, key, plan: planGuarded(review.work) };
  return review.bulkPlan.plan;
}
/** The places in the order chosen. */
export function placeOrder() { return $('review-order')?.value === 'guards' ? guardsFirst(review.work, reviewPlaces(review.work)) : reviewPlaces(review.work); }
/** The order again (a lookup's batch, a new order chosen), the place on screen kept. */
export function reorder() { const at = review.order[review.cursor]; review.order = placeOrder(); const i = review.order.indexOf(at); if (i >= 0) review.cursor = i; }
export function drawBulk() {
  const box = $('review-bulk');
  if (!box) return;
  if (!box.firstChild) {
    // Each label with its own list in one .field, and the button with the list that says what it accepts as: a row that wraps never parts them.
    box.innerHTML = `<span class="field"><label for="review-order">${escapeHtml(GW.orderLabel)}</label><select id="review-order">`
      + Object.entries(GW.orders).map(([k, t]) => `<option value="${k}">${escapeHtml(t)}</option>`).join('') + '</select></span>'
      + '<span class="field"><button id="bulk-accept" type="button"></button>'
      + `<span class="bulk-as field"><label for="bulk-type">${escapeHtml(GW.typeLabel)}</label><select id="bulk-type">`
      + ['closeMatch', 'exactMatch', 'related'].map((t) => `<option value="${t}"${t === 'closeMatch' ? ' selected' : ''}>${escapeHtml($('identity-type').querySelector(`option[value="${t}"]`)?.textContent || t)}</option>`).join('') + '</select></span></span>'
      + '<p id="bulk-clear" class="note" hidden></p><p id="bulk-result" aria-live="polite"></p><div id="bulk-list" class="bulk-list" hidden></div>';
    $('bulk-type').addEventListener('change', () => { if (isPlain()) drawBulk(); });
    $('review-order').onchange = () => { reorder(); render(false); };
    $('bulk-accept').onclick = bulkAccept;
    $('review-bulk').addEventListener('click', (e) => { if (e.target.id === 'bulk-undo') bulkUndo(); else if (e.target.dataset.undoOne) undoOne(e.target.dataset.undoOne); });
  }
  const plan = guardedPlan(), n = plan.accept.length;
  const plain = isPlain();
  // Said again at each drawing, in the words of the page as it now is.
  document.querySelector('label[for="review-order"]').textContent = GW.orderLabel; document.querySelector('label[for="bulk-type"]').textContent = GW.typeLabel;
  for (const o of $('review-order').options) o.textContent = GW.orders[o.value];
  if (plain) foldHow();
  label($('bulk-accept'), GW.accept(n));
  $('bulk-accept').disabled = !n || page.busy || !!page.looking;
  $('bulk-accept').hidden = plain && !n;
  $('bulk-clear').hidden = !plain || !n; $('bulk-clear').textContent = plain && n ? `${savedAs($('bulk-type').value, n)} ${GW.clear}` : '';
  // What the press accepted, by its candidates, not by the batch their decisions name: one confirmed since, by hand, is a decision of its own, and still a match.
  const res = $('bulk-result'), of = plain && review.lastBulk?.ids ? review.work.candidates.filter((c) => review.lastBulk.ids.has(c.id)) : [], mine = of.filter((c) => c.decision?.kind === 'match');
  if (of.length && review.lastBulk.undone === undefined && of.every((c) => !c.decision)) review.lastBulk = { ...review.lastBulk, undone: of.length };   // each taken back by itself
  drawAccepted(mine);
  if (review.lastBulk?.undone !== undefined) res.textContent = GW.undone(review.lastBulk.undone);
  else if (review.lastBulk) {
    res.innerHTML = (review.lastBulk.batch ? `${escapeHtml(GW.accepted(plain ? mine.length : review.lastBulk.accepted))} ${!plain || mine.some((c) => c.decision.batch === review.lastBulk.batch) ? `<button type="button" id="bulk-undo" class="link">${escapeHtml(GW.undo)}</button> ` : ''}` : `${escapeHtml(GW.none)} `)
      + escapeHtml(GW.leftOut(review.lastBulk.leftOut, review.lastBulk.several, review.lastBulk.tied, review.lastBulk.flagged, review.lastBulk.named));
  } else res.textContent = plain ? '' : GW.leftOut(plan.leftOut, plan.several, plan.tied.map((t) => t.count), plan.flagged.length, plan.named.length);
}
/** In a scholar-facing workflow, what the one press accepted: each place, the record it was matched to, and an Undo of its own; the first six in sight. */
function drawAccepted(mine) {
  const box = $('bulk-list'), was = box.contains(document.activeElement);
  box.hidden = !mine.length; if (!mine.length) { box.replaceChildren(); return; }
  const open = box.querySelector('details')?.open ? ' open' : '';
  // Two of the table's places of one name are told apart by their rows, as their cards are.
  const nameAt = (iri) => review.work.places[iri]?.label || iri, times = new Map(); for (const iri of Object.keys(review.work.places)) times.set(nameAt(iri), (times.get(nameAt(iri)) || 0) + 1);
  const row = (c) => { const iri = c.candidate_source, name = nameAt(iri), apart = times.get(name) > 1 ? placeId(iri) : null, place = apart ? CARD.apart(name, apart) : name, told = toldBy(c, false);
    return `<li>${escapeHtml(CARD.acceptedAs(place, candLabel(c), name))}${told ? ` <span class="note">(${escapeHtml(told)})</span>` : ''} <button type="button" class="link" data-undo-one="${escapeHtml(c.id)}" aria-label="${escapeHtml(CARD.undoOne(place))}">${escapeHtml(CARD.undo)}</button></li>`; };
  box.innerHTML = `<ul>${mine.slice(0, 6).map(row).join('')}</ul>` + (mine.length > 6 ? `<details${open}><summary>${escapeHtml(CARD.moreAccepted(mine.length - 6))}</summary><ul>${mine.slice(6).map(row).join('')}</ul></details>` : '');
  if (was) (box.querySelector('button') || $('bulk-undo'))?.focus({ preventScroll: true });
}
/** One of them taken back, by itself: its place is to decide again, and is shown. */
function undoOne(id) {
  const c = review.work?.candidates.find((x) => x.id === id); if (!c || page.busy || page.looking) return;
  decide(review.work, id, null); review.unsaved++; review.allDone = false; review.tallied = null;
  reorder(); const i = review.order.indexOf(c.candidate_source); if (i >= 0) goTo(i, false); else render(false);
}
function bulkAccept() {
  if (!review.work || page.busy || page.looking) return;
  if (!reviewer()) return askName(true, W.nameNeeded, isPlain() ? bulkAccept : null);
  const problem = reviewerProblem(); if (problem) return showWarning(problem);
  review.lastBulk = acceptGuarded(review.work, { reviewer: reviewer(), identityType: $('bulk-type').value });
  if (review.lastBulk.batch) review.lastBulk.ids = new Set(review.work.candidates.filter((c) => c.decision?.batch === review.lastBulk.batch).map((c) => c.id));
  review.unsaved += review.lastBulk.accepted;
  Object.assign(state, { bulk: { ...review.lastBulk } });
  reorder();
  // In a scholar-facing workflow, on to what is left: the place on the page has its answer.
  if (isPlain()) { review.lastDecision = null; const at = review.order.findIndex(toDecide); review.allDone = at < 0; if (at >= 0) goTo(at, false); else render(false); } else render(false);
  $('bulk-undo')?.focus();
}
function bulkUndo() {
  if (!review.lastBulk?.batch) return;
  const n = undoBatch(review.work, review.lastBulk.batch);
  review.lastBulk = { ...review.lastBulk, undone: n };
  review.unsaved++; review.allDone = false;
  Object.assign(state, { bulk: { ...review.lastBulk } });
  reorder(); render(false);
}
/** A looked-up candidate's badge: that it passes WHG's guard, and on what; or why not. */
export function guardHtml(c, { tie: said = true } = {}) {
  const v = guardOf(c);
  const how = c.gazetteer?.how ? `<p class="gazetteer">${escapeHtml(VW.foundBy(c.gazetteer.query, c.gazetteer.how))}</p>` : '';
  // #31: a passing candidate with namesakes where its place was looked for is left to the reviewer, and says so.
  const tie = v.pass ? guardedPlan().tied.find((t) => t.id === c.id) : null;
  const other = v.pass ? guardedPlan().named.find((t) => t.id === c.id) : null;
  if (!said && (tie || other)) return how + `<p class="badge">${escapeHtml(GW.fails(tie ? 'namesakes' : 'other-name'))}</p>`;   // (said in full at the head of the place)
  return how + (v.pass ? `<p class="badge good">${escapeHtml(GW.passes(v))}</p>` : `<p class="badge">${escapeHtml(GW.fails(v.reason))}</p>`)
    + (tie ? `<p class="badge namesakes">${escapeHtml(GW.namesakes(tie.count, tie.region))}</p>` : '')
    + (other && said ? `<p class="badge namesakes">${escapeHtml(GW.otherNamed(other.name))}</p>` : '');
}
/** The check of the place's own gazetteer address against WHG (lookup.js refCheck), if one was made: flagged when they disagree. */
export function refCheckHtml(place) {
  const r = place.ref;
  if (!r || typeof r !== 'object') return '';
  return `<p class="ref-check" data-ref="${escapeHtml(String(r.state))}">${escapeHtml(LW.refCheck(r))}</p>`;
}
/** The place's row state: reconcile (none), keep without reconciling (filter), leave out of the dataset (exclude). */
export function rowStateHtml(place) {
  const now = place.rowState || 'reconcile';
  return `<label class="row-state">${escapeHtml(RW.stateLabel)} <select data-row-state>`
    + Object.entries(RW.states).map(([k, t]) => `<option value="${k}"${k === now ? ' selected' : ''}>${escapeHtml(t)}</option>`).join('') + '</select></label>';
}
export function keepNote(form) {
  const input = form.querySelector('input[name="note"]'), c = review.work.candidates.find((x) => x.id === form.dataset.id);
  if (!c || input.value.trim() === (c.note || '')) return;   // nothing new (a change and a focusout both bring it)
  noteOn(review.work, c.id, input.value); review.unsaved++; progressChanged();
}
export function wireNotes() {
  $('review-place').addEventListener('change', (e) => {
    if (!review.work) return;
    if (e.target.matches('select[data-row-state]')) { setRowState(review.work, review.order[review.cursor], e.target.value === 'reconcile' ? null : e.target.value); review.unsaved++; render(false); }
    else if (e.target.matches('form.note input[name="note"]')) keepNote(e.target.form);
  });
  // A note put back after a redraw (restoreNotes) and left without more typing fires no change: kept on leaving it.
  $('review-place').addEventListener('focusout', (e) => { if (review.work && e.target.matches?.('form.note input[name="note"]') && e.target.isConnected) keepNote(e.target.form); });
}
