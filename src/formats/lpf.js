// Linked Places Format v1 (the v1.2.2 README, with v1.3's fclasses): LPF Feature <-> PLATO record.
//
// LPF is PLATO's single-object-attestation profile, so reading LPF loses almost nothing: each name,
// type, geometry and relation becomes one attestation, carrying its own when and citations. The
// few LPF things PLATO JSON has no slot for are reported as losses, never dropped silently.
// Writing LPF from PLATO is lossy by design (bundling, locators, form status, numeric certainty
// and more have no LPF slot); every loss is reported, with counts.
import { PLATO, isAbsoluteIri } from '../lib/context.js';
import { toAstronomical, toHistorical, inYearZero } from '../lib/years.js';
import { canonicalAddress } from '../engine/hermes/addresses.js';
import { list, isDenial, isAlternative, qualificationLosses, currentAttestations, isFigure, dropKeys, dropKey, isComputed, isComputedFacet, identityBundleLosses, acceptedMatches, matchProvenanceLoss, evidenceSpanLosses, isContainedIn } from './shared.js';

// The README's alias table, plus the vocabulary prefixes its own examples use.
export const LPF_PREFIXES = {
  bnf: 'https://data.bnf.fr/', cerl: 'https://data.cerl.org/thesaurus/', dbp: 'http://dbpedia.org/resource/',
  gn: 'http://www.geonames.org/', gnd: 'http://d-nb.info/gnd/', gov: 'http://gov.genealogy.net/',
  loc: 'http://id.loc.gov/authorities/subjects/', pl: 'https://pleiades.stoa.org/places/', tgn: 'http://vocab.getty.edu/page/tgn/',
  viaf: 'http://viaf.org/viaf/', wd: 'https://www.wikidata.org/wiki/', wp: 'https://wikipedia.org/wiki/',
  aat: 'http://vocab.getty.edu/aat/', gvp: 'http://vocab.getty.edu/ontology#', periodo: 'http://n2t.net/ark:/99152/',
  cc: 'https://creativecommons.org/licenses/',
};
// A GeoNames or Wikidata record (gn:2643743, wd:Q84) gets the one address its gazetteer gives it, as in
// every other reader (addresses.js), not that of the web page the alias table expands to: an address is
// permanent once a dataset is published with it. An address written in full is kept as it is.
export const expandLpf = (v) => {
  if (typeof v !== 'string') return v;
  const m = v.match(/^([a-z]+):(?!\/\/)(.*)$/);
  return m && Object.hasOwn(LPF_PREFIXES, m[1]) ? canonicalAddress(LPF_PREFIXES[m[1]] + m[2]).iri : v;
};
// Schemes of addresses that have no "//": what begins with one is a whole address, not a prefixed name.
const SCHEMES = new Set(['urn', 'tag', 'mailto', 'doi', 'info', 'ark', 'geo', 'data', 'tel', 'did']);
/** expandLpf for the reader: a prefix that is neither LPF's nor a scheme is kept as written, and reported. */
function expand(v, loss) {
  const m = typeof v === 'string' ? /^([A-Za-z][\w.-]*):(?!\/\/)\S+$/.exec(v) : null;
  if (m && !Object.hasOwn(LPF_PREFIXES, m[1]) && !SCHEMES.has(m[1].toLowerCase())) loss({ kind: 'lpf-prefix-unknown', value: v });
  return expandLpf(v);
}
export const FCLASS = { A: 'Administrative entities', H: 'Water bodies', L: 'Regions, landscape areas', P: 'Populated places', R: 'Roads, routes, rail', S: 'Sites', T: 'Terrestrial landforms' };
export const GN_CLASS = 'http://www.geonames.org/ontology#';
/** The property a description of a place is written with (an LPF feature's `descriptions`; a table's description column, hermes/columns.js). */
export const DCT_DESCRIPTION = 'http://purl.org/dc/terms/description';
const FOAF_DEPICTION = 'http://xmlns.com/foaf/0.1/depiction';
const LINK_PROPERTY = { primaryTopicOf: 'http://xmlns.com/foaf/0.1/isPrimaryTopicOf', subjectOf: 'http://purl.org/dc/terms/isReferencedBy', seeAlso: 'http://www.w3.org/2000/01/rdf-schema#seeAlso' };
const PROPERTY_LINK = Object.fromEntries(Object.entries(LINK_PROPERTY).map(([k, v]) => [v, k]));

// A year of fewer than four digits is padded to four ('921' -> '0921'); longer years (deep time,
// '-12000', since PLATO cf87b78) are kept as they are. A whole-number year is written as a string.
const pad = (s0) => {
  const s = typeof s0 === 'number' && Number.isInteger(s0) ? String(s0) : s0;
  return typeof s === 'string' && /^-?\d{1,3}$/.test(s) ? (s.startsWith('-') ? '-' + s.slice(1).padStart(4, '0') : s.padStart(4, '0')) : s;
};
// LPF's dates are ISO 8601's, in which 500 BCE is -0499; PLATO's are not (lib/years.js), so each is turned as it is read, and as it is written.
const bound = (b, which) => (b === undefined ? undefined : toHistorical(pad(typeof b === 'string' ? b : b.in ?? b[which])));
const clean = (o) => { for (const k of Object.keys(o)) if (o[k] === undefined || (Array.isArray(o[k]) && !o[k].length)) delete o[k]; return o; };

// LPF's three certainty words are PLATO's three CertaintyLevels (since PLATO 9d2c36e), so they
// round-trip as words; no number is invented for them.
const LEVEL = { certain: PLATO + 'Certain', 'less-certain': PLATO + 'LessCertain', uncertain: PLATO + 'Uncertain' };
const WORD = Object.fromEntries(Object.entries(LEVEL).map(([w, l]) => [l, w]));
/** An LPF certainty word -> { certaintyLevel } or, for a word outside LPF's three, a note. */
function level(word) {
  if (!word) return {};
  return LEVEL[word] ? { certaintyLevel: LEVEL[word] } : { certaintyNote: `LPF certainty: ${word}` };
}
/** A PLATO certainty level (or a note written by an earlier version of these tools) -> an LPF word. */
// A position's first two coordinates, or nothing when the coordinates are not a list.
const firstTwo = (c) => (Array.isArray(c) ? c.slice(0, 2) : undefined);
const certaintyWord = (lvl, note) => WORD[lvl] || (note && /LPF certainty: (certain|less-certain|uncertain)/.exec(note)?.[1]) || undefined;

/**
 * A member LPF gives as a list: given as something else, it is not read, and reported to `loss`.
 * LPF has no JSON Schema in these tools to say so, and the record made from it is valid without it.
 */
function many(x, key, loss) {
  // null, like a missing key, is nothing there (LPF writes null where it has no value); anything
  // else that is not a list was something that could not be read.
  if (x === undefined || x === null || Array.isArray(x)) return x || [];
  loss({ kind: 'lpf-not-a-list', value: key });
  return [];
}

