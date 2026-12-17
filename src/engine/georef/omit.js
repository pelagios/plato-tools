// The map-image tool: a thin plate spline that folds the map over on itself, or bends it too sharply to be drawn
// truly, is made sound by LEAVING OUT the control points that cause it. Nothing is deleted: the points left out stay
// in the list, are said to be left out wherever the points are shown or written, and come back by themselves when
// they no longer do harm, because this is worked out again for every fit.
//
//   import { soundFit, usedPoints, OMIT_KEEP } from './omit.js'
//   const { fit, mesh, fold, short, gaveUp } = await soundFit(points, { width, height, fit: 'thinPlateSpline' });
//
// THE JUDGE of a fit is what it always was: the fit itself (author.js: Allmaps' transformation), its measured mesh and
// the fold-over check (warp.js: forwardMesh, foldOver, mesh.short). The fit given back is sound by that judge, or is
// the fit of every point with its fault, as before this was written. But the judge is slow (with 300 points, half a
// second for a sound fit and up to two for one at fault), so it is not asked which point to leave out.
//
// WHICH POINT is chosen with a thin plate spline worked here (the same spline: one system [K P; Pᵀ 0] of the points'
// pixels, inverted once, as author.js's splineLeftOut does for the leave-one-out figures). From the inverse:
//   - the leave-one-out miss of every point is w_i / (A⁻¹)_ii (Rippa 1999), for nothing;
//   - the spline WITHOUT point i has the weights w - (w_i / (A⁻¹)_ii) · (A⁻¹)'s column i, for one pass over the points;
//   - and the inverse without point i is A⁻¹ less (column i)(row i) / (A⁻¹)_ii, for one pass over the matrix.
// So a point can be tried out of the fit without fitting again. The search, the same for the same points every time
// (no clock is read, nothing is random):
//   1. The fit of every point is looked at on a plain grid (QUICK cells each way) and round its control points
//      (foldOver's own look); a fit with no fold there is given to the judge. Sound: nothing is left out.
//   2. While there is a fault: the points NEAR it (inside its box on the image, and the nearest to it, OMIT_NEAR at
//      least) are ranked by their leave-one-out miss, the largest first: the points the others agree with least.
//      The first OMIT_TRY of them are each tried out of the fit, and what is still wrong near the fault is measured
//      (for a fold: how many places are still turned over, on a grid over the fault and round the points there; for a
//      bend too sharp to draw: the largest weight left on a point there, which is what makes the bend). The one whose
//      leaving out helps most is left out (the largest leave-one-out miss when they are level). When none of them
//      cures or lessens a fold, the rest near it and then others are tried the same way (OMIT_WIDE in all; only the
//      first OMIT_TRY once OMIT_MANY points are out, so that a hopeless set of 300 is not slow).
//   3. When nothing is seen wrong there any more, the fit of the points left is made and looked at as in 1. A new
//      fault: back to 2. After OMIT_SINGLY faults found by the judge, points go a few at a time between its looks.
//   4. The points left out, the last first, are then tried back in (one by one, or in runs that are halved when the
//      fit is at fault with a run), at most OMIT_RESTORE times, and stay out only if the fit is at fault with them.
//
// IT GOES ON UNTIL THE FIT CAN BE DRAWN (the owner's decision, December 2026). There is no limit on how many points
// are left out but the spline's own floor of three (OMIT_KEEP), at which it is a plain affine fit and cannot fold.
// Every point left out is still kept, shown, and written to the dataset. `gaveUp` ('none') is left only for points no
// three of which can be fitted. A straight fit (Helmert, affine) cannot fold, and is given back exactly as assess()
// gives it. The page is told how the straight fits of every point compare (`compare`), so that it can recommend one.
import { assess, fitPoints, checkPoints, pointsKey, isStraight, FIT_CHOICES } from './author.js';
import { groundMetres, toMercator } from './index.js';
import { forwardMesh, foldOver } from './warp.js';

/** The fewest control points a fit may be left with: a thin plate spline of three is an affine fit, which cannot fold. */
export const OMIT_KEEP = FIT_CHOICES.thinPlateSpline.min;
/** How many of the points near a fault are looked at, at least; and how many of them (those the others agree with least) are each tried. */
export const OMIT_NEAR = 8, OMIT_TRY = 3;
/** At most how many points are tried out of the fit at one step when those first OMIT_TRY are not enough (the rest of those near the fault, then others, nearest first). */
export const OMIT_WIDE = 40;
/** After this many points are out, only the first OMIT_TRY are tried at a step. */
export const OMIT_MANY = 20;
/** After the judge has found a fault this many times, points are left out a few at a time between its looks. */
export const OMIT_SINGLY = 8;
/** At most how many times the judge is asked in trying points back in; those not yet tried then stay out. */
export const OMIT_RESTORE = 60;
/** Cells across and down of the plain grid a fit is first looked at by; and of the grid over a fault that a trial is measured on. */
const QUICK = 48, LOCAL = 24, CONFIRM = 40;

