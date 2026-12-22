// Georeference a map, the pure part: control points, a fit, its errors, and the text outputs.
//
//   import { fitPoints, leaveOneOut, assess, pointToDoubt, pointsKey, fitIsOf, worldFile, projectionFile, cornersOf, cornerSnippet,
//            pointsCsv, readPointsCsv, georeferenceRecord, scaleWarning, FIT_CHOICES, ORIGINS } from './author.js'
//
// A control point is { pixel: [x, y], geo: [longitude, latitude], label?, name?, id?, source?, origin }
// where pixel is in the image's own pixels measured from the top left CORNER of the image (the
// convention of Allmaps and of this repository's georeference module) and origin says how the point
// was made: 'clicked' (marked on the world map by the person), 'entered' (its numbers typed, or read from a
// file that does not say), 'named' (at a gazetteer's position, chosen by name) or 'proposed' (named, from a
// candidate the fit so far had moved up). A point whose origin is not said is 'entered': nothing shows it was clicked.
//
// The fit itself is Allmaps' (src/engine/georef/index.js, transformerFor), loaded lazily, so a page
// that never georeferences a map image never downloads it. Helmert (a rotation, one scale and a
// shift) and polynomial order 1 (an affine map) are both affine in Web Mercator, so a world file and
// four corners say exactly what the fit says. A thin plate spline (slice 2) bends the image to pass
// through every control point: it has no affine, so no world file and no four corners (STRAIGHT says
// which fits have them), its misses at its own points are nothing by construction, and the figure that
// says anything of a point is the leave-one-out one. Everything here that reports is in metres on the
// ground (great circle), not rounded.
import { DataError } from '../input.js';
import { transformerFor, residualsMetres, groundMetres, toMercator, fromMercator, checkAntimeridian } from './index.js';

/** The name the tool is shown under. Suggested, not confirmed by the owner, so kept in one place. */
export const TOOL_NAME = 'Georeference a map';

/** The fits offered, in the repository's names (index.js TRANSFORMATIONS), with their fewest points. */
export const FIT_CHOICES = Object.freeze({
  helmert: { min: 2, words: 'Helmert (turn, scale and move, keeping the shape)' },
  polynomial: { min: 3, words: 'Affine (also stretch and shear)' },
  thinPlateSpline: { min: 3, words: 'Thin plate spline (bend the map to pass through every point)' },
});
/** The fits that are a straight (affine) map in Web Mercator: a world file and four corners say them exactly. The others bend, and can fold. */
export const STRAIGHT = Object.freeze(['helmert', 'polynomial']);
export const isStraight = (fit) => STRAIGHT.includes(fit);
/** Below this many control points a thin plate spline is said to have too little to go on (it still fits from 3). */
export const SPLINE_FEW = 6;
/** The most control points one map may have: beyond it the fits and their checks take too long in a page, and a file with more is refused in words. */
export const MAX_POINTS = 300;
const fitNoun = (fit) => (fit === 'thinPlateSpline' ? 'a thin plate spline' : 'an affine fit');
const choose = (name) => {
  if (!FIT_CHOICES[name]) throw new DataError(`The fit ${JSON.stringify(name)} is not one of: ${Object.keys(FIT_CHOICES).join(', ')}.`);
  return FIT_CHOICES[name];
};

/** How a control point may have been made (see the top of this file). One not said, or not one of these, is 'entered'. */
export const ORIGINS = Object.freeze(['clicked', 'entered', 'named', 'proposed']);

const finite = (v) => typeof v === 'number' && Number.isFinite(v);
/**
 * A control point checked and copied, or a DataError in plain words.
 * `width` and `height` bound the pixel when given.
 */
export function controlPoint(p, { width, height } = {}) {
  const px = p?.pixel, geo = p?.geo;
  if (!Array.isArray(px) || px.length !== 2 || !px.every(finite)) throw new DataError('A control point needs a pixel position on the image.');
  if (!Array.isArray(geo) || geo.length !== 2 || !geo.every(finite)) throw new DataError('A control point needs a longitude and a latitude.');
  if (geo[0] < -180 || geo[0] > 180 || geo[1] < -85.0511 || geo[1] > 85.0511) {
    throw new DataError(`The position ${geo[0]}, ${geo[1]} is outside the area Web Mercator can show (longitude -180 to 180, latitude about -85 to 85).`);
  }
  if (finite(width) && finite(height) && (px[0] < 0 || px[1] < 0 || px[0] > width || px[1] > height)) {
    throw new DataError(`The pixel ${px[0]}, ${px[1]} is outside the image (${width} by ${height}).`);
  }
  const origin = ORIGINS.includes(p.origin) ? p.origin : 'entered';
  const out = { pixel: [px[0], px[1]], geo: [geo[0], geo[1]], origin };
  for (const k of ['label', 'name', 'id', 'source']) if (typeof p[k] === 'string' && p[k].trim()) out[k] = p[k].trim();
  // How it was found, in words, when that is worth saying (a candidate of a search wider than the Scope: name-route.js widenNote).
  if (typeof p.note === 'string' && p.note.trim()) out.note = p.note.trim().slice(0, 600);
  return out;
}

