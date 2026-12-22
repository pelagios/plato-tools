// A place's address as a reader finds it, put into the form PLATO's `about` should carry.
//
// Two sets of rules, each named, and versioned together as ADDRESS_RULES (DEVELOPERS.md has the
// table; change a rule and the version changes with it, as earlier conversions then differ):
//   - canonicalAddress: the gazetteers' own forms of one address (Pleiades, GeoNames, Wikidata)
//     become the one each gazetteer gives as its place's address.
//   - World Historical Gazetteer forms. The facts come from WHG's own code
// and live probes (branch production at d6bda6fb8, checked 30 September 2026):
//   - The persistent address of one source record is https://w3id.org/whg/id/place:<ns>:<id>.
//     Reconciliation's ids ("place:gn:2988507") and the entity pages
//     (https://whgazetteer.org/entity/place:gn:2988507/api) name the same record.
//   - https://whgazetteer.org/places/<whg_id>/portal/ names a legacy union cluster, not a record.
//     whg_ids run from 12,345,678; there is no ns:id form for them, so they are kept as they are.
//   - The same path with a number below that range is a dataset record's database key in a
//     whg_id's place: Recogito Studio writes these for some search hits, and WHG answers them with
//     the wrong place or an error. Such an address is not carried over.
//   - dev.whgazetteer.org is a staging copy with its own database, not a citation target.
//   - "whg:<n>" is ambiguous (Recogito's display code for a cluster, reconciliation's database
//     key) and is not an address at all; callers already refuse it as not a web address.

/** The version of the rules below, named in every note that says an address was rewritten. */
export const ADDRESS_RULES = 'hermes-addresses 1';

