// Krisis: the region review: the regions the places lie in, looked up and decided level by level, then the places within them.
import { LOOKUP_WORDS, REGION_WORDS } from '../engine/words.js';
import { REVIEW_SAID as W, LOOKUP_SAID as LW, CARD } from '../engine/plain-review.js';
import { reviewKey } from '../lib/review-progress.js';
import { readable } from '../engine/input.js';
import { serialiseWork, candidatesOf } from '../engine/krisis/work.js';
import { WHG_ENDPOINT } from '../engine/gazetteer/index.js';
import { serviceOf, newWork, runLevel, runPlaces } from '../engine/krisis/lookup.js';
import { seedRegions, levelsOf, regionNodes, decideRegion, settleRegion, undo as undoRegion, selectLevel, matchesOf, lastQueryOf } from '../engine/krisis/regions.js';
import { REGION_SAID as RP, ONE_LEVEL, USE_BOTH } from '../engine/plain-panels.js';
import { regionOffer, lookUpRegions, regionsOpen, regionsLooked, regionsDecided } from '../engine/plain-flow.js';
import { levelNames, levelLabel, navigator as levelNavigator, firstOpen, chainOf, placeChain, constraintLine, shownConstraint, notesOf, relaxOptions, costOf, levelRegions, unsettledOf, placesToLook, lockedPlaces, wouldClear, priorOf, restorePrior, nameOf, regionDomId, certaintyChoices, CERTAINTY_DEFAULT, regionMatchOptions, chooseRegion } from '../krisis/region-page.js';
import { lookUpButton, doneWords } from '../engine/plain-steps.js';
import { $, state, page, table, review, escapeHtml, isPlain, reduceMotion } from './shared.js';
import { buttons } from './run.js';
import { files, input } from './files.js';
import { LOOKUP_STEPS } from './tools.js';
import { scopeUi, methodos, workflowStep } from './methodos-host.js';
import { workName, reviewer, matchOptions, beginReview } from './review.js';
import { openFolds, candLabel, foldHtml, factsOf, render } from './review-place.js';
import { reorder } from './review-bulk.js';
import { gathered, gatherPlaces, lookupLang, langProblem, showLangProblem, commitToken } from './lookup.js';
import { token, whgLookup, mayLookUp, needsLine, focusToken, reviewWork, lookupOf, scrub, lookupSay, lookupFailed, lookupState, refusedAt } from './lookup-service.js';
import { lastQuery, gazetteerHtml } from './lookup-place.js';
import { label } from '../lib/press.js';

// Krisis: region review (Methodos #28, stages 3 and 4). The regions a table's places lie in (Hermes's
// "within" columns) are looked up level by level from the widest, each within the match of the region
// above (lookup.js runLevel, through the shared WHG lookup and the permissions module, as the
// gazetteer lookup is); then the places within their regions (runPlaces). What is shown is worked out by
// src/krisis/region-page.js from the work object, which every decision changes at once. A change to a
// settled region that would clear what lies below it is asked on the page first, and can be undone.
let regionChange = null, regionCleared = null, regionStatus = null;
const regionShown = new Map();   // how many regions of each level are shown
const REGION_PAGE_SIZE = 25;
const whgService = () => ({ service: serviceOf(WHG_ENDPOINT), whg: true });
export const hasRegions = () => !!review.work && Object.keys(review.work.regions || {}).length > 0;
// The levels by the names of the table's columns; in a scholar-facing workflow still by them once the places made from the table are the file chosen.
let namesHeld = null;
export const regionNames = () => { if (table.columns) namesHeld = table.columns.levels; return levelNames((table.columns || !isPlain() ? table.columns?.levels : namesHeld) || {}); };
const freshPlaces = () => (gathered && gathered.files === files ? gathered.places : null);
const batchSize = () => whgLookup().batchSize ?? 25;
function regionSay(text, warn = false) { regionStatus = text ? { text, warn } : null; }

