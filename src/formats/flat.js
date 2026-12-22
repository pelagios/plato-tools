// One flat table of a PLATO dataset: one row for each place, to open in a spreadsheet. The ten
// spreadsheet tables (tables.js) hold a place's names, locations and matches in sheets of their own,
// which a reader must join; this is the summary a scholar asks for instead: what their own table said
// of each place, and what became of it (its match, its location and where that came from).
//
// It is a summary, not a format to read back: it holds one location, one pair of dates and the
// matches of each place, and says in the report what it leaves out. Everything in it is what the
// dataset records, and nothing more. In particular a dataset records the matches made, never the
// places a reviewer skipped, or looked up and found nothing for (those are in the review's work file
// alone), so a place with no match says only that: "no match recorded".
import Papa from 'papaparse';
import { list, isDenial, isComputed, isComputedFacet, currentAttestations, acceptedMatches, identityBundleLosses, datesTheEvidence, isContainedIn } from './shared.js';
import { geojsonToWkt, runsAsFormula } from './tables.js';
import { DCT_DESCRIPTION } from './lpf.js';
import { reprPointOf } from '../engine/chora/geo.js';
import { AUTHORITIES, authorityOf } from '../engine/hermes/addresses.js';

/** The columns before a table's own (those its notes keep), and those after them. */
export const FLAT_BEFORE = ['place_id', 'label', 'alternative_names', 'kind'];
export const FLAT_AFTER = ['notes', 'start', 'end', 'match_status', 'match_id', 'matches_count', 'match_source', 'match_given_by', 'lat', 'lon', 'geometry_wkt', 'geometry_note', 'source', 'is_region'];
/** What match_status says, by the kind of match the dataset records; NO_MATCH where it records none. */
export const MATCH_STATUS = { exactMatch: 'same place (exact match)', closeMatch: 'much the same place (close match)', related: 'a related place' };
export const MATCH_UNSPECIFIED = 'a match, its kind not stated';
export const NO_MATCH = 'no match recorded';
/** Between the matches of a place with several (an address may hold a semicolon, so it is spaced). */
export const MATCH_SEPARATOR = ' ; ';
/** At most this many columns are made from the notes; a heading beyond them stays in `notes`, as "heading: value". */
export const NOTE_COLUMNS = 50;
/** The byte-order mark Excel needs to read a CSV file as UTF-8 (without it, accents are garbled). */
export const BOM = '﻿';

/**
 * The table given back in the user's own columns (FlatTable's `own`): what is put after them, and then what
 * else the dataset says, each only where some place has it. [heading, the cell of table()'s it holds].
 */
export const OWN_RESULT = [['matched to', 'match_name'], ['match link', 'match_id'], ['gazetteer', 'match_source'], ['latitude', 'lat'], ['longitude', 'lon'], ['matched by', 'match_given_by']];
export const OWN_REST = [['kind of match', 'match_status'], ['number of matches', 'matches_count'], ['where the location came from', 'geometry_note'], ['shape (WKT)', 'geometry_wkt'],
  ['other names', 'alternative_names'], ['kind of place', 'kind'], ['start', 'start'], ['end', 'end'], ['source', 'source'], ['notes', 'notes'], ['id', 'place_id']];
// What the dataset says of a place under a column of the user's own, by what the column was read as.
const FILL = { alternativeNames: 'alternative_names', type: 'kind', latitude: 'lat', longitude: 'lon', start: 'start', end: 'end', date: 'start', source: 'source' };
// What a column of the user's own already says, by what it was read as: not said again after it.
const SAID = { alternativeNames: ['alternative_names'], type: ['kind'], featureClass: ['kind'], aatType: ['kind'], start: ['start', 'end'], end: ['start', 'end'], date: ['start', 'end'], source: ['source'], id: ['place_id'] };

