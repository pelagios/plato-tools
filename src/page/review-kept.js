// Krisis: the match review's progress kept in this browser, said, cleared and offered again.
import { KEPT_SAID as REVIEW_KEPT } from '../engine/plain-review.js';
import { progressStore, recordOf as progressRecord, recordSlowly as progressRecordSlowly, reviewKey, recordChars, SLOWLY_FROM } from '../lib/review-progress.js';
import * as permissions from '../lib/permissions.js';
import { $, state, page, review } from './shared.js';
import { whenReady } from './run.js';
import { methodos } from './methodos-host.js';
import { workName, saves, resume, reviewAgainstFiles, beginReview } from './review.js';
import { label } from '../lib/press.js';

export let reviewOffered = null;   // the review kept in this browser that is offered as the page opens (reviewOffer), or null
// The review's progress, kept in this browser as it is made (src/lib/review-progress.js), so that a reload or a
// closed tab loses no decision: the review as "Save the review" would write it, kept a moment after each change
// (changes close together are kept once), put back when the same review is opened here again (review.js, resume), and
// said in one line under "Save the review", with a way to clear it. It is sent nowhere. The questions asked before
// leaving or reloading (leaving.js) are as they were: they are about what no file and no workflow has.
export const keptProgress = progressStore({ keep: () => permissions.keepWorkingData() });
// keptMark: the review as last kept (or as begun: nothing to keep yet). keptSaid: what the line says.
export let keptMark = null, keepTimer = 0, keepCost = 0, keptSaid = null;
// A large review (SLOWLY_FROM candidates or more) is written out in pieces, the page answering between them, and the
// writing is given up and begun again when the review changes under it (a record of two states of a review is never
// kept): keepPass numbers the writings, so that one given up says nothing; unkeptSince is when the review first
// changed and was not yet kept, and after STALE of that (decisions made faster than the writing, for that long) the
// review is written out at once, the page held for it, rather than left unkept longer.
// keepWriting is the review being written out in pieces, as it stood when the writing began: it is not begun again
// for a drawing of the page that changed nothing.
export let keepPass = 0, unkeptSince = 0, keepWriting = null;
const STALE = 30000;
export const progressSig = () => `${review.unsaved}|${saves}|${review.work.candidates.length}|${(review.work.lookups || []).length}`;
export const markProgress = () => { keptMark = review.work ? { work: review.work, sig: progressSig() } : null; };
export const keptWhere = () => (permissions.keepWorkingData() ? 'browser' : 'tab');
export function sayKept(said) {
  keptSaid = said;
  const K = REVIEW_KEPT;
  $('review-kept').hidden = !said;
  $('review-kept').classList.toggle('warn', said?.kind === 'too-big' || said?.kind === 'not-kept');   // a warning where the review is not kept: it is not to be missed
  state.reviewKept = said ? { ...said } : null;   // for the tests: what the line says, and of what
  if (!said) return;
  $('review-kept-text').textContent = said.kind === 'restored' ? K.restored(said, said.where) : said.kind === 'offered' ? K.offered(said, said.where)
    : said.kind === 'reopened' ? K.reopened(said, said.where) : said.kind === 'cleared' ? K.cleared : said.kind === 'not-kept' ? K.notKept : said.kind === 'too-big' ? K.tooBig(said) : K.kept(said.where);
  const use = $('review-kept-use'), clear = $('review-kept-clear');
  use.textContent = K.use; use.hidden = said.kind !== 'offered';
  clear.textContent = K.clear; clear.hidden = said.kind === 'cleared' || said.kind === 'not-kept' || said.kind === 'too-big';
}
/**
 * Keep the review as it stands. `atOnce`: now, the page held while it is written out (the page is leaving, or the
 * review has gone unkept too long); otherwise a large review is written out in pieces, and kept when it is written.
 */
