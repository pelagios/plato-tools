// Name proposals from the fit so far, the pure part. After two control points (Helmert) or more, the
// fit says where a clicked pixel should fall; that guess re-ranks WHG's candidates for a name so the
// nearer ones come first. It is a CLIENT re-rank of what a Scope-limited search returned (size up to
// 200): WHG itself is asked nothing about the guess (place#400: a soft seed there is not justified by
// the measurements: a clean seed gains about 4-5 points of top-1, a wrong one costs up to about 3).
//
//   import { seedFor, rerank, createProposalCache, proposalWords, roundSeed, nameScores, cacheParts, proposeOrder, shownOf, originOf, seedSummary } from './propose.js'
//
// Guards against the fit leading the user: the name match that WHG ranks best is always marked, is
// never dropped, and is always among those shown (shownOf), with every other candidate whose name matches
// as well as it does, up to TOP_SHOWN; a candidate far beyond what the fit can know is flagged, not hidden;
// nothing is chosen for the user.
import { fitPoints, leaveOneOut, fmtMetres } from './author.js';
import { groundMetres } from './index.js';

/** The weight of the seed against the relative name score (0-100). From the wrong-seed arms: B 10. */
export const SEED_WEIGHT = 10;
/** The scale of the guess, in km, kept within the band the arms measured (5 to 20 km). */
export const SCALE_MIN_KM = 5, SCALE_MAX_KM = 20;
/** The most candidates with the best name score kept in view, however the fit has ordered the list (shownOf). */
export const TOP_SHOWN = 24;
/** Up to this many points the seed works out its own leave-one-out figure, when it is not given one of its own fit. */
const LOO_MAX_POINTS = 40;

const median = (v) => { const s = [...v].sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : 0; };
const inHull = (p, pts) => {
  // inside the convex hull of the points (Andrew's monotone chain), in pixels
  const P = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (P.length < 3) return false;
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (list) => { const h = []; for (const q of list) { while (h.length >= 2 && cross(h[h.length - 2], h[h.length - 1], q) <= 0) h.pop(); h.push(q); } h.pop(); return h; };
  const hull = [...half(P), ...half([...P].reverse())];
  for (let i = 0; i < hull.length; i++) if (cross(hull[i], hull[(i + 1) % hull.length], p) < 0) return false;
  return true;
};

/**
 * Where the fit so far puts a pixel, and how sure it is: { lonLat, sigmaKm, points }, or null with
 * fewer control points than the fit needs. Helmert is used up to three points, affine from four.
 * sigma = max(1 km, 2 x the leave-one-out RMS) x (1 + distance to the nearest control point / the median
 * spacing of the points), doubled outside their hull; with two points, half the baseline between them.
 * The leave-one-out figure is of THIS fit: `looRmsMetres` is used only when `looFit` says it was made with the
 * same fit as the seed's (the page's fit may be Helmert where the seed's is affine); otherwise it is worked
 * out here (up to LOO_MAX_POINTS points), and failing that the fit's own RMS stands in.
 */
export async function seedFor(pixel, points, { width, height, looRmsMetres = null, looFit = null } = {}) {
  if (points.length < 2) return null;
  const fit = points.length >= 4 ? 'polynomial' : 'helmert';
  const f = await fitPoints(points, { width, height, fit });
  const lonLat = f.forward(pixel);
  const px = points.map((p) => p.pixel);
  const near = Math.min(...px.map((p) => Math.hypot(p[0] - pixel[0], p[1] - pixel[1])));
  const spacings = [];
  for (let i = 0; i < px.length; i++) for (let k = i + 1; k < px.length; k++) spacings.push(Math.hypot(px[i][0] - px[k][0], px[i][1] - px[k][1]));
  const spacing = median(spacings) || 1;
  let sigmaKm;
  if (points.length === 2) sigmaKm = groundMetres(points[0].geo, points[1].geo) / 2000;
  else {
    let rms = looFit === fit && typeof looRmsMetres === 'number' && Number.isFinite(looRmsMetres) ? looRmsMetres : null;
    if (rms === null && points.length <= LOO_MAX_POINTS) {
      const loo = (await leaveOneOut(points, { width, height, fit })).filter((v) => v !== null);
      if (loo.length) rms = Math.sqrt(loo.reduce((s, v) => s + v * v, 0) / loo.length);
    }
    if (rms === null) rms = f.rmsMetres;
    sigmaKm = Math.max(1, (2 * rms) / 1000) * (1 + near / spacing);
    if (!inHull(pixel, px)) sigmaKm *= 2;
  }
  return { lonLat, sigmaKm, points: points.length, fit };
}