const CITES_AS_EVIDENCE = 'http://purl.org/spar/cito/citesAsEvidence';
const CITES_FOR_INFORMATION = 'http://purl.org/spar/cito/citesForInformation';
const SPDX = 'https://spdx.org/licenses/';
const STRENGTH = ['exactMatch', 'closeMatch', 'related'];
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const text = (v) => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '');
const unique = (xs) => [...new Set(xs.filter((x) => x !== '' && x !== undefined && x !== null))];
// exactMatch, however it is written (skos:exactMatch, a full address).
const kindOf = (identityType) => text(identityType).split(/[#/:]/).pop();
const strength = (k) => { const i = STRENGTH.indexOf(k); return i < 0 ? STRENGTH.length : i; };
const nameOf = (c) => (typeof c === 'string' ? c.trim() : isObject(c) && typeof c.name === 'string' ? c.name.trim() : '');
const point = (p) => (Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]) ? [p[0], p[1]] : null);
const round6 = (n) => Math.round(n * 1e6) / 1e6;

/** The gazetteer a matched record is in, from its address: its name where these tools know it, else its host. */
export function matchSource(iri) {
  const a = authorityOf(iri);
  if (a.rank < AUTHORITIES.length) return AUTHORITIES[a.rank].name;
  return /^[a-z][a-z0-9+.-]*:/i.test(text(iri)) ? a.key : '';
}

/**
 * Who a match is given by, from what its attestation records: its contributor is a reviewer (in a
 * bulk accept when the basis says so, the words of GUARD_TEXT.basis); with none, the table when the
 * basis says the table gave it (matchBasis, hermes/columns.js), else nobody the dataset names.
 */
export function givenBy(ir, a) {
  const who = a && a.contributor !== undefined && a.contributor !== null ? nameOf(a.contributor) || '(not named)' : null;
  const basis = text(ir && ir.basis);
  if (who !== null) return /^Accepted in bulk\b/.test(basis) ? `bulk accept by ${who}` : `the reviewer ${who}`;
  return /^Given by the table\b/.test(basis) ? 'the table' : 'the dataset (no reviewer recorded)';
}

// A line of the notes that begins a column of the table's: "heading: value" (hermes/columns.js keeps
// each column it has no field for so). A web address alone (https://…) is not one: no space follows.
const HEADING = /^([^:\n]{1,60}):(?: (.*))?$/;
/**
 * The notes of one of the table's own attestations, as { columns: [[heading, value]…], rest }: each
 * line "heading: value" a column, a line that is not one the rest of the value above it (a cell of
 * several lines), and what comes before the first heading the `rest`, which stays in `notes`.
 */
export function splitNotes(notes) {
  const columns = [], rest = [];
  for (const line of String(notes).split('\n')) {
    const m = HEADING.exec(line);
    if (m && m[1].trim()) columns.push([m[1].trim(), m[2] || '']);
    else if (columns.length) columns[columns.length - 1][1] += '\n' + line;
    else rest.push(line);
  }
  return { columns, rest: rest.join('\n').trim() };
}

/** The licence a citation's source gives, as its SPDX id where it is an SPDX address. */
function licenceOf(citation) {
  const l = isObject(citation?.source) ? citation.source.licence : null;
  if (typeof l !== 'string' || !l) return 'licence not stated';
  return `licence ${l.startsWith(SPDX) ? l.slice(SPDX.length) : l}`;
}
/**
 * Where a location comes from, from its attestation: with no contributor it is the table's own; with
 * one, copied from a gazetteer's record when it cites the record as evidence (Chora's adoption:
 * the record is the citation's locator, the licence its source's), else drawn (its notes say so) or
 * added by that person.
 */
export function geometryOrigin(a) {
  if (!a || a.contributor === undefined || a.contributor === null) return 'own to the table';
  const who = nameOf(a.contributor) || '(not named)';
  const cites = (f) => list(a.citations).find((c) => isObject(c) && c.citationFunction === f && typeof c.locator === 'string' && c.locator);
  const copied = cites(CITES_AS_EVIDENCE);
  if (copied) return `copied from ${copied.locator} (${licenceOf(copied)}) by ${who}`;
  const consulted = cites(CITES_FOR_INFORMATION);
  const drawn = /^Drawn\b/.test(text(a.notes));
  return `${drawn ? 'drawn' : 'added'} by ${who}${drawn ? '' : ' (not from the table)'}${consulted ? `, consulting ${consulted.locator}` : ''}`;
}