// The members of each LPF object that the reader reads, or reports in words of its own. Any other that
// holds something is reported by its name (unread), so that nothing is dropped silently.
const READS = {
  feature: new Set(['@context', '@id', 'type', 'properties', 'geometry', 'when', 'names', 'types', 'relations', 'links', 'descriptions', 'depictions']),
  properties: new Set(['title', 'ccodes', 'fclasses']),
  when: new Set(['timespans', 'periods', 'label', 'duration', 'certainty']),
  timespan: new Set(['start', 'end']),
  period: new Set(['name', 'uri', '@id']),
  citation: new Set(['@id', 'label', 'year']),
  name: new Set(['toponym', 'lang', 'when', 'citations']),
  type: new Set(['identifier', 'label', 'sourceLabels', 'when', 'citations']),
  sourceLabel: new Set(['label']),
  geometry: new Set(['type', 'coordinates', 'geowkt', 'when', 'citations', 'certainty']),
  collection: new Set(['type', 'geometries']),
  relation: new Set(['relationType', 'relationTo', 'label', 'when', 'citations', 'certainty', 'whg_match_score']),
  link: new Set(['type', 'identifier']),
  description: new Set(['value', 'lang', 'source', '@id']),
  depiction: new Set(['@id', 'title', 'license']),
};
const holds = (v) => v !== undefined && v !== null && v !== '' && !(Array.isArray(v) && !v.length);
/** The members of `x` that hold something and are not read. */
const others = (x, kind) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.keys(x).filter((k) => !READS[kind].has(k) && holds(x[k])) : []);
/** Report them, in one line for the object, by where it stands (`path`: names, geometry.when). */
function unread(x, kind, path, loss) {
  const keys = others(x, kind);
  if (keys.length) loss({ kind: 'lpf-member', value: keys.map((k) => (path ? `${path}.${k}` : k)).join(', ') });
}

/** LPF when -> PLATO timespans; the when's certainty qualifies each of its timespans. */
function whenToPlato(when, loss) {
  if (!when) return {};
  unread(when, 'when', 'when', loss);
  for (const t of list(when.timespans)) unread(t, 'timespan', 'when.timespans', loss);
  for (const p of list(when.periods)) unread(p, 'period', 'when.periods', loss);
  const spans = many(when.timespans, 'when.timespans', loss).map((t) => {
    // "If end is omitted, the timespan is interpreted as the interval described by the start": a start in one
    // year is that year, and one between two dates is between them. A start with only one of its dates (no
    // earlier than, or no later than) describes no interval, and says nothing of the end.
    const has = (k) => t.start?.[k] !== undefined && t.start?.[k] !== null;
    const interval = typeof t.start === 'string' || typeof t.start === 'number' || has('in') || (has('earliest') && has('latest'));
    const end = t.end ?? (interval ? t.start : undefined);
    const d = clean({ startEarliest: bound(t.start, 'earliest'), startLatest: bound(t.start, 'latest'), endEarliest: bound(end, 'earliest'), endLatest: bound(end, 'latest') });
    // What only follows from the other dates (a start no later than the end's latest, an end no earlier than
    // the start's earliest), as timespanToLpf writes it where the data has no such date, is not a date given.
    if (d.startEarliest === undefined && d.startLatest === d.endLatest) delete d.startLatest;
    if (d.endLatest === undefined && d.endEarliest === d.startEarliest) delete d.endEarliest;
    return d;
  });
  for (const p of many(when.periods, 'when.periods', loss)) spans.push(clean({ label: p.name, periodoUri: expand(p.uri || p['@id'], loss) }));
  // A when that is a label alone ("Roman period") is a date in words: a timespan with that label.
  if (when.label && !spans.length) spans.push({ label: when.label });
  else if (when.label) spans[0].label = spans[0].label ? spans[0].label + '; ' + when.label : when.label;
  if (when.duration) loss({ kind: 'lpf-duration', value: when.duration });
  const c = level(when.certainty);
  if (c.certaintyLevel && spans.length) { for (const t of spans) t.qualification = { certaintyLevel: c.certaintyLevel }; return { timespans: spans }; }
  return { timespans: spans, ...c };
}
function citationsToSources(cits, loss) {
  for (const c of list(cits)) unread(c, 'citation', 'citations', loss);
  const dated = (y) => { const d = toHistorical(pad(String(y))); return { sourceLabel: d === pad(String(y)) ? String(y) : String(Number(d)), startEarliest: d, endLatest: d }; };
  return many(cits, 'citations', loss).map((c) => clean({
    ...(c['@id'] ? { '@id': expand(c['@id'], loss) } : {}), title: c.label || c['@id'] || 'untitled', authorityType: 'source',
    timespan: c.year !== undefined ? dated(c.year) : undefined,
  }));
}
function attestation(facets, when, cits, loss, extra = {}) {
  const w = whenToPlato(when, loss);
  const certaintyNote = [w.certaintyNote, extra.certaintyNote].filter(Boolean).join('; ') || undefined;
  return clean({ ...facets, timespans: w.timespans, sources: citationsToSources(cits, loss), certaintyLevel: extra.certaintyLevel || w.certaintyLevel, certaintyNote });
}

