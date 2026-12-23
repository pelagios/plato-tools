// Krisis: what a lookup adds to a place of the review: what was asked and found, kinds, countries, the gazetteer's own words, and what may be asked again.
import { LOOKUP_SAID as LW } from '../engine/plain-review.js';
import { candidatesOf } from '../engine/krisis/work.js';
import * as permissions from '../lib/permissions.js';
import { whgLang } from '../engine/gazetteer/index.js';
import { licenceOf, countryCheck } from '../engine/krisis/lookup.js';
import { candidateSource } from '../engine/krisis/identity.js';
import { aatLabels, BUNDLED_AAT_LABELS } from '../scope-page.js';
import { kindFit, candidateTypes, typeWord } from '../engine/krisis/kinds.js';
import { TYPE_CODE } from '../engine/plain.js';
import { $, state, review, escapeHtml } from './shared.js';
import { render, candidateHtml } from './review-place.js';
import { lookupService, lookupLang } from './lookup.js';
import { mayLookUp, needsLine, shortName, lookupOf } from './lookup-service.js';

// Places and candidates on the review screen.
/** The latest lookup's word on a place, or null if it was never looked up. */
export function lastQuery(iri) {
  let found = null;
  for (const l of review.work.lookups || []) if (l.queries[iri]) found = { l, q: l.queries[iri] };
  return found;
}
export function lookupPlaceHtml(iri, place) {
  const svc = lookupService(), service = svc.problem ? LW.whg : shortName(svc.service), last = lastQuery(iri);
  const cands = candidatesOf(review.work, iri).filter((c) => c.lookup && lookupOf(c.lookup)?.service.endpoint === last?.l.service.endpoint);
  // Not allowed (or not decided): no button that would send, and in their place the module's one line,
  // drawn by drawPermission() once the place is on screen. (A service mistyped says so when Find is pressed.)
  const may = !!svc.problem || mayLookUp(svc);
  let out = '';
  if (last && !(last.q.state === 'answered' && cands.length)) {
    out += `<p class="lookup-state${last.q.state === 'answered' ? '' : ' warn'}">${escapeHtml(LW.state(shortName(last.l.service), last.q))}</p>`;
    const others = [...new Set((place.names || []).filter((n) => n && n.trim().toLowerCase() !== (place.label || '').trim().toLowerCase()))];
    if (may && last.q.state === 'answered' && !last.q.found && last.q.sent.length === 1 && others.length) out += `<button type="button" data-look="names">${escapeHtml(LW.tryNames(1 + others.length))}</button> `;
    if (may && last.q.state !== 'answered') out += `<button type="button" data-look="again">${escapeHtml(LW.again)}</button> `;
    // Scope: a place a scoped lookup found nothing for (or could not filter) may be asked again without it, by the user.
    if (may && last.q.scoped?.length && ((last.q.state === 'answered' && !last.q.found) || last.q.failedClosed || last.q.suspect)) out += `<button type="button" data-look="unscoped">${escapeHtml(LW.unscoped)}</button> `;
  }
  if (!may) return `<div class="find">${out}<p class="lookup-permission"></p></div>`;
  out += `<button type="button" data-look="find">${escapeHtml(LW.find(service))}</button>`;
  if (review.findFor === iri) {
    out += `<form class="find-form" data-for="${escapeHtml(iri)}"><label for="find-query">${escapeHtml(LW.findLabel(lookupLang() ? whgLang(lookupLang()) : null))}</label>`
      + `<input id="find-query" type="text" value="${escapeHtml(place.label || '')}" autocomplete="off" spellcheck="false">`
      + `<button type="submit" class="primary">${escapeHtml(LW.findSend)}</button><button type="button" data-look="cancel">Cancel</button></form>`;
  }
  return `<div class="find">${out}</div>`;
}
/** The module's one line on the review screen, where lookupPlaceHtml() left room for it. */
export function drawPermission() {
  const el = $('review-place').querySelector('.find .lookup-permission');
  if (el) needsLine(el, lookupService());
}
/** Candidates grouped by where they came from, each group in the order it was ranked in (never by name). */
export function groupedHtml(cands) {
  const groups = [];
  cands.forEach((c, i) => {
    const l = c.lookup ? lookupOf(c.lookup) : null, key = l ? l.service.endpoint : '';
    let g = groups.find((x) => x.key === key);
    if (!g) groups.push(g = { key, title: l ? LW.from(l.service.title) : LW.fromOthers(review.work.others?.title || c.other?.source?.title || ''), items: [] });
    g.items.push(candidateHtml(c, i));
  });
  // A place with none, that a lookup has had its word on (not found, not answered), says only that.
  if (!cands.length && lastQuery(review.order[review.cursor])) return '';
  return `<p>${escapeHtml(LW.candidates(cands.length))}</p>`
    + groups.map((g) => `<section class="source-group" aria-label="${escapeHtml(g.title)}"><h4 class="source">${escapeHtml(g.title)}</h4><ol class="candidates">${g.items.join('')}</ol></section>`).join('');
}
/** What a looked-up candidate adds: far or not, the service's own figures (as its own), and its source's licence. */
// Krisis (#20): the labels of AAT kinds of place, WHG's (GET /types/vocab/, asked once WHG is allowed, and
// kept in this browser for a week by scope-page.js aatLabels), else those Scope bundles for its shortlist.
let kindLabels = { labels: BUNDLED_AAT_LABELS, from: 'bundled', at: null }, kindLabelsAt = 0;
function askKindLabels() {
  if (kindLabels.from !== 'bundled' || Date.now() - kindLabelsAt < 60_000 || !permissions.allowed('gazetteer', 'whg')) return;
  kindLabelsAt = Date.now();
  aatLabels().then((r) => {
    if (r.from === 'bundled') return;
    kindLabels = r; state.kindLabels = { from: r.from, at: r.at, count: r.labels.size };
    if (review.work && !$('review').hidden) render(false);
  });
}
const aatName = (id) => (typeof id === 'string' && /^aat:\d+$/.test(id) && kindLabels.labels.get(id)) || null;
export const kindName = (t) => aatName(t) || typeWord(t);
/**
 * A looked-up candidate's kind of place (#20): each of its types, an AAT id by its label with the id as a
 * code, a source's code as a code; "type unknown" when it has none. Then, when the place says what kind it
 * is, why the candidate was ranked up (of that kind, or narrower) or down (a conflicting kind, never accepted
 * in bulk), as kinds.js kindFit judged it for the ranking.
 */
