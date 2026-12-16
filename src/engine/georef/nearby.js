// The places near a click, the pure part: what is made of the gazetteer's answer to nearQueries() (name-route.js).
// With a fit, the place clicked on the image has a predicted position; the gazetteer's records round it are grouped
// into places, put in order by distance, and offered before any name is typed. Nothing here sends anything, reads
// storage or knows the page (src/georef/app.js asks, through the page's one lookup).
//
//   import { truncated, nearAnswer, inScope, groupNear, nearMarginKm, standingOf, filterNear, nearNote, nearKey, createNearCache, NEAR_SHOWN } from './nearby.js'
//
// What the measurements said (WHG, December 2026) is built in. An empty query with a disc is answered nearest first, by
// each record's own point (repr_point), with every score 0 and no distance, so the distances are worked out here. An
// answer is cut off at the limit with nothing to say so (the public answer has no `total`; if it gains one it is read), so
// a list as long as its limit is treated as cut off. A cut-off list that IS in order of distance (checked from its own
// points, never assumed) is complete out to its furthest record, and is listed that far; one that is not in order may lack
// the nearest, and nothing is listed from it. Nothing is chosen for the user, and a place chosen from this list was
// found BY the fit: its position agrees with the fit by construction, which the point's note says (nearNote).
import { groundMetres } from './index.js';
import { candidatesOf, isModernSource, sourceName } from './name-route.js';
import { normaliseScope } from '../krisis/scope.js';
import { roughKm } from '../words.js';

/** Places listed at once, the nearest first; "show more" adds as many again. */
export const NEAR_SHOWN = 8;

/**
 * Whether a list of the answer was cut off: by the gazetteer's own count where it gives one (`total` more than the
 * list holds), else by the list being as long as was asked for.
 */
export const truncated = (list, limit) => (Number.isFinite(list?.total) ? list.total > (list?.length ?? 0) : (list?.length ?? 0) >= limit);

/** A name folded for comparing: lower case, no accents, anything but letters and digits a space. */
export const foldName = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** How far a record may be nearer than one before it and the list still be taken to be in order of distance, in metres (the gazetteer's sum of a distance is not quite ours). */
export const NEAR_ORDER_SLACK_M = 50;
/**
 * How far out a list reaches, in km from `point` (the position as sent): the distance of its furthest record, when the list
 * is in order of distance (no record more than NEAR_ORDER_SLACK_M nearer than one before it; records with no point only at
 * the end). null when it is not, or that cannot be told. A record's point is its repr_point, one point even for a large
 * area: an area that only overlaps the disc is measured, and ordered, by that point, which may lie far outside the disc.
 */
export function reachKm(list, point) {
  if (!Array.isArray(point)) return null;
  let far = -1, pointless = false;
  for (const c of list || []) {
    if (!Array.isArray(c.coords)) { pointless = true; continue; }
    const m = groundMetres(point, c.coords);
    if (pointless || m < far - NEAR_ORDER_SLACK_M) return null;
    far = Math.max(far, m);
  }
  return far < 0 ? null : far / 1000;
}

/**
 * What an answer to nearQueries() is: { kind: 'unanswered' } (a list refused or not searched: not "nothing here");
 * { kind: 'capped' } (a list cut off and not in order of distance: the nearest may be missing, so nothing is listed);
 * { kind: 'found', records, radiusKm, cut } (every record once, as candidatesOf() gives them, with `altNames`, `ccodes`
 * and `modern`: from one of the large modern sources); { kind: 'none', radiusKm, cut }. `radiusKm` is how far out the
 * answer is complete: the radius asked for, or, where a list was cut off (`cut`), the reach of the shortest such list
 * (reachKm; never more than the radius asked for), and then no record of any list beyond it is kept.
 */
export function nearAnswer(lists, plan) {
  const all = Array.from(lists || []);
  if (!all.length || all.some((l) => !l || l.unanswered || l.error != null)) return { kind: 'unanswered' };
  const short = all.filter((l, i) => truncated(l, plan?.queries?.[i]?.limit ?? Infinity));
  const cut = short.length > 0;
  let radiusKm = plan?.radiusKm ?? null;
  if (cut) {
    const reaches = short.map((l) => reachKm(l, plan?.point));
    // Rounded down to 10 m, so that what is said is never more than was covered.
    radiusKm = reaches.includes(null) ? 0 : Math.min(radiusKm ?? Infinity, Math.floor(Math.min(...reaches) * 100) / 100);
    if (!(radiusKm > 0)) return { kind: 'capped' };
  }
  const raw = new Map();
  for (const l of all) for (const c of l) if (!raw.has(c.id)) raw.set(c.id, c);
  const records = candidatesOf(all).filter((c) => !cut || (c.coords && groundMetres(plan.point, c.coords) <= radiusKm * 1000)).map(({ foundBy, ...c }) => {
    const r = raw.get(c.id);
    return { ...c, altNames: [...new Set((r?.altNames || []).filter((n) => typeof n === 'string' && n.trim()))], ccodes: Array.isArray(r?.ccodes) ? r.ccodes.map((x) => String(x).toUpperCase()) : null, modern: isModernSource(c.source) };
  });
  return records.length ? { kind: 'found', records, radiusKm, cut } : { kind: 'none', radiusKm, cut };
}

const inRing = (p, ring) => {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > p[1]) !== (yj > p[1]) && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
};
/**
 * The records the Scope's Where allows, where that can be told here: its countries (a record that names a country
 * must name one of them; one that names none is kept, as its country is not known) and its drawn area (the record's
 * point must be inside it; a record with no point is left out). A Scope that names a containing place cannot be
 * applied here and leaves the records as they are, as does no Scope: { records, applied: 'countries' | 'area' | null, dropped }.
 */