/** LPF Feature -> PLATO place-centric record. `loss(l)` receives what PLATO JSON cannot hold. */
export function featureToRecord(f, report = () => {}) {
  // What is reported by a member's name says which feature it is in.
  const loss = (l) => report(l.kind === 'lpf-member' ? { ...l, value: `${f['@id'] ?? f.properties?.title ?? 'a feature with no @id'}: ${l.value}` } : l);
  unread(f, 'feature', '', loss);
  unread(f.properties, 'properties', 'properties', loss);
  const rec = { '@id': f['@id'], label: f.properties?.title, ccodes: many(f.properties?.ccodes, 'properties.ccodes', loss), attestations: [], identityRelations: [] };
  if (rec['@id'] === undefined) delete rec['@id'];
  if (!rec.ccodes?.length) delete rec.ccodes;
  const A = rec.attestations;
  for (const c of many(f.properties?.fclasses, 'properties.fclasses', loss)) A.push({ types: [{ identifier: GN_CLASS + c, label: FCLASS[c] || c }] });
  if (f.when) A.push(attestation({}, f.when, [], loss));
  for (const n of many(f.names, 'names', loss)) {
    unread(n, 'name', 'names', loss);
    A.push(attestation({ names: [clean({ toponym: n.toponym, language: n.lang })] }, n.when, n.citations, loss));
  }
  for (const t of many(f.types, 'types', loss)) {
    unread(t, 'type', 'types', loss);
    const labels = many(t.sourceLabels, 'types.sourceLabels', loss);
    unread(labels[0], 'sourceLabel', 'types.sourceLabels', loss);
    if (labels.length > 1) loss({ kind: 'lpf-extra-source-labels', value: labels.length - 1 });
    A.push(attestation({ types: [clean({ identifier: expand(t.identifier, loss), label: t.label, sourceLabel: labels[0]?.label })] }, t.when, t.citations, loss));
  }
  const geoms = !f.geometry ? [] : f.geometry.type === 'GeometryCollection' ? many(f.geometry.geometries, 'geometry.geometries', loss) : [f.geometry];
  // A collection's own when or citations are of the shapes together, which PLATO has no place for: each
  // shape has its own attestation, and one may give another date.
  if (f.geometry?.type === 'GeometryCollection') unread(f.geometry, 'collection', 'geometry', loss);
  for (const g of geoms) {
    unread(g, 'geometry', f.geometry.type === 'GeometryCollection' ? 'geometry.geometries' : 'geometry', loss);
    const geom = clean({
      geojson: g.coordinates ? { type: g.type, coordinates: g.coordinates } : undefined,
      wkt: g.geowkt,
      reprPoint: g.type === 'Point' && Array.isArray(g.coordinates) ? g.coordinates.slice(0, 2) : undefined,
    });
    // A geometry's certainty qualifies the geometry itself.
    const gc = level(g.certainty);
    if (gc.certaintyLevel) geom.qualification = { certaintyLevel: gc.certaintyLevel };
    A.push(attestation({ geometries: [geom] }, g.when, g.citations, loss, { certaintyNote: gc.certaintyNote }));
  }
  for (const r of many(f.relations, 'relations', loss)) {
    unread(r, 'relation', 'relations', loss);
    // gvp:broaderPartitive is the authority plato:ContainedIn declares, and what the writer makes of it
    // (PLATO 1d2cf6e, #23); a gazetteer match's score has no place on a relation, and is reported.
    const given = expand(r.relationType, loss), type = given === GVP_BROADER_PARTITIVE ? PLATO + 'ContainedIn' : given;
    if (r.whg_match_score !== undefined && r.whg_match_score !== null) loss({ kind: 'lpf-match-score', value: expandLpf(r.relationTo) });
    A.push(attestation({ relations: [clean({ relatesTo: expand(r.relationTo, loss), relationType: type, relationLabel: r.label })] }, r.when, r.citations, loss,
      level(r.certainty)));
  }
  for (const l of many(f.links, 'links', loss)) {
    unread(l, 'link', 'links', loss);
    if (l.type === 'closeMatch' || l.type === 'exactMatch') rec.identityRelations.push({ subject: f['@id'], object: expand(l.identifier, loss), identityType: l.type });
    else if (LINK_PROPERTY[l.type]) A.push({ properties: [{ property: LINK_PROPERTY[l.type], label: l.type, value: expand(l.identifier, loss) }] });
    else loss({ kind: 'lpf-link-type', value: l.type });
  }
  for (const d of many(f.descriptions, 'descriptions', loss)) {
    unread(d, 'description', 'descriptions', loss);
    const a = { properties: [clean({ property: DCT_DESCRIPTION, label: 'description', value: d.value })] };
    if (d.lang) loss({ kind: 'lpf-description-language', value: d.lang });
    const src = d.source || d['@id'];
    if (src) { const iri = expand(src, loss); a.sources = [{ '@id': iri, title: iri, authorityType: 'source' }]; }
    A.push(a);
  }
  for (const d of many(f.depictions, 'depictions', loss)) {
    unread(d, 'depiction', 'depictions', loss);
    A.push({ properties: [clean({ property: FOAF_DEPICTION, label: d.title || 'depiction', value: expand(d['@id'], loss) })] });
    if (d.license) loss({ kind: 'lpf-depiction-licence', value: d.license });
  }
  if (!rec.identityRelations.length) delete rec.identityRelations;
  return rec;
}

// ---- PLATO record -> LPF Feature -------------------------------------------------------------
// What LPF holds of each PLATO object; every other key present is reported (dropKeys), including a
// key PLATO adds after this was written. The keys handled case by case are noted where they are.
const KEEPS = {
  gazetteer: new Set(['@id', 'title', 'licence', 'description', 'version', 'status', 'isVersionOf', 'previousVersion']),   // versions: versionLosses
  spatialEntity: new Set(['@id', 'label', 'ccodes', 'attestations', 'identityRelations']),
  // certaintyNote: kept only as LPF's own certainty word, written by the LPF reader
  // timespanRole: an evidence span is never written as a when (evidenceSpanLosses)
  attestation: new Set(['about', 'names', 'geometries', 'timespans', 'types', 'properties', 'relations', 'sources', 'citations', 'meta', 'certainty', 'certaintyLevel', 'certaintyNote', 'negated', 'occurrenceCount', 'occurrenceContext', 'formStatus', 'computed', 'identities', 'timespanRole']),
  name: new Set(['toponym', 'language', 'sourceLabel', 'qualification']),
  geometry: new Set(['wkt', 'geojson', 'reprPoint', 'bbox', 'role', 'sourceLabel', 'qualification']),   // reprPoint: only without a shape
  timespan: new Set(['startEarliest', 'startLatest', 'endEarliest', 'endLatest', 'label', 'sourceLabel', 'periodoUri', 'qualification']),
  type: new Set(['identifier', 'label', 'sourceLabel', 'qualification']),
  // uri: only where there is no @id; authorityType: only 'source'; timespan: one year (citationYear)
  source: new Set(['@id', 'title', 'uri', 'timespan', 'derivedFrom', 'authorityType']),
  citation: new Set(['source', 'locator', 'attributionStatus', 'citationFunction']),
  relation: new Set(['relatesTo', 'relationType', 'relationLabel']),
  identityRelation: new Set(['subject', 'object', 'identityType', 'certainty', 'basis']),
  // a description, depiction or link: label only as a depiction's title
  propertyValue: new Set(['property', 'value', 'label', 'qualification']),
};
export { KEEPS as LPF_KEEPS };

const isPlain = (x) => !!x && typeof x === 'object';
// Both dates of a bound as LPF writes them: `in` where they are one, else what is given of the two.
const dates = (earliest, latest) => (earliest === undefined && latest === undefined ? undefined : earliest === latest ? { in: earliest } : clean({ earliest, latest }));
/**
 * The four dates of a PLATO timespan as an LPF timespan that says as much, and never more; null for no
 * date at all, and 'open' for what LPF cannot say. Years BCE are written as ISO 8601 counts them.
 *   - Each date is written as what it is: a start with only its earliest is { earliest }, not { in },
 *     which would say that it began in that very year. A single date is where the earliest start and the
 *     latest end are one ("for a single year, put it in both": the tables' from and to), or a bound's two are.
 *   - LPF reads a timespan with no end as the interval of its start, so an unknown end is written: it is no
 *     earlier than the start ({ earliest }).
 *   - LPF requires a start, so an unknown start is written as no later than the end's latest date.
 *   - A start known only to be no later than a date, with no end, has nothing true to say of the end, nor an
 *     end known only to be no earlier than a date, of the start: 'open'.
 */
