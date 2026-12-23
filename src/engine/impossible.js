// What a check says of a record beyond its schema: one address given to two things, and values that
// cannot be true. The JSON Schema sees one value at a time, and allows [200, 95] as a position, 1900
// to 1800 as a date and a place that is inside itself.
//
// RDF has one node for one address, so two attestations with one @id become one claim that says both
// things, and two places one place with two labels and the attestations of both, and nothing downstream can
// tell: it must be found while the records are still apart, and is an error (Stephen, 22 December 2026, of
// places too). A published dataset's addresses cannot change, so publishing one again only warns of it
// (src/engine/agora/index.js).
// (A graph has merged them already, so for RDF input there is nothing left to find.) The rest are
// warnings: each is almost certainly a slip, and the one who made the data knows what was meant.
//
// The records stream past. What is remembered is a hash of each address (lib/seen.js), 24 to 48 bytes
// each, so memory is bounded: see DEVELOPERS.md, Limits, for the measurement.
import { list, isContainedIn } from '../formats/shared.js';
import { SeenSet } from '../lib/seen.js';
import { inYearZero } from '../lib/years.js';
import { CHECK_TEXT } from './report.js';

const isObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const isAddress = (v) => typeof v === 'string' && v !== '' && !v.startsWith('_:');

// ---- dates ------------------------------------------------------------------------------------------
const BOUND = /^(-?\d{4,})(?:-(\d{2})(?:-(\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2}))?Z?)?)?)?$/;
const DAYS = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
/**
 * The days month `m` of year `y` can have. 29 February is allowed wherever either calendar has it: every
 * fourth year of the Julian, in use somewhere until 1923 (29 February 1700 is a good English date), and
 * carried back before the common era, where PLATO has no year 0 (lib/years.js): 1 BCE, 5 BCE, 9 BCE and so on.
 */
const daysIn = (y, m) => (m === 2 && !(y < 0 ? (y + 1) % 4 === 0 : (y % 4 === 0 && (y <= 1923 || y % 100 !== 0 || y % 400 === 0))) ? 28 : DAYS[m - 1]);
/** A timespan's bound as { y, m, d } (m and d undefined where not given), { bad: true } for a date no calendar has, or null for what is not a bound (the schema's to report). */
export function readBound(s) {
  const x = typeof s === 'string' ? BOUND.exec(s) : null;
  if (!x) return null;
  const [y, m, d, h, min, sec] = x.slice(1).map((v) => (v === undefined ? undefined : Number(v)));
  if ((m !== undefined && (m < 1 || m > 12)) || (d !== undefined && (d < 1 || d > daysIn(y, m))) || h > 24 || min > 59 || sec > 60) return { bad: true };
  return { y, m, d };
}
/** True when all of `a` comes after all of `b`: 1300 is not after 1300-05-01, which is in it. */
const after = (a, b) => (a.y - b.y || (a.m ?? 1) - (b.m ?? 12) || (a.d ?? 1) - (b.d ?? 31)) > 0;
// Each pair should be in order whatever else is unknown: a start's two bounds, an end's, and each bound of the
// start with the same bound of the end. A start's latest and an end's earliest may cross.
const ORDER = [['startEarliest', 'startLatest'], ['endEarliest', 'endLatest'], ['startEarliest', 'endLatest'], ['startLatest', 'endLatest'], ['startEarliest', 'endEarliest']];