/** The georeference shape index.js works with, from control points and the image's size. */
const toGeoref = (points, width, height) => ({
  image: { width, height },
  controlPoints: points.map((p) => ({ resource: p.pixel, geo: p.geo })),
});

/**
 * What the points are, as one text: the fit asked for and every pixel and position, in order. A fit carries
 * the key of the points it was made from (`of`), so that nothing is written from a fit of other points.
 */
export const pointsKey = (points, fit = 'helmert') => `${fit}|${points.map((p) => `${p.pixel[0]},${p.pixel[1]},${p.geo[0]},${p.geo[1]}`).join(';')}`;
/** Whether `f` (what fitPoints or assess gave) is the fit of exactly these points. */
export const fitIsOf = (f, points) => !!f && Array.isArray(points) && Array.isArray(f.metres) && f.metres.length === points.length && f.of === pointsKey(points, f.fit);
const notStraight = (what) => new DataError(`${what} can say only a fit that keeps straight lines straight (Helmert or Affine), and this fit bends the map. Nothing was written.`);
const tooMany = (n) => `There are ${n.toLocaleString('en-GB')} control points, and this tool fits at most ${MAX_POINTS}: more than that takes too long in a browser. Take some out (a few dozen, spread over the whole map, are enough for any fit here).`;
const notOfThese = () => new DataError('The fit is not the fit of these control points: they have changed since it was made. Nothing was written; try again in a moment.');

/** Positions on the ground closer than this, in metres, are one place: no fit can tell them apart. */
export const SAME_PLACE_METRES = 1;
/** The first two points less than SAME_PLACE_METRES apart on the ground, as [i, k] (from 0), or null. Sorted by latitude, so not every pair is measured. */
function samePlace(points) {
  const order = points.map((_, i) => i).sort((x, y) => points[x].geo[1] - points[y].geo[1]);
  for (let a = 0; a < order.length; a++) {
    for (let b = a + 1; b < order.length && points[order[b]].geo[1] - points[order[a]].geo[1] < 1e-5; b++) {
      if (groundMetres(points[order[a]].geo, points[order[b]].geo) < SAME_PLACE_METRES) return [order[a], order[b]].sort((x, y) => x - y);
    }
  }
  return null;
}

/**
 * Problems that stop a fit being made, in plain words: too few points, two at the same pixel, two at the same
 * place in the world (under a metre apart: the image would be given no size), points on both sides of the 180°
 * meridian, and, for an affine fit only, every point on one line. A Helmert fit (a turn, one scale and a
 * move) is fixed by two points, so points on one line are enough for it (index.js, LINE_ONLY).
 */
export function checkPoints(points, fit = 'helmert') {
  const { min } = choose(fit);
  const problems = [];
  if (points.length > MAX_POINTS) problems.push(tooMany(points.length));
  if (points.length < min) problems.push(`${FIT_CHOICES[fit].words.split(' (')[0]} needs at least ${min} control points; there ${points.length === 1 ? 'is' : 'are'} ${points.length}.`);
  const seen = new Set();
  for (const p of points) {
    const k = p.pixel.join(',');
    if (seen.has(k)) { problems.push(`Two control points are at the same pixel (${k}).`); break; }
    seen.add(k);
  }
  const same = samePlace(points);
  if (same) problems.push(`Control points ${same[0] + 1} and ${same[1] + 1} are at the same place on the world map (less than a metre apart) but at different places on the image, so the image cannot be given a size. Place one of them again, or delete it.`);
  if (points.length >= 2) {
    try { checkAntimeridian(points, 'the map image'); } catch { problems.push('The control points lie on both sides of the 180° meridian, and a map that crosses it cannot be placed here yet.'); }
  }
  if (fit !== 'helmert' && points.length >= 3) {
    if (collinear(points.map((p) => p.pixel))) problems.push(`Every control point lies on one straight line across the image, so ${fitNoun(fit)} cannot tell how to stretch the map away from that line. Add a point off the line, or choose Helmert.`);
    else if (collinear(points.map((p) => toMercator(p.geo)))) problems.push(`Every control point lies on one straight line on the ground, so ${fitNoun(fit)} cannot tell how to stretch the map away from that line. Add a point off the line, or choose Helmert.`);
  }
  return problems;
}
/** On one line: none further from the line through the first point and the one furthest from it than a ten-thousandth of that length (index.js, FLAT). */
function collinear(ps) {
  const [a] = ps;
  const far = ps.reduce((best, p) => (Math.hypot(p[0] - a[0], p[1] - a[1]) > Math.hypot(best[0] - a[0], best[1] - a[1]) ? p : best), a);
  const len = Math.hypot(far[0] - a[0], far[1] - a[1]);
  if (!len) return true;
  return ps.every((p) => Math.abs(((far[0] - a[0]) * (p[1] - a[1]) - (far[1] - a[1]) * (p[0] - a[0])) / len) <= 1e-4 * len);
}