export function timespanToLpf(t) {
  const [se, sl, ee, el] = ['startEarliest', 'startLatest', 'endEarliest', 'endLatest'].map((k) => toAstronomical(t[k] ?? undefined));
  // (A latest start or earliest end that contradicts the single date is written, not passed over.)
  if (se !== undefined && se === el && [sl, ee].every((d) => d === undefined || d === se)) return { start: { in: se } };
  const start = dates(se, sl), end = dates(ee, el);
  if (!start && !end) return null;
  if (!start) return el === undefined ? 'open' : { start: { latest: el }, end };
  if (!end) return se === undefined ? 'open' : sl === undefined ? { start } : { start, end: { earliest: se } };
  return start.in !== undefined && start.in === end.in ? { start } : { start, end };
}
/** A timespan without its dates in the year 0, each of which is said: PLATO has no such year, and LPF's 0000 is 1 BCE. */
function withoutYearZero(t, loss) {
  const zeros = Object.keys(t).filter((k) => inYearZero(t[k]));
  if (!zeros.length) return t;
  for (const value of new Set(zeros.map((k) => t[k]))) loss({ kind: 'lpf-year-zero', value });
  return Object.fromEntries(Object.entries(t).filter(([k]) => !zeros.includes(k)));
}
/** PLATO timespans -> an LPF when; `loss` receives what the when cannot hold. */
function platoToWhen(spans, note, loss = () => {}) {
  const ts = [], periods = [], labels = [], levels = new Set();
  for (const t0 of list(spans)) {
    const t = isPlain(t0) ? withoutYearZero(t0, loss) : t0;
    dropKeys(t, 'timespan', KEEPS.timespan, loss);
    const span = timespanToLpf(t), open = span === 'open', dated = !!span && !open;
    const words = t.sourceLabel || t.label;
    if (open) loss({ kind: 'lpf-date-open', value: `${words && !t.periodoUri ? `${words}: ` : ''}${t.startLatest !== undefined && t.startLatest !== null ? `start no later than ${t.startLatest}` : `end no earlier than ${t.endEarliest}`}` });
    if (dated) ts.push(span);
    // A PeriodO period is one of the when's periods, dated or not.
    if (t.periodoUri) periods.push(clean({ name: t.label, uri: t.periodoUri }));
    else if (!dated) { if (!open && (words || t.qualification?.certaintyLevel)) loss({ kind: 'lpf-undated', value: words || t.qualification.certaintyLevel }); continue; }
    // The when has one label: the date as the source wrote it, and any period's name, joined.
    for (const l of [t.sourceLabel, t.periodoUri ? undefined : t.label]) if (l && !labels.includes(l)) labels.push(l);
    levels.add(t.qualification?.certaintyLevel ?? undefined);
  }
  if (!ts.length && !periods.length) return undefined;
  // The when has one certainty, of all its dates: where they differ (or some have none), none is written.
  if (levels.size > 1) loss({ kind: 'lpf-when-certainty', value: labels.join('; ') || undefined });
  return clean({ timespans: ts, periods, label: labels.join('; ') || undefined, certainty: levels.size > 1 ? undefined : certaintyWord([...levels][0], note) });
}
/** The whens of several attestations that date the place itself, as the one a feature has: every date, period and label, and the certainty where all agree on it. */
function joinWhens(whens, loss) {
  if (whens.length === 1) return whens[0];
  const labels = [...new Set(whens.map((w) => w.label).filter(Boolean))].join('; ') || undefined, levels = new Set(whens.map((w) => w.certainty));
  if (levels.size > 1) loss({ kind: 'lpf-when-certainty', value: labels });
  return clean({ timespans: whens.flatMap((w) => w.timespans || []), periods: whens.flatMap((w) => w.periods || []), label: labels, certainty: levels.size > 1 ? undefined : whens[0].certainty });
}
/** A cited source's date as LPF's one citation year; the rest of the date is reported. */
function citationYear(ts, loss) {
  if (!ts || typeof ts !== 'object') return undefined;
  ts = withoutYearZero(ts, loss);
  const year = (d) => (typeof d === 'string' ? /^(-?\d{4,})(?:-|$)/.exec(d)?.[1] : undefined);
  // One year only where the source gives one: its earliest and latest dates are both in it.
  const from = year(ts.startEarliest), y = from !== undefined && from === year(ts.endLatest) ? from : undefined;
  for (const k of Object.keys(ts)) {
    if (ts[k] === undefined || ts[k] === null) continue;
    if (k === 'startEarliest' && y && y === ts.startEarliest) continue;
    if (k === 'endLatest' && y && ts.endLatest === y) continue;
    if (k === 'qualification' && typeof ts[k] === 'object') { for (const q of Object.keys(ts[k])) if (ts[k][q] !== undefined && ts[k][q] !== null) loss({ kind: 'dropped', key: `source.timespan.qualification.${q}` }); continue; }
    loss({ kind: 'dropped', key: `source.timespan.${k}` });
  }
  return y !== undefined ? Number(toAstronomical(y)) : undefined;
}
function platoToCitations(a, loss) {
  const out = [];
  const cited = new Map();
  const asObject = (s) => (typeof s === 'string' ? { '@id': s } : s || {});
  const keyOf = (s) => s['@id'] || s.title;
  for (const c of list(a.citations)) cited.set(keyOf(asObject(c.source)), c);
  // Every source the attestation names, in `sources` or only in a citation, once each; where one is
  // named both by address and in full, the fuller description is kept.
  const all = new Map();
  for (const s0 of [...list(a.sources), ...list(a.citations).map((c) => c.source)]) {
    if (!s0) continue;
    const s = asObject(s0), k = keyOf(s), prev = all.get(k);
    if (!prev || Object.keys(s).length > Object.keys(prev).length) all.set(k, s);
  }
  for (const c of list(a.citations)) dropKeys(c, 'citation', KEEPS.citation, loss);
  for (const [k, s] of all) {
    const c = cited.get(k);
    if (c?.attributionStatus) loss({ kind: 'attribution-status' });
    if (c?.citationFunction) loss({ kind: 'citation-function' });
    dropKeys(s, 'source', KEEPS.source, loss);
    if (s.uri && s['@id'] && s.uri !== s['@id']) dropKey('source', 'uri', loss);
    if (s.authorityType && s.authorityType !== 'source') dropKey('source', 'authorityType', loss);
    const year = citationYear(s.timespan, loss);
    if (s.derivedFrom) loss({ kind: 'source-derivation' });
    out.push(clean({ label: [s.title || s['@id'], c?.locator].filter(Boolean).join(', '), year, '@id': s['@id'] || s.uri }));
  }
  return out;
}

/**
 * The FeatureCollection's own members from a PLATO document header. LPF's context maps `@id`,
 * `title` (dct:title), `license` (dct:license) and `descriptions` (dct:description, as on a feature:
 * objects with a `value`); it has no term for a contributor. `loss` receives the rest.
 */
export function collectionHead(gazetteer, loss = () => {}) {
  const g = gazetteer && typeof gazetteer === 'object' ? gazetteer : {};
  dropKeys(g, 'gazetteer', KEEPS.gazetteer, loss);
  return clean({ '@id': g['@id'], title: g.title, license: g.licence, descriptions: g.description ? [{ value: g.description }] : undefined });
}
/**
 * The PLATO gazetteer header from a FeatureCollection's own members (collectionHead's inverse).
 * LPF's license may be prose ("… released under a Creative Commons Attribution-NonCommercial 4.0
 * International License", as DEEP writes it); PLATO's licence must be a web address, so prose is
 * reported to `loss` and not put where an address belongs. An LPF short form (cc:by/4.0/) expands.
 */