/** The lookup panel's offer of a region review, once the dataset is read and gives regions. */
export function showRegionOffer(g) {
  const box = $('regions-offer'), n = g?.regions?.length || 0;
  // (In a scholar-facing workflow the regions have a step of their own, and are offered there alone.)
  box.hidden = !n || (hasRegions() && !$('review').hidden) || (isPlain() && workflowStep?.op !== 'lookup.levels');
  methodos?.onePrimary?.();
  if (box.hidden) return;
  const levels = new Set(g.regions.map((r) => r.level)).size;
  const names = regionNames();
  $('regions-offer-text').textContent = isPlain() ? regionOffer(n, [...new Set(g.regions.map((r) => r.level))].sort((a, b) => a - b).map((l) => levelLabel(l, names))) : RP.offer(n, levels);
  const byLevel = [...new Set(g.regions.map((r) => r.level))].sort((a, b) => a - b);
  label($('regions-start'), isPlain() ? lookUpRegions(g.regions.filter((r) => r.level === byLevel[0]).length, levels > 1 ? levelLabel(byLevel[0], names) : '') : RP.start);
  $('regions-start').hidden = !$('lookup-allow-card').hidden;
  // At a workflow's regions step this is the one thing to press: the primary button, brought into view once as the step is come to.
  const here = workflowStep?.op === 'lookup.levels' ? workflowStep.id : null;
  $('regions-start').classList.toggle('primary', !!here);
  if (here && !isPlain() && regionOfferShown !== here) box.scrollIntoView({ behavior: reduceMotion() ? 'auto' : 'smooth', block: 'center' });
  regionOfferShown = here;
}
let regionOfferShown = null;   // the regions step the offer was last brought into view for
/** Begin the region review: the dataset's regions into the review on screen, or into a new one. */
async function startRegions() {
  if (page.busy || page.looking) return;
  // Asked twice: a reading already under way (begun with other columns or another base address) is
  // awaited first, and the second call reads again only if what it was read with has changed since.
  await gatherPlaces();
  const g = await gatherPlaces();
  if (!g?.regions?.length) return lookupSay(g?.subjects ? RP.noRegions : readable(input) ? LW.placesNotRead : LW.noDataset, true);
  const existing = reviewWork();
  const w = existing || newWork(g.subjects, { reviewer: reviewer() });
  seedRegions(w, g);
  review.regionLevel = firstOpen(w); regionChange = null; regionCleared = null; regionSay('');
  if (existing) render(false);
  else beginReview(w, `${(files[0]?.name || 'review').replace(/\.gz$/i, '').replace(/\.[^.]+$/, '')}.krisis.json`, { focus: false });
  $('regions-offer').hidden = true;
  methodos.holdReview?.(reviewKey(w));   // so that a reload opens it again, with what is decided in it
  methodos.reviewChanged?.();
  $('regions-h').focus();
}

/** The region review, drawn again from the work object: the navigator, the level chosen (or the places), the confirmation and the status line. */
export function drawRegions() {
  const box = $('regions');
  if (!hasRegions()) { box.hidden = true; state.regions = null; return; }
  box.hidden = false;
  const plain = isPlain(), levels = levelsOf(review.work), several = levels.length > 1;
  // (In a scholar-facing workflow the regions are drawn at their own step alone: the places' lookup and their review need no panel of them.)
  box.classList.toggle('off-step', plain && workflowStep?.op !== 'lookup.levels');
  $('regions-h').textContent = RP.heading; $('regions-how').textContent = plain && !several ? ONE_LEVEL : RP.how;
  $('region-identity-label').textContent = RP.identityLabel;
  $('region-certainty-label').textContent = RP.certaintyLabel;
  const names = regionNames(), nav = levelNavigator(review.work, names).filter((n) => !plain || n.level !== 'places');
  if (review.regionLevel === null || !nav.some((n) => n.level === review.regionLevel)) review.regionLevel = firstOpen(review.work);
  if (plain && review.regionLevel === 'places') review.regionLevel = levels.at(-1);
  const navBox = $('regions-nav');
  navBox.hidden = plain && !several;
  navBox.setAttribute('aria-label', RP.nav.label);
  navBox.innerHTML = nav.map((n) => `<button type="button" class="region-level" data-rlevel="${n.level}" aria-pressed="${n.level === review.regionLevel}">${escapeHtml(n.text)}</button>`).join('<span class="sep" aria-hidden="true">·</span>');
  const svc = whgService(), may = mayLookUp(svc);
  needsLine($('regions-permission'), svc);
  const cf = $('regions-confirm');
  cf.hidden = !regionChange;
  cf.innerHTML = regionChange ? `<p>${escapeHtml(RP.confirm(regionChange.counts.decisions, regionChange.counts.candidates, nameOf(review.work, regionChange.key)))}</p>`
    + `<button type="button" class="primary" data-rconfirm="yes">${escapeHtml(RP.confirmYes)}</button> <button type="button" data-rconfirm="no">${escapeHtml(RP.confirmNo)}</button>` : '';
  const st = $('regions-status');
  st.innerHTML = regionStatus ? `<span${regionStatus.warn ? ' class="warn"' : ''}>${escapeHtml(regionStatus.text)}</span>` + (regionCleared ? ` <button type="button" data-rundo="1">${escapeHtml(RP.undo)}</button>` : '') : '';
  label($('regions-stop'), RP.stop); $('regions-stop').hidden = !page.looking;
  $('regions-level').innerHTML = review.regionLevel === 'places' ? placesLevelHtml(may) : levelHtml(review.regionLevel, names, may);
  regionsLead(names, may);
  state.regions = { level: review.regionLevel, nav: nav.map((n) => n.text), confirm: regionChange ? cf.querySelector('p').textContent : null, status: regionStatus?.text ?? null, undo: !!regionCleared };
}
/**
 * In a scholar-facing workflow, under the step's title: the one button (this level's regions looked up, or the places inside
 * them), and while regions are open, how many, by name, and what to do; and at the foot of a level that is done, kept in the
 * window while the list is, that it is done and the way on.
 */