/** Metres on the ground (in Web Mercator) to a pixel, from an affine [a, b, c, d, e, f]: the square root of its area factor; 0 for a fit that flattens the image. */
export const affineScale = (affine) => { const det = affine[0] * affine[4] - affine[1] * affine[3]; return Number.isFinite(det) ? Math.sqrt(Math.abs(det)) : NaN; };

/**
 * Fit the points. Returns { fit, width, height, forward(pixel) -> [lon, lat], mercator(pixel) -> [x, y], affine,
 * metres, rmsMetres, maxMetres, worst, of, pixels } where affine is [a, b, c, d, e, f] with x = a*px + b*py + c and
 * y = d*px + e*py + f in EPSG:3857 metres (null for a fit that is not straight: a thin plate spline has none),
 * pixel measured from the image's top left corner, metres[i] is the miss of point i (for a thin plate spline,
 * which passes through every point, nothing but rounding), `of` is pointsKey() of the points fitted and `pixels`
 * their places on the image (the mesh the image is drawn by is checked at each: warp.js). A refusal (too few points, a degenerate set, a fit
 * that gives the image no size) is a DataError.
 */
export async function fitPoints(points, { width, height, fit = 'helmert' } = {}) {
  if (!finite(width) || !finite(height) || width <= 0 || height <= 0) throw new DataError('The image size is needed to fit control points.');
  const problems = checkPoints(points, fit);
  if (problems.length) throw new DataError(problems[0]);
  return fitChecked(points, { width, height, fit });
}
/** The fit of points already checked (checkPoints), or of a set left when one of them is taken out. */
async function fitChecked(points, { width, height, fit }) {
  const g = toGeoref(points, width, height);
  const entry = await transformerFor(g, fit);
  const { t } = entry;
  const merc = (px) => t.transformToGeo(px);
  const forward = (px) => fromMercator(merc(px));
  const straight = isStraight(fit);
  // The scale at the image's corner for a straight fit (which is the whole fit); at its middle for one that bends.
  const at = straight ? [0, 0] : [width / 2, height / 2];
  const o = merc(at), ex = merc([at[0] + 1, at[1]]), ey = merc([at[0], at[1] + 1]);
  const local = [ex[0] - o[0], ey[0] - o[0], o[0], ex[1] - o[1], ey[1] - o[1], o[1]];
  // A scale that is not above zero places every pixel at one spot (or on one line): not a fit of a map.
  if (!(affineScale(local) > 1e-9)) throw new DataError('The fit gives the image no size on the ground, so it cannot be placed; check that the control points are at different places in the world.');
  const affine = straight ? local : null;
  // A fit that passes through every point (index.js gives it no residuals) is measured here all the same: what is left is rounding.
  const metres = residualsMetres(g, fit, t) ?? (straight ? null : points.map((p) => groundMetres(forward(p.pixel), p.geo)));
  if (!metres || !metres.every(Number.isFinite)) throw new DataError('The fit gave a position that is not a number; check the control points.');
  const rms = Math.sqrt(metres.reduce((s, v) => s + v * v, 0) / metres.length);
  const worst = metres.indexOf(Math.max(...metres));
  return { fit, width, height, forward, mercator: merc, affine, metres, rmsMetres: rms, maxMetres: metres[worst], worst, of: pointsKey(points, fit), pixels: points.map((p) => [p.pixel[0], p.pixel[1]]) };
}

/**
 * Each point left out in turn: [{ miss, restRms } | null]. `miss` is how far the fit of the rest puts the point
 * from where it was placed; `restRms` how well the rest agree among themselves without it (their own fit's
 * root mean square miss). null when too few remain, or (an affine fit) those that remain are on one line.
 */
async function leftOut(points, { width, height, fit = 'helmert', brute = false } = {}) {
  const { min } = choose(fit);
  if (fit === 'thinPlateSpline' && !brute) return splineLeftOut(points);
  const out = [];
  for (let i = 0; i < points.length; i++) {
    const rest = points.filter((_, k) => k !== i);
    // The whole set was checked; of what is left only the count and (affine) the line need asking again.
    if (rest.length < min || (fit !== 'helmert' && (collinear(rest.map((p) => p.pixel)) || collinear(rest.map((p) => toMercator(p.geo)))))) { out.push(null); continue; }
    try {
      const f = await fitChecked(rest, { width, height, fit });
      out.push({ miss: groundMetres(f.forward(points[i].pixel), points[i].geo), restRms: f.rmsMetres });
    } catch { out.push(null); }
  }
  return out;
}

/**
 * leftOut() for a thin plate spline, without fitting again for every point. For an interpolating spline the miss at a
 * point left out is known from the ONE fit of all of them (Rippa 1999, "An algorithm for selecting a good value for
 * the parameter c in radial basis function interpolation", his equation 8, which holds as well for a spline with a
 * polynomial part): with A the spline's whole system ([K P; Pᵀ 0], K the kernel r² log r between the points' pixels,
 * P the rows [1, x, y]) and w = A⁻¹ [positions; 0] its weights,
 *     (position of point i) - (where the fit of the others puts it) = w_i / (A⁻¹)_ii,
 * in each of the two Web Mercator axes. One inverse of a matrix of (n + 3) rows, where fitting n times is n of them:
 * 300 points in a fraction of a second where the other way took minutes. The pixels are centred and scaled first (a
 * thin plate spline does not change under a move, a turn or one scale, so the answer is the same and the sums are
 * better behaved). test/georef-warp.test.js holds it to the fit-again figures (`brute: true`).
 * `restRms` is 0: the others always agree with themselves, being passed through. null for a point whose others are
 * too few or on one line, as leftOut gives.
 */