export function collectionToGazetteer(fc, fallbackTitle, loss = () => {}) {
  const d = many(fc.descriptions, 'descriptions', loss).map((x) => (typeof x === 'string' ? x : x?.value)).find((x) => typeof x === 'string');
  let licence;
  if (typeof fc.license === 'string' && fc.license.trim()) {
    const x = expandLpf(fc.license.trim());
    if (isAbsoluteIri(x) && !/\s/.test(x)) licence = x; else loss({ kind: 'lpf-licence-text', value: fc.license });
  }
  return clean({ '@id': fc['@id'] || fc.id, title: typeof fc.title === 'string' && fc.title ? fc.title : fallbackTitle, description: d, licence });
}

// ---- regions matched to a gazetteer (PLATO 1d2cf6e, #23) -----------------------------------------
// The dataset says a place is ContainedIn a region minted from its own data; a reviewer's attestation
// says that region is the gazetteer's (an identity, closeMatch or exactMatch), and its promotedFrom
// names the Candidate, in a candidate set published apart, that holds the matching software's score.
// LPF writes the two as one relation, as WHG does: gvp:broaderPartitive, whose relationTo is the
// identity's object, certainty the reviewer's level, whg_match_score the Candidate's score and label
// the region's name. A region assigned by hand (ContainedIn straight at the gazetteer, or at a region
// with no current match) is written as it stands. Where the writer cannot tell (several current
// matches, a score it was not given), it writes no guess and reports it.
const BROADER_PARTITIVE = 'gvp:broaderPartitive', GVP_BROADER_PARTITIVE = LPF_PREFIXES.gvp + 'broaderPartitive';
const SAME_PLACE = new Set(['exactMatch', 'closeMatch']);
/** A record's label, which names a region only where it has no current name attestation (RegionIndex). */
export const regionLabel = (rec) => (typeof rec?.label === 'string' && rec.label) || undefined;

// A match an attestation accepts: its provenance is reported once, for the attestation (matchProvenanceLoss).
const MATCH_KEEPS = new Set(['subject', 'object', 'identityType', 'certainty', 'basis', 'source', 'assertedBy', 'promotedFrom']);
/**
 * What the whole document says of the regions its places are ContainedIn, gathered before any feature
 * is written (a region's match may come anywhere in the file): the attestations bundling identities
 * from each region, reduced to what is needed here, and the region's name; then the scores of the
 * Candidates they were promoted from, from the candidate sets given (setCandidates).
 */
export class RegionIndex {
  constructor() { this.named = new Set(); this.matches = new Map(); this.names = new Map(); this.labels = new Map(); this.targets = new Set(); this.candidates = null; this.cache = new Map(); }
  /** Gather from the attestations of the record `subject`, whose name (regionLabel) is `label`. */
  add(attestations, subject, label) {
    for (const a of list(attestations)) {
      if (!a || typeof a !== 'object') continue;
      for (const r of list(a.relations)) if (r && isContainedIn(r.relationType) && typeof r.relatesTo === 'string') this.targets.add(r.relatesTo);
      if (!Array.isArray(a.identities)) continue;
      const own = new Map();   // region -> this attestation, with that region's identities only
      for (const ir of a.identities) {
        if (!ir || typeof ir !== 'object' || typeof ir.object !== 'string') continue;
        const region = typeof ir.subject === 'string' ? ir.subject : typeof a.about === 'string' ? a.about : subject;
        if (typeof region !== 'string') continue;
        if (!own.has(region)) own.set(region, { '@id': a['@id'], negated: a.negated, certaintyLevel: a.certaintyLevel, identities: [] });
        own.get(region).identities.push({ object: ir.object, identityType: ir.identityType, promotedFrom: ir.promotedFrom });
      }
      for (const [region, stub] of own) (this.matches.get(region) || this.matches.set(region, []).get(region)).push(stub);
    }
    // A name is kept only for a region some place is ContainedIn (or one with a match, which may be), so
    // that the index stays small on a large file. A region met before the places in it is named by
    // nameLater(), on a second reading of the file.
    if (typeof subject !== 'string' || (!this.targets.has(subject) && !this.matches.has(subject))) return;
    this.named.add(subject);
    this.nameRecord(attestations, subject, label);
  }
  /** Keep the name of `subject` from its label and its name attestations. */
  nameRecord(attestations, subject, label) {
    if (label) this.labels.set(subject, label);
    // Its name attestations, reduced to what says whether each is current, and the first toponym.
    for (const a of list(attestations)) {
      if (!a || typeof a !== 'object' || (typeof a.about === 'string' && a.about !== subject)) continue;
      const toponym = list(a.names).find((n) => typeof n?.toponym === 'string' && n.toponym)?.toponym;
      if (toponym) (this.names.get(subject) || this.names.set(subject, []).get(subject)).push({ '@id': a['@id'], negated: a.negated, toponym });
    }
  }
  /**
   * The regions some place is ContainedIn whose record, if the file has one, came before every place in
   * them, and so was not named by add(): a second reading names them (nameLater). Empty when none.
   */
  unnamed() { return new Set([...this.targets].filter((t) => !this.named.has(t))); }
  /** Name `subject` if unnamed() listed it: from the second reading of the file. */
  nameLater(attestations, subject, label, wanted) {
    if (typeof subject === 'string' && wanted.has(subject) && !this.named.has(subject)) { this.named.add(subject); this.nameRecord(attestations, subject, label); }
  }
  /**
   * Keep only what concerns the regions some place is ContainedIn; returns the Candidates wanted:
   * those every match of the document was promoted from, a place's as well as a region's, since
   * each match is written as a link with its Candidate's score where one is found (recordToFeature).
   */
  prune() {
    const wanted = new Set();
    for (const stubs of this.matches.values()) for (const s of stubs) for (const ir of s.identities) if (typeof ir.promotedFrom === 'string') wanted.add(ir.promotedFrom);
    for (const m of [this.matches, this.names, this.labels]) for (const k of [...m.keys()]) if (!this.targets.has(k)) m.delete(k);
    return wanted;
  }
  /**
   * The score of the Candidate the match `ir` of `subject` was promoted from, when the sets given
   * hold it, for this very pair (either way round), with one score: else undefined, and no guess.
   */
  scoreOf(subject, ir) {
    const c = typeof ir?.promotedFrom === 'string' ? this.candidates?.get(ir.promotedFrom) : undefined;
    if (!c || c.conflict || typeof c.score !== 'number') return undefined;
    return (c.subject === subject && c.object === ir.object) || (c.subject === ir.object && c.object === subject) ? c.score : undefined;
  }
  /**
   * True when attestation `a` of record `id` is a current match whose certainty level the region's
   * gvp:broaderPartitive carries, so that the level is written, not dropped.
   */
  carries(id, a, withdrawn) {
    if (!this.targets.has(id) || typeof a?.['@id'] !== 'string' || !a.certaintyLevel) return false;
    const m = this.resolve(id, withdrawn);
    return !!(m.relationTo && m.from?.has(a['@id']) && m.certaintyLevel === a.certaintyLevel && WORD[a.certaintyLevel]);
  }
  /** The Candidates found in the sets given: @id -> { subject, object, score }; null when none were given. */
  setCandidates(found) { this.candidates = found; this.cache.clear(); }
  /**
   * What the document says of `region` now: { label, relationTo?, certaintyLevel?, score?, several?,
   * noScore?, certaintyDiffers? }. Only the current state counts: an attestation the document
   * withdraws (`withdrawn`, as for every attestation the writer leaves out) or a denial is not a match.
   */
  resolve(region, withdrawn) {
    if (this.cache.has(region)) return this.cache.get(region);
    // WHG's label is the region's name (Surrey), not its display label (Surrey (England)): the toponym of a
    // current name attestation, not denied, first; the record's label only where there is none.
    const named = currentAttestations({ attestations: this.names.get(region) || [] }, withdrawn, () => {}).find((a) => !isDenial(a));
    const out = { label: named?.toponym || this.labels.get(region) };
    const live = currentAttestations({ attestations: this.matches.get(region) || [] }, withdrawn, () => {}).filter((a) => !isDenial(a));
    const same = live.flatMap((a) => a.identities.filter((ir) => SAME_PLACE.has(ir.identityType)).map((ir) => ({ a, ir })));
    const objects = [...new Set(same.map((x) => x.ir.object))];
    if (objects.length > 1) out.several = objects;
    else if (objects.length === 1) {
      out.relationTo = objects[0];
      out.from = new Set(same.map((x) => x.a['@id']).filter((id) => typeof id === 'string'));
      const levels = [...new Set(same.map((x) => x.a.certaintyLevel ?? null))];
      if (levels.length === 1) out.certaintyLevel = levels[0] ?? undefined; else out.certaintyDiffers = true;
      // A score only from a Candidate for this pair (either way round, as promotedFrom allows), and only
      // when every match promoted from one agrees on it; never a score found for another pair.
      const promoted = [...new Set(same.map((x) => x.ir.promotedFrom).filter((p) => typeof p === 'string'))];
      const scores = new Set();
      for (const p of promoted) {
        const c = this.candidates?.get(p);
        const pair = c && ((c.subject === region && c.object === out.relationTo) || (c.subject === out.relationTo && c.object === region));
        if (pair && c.conflict) { out.noScore = p; out.noScoreKind = 'region-match-score-conflict'; break; }
        if (pair && typeof c.score !== 'number') { out.noScore = p; out.noScoreKind = 'region-match-unscored'; break; }
        if (pair) scores.add(c.score); else { out.noScore = p; break; }
      }
      if (!out.noScore && scores.size === 1) out.score = [...scores][0];
      else if (!out.noScore && scores.size > 1) out.noScore = promoted[0];
    }
    this.cache.set(region, out);
    return out;
  }
}