function regionsLead(names, may) {
  const go = $('regions-go'), open = $('regions-open'), foot = $('regions-foot'), op = workflowStep?.op, here = isPlain() && !!LOOKUP_STEPS[op] && !$('review').hidden;
  const levels = levelsOf(review.work), at = firstOpen(review.work), called = (l) => (levels.length > 1 ? levelLabel(l, names) : '');
  const ready = !here || !may || page.looking ? [] : op === 'lookup' ? placesToLook(review.work, { places: freshPlaces() }) : at === 'places' ? [] : selectLevel(review.work, at).map((n) => n.key);
  go.hidden = !ready.length; go.disabled = !!page.busy;
  label(go, !ready.length ? '' : op === 'lookup' ? lookUpButton(ready.length, LW.whg) : lookUpRegions(ready.length, called(at)));
  const left = here && op === 'lookup.levels' && !page.looking ? regionNodes(review.work).filter((n) => n.state === 'review') : [];
  open.hidden = !left.length;
  if (left.length) {
    const w = regionsOpen(left.length, left[0].level === levels[0] ? 1 : 2);
    open.innerHTML = `${escapeHtml(w.head)} ${left.slice(0, 6).map((n) => `<button type="button" class="link" data-ropen="${escapeHtml(n.key)}">${escapeHtml(n.names[0])}</button>`).join(', ')}${left.length > 6 ? ` ${escapeHtml(CARD.andMore(left.length - 6))}` : ''}. ${escapeHtml(w.tail)}`;
  } else open.replaceChildren();
  // The level just finished: the last, or the one above the level still to be looked up.
  // (While it is looked up, or where it cannot be, there is no way on to offer.)
  const done = !here || page.looking || op !== 'lookup.levels' || left.length || (at !== 'places' && !ready.length) ? null : at === 'places' ? levels.at(-1) : levels[levels.indexOf(at) - 1] ?? null;
  foot.hidden = done === null;
  foot.innerHTML = done === null ? '' : `<p role="status">${escapeHtml(regionsDecided(at === 'places' ? Object.keys(review.work.regions).length : levelRegions(review.work, done).length, at === 'places' ? '' : called(done)))}</p><button type="button" data-rfoot="1"${off()}>${escapeHtml(at === 'places' ? doneWords(op) : go.textContent)}</button>`;
  methodos?.onePrimary?.();
}
const regionsLeadOn = () => {
  if (page.busy || page.looking || !review.work) return;
  if (workflowStep?.op === 'lookup') return regionRun('places');
  const at = firstOpen(review.work);
  if (at === 'places') return $('methodos-done').click();
  review.regionLevel = at;
  return regionRun('level', { level: at });
};
const off = () => (page.busy || page.looking ? ' disabled' : '');
const costed = (text, keys, opts = {}) => { const c = costOf(review.work, keys, { batchSize: batchSize(), ...opts }); return RP.cost(text, c, c.fetches); };
function relaxButtons(keys, scope) {
  return relaxOptions(review.work, keys).map((o) => `<button type="button" data-rrelax="${o.relax}" data-rscope="${scope}"${off()}>${escapeHtml(costed(o.text, keys, { relax: o.relax }))}</button>`).join(' ');
}
function levelHtml(level, names, may) {
  const name = levelLabel(level, names), nodes = levelRegions(review.work, level), ready = selectLevel(review.work, level).map((n) => n.key), unsettled = unsettledOf(review.work, level);
  const plain = isPlain();
  let out = plain && levelsOf(review.work).length < 2 ? '' : `<h4 class="region-level-name">${escapeHtml(name)}</h4>`;
  if (may) {
    out += plain ? '' : ready.length ? `<p><button type="button" class="primary" data-rgo="level"${off()}>${escapeHtml(costed(RP.lookLevel(name, ready.length), ready))}</button></p>` : `<p class="note">${escapeHtml(RP.noneReady(name))}</p>`;
    const relax = unsettled.length ? relaxButtons(unsettled, 'level') : '';
    if (relax) out += `<div class="region-relax"><p>${escapeHtml(RP.relaxLevel(name, unsettled.length))}</p>${relax}</div>`;
  }
  const shown = regionShown.get(level) || REGION_PAGE_SIZE;
  out += nodes.slice(0, shown).map((n) => regionHtml(n, may)).join('');
  if (nodes.length > shown) out += `<p><button type="button" data-rmore="1">${escapeHtml(RP.more(Math.min(REGION_PAGE_SIZE, nodes.length - shown)))}</button></p>`;
  return out;
}
/** Whether a region is of the widest level and was looked for as such, with nothing to keep it to. */
const topAsIs = (key) => { const { c } = shownConstraint(review.work, key); return !chainOf(review.work, key) && !(c.kinds || []).length && !c.relaxed; };
/** The answers for one suggestion of a region; where another is chosen already, a scholar-facing workflow offers to use both. */
function regionActs(c, d, cands) {
  const id = escapeHtml(c.id), btn = (act, text) => `<button type="button" data-ract="${act}" data-rcand="${id}" aria-pressed="${d?.kind === act}"${off()}>${escapeHtml(text)}</button>`;
  return `<div class="acts">${btn('match', RP.buttons.match)}${isPlain() && !d && cands.some((x) => x.decision?.kind === 'match') ? `<button type="button" class="link" data-ract="both" data-rcand="${id}"${off()}>${escapeHtml(USE_BOTH)}</button>` : ''}${btn('not-this', RP.buttons.notThis)}${d ? `<button type="button" data-ract="undo" data-rcand="${id}"${off()}>${escapeHtml(RP.buttons.undo)}</button>` : ''}</div>`;
}
function regionHtml(n, may) {
  const key = n.key, k = escapeHtml(key), cands = candidatesOf(review.work, key), st = n.state, settled = st === 'settled', plain = isPlain();
  const hid = regionDomId(key);
  let out = `<article class="region region-${st}" data-rkey="${k}" tabindex="-1" aria-labelledby="${hid}"><h5 id="${hid}">${escapeHtml(n.names[0])}</h5>`
    + (plain ? `<p class="region-where">${escapeHtml([chainOf(review.work, key), RP.places(n.count), st === 'locked' || st === 'ready' ? RP.states[st] : ''].filter(Boolean).join(' · '))}</p>`
      : `<p class="region-where">${escapeHtml(chainOf(review.work, key))} · ${escapeHtml(RP.places(n.count))} · <span class="region-state">${escapeHtml(RP.states[st])}</span></p>`);
  if (st === 'locked') return out + '</article>';
  // (A region of the widest level is looked for everywhere, as anybody expects: not said in plain words, unless it was asked more widely.)
  if (!plain || !topAsIs(key)) out += `<p class="region-constraint">${escapeHtml(constraintLine(review.work, key))}</p>`;
  out += notesOf(review.work, key).map((x) => `<p class="region-note${x.kind === 'union' ? '' : ' warn'}" data-note="${x.kind}">${escapeHtml(x.text)}</p>`).join('');
  if (settled && review.work.regions[key].outcome === 'no-match') out += `<p class="region-none">${escapeHtml(RP.settledNone)}</p><button type="button" data-ract="reopen"${off()}>${escapeHtml(RP.buttons.reopen)}</button>`;
  if (cands.length) {
    out += `<p>${escapeHtml(RP.candidates(cands.length))}</p><ol class="candidates">` + cands.map((c) => {
      const o = c.other || {}, d = c.decision, id = escapeHtml(c.id);
      if (plain) {
        return `<li class="candidate${d ? ' decided' : ''}" data-id="${id}"><h6>${escapeHtml(o.label || c.candidate_candidate)}</h6>${factsOf(c) ? `<p class="facts">${escapeHtml(factsOf(c))}</p>` : ''}`
          + (c.far ? `<p class="far">${escapeHtml(LW.far(lookupOf(c.lookup)?.parameters?.maxDistanceKm ?? 50))}</p>` : '') + (d ? `<p class="decision">${escapeHtml(RP.decided[d.kind] || W.decision(d))}</p>` : '') + regionActs(c, d, cands)
          + foldHtml(`region:${c.id}`, CARD.details, (W.names(o.label, o.names) ? `<p>${escapeHtml(W.names(o.label, o.names))}</p>` : '') + (c.lookup ? gazetteerHtml(c, { far: false }) : '') + `<p class="iri">${escapeHtml(c.candidate_candidate)}</p>`) + '</li>';
      }
      return `<li class="candidate${d ? ' decided' : ''}" data-id="${id}"><h6>${escapeHtml(o.label || c.candidate_candidate)}</h6>`
        + (W.names(o.label, o.names) ? `<p>${escapeHtml(W.names(o.label, o.names))}</p>` : '')
        + (c.lookup ? gazetteerHtml(c) : '') + `<p class="iri">${escapeHtml(c.candidate_candidate)}</p>`
        + `<p class="decision">${escapeHtml(d ? RP.decided[d.kind] || W.decision(d) : W.decision(d))}</p>`
        + regionActs(c, d, cands) + '</li>';
    }).join('') + '</ol>';
  } else if (lastQueryOf(review.work, key)?.state === 'answered' && !lastQueryOf(review.work, key).stale) out += `<p>${escapeHtml(RP.candidates(0))}</p>`;
  if (!settled) out += `<div class="acts"><button type="button" data-ract="none"${off()}>${escapeHtml(RP.buttons.none)}</button>${plain ? '' : ` <button type="button" data-ract="skip">${escapeHtml(RP.buttons.skip)}</button>`}</div>`;
  if (may && (st === 'ready' || st === 'review')) {
    if (st === 'ready') out += `<p><button type="button" data-rgo="one"${off()}>${escapeHtml(costed(RP.lookOne, [key]))}</button></p>`;
    const relax = relaxButtons([key], 'one');
    if (relax) out += `<div class="region-relax"><p>${escapeHtml(RP.relaxOne)}</p>${relax}</div>`;
  }
  return out + '</article>';
}
function placesLevelHtml(may) {
  const places = freshPlaces(), ready = placesToLook(review.work, { places }), locked = lockedPlaces(review.work), names = regionNames();
  let out = `<h4 class="region-level-name">${escapeHtml(RP.placesHeading)}</h4><p class="note">${escapeHtml(RP.placesHow)}</p>`;
  if (may) out += ready.length ? `<p><button type="button" class="primary" data-rgo="places"${off()}>${escapeHtml(costed(RP.lookPlaces(ready.length), ready, { places }))}</button></p>` : `<p class="note">${escapeHtml(RP.noPlacesReady)}</p>`;
  if (locked.length) {
    out += `<p>${escapeHtml(RP.locked(locked.length))}</p><ul class="region-locked">` + locked.slice(0, 20).map((p) => `<li data-place="${escapeHtml(p.iri)}">${escapeHtml(p.label)}: `
      + `${escapeHtml(RP.lockedReason(nameOf(review.work, p.region), levelLabel(review.work.regions[p.region].level, names)))}`
      + (may ? ` <button type="button" data-runc="${escapeHtml(p.iri)}"${off()}>${escapeHtml(RP.unconstrained)}</button>` : '') + '</li>').join('') + '</ul>'
      + (locked.length > 20 ? `<p>${escapeHtml(RP.andMore(locked.length - 20))}</p>` : '')
      + (may ? `<p><button type="button" data-runc-all="1"${off()}>${escapeHtml(costed(RP.unconstrainedAll(locked.length), locked.map((p) => p.iri), { unconstrained: true, places }))}</button></p>` : '');
  }
  return out;
}
/** On the review screen of places: where the place lies, what it was looked up within, and the notes that go with it. */
export function placeRegionHtml(iri, place) {
  if (isPlain()) {
    // Searched for since by its names alone (one place, or those with no suggestion): the regions had no part in that, and nor has what follows of them.
    const q = lastQuery(iri)?.q;
    if (q?.state === 'answered' && !q.constraint && (hasRegions() || q.sent?.length > 1)) return `<p class="region-constraint">${escapeHtml(CARD.everywhere([...new Set(q.sent)], !!q.scoped?.length))}</p>`;
  }
  if (!hasRegions() || typeof place.within !== 'string') return '';
  return (isPlain() && place.given?.some(([k]) => k === 'within') ? '' : `<p class="region-where">${escapeHtml(RP.placeWithin(placeChain(review.work, iri)))}</p>`)   // (said already by the row's own "In")
    + (lastQueryOf(review.work, iri) ? `<p class="region-constraint">${escapeHtml(constraintLine(review.work, iri))}</p>` + notesOf(review.work, iri).map((x) => `<p class="region-note warn" data-note="${x.kind}">${escapeHtml(x.text)}</p>`).join('') : '');
}
/** A region's card brought into the list (however long it is) and into view. */
function showRegion(key) {
  const i = levelRegions(review.work, review.work.regions[key].level).findIndex((n) => n.key === key), shown = regionShown.get(review.regionLevel) || REGION_PAGE_SIZE;
  if (i >= shown) { regionShown.set(review.regionLevel, Math.ceil((i + 1) / REGION_PAGE_SIZE) * REGION_PAGE_SIZE); drawRegions(); }
  focusRegion(key);
}
function focusRegion(key) { $('regions-level').querySelector(`[data-rkey="${CSS.escape(key)}"]`)?.focus({ preventScroll: false }); }