function splineLeftOut(points) {
  const n = points.length, { min } = FIT_CHOICES.thinPlateSpline;
  if (n - 1 < min) return points.map(() => null);
  const cx = points.reduce((a, p) => a + p.pixel[0], 0) / n, cy = points.reduce((a, p) => a + p.pixel[1], 0) / n;
  const sc = Math.max(...points.map((p) => Math.hypot(p.pixel[0] - cx, p.pixel[1] - cy))) || 1;
  const X = points.map((p) => [(p.pixel[0] - cx) / sc, (p.pixel[1] - cy) / sc]), Y = points.map((p) => toMercator(p.geo));
  const N = n + 3, A = Array.from({ length: N }, () => new Float64Array(2 * N));
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) { const r2 = (X[i][0] - X[j][0]) ** 2 + (X[i][1] - X[j][1]) ** 2; A[i][j] = r2 ? 0.5 * r2 * Math.log(r2) : 0; }
    A[i][n] = 1; A[i][n + 1] = X[i][0]; A[i][n + 2] = X[i][1]; A[n][i] = 1; A[n + 1][i] = X[i][0]; A[n + 2][i] = X[i][1];
  }
  for (let i = 0; i < N; i++) A[i][N + i] = 1;
  // The inverse, by Gauss-Jordan with the largest pivot of each column.
  for (let c = 0; c < N; c++) {
    let p = c;
    for (let r = c + 1; r < N; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    [A[c], A[p]] = [A[p], A[c]];
    const d = A[c][c];
    if (!d || !Number.isFinite(d)) return points.map(() => null);
    for (let k = c; k < 2 * N; k++) A[c][k] /= d;
    for (let r = 0; r < N; r++) if (r !== c) { const m = A[r][c]; if (m) for (let k = c; k < 2 * N; k++) A[r][k] -= m * A[c][k]; }
  }
  return points.map((p, i) => {
    const rest = points.filter((_, k) => k !== i);
    if (collinear(rest.map((q) => q.pixel)) || collinear(rest.map((q) => toMercator(q.geo)))) return null;
    let wx = 0, wy = 0;
    for (let j = 0; j < n; j++) { wx += A[i][N + j] * Y[j][0]; wy += A[i][N + j] * Y[j][1]; }
    const d = A[i][N + i], miss = groundMetres(fromMercator([Y[i][0] - wx / d, Y[i][1] - wy / d]), p.geo);
    return Number.isFinite(miss) ? { miss, restRms: 0 } : null;
  });
}

/**
 * How well each point agrees with the others: the point is left out, the rest are fitted, and the
 * miss at the left-out point is measured on the ground. null for a point when too few remain.
 */
export async function leaveOneOut(points, opts = {}) {
  return (await leftOut(points, opts)).map((v) => (v ? v.miss : null));
}

/**
 * The point to doubt, from leftOut()'s figures: its index, or null when no point stands out.
 *
 * One badly placed point drags every fit it is part of, so each of the OTHER points also looks wrong when it is
 * the one left out; the largest leave-one-out miss alone therefore names nothing with few points, or with an
 * affine fit. What does single the bad point out is that the rest agree among themselves only when IT is the
 * one left out. So: the point whose removal leaves the others agreeing best is the one to doubt, when
 *   - the others then place it more than K times further away than they miss each other, and
 *   - leaving out any other point instead leaves a misfit more than K times as large (a clear gap).
 * K is larger the fewer points there are to spare, because a fit with almost nothing to spare agrees with
 * itself by chance: 12 with one point more than the fit needs left, 6 with two, 4 with three or more
 * (measured on thousands of sets scattered by 30 m with no bad point: one named wrongly in about 1 set in 300
 * at the weakest, Helmert with four points or affine with five; under 1 in 1,000 with one point more; none seen
 * beyond that). A set that fits exactly is never flagged: misfits are not counted below `floor` (a metre).
 * With only one more point than the fit needs, leaving one out leaves an exact fit, which says nothing: no
 * point is named.
 */
export function pointToDoubt(left, { min, floor = 1 } = {}) {
  if (!Array.isArray(left) || left.some((v) => !v) || left.length < min + 2) return null;
  const order = left.map((_, i) => i).sort((x, y) => left[x].restRms - left[y].restRms);
  const best = order[0], spare = left.length - 1 - min, K = spare <= 1 ? 12 : spare === 2 ? 6 : 4;
  const base = Math.max(left[best].restRms, floor);
  return left[best].miss > K * base && left[order[1]].restRms > K * base ? best : null;
}

