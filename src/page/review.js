// Krisis: the match review: begun or resumed, gone through place by place, each decision made, saved and finished.
// How a place is drawn is review-place.js; the guards and the bulk accept are review-bulk.js.
import { REVIEW_SAID as W, CARD } from '../engine/plain-review.js';
import { onOpen as progressOnOpen, reviewKey } from '../lib/review-progress.js';
import { readable } from '../engine/input.js';
import { readWork, serialiseWork, decide, decisionOf, decideAgain, candidatesOf, isReviewed, filesDiffer, checkReviewer, checkMatchOptions, flag } from '../engine/krisis/work.js';
import { QUALIFIER_LISTS } from '../engine/krisis/qualifiers.js';
import { baseDiffers, unexported } from '../engine/methodos/containment.js';
import { tallyOf } from '../engine/krisis/tally.js';
import { PLAIN_FINISH } from '../engine/plain.js';
import { $, state, page, table, review, escapeHtml, isPlain } from './shared.js';
import { whenReady, gateOnColumns, start } from './run.js';
import { files, input } from './files.js';
import { refuse, saveBlob } from './results.js';
import { mappingText, columnOptions, isTable, requestColumns } from './columns.js';
import { lockColumns } from './column-offers.js';
import { LOOKUP_STEPS } from './tools.js';
import { put } from './plain-folds.js';
import { methodos, workflowStep } from './methodos-host.js';
import { keptProgress, keepTimer, keepWriting, progressSig, markProgress, keptWhere, sayKept, keepProgress, progressChanged, reviewOffer } from './review-kept.js';
import { openFolds, candLabel, toldBy, mapShown, render, drawnAt } from './review-place.js';
import { candidatesStatus, exportSuggestions } from './review-candidates.js';
import { placeOrder, keepNote } from './review-bulk.js';
import { wikidata } from './wikidata.js';
import { label, whenReleased } from '../lib/press.js';

export let mapWanted = null;   // whether the user has asked for the review's map, or put it away; null until then (review-place.js, mapShown)

// Krisis: match review. One subject place at a time, with its candidates; each decision is written
// into the work object at once (decide() in engine/krisis/work.js), which "Save the review" saves
// and Finish hands to the engine to make the attestations.
export let workName = 'review.krisis.json';
export let saves = 0;     // how many times it has been saved (Krisis × Methodos: with unsaved, whether the guards' plan may be stale)
export const REVIEW_HELD = new Set(['lookup', 'lookup.levels', 'review', 'wikidata.items', 'apply', 'relate.containment']);
const REVIEWER_KEY = 'plato-tools.reviewer';
/**
 * The reviewer remembered, checked again on load by the engine's own rule (checkReviewer), as before a
 * save: a name, and an ORCID only if it is one. What is kept here can be written by any page of the
 * site's origin (DEVELOPERS.md, "The shared origin"), so an ORCID that is not one is dropped, not shown.
 */