/**
 * Change a region's review: `act(work)` decides (decideRegion) or settles it (settleRegion) and gives
 * the snapshot of what it cleared. Tried on a copy first: a change that would clear decisions or
 * candidates below is asked on the page, never with window.confirm.
 */
function changeRegion(key, act, said = '') {
  regionChange = null;
  let counts;
  try { counts = wouldClear(review.work, act); } catch (e) { regionSay(e.message, true); return drawRegions(); }
  if (counts) { regionChange = { key, act, counts, said }; drawRegions(); $('regions-confirm').querySelector('[data-rconfirm="no"]')?.focus(); return; }
  commitRegion(key, act, said);
}
function commitRegion(key, act, said = '') {
  const prior = priorOf(review.work, key), snap = act(review.work);
  review.unsaved++;
  if (snap && (snap.counts.decisions || snap.counts.candidates)) { regionCleared = { key, snapshot: snap, prior }; regionSay([said, RP.cleared(snap.counts.decisions, snap.counts.candidates, nameOf(review.work, key))].filter(Boolean).join(' ')); }
  else if (said) { regionCleared = { key, snapshot: null, prior }; regionSay(said); }
  else { regionCleared = null; regionSay(''); }
  render(false); focusRegion(key);
}
/** Undo: what the change cleared (invalidate's snapshot, regions.js undo), and the change itself. */
function undoRegionChange() {
  const c = regionCleared; if (!c) return;
  if (c.snapshot) undoRegion(review.work, c.snapshot);
  restorePrior(review.work, c.key, c.prior);
  regionCleared = null; review.unsaved++;
  regionSay(RP.undone(nameOf(review.work, c.key)));
  render(false); focusRegion(c.key);
}