/**
 * The fit with its errors and what to say about them: { ...fit, loo, looRms, worstByLoo, doubt, flags }.
 * `doubt` is the index of the point to doubt (pointToDoubt), or null. `flags` are plain-words warnings: the
 * point to doubt, too few points to show a wrong one, a scale too small for gazetteer points.
 */
export async function assess(points, opts = {}) {
  const f = await fitPoints(points, opts);
  const left = await leftOut(points, opts);
  const loo = left.map((v) => (v ? v.miss : null));
  const known = loo.filter((v) => v !== null);
  const looRms = known.length ? Math.sqrt(known.reduce((s, v) => s + v * v, 0) / known.length) : null;
  const worstByLoo = known.length ? loo.indexOf(Math.max(...known)) : null;
  const flags = [];
  // `numbers`: which point of a longer list each of these is (from 0), when some of that list are left out of the fit (omit.js).
  const label = (i) => points[i].label || points[i].name || `point ${(opts.numbers?.[i] ?? i) + 1}`;
  const { min } = FIT_CHOICES[opts.fit ?? 'helmert'];
  if (!isStraight(f.fit)) {
    // A thin plate spline: its misses are nothing, so no point is named to doubt by them (pointToDoubt's figures are all 0).
    // What it does is said plainly; the leave-one-out figure is the one to read, and its largest is named.
    flags.push('A thin plate spline bends the map so that it passes through every control point exactly. So “Missed by” is nothing for every point, right or wrong, and a point put in the wrong place is not shown up: the map is bent to it instead, and the bend is hidden. The figure to read is “Left out, the others miss it by”.');
    if (worstByLoo !== null) flags.push(`${label(worstByLoo)} is the point the others agree with least: left out, they place it ${fmtMetres(loo[worstByLoo])} from where you put it. Look at it first if the map looks bent where it should not be.`);
    if (points.length < SPLINE_FEW) flags.push(`With fewer than ${SPLINE_FEW} control points a thin plate spline has little to go on, and away from the points it is not to be trusted. Add more, spread over the whole map, or use Helmert or Affine until there are.`);
    const sw = scaleWarning(cornersOf(f));
    if (sw) flags.push(sw);
    return { ...f, loo, looRms, worstByLoo, doubt: null, flags };
  }
  const doubt = pointToDoubt(left, { min });
  if (doubt !== null) {
    flags.push(`${label(doubt)} is the point to doubt: without it the rest place it ${fmtMetres(loo[doubt])} away from where you put it, and agree with each other to within ${fmtMetres(left[doubt].restRms)}.`);
  }
  if (points.length === min) flags.push('There are only as many control points as this fit needs, so it cannot show whether any one is wrong. Add more.');
  else if (points.length === min + 1) flags.push('There is only one control point more than this fit needs, so it can show that the points disagree but not which of them is wrong. Add more.');
  const sw = scaleWarning(cornersOf(f));
  if (sw) flags.push(sw);
  return { ...f, loo, looRms, worstByLoo, doubt, flags };
}