// ---- canonical addresses ------------------------------------------------------------------------
// Pleiades: https://pleiades.stoa.org/places/<n>. GeoNames: https://sws.geonames.org/<n>/ (its RDF's
// address, slash included). Wikidata: http://www.wikidata.org/entity/Q<n> (its RDF's address, http).
const PLEIADES = /^(https?):\/\/pleiades\.stoa\.org\/places\/(\d+)(\/?)$/i;
// Part of a Pleiades place's record: a location or a name (/places/<n>/<slug>), a format (/json),
// or the place in Pleiades' own data (#this). Kept as given.
const PLEIADES_PART = /^https?:\/\/pleiades\.stoa\.org\/places\/\d+(?:\/?#this|\/[^/?#\s]+(?:\/[^?#\s]*)?)$/i;
const GEONAMES_PAGE = /^https?:\/\/(?:www\.)?geonames\.org\/(\d+)(?:\/[^?#\s]*)?$/i;
const GEONAMES_SWS = /^(https?):\/\/sws\.geonames\.org\/(\d+)(\/?)$/i;
const WIKIDATA_PAGE = /^https?:\/\/(?:www\.)?wikidata\.org\/wiki\/(Q\d+)$/;
// Any other form of the entity address: https, or without www (http or https). The canonical
// http://www.wikidata.org/entity/Q<n> matches too, and is left as it is.
const WIKIDATA_ENTITY = /^https?:\/\/(?:www\.)?wikidata\.org\/entity\/(Q\d+)$/;

/**
 * A gazetteer's address in the one form that gazetteer gives it: { iri, rules } when rewritten
 * (`rules` names the rules applied, in the order of DEVELOPERS.md's table), { iri, part } for part of
 * a Pleiades place's record, kept as given ('this' for #this, else 'part'), and { iri } for anything
 * else, unchanged. `value` is taken as given (placeAddress trims it first).
 */
export function canonicalAddress(value) {
  if (typeof value !== 'string') return { iri: value };
  let m;
  if ((m = PLEIADES.exec(value))) {
    const rules = [];
    if (m[1].toLowerCase() === 'http') rules.push('pleiades-https');
    if (m[3]) rules.push('pleiades-slash');
    return rules.length ? { iri: `https://pleiades.stoa.org/places/${m[2]}`, rules } : { iri: value };
  }
  if (PLEIADES_PART.test(value)) return { iri: value, part: /#this$/i.test(value) ? 'this' : 'part' };
  if ((m = GEONAMES_PAGE.exec(value))) return { iri: `https://sws.geonames.org/${m[1]}/`, rules: ['geonames-page'] };
  if ((m = GEONAMES_SWS.exec(value))) {
    if (m[1].toLowerCase() === 'http') return { iri: `https://sws.geonames.org/${m[2]}/`, rules: ['geonames-sws-https'] };
    return m[3] ? { iri: value } : { iri: `https://sws.geonames.org/${m[2]}/`, rules: ['geonames-https'] };
  }
  if ((m = WIKIDATA_PAGE.exec(value))) return { iri: `http://www.wikidata.org/entity/${m[1]}`, rules: ['wikidata-page'] };
  if ((m = WIKIDATA_ENTITY.exec(value))) {
    const iri = `http://www.wikidata.org/entity/${m[1]}`;
    return value === iri ? { iri: value } : { iri, rules: ['wikidata-https'] };
  }
  return { iri: value };
}

// ---- addresses that are not a place's --------------------------------------------------------------
// Checked after the canonical rules, so that every form those rules take is a place's already. On a
// gazetteer's own host, anything that is still not one of its record addresses names a list, a search
// or a map page, or is garbled (Pleiades' /places/ alone; /places/http://pleiades.stoa.org/places/1/,
// an address pasted after its own prefix; GeoNames' /maps/…, /search…, /advanced-search…): it is
// refused. A Pleiades address is a place's only as /places/<digits> (or part of one, above); a GeoNames
// address only with a numeric id as its path's first step (sws.geonames.org/<n>/about.rdf is carried
// as it is, as before). Pages of sites that are not gazetteers (Wikipedia, Google Maps and its short
// links) are carried as given, and reported: they may name the place, but no record of it.
const PLEIADES_HOST = /^pleiades\.stoa\.org$/;
const GEONAMES_HOST = /^(?:www\.|sws\.)?geonames\.org$/;
const PAGE_HOSTS = [
  (h) => h === 'wikipedia.org' || h.endsWith('.wikipedia.org'),
  (h) => h === 'goo.gl' || h === 'maps.app.goo.gl',
  (h, path) => /^(?:www\.|maps\.)?google\.com$/.test(h) && (h.startsWith('maps.') || /^\/maps(?:[/?#]|$)/.test(path)),
];
/** 'not-a-place' for an address on a gazetteer's host that names no place's record, 'web-page' for a page of a site that is not a gazetteer, else undefined. `value` has been through the canonical rules. */
function notAPlace(value) {
  if (!/^https?:\/\//i.test(value)) return undefined;
  let url;
  try { url = new URL(value); } catch { return undefined; }
  const host = url.hostname.toLowerCase().replace(/\.$/, '');
  if (PLEIADES_HOST.test(host)) return PLEIADES.test(value) || PLEIADES_PART.test(value) ? undefined : 'not-a-place';
  if (GEONAMES_HOST.test(host)) return /^\/\d+(?:\/|$)/.test(url.pathname) ? undefined : 'not-a-place';
  if (PAGE_HOSTS.some((f) => f(host, url.pathname))) return 'web-page';
  return undefined;
}

/** The note on a record whose address was rewritten: what the source wrote, and by which rules. */
export function addressNote({ from, rules = [] }) {
  return `Place address given as ${from} (${rules.length > 1 ? 'rules' : 'rule'} ${rules.join(' and ')}, ${ADDRESS_RULES})`;
}

// ---- World Historical Gazetteer -----------------------------------------------------------------
const W3ID = 'https://w3id.org/whg/id/';
const FIRST_WHG_ID = 12345678;
const CURIE = /^place:[a-z][a-z0-9_]*:\S+$/i;
const ENTITY = /^https?:\/\/(?:www\.)?whgazetteer\.org\/entity\/(place:[a-z][a-z0-9_]*:[^/?#\s]+)(?:\/(?:api\/?)?)?$/i;
const PORTAL = /^https?:\/\/(?:www\.)?whgazetteer\.org\/places\/(\d+)\/portal\/?$/i;
const STAGING = /^https?:\/\/dev\.whgazetteer\.org\//i;

/**
 * The address to carry for a place identifier, as { iri } when it is usable as it stands, { iri,
 * from, rules } when it was rewritten (`from` is what the source wrote, `rules` the rules applied:
 * addressNote words them), { iri, part } for part of a Pleiades place's record, carried as given and
 * to be reported (address-pleiades-part), { iri, page: true } for a web page that is not a gazetteer's
 * record (Wikipedia, Google Maps), carried as given and to be reported (address-web-page), or
 * { lost, value } when it must not be carried over, `lost` naming why ('address-not-a-place' |
 * 'whg-portal-record' | 'whg-staging'). Anything else passes through unchanged as { iri: value },
 * for the caller's own checks. The canonical rules come first, then the check that an address on a
 * gazetteer's host is a place's (notAPlace), then WHG's; no address matches two of them.
 */
export function placeAddress(value) {
  if (typeof value !== 'string') return { iri: value };
  const v = value.trim();
  const c = canonicalAddress(v);
  if (c.part) return { iri: v, part: c.part };
  if (c.rules) return { iri: c.iri, from: v, rules: c.rules };
  const not = notAPlace(v);
  if (not === 'not-a-place') return { lost: 'address-not-a-place', value: v };
  if (not === 'web-page') return { iri: v, page: true };
  if (CURIE.test(v)) return { iri: W3ID + v, from: v, rules: ['whg-record-id'] };
  const e = ENTITY.exec(v);
  if (e) return { iri: W3ID + e[1], from: v, rules: ['whg-entity-page'] };
  const p = PORTAL.exec(v);
  if (p && Number(p[1]) < FIRST_WHG_ID) return { lost: 'whg-portal-record', value: v };
  if (STAGING.test(v)) return { lost: 'whg-staging', value: v };
  return { iri: v };
}

// ---- addresses made from ids, through a pattern -------------------------------------------------
// A source that gives a place's id rather than its address (a TEI @key such as "pleiades:579885", a
// table's id column) is converted only through a pattern the user confirms, "…{id}…" ("{key}" in
// TEI's words), whose placeholder appears exactly once and is replaced by the id. The id must have
// the shape the gazetteer's ids have (a pattern of GAZETTEER_PATTERNS: a Pleiades id is digits) or,
// for a pattern of the user's own, only the characters an address takes unescaped (PATTERN_SHAPE);
// the address made then passes through placeAddress, as any other address does.

/** The three gazetteers whose addresses are made from their ids: each pattern, and the shape its ids have. */
export const GAZETTEER_PATTERNS = {
  // Pleiades' own tables write a place's id as its path, "/places/579885" (names.csv's and
  // locations.csv's pid): with Pleiades' pattern, a leading "/places/" is taken off the id first
  // (idPrefix). The pattern grammar cannot say https://pleiades.stoa.org{id} safely: an id straight
  // after the host could change the host, so such a pattern is refused (patternFault, 'not-web').
  pleiades: { pattern: 'https://pleiades.stoa.org/places/{id}', shape: /^\d+$/, idPrefix: '/places/' },
  geonames: { pattern: 'https://sws.geonames.org/{id}/', shape: /^\d+$/ },
  wikidata: { pattern: 'http://www.wikidata.org/entity/{id}', shape: /^Q\d+$/ },
};
/** The ids a pattern of the user's own takes. */
export const PATTERN_SHAPE = /^[A-Za-z0-9._~-]+$/;
const PLACEHOLDER = /\{(?:id|key)\}/g;
// The World Historical Gazetteer's addresses are never made from an id (a whg:<n> or a number is
// ambiguous: see the top of this file).
const WHG_HOST = /^https?:\/\/(?:[^/?#@]*\.)?whgazetteer\.org(?:[/:?#]|$)|^https?:\/\/w3id\.org\/whg(?:[/?#]|$)/i;

/** The entry of GAZETTEER_PATTERNS a pattern is ({id} or {key}, its scheme in any case), or undefined. */
function gazetteerOf(pattern) {
  const p = typeof pattern === 'string' ? lowerScheme(pattern.trim().replace(PLACEHOLDER, '{id}')) : pattern;
  return Object.values(GAZETTEER_PATTERNS).find((g) => g.pattern === p);
}
/** The shape a pattern's ids must have: the gazetteer's, for one of GAZETTEER_PATTERNS ({id} or {key}), else PATTERN_SHAPE. */
export function patternShape(pattern) {
  return gazetteerOf(pattern)?.shape || PATTERN_SHAPE;
}
/** An id as a gazetteer's pattern takes it: Pleiades' "/places/579885" is "579885" (idPrefix); any other id as it is. */
export function patternId(value, pattern) {
  const g = gazetteerOf(pattern);
  return g?.idPrefix && value.startsWith(g.idPrefix) ? value.slice(g.idPrefix.length) : value;
}

/** An address or pattern with its scheme in lower case (HTTPS://… is written https://…). */
const lowerScheme = (s) => s.replace(/^https?:/i, (m) => m.toLowerCase());
// A control character (U+0000 to U+001F, U+007F) has no place in a web address, and a URL parser drops some unseen.
const CONTROL = /[\u0000-\u001f\u007f]/;

/** Whether a pattern's placeholder stands before the end of its address's host (in the scheme, or in the host itself). */
function idBeforeHost(p) {
  const i = p.search(PLACEHOLDER);
  return i >= 0 && !/^https?:\/\/[^/?#]+[/?#]/i.test(p.slice(0, i));
}

/**
 * What is wrong with a pattern, as a code, or null: 'placeholder' (not text, or not exactly one {id}
 * or {key}), 'not-web' (it does not make a web address, or has a space or a control character, or its placeholder is not
 * after the whole of the address's scheme and host), 'whg' (it makes a World
 * Historical Gazetteer address, which is never made from an id: WHG's codes are not its records'
 * addresses). patternProblem gives the same in words.
 */
export function patternFault(pattern) {
  if (typeof pattern !== 'string' || !pattern.trim() || (pattern.match(PLACEHOLDER) || []).length !== 1) return 'placeholder';
  const p = pattern.trim();
  if (CONTROL.test(p)) return 'not-web';
  // Everything before the placeholder must be a whole scheme and host, so that no id can change the
  // host (https://{id}/… with the id whgazetteer.org would make a WHG address).
  if (idBeforeHost(p)) return 'not-web';
  const sample = p.replace(PLACEHOLDER, '1');
  let url;
  try { url = new URL(sample); } catch { return 'not-web'; }
  if (!/^https?:$/.test(url.protocol) || /\s/.test(sample) || !/^https?:\/\/[^\s/?#]+\S*$/i.test(sample)) return 'not-web';
  // WHG's host however written: a trailing dot (whgazetteer.org.) is the same host, and w3id.org's
  // path is compared decoded (%77hg is whg) with its slashes collapsed (//whg is /whg).
  const host = url.hostname.toLowerCase().replace(/\.$/, '');
  let path; try { path = decodeURIComponent(url.pathname); } catch { path = url.pathname; }
  path = path.replace(/\/+/g, '/');
  if (WHG_HOST.test(sample) || host === 'whgazetteer.org' || host.endsWith('.whgazetteer.org') || (host === 'w3id.org' && /^\/whg(\/|$)/i.test(path))) return 'whg';
  return null;
}

/**
 * What is wrong with a pattern, in words, or null when nothing is: it must be text with its
 * placeholder ({id}, or {key}) exactly once, make a web address, and not be one of the World
 * Historical Gazetteer's. The same verdicts as patternFault.
 */
export function patternProblem(pattern) {
  const fault = patternFault(pattern);
  if (!fault) return null;
  if (typeof pattern !== 'string' || !pattern.trim()) return 'the pattern is not text';
  if (fault === 'placeholder') {
    const n = (pattern.match(PLACEHOLDER) || []).length;
    return `the pattern ${pattern} has ${n ? 'more than one' : 'no'} {id} in it, where it needs one, which the id replaces`;
  }
  if (fault === 'not-web' && CONTROL.test(pattern.trim())) return `the pattern ${JSON.stringify(pattern)} has a control character in it, which no web address has`;
  if (fault === 'not-web') return idBeforeHost(pattern.trim()) && /^https?:\/\//i.test(pattern.trim())
    ? `the pattern ${pattern} puts the id in the address's host: the id must come after the address's host`
    : `the pattern ${pattern} does not make a web address (http or https)`;
  return `the pattern ${pattern} is the World Historical Gazetteer's, whose addresses are never made from an id (a number, or whg: and a number, names no one record)`;
}

/**
 * The address made from an id through a pattern (Pleiades' "/places/<n>" taken as <n>: patternId):
 * placeAddress's result for the address made (so
 * { iri }, { iri, from, rules }, { iri, part } or { lost, value }: a gazetteer's other forms become
 * its one form), or { lost: 'shape', value } when the id does not have `shape` (patternShape(pattern)
 * when none is given). whg:<n> never has a shape. A pattern that cannot be used gives
 * { error: patternFault(pattern) }; callers are expected to have refused it already.
 */
export function addressFromPattern(value, pattern, { shape } = {}) {
  const fault = patternFault(pattern);
  if (fault) return { error: fault };
  const v = patternId(typeof value === 'string' ? value.trim() : String(value ?? ''), pattern);
  const s = shape || patternShape(pattern);
  if (/^whg:/i.test(v) || !s.test(v)) return { lost: 'shape', value: v };
  // The scheme is compared in any case (HTTPS:// is https://), and written in lower case.
  return placeAddress(lowerScheme(pattern.trim()).replace(PLACEHOLDER, v));
}

// ---- several addresses for one place: the preferred one ---------------------------------------------
// A source may give one place several addresses (a <place> in a TEI list of places with an idno for
// each gazetteer, a ref with two addresses). After the canonical rules, the addresses are grouped by
// the authority each is from (one authority per gazetteer, AUTHORITIES; any other address by its host,
// without a leading "www."). Two different addresses from the same authority name two records of one
// gazetteer, and which place is meant cannot be told: the place stays ambiguous. Otherwise one address
// is preferred, by the fixed order below (gazetteers of places, then authority files, then a project's
// own, then any other host in alphabetical order), and the others are the preferred one's identity
// relations. The order is versioned with PREFERRED_RULES (DEVELOPERS.md, "Preferred authorities"):
// changing it changes which address earlier conversions are about.

/** The version of the order below, named in every note that says which address was preferred. */
export const PREFERRED_RULES = 'hermes-preferred 1';
const lowHost = (url) => url.hostname.toLowerCase().replace(/\.$/, '');
/** The authorities, in the order an address is preferred by: each with the test of a URL that is its. */
export const AUTHORITIES = [
  { key: 'pleiades', name: 'Pleiades', test: (u) => lowHost(u) === 'pleiades.stoa.org' },
  { key: 'whg', name: 'World Historical Gazetteer', test: (u) => (lowHost(u) === 'w3id.org' && /^\/whg(\/|$)/i.test(u.pathname)) || /(^|\.)whgazetteer\.org$/.test(lowHost(u)) },
  { key: 'geonames', name: 'GeoNames', test: (u) => /^(?:www\.|sws\.)?geonames\.org$/.test(lowHost(u)) },
  { key: 'tgn', name: 'Getty Thesaurus of Geographic Names', test: (u) => lowHost(u) === 'vocab.getty.edu' && /^\/tgn(\/|$)/i.test(u.pathname) },
  { key: 'wikidata', name: 'Wikidata', test: (u) => /^(?:www\.)?wikidata\.org$/.test(lowHost(u)) },
  { key: 'gnd', name: 'GND', test: (u) => lowHost(u) === 'd-nb.info' && /^\/gnd(\/|$)/i.test(u.pathname) },
  { key: 'viaf', name: 'VIAF', test: (u) => /^(?:www\.)?viaf\.org$/.test(lowHost(u)) },
  { key: 'pmb', name: 'PMB (Personen der Moderne Basis)', test: (u) => lowHost(u) === 'pmb.acdh.oeaw.ac.at' },
];

/** The authority an address is from: { key, rank } (rank its place in AUTHORITIES; any other host after them all, keyed by its host without "www."). */
export function authorityOf(iri) {
  let url;
  try { url = new URL(iri); } catch { return { key: String(iri), rank: AUTHORITIES.length }; }
  const i = AUTHORITIES.findIndex((a) => a.test(url));
  return i >= 0 ? { key: AUTHORITIES[i].key, rank: i } : { key: lowHost(url).replace(/^www\./, ''), rank: AUTHORITIES.length };
}

// Other gazetteers and authority files whose records name places (Linked Places Format's own prefixes
// among them), known here only as such: they are in no order, so AUTHORITIES and its version stand.
const OTHER_GAZETTEERS = [
  (u) => /^(?:www\.)?openstreetmap\.org$/.test(lowHost(u)) && /^\/(node|way|relation)\//.test(u.pathname),
  (u) => /^(?:[a-z-]+\.)?dbpedia\.org$/.test(lowHost(u)) && /^\/(resource|page)\//.test(u.pathname),
  (u) => lowHost(u) === 'id.loc.gov' && /^\/authorities\//.test(u.pathname),
  (u) => lowHost(u) === 'data.bnf.fr', (u) => lowHost(u) === 'data.cerl.org', (u) => lowHost(u) === 'gov.genealogy.net',
];
/** Whether an address is a known gazetteer's or authority file's, by its host (and path, where the host holds other things: the Getty's AAT is no gazetteer). */
export function isGazetteerAddress(iri) {
  let url;
  try { url = new URL(iri); } catch { return false; }
  return AUTHORITIES.some((a) => a.test(url)) || OTHER_GAZETTEERS.some((test) => test(url));
}

/**
 * One place's addresses (objects with an `iri`, already canonical and each given once): { preferred,
 * others, pages } by the order of AUTHORITIES (other hosts after them, alphabetically by host), or
 * { clash: [iri, iri, …] } when two of them are from the same authority (the first such authority's,
 * in the order given). One address is { preferred, others: [], pages: [] }.
 * A web page that is not a gazetteer's record (`page: true`, placeAddress: Wikipedia, Google Maps and
 * its short links) is never preferred, nor the object of an identity relation: it is left out of the
 * grouping and returned in `pages`, given but not used as an identifier. Only where every address is
 * a web page: one is preferred as it is (carried as given, as a lone address always was), and several
 * are a clash (which page names the place cannot be told).
 */
export function preferredAddress(addresses) {
  const pages = addresses.filter((a) => a.page);
  const ids = addresses.filter((a) => !a.page);
  if (!ids.length) return pages.length > 1 ? { clash: pages.map((a) => a.iri) } : { preferred: pages[0], others: [], pages: [] };
  const by = new Map();
  for (const a of ids) {
    const au = authorityOf(a.iri);
    const g = by.get(au.key);
    if (g) g.list.push(a); else by.set(au.key, { ...au, list: [a] });
  }
  const clash = [...by.values()].find((g) => g.list.length > 1);
  if (clash) return { clash: clash.list.map((a) => a.iri) };
  const order = [...by.values()].sort((x, y) => x.rank - y.rank || (x.key < y.key ? -1 : x.key > y.key ? 1 : 0));
  return { preferred: order[0].list[0], others: order.slice(1).map((g) => g.list[0]), pages };
}

/** The identity relations an attestation about `preferred` carries to each of `others`: the source links them, without saying how strongly. */
export function identityRelations(preferred, others) {
  return others.map((o) => ({ subject: preferred, object: o, identityType: 'unspecified' }));
}

/** The note on a record whose place had several addresses: which one it is about, and by which order. */
export function preferredNote(preferred, others) {
  return `The place has ${others.length + 1} addresses: this attestation is about ${preferred} (${PREFERRED_RULES}), with an identity relation to ${others.length > 1 ? 'each of the others' : 'the other'}: ${others.join(', ')}`;
}

/** The note on a record whose place was also given web pages that are not gazetteer records (preferredAddress's `pages`): given, not used as identifiers. */
export function pagesNote(pages) {
  return `Also given ${pages.length > 1 ? 'web pages' : 'a web page'}, not a gazetteer record and not used as an identifier (${PREFERRED_RULES}): ${pages.join(', ')}`;
}