function kindHtml(c) {
  askKindLabels();
  const types = candidateTypes(c), chip = (t) => `<code class="code-chip">${escapeHtml(t)}</code>`;
  // By its name where there is one (WHG's label for an AAT id; kinds.js typeWord for a Wikidata class or a source's own word),
  // the code small beside it; a code with no name is shown as one, and said to be ("type code").
  const named = kindName;
  const items = types.map((t) => (named(t) ? `<span class="kind-name">${escapeHtml(named(t))}</span> ${chip(t)}` : `<span class="type-code">${escapeHtml(TYPE_CODE)} ${chip(t)}</span>`));
  const place = review.work.places[c.candidate_source], fit = kindFit(place, types);
  // The place's kind in the dataset's own word where it has one: a type given by address and label is one type.
  const own = Array.isArray(place?.types) && place.types.length === 1 ? place.types[0] : null;
  const theirs = (k) => aatName(k.id) || k.id, yours = (k) => k.label || own || aatName(k.aat) || k.id;
  const why = fit.fit === 'match' ? `<p class="kind-why good">${escapeHtml(LW.kindMatch(theirs(fit.candidate), yours(fit.place)))}</p>`
    : fit.fit === 'conflict' ? `<p class="kind-why warn">${escapeHtml(LW.kindConflict(theirs(fit.candidate), yours(fit.place)))}</p>` : '';
  return `<p class="kind" data-kind="${types.length ? 'known' : 'unknown'}" data-fit="${fit.fit}">${escapeHtml(LW.kindLabel)} `
    + (items.length ? items.join(', ') : `<span class="kind-unknown">${escapeHtml(LW.kindUnknown)}</span>`) + '</p>' + why;
}
/** Whether the candidate is in the country the place's table gives (lookup.js countryCheck); nothing when the table gives none. */
function countryHtml(c) {
  const k = countryCheck(review.work.places[c.candidate_source], c);
  return k ? `<p class="gazetteer country-hint${k.agrees === false ? ' warn' : ''}" data-agrees="${k.agrees === null ? 'unknown' : k.agrees}">${escapeHtml(LW.country(k))}</p>` : '';
}
export function gazetteerHtml(c, { far = true } = {}) {
  const l = lookupOf(c.lookup), g = c.gazetteer || {}, service = l ? shortName(l.service) : LW.whg;
  const km = l?.parameters?.maxDistanceKm ?? 50;
  const lic = licenceOf(l?.attribution ?? null, g.namespace ?? null);
  return kindHtml(c) + (far && c.far ? `<p class="far">${escapeHtml(LW.far(km))}</p>` : '')
    + (LW.figures(g, service) ? `<p class="gazetteer">${escapeHtml(LW.figures(g, service))}</p>` : '')
    + (g.description ? `<p class="gazetteer">${escapeHtml(LW.described(service, g.description))}</p>` : '')
    + countryHtml(c)
    + `<p class="licence${LW.licenceWarns(lic) ? ' warn' : ''}">${escapeHtml(LW.licence(lic))}</p>`;
}
/** The sources the attestations would cite, one per source (identity.js candidateSource, as Finish uses). */
export function citedSources() {
  const out = new Map();
  for (const c of review.work.candidates) {
    if (!c.decision || c.decision.kind === 'not-this') continue;
    const s = candidateSource(review.work, c);
    out.set(s.title + '\n' + (s['@id'] || ''), s);
  }
  return [...out.values()];
}
