// The map-image tool's name route, the pure part (docs/plans/georeference-a-map.md, 4.3, 13.3 and 14.2): a
// place clicked on the image is found by its name in the World Historical Gazetteer, and the candidate the
// user chooses gives the control point its position, or only its identity.
//
//   import { NAME_LIMIT, SHOWN_AT_ONCE, MIN_CHARS, PAUSE_MS, hasWhere, nameQueries, candidatesOf, answerOf,
//            namedPoint, identityOf, problemKind, createAnswerCache, discRadiusKm, widenOf, widenNote, MIN_DISC_KM } from './name-route.js'
//
// Nothing here sends anything, reads storage or knows the page. The queries are made as every lookup's are
// (krisis/lookup.js, planQueries), so that the Scope (krisis/scope.js) reaches WHG as contained_in, bounds or
// countries exactly as it does from the lookup panel and from Chora's adoption. What the measurements said
// (14.2: three sheets, 97 labels) is built in: a Scope with a Where is needed (a name alone found the right
// place first for under half, a median thousands of kilometres out when wrong); the modern name, when given,
// is asked first; and about a quarter of labels find nothing, which is said and adds nothing.
//
// The widened searches (plan 4.3, the fallback for the quarter that find nothing): when a scoped search answers with
// nothing, the page OFFERS two others and runs neither by itself: the same name with no Scope at all (`widen.kind`
// 'wide'), and, with a fit of two points or more, the same name within a disc around where the fit puts the clicked
// spot (`widen.kind` 'disc': WHG's lat, lng and radius, a filter that INTERSECTs). A widened search is the user's
// stated exception to "the Scope is mandatory": nothing is accepted for them, and the point that comes of one says so
// in its `note` (widenNote).
//
// NOT here: the fit-seeded proposals (14.4), which are src/engine/georef/propose.js. The page re-sorts an answer
// where it shows it (src/georef/app.js, showAnswer: proposeOrder), so that what is kept is the gazetteer's own
// order and a new control point only re-sorts; `reorder` in candidatesOf() is a seam for a caller that wants
// the order made here instead, and the page does not use it. Given nothing, the gazetteer's own order stands.
import { planQueries, typesOf, failedClosed, MAX_RADIUS_KM } from '../krisis/lookup.js';
import { normaliseScope } from '../krisis/scope.js';
import { bundledAatLabel, typeWord } from '../krisis/kinds.js';
import { whgIri } from '../gazetteer/whg.js';

/** Candidates asked for a name: WHG's window of name matches is about 200 (its gateway takes up to 500); the old 20 hid the right place for some labels. */
export const NAME_LIMIT = 200;
/** Candidates shown at once, best first; "show more" adds as many again. */
export const SHOWN_AT_ONCE = 12;
/** The gazetteer is asked once this many characters are typed and the typing pauses (or at Enter, with fewer). */
export const MIN_CHARS = 3;
export const PAUSE_MS = 400;
/** The address the queries are keyed by: no place of any dataset, only the point being placed. */
const POINT = 'urn:plato-tools:georef:point';

const clean = (v) => (typeof v === 'string' ? v.trim().replace(/\s+/g, ' ') : '');

/** Whether the Scope says WHERE to look (countries, a WHG place as a container, or an area drawn): the name route's condition. */
export const hasWhere = (scope) => normaliseScope(scope).where.mode !== 'anywhere';

/** Whether what is typed is enough to ask on a pause: either name of MIN_CHARS or more. */
export const enoughTyped = (label, name) => Math.max(clean(label).length, clean(name).length) >= MIN_CHARS;

/** The least radius of a disc round the fit's guess, in km: the fit cannot be trusted closer than this, and WHG's disc is of coarse cells. */
export const MIN_DISC_KM = 10;
/** The radius of the disc for a seed ({ sigmaKm }): 3 sigma, the distance beyond which a candidate is flagged, but at least MIN_DISC_KM; whole km. */
export const discRadiusKm = (seed) => Math.min(MAX_RADIUS_KM, Math.max(MIN_DISC_KM, Math.ceil(3 * (Number(seed?.sigmaKm) || 0))));
/**
 * The widened search a seed allows, as nameQueries() takes it: { kind: 'wide' } (no Scope at all) or, from a seed
 * ({ lonLat, sigmaKm }), { kind: 'disc', point: [lon, lat], radiusKm }. A disc needs a seed (two control points or more).
 */