export function inScope(records, scope) {
  const where = normaliseScope(scope).where, all = records || [];
  let kept = all, applied = null;
  if (where.mode === 'countries') { applied = 'countries'; kept = all.filter((r) => !r.ccodes?.length || r.ccodes.some((c) => where.countries.includes(c))); }
  else if (where.mode === 'area') {
    const rings = where.area.coordinates;
    applied = 'area'; kept = all.filter((r) => Array.isArray(r.coords) && inRing(r.coords, rings[0]) && !rings.slice(1).some((hole) => inRing(r.coords, hole)));
  }
  return { records: kept, applied, dropped: all.length - kept.length };
}

/**
 * How far out the fit may well be for a seed ({ sigmaKm }), in km: its sigma, and never less than NEAR_LIKELY_MIN_KM (a gazetteer's
 * own point is a few hundred metres from where a map draws the place, however good the fit). Within it, distance says little about
 * which place was clicked, and the list puts the likely places first (groupNear); beyond it, distance alone orders the list.
 */
export const NEAR_LIKELY_MIN_KM = 2;
export const nearMarginKm = (seed) => Math.round(Math.max(NEAR_LIKELY_MIN_KM, Number(seed?.sigmaKm) || 0) * 10) / 10;

/**
 * What a record's kinds say of its standing, where they say anything: 'town' (a town or city: Getty TGN's "towns" and "cities",
 * OpenHistoricalMap's "town" and "city", Index Villaris's "market-town", GeoNames' capitals and chief towns of first- and second-order
 * divisions), 'village' (TGN's and OpenHistoricalMap's "village"), or null. Most records say nothing: GeoNames calls a town, a village
 * and many a suburb alike "populated place" (PPL) and gives no population here, and Index Villaris calls all but its market towns
 * "settlement"; so a town is known for one only where one of those sources says so. Read from the words and the codes alike.
 */