/** The control points a fit uses: all of them, or those not left out (`f.omitted`). */
export const usedPoints = (points, f) => (f?.omitted?.length ? points.filter((_, i) => !f.omitted.includes(i)) : points);

/**
 * The places in `box` (on the image, grown by a cell of the plain grid) where the fit itself turns the map over: the sign of its
 * Jacobian, by a step of a quarter of a pixel, against the sound one, on a grid of CONFIRM places each way. [] when the sound way is not known.
 */
function turnedIn(f, box, sound) {
  const out = [];
  if (!sound) return out;
  const gx = f.width / QUICK, gy = f.height / QUICK, e = 0.25;
  const x0 = Math.max(0, box[0] - gx), y0 = Math.max(0, box[1] - gy), x1 = Math.min(f.width - e, box[2] + gx), y1 = Math.min(f.height - e, box[3] + gy);
  for (let j = 0; j <= CONFIRM; j++) for (let i = 0; i <= CONFIRM; i++) {
    const x = x0 + ((x1 - x0) * i) / CONFIRM, y = y0 + ((y1 - y0) * j) / CONFIRM;
    const o = f.mercator([x, y]), a = f.mercator([x + e, y]), b = f.mercator([x, y + e]);
    const det = (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    if ((det > 0 ? 1 : det < 0 ? -1 : 0) !== sound) out.push([x, y]);
  }
  return out;
}
/**
 * What the judge makes of a fit `f` (what author.js's fitPoints or assess gave): { fault, mesh }. `fault` is null for a
 * sound fit, else { kind: 'fold' | 'short', box: [x0, y0, x1, y1] on the image }. A fold that a plain grid shows is
 * not measured further (`mesh` is then null): the measured mesh of a folded fit is the slowest there is.
 */
function judge(f) {
  const plain = forwardMesh(f, QUICK), seen = foldOver(plain);
  // A fold the plain grid shows is believed only when the FIT ITSELF is turned over there: near a control point (`places`), or at a
  // place of a finer look over the turned triangles' box (turnedIn). A coarse triangle can come out turned where the fit only squeezes
  // the map hard and folds nothing; such a fit goes on to the measured mesh, which is the judge.
  let turned = plain.turned;
  if (seen) {
    if (seen.places) return { fault: { kind: 'fold', box: seen.box }, mesh: null, turned };
    const more = turnedIn(f, seen.box, plain.sound);
    if (more.length) return { fault: { kind: 'fold', box: seen.box }, mesh: null, turned: more };
  }
  const mesh = forwardMesh(f, null, { turned }), fold = foldOver(mesh);
  if (fold) return { fault: { kind: 'fold', box: fold.box }, mesh };
  if (mesh.short) return { fault: { kind: 'short', box: [...mesh.short.pixel, ...mesh.short.pixel] }, mesh };
  return { fault: null, mesh };
}

/**
 * The thin plate spline of `points`, worked here for the search alone (see the top of this file). The pixels are
 * centred and scaled, as in author.js's splineLeftOut. null when the system cannot be inverted.
 *   alive[i]        whether point i is still in the fit;
 *   loo(i)          how far the others put point i from where it was placed (Web Mercator metres);
 *   without(i)      the weights of the spline without point i, or null when it cannot be told;
 *   drop(i, w)      point i taken out for good (w: without(i));
 *   turn(x, y, w)   which way round the spline of weights w turns the map at image pixel (x, y): 1, -1 or 0;
 *   weight(i, w)    the size of point i's weight in w.
 */
function ownSpline(points) {
  const n = points.length, N = n + 3;
  const cx = points.reduce((a, p) => a + p.pixel[0], 0) / n, cy = points.reduce((a, p) => a + p.pixel[1], 0) / n;
  const sc = Math.max(...points.map((p) => Math.hypot(p.pixel[0] - cx, p.pixel[1] - cy))) || 1;
  const X = new Float64Array(n), Y = new Float64Array(n), U = new Float64Array(n), V = new Float64Array(n);
  points.forEach((p, i) => { X[i] = (p.pixel[0] - cx) / sc; Y[i] = (p.pixel[1] - cy) / sc; const m = toMercator(p.geo); U[i] = m[0]; V[i] = m[1]; });
  const A = Array.from({ length: N }, () => new Float64Array(2 * N));
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) { const r2 = (X[i] - X[j]) ** 2 + (Y[i] - Y[j]) ** 2; A[i][j] = r2 ? 0.5 * r2 * Math.log(r2) : 0; }
    A[i][n] = 1; A[i][n + 1] = X[i]; A[i][n + 2] = Y[i]; A[n][i] = 1; A[n + 1][i] = X[i]; A[n + 2][i] = Y[i];
  }
  for (let i = 0; i < N; i++) A[i][N + i] = 1;
  // The inverse, by Gauss-Jordan with the largest pivot of each column.
  for (let c = 0; c < N; c++) {
    let p = c;
    for (let r = c + 1; r < N; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    [A[c], A[p]] = [A[p], A[c]];
    const d = A[c][c];
    if (!d || !Number.isFinite(d)) return null;
    for (let k = c; k < 2 * N; k++) A[c][k] /= d;
    for (let r = 0; r < N; r++) if (r !== c) { const m = A[r][c]; if (m) { const row = A[r], piv = A[c]; for (let k = c; k < 2 * N; k++) row[k] -= m * piv[k]; } }
  }
  const inv = A.map((row) => row.slice(N));
  let wu = new Float64Array(N), wv = new Float64Array(N);
  for (let r = 0; r < N; r++) { let a = 0, b = 0; const row = inv[r]; for (let j = 0; j < n; j++) { a += row[j] * U[j]; b += row[j] * V[j]; } wu[r] = a; wv[r] = b; }
  const alive = new Uint8Array(n).fill(1);
  const at = (x, y, w) => {
    const u = (x - cx) / sc, v = (y - cy) / sc, [a, b] = w;
    let mu = a[n] + a[n + 1] * u + a[n + 2] * v, mv = b[n] + b[n + 1] * u + b[n + 2] * v;
    for (let j = 0; j < n; j++) {
      if (!a[j] && !b[j]) continue;
      const r2 = (u - X[j]) ** 2 + (v - Y[j]) ** 2;
      if (r2) { const k = 0.5 * r2 * Math.log(r2); mu += a[j] * k; mv += b[j] * k; }
    }
    return [mu, mv];
  };
  return {
    alive, weights: () => [wu, wv],
    loo: (i) => { const d = inv[i][i]; return d ? Math.hypot(wu[i] / d, wv[i] / d) : Infinity; },
    without(i) {
      const d = inv[i][i];
      if (!d || !Number.isFinite(d)) return null;
      const a = new Float64Array(N), b = new Float64Array(N), fu = wu[i] / d, fv = wv[i] / d;
      for (let r = 0; r < N; r++) { a[r] = wu[r] - fu * inv[r][i]; b[r] = wv[r] - fv * inv[r][i]; }
      a[i] = 0; b[i] = 0;
      return a.every(Number.isFinite) && b.every(Number.isFinite) ? [a, b] : null;
    },
    drop(i, w) {
      const d = inv[i][i], col = inv.map((row) => row[i]), rowI = Float64Array.from(inv[i]);
      for (let r = 0; r < N; r++) { const m = col[r] / d; if (m) { const row = inv[r]; for (let k = 0; k < N; k++) row[k] -= m * rowI[k]; } }
      for (let k = 0; k < N; k++) { inv[i][k] = 0; inv[k][i] = 0; }
      [wu, wv] = w; alive[i] = 0;
    },
    turn(x, y, w, e = 0.5) {
      const o = at(x, y, w), a = at(x + e, y, w), b = at(x, y + e, w);
      const det = (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
      return det > 0 ? 1 : det < 0 ? -1 : 0;
    },
    weight: (i, w) => Math.hypot(w[0][i], w[1][i]),
  };
}
/** The way round a sound map of these points turns the map (warp.js, soundTurn: the sign of their best straight map). */
function soundTurn(points) {
  const n = points.length, m = points.map((p) => toMercator(p.geo));
  const cx = points.reduce((a, p) => a + p.pixel[0], 0) / n, cy = points.reduce((a, p) => a + p.pixel[1], 0) / n, cu = m.reduce((a, p) => a + p[0], 0) / n, cv = m.reduce((a, p) => a + p[1], 0) / n;
  let xu = 0, yu = 0, xv = 0, yv = 0;
  points.forEach((p, i) => { const x = p.pixel[0] - cx, y = p.pixel[1] - cy, u = m[i][0] - cu, v = m[i][1] - cv; xu += x * u; yu += y * u; xv += x * v; yv += y * v; });
  const det = xu * yv - yu * xv;
  return det > 0 ? 1 : det < 0 ? -1 : 0;
}
const rootMeanSquare = (list) => { const v = list.filter((x) => Number.isFinite(x)); return v.length === list.length && v.length ? Math.sqrt(v.reduce((s, x) => s + x * x, 0) / v.length) : null; };
/**
 * How the spline with points left out and the straight fits of EVERY point compare, on the one measure: the root mean
 * square, over the points the SPLINE USES (`kept`), of how far a fit made without a point puts it from where it was
 * placed. The points left out are not counted: their misses are gross, swamp the figure, and pull a straight fit of
 * every point towards them, so that it would seem the better by a hair when it is far worse everywhere else.
 * { spline, helmert, affine, better }, the figures in metres or null; `better` is 'helmert', 'polynomial' or null:
 * the straight fit that does better than the spline there, if one does.
 */
async function comparison(points, opts, left, kept) {
  const at = (loo) => rootMeanSquare(kept.map((i) => loo[i]));
  const of = async (fit) => { try { return at((await assess(points, { ...opts, fit })).loo); } catch { return null; } };
  const spline = at(left), helmert = await of('helmert'), affine = await of('polynomial');
  const best = [['polynomial', affine], ['helmert', helmert]].filter(([, v]) => v !== null).sort((a, b) => a[1] - b[1])[0];
  return { spline, helmert, affine, better: best && spline !== null && best[1] < spline ? best[0] : null };
}
/** How far a pixel is from a box on the image (0 inside it). */
const fromBox = (p, [x0, y0, x1, y1]) => Math.hypot(Math.max(x0 - p[0], 0, p[0] - x1), Math.max(y0 - p[1], 0, p[1] - y1));

/**
 * The fit of `points` to use: { fit, mesh, fold, short, gaveUp }.
 * - `fit`: what author.js's assess gives, of the points that are USED, with every list as long as `points` and in their
 *   order: `metres[i]` and `loo[i]` of a point left out are both how far the fit of the others puts it from where it
 *   was placed (which is what "left out, the others miss it by" means); `rmsMetres`, `maxMetres`, `worst`, `looRms`
 *   and `worstByLoo` are of the points used alone; `of` is pointsKey() of ALL the points (so that fitIsOf holds, and a
 *   change to any point, used or not, is a change of fit); `pixels` are the used points' places on the image and
 *   `keptIndex[k]` which point (from 0) the k-th of them is. Added: `omitted` (the points left out, from 0, in
 *   order), `used` (how many are used) and `omittedWhy` ('fold' or 'short': what the fit of all of them did; null
 *   when none is left out).
 * - `mesh`: the measured mesh of that fit (warp.js), the one to draw by; `fold`: foldOver(mesh), null for a sound
 *   fit; `short`: mesh.short.
 * - `gaveUp`: null, or 'none' (no set of points that can be fitted was found sound). The fit is then the fit of all
 *   the points, nothing left out. A fit with points left out also carries `compare` (see comparison()).
 * - `restored`: how many points the search left out and then put back, finding the fit sound with them (for the tests).
 * `opts` are assess's ({ width, height, fit }); `pause()`, when given, is awaited between the slow steps so that a page
 * goes on answering, and `cancelled()` asked after it: true gives null back at once (a newer fit is wanted). `progress(n)`
 * is told how many points are out as the search goes: with hundreds of points at odds it can take many seconds.
 */
export async function soundFit(points, opts = {}, { pause = null, cancelled = () => false, progress = null } = {}) {
  const all = await assess(points, opts);
  if (isStraight(all.fit)) return { fit: all, mesh: forwardMesh(all), fold: null, short: null, gaveUp: null };
  const n = points.length, identity = points.map((_, i) => i);
  /** The fit of every point, as it is: sound, or at fault and said to be. Its measured mesh is made when the search did not need it. */
  // (The places where the fit was found turned over go with the mesh, so that a fold the search believed is still the fold said.)
  const whole = (mesh, gaveUp) => { const m = mesh ?? forwardMesh(all, null, { turned: first.turned }); return { fit: { ...all, omitted: [], used: n, keptIndex: identity, omittedWhy: null }, mesh: m, fold: foldOver(m), short: m.short, gaveUp }; };
  const breathe = async () => { if (pause) await pause(); return cancelled(); };
  const first = judge(all);
  if (!first.fault) return whole(first.mesh, null);
  if (n <= OMIT_KEEP) return whole(first.mesh, 'none');
  if (await breathe()) return null;
  const own = ownSpline(points);
  if (!own) return whole(first.mesh, 'none');
  let sound = soundTurn(points);
  const spacing = Math.sqrt((all.width * all.height) / n);
  const fitOf = async (idx) => {
    const pts = idx.map((i) => points[i]);
    if (checkPoints(pts, all.fit).length) return null;
    try { return await fitPoints(pts, opts); } catch { return null; }
  };
  /** What is still wrong near `fault` under the weights `w`, with point `skip` out: for a fold { level: places turned over, box: where }; for a bend too sharp, the largest weight left there. */
  const measure = (fault, w, skip) => {
    const [x0, y0, x1, y1] = fault.box, grow = Math.max(1.5 * spacing, 0.5 * Math.max(x1 - x0, y1 - y0));
    const box = [Math.max(0, x0 - grow), Math.max(0, y0 - grow), Math.min(all.width, x1 + grow), Math.min(all.height, y1 + grow)];
    const here = identity.filter((i) => own.alive[i] && i !== skip && fromBox(points[i].pixel, box) === 0);
    if (fault.kind === 'short') return { level: here.reduce((m, i) => Math.max(m, own.weight(i, w)), 0), box: fault.box };
    let level = 0, bx0 = Infinity, by0 = Infinity, bx1 = -Infinity, by1 = -Infinity;
    const look = (x, y, e) => {
      if (x < 0 || y < 0 || x > all.width || y > all.height || own.turn(x, y, w, e) === sound) return;
      level++; bx0 = Math.min(bx0, x); by0 = Math.min(by0, y); bx1 = Math.max(bx1, x); by1 = Math.max(by1, y);
    };
    for (let j = 0; j <= LOCAL; j++) for (let i = 0; i <= LOCAL; i++) look(box[0] + ((box[2] - box[0]) * i) / LOCAL, box[1] + ((box[3] - box[1]) * j) / LOCAL, 0.5);
    // Round each control point there, as warp.js's turnedPlaces looks: at it, half way to its nearest neighbour, and on a ring a third of the way there.
    for (const i of here) {
      const p = points[i].pixel;
      let d = Infinity, to = null;
      for (let k = 0; k < n; k++) { if (k === i || k === skip || !own.alive[k]) continue; const r = Math.hypot(points[k].pixel[0] - p[0], points[k].pixel[1] - p[1]); if (r < d) { d = r; to = points[k].pixel; } }
      if (!(d > 0) || !Number.isFinite(d)) continue;
      const e = Math.max(0.05, Math.min(1, d / 24)), a0 = Math.atan2(to[1] - p[1], to[0] - p[0]);
      look(p[0], p[1], e); look((p[0] + to[0]) / 2, (p[1] + to[1]) / 2, e);
      for (let k = 0; k < 8; k++) look(p[0] + (d / 3) * Math.cos(a0 + (k * Math.PI) / 4), p[1] + (d / 3) * Math.sin(a0 + (k * Math.PI) / 4), e);
    }
    return { level, box: level ? [bx0, by0, bx1, by1] : fault.box };
  };

  let kept = identity, fault = first.fault, found = null, judges = 0, unjudged = 0;   // found: { kept, mesh } once the judge calls a fit with points left out sound
  const out = [];
  /** Whether the points `idx` can still be fitted (not all on one line, and so on). */
  const fits = (idx) => !checkPoints(idx.map((i) => points[i]), all.fit).length;
  while (fault && kept.length > OMIT_KEEP) {
    // The points near the fault, those the others agree with least first; each of the first few tried out of the fit.
    const byDistance = kept.map((i) => ({ i, d: fromBox(points[i].pixel, fault.box), loo: own.loo(i) })).sort((a, b) => a.d - b.d || a.i - b.i);
    const isNear = (c, at) => c.d === 0 || at < OMIT_NEAR, worst = (a, b) => b.loo - a.loo || a.i - b.i;
    // Those near the fault, the worst first, then the others, the nearest first.
    const order = [...byDistance.filter(isNear).sort(worst), ...byDistance.filter((c, at) => !isNear(c, at))];
    const tried = [];
    const attempt = (c) => {
      if (!fits(kept.filter((i) => i !== c.i))) return;
      const w = own.without(c.i);
      if (w) tried.push({ ...c, w, ...measure(fault, w, c.i) });
    };
    let at = 0;
    while (at < order.length && tried.length < OMIT_TRY) attempt(order[at++]);
    const fold = fault.kind === 'fold';
    const least = () => tried.reduce((m, c) => (!m || c.level < m.level ? c : m), null);
    // None of the first few cures the fold or even lessens it: the others are tried too (not once many are out).
    if (fold && out.length < OMIT_MANY) {
      const now = measure(fault, own.weights(), -1).level;
      const enough = () => { const m = least(); return !!m && m.level < Math.max(now, 1); };
      while (at < order.length && tried.length < OMIT_WIDE && !enough()) attempt(order[at++]);
    }
    const best = least();
    if (!best) break;   // nothing near can go: the last look below says whether what is left is sound
    own.drop(best.i, best.w); out.push(best.i); kept = kept.filter((i) => i !== best.i);
    sound = soundTurn(kept.map((i) => points[i]));
    progress?.(out.length);
    if (await breathe()) return null;
    // Still folded there: the next point, near what is left of the fold.
    if (kept.length > OMIT_KEEP) {
      if (fault.kind === 'fold' && best.level > 0) { fault = { kind: 'fold', box: best.box }; continue; }
      // Past OMIT_SINGLY faults of the judge's finding, a few more go before it is asked again.
      if (unjudged > 0) { unjudged--; continue; }
    }
    // Nothing seen wrong there now (or a bend, which only the judge can tell): the fit of the points left, before the judge.
    const f = await fitOf(kept);
    if (!f) continue;
    if (await breathe()) return null;
    const j = judge(f);
    if (await breathe()) return null;
    fault = j.fault;
    if (!fault) found = { kept, mesh: j.mesh };
    else if (++judges > OMIT_SINGLY) unjudged = Math.ceil(kept.length * 0.02 * (judges - OMIT_SINGLY)) - 1;
  }
  // Stopped with no fit found sound (three points, or none near could go): what is left is looked at once.
  if (!found) {
    const f = await fitOf(kept);
    const j = f && judge(f);
    if (j && !j.fault) found = { kept, mesh: j.mesh };
  }
  if (!found) return whole(first.mesh, 'none');
  // The points left out, the last first, tried back in: one by one, or in runs that are halved where the fit is at
  // fault with a run. The very last left out is not tried alone: without it the fit was at fault.
  let restored = 0, looks = 0;
  const run = Math.max(1, Math.ceil(out.length / (OMIT_RESTORE / 2)));
  const queue = [];
  for (let k = out.length; k > 0; k -= run) queue.push(out.slice(Math.max(0, k - run), k).reverse());
  const last = out[out.length - 1];
  while (queue.length && looks < OMIT_RESTORE) {
    const some = queue.shift();
    if (some.length === 1 && some[0] === last && !restored) continue;
    const back = [...found.kept, ...some].sort((a, b) => a - b), f = await fitOf(back);
    if (await breathe()) return null;
    let j = null;
    if (f) { looks++; j = judge(f); if (await breathe()) return null; }
    if (j && !j.fault) { found = { kept: back, mesh: j.mesh }; restored += some.length; for (const i of some) out.splice(out.indexOf(i), 1); continue; }
    if (some.length > 1) { const half = Math.ceil(some.length / 2); queue.unshift(some.slice(0, half), some.slice(half)); }
  }
  // The fit of the points used, said in every point's own number.
  kept = found.kept;
  const used = await assess(kept.map((i) => points[i]), { ...opts, numbers: kept });
  const omitted = out.slice().sort((a, b) => a - b), metres = new Array(n), left = new Array(n);
  kept.forEach((i, k) => { metres[i] = used.metres[k]; left[i] = used.loo[k]; });
  for (const i of omitted) { metres[i] = groundMetres(used.forward(points[i].pixel), points[i].geo); left[i] = metres[i]; }
  const fit = { ...used, of: pointsKey(points, used.fit), metres, loo: left, worst: kept[used.worst], worstByLoo: used.worstByLoo === null ? null : kept[used.worstByLoo],
    omitted, used: kept.length, keptIndex: kept, omittedWhy: first.fault.kind, compare: await comparison(points, opts, left, kept) };
  // The mesh the judge found sound is this fit's own (the same points in the same order): it is not made twice.
  return { fit, mesh: { ...found.mesh, of: fit.of }, fold: null, short: null, gaveUp: null, restored };
}