export function widenOf(kind, seed = null) {
  if (kind === 'wide') return { kind: 'wide' };
  if (kind === 'disc' && Array.isArray(seed?.lonLat) && seed.lonLat.every(Number.isFinite)) return { kind: 'disc', point: [round7(seed.lonLat[0]), round7(seed.lonLat[1])], radiusKm: discRadiusKm(seed) };
  return null;
}
/**
 * What a point made from a candidate of a widened search says of how it was found, in words, for its `note`
 * (and so for the record, the CSV and the dataset). `scopeLine` is the Scope's own words (what was set and not used).
 */
export function widenNote(widen, scopeLine = '') {
  if (!widen) return null;
  const was = scopeLine ? ` The Scope set was ${scopeLine}; it was not used for this search.` : '';
  if (widen.kind === 'disc') return `Found by a search wider than the Scope: the name was searched within ${widen.radiusKm} km of ${widen.point[0]}, ${widen.point[1]} (longitude, latitude), where the fit so far put this place.${was}`;
  return `Found by a search wider than the Scope: the name was searched with no Scope at all, anywhere in the gazetteer.${was}`;
}

/**
 * The queries for a label and an optional modern name, within a Scope: { queries, order, key }, or
 * { refused: 'scope' } with no Where in the Scope (nothing is to be sent), or { refused: 'nothing' } with
 * no name at all. With `widen` (widenOf: the user's one click on a widened search) the Scope is not used: 'wide'
 * sends the names with no filter at all, 'disc' with WHG's lat, lng and radius only (a Scope is then not needed). `queries` go to the lookup's reconcile() as they are, in one request: the modern name's
 * first when there is one, then the label's (one query when the two are the same name). `order` says which
 * each is: 'name' | 'label'. `key` names the request for a cache: the queries exactly as sent.
 */
export function nameQueries({ label, name, scope, limit = NAME_LIMIT, widen = null } = {}) {
  const l = clean(label), n = clean(name);
  if (!l && !n) return { refused: 'nothing' };
  if (widen && widen.kind !== 'wide' && widen.kind !== 'disc') return { refused: 'widen' };
  if (widen?.kind === 'disc' && !(Array.isArray(widen.point) && widen.point.every(Number.isFinite) && widen.radiusKm > 0)) return { refused: 'widen' };
  if (!widen && !hasWhere(scope)) return { refused: 'scope' };
  const first = n || l, second = n && l && n.toLowerCase() !== l.toLowerCase() ? l : null;
  const place = { iri: POINT, label: first, names: second ? [second] : [], ...(widen?.kind === 'disc' ? { point: widen.point } : {}) };
  const { queries } = planQueries([place], { allNames: true, limit, scope: widen ? null : scope, countries: false, nearKm: widen?.kind === 'disc' ? widen.radiusKm : null });
  const order = queries.map((q) => (n && q.query === n ? 'name' : 'label'));
  const key = JSON.stringify(queries.map((q) => [q.query, q.limit, q.params ?? null]));
  return { queries, order, key, ...(widen ? { widen } : {}) };
}

const round7 = (v) => Math.round(v * 1e7) / 1e7;
/** A kind of place in words where the data at hand names it, else its code. */
const kindWord = (t) => bundledAatLabel(t) || typeWord(t) || t;

/**
 * The candidates of an answer, as the page lists them: the first query's in the gazetteer's own order, then
 * those only the second found, each once: { id, iri, name, description, kinds, source, coords, area, foundBy }.
 * `iri` is the identifier the repository uses for a WHG record (its w3id form, whg.js A8), `coords` the
 * record's repr_point as [longitude, latitude] (seven places), or null, `area` true when WHG holds an outline
 * (has_geom: the point is then only a representative one). No score is kept: WHG's is relative to its own
 * answer, and is no probability. `order(list)` may re-sort (the proposals' seam); nothing is ever dropped by it.
 */