export function standingOf(record) {
  const said = [...(record?.kinds || []), ...(record?.kindCodes || [])].map((k) => String(k).toLowerCase());
  // (A "chief town" of a third-order division or lower is, in England, any parish's village: only the first two orders count.)
  if (said.some((k) => /chief town of a (first|second)-order/.test(k) || (!/chief town of a/.test(k) && /(^|[^a-z])(towns?|cit(y|ies)|market[- ]town|capital city|seat of government)([^a-z]|$)/.test(k)))) return 'town';
  if (said.some((k) => /(^|[^a-z])villages?([^a-z]|$)/.test(k) && !/farm village/.test(k))) return 'village';
  return null;
}
const MODERN_ORDER = ['gn', 'wd', 'osm', 'osm_misc'];   // whose name heads a card: GeoNames first, then the other modern sources

/** Whether a name is written in Latin letters (it has letters, and none of another script). */
export const isLatin = (s) => /\p{L}/u.test(s) && !/(?![\p{Script=Latin}\p{Script=Common}\p{Script=Inherited}])\p{L}/u.test(s);
/** A title as compared for who else writes it: folded, and spaces apart ("Kings Worthy" is "Kingsworthy"). */
const titleKey = (s) => foldName(s).replace(/ /g, '');

/**
 * The name that heads a card, from the record `head` (the modern one, groupNear) and all the place's `members`, as { name, from }: `from` the
 * record whose own name it is, or null for one of the alternative names. A record's name is not always English or even Latin: WHG titles
 * GeoNames' Yarmouth "Ярмут" and its Southampton "Saŭtamptono", and no record says what language a name is in (only `name` and `alt_names`,
 * plain strings). So it is judged by the script, and by what the other records of the place write:
 * - `head`'s name stands when it is in Latin letters, unless no other record writes it while two or more write one other name that `head` lists
 *   among its own alternative names;
 * - a name in other letters gives way to the Latin name most records write of those `head` itself lists, else of any (the earlier in
 *   modern-first order when level), else to
 *   an alternative name in Latin letters (plain ASCII first, then the most records', then the shortest); with neither, it stands.
 */
export function headName(head, members) {
  const ranked = [...members].sort((a, b) => Number(b.modern) - Number(a.modern));
  const titles = new Map();
  for (const m of ranked) {
    if (!isLatin(m.name)) continue;
    const k = titleKey(m.name);
    if (!titles.has(k)) titles.set(k, { name: m.name, from: m, count: 0 });
    titles.get(k).count++;
  }
  const most = (list) => list.reduce((a, b) => (!a || b.count > a.count ? b : a), null);
  const own = new Set((head.altNames || []).map(titleKey)), listed = [...titles].filter(([k]) => own.has(k)).map(([, t]) => t);
  if (isLatin(head.name)) {
    if (titles.get(titleKey(head.name)).count > 1) return { name: head.name, from: head };
    return most(listed.filter((t) => t.count > 1)) ?? { name: head.name, from: head };
  }
  // (A group can hold a neighbour with a longer name, a castle beside its town: what `head` itself lists comes first.)
  if (titles.size) return most(listed) ?? most([...titles.values()]);
  // Only alternative names are left. The gazetteer gives each in lower case too: a form with a capital is the one to show.
  const alts = new Map();
  for (const m of ranked) for (const name of new Set((m.altNames || []).filter((a) => isLatin(a) && a !== a.toLowerCase()).map((a) => a.trim()))) {
    if (!alts.has(name)) alts.set(name, { name, from: null, count: 0 });
    alts.get(name).count++;
  }
  const ascii = (s) => Number(/^[\x20-\x7e]+$/.test(s));
  return [...alts.values()].sort((a, b) => ascii(b.name) - ascii(a.name) || b.count - a.count || a.name.length - b.name.length || a.name.localeCompare(b.name))[0] ?? { name: head.name, from: head };
}