function remembered() {
  let r;
  try { r = JSON.parse(localStorage.getItem(REVIEWER_KEY)); } catch { return {}; }
  if (!r || typeof r !== 'object' || typeof r.name !== 'string') return {};
  const out = { name: r.name };
  if (typeof r.orcid === 'string') { try { checkReviewer({ name: r.name, orcid: r.orcid }); out.orcid = r.orcid; } catch { /* not an ORCID: dropped */ } }
  return out;
}
function remember() {
  const r = reviewer() || {};
  if (r.orcid && reviewerProblem()) delete r.orcid;   // an ORCID that is not one is not remembered
  try { localStorage.setItem(REVIEWER_KEY, JSON.stringify(r)); } catch {}
}
/** The reviewer, as a PLATO contributor ({ name, orcid? }), or null until a name is given. */
export function reviewer() {
  const name = $('reviewer').value.trim();
  // An ORCID is recorded in full, as a web address; one given as its sixteen digits is written so.
  let orcid = $('orcid').value.trim();
  if (/^\d{4}-\d{4}-\d{4}-\d{3}[\dX]$/.test(orcid)) orcid = 'https://orcid.org/' + orcid;
  return name ? { name, ...(orcid ? { orcid } : {}) } : null;
}
/** What is wrong with the reviewer given, in words, or null: the engine's own rule (checkReviewer), so the page never saves what a resumed review would refuse. */
export function reviewerProblem() {
  const r = reviewer();
  if (!r) return null;
  try { checkReviewer(r); return null; } catch (e) { return /@/.test(e.message) ? e.message : W.badOrcid; }
}
export function drawQualifierLists() {
  // The lists of qualifiers (engine/krisis/qualifiers.js), a checkbox each in the options, with its
  // language, "unmeasured" where it is, and what it holds; those on by default are checked.
  $('qualifier-lists').innerHTML = `<legend>${escapeHtml(W.qualifierLegend)}</legend>`
    + QUALIFIER_LISTS.map((l) => `<label><input type="checkbox" name="qualifiers" value="${escapeHtml(l.id)}"${l.on ? ' checked' : ''}> ${escapeHtml(W.qualifierList(l))}</label>`
      + `<small>${escapeHtml(l.description)}</small>`).join('')
    + `<small>${escapeHtml(W.qualifierNote)}</small>`;
}
export function matchOptions() {
  const num = (id) => { const v = parseFloat($(id).value); return Number.isFinite(v) ? v : undefined; };
  const qualifiers = [...document.querySelectorAll('#qualifier-lists input[name="qualifiers"]:checked')].map((b) => b.value);
  return { threshold: num('threshold'), maxDistanceKm: num('max-distance'), qualifiers, othersTitle: $('others-title').value.trim() || undefined };
}
/** What is wrong with the matching options, in the engine's own words (checkMatchOptions), or null. */
export function matchProblem() { try { checkMatchOptions(matchOptions()); return null; } catch (e) { return e.message; } }
export async function resume(file, { useKept = false } = {}) {
  let w;
  try { w = readWork(await file.text()); } catch (e) { refuse(e.message); return; }
  // What this browser keeps of this review's progress (review-progress.js onOpen): changed after everything the file
  // records, it is put back (the page reloaded, or come back to); not, the file is shown and what is kept is offered
  // ("Use what is kept": useKept). So too when this review is the one on the page now: its file was chosen over it.
  let found = { action: 'none', record: null };
  if (keepTimer || keepWriting) keepProgress(true);   // the review open now may be this one: what is read of it is then its latest
  const open = !!review.work && reviewKey(review.work) === reviewKey(w);
  try { found = progressOnOpen(w, await keptProgress.get(reviewKey(w)), { use: useKept, open }); } catch { /* none kept */ }
  const restored = found.action === 'restore';
  if (restored) w = found.record.work;
  $('result').hidden = true;
  // The other dataset's title typed for an earlier match is not this review's: put away, it cannot be taken for this one's at finishing.
  $('others-title').value = '';
  beginReview(w, file.name);
  // What was put back is in no file yet: it counts as not saved, as when it was decided.
  if (restored) review.unsaved = Math.max(1, found.differing);
  markProgress();
  if (found.record) {
    const r = found.record;
    sayKept({ kind: restored ? 'restored' : found.action === 'offer' ? 'offered' : 'kept', where: keptWhere(), at: r.at, reviewed: r.reviewed, key: r.key, ...(found.action === 'none' ? {} : { fileReviewed: found.fileReviewed }) });
    review.offeredFile = found.action === 'offer' ? file : null;
  }
  reviewAgainstFiles(w);
}
/** A review opened is set against the files chosen now: made from others, it is still opened, with a warning; with none chosen, it says so. */
export async function reviewAgainstFiles(w) {
  if (!files.length) { showWarning(W.noDatasetYet); return; }
  if (!readable(input)) { showWarning(W.notRecognisedYet); return; }
  // A table of places is shown as the review read it, by the matching kept in the work file (or by the guess, if it keeps none).
  if (isTable(input)) { table.columns = null; state.columns = null; gateOnColumns(); requestColumns(w.match_parameters.columns, workName); table.reviewColumnsAsked = table.columnsAsked; }
  try { const differ = await filesDiffer(w.subjects, files); showWarning(differ.length ? W.differs(differ) : ''); } catch { showWarning(''); }
}
export function beginReview(w, name, { focus = true } = {}) {
  if (keepTimer || keepWriting) keepProgress(true);   // the review this one takes the place of, as it stood
  review.work = w; workName = name || workName; review.basisFor = null; review.findFor = null; review.allDone = false; review.unsaved = 0; review.handedOver = 0;
  review.exportedSet = null; review.earlierSets = []; candidatesStatus('');
  review.lastDecision = null; review.browsing = null; openFolds.clear(); review.tallied = null; review.searchedAgain = null;
  wikidata.reset();   // Krisis: Wikidata items (#36): a new review, nothing of the last one's kept
  // Krisis: what a Finish does with an earlier answer in a draft, as the review last chose (withdraw.js).
  for (const r of document.querySelectorAll('input[name="draft-answers"]')) r.checked = r.value === (review.work.draft_answers || 'withdraw');
  review.order = placeOrder(); review.lastBulk = null;
  review.cursor = Math.min(Math.max(0, review.work.cursor || 0), Math.max(0, review.order.length - 1));
  // A place with no candidates has nothing to review: start at the first that has some.
  if (review.order.length && !candidatesOf(review.work, review.order[review.cursor]).length) review.cursor = Math.max(0, review.order.findIndex((iri) => candidatesOf(review.work, iri).length));
  if (isPlain() && review.order.length && !toDecide(review.order[review.cursor])) { const i = review.order.findIndex(toDecide); if (i >= 0) review.cursor = i; }
  if (!review.work.reviewer?.name && !reviewer()) { const r = remembered(); $('reviewer').value = r.name || ''; $('orcid').value = r.orcid || ''; }
  if (review.work.reviewer?.name && !reviewer()) { $('reviewer').value = review.work.reviewer.name; $('orcid').value = review.work.reviewer.orcid || ''; }
  $('review').hidden = false; showWarning('');
  // The matching of columns a review is finished by is the one shown when it begins: after Match, the one it was matched by.
  table.reviewColumnsAsked = 0; table.reviewMapping = isTable(input) && table.columns ? mappingText(columnOptions()) : undefined;
  lockColumns();
  askName(!reviewer() && review.order.length > 0);
  markProgress(); review.offeredFile = null; sayKept(null);   // nothing of it is kept yet: its first change is
  reviewOffer(null);   // a review is on the page now: the one kept from before is no longer offered (it stays kept)
  goTo(review.cursor, focus);
}
export function showWarning(text) { $('review-warning').textContent = text; $('review-warning').hidden = !text; }
let afterName = null;   // what the name was asked for, done once it is given
export function askName(show, why, then = null) {
  const f = $('review-who'); f.hidden = !show; afterName = show ? then : null;
  if (show) { $('review-name').value = $('reviewer').value; if (why) showWarning(why); $('review-name').focus(); }
}
const undecided = (iri) => candidatesOf(review.work, iri).findIndex((c) => !c.decision);
// A place still to decide has candidates, none of them decided; one with no candidates has nothing to decide.
// (In a scholar-facing workflow, one still open: with some set aside and others not yet judged, it is still to decide.)
export const toDecide = (iri) => (isPlain() ? tally().at.get(iri) === 'open' : !isReviewed(review.work, iri) && candidatesOf(review.work, iri).length > 0);
/** Where each place stands (krisis/tally.js), read once until the review changes. */
export function tally() {
  const key = progressSig();
  if (review.tallied?.work !== review.work || review.tallied.key !== key) review.tallied = { work: review.work, key, ...tallyOf(review.work) };
  return review.tallied;
}
export function goTo(i, focus = true) {
  review.cursor = i; review.basisFor = null; review.findFor = null;
  const u = review.order.length ? undecided(review.order[review.cursor]) : -1;
  review.current = u < 0 ? 0 : u;
  render(focus);
}
/** The next (step 1) or previous (step -1) place the filter shows, or null. */
export function step(dir) {
  const show = $('review-filter').value;
  for (let i = review.cursor + dir; i >= 0 && i < review.order.length; i += dir) if (show === 'all' || (show === 'none' ? tally().at.get(review.order[i]) === 'none' : toDecide(review.order[i]))) return i;
  return null;
}
function move(dir) {
  review.lastDecision = null;
  const i = step(dir);
  review.allDone = i === null && dir > 0 && $('review-filter').value === 'undecided' && !review.order.some(toDecide);
  if (i !== null) goTo(i); else render(true);
}
// When the page last went on by itself to another place: a key pressed before the reader can have seen it (typed ahead, or
// pressed twice) was meant for the place before, and decides nothing here.
let wentAt = -Infinity;
const UNSEEN = 700;
/** On to the next place still to decide, from here round to the first (a scholar-facing workflow); with none left, that is said. */
function onward() {
  if ($('review-filter').value !== 'undecided') { const i = step(1); if (i !== null) return goTo(i); }
  const k = review.order.findIndex((iri, i) => i > review.cursor && toDecide(iri)), i = k >= 0 ? k : review.order.findIndex(toDecide);
  review.allDone = i < 0;
  if (i >= 0) goTo(i); else render(true);
  wentAt = performance.now();
}
function decideOn(id, kind, basis) {
  if (isPlain() && !reviewer()) return askName(true, W.nameNeeded, () => { if (candidatesOf(review.work, review.order[review.cursor]).some((c) => c.id === id)) decideOn(id, kind, basis); });
  const cands = candidatesOf(review.work, review.order[review.cursor]), was = [decisionOf(review.work, id)];
  decide(review.work, id, kind, { identityType: kind === 'distinct' ? 'exactMatch' : $('identity-type').value, basis });
  review.unsaved++;
  review.basisFor = null;
  const u = undecided(review.order[review.cursor]);
  review.allDone = false;
  if (isPlain()) {
    // One suggestion accepted answers for the place: on to the next, with what was decided said there, and Undo.
    const iri = review.order[review.cursor], c = cands.find((x) => x.id === id);
    review.lastDecision = kind && (kind === 'match' || u < 0) ? { iri, was, what: kind === 'match' ? CARD.lastSame(candLabel(c), cands.length > 1 ? cands.indexOf(c) + 1 : 0, toldBy(c, cands.length > 1)) : W.decision(c.decision).replace(/^You decided: /, '') } : null;
    if (review.lastDecision) return onward();
  }
  if (kind && u < 0) return move(1);   // every candidate of this place decided: on to the next
  review.current = kind ? u : Math.max(0, cands.findIndex((c) => c.id === id));
  render(true);
}
/** The one button at the review's end: at the review step it saves and goes on, and says how many; at the step that saves, it is that step's. */
export function goOnLabel() {
  const n = review.work ? review.work.candidates.filter((c) => c.decision?.kind === 'match' && Object.hasOwn(review.work.places, c.candidate_source)).length : 0;
  // Where another step of the reader's own comes before the decisions are saved (Wikidata), the button only goes on to it.
  if (!['apply', 'relate.containment'].includes(workflowStep?.next)) return CARD.goOn;
  return n ? CARD.save(n) : review.work && savesSomething() ? CARD.saveDecisions : CARD.without;
}
/** Whether there is anything for "Save your decisions" to write: a match, a difference recorded, a place left out, or an earlier save to change. */
const savesSomething = () => review.work.candidates.some((c) => c.decision && c.decision.kind !== 'not-this') || Object.values(review.work.places).some((p) => p.rowState === 'exclude') || !!review.work.finished;
export function finishWords(plain = isPlain()) {
  const note = $('finish-note'), reviewing = plain && workflowStep?.op === 'review';
  if (plain) label($('finish'), reviewing ? goOnLabel() : PLAIN_FINISH.button);
  // Not the thing to press first while there is everything still to decide.
  const lead = !(reviewing && review.work && tally().open && !savesSomething());
  // At the review it is under the step's title, where every step has its one button, once there is something to save or
  // nothing left to decide; until then, and elsewhere, at the review's end, as a way on without matches.
  const above = lead && reviewing && !!review.work && !$('review').hidden && !document.body.hasAttribute('data-review-zero');
  for (const e of [$('finish'), note]) put(e, above ? $('step-own') : null);
  $('step-own').hidden = !$('step-own').children.length;
  $('finish').classList.toggle('primary', lead);
  // Until then it is the clear matches, where there are any (the panel of them drawn or not yet).
  $('bulk-accept')?.classList.toggle('primary', reviewing && !$('finish').classList.contains('primary'));
  note.textContent = reviewing && review.work && tally().open ? CARD.still : ''; note.hidden = !note.textContent;
  $('review-from').hidden = !plain || !review.work?.lookups?.length || document.body.hasAttribute('data-review-zero'); $('review-from').textContent = CARD.whg;
}
// "Save my 8 matches and go on" says the review done in the workflow, which then saves the decisions by itself
// (src/methodos/page.js, carryOn), or first asks about the places still open.
let goingOn = false;
function saveAndGoOn() {
  if (savesSomething() && !reviewer()) return askName(true, W.nameNeeded);
  const problem = reviewerProblem(); if (problem) return showWarning(problem);
  showWarning('');
  goingOn = true;   // until the workflow has gone on (or said why not): a second press would do the next step too
  document.querySelector('input[name="review-output"][value="dataset"]').checked = true;   // the usual choice, which the next steps need; the other is offered at the step that saves
  $('methodos-done').click();
}
/** At each drawing of the workflow's step: the review's button and what it shows follow it. */
export function reviewAtStep() {
  finishWords();
  if (!isPlain()) return;
  const op = workflowStep?.op;
  if (goingOn) setTimeout(() => { goingOn = false; }, UNSEEN);
  // What is drawn at the review step alone (nothing found for any place; the button under "You have decided…") is drawn again on coming to it, or leaving it.
  if (review.work && drawnAt !== op && !$('review').hidden) redrawReview();
}
/**
 * The page opened again (a reload, a visit another day) at a step that is about the review: the review the workflow kept is
 * opened by itself, as "Open the review" does. Only then: a project opened later brings its own review, with its own decisions.
 */