/** A distance in plain words: metres below 1 km, kilometres above. */
export const fmtMetres = (m) => (m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(m < 10000 ? 2 : 1)} km`);

/** The four corners of the image as [longitude, latitude], clockwise from the top left. */
export function cornersOf(f) {
  const { width: w, height: h } = f;
  return [[0, 0], [w, 0], [w, h], [0, h]].map((p) => f.forward(p));
}

/** Whether a corner lies past 180 degrees east or west: its longitude is then no longitude, and is not written. */
export const pastTheDateLine = (corners) => corners.some(([lon]) => !(Math.abs(Number(lon.toFixed(8))) <= 180));

/**
 * A map small enough that a gazetteer point (often a few hundred metres from where a map draws a
 * place) is a large part of it. The gate named in the plan: under about 20 km across.
 */
export function scaleWarning(corners) {
  const across = Math.max(groundMetres(corners[0], corners[1]), groundMetres(corners[3], corners[2]), groundMetres(corners[0], corners[3]), groundMetres(corners[1], corners[2]));
  if (across < 20000) {
    return `This map covers only about ${fmtMetres(across)} across. A gazetteer's point for a place can be 300 m or more from where the map draws it, which is a large part of that. Click the map's own position for each place, and keep the name only as its identity.`;
  }
  return null;
}

// ---- Text outputs -------------------------------------------------------------------------------

const num = (v) => {
  const s = Number(v.toPrecision(15)).toString();
  return /e/.test(s) ? v.toFixed(12).replace(/0+$/, '').replace(/\.$/, '') : s;
};

/**
 * A world file (six lines: pixel size along x, the two rotations, the negative pixel size along y, then
 * the CENTRE of the top left pixel), for the image in EPSG:3857. Use with projectionFile() and the
 * image's own name with its extension changed (.pgw for a PNG, .jgw for a JPEG, or .wld).
 */
export function worldFile(f) {
  if (!f.affine) throw notStraight('A world file');
  const [a, b, , d, e] = f.affine;
  const [cx, cy] = [f.affine[0] * 0.5 + f.affine[1] * 0.5 + f.affine[2], f.affine[3] * 0.5 + f.affine[4] * 0.5 + f.affine[5]];
  return [a, d, b, e, cx, cy].map(num).join('\n') + '\n';
}
/** The world file's extension for an image's own file name, or '.wld'. */
export function worldFileExtension(fileName) {
  const m = /\.([a-z0-9]+)$/i.exec(fileName || '')?.[1]?.toLowerCase();
  return { png: '.pgw', jpg: '.jgw', jpeg: '.jgw', webp: '.wld', tif: '.tfw', tiff: '.tfw' }[m] ?? '.wld';
}
/** The projection file that goes with the world file: EPSG:3857, Web Mercator, as well-known text. */
export function projectionFile() {
  return 'PROJCS["WGS 84 / Pseudo-Mercator",GEOGCS["WGS 84",DATUM["WGS_1984",SPHEROID["WGS 84",6378137,298.257223563]],PRIMEM["Greenwich",0],UNIT["degree",0.0174532925199433]],PROJECTION["Mercator_1SP"],PARAMETER["central_meridian",0],PARAMETER["scale_factor",1],PARAMETER["false_easting",0],PARAMETER["false_northing",0],UNIT["metre",1],AXIS["Easting",EAST],AXIS["Northing",NORTH],EXTENSION["PROJ4","+proj=merc +a=6378137 +b=6378137 +lat_ts=0 +lon_0=0 +x_0=0 +y_0=0 +k=1 +units=m +nadgrids=@null +wktext +no_defs"]]\n';
}

/**
 * The four corners as the snippet MapLibre GL takes for an image source (a JSON object), top left,
 * top right, bottom right, bottom left, each [longitude, latitude]. `url` is the image's address. A map with a
 * corner past 180 degrees is refused: no longitude says that corner (brought back into -180 to 180, it would
 * stretch the image across the whole world).
 */
export function cornerSnippet(f, url = 'MAP-IMAGE-ADDRESS') {
  if (!f.affine) throw notStraight('Four corners');
  const corners = cornersOf(f);
  if (pastTheDateLine(corners)) throw new DataError('A corner of this map lies past 180°, where there is no longitude to write for it. Nothing was written.');
  return JSON.stringify({ type: 'image', url, coordinates: corners.map((c) => c.map((v) => Number(v.toFixed(8)))) }, null, 2) + '\n';
}

const CSV_HEAD = ['pixel_x', 'pixel_y', 'longitude', 'latitude', 'label', 'name', 'identifier', 'source', 'origin', 'note'];
// Text a spreadsheet would run as a formula is given a leading apostrophe, as in the flat table (src/formats/flat.js); and text that already
// begins with apostrophes before such a start is given one more, so that readPointsCsv takes off exactly what was put on. A + or - is let be only
// where the whole cell is a plain number: "-1+cmd" begins as one, and is run as a formula.
const RUN = /^'*(?:[=@\t\r]|[+-](?!(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$))/;
const csvText = (v) => (typeof v === 'string' && RUN.test(v) ? `'${v}` : v);
const csvUntext = (v) => (v.startsWith("'") && RUN.test(v) ? v.slice(1) : v);
const csvCell = (v) => { const s = v === undefined || v === null ? '' : String(v); return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
/**
 * The control points as CSV (a header, then one row each), the form this tool reads back. EVERY point is written,
 * whatever the fit makes of it. When `f`, the fit of exactly these points, leaves some of them out (omit.js), a last
 * column, used_in_fit, says "no" for those and "yes" for the others; it is for the reader, and is not read back:
 * which points a fit leaves out is worked out again from the points themselves.
 */
export function pointsCsv(points, f = null) {
  const out = f?.omitted?.length && fitIsOf(f, points) ? new Set(f.omitted) : null;
  const rows = points.map((p, i) => [num(p.pixel[0]), num(p.pixel[1]), num(p.geo[0]), num(p.geo[1]), ...[p.label, p.name, p.id, p.source, p.origin, p.note].map(csvText), ...(out ? [out.has(i) ? 'no' : 'yes'] : [])].map(csvCell).join(','));
  return [[...CSV_HEAD, ...(out ? ['used_in_fit'] : [])].join(','), ...rows].join('\n') + '\n';
}
function csvRows(text) {
  const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
    else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim() !== ''));
}
/**
 * Control points from CSV: our own file, or one that has pixel x, pixel y, longitude and latitude
 * columns under common names (so that work begun elsewhere can go on). A DataError in plain words
 * for a file that has none of them, and for a row with one of the four numbers missing (an empty cell is
 * not 0). QGIS's mapX and mapY are positions in the world, not pixels, so they are not read as pixels.
 * A row that does not say how its point was made (no origin column, or none of ORIGINS in it) is 'entered'.
 */