// ---- positions --------------------------------------------------------------------------------------
const onEarth = (x, y) => x >= -180 && x <= 180 && y >= -90 && y <= 90;
const isPosition = (p) => Array.isArray(p) && typeof p[0] === 'number' && typeof p[1] === 'number';
function* positionsOf(c) { if (isPosition(c)) yield c; else if (Array.isArray(c)) for (const x of c) yield* positionsOf(x); }
/** A GeoJSON geometry as { positions, rings }; its rings are a polygon's. */
function fromGeojson(g) {
  if (!isObject(g) || !Array.isArray(g.coordinates)) return null;
  const rings = g.type === 'Polygon' ? g.coordinates : g.type === 'MultiPolygon' ? g.coordinates.flatMap((p) => (Array.isArray(p) ? p : [])) : [];
  return { positions: [...positionsOf(g.coordinates)], rings: rings.filter((r) => Array.isArray(r) && r.every(isPosition)) };
}
// WKT in longitude and latitude: plain, OGC's CRS84, or SRID 4326 as PostGIS writes it. Under any other
// reference system (EPSG:4326 is latitude first by its own definition, and longitude first in much software) its numbers are not judged.
const WKT = /^\s*(?:<([^>]*)>\s*|SRID=(\d+)\s*;\s*)?(?:MULTI)?(POINT|LINESTRING|POLYGON)\b/i;
function fromWkt(text) {
  const m = typeof text === 'string' ? WKT.exec(text) : null;
  if (!m || (m[1] && !/\/CRS84$/.test(m[1])) || (m[2] && m[2] !== '4326')) return null;
  const groups = [...text.matchAll(/\(([^()]*)\)/g)].map((g) => g[1].split(',').map((p) => p.trim().split(/\s+/).map(Number)).filter((p) => p.length > 1 && p.every(Number.isFinite)));
  return { positions: groups.flat(), rings: m[3].toUpperCase() === 'POLYGON' ? groups : [] };
}
const closed = (r) => r.length >= 4 && r[0][0] === r[r.length - 1][0] && r[0][1] === r[r.length - 1][1];
/** True when `point` is well outside the shape of `positions` (by a degree), and is in it the other way round. */
function turned([x, y], positions) {
  if (!positions.length) return false;
  let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
  for (const [a, b] of positions) { if (a < w) w = a; if (a > e) e = a; if (b < s) s = b; if (b > n) n = b; }
  const within = (a, b, pad) => a >= w - pad && a <= e + pad && b >= s - pad && b <= n + pad;
  return !within(x, y, 1) && within(y, x, 0.1);
}