/**
 * Look up a level's regions (runLevel) or the places within (runPlaces), as the command line's lookup
 * --levels does, with the same options: WHG's shared lookup, which the permissions module gates and
 * which has the token; the request size its own.
 */
async function regionRun(kind, { level, relax, only, unconstrained = false } = {}) {
  if (page.looking || page.busy || !review.work) return;
  if ($('whg-token').value.trim()) commitToken();
  const svc = whgService();
  // A dataset's language that is not a code: nothing is sent until it is put right (as lookUp, through lookupService).
  const badLang = langProblem();
  if (badLang) { showLangProblem(); $('lookup').open = true; lookupSay(badLang, true); regionSay(badLang); $('lookup-lang').focus(); return; }
  // Methodos: looking up every place within its settled regions is the lookup step's run (one place's, or one unconstrained, is not).
  const whole = kind === 'places' && !only && !unconstrained;
  if (!mayLookUp(svc)) {
    // As the plain lookup: a workflow at its lookup waits for the permission, and says so.
    if (whole) { methodos.began({ op: 'lookup', files }); methodos.ended({ op: 'lookup', waiting: 'the gazetteer to be allowed in the Permissions panel; then look the places up again.' }); }
    drawRegions(); $('regions-permission').querySelector('button')?.focus(); return;
  }
  if (!token.get()) { lookupSay(LW.needToken, true); focusToken(); return; }
  const g = kind === 'places' ? (await gatherPlaces(), await gatherPlaces()) : null;   // twice: as startRegions
  const w = review.work, service = LW.whg;
  page.looking = new AbortController();
  if (whole) methodos.began({ op: 'lookup', files });
  regionCleared = null; regionChange = null;
  buttons(true); $('lookup-stop').hidden = false;
  regionSay(LW.sending(service)); lookupSay(LW.sending(service));
  lookupState({ running: true, done: 0, total: null, stopped: null, summary: null, single: false, regions: kind === 'places' ? 'places' : level });
  drawRegions();
  const how = { lookup: whgLookup(), relax, only, options: { service: svc.service, maxDistanceKm: matchOptions().maxDistanceKm, lang: lookupLang(), scope: scopeUi?.current() ?? null }, reviewer: reviewer(), signal: page.looking.signal,
    onBatch: ({ done, total }) => { regionSay(LW.progress({ done, total }, service)); if (isPlain()) lookupSay(LW.progress({ done, total }, service)); lookupState({ done, total }); if (review.work === w) render(false); } };
  let result = null, fault = false;
  try { result = kind === 'places' ? await runPlaces(w, { ...how, places: g?.places ?? null, unconstrained }) : await runLevel(w, level, how); }
  catch (e) { fault = true; console.error('Krisis region lookup:', scrub(e?.stack || e?.message || e)); }
  finally { page.looking = null; $('lookup-stop').hidden = true; buttons(page.busy); }
  review.unsaved++;
  const stopped = fault ? { kind: 'fault', message: null } : result.stopped;
  const said = [];
  if (result && !result.record) said.push(REGION_WORDS.nothingReady);
  else if (result) { const sum = LOOKUP_WORDS.summary(result.record.counts, svc.service.title); if (isPlain() && kind === 'level') said.push(regionsLooked(result.looked.length)); else said.push(REGION_WORDS.ran(kind === 'places' ? 'places' : level, result.looked.length, result.record.counts.failedClosed || 0), sum.problems); }
  const failed = stopped && isPlain() ? LOOKUP_WORDS.failure(stopped, result?.record?.counts, service, refusedAt(stopped)) : null;
  if (failed) said.splice(0, said.length, failed.head, failed.rest);
  else if (stopped) said.push(LOOKUP_WORDS.stopped(stopped), LW.kept);
  regionSay(said.join(' '), !!stopped);
  if (failed) lookupFailed(failed); else lookupSay(isPlain() ? '' : said.join(' '), !!stopped);   // (in a scholar-facing workflow what was found is said in the panel, once)
  if (whole) {
    const made = new File([serialiseWork(w)], workName, { type: 'application/json' });
    if (!stopped) methodos.ended({ op: 'lookup', work: made, report: { errors: 0, items: [] } });
    else if (stopped.kind === 'stopped') methodos.ended({ op: 'lookup', cancelled: true, partial: made });
    else if (stopped.kind === 'permission') methodos.ended({ op: 'lookup', waiting: 'the gazetteer to be allowed in the Permissions panel; then look the places up again.' });
    else methodos.ended({ op: 'lookup', error: failed?.head || LOOKUP_WORDS.stopped(stopped), partial: made });
  }
  lookupState({ running: false, stopped: stopped?.kind || null, summary: said.join(' '), counts: result?.record?.counts || null, looked: result?.looked || [] });
  if (review.work === w) { reorder(); render(false); }
  if (stopped?.kind === 'auth') focusToken();
  else if (only?.length === 1 && kind !== 'places') focusRegion(only[0]);
  else if (isPlain() && kind === 'level' && !stopped) { const first = $('regions-level').querySelector('.region-review'); (first || $('regions-h')).focus({ preventScroll: !first }); }
}
/** The list beside "This one means", in the words of the page as it now is (the tools' own, or plain ones), what is chosen kept. */
export function regionIdentityWords() { const sel = $('region-identity'), was = sel.value; sel.innerHTML = ['closeMatch', 'exactMatch'].map((t) => `<option value="${t}">${escapeHtml(RP.identity[t])}</option>`).join(''); if (was) sel.value = was; }
export function wireRegions() {
  // In a scholar-facing workflow the one press begins them and looks the widest up.
  $('regions-start').onclick = async () => {
    if (isPlain() && !review.work && !page.busy && !page.looking) { await methodos.openEarlier(); if (hasRegions()) return; }   // (the review kept is being opened again, or was not yet: it is not begun anew over what was decided)
    await startRegions(); if (isPlain() && workflowStep?.op === 'lookup.levels' && hasRegions() && firstOpen(review.work) !== 'places') regionsLeadOn();
  };
  $('regions-go').onclick = regionsLeadOn;
  $('regions-open').addEventListener('click', (e) => { const k = e.target.closest('[data-ropen]')?.dataset.ropen; if (!k || !review.work?.regions[k]) return; if (review.work.regions[k].level !== review.regionLevel) { review.regionLevel = review.work.regions[k].level; drawRegions(); } showRegion(k); });
  $('regions-stop').onclick = () => page.looking?.abort();
  $('regions').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b || b.disabled) return;
    const d = b.dataset;
    if (d.rlevel !== undefined) { review.regionLevel = d.rlevel === 'places' ? 'places' : Number(d.rlevel); regionChange = null; drawRegions(); $('regions-level').querySelector('[data-rkey], button')?.focus(); return; }
    if (d.rconfirm) { const ch = regionChange; regionChange = null; if (!ch) return; if (d.rconfirm === 'yes') commitRegion(ch.key, ch.act, ch.said); else { drawRegions(); focusRegion(ch.key); } return; }
    if (d.rfoot) { $('workflow-title').focus({ preventScroll: true }); return regionsLeadOn(); }   // (from the step's title, so that the next step is shown from its own)
    if (d.rundo) return undoRegionChange();
    if (d.rmore) { regionShown.set(review.regionLevel, (regionShown.get(review.regionLevel) || REGION_PAGE_SIZE) + REGION_PAGE_SIZE); return drawRegions(); }
    if (page.busy || page.looking || !review.work) return;
    const art = b.closest('[data-rkey]'), key = art?.dataset.rkey;
    if (d.rgo === 'level') return regionRun('level', { level: review.regionLevel });
    if (d.rgo === 'one') return regionRun('level', { level: review.regionLevel, only: [key] });
    if (d.rrelax) return regionRun('level', { level: review.regionLevel, relax: d.rrelax, only: d.rscope === 'level' ? unsettledOf(review.work, review.regionLevel) : [key] });
    if (d.rgo === 'places') return regionRun('places');
    if (d.runc) return regionRun('places', { unconstrained: true, only: [d.runc] });
    if (d.runcAll) return regionRun('places', { unconstrained: true, only: lockedPlaces(review.work).map((p) => p.iri) });
    if (d.ract === 'skip') {
      const arts = [...$('regions-level').querySelectorAll('article.region:not(.region-settled):not(.region-locked)')];
      (arts[arts.indexOf(art) + 1] || arts[0])?.focus();
      return;
    }
    if (d.rcand && isPlain() && ['match', 'both'].includes(d.ract)) {
      const how = regionMatchOptions({ identityType: $('region-identity').value, certainty: $('region-certainty').value });
      // Of records kept together ("Use both"), the one pressed alone is used from now on: said, with the way back, as nothing else on the page would say it.
      const kept = matchesOf(review.work, key), others = d.ract === 'match' && kept.length > 1 ? kept.filter((c) => c.id !== d.rcand).map(candLabel) : [];
      changeRegion(key, (w) => chooseRegion(w, d.rcand, how, { both: d.ract === 'both' }), others.length ? RP.onlyThis(candLabel(review.work.candidates.find((c) => c.id === d.rcand)), others, nameOf(review.work, key)) : '');
      return;
    }
    if (d.rcand) {
      const kind = d.ract === 'undo' ? null : d.ract, how = regionMatchOptions({ identityType: $('region-identity').value, certainty: $('region-certainty').value });
      return changeRegion(key, (w) => decideRegion(w, d.rcand, kind, kind === 'match' ? how : {}).snapshot);
    }
    if (d.ract === 'none') {
      if (matchesOf(review.work, key).length) { regionSay(RP.noneButMatched, true); return drawRegions(); }
      return changeRegion(key, (w) => settleRegion(w, key, 'no-match'));
    }
    if (d.ract === 'reopen') return changeRegion(key, (w) => settleRegion(w, key, null));
  });
  $('regions').addEventListener('toggle', (e) => { const k = e.target.dataset?.fold; if (k) openFolds[e.target.open ? 'add' : 'delete'](k); }, true);
  $('regions').addEventListener('keydown', (e) => { if (e.key === 'Escape' && regionChange) { const k = regionChange.key; regionChange = null; drawRegions(); focusRegion(k); } });
  regionIdentityWords();
  { const sel = $('region-certainty'); sel.innerHTML = certaintyChoices().map((c) => `<option value="${c.value}"${c.value === CERTAINTY_DEFAULT ? ' selected' : ''}>${escapeHtml(c.text)}</option>`).join(''); }
}