/** A place's location for the row: lat, lon, the shape as WKT, and what the point is where it is not the location itself. */
function located(g) {
  const out = { lat: '', lon: '', wkt: '', point: '' };
  const gj = isObject(g.geojson) ? g.geojson : null;
  const own = gj && gj.type === 'Point' ? point(gj.coordinates) : null;
  if (own) { out.lon = own[0]; out.lat = own[1]; return out; }
  let wkt = null;
  if (gj) { try { wkt = geojsonToWkt(gj); } catch { wkt = null; } }
  out.wkt = wkt || text(g.wkt);
  let p = point(g.reprPoint);
  if (p) { if (out.wkt) out.point = 'lat and lon are the representative point the dataset records for the shape'; }
  else if (gj) {
    // A representative point is worked out only by Chora's own rule (geo.js, reprPointOf), and said to be.
    try { p = point(reprPointOf(gj)); } catch { p = null; }
    if (p) { p = p.map(round6); out.point = 'lat and lon are a representative point worked out from the shape by PLATO tools'; }
  }
  if (p) { out.lon = p[0]; out.lat = p[1]; }
  return out;
}

const sourceWords = (s) => (typeof s === 'string' ? s : isObject(s) ? text(s.citation) || text(s.title) || text(s['@id']) : '');
/** The sources in words, each once: one given in full in one place and by its address alone in another is one source, in its words. */
function sourcesNamed(sources) {
  const words = new Map();
  for (const s of sources) {
    const w = sourceWords(s), iri = typeof s === 'string' ? s : isObject(s) ? text(s['@id']) : '', key = iri || `\u0001${w}`;
    if (!words.has(key) || words.get(key) === iri) words.set(key, w);
  }
  return unique([...words.values()]);
}

/**
 * The flat table of a dataset, made as its records pass: record(ev) for each place, identity(ir) for
 * each identity relation given on its own (after the places, as DEEP's are), then table() or csv().
 *   loss(l)              what the table does not carry ({ kind, value }), as the other writers report it
 *   note(kind, value, n) what a reader should know of it, that is no loss
 *   withdrawn            the document's withdrawn attestations (shared.js), or null
 *   own                  the table the places were read from (hermes/generic.js, ownTable), or null: with it, the
 *                        columns are the user's own first, in their order and under their headings (ownLayout)
 * It holds a row for each place until the end: which places are regions, and the matches listed
 * after the places, are known only then.
 */