/** However unsure the fit, records further apart than this are not taken for one place (a loose fit's sigma can be tens of km, and joining runs on from record to record). */
export const NEAR_SAME_MAX_KM = 3;
/**
 * The furthest apart that two records of DIFFERENT names are taken for one place on the strength of a shared alternative name,
 * and the furthest a modern record may be from the record a card uses and still head the card. A historical record often lists
 * its neighbour's name (Index Villaris "Hill-Side" lists "Hook"), and joining runs on from record to record, so without this a
 * card could be headed with one place and give the position of another, several km off (seen on the live site's answers).
 */
export const NEAR_ALIAS_KM = 1;

/**
 * The records as places, nearest first: records are one place when they lie within max(1 km, sigma), and never more than NEAR_SAME_MAX_KM, of each other
 * and have the same name, folded, or share a name among their alternative names. Each place is
 * { id, name, nameFrom, spellings, km, members, sources, names, likely }: `members` its records, those of the historical
 * gazetteers first and then the large modern sources, each group those named in Latin letters first and then nearest first, every one with its own `km` from the seed
 * (null with no point); `id` is the first member's, the record a card shows and its buttons use; `name` the modern name where
 * a modern source has the place (GeoNames first, then the others), else the first member's, as headName() makes it readable (`nameFrom` the modern source whose own name it is, else null);
 * `spellings` what the historical gazetteers write where it differs from `name`, each once ({ name, source }); `km` the nearest
 * member's; `sources` the members' sources, named, each once, in the members' order; `names` every name, folded, for filterNear().
 *
 * The order (the owner's decision, December 2026, after the live site put Odiham 4th of 169 behind three 1680 spellings of
 * villages nearer the fit's guess): within nearMarginKm(seed) of the seed, distance says little, so the likely places come
 * first: towns, then villages (standingOf, of any member), then places that two sources or more hold (`likely`: 'town' |
 * 'village' | 'several'), each by distance; then every other place by distance, as do all those beyond the margin (`likely`
 * null there, whatever they are). A record with no point is a place by itself, after the rest. Nothing is dropped: every
 * record is a member of exactly one place.
 */