/** One ContainedIn of attestation `a`, as LPF's gvp:broaderPartitive (see RegionIndex above). */
function containment(r, a, when, cits, regions, withdrawn, loss) {
  const m = regions ? regions.resolve(r.relatesTo, withdrawn) : {};
  const own = certaintyWord(a.certaintyLevel, a.certaintyNote);
  const rel = { relationType: BROADER_PARTITIVE, relationTo: r.relatesTo, label: r.relationLabel || m.label, when, citations: cits.length ? cits : undefined, certainty: own };
  if (m.several) loss({ kind: 'region-match-several', value: r.relatesTo });
  if (m.relationTo) {
    rel.relationTo = m.relationTo;
    rel.certainty = certaintyWord(m.certaintyLevel);
    if (m.certaintyLevel && !rel.certainty) loss({ kind: 'certainty-level', value: m.certaintyLevel });
    if (m.certaintyDiffers) loss({ kind: 'region-match-certainty', value: r.relatesTo });
    // The containment's own certainty has no place beside the reviewer's.
    if (own && own !== rel.certainty) loss({ kind: 'region-containment-certainty', value: a['@id'] || r.relatesTo });
    if (m.score !== undefined) rel.whg_match_score = m.score;
    else if (m.noScore) loss({ kind: m.noScoreKind || 'region-match-no-score', value: m.noScore });
  }
  return clean(rel);
}

// A language tag as LPF takes one (BCP 47, well formed: en, de-Arab-AR, ar-Latn-x-ijmes).
const LANGUAGE_TAG = /^[A-Za-z]{2,8}(-[A-Za-z0-9]{1,8})*$/;
/**
 * A PLATO name as LPF's toponym and lang. WHG's delimited format writes a name with its language as
 * name@language (Livorno@it), and a name with none may be left with the "@" alone (Qanawat@): a
 * table read without that convention carries both into the toponym. Written as they stand, the first
 * is a name with no language, and the second a toponym WHG's schema refuses. So a toponym ending
 * "@" is written without it, and one ending "@" and a well-formed language tag, where the name has
 * no language of its own (or has that one), is written as the name and its language. Each is reported.
 * An empty language is no language.
 */
export function nameAndLanguage(n, loss = () => {}) {
  const language = typeof n.language === 'string' && n.language.trim() ? n.language : undefined;
  const t = n.toponym;
  if (typeof t !== 'string' || !t.includes('@')) return { toponym: t, lang: language };
  const at = t.lastIndexOf('@'), name = t.slice(0, at).trim(), tag = t.slice(at + 1).trim();
  if (!name) return { toponym: t, lang: language };
  if (!tag) { loss({ kind: 'lpf-name-at-no-language', value: t }); return { toponym: name, lang: language }; }
  if (LANGUAGE_TAG.test(tag) && (!language || language.toLowerCase() === tag.toLowerCase())) { loss({ kind: 'lpf-name-at-language', value: t }); return { toponym: name, lang: language || tag }; }
  return { toponym: t, lang: language };
}

/**
 * An LPF v1 feature, as these tools write one, as Linked Places Format v2 holds it (the World Historical
 * Gazetteer's schema, src/vendor/whg-lpf_v2.0.json): the same members, with a citation's year a string
 * where v1 has a number. Nothing is added: a place with no kind or no date is written without one, and
 * src/formats/whg-lpf-check.js says that WHG would refuse it. The feature given is changed and returned.
 */
export function featureToV2(f) {
  const walk = (x) => {
    if (Array.isArray(x)) { for (const v of x) walk(v); return; }
    if (!x || typeof x !== 'object') return;
    for (const k of Object.keys(x)) {
      if (k === 'coordinates') continue;
      if (k === 'citations' && Array.isArray(x[k])) { for (const c of x[k]) if (c && typeof c.year === 'number') c.year = String(c.year); }
      else walk(x[k]);
    }
  };
  walk(f);
  return f;
}
/** The context a Linked Places Format v2 collection names: the one WHG's schema gives as its own. */
export const LPF2_CONTEXT = 'https://whgazetteer.org/schema/lpo_v2.0.jsonld';