export function readPointsCsv(text, size = {}) {
  const rows = csvRows(String(text).replace(/^﻿/, ''));
  if (rows.length < 2) throw new DataError('The control points file has no rows.');
  if (rows.length - 1 > MAX_POINTS) throw new DataError(`The control points file has ${(rows.length - 1).toLocaleString('en-GB')} rows, and this tool takes at most ${MAX_POINTS} control points: more than that takes too long to fit in a browser. Nothing was read. Take some out (a few dozen, spread over the whole map, are enough for any fit here).`);
  const head = rows[0].map((h) => h.trim().toLowerCase());
  const col = (...names) => head.findIndex((h) => names.includes(h));
  const ix = col('pixel_x', 'pixelx', 'x', 'sourcex', 'source_x'), iy = col('pixel_y', 'pixely', 'y', 'sourcey', 'source_y');
  const ilon = col('longitude', 'lon', 'lng', 'long', 'targetx', 'target_x', 'x_geo'), ilat = col('latitude', 'lat', 'targety', 'target_y', 'y_geo');
  if ([ix, iy, ilon, ilat].some((i) => i < 0)) throw new DataError('The control points file needs columns for the pixel (pixel_x, pixel_y) and the position (longitude, latitude).');
  const opt = { label: col('label'), name: col('name'), id: col('identifier', 'id'), source: col('source'), origin: col('origin'), note: col('note') };
  const needed = [[ix, 'pixel across'], [iy, 'pixel down'], [ilon, 'longitude'], [ilat, 'latitude']];
  return rows.slice(1).map((r, n) => {
    const get = (i) => (i >= 0 ? (r[i] ?? '').trim() : '');
    const row = `Row ${n + 2} of the control points file`;
    const empty = needed.filter(([i]) => get(i) === '').map(([i, what]) => `${what} (column “${rows[0][i].trim()}”)`);
    if (empty.length) throw new DataError(`${row}: it has no ${empty.join(' and no ')}. An empty cell is not read as 0; fill it in, or take the row out.`);
    const notNumber = needed.filter(([i]) => !Number.isFinite(Number(get(i)))).map(([i, what]) => `${what} (“${get(i)}”)`);
    if (notNumber.length) throw new DataError(`${row}: its ${notNumber.join(' and its ')} ${notNumber.length === 1 ? 'is' : 'are'} not a number.`);
    const o = { pixel: [Number(get(ix)), Number(get(iy))], geo: [Number(get(ilon)), Number(get(ilat))] };
    for (const k of Object.keys(opt)) { const v = csvUntext(get(opt[k])); if (v) o[k] = v; }
    try { return controlPoint(o, size); } catch (e) { throw new DataError(`${row}: ${e.message}`); }
  });
}

/**
 * The georeference record: our own JSON, not a Georeference Annotation (which an image that is not
 * on a IIIF server cannot honestly be). Plain data; nothing in it is a secret. `f` must be the fit of exactly
 * these points (fitIsOf): a fit of others is refused with a DataError, and nothing is made.
 */
export function georeferenceRecord(points, f, { image, licence, licenceUrl = null, attribution, when = new Date().toISOString(), version = '' } = {}) {
  if (!fitIsOf(f, points)) throw notOfThese();
  const corners = cornersOf(f), past = pastTheDateLine(corners);
  // Control points left out of the fit (omit.js): every point is still written, each saying whether the fit uses it.
  const out = f.omitted?.length ? new Set(f.omitted) : null;
  return {
    type: 'PlatoGeoreferenceRecord',
    tool: `${TOOL_NAME}${version ? ` (PLATO Tools ${version})` : ''}`,
    created: when,
    // `source`: where an image fetched from Wikimedia Commons came from (commons.js, sourceFor): its file, its page, the version, and whether
    // this is the original or a smaller copy (the width and height here are always those of the image the points are on).
    image: { name: image?.name ?? null, sha256: image?.sha256 ?? null, width: f.width, height: f.height, ...(image?.source ? { source: image.source } : {}) },
    licence: licence ?? null,
    ...(licenceUrl ? { licenceUrl } : {}),
    attribution: attribution ?? null,
    crs: 'EPSG:3857',
    transformation: f.fit,
    controlPoints: points.map((p, i) => ({
      pixel: p.pixel, geo: p.geo, label: p.label ?? null, name: p.name ?? null, identifier: p.id ?? null, source: p.source ?? null, origin: p.origin, ...(p.note ? { note: p.note } : {}),
      residualMetres: round1(f.metres[i]),
      ...(out ? { usedInFit: !out.has(i) } : {}),
    })),
    ...(out ? { controlPointsUsed: points.length - out.size, controlPointsLeftOut: f.omitted.map((i) => i + 1), leftOutBecause: f.omittedWhy === 'short' ? 'With every control point the thin plate spline bent the map too sharply to be drawn truly.' : 'With every control point the thin plate spline folded the map over on itself.' } : {}),
    affine: f.affine,
    looRmsMetres: round1(f.looRms ?? null),
    corners: past ? null : corners,
    // How to read the numbers above, so that nobody has to guess.
    conventions: {
      affine: 'affine is [a, b, c, d, e, f]: x = a*px + b*py + c and y = d*px + e*py + f, where x, y are EPSG:3857 metres and px, py a pixel position. It is null for a thin plate spline, which is not an affine map: that fit is said by its control points alone, and passes through each of them.',
      pixels: 'Pixel positions are measured from the top left CORNER of the image (0, 0), px across and py down; the centre of the top left pixel is 0.5, 0.5.',
      worldFile: 'A world file counts from pixel CENTRES: its six lines are a, d, b, e, then x and y at px = 0.5, py = 0.5 (c + a/2 + b/2 and f + d/2 + e/2).',
      corners: 'corners are the image’s four corners as [longitude, latitude] (WGS84), clockwise from the top left. Under a thin plate spline the image’s edges between them are curved.' + (past ? ' They are null here: a corner lies past 180°, where there is no longitude to give.' : ''),
      residuals: 'residualMetres is how far the fit puts each control point from where it was placed. A thin plate spline passes through every point, so its residuals are 0 and say nothing; looRmsMetres (each point left out in turn, the root mean square of how far the others then miss it) is the figure to read, and is null when too few points remain to fit.',
      ...(out ? { leftOut: 'controlPointsLeftOut are the control points (counted from 1, in the order of controlPoints) that the fit does not use: with them it folded the map over on itself, or bent it too sharply to be drawn, so the tool left them out. They are kept here, each with usedInFit false; the fit (transformation, corners, rmsMetres, maxMetres, looRmsMetres) is of the controlPointsUsed others alone. For a point left out, residualMetres is how far that fit puts it from where it was placed.' } : {}),
    },
    rmsMetres: round1(f.rmsMetres),
    maxMetres: round1(f.maxMetres),
  };
}
const round1 = (v) => (v === null || v === undefined ? null : Math.round(v * 10) / 10);