/** A seed to send anywhere: rounded to 3 decimals of a degree (about 100 m). */
export const roundSeed = ([lon, lat]) => [Math.round(lon * 1000) / 1000, Math.round(lat * 1000) / 1000];

/**
 * Re-rank candidates ({ id, score (0-100, relative), repr_point: [lon, lat] | null, ... }) by the seed.
 * rank = score + B x exp(-d^2 / 2 scale^2), d the great-circle km from the seed to repr_point (no point:
 * weight 0); ties keep the order WHG returned. Returns new objects in rank order with `nameScore`,
 * `seedDistanceKm`, `seedWeight`, `bestName` (WHG's own first choice, marked wherever it falls), `topName`
 * (its name score is the best in the answer: true of bestName and of every candidate that ties with it), `beyond`
 * (more than 3 sigma from the seed: said plainly, never hidden) and `position` (the returned order).
 * No seed returns the candidates in the order given, marked, with no distances.
 */
export function rerank(candidates, seed, { B = SEED_WEIGHT } = {}) {
  const list = candidates.map((c, position) => ({ ...c, position }));
  const top = list.length ? Math.max(...list.map((c) => c.score ?? 0)) : 0;
  const firstBest = list.findIndex((c) => (c.score ?? 0) === top);
  const marked = list.map((c, i) => ({ ...c, nameScore: c.score ?? 0, bestName: i === firstBest, topName: (c.score ?? 0) === top }));
  if (!seed) return marked.map((c) => ({ ...c, seedDistanceKm: null, seedWeight: 0, beyond: false }));
  const scale = Math.min(SCALE_MAX_KM, Math.max(SCALE_MIN_KM, seed.sigmaKm));
  return marked.map((c) => {
    const d = Array.isArray(c.repr_point) ? groundMetres(seed.lonLat, c.repr_point) / 1000 : null;
    const w = d === null ? 0 : Math.exp(-(d * d) / (2 * scale * scale));
    return { ...c, seedDistanceKm: d, seedWeight: w, beyond: d !== null && d > 3 * seed.sigmaKm, rank: c.nameScore + B * w };
  }).sort((a, b) => b.rank - a.rank || a.position - b.position).map(({ rank, ...c }) => c);
}

/** What to say of a proposal, in plain words: how it was suggested and how much weight it can bear. */
export function proposalWords(c, seed) {
  if (!seed) return '';
  const km = c.seedDistanceKm;
  if (km === null) return 'The gazetteer has no position for this one, so the fit cannot say whether it is near.';
  const away = km < 1 ? 'less than 1 km' : `about ${Math.round(km)} km`;
  return `Suggested by the fit so far (${seed.points} points): ${away} from where this point should fall. The fit is rough beyond your points.${c.beyond ? ' This one is much further than the fit expects; check it.' : ''}`;
}

/**
 * An in-memory cache of candidates, for this session only and never written anywhere: some sources'
 * records may not be kept. Keyed on the text, the Scope and the limit, not on the seed, so a new
 * control point only re-sorts. { get, set, size, clear }.
 */
export function createProposalCache() {
  const m = new Map();
  const key = (text, scopeKey, limit) => JSON.stringify([String(text).trim().toLowerCase().replace(/\s+/g, ' '), scopeKey, limit]);
  return {
    get: (text, scopeKey, limit) => m.get(key(text, scopeKey, limit)),
    set: (text, scopeKey, limit, candidates) => { m.set(key(text, scopeKey, limit), candidates); },
    get size() { return m.size; },
    clear: () => m.clear(),
  };
}