/**
 * A match with a record of a gazetteer WHG holds (https://w3id.org/whg/id/place:pl:423025), as that gazetteer's own
 * address (https://pleiades.stoa.org/places/423025), or undefined where there is none to make: the gazetteer is
 * not one whose records are addressed by the id WHG keeps (these four are: the id after the code is the
 * gazetteer's own), or the id is not the shape that gazetteer's ids have. The one form each gives (hermes/addresses.js).
 */
const WHG_RECORD = /^https:\/\/w3id\.org\/whg\/id\/place:([a-z]+):([^/#?\s]+)$/;
const AUTHORITY = { pl: [/^\d+$/, 'https://pleiades.stoa.org/places/'], wd: [/^Q\d+$/, 'http://www.wikidata.org/entity/'],
  gn: [/^\d+$/, 'https://sws.geonames.org/', '/'], tgn: [/^\d+$/, 'http://vocab.getty.edu/tgn/'] };
export function authorityAddress(iri) {
  const m = typeof iri === 'string' ? WHG_RECORD.exec(iri) : null;
  const a = m && Object.hasOwn(AUTHORITY, m[1]) ? AUTHORITY[m[1]] : null;
  return a && a[0].test(m[2]) ? `${a[1]}${m[2]}${a[2] || ''}` : undefined;
}

/**
 * PLATO place-centric record -> LPF Feature; `loss(l)` receives what LPF cannot hold. `withdrawn`
 * (attestation @id -> 'retracted' | 'superseded') is what the rest of the document withdraws or
 * replaces: LPF has no meta-attestations, so it shows the current state and leaves those out.
 * `regions` (a RegionIndex) is what the document says of the regions its places are ContainedIn;
 * without it, a ContainedIn is written as it stands.
 */
export function recordToFeature(rec, idrs = [], loss = () => {}, withdrawn = null, regions = null, { authorityLinks = false, note = () => {} } = {}) {
  // With authorityLinks, a match with a record WHG holds of Pleiades, Wikidata, GeoNames or Getty TGN is linked at that
  // gazetteer's own address (authorityAddress); `note` is told of each, so that the report says so.
  const linkTo = (iri) => { const a = authorityLinks ? authorityAddress(iri) : undefined; if (a) note('authority-link', `${iri} → ${a}`); return a || iri; };
  const f = { '@id': rec['@id'], type: 'Feature', properties: clean({ title: rec.label, ccodes: rec.ccodes?.length ? rec.ccodes : undefined }), names: [], types: [], relations: [], links: [], descriptions: [], depictions: [] };
  const geoms = [], fclasses = [], whens = [], matched = [];
  dropKeys(rec, 'spatialEntity', KEEPS.spatialEntity, loss);
  for (const whole of currentAttestations(rec, withdrawn, loss)) {
    // A computed value (plato:computed) is not evidence, and LPF cannot mark one: written, it would
    // read as a source's statement. A computed attestation or facet is left out, and reported.
    if (isComputed(whole)) { loss({ kind: 'computed', value: whole['@id'] || rec['@id'] }); continue; }
    const a = { ...whole };
    for (const k of ['names', 'geometries', 'types', 'properties', 'timespans']) {
      if (!Array.isArray(a[k]) || !a[k].some(isComputedFacet)) continue;
      loss({ kind: 'computed', value: `${whole['@id'] || rec['@id']} (${k})` });
      a[k] = a[k].filter((f) => !isComputedFacet(f));
    }
    // An evidence span (timespanRole EvidenceSpan) dates the documents, not the place: as a when it
    // would date the place, so it is left out, and reported (PLATO 7720890, #20).
    evidenceSpanLosses(a, whole['@id'] || rec['@id'], loss);
    dropKeys(a, 'attestation', KEEPS.attestation, loss);
    // The matches an attestation accepts (a review's decisions) are links of the place, one for each
    // identity (D3, 13 November 2026): exactMatch where the review recorded one, closeMatch otherwise,
    // with the Candidate's score (whg_match_score, as on a region's broaderPartitive) where the
    // candidate sets given hold it. What a link cannot say is reported: who decided, from which
    // candidate, and that a bundle was made together (matchProvenanceLoss). In a denial the
    // identities say that two places are not the same, and are left out (identityBundleLosses), as
    // are those about another place than this one.
    const matches = acceptedMatches(a, rec['@id'], rec['@id']);
    for (const { ir } of matches) matched.push({ ir, score: regions?.scoreOf(rec['@id'], ir) });
    if (matches.length) matchProvenanceLoss(a, rec['@id'], loss);
    const bundled = identityBundleLosses(a, rec['@id'], loss, matches.length);
    // LPF cannot say that a source denies something: a denial written as LPF would assert what its
    // source says is not so. It is left out, and reported (PLATO cf87b78).
    if (isDenial(a)) { if (!bundled) loss({ kind: 'denial', value: rec['@id'] }); continue; }
    const when = platoToWhen(a.timespans, a.certaintyNote, loss);
    // A note on certainty is kept only as LPF's own certainty word, which the LPF reader writes.
    if (a.certaintyNote && !/^LPF certainty: (certain|less-certain|uncertain)$/.test(a.certaintyNote)) dropKey('attestation', 'certaintyNote', loss);
    const cits = platoToCitations(a, loss);
    const facets = ['names', 'geometries', 'types', 'relations', 'properties'].filter((k) => a[k]?.length);
    if (facets.length > 1) loss({ kind: 'bundled-attestation', value: facets.join('+') });
    if (a.formStatus) loss({ kind: 'form-status', value: a.formStatus.replace(PLATO, '') });
    if (a.occurrenceContext) loss({ kind: 'occurrence-context', value: a.occurrenceContext.replace(PLATO, '') });
    if (a.occurrenceCount !== undefined) loss({ kind: 'occurrence-count' });
    if (a.certainty !== undefined) loss({ kind: 'numeric-certainty' });
    // LPF has certainty on a when, a geometry and a relation only.
    if (a.certaintyLevel && !a.geometries?.length && !a.relations?.length && !regions?.carries(rec['@id'], a, withdrawn)) loss({ kind: 'certainty-level', value: a.certaintyLevel.replace(PLATO, '') });
    else if (a.certaintyLevel && !WORD[a.certaintyLevel]) loss({ kind: 'certainty-level', value: a.certaintyLevel });
    // Alternative readings are written, each as its own claim: that at most one is right is lost,
    // and said so in its own words, since it changes what the output claims.
    if (a.meta) loss(isAlternative(a.meta) ? { kind: 'alternative-readings', value: a['@id'] } : { kind: 'meta-attestation' });
    for (const t of list(a.timespans)) qualificationLosses(t.qualification, ['certaintyLevel'], loss);
    // What has neither a when nor citations in LPF loses the date and the sources its attestation gives it,
    // unless a name, type, location or relation of the same attestation carries them.
    const carried = !!(a.names?.length || a.geometries?.length || list(a.types).some((t) => !t.identifier?.startsWith(GN_CLASS)) || list(a.relations).some((r) => typeof r?.relatesTo === 'string' && r.relatesTo));
    const undatedPart = (part, kept = 0) => {
      if (carried) return;
      if (when) loss({ kind: 'lpf-part-date', value: `${rec['@id'] ?? rec.label}: ${part}` });
      if (cits.length > kept) loss({ kind: 'lpf-part-source', value: `${rec['@id'] ?? rec.label}: ${part}` });
    };
    if (!facets.length && when) { whens.push(when); if (cits.length) loss({ kind: 'lpf-part-source', value: `${rec['@id'] ?? rec.label}: when` }); continue; }
    for (const n of list(a.names)) {
      qualificationLosses(n.qualification, [], loss);
      if (n.sourceLabel) loss({ kind: 'source-label' });
      dropKeys(n, 'name', KEEPS.name, loss);
      const { toponym, lang } = nameAndLanguage(n, loss);
      f.names.push(clean({ toponym, lang, citations: cits.length ? cits : undefined, when }));
    }
    for (const t of list(a.types)) {
      qualificationLosses(t.qualification, [], loss);
      dropKeys(t, 'type', KEEPS.type, loss);
      if (t.identifier?.startsWith(GN_CLASS)) { fclasses.push(t.identifier.slice(GN_CLASS.length)); undatedPart('fclasses'); continue; }
      f.types.push(clean({ identifier: t.identifier, label: t.label, sourceLabels: t.sourceLabel ? [{ label: t.sourceLabel }] : undefined, when, citations: cits.length ? cits : undefined }));
    }
    for (const g of list(a.geometries)) {
      const gl = g.qualification?.certaintyLevel;
      qualificationLosses(g.qualification, ['certaintyLevel'], loss);
      if (g.sourceLabel) loss({ kind: 'source-label' });
      if (g.role) loss({ kind: 'geometry-role' });
      dropKeys(g, 'geometry', KEEPS.geometry, loss);
      // A representative point beside a shape has no place of its own in a GeoJSON geometry.
      if (g.geojson && g.reprPoint && !(g.geojson.type === 'Point' && JSON.stringify(firstTwo(g.geojson.coordinates)) === JSON.stringify(g.reprPoint))) dropKey('geometry', 'reprPoint', loss);
      const lg = g.geojson ? { ...g.geojson } : g.reprPoint ? { type: 'Point', coordinates: g.reprPoint } : {};
      if (g.bbox) lg.bbox = g.bbox;   // a GeoJSON member, which LPF's context maps
      if (g.wkt) lg.geowkt = g.wkt;
      if (when) lg.when = when;
      if (cits.length) lg.citations = cits;
      const c = certaintyWord(gl || a.certaintyLevel, a.certaintyNote); if (c) lg.certainty = c;
      geoms.push(lg);
    }
    // LPF's relationTo is required: a relation named only by its label (PLATO 7720890, #18: "in the
    // Delta") has no target address, so it is left out whole, and reported once.
    const targeted = [];
    for (const r of list(a.relations)) {
      if (!r || typeof r.relatesTo !== 'string' || !r.relatesTo) { loss({ kind: 'relation-without-target', value: r?.relatedLabel || rec['@id'] }); continue; }
      dropKeys(r, 'relation', KEEPS.relation, loss);
      targeted.push(r);
    }
    for (const r of targeted) f.relations.push(isContainedIn(r.relationType) ? containment(r, a, when, cits, regions, withdrawn, loss) : clean({ relationType: r.relationType, relationTo: r.relatesTo, label: r.relationLabel, when, citations: cits.length ? cits : undefined, certainty: certaintyWord(a.certaintyLevel, a.certaintyNote) }));
    for (const p of list(a.properties)) {
      if (isFigure(p)) { loss({ kind: 'statistical-figure', value: p['@id'] || p.label || p.property }); continue; }
      qualificationLosses(p.qualification, [], loss);
      const lpfKind = p.property === DCT_DESCRIPTION ? 'description' : p.property === FOAF_DEPICTION ? 'depiction' : PROPERTY_LINK[p.property];
      if (!lpfKind) { loss({ kind: 'property-value', value: p.label || p.property }); continue; }
      dropKeys(p, 'propertyValue', KEEPS.propertyValue, loss);
      // A label is a depiction's title; on a description or a link it is only the property's name.
      if (p.label && lpfKind !== 'depiction' && p.label !== lpfKind) dropKey('propertyValue', 'label', loss);
      // A description names one source, by its address alone.
      const named = lpfKind === 'description' && cits.length === 1 && cits[0]['@id'] && cits[0].year === undefined && (cits[0].label === undefined || cits[0].label === cits[0]['@id']);
      undatedPart(lpfKind === 'description' ? 'descriptions' : lpfKind === 'depiction' ? 'depictions' : 'links', named ? 1 : 0);
      if (lpfKind === 'description') f.descriptions.push(clean({ value: String(p.value), source: cits[0]?.['@id'] }));
      else if (lpfKind === 'depiction') f.depictions.push(clean({ '@id': String(p.value), title: p.label !== 'depiction' ? p.label : undefined }));
      else f.links.push({ type: lpfKind, identifier: String(p.value) });
    }
  }
  for (const ir of [...list(rec.identityRelations), ...idrs]) {
    dropKeys(ir, 'identityRelation', KEEPS.identityRelation, loss);
    if (ir.identityType === 'exactMatch' || ir.identityType === 'closeMatch') f.links.push({ type: ir.identityType, identifier: linkTo(ir.object) });
    else { f.links.push({ type: 'closeMatch', identifier: linkTo(ir.object) }); loss({ kind: 'identity-type', value: ir.identityType }); }
    if (ir.certainty !== undefined || ir.basis) loss({ kind: 'identity-certainty-or-basis' });
  }
  // The matches its attestations accept, after those stated on their own; one the record already
  // states with the same type is not written twice (its score is added, if it had none).
  for (const { ir, score } of matched) {
    dropKeys(ir, 'identityRelation', MATCH_KEEPS, loss);
    const type = ir.identityType === 'exactMatch' ? 'exactMatch' : 'closeMatch';
    if (ir.identityType !== 'exactMatch' && ir.identityType !== 'closeMatch') loss({ kind: 'identity-type', value: ir.identityType });
    if (ir.certainty !== undefined || ir.basis) loss({ kind: 'identity-certainty-or-basis' });
    const object = linkTo(ir.object);
    const same = f.links.find((l) => l.type === type && l.identifier === object);
    if (same) { if (score !== undefined && same.whg_match_score === undefined) same.whg_match_score = score; continue; }
    f.links.push(score === undefined ? { type, identifier: object } : { type, identifier: object, whg_match_score: score });
  }
  if (fclasses.length) f.properties.fclasses = [...new Set(fclasses)];
  else loss({ kind: 'lpf-fclasses-missing' });
  if (whens.length) f.when = joinWhens(whens, loss);
  f.geometry = !geoms.length ? null : geoms.length === 1 ? geoms[0] : { type: 'GeometryCollection', geometries: geoms };
  for (const k of ['names', 'types', 'relations', 'links', 'descriptions', 'depictions']) if (!f[k].length) delete f[k];
  return f;
}