export class FlatTable {
  constructor({ loss = () => {}, note = () => {}, withdrawn = null, own = null } = {}) {
    this.own = own;
    this.loss = loss; this.note = note; this.withdrawn = withdrawn;
    this.rows = []; this.byId = new Map(); this.matches = new Map(); this.regions = new Set(); this.within = new Map(); this.headings = [];
  }
  match(subject, ir, a) {
    if (typeof subject !== 'string' || !isObject(ir) || typeof ir.object !== 'string' || !ir.object) return;
    (this.matches.get(subject) || this.matches.set(subject, []).get(subject)).push({ ir, a });
  }
  /** An identity relation given on its own: nobody is recorded as having made it. */
  identity(ir) { if (isObject(ir)) this.match(ir.subject, ir, null); }
  record(ev) {
    const rec = ev && ev.value;
    if (!isObject(rec)) return;
    const { loss } = this;
    const id = typeof rec['@id'] === 'string' && rec['@id'] ? rec['@id'] : null;
    const where = id || text(rec.label) || '(a place with no address)';
    // The table's own id where the place's address is made from it; else the address.
    let tail = id || '';
    try { tail = decodeURIComponent(tail); } catch { /* kept as written */ }
    const own = typeof rec.entityIdentifier === 'string' && rec.entityIdentifier && (!id || tail.endsWith(rec.entityIdentifier)) ? rec.entityIdentifier : null;
    const names = [], kinds = [], sources = [], notes = [], columns = new Map(), spans = [], places = [];
    for (const a of currentAttestations(rec, this.withdrawn, loss)) {
      if (!isObject(a)) continue;
      if (isComputed(a)) { loss({ kind: 'computed', value: a['@id'] || where }); continue; }
      const accepted = acceptedMatches(a, id);
      for (const m of accepted) this.match(m.subject, m.ir, a);
      const bundled = identityBundleLosses(a, where, loss, accepted.length);
      // What a source denies has no column here: written, it would say the opposite.
      if (isDenial(a)) { if (!bundled) loss({ kind: 'flat-denied', value: a['@id'] || where }); continue; }
      const facet = (k) => list(a[k]).filter((f) => isObject(f) && !isComputedFacet(f));
      const geometries = facet('geometries'), toponyms = facet('names'), types = facet('types');
      for (const n of toponyms) names.push(text(n.toponym));
      for (const t of types) kinds.push(text(t.label) || text(t.sourceLabel) || text(t.identifier));
      for (const g of geometries) places.push({ g, a });
      for (const r of list(a.relations)) if (isObject(r) && isContainedIn(r.relationType) && typeof r.relatesTo === 'string') { this.regions.add(r.relatesTo); if (id && !this.within.has(id)) this.within.set(id, r.relatesTo); }
      // A description (an LPF feature's, or a table's description column) is a column of the table,
      // "description"; no other property, and no relation, has a column here.
      const described = list(a.properties).filter((p) => isObject(p) && p.property === DCT_DESCRIPTION && text(p.value).trim()).map((p) => text(p.value).trim());
      if (list(a.relations).length) loss({ kind: 'flat-facet-not-carried', value: `${where}: relations` });
      if (list(a.properties).length > described.length) loss({ kind: 'flat-facet-not-carried', value: `${where}: properties` });
      // The place's own evidence: not a match, and not a location a person added (whose dates and
      // source are the location's, said in geometry_note).
      const added = a.contributor !== undefined && a.contributor !== null && geometries.length && !toponyms.length && !types.length;
      const evidence = !bundled && !added;
      if (evidence) {
        if (datesTheEvidence(a)) { if (list(a.timespans).length) loss({ kind: 'evidence-span', value: a['@id'] || where }); }
        else for (const t of facet('timespans')) spans.push(t);
        for (const s of [...list(a.sources), ...list(a.citations).map((c) => (isObject(c) ? c.source : null))]) sources.push(s);
      }
      const noted = typeof a.notes === 'string' && a.notes.trim() ? a.notes : null;
      // The table's own notes are its columns; a reviewer's, or a tool's, stay as they were written.
      const split = noted === null ? { columns: [], rest: '' } : (a.contributor === undefined || a.contributor === null) && !bundled ? splitNotes(noted) : { columns: [], rest: noted.trim() };
      if (split.rest) notes.push(split.rest);
      for (const [h, v] of [...split.columns, ...described.map((d) => ['description', d])]) {
        if (!columns.has(h) && !this.headings.includes(h)) {
          if (this.headings.length >= NOTE_COLUMNS) { notes.push(`${h}: ${v}`); continue; }
          this.headings.push(h);
        }
        columns.set(h, unique([...(columns.get(h) || []), v]));
      }
    }
    for (const ir of list(rec.identityRelations)) if (isObject(ir)) this.match(typeof ir.subject === 'string' && ir.subject ? ir.subject : id, ir, null);

