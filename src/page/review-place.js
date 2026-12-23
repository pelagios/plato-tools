// Krisis: one place of the match review as it is drawn: its own row, its suggestions, the map, and what is typed kept over a redraw.
import { review as OWN_REVIEW } from '../engine/words.js';
import { REVIEW_SAID as W, GUARD_SAID as GW, ROW_SAID as RW, LOOKUP_SAID as LW, CARD, givenLabel } from '../engine/plain-review.js';
import { candidatesOf, reviewProgress, kindOfCandidate, acceptedFor } from '../engine/krisis/work.js';
import { STAND_IN_BASE } from '../engine/agora/address.js';
import { guardOf } from '../engine/krisis/guards.js';
import { keepNotes, restoreNotes } from '../lib/typed-notes.js';
import { countryCheck } from '../engine/krisis/lookup.js';
import { namedApart, sameSpot } from '../krisis/map-fit.js';
import { isEmptyScope } from '../engine/krisis/scope.js';
import { candidateTypes } from '../engine/krisis/kinds.js';
import { DECISION_HINT, plainCites } from '../engine/plain.js';
import { $, state, page, review, escapeHtml, isPlain } from './shared.js';
import { scopeUi, methodos, workflowStep } from './methodos-host.js';
import { tally, goTo, step, goOnLabel, finishWords, foldHow, mapWanted } from './review.js';
import { progressChanged } from './review-kept.js';
import { guardedPlan, drawBulk, guardHtml, refCheckHtml, rowStateHtml } from './review-bulk.js';
import { gathered, lookupService, lookupOptions, planFor, lookUp } from './lookup.js';
import { mayLookUp, hasLookups, lookupOf } from './lookup-service.js';
import { wikidata } from './wikidata.js';
import { lookupPlaceHtml, drawPermission, groupedHtml, kindName, gazetteerHtml, citedSources } from './lookup-place.js';
import { drawRegions, placeRegionHtml } from './regions.js';