/**
 * The metadata of the web map tiles (a PMTiles archive) made from this fit: PMTiles' own keys (name, description,
 * attribution, type, version, format) and, under `georeference`, what the tiles are of. `f` must be the fit of
 * exactly these points (fitIsOf), as for the record. Plain data: the licence and the credit are the ones the
 * person gave for the image, and nothing else of the person is written. `beyond`: in words, how much of the image
 * lies past the edge of the world and so is not in the tiles, or null.
 */
export function tilesMetadata(points, f, { image, licence, attribution, version = '', when = new Date().toISOString(), format = 'png', minZoom, maxZoom, mesh, meshTriangles, meshWithin, beyond = null } = {}) {
  if (!fitIsOf(f, points)) throw notOfThese();
  const tool = `${TOOL_NAME}${version ? ` (PLATO Tools ${version})` : ''}`;
  const credit = [attribution, licence].filter(Boolean).join(', ');
  // Control points left out of the fit (omit.js): the count is of those used, and which were left out is said.
  const left = (f.omitted || []).map((i) => i + 1), used = points.length - left.length;
  const leftWords = left.length ? `; ${left.length === 1 ? `point ${left[0]}` : `points ${left.slice(0, -1).join(', ')} and ${left[left.length - 1]}`} of the ${points.length} left out of the fit` : '';
  return {
    name: image?.name ?? 'map',
    description: `The map image “${image?.name ?? 'map'}” placed on the world map by ${used} control point${used === 1 ? '' : 's'} (${FIT_CHOICES[f.fit].words.split(' (')[0]}${leftWords}), as web map tiles in Web Mercator.${beyond ? ` ${beyond}` : ''} Made in a browser with ${tool}.`,
    attribution: credit,
    type: 'overlay',
    version: '1',
    format,
    georeference: {
      tool, created: when, crs: 'EPSG:3857', tileSize: 256, minZoom, maxZoom,
      image: { name: image?.name ?? null, sha256: image?.sha256 ?? null, width: f.width, height: f.height },
      licence: licence ?? null, attribution: attribution ?? null,
      transformation: f.fit, controlPoints: used,
      ...(beyond ? { notInTheTiles: beyond } : {}),
      ...(left.length ? { controlPointsLeftOut: left, leftOutNote: `Of ${points.length} control points, ${left.length} ${left.length === 1 ? 'was' : 'were'} left out of the fit (numbered from 1 in the control points file and the record): with ${left.length === 1 ? 'it' : 'them'} the thin plate spline ${f.omittedWhy === 'short' ? 'bent the map too sharply to be drawn truly' : 'folded the map over on itself'}. controlPoints, rmsMetres, maxMetres and looRmsMetres are of the points used.` } : {}),
      rmsMetres: round1(f.rmsMetres), maxMetres: round1(f.maxMetres), looRmsMetres: round1(f.looRms ?? null),
      mesh: mesh ?? null, meshTriangles: meshTriangles ?? null, meshWithinPixels: meshWithin === null || meshWithin === undefined ? null : Math.round(meshWithin * 100) / 100,
      note: 'rmsMetres is the root mean square of how far the fit puts the control points from where they were placed; a thin plate spline passes through every point, so its figure is 0 and looRmsMetres (each point left out in turn) is the one to read. The image was drawn as meshTriangles triangles: mesh is how many cells across and down it was cut into at first, each cut finer wherever the triangles were further from the fit than half a pixel of the most detailed zoom; meshWithinPixels is the furthest they were found to be (null for a straight fit, which two triangles draw exactly).',
    },
  };
}