export function candidatesOf(lists, order = [], { reorder = null } = {}) {
  const out = [], at = new Map();
  (lists || []).forEach((list, i) => {
    for (const c of list || []) {
      const by = order[i] === 'name' ? 'name' : 'label';
      if (at.has(c.id)) { const had = out[at.get(c.id)]; if (had.foundBy !== by) had.foundBy = 'both'; continue; }
      at.set(c.id, out.length);
      out.push({
        id: c.id, iri: c.iri ?? whgIri(c.id), name: c.name || c.id, description: c.description || null,
        kinds: typesOf(c).map(kindWord), source: c.namespace ?? null,
        coords: Array.isArray(c.coords) ? [round7(c.coords[0]), round7(c.coords[1])] : null, area: c.hasGeom === true, foundBy: by,
      });
    }
  });
  if (typeof reorder !== 'function') return out;
  const sorted = reorder([...out]);
  // A re-sort may not lose or invent a candidate: if it does, the gazetteer's own order stands.
  return Array.isArray(sorted) && sorted.length === out.length && out.every((c) => sorted.includes(c)) ? sorted : out;
}

/**
 * What an answer is: { kind: 'found', candidates } | { kind: 'none' } (asked, answered, nothing: adds nothing) |
 * { kind: 'failed-closed' } (WHG could not apply the Scope's containing place, and answered with nothing) |
 * { kind: 'unanswered' } (a query refused or not searched: its empty list is NOT "no place found").
 */
export function answerOf(lists, order = [], options = {}) {
  const all = Array.from(lists || []);
  const candidates = candidatesOf(all, order, options);
  if (candidates.length) return { kind: 'found', candidates };
  if (!all.length || all.some((l) => !l || l.unanswered || l.error != null)) return { kind: 'unanswered' };
  if (all.some((l) => failedClosed(l))) return { kind: 'failed-closed' };
  return { kind: 'none' };
}

/** What is kept of the candidate chosen, with the names typed: the control point's label, name, id and source. */
export function identityOf(candidate, { label, name } = {}) {
  const out = { source: 'WHG' };
  if (candidate?.iri) out.id = candidate.iri;
  if (clean(label)) out.label = clean(label);
  // The modern name as the user gave it; with none given, the gazetteer's name for the record chosen.
  const n = clean(name) || clean(candidate?.name);
  if (n) out.name = n;
  return out;
}

/**
 * The control point a chosen candidate makes at the gazetteer's own position (origin 'named'), or null when the
 * candidate has no position. With `geo`, a position the user marked on the world map instead, the point is the
 * user's (origin 'clicked') and the candidate only its identity: the rule for a map too small for a gazetteer's
 * point, and for a place the gazetteer holds as an area. A position marked that IS the gazetteer's (the same to
 * seven places: the map's centre marked where "Show it on the world map" had put it, say) is recorded as what
 * it is, the gazetteer's (origin 'named'), never as one the user found.
 */
export function namedPoint(candidate, { pixel, label, name, geo = null, note = null } = {}) {
  const at = geo || candidate?.coords;
  if (!Array.isArray(at) || !Array.isArray(pixel)) return null;
  const position = [round7(at[0]), round7(at[1])], own = Array.isArray(candidate?.coords) ? [round7(candidate.coords[0]), round7(candidate.coords[1])] : null;
  const gazetteers = !geo || (!!own && own[0] === position[0] && own[1] === position[1]);
  return { pixel: [pixel[0], pixel[1]], geo: position, origin: gazetteers ? 'named' : 'clicked', ...identityOf(candidate, { label, name }), ...(clean(note) ? { note: clean(note) } : {}) };
}

/** The kind of a lookup's failure, for the words: 'permission' | 'quota' | 'auth' | 'rate' | 'network' | 'server'. */
export function problemKind(err) {
  if (!err) return null;
  if (err.name === 'PermissionError' || err.kind === 'refused') return 'permission';
  return ['quota', 'auth', 'rate', 'network'].includes(err.kind) ? err.kind : 'server';
}

/**
 * Answers kept for the session, in memory only, by the request's key (the queries exactly as sent: the names,
 * the limit and what the Scope added), at most `max`, the oldest let go. Never written anywhere: some of WHG's
 * sources may not be passed on, so a candidate list is not ours to store.
 */
export function createAnswerCache(max = 200) {
  const kept = new Map();
  return {
    get: (key) => kept.get(key) ?? null,
    set(key, answer) { kept.delete(key); kept.set(key, answer); while (kept.size > max) kept.delete(kept.keys().next().value); },
    clear: () => kept.clear(),
    get size() { return kept.size; },
  };
}