    const row = { place_id: own || id || '', label: text(rec.label), kind: unique(kinds).join('; '), notes: unique(notes).join('\n'), source: sourcesNamed(sources).join('; ') };
    row.alternative_names = unique(names).filter((n) => n !== row.label).join('; ');
    row.columns = new Map([...columns].map(([h, vs]) => [h, vs.join('; ')]));
    // The dates of the first dated attestation, as the dataset writes them.
    const t = spans[0];
    if (t) {
      // start is the earliest start and end the latest end: "no later than 1250" is not a start of 1250,
      // so a start with only its latest date, or an end with only its earliest, leaves the cell empty.
      row.start = text(t.startEarliest); row.end = text(t.endLatest);
      const open = [!row.start && text(t.startLatest) && `start no later than ${text(t.startLatest)}`, !row.end && text(t.endEarliest) && `end no earlier than ${text(t.endEarliest)}`].filter(Boolean);
      if (open.length) loss({ kind: 'flat-date-open', value: `${where}: ${open.join(', ')}` });
      if ((t.startLatest && t.startEarliest && t.startLatest !== t.startEarliest) || (t.endEarliest && t.endLatest && t.endEarliest !== t.endLatest)) loss({ kind: 'four-date-bounds' });
      if (!row.start && !row.end && !open.length) loss({ kind: 'flat-date-in-words', value: `${where}: ${text(t.sourceLabel) || text(t.label) || 'a date with no years'}` });
      if (new Set(spans.map((s) => JSON.stringify(s))).size > 1) loss({ kind: 'flat-more-dates', value: where });
    }
    // The first location the dataset gives the place, and where it came from.
    if (places.length) {
      const { g, a } = places[0];
      const l = located(g);
      Object.assign(row, { lat: l.lat, lon: l.lon, geometry_wkt: l.wkt });
      const more = places.length - 1;
      row.geometry_note = [geometryOrigin(a), l.point, more ? `${more} more location${more === 1 ? '' : 's'} of this place in the dataset ${more === 1 ? 'is' : 'are'} not shown` : ''].filter(Boolean).join('; ');
      if (more) loss({ kind: 'flat-more-locations', value: where });
      if (l.lat === '' && !l.wkt) loss({ kind: 'geometry-without-coordinates' });
    }
    row.key = typeof rec.entityIdentifier === 'string' ? rec.entityIdentifier : '';
    row.region = !!ev.region;
    row.id = id;
    if (id && !this.byId.has(id)) this.byId.set(id, row);
    this.rows.push(row);
  }
  /** { header, rows }: the header, and each row as cells in its order, once every record has been read. */
  table() {
    const { loss, note } = this;
    const fixed = new Set([...FLAT_BEFORE, ...FLAT_AFTER]);
    // A column of the table's that is named as one of these is told apart, never merged with it.
    const taken = new Set(this.headings.filter((h) => !fixed.has(h)));
    const named = this.headings.map((h) => { if (!fixed.has(h)) return h; let n = `${h} (note)`; while (taken.has(n)) n += ' (note)'; taken.add(n); return n; });
    const header = [...FLAT_BEFORE, ...named, ...FLAT_AFTER];
    // The user's own columns, where the places are the rows of their table (a dataset of other places keeps the columns above).
    // Each row joined by its id must be of the place's name: where one is not, the table was read otherwise when the dataset was made of it.
    const joined = this.own ? this.rows.filter((r) => this.own.rows.has(r.key)) : [], mine = joined.length > 0 && joined.every((r) => this.sameName(r));
    for (const [subject, ms] of this.matches) if (!this.byId.has(subject)) for (const m of ms) loss({ kind: 'flat-match-without-place', value: `${subject} ${m.ir.object}` });
    const all = this.rows.map((row) => {
      // The matches of one place, each record once (its strongest match), the strongest first.
      const byObject = new Map();
      for (const m of (row.id && this.byId.get(row.id) === row && this.matches.get(row.id)) || []) {
        const k = kindOf(m.ir.identityType), had = byObject.get(m.ir.object);
        const by = givenBy(m.ir, m.a);
        if (!had) byObject.set(m.ir.object, { object: m.ir.object, kind: k, by: [by] });
        else { had.by.push(by); if (strength(k) < strength(had.kind)) had.kind = k; }
      }
      const ms = [...byObject.values()].sort((a, b) => strength(a.kind) - strength(b.kind));
      const cells = {
        ...row,
        match_status: ms.length ? MATCH_STATUS[ms[0].kind] || MATCH_UNSPECIFIED : NO_MATCH,
        match_id: ms.map((m) => m.object).join(MATCH_SEPARATOR),
        matches_count: ms.length,
        match_name: ms.map((m) => this.own?.names?.[m.object] || m.object).join(MATCH_SEPARATOR),
        match_source: ms.map((m) => matchSource(m.object)).join(MATCH_SEPARATOR),
        match_given_by: unique(ms.flatMap((m) => m.by)).join(MATCH_SEPARATOR),
        is_region: row.region || (row.id && this.regions.has(row.id)) ? 'yes' : '',
      };
      return { row, cells };
    });
    // In the user's own columns the rows are their places: a region is no row of theirs, and its match is told in columns of its places' rows.
    const kept = mine ? all.filter(({ row, cells }) => !cells.is_region || this.own.rows.has(row.key)) : all;
    const unmatched = kept.filter(({ cells }) => !cells.matches_count).length;
    const rows = mine ? kept : all.map(({ row, cells }) => [...FLAT_BEFORE.map((h) => cells[h]), ...this.headings.map((h) => row.columns.get(h)), ...FLAT_AFTER.map((h) => cells[h])].map((c) => (c === undefined || c === null ? '' : String(c))));
    note('flat-summary');
    if (unmatched) note('flat-no-match-recorded', undefined, unmatched);
    if (mine) return this.ownLayout(rows, new Map(all.filter(({ row }) => row.id).map((x) => [x.row.id, x])));
    if (named.length) note('flat-notes-columns', named.join(', '));
    return { header, rows };
  }
  /**
   * The table in the user's own columns: each as they headed it, in their order and with their rows' own
   * cells, then the result (OWN_RESULT), then what else the dataset says that no column of theirs already
   * does, where some place has it (OWN_REST, and any note with a heading). A place that is not a row of
   * theirs (one drawn) comes after them, under its name. The regions the places lie in are no rows here:
   * what each was matched to is in two columns of its places' rows, or two for each level of them. A heading of theirs that is one of
   * these keeps its name, and the column added is told apart.
   */
  sameName(row) {
    const fold = (x) => x.normalize('NFC').trim().toLowerCase(), cell = fold(this.own.rows.get(row.key)[this.own.headings.indexOf(this.own.name)]);
    return [row.label, ...(row.alternative_names || '').split('; ')].map(fold).some((n) => n && (cell === n || cell.startsWith(`${n}@`) || cell.split('; ').includes(n)));
  }
  /** The columns that say what the regions of the places were matched to, [heading, of], where any was: `byId`, every place of the dataset with its cells. */
  regionColumns(all, byId) {
    const levelOf = (x) => { try { const k = JSON.parse(x.row.key); return Array.isArray(k) && Number.isInteger(k[0]) ? k[0] : null; } catch { return null; } };
    const chain = ({ row }) => { const out = new Map(), seen = new Set(); for (let id = this.within.get(row.id); id && !seen.has(id); id = this.within.get(id)) { seen.add(id); const x = byId.get(id); if (x) out.set(levelOf(x) ?? 1, x); } return out; };
    const of = new Map(all.map((x) => [x, chain(x)])), levels = [...new Set([...of.values()].flatMap((m) => [...m.keys()]))].sort((a, b) => a - b);
    if (![...of.values()].some((m) => [...m.values()].some((x) => x.cells.matches_count))) return [];
    const heading = (l) => (levels.length === 1 ? 'region' : Object.keys(this.own.levels || {}).find((h) => this.own.levels[h] === l)?.trim() || `region, level ${l},`);
    return levels.flatMap((l) => [[`${heading(l)} matched to`, 'match_name'], [`${heading(l)} link`, 'match_id']].map(([h, k]) => [h, (x) => of.get(x)?.get(l)?.cells[k] || '']));
  }
  ownLayout(all, byId) {
    const { own } = this, read = Object.values(own.mapping || {});
    const said = new Set(read.flatMap((f) => SAID[f] || []));
    const order = new Map([...own.rows.keys()].map((k, i) => [k, i]));
    // A row with no id is its place's where that name is one row's and one place's; its place else has what the dataset keeps of it.
    const only = (list, of) => { const m = new Map(); for (const x of list) m.set(of(x), m.has(of(x)) ? null : x); return m; };
    const loose = only(own.loose || [], (x) => x.name), alone = only(all.filter(({ row }) => !row.key && !row.region), ({ row }) => row.label);
    const looseOf = ({ row }) => (!row.key && !row.region && alone.get(row.label) ? loose.get(row.label) : null);
    const at = (x) => order.get(x.row.key) ?? (looseOf(x) ? looseOf(x).after - 0.5 : Infinity);
    const place = new Map(all.map((x, i) => [x, i])), sorted = [...all].sort((a, b) => (at(a) === at(b) ? place.get(a) - place.get(b) : at(a) - at(b)));
    // The headings the notes keep of the table's own columns are the columns themselves; the others are kept.
    const within = 'Within (as the source gives it)';
    const more = this.headings.filter((h) => !own.headings.includes(h) && h !== within && h !== 'description');
    const text = (v) => (v === undefined || v === null ? '' : String(v));
    const theirsOf = (x) => own.rows.get(x.row.key) || looseOf(x)?.cells
      || own.headings.map((h) => (h === own.name ? x.row.label : text(FILL[own.mapping[h]] ? x.cells[FILL[own.mapping[h]]] : x.row.columns.get(h))));
    // A column of theirs whose heading the notes could not be read back under ("=SUM(A1)") is written once, as the column it is.
    const once = (x) => { const theirs = theirsOf(x); return own.headings.reduce((v, h, j) => (theirs[j] ? `\n${v}\n`.replace(`\n${h}: ${theirs[j]}\n`, () => '\n').trim() : v), text(x.cells.notes)); };
    const extra = [...OWN_REST.filter(([, k]) => !said.has(k)).map(([h, k]) => [h, k === 'notes' ? once : ({ cells }) => text(cells[k])]), ...more.map((h) => [h, ({ row }) => text(row.columns.get(h))])]
      .filter(([h, of]) => sorted.some((x) => of(x) !== '' && !(h === 'number of matches' && Number(of(x)) < 2)));
    const taken = new Set(own.headings.map((h) => h.trim().toLowerCase()));
    const apart = (h) => { let n = h; if (taken.has(n.toLowerCase())) n = `${h} (from PLATO tools)`; while (taken.has(n.toLowerCase())) n += ' 2'; taken.add(n.toLowerCase()); return n; };
    const added = [...OWN_RESULT.map(([h, k]) => [h, ({ cells }) => text(cells[k])]), ...this.regionColumns(all, byId), ...extra];
    const header = [...own.headings, ...added.map(([h]) => apart(h))];
    const rows = sorted.map((x) => {
      const theirs = theirsOf(x);
      return [...theirs, ...added.map(([, of]) => of(x))];
    });
    this.note('flat-own-columns', own.headings.join(', '));
    return { header, rows };
  }
  /**
   * The table as CSV text for a spreadsheet: UTF-8 with a byte-order mark, so that Excel reads the
   * accents; CRLF between rows (RFC 4180); and a cell a spreadsheet would run as a formula (one that
   * begins = or @, or + or - where the whole cell is not a number) given a leading apostrophe, and counted.
   */
  csv() {
    const { header, rows } = this.table();
    let guarded = 0, example;
    const safe = (c) => { if (!runsAsFormula(c)) return c; guarded++; example ??= c.slice(0, 60); return "'" + c; };
    const heads = header.map(safe), data = rows.map((r) => r.map(safe));
    if (guarded) this.note('flat-formula-guard', example, guarded);
    return { text: BOM + Papa.unparse({ fields: heads, data }, { newline: '\r\n' }) + '\r\n', rows: rows.length, columns: header.length };
  }
}