// ---- The wiring's pure parts (src/georef/app.js) ---------------------------------------------------

/**
 * The relative name score of each candidate in a lookup's lists (one list for each query of one request), by its
 * id: the highest of the lists it is in. The one place the page's name route reads a score; it is never shown.
 */
export function nameScores(lists) {
  const out = new Map();
  for (const list of lists || []) for (const c of list || []) {
    const v = typeof c?.score === 'number' && Number.isFinite(c.score) ? c.score : 0;
    if (c && c.id !== undefined && (!out.has(c.id) || v > out.get(c.id))) out.set(c.id, v);
  }
  return out;
}

/** What a request's answer is kept under (createProposalCache): the names asked, the Scope as it was sent, and the limit. Not the seed. */
export function cacheParts(queries) {
  const q = queries || [];
  return [q.map((x) => x.query).join('\n'), JSON.stringify(q.map((x) => x.params ?? null)), q[0]?.limit ?? null];
}

/**
 * The page's candidates (name-route.js candidatesOf: { id, coords, ... }, in the gazetteer's order) in the order
 * the fit so far suggests: rerank()'s, each candidate as it was with `bestName`, `topName`, `seedDistanceKm`, `beyond`,
 * `position` (where the gazetteer had it, from 0), `movedUp` (the seed put it higher than its name score alone does) and
 * `words` (proposalWords). With no seed the order is the gazetteer's, nothing has moved and there are no words.
 * No candidate is dropped or added, none is chosen, and no score is passed on.
 */
export function proposeOrder(candidates, scores, seed) {
  const given = (candidates || []).map((c) => ({ ...c, score: scores?.get(c.id) ?? 0, repr_point: c.coords ?? null }));
  const ranked = rerank(given, seed || null);
  // Moved up BY THE SEED: higher than the same sort puts it with the seed given no weight (by name score alone, the
  // gazetteer's order between equals). A candidate that only rose because another fell, or because two queries'
  // lists were merged, was not moved by the seed.
  const alone = new Map((seed ? rerank(given, seed, { B: 0 }) : []).map((c, i) => [c.id, i]));
  return ranked.map(({ score, repr_point, nameScore, seedWeight, ...c }, i) => ({ ...c, movedUp: !!seed && i < alone.get(c.id), words: proposalWords(c, seed || null) }));
}

/**
 * The candidates in view when `shown` of a list in proposeOrder()'s order are listed: the first `shown`, and
 * after them, each marked `pinned`, those further down that must not be out of sight behind "show more": the
 * gazetteer's best match by name (always), and the others whose name matches as well (topName), until TOP_SHOWN
 * of those are in view in all. The fit's order can put a dozen nearer places above the best name; it cannot hide it.
 */
export function shownOf(ranked, shown, { cap = TOP_SHOWN } = {}) {
  const list = ranked || [], first = list.slice(0, Math.max(0, shown));
  let tops = first.filter((c) => c.topName).length;
  const pinned = [];
  for (const c of list.slice(first.length)) {
    if (c.bestName || (c.topName && tops < cap)) { pinned.push({ ...c, pinned: true }); tops++; }
  }
  return [...first, ...pinned];
}

/** How a control point made from a listed candidate is recorded: 'proposed' only when the seed moved that candidate up, else 'named'. */
export const originOf = (entry) => (entry?.movedUp === true ? 'proposed' : 'named');

/** The seed as the page publishes it for its checks: rounded (roundSeed), with its sigma and how many points made it; null for none. */
export const seedSummary = (seed) => (seed ? { lonLat: roundSeed(seed.lonLat), sigmaKm: Math.round(seed.sigmaKm * 100) / 100, points: seed.points, fit: seed.fit } : null);

export { fmtMetres };