export async function reopenReview() {
  if (await whenReady === false) return;
  await methodos.takenUp();
  if (isPlain() && !review.work && !page.busy && !page.looking && LOOKUP_STEPS[workflowStep?.op]) { methodos.openEarlier(); return; }   // a lookup gone back to: what was found and decided is there to be added to
  const b = $('methodos-open-review');
  if (isPlain() && !review.work && !page.busy && !page.looking && ['review', 'wikidata.items', 'apply', 'relate.containment'].includes(workflowStep?.op) && !b.hidden && !b.closest('[hidden]')) b.click();
}
/** The page has gone into, or out of, a scholar-facing workflow with a review open: drawn again in its words, what the page is doing left as it was. */
export function redrawReview() {
  foldHow();
  if (!review.work || $('review').hidden) return;
  const phase = state.phase; review.tallied = null; render(false); state.phase = phase;
}
// How a match is recorded, the order of the places and the keys: in a scholar-facing workflow in one fold, closed (nothing in it need be touched), and outside one where they were.
const howMarks = new Map();
export function foldHow() {
  const plain = isPlain(), box = $('review-how'), body = $('review-how-body');
  for (const node of [$('identity-type').closest('.field'), $('review-order')?.closest('.field'), document.querySelector('.bulk-as'), document.querySelector('.review-keys')]) {
    if (!node) continue;
    if (plain && node.parentElement !== body) { const mark = document.createComment('how'); node.before(mark); howMarks.set(node, mark); body.append(node); }
    if (!plain && node.parentElement === body) { howMarks.get(node).replaceWith(node); howMarks.delete(node); }
  }
  box.hidden = !plain; if (!plain) box.open = false;
  $('review-how-summary').textContent = CARD.how;
}
function openBasis(id) { review.basisFor = id; review.current = Math.max(0, candidatesOf(review.work, review.order[review.cursor]).findIndex((c) => c.id === id)); render(); }
export function wireReview() {
  $('review-place').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-act]'); if (!b || page.busy) return;
    // The second press of a double click falls on the place gone on to, under the same pointer: it decides nothing there.
    if (isPlain() && e.detail > 1 && e.timeStamp < wentAt + UNSEEN) return;
    const { act, id } = b.dataset;
    if (act === 'match' || act === 'not-this') decideOn(id, act);
    else if (act === 'distinct') openBasis(id);
    else if (act === 'undo') decideOn(id, null);
    else if (act === 'cancel-basis') { review.basisFor = null; render(true); }
    else if (act === 'map') { mapWanted = !mapShown(); render(false); $('review-place').querySelector('button[data-act="map"]')?.focus(); }
    else if (act === 'later') { review.lastDecision = null; onward(); }
    else if (act === 'none-of') {
      const iri = review.order[review.cursor];
      if (!reviewer()) return askName(true, W.nameNeeded, () => { if (review.order[review.cursor] === iri) $('review-place').querySelector('button[data-act="none-of"]')?.click(); });
      const ids = candidatesOf(review.work, iri).filter((c) => !c.decision).map((c) => c.id);
      const was = ids.map((x) => decisionOf(review.work, x));
      for (const x of ids) decide(review.work, x, 'not-this', {});
      review.unsaved++; review.basisFor = null; review.lastDecision = { iri, was, what: CARD.lastNone };
      onward();
    } else if (act === 'undo-last') {
      if (!review.lastDecision) return;
      const { iri, was } = review.lastDecision; review.lastDecision = null; review.allDone = false;
      for (const x of was) decideAgain(review.work, x);   // the answer there before, if there was one
      review.unsaved++;
      goTo(Math.max(0, review.order.indexOf(iri)));
    } else if (act === 'flag') { const c = review.work.candidates.find((x) => x.id === id); flag(review.work, id, !c?.flagged); review.unsaved++; render(false); }
  });
  $('review-place').addEventListener('submit', (e) => {
    e.preventDefault();
    if (e.target.matches('form.note')) return keepNote(e.target);   // Krisis × Methodos
    if (!e.target.matches('form.basis')) return;   // Krisis: gazetteer lookup has a form of its own here
    const basis = $('basis-input').value.trim();
    if (!basis) { $('basis-warn').hidden = false; $('basis-input').focus(); return; }
    decideOn(e.target.dataset.id, 'distinct', basis);
  });
  $('review-place').addEventListener('keydown', (e) => { if (e.key === 'Escape' && review.basisFor) { review.basisFor = null; render(true); } else if (e.key === 'Escape' && review.findFor) { review.findFor = null; render(true); } });
  // The keys act only while the review is shown, and never while typing (or choosing from a list).
  document.addEventListener('keydown', (e) => {
    if ($('review').hidden || !$('review').getClientRects().length || page.busy || !review.work || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.target.closest?.('input, textarea, select, [contenteditable]')) return;
    if (e.target.closest?.('#lookup, form.find-form, #regions')) return;   // Krisis: nor in the lookup panel, token field and all, nor in the region review
    const cands = review.order.length ? candidatesOf(review.work, review.order[review.cursor]) : [], c = cands[review.current];
    const k = e.key;
    if (k === 'j' || k === 's') move(1);
    else if (k === 'k') move(-1);
    // A decision is one press: a key held down makes none, and in a scholar-facing workflow nor does one meant for the place
    // before, or on a place that has its answer (its buttons change it).
    else if (/^[and1-9]$/.test(k) && (e.repeat || (isPlain() && (e.timeStamp < wentAt + UNSEEN || tally().at.get(review.order[review.cursor]) !== 'open' || (/[1-9]/.test(k) ? cands[+k - 1] : c)?.decision)))) { /* not taken */ }
    else if (k === 'a' && c) decideOn(c.id, 'match');
    else if (/^[1-9]$/.test(k) && cands[+k - 1]) { review.current = +k - 1; decideOn(cands[review.current].id, 'match'); }
    else if (k === 'n' && c) decideOn(c.id, 'not-this');
    else if (k === 'd' && c) openBasis(c.id);
    else return;
    e.preventDefault();
  });
  $('review-prev').onclick = () => move(-1);
  $('review-next').onclick = $('review-skip').onclick = () => move(1);
  $('review-filter').onchange = () => {
    review.allDone = false;
    // "places with no suggestion" goes to the first of them: the place on the page is not one.
    const first = $('review-filter').value === 'none' && tally().at.get(review.order[review.cursor]) !== 'none' ? review.order.findIndex((iri) => tally().at.get(iri) === 'none') : -1;
    if (first >= 0) goTo(first); else render();
  };
  $('review-who').onsubmit = (e) => {
    e.preventDefault();
    const name = $('review-name').value.trim(); if (!name) return;
    $('reviewer').value = name; remember(); const then = afterName; askName(false); showWarning(''); render(true);
    then?.();   // the answer pressed before the name was given
    if (isPlain() && workflowStep?.op === 'apply') finishReview();   // asked for by the saving, which goes on with it
  };
  // (The suggestions are drawn again: not under a press on one of their buttons, which is what took the focus from the name.)
  const named = () => { if (isPlain() && review.work && !$('review').hidden) { if (reviewer()) askName(false); render(false); } };
  for (const id of ['reviewer', 'orcid']) $(id).addEventListener('change', () => { remember(); whenReleased(named); });
  { const r = remembered(); $('reviewer').value = r.name || ''; $('orcid').value = r.orcid || '';
    // Written back as checked (remembered), so that an ORCID that is not one is not kept, nor listed in the panel; nothing usable, nothing kept.
    try { if (localStorage.getItem(REVIEWER_KEY) !== null) { if (r.name) localStorage.setItem(REVIEWER_KEY, JSON.stringify(r)); else localStorage.removeItem(REVIEWER_KEY); } } catch {} }
  $('save-review').onclick = () => {
    if (!review.work) return;
    const problem = reviewerProblem(); if (problem) return showWarning(problem);
    review.work.cursor = review.cursor;
    const who = reviewer(); if (who) review.work.reviewer = who;
    saveBlob(new Blob([serialiseWork(review.work)], { type: 'application/json' }), workName);
    Object.assign(state, { reviewSaved: workName });
    review.unsaved = 0; review.handedOver = 0; saves++;
    progressChanged();   // what is kept in this browser is the review as saved (the file may not have been: a save can be cancelled)
  };
  $('finish').onclick = () => {
    if (!review.work) return;
    if (isPlain() && goingOn) return;
    if (isPlain() && workflowStep?.op === 'review') return saveAndGoOn();
    finishReview();
  };
}
export function finishReview() {
  if (!readable(input)) return showWarning(files.length ? W.notRecognisedAtFinish : W.noDataset);
  if (!reviewer()) return askName(true, W.nameNeeded);
  const problem = reviewerProblem(); if (problem) return showWarning(problem);
  review.work.cursor = review.cursor; review.work.reviewer = reviewer();
  // Said, not acted on: the review's saved address is what Finish writes for.
  showWarning(baseDiffers(review.work, $('base').value) || '');
  // With the regions, each answer must say which suggestion it answers: in a scholar-facing workflow the list of them is made
  // here, without a word or a file to keep (it can be saved from the fold at the review's end), and the step is one press.
  if (isPlain() && workflowStep?.op === 'relate.containment' && unexported(review.work)) { const why = exportSuggestions({ quietly: true }); if (why) return showWarning(why); }
  start('apply', document.querySelector('input[name="review-output"]:checked').value);
}