export let drawnAt = null;   // the workflow's step at which the review was last drawn
// ---- The review in a scholar-facing workflow (Map your data): each place headed by what its own row says, its suggestions
// numbered on a small map, two answers for each, and the rest of what is known under Details ------------------------
export const openFolds = new Set();                // the Details open, by suggestion ('place:…' for a place's own), kept open when the review is drawn again
export const candLabel = (c) => c?.other?.label || review.work.places[c?.candidate_candidate]?.label || c?.candidate_candidate || '';
const countryNames = (() => { let d = null; try { d = new Intl.DisplayNames(['en-GB'], { type: 'region' }); } catch { /* the codes alone */ } return (codes) => (codes || []).map((c) => { try { return d?.of(c) || c; } catch { return c; } }); })();
/** What a place is called besides its name: its row in the table (a working id made of it), or its own id; null for an address of its own. */
export function placeId(iri) {
  if (!iri.startsWith(STAND_IN_BASE)) return null;
  let id = iri.slice(STAND_IN_BASE.length).replace(/^.*\//, '');
  try { id = decodeURIComponent(id); } catch { /* as it stands */ }
  const row = /^row-(\d+)$/.exec(id), at = review.work.places[iri]?.given?.find(([k]) => k === 'row')?.[1];
  return row ? (at ? CARD.sheetRow(at) : CARD.row(Number(row[1]))) : id ? CARD.id(id) : null;
}
const givenHtml = (place) => (place.given?.some(([k]) => k !== 'row') ? `<dl class="given">${place.given.filter(([k]) => k !== 'row').map(([k, v]) => `<div><dt>${escapeHtml(givenLabel(k))}</dt><dd>${escapeHtml(v)}</dd></div>`).join('')}</dl>` : '');
export const foldHtml = (key, summary, body, open = false) => `<details class="review-more" data-fold="${escapeHtml(key)}"${open || openFolds.has(key) ? ' open' : ''}><summary>${escapeHtml(summary)}</summary>${body}</details>`;
const noteForm = (c) => `<form class="note" data-id="${escapeHtml(c.id)}"><label>${escapeHtml(RW.noteLabel)} <input type="text" name="note" value="${escapeHtml(c.note || '')}" autocomplete="off"></label>`
  + `<button type="submit">${escapeHtml(RW.noteSave)}</button></form>`;
const flagButton = (c) => `<button type="button" data-act="flag" data-id="${escapeHtml(c.id)}" aria-pressed="${!!c.flagged}">${escapeHtml(c.flagged ? RW.flagged : RW.flag)}</button>`;
const basisForm = (c, d) => (review.basisFor === c.id ? `<form class="basis" data-id="${escapeHtml(c.id)}"><label for="basis-input">${escapeHtml(W.basisLabel)}</label>`
  + `<input id="basis-input" type="text" value="${escapeHtml(d?.basis || '')}" autocomplete="off">`
  + `<button type="submit" class="primary">Record as different places</button><button type="button" data-act="cancel-basis">Cancel</button>`
  + `<p class="warn" id="basis-warn" hidden>${escapeHtml(W.basisNeeded)}</p></form>` : '');
/** What tells a suggestion from the others: its country, its kind, what WHG says of it (but for the country again), how far it is from the place's own point. */
/** WHG's description of a suggestion, less the country's code it begins with (the card says the country): '' where there is nothing else. */
const describedAs = (c, most = 140) => { const said = String(c.gazetteer?.description || '').trim().replace(/^Countr(y|ies):\s*[A-Z]{2}(\s*,\s*[A-Z]{2})*\s*(;\s*|$)/, ''); return said.length > most ? `${said.slice(0, most - 1)}…` : said; };
/** What tells a suggestion from another of its name, for the line that says it was chosen: WHG's description, or (`several` there) where it is. */
export const toldBy = (c, several) => { const p = (c.other || review.work.places[c.candidate_candidate])?.point; return describedAs(c, 60) || (several && Array.isArray(p) ? W.point(p) : ''); };
export function factsOf(c) {
  const o = c.other || review.work.places[c.candidate_candidate] || {};
  return [countryNames(o.ccodes).join(', '), candidateTypes(c).map(kindName).filter(Boolean).join(', '), describedAs(c),
    Number.isFinite(c.distance_km) ? CARD.apart(c.distance_km) : ''].filter(Boolean).join(' · ');
}
function plainCandidateHtml(c, i, all) {
  const o = c.other || review.work.places[c.candidate_candidate] || {}, d = c.decision, id = escapeHtml(c.id);
  const btn = (act, text, more = '') => `<button type="button"${more} data-act="${act}" data-id="${id}" aria-pressed="${d?.kind === act}">${escapeHtml(text)}</button>`;
  const country = c.lookup ? countryCheck(review.work.places[c.candidate_source], c) : null, clear = c.lookup && guardOf(c).pass;
  const tie = clear && [...guardedPlan().tied, ...guardedPlan().named].some((t) => t.id === c.id);
  // Two that read the same are told apart by where they are, one from the other.
  const from = namedApart(all.map((x) => ({ name: `${candLabel(x)}|${factsOf(x)}`, at: (x.other || review.work.places[x.candidate_candidate])?.point })))[i];
  const pointOf = (x) => (x.other || review.work.places[x.candidate_candidate])?.point, under = sameSpot(all.map(pointOf))[i];
  const facts = [factsOf(c), under ? CARD.sameSpot(under) : from ? CARD.from(from) : '', c.lookup && !Array.isArray(pointOf(c)) ? CARD.nowhere : ''].filter(Boolean);
  return `<li class="candidate${i === review.current ? ' current' : ''}${d ? ' decided' : ''}" data-id="${id}" tabindex="-1"${i === review.current ? ' aria-current="true"' : ''}>`
    + `<div class="cand-row"><div class="cand-what"><h4><span class="n cand-n">${i + 1}</span>${escapeHtml(o.label || c.candidate_candidate)}</h4>`
    + (facts.length ? `<p class="facts">${escapeHtml(facts.join(' · '))}</p>` : '')
    + (c.far ? `<p class="far">${escapeHtml(LW.far(lookupOf(c.lookup)?.parameters?.maxDistanceKm ?? 50))}</p>` : '')
    + (country?.agrees === false ? `<p class="far">${escapeHtml(CARD.elsewhere(country))}</p>` : '')
    + (clear && !tie && !d ? `<p class="badge good">${escapeHtml(CARD.clear)}</p>` : '')
    + (d ? `<p class="decision">${escapeHtml(W.decision(d))}</p>` : '') + '</div>'
    + `<div class="acts">${btn('match', CARD.same, d ? '' : ' class="primary"')}${btn('not-this', CARD.not)}`
    + (d ? `<button type="button" data-act="undo" data-id="${id}">${escapeHtml(CARD.undo)}</button>` : '') + '</div></div>'
    + basisForm(c, d)
    + foldHtml(c.id, CARD.details, (W.names(o.label, o.names) ? `<p>${escapeHtml(W.names(o.label, o.names))}</p>` : '')
      + `<p>${escapeHtml(OWN_REVIEW.facts(c))}; ${escapeHtml(W.point(o.point))}</p>`
      + (c.lookup ? gazetteerHtml(c, { far: false }) + guardHtml(c, { tie: false }) : otherHtml(c))
      + `<p class="iri">${escapeHtml(c.candidate_candidate)}</p>`
      + `<div class="acts">${btn('distinct', CARD.distinct)}${flagButton(c)}</div><p class="acts-hint">${escapeHtml(DECISION_HINT)}</p>` + noteForm(c))
    + '</li>';
}
/** The suggestions of the place with a point, and the place's own, for the map: null when there is nothing to show on one. */
function mapOf(place, cands) {
  const at = (p) => (Array.isArray(p) && p.length === 2 && p.every(Number.isFinite) && Math.abs(p[1]) <= 85 ? p : null);
  const items = cands.map((c, i) => ({ n: i + 1, id: c.id, at: at((c.other || review.work.places[c.candidate_candidate])?.point), label: `${i + 1}: ${candLabel(c)}` })).filter((x) => x.at);
  return items.length ? { own: at(place.point), items } : null;
}
// The map is made when it is first shown, once, and put back into its place at each drawing of the review. It is shown from the
// start in a scholar-facing workflow (whose reader cannot read coordinates in degrees), and when asked for outside one.
let mapMade = null, mapNode = null;
export const mapShown = () => mapWanted ?? isPlain();
const mapHtml = (m) => (m ? `<div class="review-map-box"><button type="button" class="link" data-act="map" aria-expanded="${mapShown()}">${escapeHtml(mapShown() ? CARD.map.hide : CARD.map.show)}</button><div id="review-map-slot"></div></div>` : '');
function drawMap(m) {
  const slot = $('review-map-slot');
  if (!slot || !m || !mapShown()) { state.reviewMap = null; return; }
  if (!mapNode) {
    mapNode = document.createElement('div'); mapNode.className = 'review-map';
    mapNode.innerHTML = '<div class="review-map-canvas" role="group"></div><p class="note" role="status"></p>';
    mapNode.firstChild.setAttribute('aria-label', CARD.map.label);
  }
  const canvas = mapNode.firstChild, said = mapNode.lastChild;
  slot.append(mapNode);
  const pick = (id) => { const i = candidatesOf(review.work, review.order[review.cursor]).findIndex((c) => c.id === id); if (i < 0) return; review.current = i; render(false); $('review-place').querySelector(`li.candidate[data-id="${CSS.escape(id)}"]`)?.focus(); };
  const show = (made) => { if (!mapNode.isConnected) return; const now = mapOf(review.work.places[review.order[review.cursor]] || {}, candidatesOf(review.work, review.order[review.cursor])); if (!now) return; made.show({ ...now, onPick: pick }); said.textContent = CARD.map.key(!!now.own, made.farOf(now)); state.reviewMap = { phase: 'ready', own: now.own, markers: made.markers() }; };
  if (!mapMade) {
    said.textContent = CARD.map.loading; state.reviewMap = { phase: 'loading' };
    mapMade = import('../krisis/review-map.js').then((x) => x.reviewMap(canvas, CARD.map.noWebgl)).then((api) => { window.__review_map = api.map; return { api }; }, (e) => ({ why: e?.message || String(e) }));
  }
  mapMade.then(({ api, why }) => {
    canvas.hidden = !api;
    if (api) return show(api);
    if (why !== CARD.map.noWebgl) mapMade = null;   // not loaded (the connection, say): tried again when the review is next drawn
    said.textContent = CARD.map.failed(why); state.reviewMap = { phase: 'failed', why };
  });
}
/** Whether a whole lookup has been answered and nothing was suggested for any place. */
const nothingFound = () => { const t = tally(); return t.total > 0 && !page.looking && t.none === t.total; };
/** What a search again, with every form of the names, would ask for these places: how many queries (0 while it cannot be said). */
function searchesFor(iris) { try { const svc = lookupService(); return svc.problem ? 0 : planFor(svc, lookupOptions({ places: 'all', only: iris, allNames: true, variants: true }), gathered?.places ?? null).preview.queries; } catch { return 0; } }
const noneOf = () => review.order.filter((iri) => tally().at.get(iri) === 'none');
function drawNone() {
  const box = $('review-none'), t = isPlain() && review.order.length ? tally() : null;
  const again = t && review.searchedAgain, some = t && review.work.lookups?.length && !page.looking && t.none < t.total && (t.none || again);
  box.hidden = !some;
  if (!some) { box.replaceChildren(); return; }
  const none = noneOf(), first = none.slice(0, 6), may = mayLookUp(lookupService()), untried = none.filter((iri) => !triedAgain(iri));
  box.innerHTML = (again ? `${escapeHtml(CARD.foundAgain(again.found.map((iri) => review.work.places[iri]?.label || iri), again.asked))} ` : '');
  if (none.length) box.innerHTML += `${escapeHtml(again ? CARD.stillNone : CARD.someNone)} `
    + first.map((iri) => `<button type="button" class="link" data-to="${escapeHtml(iri)}">“${escapeHtml(review.work.places[iri].label || iri)}”</button>`).join(', ')
    + (none.length > first.length ? ` ${escapeHtml(CARD.andMore(none.length - first.length))}` : '') + '.'
    + (may && untried.length ? ` <button type="button" data-again="none">${escapeHtml(CARD.tryNone(untried.length))}</button>` : '');
}
/** Whether a place has been searched for already by every form of its names. */
const triedAgain = (iri) => (review.work.lookups || []).some((l) => l.parameters?.variants && l.parameters?.allNames && l.queries?.[iri]?.state === 'answered');
function zeroHtml() {
  const n = searchesFor(review.order), scoped = !isEmptyScope(scopeUi?.current()), may = mayLookUp(lookupService());
  return `<div class="review-zero"><h3 id="review-subject">${escapeHtml(CARD.zero(review.order.length))}</h3>${review.searchedAgain ? `<p>${escapeHtml(CARD.foundAgain([], review.searchedAgain.asked))}</p>` : ''}<p>${escapeHtml(CARD.zeroWhy(scoped))}</p><div class="review-foot">`
    + (may && n && !review.order.every(triedAgain) ? `<button type="button" data-again="all">${escapeHtml(CARD.again(n))}</button>` : '')
    + (scoped ? `<button type="button" data-again="scope">${escapeHtml(CARD.scope)}</button>` : '')
    + `<button type="button" class="primary" data-again="without">${escapeHtml(CARD.without)}</button>`
    + `<button type="button" class="link" data-again="browse">${escapeHtml(CARD.oneByOne)}</button></div></div>`;
}
export function wireReviewPlace() {
  $('review').addEventListener('click', (e) => {
    const to = e.target.closest('button[data-to]'), b = e.target.closest('button[data-again]');
    if (to) { const i = review.order.indexOf(to.dataset.to); if (i >= 0) { review.allDone = false; goTo(i); } return; }
    if (!b || page.busy || page.looking) return;
    const what = b.dataset.again;
    if (what === 'none' || what === 'all') lookUp({ only: what === 'all' ? [...review.order] : noneOf().filter((iri) => !triedAgain(iri)), allNames: true, variants: true });
    else if (what === 'scope') scopeUi?.open();
    else if (what === 'without') $('finish').click();
    else if (what === 'browse') { review.browsing = review.work; $('review-filter').value = 'all'; goTo(0); }
  });
  $('review-place').addEventListener('toggle', (e) => { const k = e.target.dataset?.fold; if (k) openFolds[e.target.open ? 'add' : 'delete'](k); }, true);
}
function plainPlaceHtml(iri, place, cands) {
  const id = placeId(iri), open = tally().at.get(iri) === 'open';
  const find = lookupPlaceHtml(iri, place), more = `place:${iri}`;
  const others = tally().open > (open ? 1 : 0), tie = guardedPlan().tied.find((t) => cands.some((c) => c.id === t.id)), named = guardedPlan().named.find((t) => t.place === iri);
  return (review.lastDecision && review.work.places[review.lastDecision.iri] ? `<p class="review-last">${escapeHtml(CARD.last(review.work.places[review.lastDecision.iri].label || review.lastDecision.iri, review.lastDecision.what))} <button type="button" class="link" data-act="undo-last">${escapeHtml(CARD.undo)}</button></p>` : '')
    + (review.allDone ? `<div class="review-all-done"><p class="good">${escapeHtml(W.allDone)}</p>${workflowStep?.op === 'review' ? `<button type="button" data-again="without">${escapeHtml(goOnLabel())}</button>` : ''}</div>` : '')
    + `<div class="subject"><h3 id="review-subject">${escapeHtml(place.label || iri)}</h3>` + (id ? `<p class="row-of">${escapeHtml(id)}</p>` : '')
    + givenHtml(place) + (W.names(place.label, place.names) ? `<p>${escapeHtml(W.names(place.label, place.names))}</p>` : '')
    + placeRegionHtml(iri, place) + refCheckHtml(place) + '</div>'
    + (cands.length ? '' : find) + (tie && open ? `<p class="namesakes">${escapeHtml(GW.namesakes(tie.count, tie.region))}</p>` : '')
    + (named && open ? `<p class="namesakes">${escapeHtml(CARD.otherNamed(cands.findIndex((c) => c.id === named.other) + 1, named.name))}</p>` : '') + mapHtml(mapOf(place, cands))
    + (cands.length ? `<ol class="candidates">${cands.map((c, i) => plainCandidateHtml(c, i, cands)).join('')}</ol>` : '')
    + `<div class="review-foot">${open && cands.length > 1 ? `<button type="button" data-act="none-of">${escapeHtml(CARD.noneOf)}</button>` : ''}`
    + (open && others ? `<button type="button" data-act="later">${escapeHtml(CARD.later)}</button>` : '') + (open && !others && tally().total > 1 ? `<p class="note last-open">${escapeHtml(CARD.lastOpen)}</p>` : '') + '</div>'
    + foldHtml(more, CARD.placeDetails, `<p>${escapeHtml(W.point(place.point))}</p><p class="iri">${escapeHtml(iri)}</p>` + rowStateHtml(place) + (cands.length ? find : ''), review.findFor === iri);
}
export function render(focus) {
  const box = $('review-place');
  const p = reviewProgress(review.work), plain = isPlain();
  $('review-progress').textContent = W.progress(plain ? tally() : p, review.order.length ? review.cursor + 1 : 0);
  if (plain && $('review-how').hidden) foldHow();
  drawnAt = workflowStep?.op;
  $('review-prev').disabled = step(-1) === null; $('review-next').disabled = $('review-skip').disabled = step(1) === null;
  Object.assign(state, { phase: 'reviewing', work: review.work, review: { cursor: review.cursor, subject: review.order[review.cursor] || null, current: review.current, filter: $('review-filter').value, ...p } });
  $('finish-cites').textContent = (isPlain() ? plainCites : LW.cites)(citedSources());   // Krisis: gazetteer lookup, one attestation per source
  progressChanged();   // kept in this browser, if it has changed (review-progress.js)
  if (isPlain()) queueMicrotask(() => methodos.reviewChanged?.());   // what a scholar-facing workflow says of it
  drawBulk();   // Krisis × Methodos
  drawRegions();   // Krisis: region review
  wikidata.refresh();   // Krisis: Wikidata items (#36)
  drawNone(); finishWords();
  if (!review.order.length) { box.innerHTML = `<p>${escapeHtml(W.none)}</p>`; return; }
  const iri = review.order[review.cursor], place = review.work.places[iri] || {}, cands = candidatesOf(review.work, iri);
  const typed = keepTyped(iri), notes = keepNotes(box, document.activeElement);   // Krisis × Methodos: a note half-typed
  const zero = plain && workflowStep?.op === 'review' && review.browsing !== review.work && nothingFound(), map = zero ? null : mapOf(place, cands);
  document.body.toggleAttribute('data-review-zero', zero); finishWords();
  box.innerHTML = zero ? zeroHtml() : plain ? plainPlaceHtml(iri, place, cands) : (review.allDone ? `<p class="good">${escapeHtml(W.allDone)}</p>` : '')
    + `<div class="subject"><h3 id="review-subject">${escapeHtml(place.label || iri)}</h3>`
    + (W.names(place.label, place.names) ? `<p>${escapeHtml(W.names(place.label, place.names))}</p>` : '')
    + `<p>${escapeHtml(W.point(place.point))}</p>` + placeRegionHtml(iri, place) + `<p class="iri">${escapeHtml(iri)}</p>` + givenHtml(place) + refCheckHtml(place) + rowStateHtml(place) + lookupPlaceHtml(iri, place) + '</div>' + mapHtml(map)
    + (hasLookups() ? groupedHtml(cands)
      : `<p>${escapeHtml(W.candidates(cands.length))}</p><ol class="candidates">` + cands.map((c, i) => candidateHtml(c, i)).join('') + '</ol>');
  drawMap(map);
  restoreTyped(typed); restoreNotes(box, notes);
  drawPermission();   // Krisis: gazetteer lookup
  // A form newly opened takes the focus; one redrawn (by a lookup's batch) has it back only if it had it.
  if (review.findFor === iri) { if (!typed.find || typed.find.focused) $('find-query')?.focus(); return; }
  if (review.basisFor) { if (!typed.basis || typed.basis.focused) $('basis-input')?.focus(); return; }
  if (!$('review-who').hidden) { $('review-name').focus(); return; }   // while the name is asked, it keeps the focus
  if (notes.some((n) => n.focused) && box.contains(document.activeElement)) return;   // a note being typed keeps it
  if (focus) box.focus({ preventScroll: false });
  // Another place come to from the foot of a long one, as on a phone: from its name down, clear of the strip (styles.css, scroll-margin-top).
  if (focus && isPlain() && placeAt !== iri && box.getBoundingClientRect().top < (parseFloat(getComputedStyle(box).scrollMarginTop) || 0)) box.scrollIntoView({ block: 'start', behavior: 'auto' });
  placeAt = iri;
}
let placeAt = null;   // the place last drawn
/**
 * What is typed in the find form or the basis field that render() is about to draw again (each batch
 * of a lookup redraws the place): its text, where the cursor is, and whether it has the focus, kept
 * only when the same form is drawn again (the same place's find, the same candidate's basis).
 */
function keepTyped(iri) {
  const one = (el, same) => (el && same ? { value: el.value, start: el.selectionStart, end: el.selectionEnd, focused: document.activeElement === el } : null);
  const f = $('find-query'), b = $('basis-input');
  return { find: one(f, review.findFor === iri && f?.form?.dataset.for === iri), basis: one(b, review.basisFor && b?.form?.dataset.id === review.basisFor) };
}
function restoreTyped(typed) {
  for (const [id, t] of [['find-query', typed.find], ['basis-input', typed.basis]]) {
    const el = $(id);
    if (!el || !t) continue;
    el.value = t.value;
    if (t.focused) { el.focus({ preventScroll: true }); try { el.setSelectionRange(t.start, t.end); } catch {} }
  }
}
/**
 * A candidate of the other dataset: why it was ranked down, when its kind of place conflicts with yours
 * (work.js kindOfCandidate), and the other places of yours it is already accepted for (acceptedFor). Neither
 * holds a decision back.
 */
function otherHtml(c) {
  const fit = kindOfCandidate(review.work, c);
  const yours = fit.place && (fit.place.label || fit.place.id), theirs = fit.candidate && fit.candidate.id;
  const also = acceptedFor(review.work, c).map((iri) => review.work.places[iri]?.label || iri);
  return (fit.fit === 'conflict' ? `<p class="kind-why warn" data-fit="conflict">${escapeHtml(W.kindConflict(theirs, yours))}</p>` : '')
    + (also.length ? `<p class="accepted-for">${escapeHtml(W.acceptedFor(also))}</p>` : '');
}
export function candidateHtml(c, i) {
  const o = c.other || (Object.hasOwn(review.work.places, c.candidate_candidate) ? review.work.places[c.candidate_candidate] : {}), d = c.decision, id = escapeHtml(c.id);
  const btn = (act, text, key) => `<button type="button" data-act="${act}" data-id="${id}" aria-pressed="${d?.kind === act}">${text}${i === review.current && key ? ` <kbd>${key}</kbd>` : ''}</button>`;
  return `<li class="candidate${i === review.current ? ' current' : ''}${d ? ' decided' : ''}" data-id="${id}" tabindex="-1"${i === review.current ? ' aria-current="true"' : ''}>`
    + `<h4><span class="n">${i + 1}</span>${escapeHtml(o.label || c.candidate_candidate)}</h4>`
    + (W.names(o.label, o.names) ? `<p>${escapeHtml(W.names(o.label, o.names))}</p>` : '')
    + `<p class="facts">${escapeHtml(W.facts(c))}; ${escapeHtml(W.point(o.point))}</p>`
    + (c.lookup ? gazetteerHtml(c) + guardHtml(c) : otherHtml(c))
    + `<p class="iri">${escapeHtml(c.candidate_candidate)}</p>`
    + `<p class="decision">${escapeHtml(W.decision(d))}</p>`
    + `<div class="acts">${btn('match', 'Same place', 'a')}${btn('not-this', 'Not this one', 'n')}${btn('distinct', 'Different places', 'd')}`
    + (d ? `<button type="button" data-act="undo" data-id="${id}">Undo</button>` : '')
    + flagButton(c) + '</div>'
    + (i === review.current ? `<p class="acts-hint">${escapeHtml(DECISION_HINT)}</p>` : '')
    + noteForm(c) + basisForm(c, d) + '</li>';
}