// ---- the check --------------------------------------------------------------------------------------
export class RecordCheck {
  /**
   * repeats: false where the records come from a graph, which has already made one of what shares an address.
   * points: false where the reader has already said of each latitude and longitude that it is out of range.
   * warnRepeats: a step of a workflow that publishes a published dataset again (methodos/operations.js, repeatsAt) asks for
   * a warning of an address given twice: 'published', where the dataset says it is published; 'warn', always.
   * titles: false where a source's title is read from words that may also name the page (a citation's label in LPF).
   */
  constructor(rep, { repeats = true, points = true, titles = true, warnRepeats = null } = {}) {
    this.rep = rep; this.points = points; this.titles = titles;
    this.ids = repeats ? new SeenSet() : null;
    this.sources = new SeenSet();
    this.warnRepeats = warnRepeats; this.repeat = warnRepeats === 'warn' ? 'warning' : 'error';
  }
  warn(kind, example) { this.rep.warning(kind, CHECK_TEXT[kind], example); }
  /** One event of a reader: a place, an attestation on its own, or an identity relation on its own. */
  event({ type, value }) {
    if (!isObject(value)) return;
    if (type === 'record') this.record(value);
    else if (type === 'attestation') this.attestation(value, typeof value.about === 'string' ? value.about : undefined);
    else if (type === 'idr') this.identity(value, undefined);
  }
  /** The dataset's header: whether it is published (warnRepeats), and the first and last dates it covers. */
  header(h) {
    const g = isObject(h) && isObject(h.gazetteer) ? h.gazetteer : null;
    if (this.warnRepeats === 'published' && g?.status === 'published') this.repeat = 'warning';
    if (g && isObject(g.temporal)) for (const k of ['startDate', 'endDate']) if (inYearZero(g.temporal[k])) this.warn('date-year-zero', `${g['@id'] ?? g.title ?? '(no address)'}: ${g.temporal[k]}`);
  }
  record(rec) {
    const id = rec['@id'];
    this.once('p', id, 'duplicate-place-id');
    for (const a of list(rec.attestations)) if (isObject(a)) this.attestation(a, id);
    for (const r of list(rec.identityRelations)) this.identity(r, id);
  }
  /** Places and attestations are told apart: one address used for both is another question, which PLATO does not rule on. */
  once(what, id, kind) {
    if (this.ids && isAddress(id) && !this.ids.add(`${what} ${id}`)) this.rep.add(this.repeat, kind, CHECK_TEXT[kind], id);
  }
  attestation(a, place) {
    this.once('a', a['@id'], 'duplicate-attestation-id');
    const at = typeof a['@id'] === 'string' ? a['@id'] : place ?? '(no address)';
    for (const t of list(a.timespans)) this.timespan(t, at);
    for (const g of list(a.geometries)) this.geometry(g, at);
    for (const s of list(a.sources)) this.source(s);
    for (const c of list(a.citations)) if (isObject(c)) this.source(c.source);
    for (const r of list(a.identities)) this.identity(r, place);
    for (const r of list(a.relations)) if (isObject(r) && isAddress(place) && r.relatesTo === place && isContainedIn(r.relationType)) this.warn('contained-in-itself', place);
  }
  identity(r, place) {
    if (!isObject(r)) return;
    const subject = r.subject ?? place;
    if (isAddress(subject) && subject === r.object) this.warn('identity-with-itself', subject);
    this.source(r.source);
  }
  /** A source is looked at once for each title it is given, however often it is cited. */
  source(s, depth = 0) {
    if (!isObject(s) || depth > 20) return;
    const id = s['@id'];
    if (isAddress(id) && typeof s.title === 'string') {
      if (!this.sources.add(`t ${id}\u0001${s.title}`)) return;
      const first = this.sources.add(`s ${id}`);
      // Full, it cannot say whether a title is a new one.
      if (this.titles && !first && !this.sources.full) this.warn('source-titles-differ', `${id}: ${s.title}`);
    }
    this.timespan(s.timespan, typeof id === 'string' ? id : s.title);
    this.source(s.derivedFrom, depth + 1);
  }
  timespan(t, at) {
    if (!isObject(t)) return;
    const b = {};
    for (const k of ['startEarliest', 'startLatest', 'endEarliest', 'endLatest']) {
      if (inYearZero(t[k])) { this.warn('date-year-zero', `${at}: ${t[k]}`); continue; }
      b[k] = readBound(t[k]);
      if (b[k]?.bad) { this.warn('date-impossible', `${at}: ${t[k]}`); b[k] = null; }
    }
    for (const [x, y] of ORDER) if (b[x] && b[y] && after(b[x], b[y])) { this.warn('date-order', `${at}: ${x} ${t[x]}, ${y} ${t[y]}`); break; }
  }
  geometry(g, at) {
    if (!isObject(g)) return;
    const geo = !this.points && g.geojson?.type === 'Point' ? null : fromGeojson(g.geojson);
    // WKT is in the source's own reference system, where that is given.
    const wkt = g.sourceCrs === undefined || /CRS84/i.test(String(g.sourceCrs)) ? fromWkt(g.wkt) : null;
    const repr = this.points && isPosition(g.reprPoint) ? [g.reprPoint] : [];
    const box = Array.isArray(g.bbox) && g.bbox.length === 4 && g.bbox.every((x) => typeof x === 'number') ? [g.bbox.slice(0, 2), g.bbox.slice(2)] : [];
    const off = [...(geo?.positions || []), ...(wkt?.positions || []), ...repr, ...box].find(([x, y]) => !onEarth(x, y));
    if (off) this.warn(onEarth(off[1], off[0]) ? 'position-turned' : 'position-off-earth', `${at}: [${off[0]}, ${off[1]}]`);
    else if (repr.length && turned(repr[0], geo?.positions.length ? geo.positions : wkt?.positions || [])) this.warn('point-turned', `${at}: [${repr[0].join(', ')}]`);
    if ([...(geo?.rings || []), ...(wkt?.rings || [])].some((r) => !closed(r))) this.warn('polygon-not-closed', at);
  }
  finish() {
    if (this.ids?.full) this.rep.note('repeats-not-all', CHECK_TEXT['repeats-not-all'](this.ids.limit));
  }
}