export function keepProgress(atOnce = false) {
  clearTimeout(keepTimer); keepTimer = 0;
  const pass = ++keepPass;   // a writing under way is given up
  keepWriting = null;
  if (!review.work) return;
  const w = review.work, t0 = performance.now(), sig = progressSig(), at = review.cursor, name = workName;
  // What no file has, and whether it is a workflow's, go with the record: a review that is unsaved and no workflow's is offered when the page next opens.
  const flags = { unsaved: review.unsaved > 0, workflow: !!methodos?.following() };
  const kept = (record) => {
    keptMark = { work: w, sig }; unkeptSince = 0; review.offeredFile = null;
    const said = (where) => { keepCost = performance.now() - t0; if (review.work === w) sayKept(where === 'page' ? { kind: 'not-kept' } : where === 'too-big' ? { kind: 'too-big', chars: recordChars(record), reviewed: record.reviewed } : { kind: 'kept', where, at: record.at, reviewed: record.reviewed, key: record.key }); };
    keptProgress.put(record, { atOnce }).then(said, () => said('page'));
  };
  if (atOnce || w.candidates.length < SLOWLY_FROM || (unkeptSince && t0 - unkeptSince > STALE)) {
    let record;
    try { record = progressRecord(w, { name, cursor: at, ...flags }); } catch { return; }
    kept(record);
    return;
  }
  const changed = () => pass !== keepPass || review.work !== w || progressSig() !== sig;
  keepWriting = { work: w, sig };
  progressRecordSlowly(w, { name, cursor: at, changed, ...flags }).then((record) => {
    state.reviewKeptSlowly = { pass, givenUp: !record };   // for the tests: the last writing in pieces, and whether it was given up
    if (pass !== keepPass) return;   // given up for another keeping, which has its own end
    keepWriting = null;
    if (record) kept(record);
    else if (review.work === w) { keepCost = performance.now() - t0; progressChanged(); }   // the review changed under it: again, in a moment
  }, () => { if (pass === keepPass) keepWriting = null; });
}
/** The review may have changed (it is asked at every drawing of it): if it has since it was last kept, it is kept again in a moment, the longer the larger it is. */
export function progressChanged() {
  if (!review.work || (keptMark?.work === review.work && keptMark.sig === progressSig())) return;
  if (!unkeptSince) unkeptSince = performance.now();
  if (keepWriting?.work === review.work && keepWriting.sig === progressSig()) return;   // it is being written out as it stands
  if (!keepTimer) keepTimer = setTimeout(keepProgress, Math.min(5000, Math.max(250, keepCost * 10)));
}
// The page going (a reload, a tab closed or put in the background): what was to be kept in a moment, or was being
// written out in pieces, is kept now, at once.
const keepBeforeLeaving = () => { progressChanged(); if (keepTimer || keepWriting) keepProgress(true); };
/** "Keep my working data" changed: turned off, what was kept between visits is cleared at once; the review open is kept again where it now may be. */
export function progressKeepChanged() {
  if (!permissions.keepWorkingData()) keptProgress.forgetKept();
  if (review.work && (keepTimer || keepWriting || ['kept', 'restored', 'reopened'].includes(keptSaid?.kind))) keepProgress();
  if (!permissions.keepWorkingData()) reviewOffer(null);   // nothing is kept between visits now, so nothing is offered
}
/** What is kept of the review open is cleared ("Clear what is kept"); the page's own review stays, and is kept again from its next change. */
async function clearProgress(all = false) {
  clearTimeout(keepTimer); keepTimer = 0; keepPass++; keepWriting = null; unkeptSince = 0;   // and a writing under way is given up: it would keep what is being cleared
  const w = review.work;
  try { if (all) await keptProgress.forgetAll(); else if (w) await keptProgress.forget(reviewKey(w)); } catch { /* none kept */ }
  if (review.work !== w) return;
  markProgress(); review.offeredFile = null;
  if (w && (!all || keptSaid)) sayKept({ kind: 'cleared' });
}
export const clearAllProgress = () => clearProgress(true);
// A review kept here and never saved, offered as the page opens (review-progress.js latestOffer: a match review begun
// outside a workflow, holding what no file has): a card above step 1, with when it was left and how far it had gone,
// and three ways on: open it (it is put back as it was kept, with no file chosen), not now (it stays kept, and is
// offered at the next visit), or discard it (it is cleared from this browser). Nothing is offered with "keep working
// data" off, to a page that has a review or a workflow, or of a review a workflow holds (the workflow brings its own back).
export function reviewOffer(record, said = '') {
  const O = REVIEW_KEPT.offer;
  reviewOffered = record || null;
  $('review-offer').hidden = !record;
  $('review-offer-said').textContent = said; $('review-offer-said').hidden = !said;
  state.reviewOffer = record ? { key: record.key, name: record.name, at: record.at, reviewed: record.reviewed, total: record.total } : null;
  state.reviewOfferSaid = said || null;
  if (!record) return;
  $('review-offer-h').textContent = O.heading; $('review-offer-what').textContent = O.what(record);
  label($('review-offer-open'), O.open); label($('review-offer-later'), O.later); label($('review-offer-discard'), O.discard);
}
export async function reviewOfferAtStart() {
  try {
    if (!permissions.keepWorkingData()) return;
    if (await whenReady === false) return;
    await methodos.takenUp();                     // a workflow taken up brings its own review back
    let r = null;
    try { r = await keptProgress.latestOffer(); } catch { /* none kept */ }
    if (r && !review.work && !methodos.following() && permissions.keepWorkingData()) reviewOffer(r);
  } finally { state.reviewOfferChecked = true; }   // for the tests: whether there is an offer has been settled
}
export function wireReviewKept() {
  window.addEventListener('pagehide', keepBeforeLeaving);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') keepBeforeLeaving(); });
  $('review-kept-clear').onclick = async () => { await clearProgress(); $('save-review').focus(); };
  $('review-kept-use').onclick = () => { if (review.offeredFile && !page.busy && !page.looking) resume(review.offeredFile, { useKept: true }); };
  $('review-offer-open').onclick = async () => {
    const r = reviewOffered;
    if (!r || page.busy || page.looking) return;
    // Read again: it may have been cleared, or gone further in another tab, since it was offered.
    let now = null;
    try { now = await keptProgress.get(r.key); } catch { /* none kept */ }
    if (!now) { reviewOffer(null, REVIEW_KEPT.offer.gone); return; }
    reviewOffer(null);
    $('result').hidden = true; $('others-title').value = '';
    beginReview(now.work, now.name);
    review.unsaved = 1;   // no file has it: it counts as not saved, as when it was decided
    markProgress();
    sayKept({ kind: 'reopened', where: keptWhere(), at: now.at, reviewed: now.reviewed, key: now.key });
    $('review').scrollIntoView({ block: 'start' });
    reviewAgainstFiles(now.work);
  };
  $('review-offer-later').onclick = () => { reviewOffer(null, REVIEW_KEPT.offer.laterSaid); $('files-h').focus({ preventScroll: true }); };
  $('review-offer-discard').onclick = async () => {
    const r = reviewOffered;
    if (!r) return;
    try { await keptProgress.forget(r.key); } catch { /* none kept */ }
    reviewOffer(null, REVIEW_KEPT.offer.discarded(r.name));
    $('files-h').focus({ preventScroll: true });
  };
}