export function groupNear(records, seed) {
  const within = Math.min(NEAR_SAME_MAX_KM, Math.max(1, Number(seed?.sigmaKm) || 0)) * 1000, at = seed?.lonLat;
  const list = (records || []).map((r) => {
    const names = new Set([r.name, ...(r.altNames || [])].map(foldName).filter(Boolean));
    return { ...r, km: Array.isArray(r.coords) && Array.isArray(at) ? groundMetres(at, r.coords) / 1000 : null, folded: names };
  });
  const parent = list.map((_, i) => i);
  const find = (i) => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
  // By name first, so that only records that could be one place are measured against each other.
  const byName = new Map();
  list.forEach((r, i) => { for (const n of r.folded) { if (!byName.has(n)) byName.set(n, []); byName.get(n).push(i); } });
  for (const same of byName.values()) {
    for (let a = 0; a < same.length; a++) for (let b = a + 1; b < same.length; b++) {
      const x = list[same[a]], y = list[same[b]];
      if (find(same[a]) === find(same[b]) || !x.coords || !y.coords) continue;
      const apart = foldName(x.name) === foldName(y.name) ? within : Math.min(within, NEAR_ALIAS_KM * 1000);
      if (groundMetres(x.coords, y.coords) <= apart) parent[find(same[a])] = find(same[b]);
    }
  }
  const groups = new Map();
  list.forEach((r, i) => { const g = find(i); if (!groups.has(g)) groups.set(g, []); groups.get(g).push(r); });
  const far = (v) => (v === null ? Infinity : v), margin = nearMarginKm(seed);
  const modernRank = (m) => { const i = MODERN_ORDER.indexOf(m.source); return i < 0 ? MODERN_ORDER.length : i; };
  const places = [...groups.values()].map((rs) => {
    const members = rs.sort((a, b) => Number(a.modern) - Number(b.modern) || Number(isLatin(b.name)) - Number(isLatin(a.name)) || far(a.km) - far(b.km) || String(a.id).localeCompare(String(b.id)));
    const names = new Set(); for (const m of members) for (const n of m.folded) names.add(n);
    const km = Math.min(...members.map((m) => far(m.km)));
    // The name that heads the card: the modern one, where a modern source has the place; what the historical gazetteers write beside it.
    const at0 = members[0].coords;   // the record the card's buttons use
    const head = members.filter((m) => m.modern && (m === members[0] || (at0 && m.coords && groundMetres(at0, m.coords) <= NEAR_ALIAS_KM * 1000))).sort((a, b) => modernRank(a) - modernRank(b) || far(a.km) - far(b.km) || String(a.id).localeCompare(String(b.id)))[0] ?? members[0];
    const title = headName(head, members);
    const spellings = [], seen = new Set([title.name]);
    for (const m of members) if (!m.modern && !seen.has(m.name)) { seen.add(m.name); spellings.push({ name: m.name, source: sourceName(m.source) || 'the gazetteer’s own records' }); }
    const standing = members.some((m) => standingOf(m) === 'town') ? 'town' : members.some((m) => standingOf(m) === 'village') ? 'village' : new Set(members.map((m) => m.source ?? '')).size > 1 ? 'several' : null;
    return {
      id: members[0].id, name: title.name, nameFrom: title.from?.modern ? title.from.source : null, spellings, km: Number.isFinite(km) ? km : null, names: [...names],
      sources: [...new Set(members.map((m) => sourceName(m.source) || 'the gazetteer’s own records'))],
      likely: Number.isFinite(km) && km <= margin ? standing : null,
      members: members.map(({ folded, ...m }) => m),
    };
  });
  const tier = (p) => ['town', 'village', 'several'].indexOf(p.likely) + 1 || 4;
  return places.sort((a, b) => tier(a) - tier(b) || far(a.km) - far(b.km) || a.name.localeCompare(b.name) || String(a.id).localeCompare(String(b.id)));
}

/** The places whose names (any member's, or an alternative name) contain what is typed, folded; all of them when nothing is typed. */
export function filterNear(places, ...typed) {
  const wanted = typed.map(foldName).filter(Boolean);
  if (!wanted.length) return places || [];
  return (places || []).filter((p) => wanted.some((w) => p.names.some((n) => n.includes(w))));
}

/**
 * What a control point made from a place of this list says of how it was found, for its `note` (and so for the CSV,
 * the record and the dataset): by position, round where the fit put it, and what that means for the fit.
 */
export function nearNote({ point, radiusKm, points, identity = false } = {}) {
  if (!Array.isArray(point) || !(radiusKm > 0)) return null;
  const found = `it was among the places the gazetteer holds within ${roughKm(radiusKm)} of ${point[0]}, ${point[1]} (longitude, latitude), where the fit so far${points ? ` (${points} control points)` : ''} put this place.`;
  // `identity`: only the name and the identifier are the gazetteer's; the position was marked by hand on the world map.
  return identity ? `Named by position, not by a search for its name: ${found} Only its name and identifier come from the gazetteer; its position was marked by hand.`
    : `Found by position, not by a search for its name: ${found} Its position agrees with that fit because the fit found it, so it does not test the fit.`;
}

/** What an answer is kept under: the queries exactly as sent (the rounded position, the radius, the filters and the limit). */
export const nearKey = (plan) => plan?.key ?? null;

/** Answers kept for the session, in memory only and never written anywhere, at most `max`, the oldest let go. */
export function createNearCache(max = 100) {
  const kept = new Map();
  return {
    get: (key) => kept.get(key) ?? null,
    set(key, answer) { kept.delete(key); kept.set(key, answer); while (kept.size > max) kept.delete(kept.keys().next().value); },
    clear: () => kept.clear(),
    get size() { return kept.size; },
  };
}
