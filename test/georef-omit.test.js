// The map-image tool: control points left out of a thin plate spline that folds the map over, or bends it too sharply
// (src/engine/georef/omit.js), and what is written of them (author.js, geotiff.js, dataset.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fromMercator, groundMetres } from '../src/engine/georef/index.js';
import { assess, fitPoints, fitIsOf, pointsKey, pointsCsv, readPointsCsv, georeferenceRecord, tilesMetadata, SPLINE_FEW } from '../src/engine/georef/author.js';
import { forwardMesh, foldOver } from '../src/engine/georef/warp.js';
import { soundFit, usedPoints, OMIT_KEEP } from '../src/engine/georef/omit.js';
import { vrtWithGcps, tiffDescription } from '../src/engine/georef/geotiff.js';
import { controlPointDataset } from '../src/engine/georef/dataset.js';
import { GEOREF_WORDS as WORDS } from '../src/engine/words.js';

// The sheet of test/georef-warp.test.js: 2,000 by 1,500 pixels, turned 20 degrees, 10 m to a pixel, bent by up to 40 pixels.
const W = 2000, H = 1500, TH = (20 * Math.PI) / 180, S = 10, OX = -20000, OY = 6700000;
const truth = (x, y) => [OX + S * (Math.cos(TH) * x + Math.sin(TH) * y), OY + S * (Math.sin(TH) * x - Math.cos(TH) * y)];
const bend = (x, y) => [x + 40 * Math.sin((Math.PI * y) / H), y + 30 * Math.sin((Math.PI * x) / W)];
const DISCS = [100, 500, 900, 1300, 1700].flatMap((x) => [100, 500, 900, 1300].map((y) => [x, y]));
const at = (x, y, sx = x, sy = y) => ({ pixel: [x, y], geo: fromMercator(truth(...bend(sx, sy))), origin: 'entered' });
const bent = DISCS.map(([x, y]) => at(x, y));
const OPTS = { width: W, height: H, fit: 'thinPlateSpline' };
// The review's case of a small fold (e2e/app_test.py, georef_warp_checks): a twenty-first point close beside the seventh.
// 40 pixels beside it and said to be 60 off: the map is turned over between them.
const [SX, SY] = DISCS[6];
const turned = [...bent, at(SX + 40, SY, SX - 20, SY)];

// A larger sheet (6,000 by 4,500) with `n` points scattered over it by a fixed rule (no chance), `bad` of them said to be
// 0.45 of a neighbour's distance from where they are (bent sharply there, not folded), or `far` pixels from it (folded).
const BIG = { width: 6000, height: 4500, fit: 'thinPlateSpline' };
function scattered(n, bad, seed, far = null) {
  let s = seed >>> 0;
  const r = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  const tr = (x, y) => { const t = 0.35; return [OX + S * (Math.cos(t) * x + Math.sin(t) * y), OY + S * (Math.sin(t) * x - Math.cos(t) * y)]; };
  const bn = (x, y) => [x + 40 * Math.sin((Math.PI * y) / BIG.height), y + 30 * Math.sin((Math.PI * x) / BIG.width)];
  const c = Math.ceil(Math.sqrt((n * BIG.width) / BIG.height)), rows = Math.ceil(n / c), pts = [], out = [];
  for (let k = 0; k < n; k++) {
    const x = Math.round((((k % c) + 0.2 + 0.6 * r()) / c) * BIG.width), y = Math.round(((Math.floor(k / c) + 0.2 + 0.6 * r()) / rows) * BIG.height);
    pts.push({ pixel: [x, y], geo: fromMercator(tr(...bn(x + 2 * (r() - 0.5), y + 2 * (r() - 0.5)))), origin: 'entered' });
  }
  for (let b = 0; b < bad; b++) {
    let i; do { i = Math.floor(r() * n); } while (out.includes(i)); out.push(i);
    const [x, y] = pts[i].pixel, d = far ?? 0.45 * (BIG.width / c), a = r() * 2 * Math.PI;
    pts[i] = { ...pts[i], geo: fromMercator(tr(...bn(x + d * Math.cos(a), y + d * Math.sin(a)))) };
  }
  return { pts, bad: out.sort((x, y) => x - y) };
}

/**
 * An INDEPENDENT look for a fold, not the tool's: the fit's own turning (the sign of its Jacobian, by a step of a
 * fifth of a pixel) at every place of a grid `step` pixels apart, offset so that it is not the tool's lattice, and
 * in a finer grid still (2 pixels) round every control point given. Returns how many places are turned the other way
 * from most (a sound map turns every place the one way).
 */
function turnedOver(f, { step = 6.5, round = [] } = {}) {
  const sign = (x, y) => {
    const e = 0.2, o = f.mercator([x, y]), a = f.mercator([x + e, y]), b = f.mercator([x, y + e]);
    const det = (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    return det > 0 ? 1 : det < 0 ? -1 : 0;
  };
  let pos = 0, neg = 0, flat = 0;
  const look = (x, y) => { if (x < 0 || y < 0 || x > f.width - 1 || y > f.height - 1) return; const s = sign(x, y); if (s > 0) pos++; else if (s < 0) neg++; else flat++; };
  for (let y = 1.7; y < f.height; y += step) for (let x = 2.3; x < f.width; x += step) look(x, y);
  for (const [cx, cy] of round) for (let dy = -90; dy <= 90; dy += 2) for (let dx = -90; dx <= 90; dx += 2) look(cx + dx + 0.37, cy + dy + 0.41);
  return { turned: Math.min(pos, neg) + flat, looked: pos + neg + flat };
}
const rms = (list) => Math.sqrt(list.reduce((s, v) => s + v * v, 0) / list.length);

test('a sound thin plate spline leaves no control point out, and Helmert and affine are exactly what they were', async () => {
  const got = await soundFit(bent, OPTS), plain = await assess(bent, OPTS);
  assert.deepEqual(got.fit.omitted, []); assert.equal(got.fit.used, 20); assert.equal(got.fit.omittedWhy, null); assert.equal(got.gaveUp, null);
  assert.equal(got.fold, null); assert.equal(got.short, null);
  assert.deepEqual(got.fit.metres, plain.metres); assert.deepEqual(got.fit.loo, plain.loo); assert.deepEqual(got.fit.flags, plain.flags); assert.equal(got.fit.of, plain.of);
  assert.equal(got.mesh.of, plain.of);
  // The straight fits: the very thing assess() gives (no key added), whatever the points, the folding ones among them.
  for (const fit of ['helmert', 'polynomial']) for (const points of [bent, turned]) {
    const s = await soundFit(points, { ...OPTS, fit }), a = await assess(points, { ...OPTS, fit });
    const data = (f) => JSON.stringify(f, (k, v) => (typeof v === 'function' ? undefined : v));
    assert.equal(data(s.fit), data(a)); assert.ok(!('omitted' in s.fit));
    assert.equal(s.fold, null); assert.equal(s.gaveUp, null); assert.equal(s.mesh.tris.length, 6);
    assert.equal(pointsCsv(points, s.fit), pointsCsv(points));
    assert.ok(!JSON.stringify(georeferenceRecord(points, s.fit, { image: { name: 'm.png' } })).includes('usedInFit'));
  }
});

test('a control point that makes the spline fold is left out of the fit, and only that one; the fit of the others does not fold anywhere (looked for independently, on a finer grid than the tool\'s); every figure is of the points used', async () => {
  // The fit of all 21 folds: by the tool's check, and by the independent one.
  const all = await fitPoints(turned, OPTS);
  assert.ok(foldOver(forwardMesh(all)), 'the fit of every point folds');
  assert.ok(turnedOver(all, { round: [DISCS[6]] }).turned > 0, 'and the independent look sees it turned over');

  const got = await soundFit(turned, OPTS), f = got.fit;
  assert.equal(f.omitted.length, 1, `left out: ${f.omitted}`);
  assert.ok(f.omitted[0] === 6 || f.omitted[0] === 20, `one of the two points at odds (7 or 21), not another: ${f.omitted[0] + 1}`);
  assert.equal(f.used, 20); assert.equal(f.omittedWhy, 'fold'); assert.equal(got.gaveUp, null);
  assert.equal(got.fold, null); assert.equal(got.short, null); assert.equal(got.mesh.short, null);
  assert.equal(foldOver(got.mesh), null);
  // Independently: the fit that is used turns no place over, over the whole sheet at 6.5 pixels and round the pair at 2.
  const seen = turnedOver(f, { round: [DISCS[6], [SX + 40, SY]] });
  assert.ok(seen.looked > 60000, `${seen.looked} places`);
  assert.equal(seen.turned, 0, `${seen.turned} of ${seen.looked} places turned over`);

  // The fit is the fit of the points used and of no other: it is the spline through those twenty, and passes through each.
  const kept = turned.filter((_, i) => !f.omitted.includes(i)), own = await assess(kept, OPTS);
  assert.deepEqual(usedPoints(turned, f), kept); assert.equal(usedPoints(bent, { omitted: [] }), bent);
  for (const p of [[333, 444], [1000, 750], [SX + 20, SY]]) assert.deepEqual(f.mercator(p), own.mercator(p));
  assert.equal(f.pixels.length, 20); assert.deepEqual(f.keptIndex, turned.map((_, i) => i).filter((i) => !f.omitted.includes(i)));
  // Every list is as long as the points, in their order; a point used misses by nothing, the one left out by what the others make of it (about 60 pixels of 10 m).
  assert.equal(f.metres.length, 21); assert.equal(f.loo.length, 21);
  f.keptIndex.forEach((i, k) => { assert.equal(f.metres[i], own.metres[k]); assert.equal(f.loo[i], own.loo[k]); assert.ok(f.metres[i] < 0.01); });
  const o = f.omitted[0], miss = groundMetres(own.forward(turned[o].pixel), turned[o].geo);
  assert.equal(f.metres[o], miss); assert.equal(f.loo[o], miss);
  assert.ok(miss > 250 && miss < 500, `the point left out is ${miss} m from where the others put it`);
  // The summary figures are of the points used alone (the one left out, hundreds of metres off, is in none of them).
  assert.equal(f.rmsMetres, own.rmsMetres); assert.equal(f.maxMetres, own.maxMetres); assert.equal(f.looRms, own.looRms);
  assert.ok(f.looRms < 100 && f.maxMetres < 0.01);
  assert.equal(f.worst, f.keptIndex[own.worst]); assert.equal(f.worstByLoo, f.keptIndex[own.worstByLoo]); assert.ok(!f.omitted.includes(f.worstByLoo));
  // It is the fit of ALL the points as far as "is this the fit of these points" goes: a change to any of them, used or not, is a change of fit.
  assert.equal(f.of, pointsKey(turned, 'thinPlateSpline')); assert.ok(fitIsOf(f, turned)); assert.ok(!fitIsOf(f, kept)); assert.equal(got.mesh.of, f.of);
  // A flag that names a point names it by its number in the whole list.
  const named = f.flags.find((t) => /is the point the others agree with least/.test(t));
  assert.match(named, new RegExp(`^point ${f.worstByLoo + 1} is the point`));
  // The same points give the same answer, every time.
  const again = await soundFit(turned.map((p) => ({ ...p })), OPTS);
  assert.deepEqual(again.fit.omitted, f.omitted); assert.deepEqual(again.fit.metres, f.metres);
});

test('a point put right comes back by itself; two bad points far apart are both left out, and no good one; a point that bends the map too sharply to be drawn is left out too', async () => {
  // The twenty-first point said to be where it is: nothing is left out.
  const right = [...bent, at(SX + 40, SY)];
  assert.deepEqual((await soundFit(right, OPTS)).fit.omitted, []);
  // Two bad points, one each side of the sheet.
  const [TX, TY] = DISCS[13];
  const two = [...bent, at(SX + 40, SY, SX - 20, SY), at(TX, TY + 40, TX, TY - 30)];
  assert.ok(foldOver(forwardMesh(await fitPoints(two, OPTS))));
  const g2 = await soundFit(two, OPTS);
  assert.equal(g2.fit.omitted.length, 2, `left out: ${g2.fit.omitted}`);
  assert.ok([6, 20].includes(g2.fit.omitted.find((i) => [6, 20].includes(i))) && g2.fit.omitted.some((i) => [13, 21].includes(i)), `one of each pair: ${g2.fit.omitted}`);
  assert.equal(g2.fold, null); assert.equal(turnedOver(g2.fit, { round: [DISCS[6], DISCS[13]] }).turned, 0);
  // Too sharp to draw (not folded): fifty points over a larger sheet, five of them half a neighbour's distance out. The mesh of all fifty
  // falls short of the fit; the fit used leaves out bad points alone, and its mesh is within half an output pixel.
  const { pts, bad } = scattered(50, 5, 55);
  const m = forwardMesh(await fitPoints(pts, BIG));
  assert.equal(foldOver(m), null); assert.ok(m.short && m.short.error > 0.5, 'the fit of every point cannot be drawn truly');
  const g3 = await soundFit(pts, BIG);
  assert.ok(g3.fit.omitted.length >= 1 && g3.fit.omitted.length <= 2 && g3.fit.omitted.every((i) => bad.includes(i)), `left out ${g3.fit.omitted} of the bad ${bad}`);
  assert.equal(g3.fit.omittedWhy, 'short'); assert.equal(g3.gaveUp, null);
  assert.equal(g3.short, null); assert.equal(g3.mesh.short, null); assert.equal(g3.fold, null); assert.ok(g3.mesh.worst <= 0.5, `${g3.mesh.worst} output pixels from the fit`);
  assert.equal(turnedOver(g3.fit, { step: 19.5 }).turned, 0);
  assert.match(georeferenceRecord(pts, g3.fit, { image: { name: 'm.png' } }).leftOutBecause, /bent the map too sharply to be drawn truly/);
});

test('no more points are left out than the fit needs: one left out on the way that the fit is sound with is put back', async () => {
  // Thirty points, five of them said to be 1,500 pixels from where they are. The search leaves out six on its way to a sound fit,
  // and finds the fit sound with two of them back in: four are left out, each one of the five, and the fit used does not fold.
  const { pts, bad } = scattered(30, 5, 435, 1500);
  assert.ok(foldOver(forwardMesh(await fitPoints(pts, BIG))));
  const got = await soundFit(pts, BIG);
  assert.equal(got.restored, 2); assert.equal(got.fit.omitted.length, 4); assert.ok(got.fit.omitted.every((i) => bad.includes(i)), `left out ${got.fit.omitted} of the bad ${bad}`);
  assert.equal(got.fold, null); assert.equal(got.short, null); assert.equal(got.fit.used, 26);
  assert.equal(turnedOver(got.fit, { step: 19.5, round: got.fit.omitted.map((i) => pts[i].pixel) }).turned, 0);
  // With every one of the four back in turn, the judge finds a fault: none of them could have stayed.
  for (const i of got.fit.omitted) {
    const back = pts.filter((_, k) => k === i || !got.fit.omitted.includes(k)), m = forwardMesh(await fitPoints(back, BIG));
    assert.ok(foldOver(m) || m.short, `with point ${i + 1} back the fit is at fault`);
  }
});

test('a fit that squeezes the map hard without folding it leaves nothing out: triangles of the plain grid that come out turned are believed only where the fit itself is turned over', async () => {
  // The review's two scenes (16 December 2026): points scattered over a sheet of 3,000 by 2,200, some thrown far. The plain grid of
  // 48 cells shows a few triangles turned and no place where the fit is; the measured mesh has no fold and falls nowhere short, and
  // the fit's own turning, looked at every 2.1 pixels, is one way everywhere. A good point was left out of each as "fold".
  const SHEET = { width: 3000, height: 2200, fit: 'thinPlateSpline' };
  const scene = (seed0) => {
    const n = 7 + ((seed0 * 7) % 40), bad = 1 + (seed0 % 3), far = [0.01, 0.02, 0.05, 0.15][seed0 % 4];
    let s = (seed0 * 977) >>> 0;
    const r = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
    const tr = (x, y) => { const t = 0.35; return [OX + S * (Math.cos(t) * x + Math.sin(t) * y), OY + S * (Math.sin(t) * x - Math.cos(t) * y)]; };
    const pts = [], out = [];
    for (let k = 0; k < n; k++) { const x = Math.round(50 + r() * (SHEET.width - 100)), y = Math.round(50 + r() * (SHEET.height - 100)); pts.push({ pixel: [x, y], geo: fromMercator(tr(x, y)), origin: 'entered' }); }
    for (let b = 0; b < bad; b++) { let i; do { i = Math.floor(r() * n); } while (out.includes(i)); out.push(i); const [x, y] = pts[i].pixel, d = far * SHEET.width * (0.3 + r()), a = r() * 2 * Math.PI; pts[i] = { ...pts[i], geo: fromMercator(tr(x + d * Math.cos(a), y + d * Math.sin(a))) }; }
    return pts;
  };
  for (const seed of [227, 251]) {
    const pts = scene(seed), f = await fitPoints(pts, SHEET), plain = foldOver(forwardMesh(f, 48)), m = forwardMesh(f);
    assert.ok(plain && plain.triangles > 0 && plain.places === 0, `seed ${seed}: the plain grid shows turned triangles and no turned place`);
    assert.equal(foldOver(m), null); assert.equal(m.short, null); assert.equal(turnedOver(f, { step: 2.1 }).turned, 0);
    const got = await soundFit(pts, SHEET);
    assert.deepEqual(got.fit.omitted, [], `seed ${seed}: nothing is left out`); assert.equal(got.fit.omittedWhy, null); assert.equal(got.gaveUp, null); assert.equal(got.fold, null); assert.equal(got.short, null);
  }
});

test('a few wild points do not make a straight fit of every point look the better: the comparison is made where the spline is used', async () => {
  const { pts } = scattered(60, 7, 11, 2500);
  const got = await soundFit(pts, BIG);
  assert.ok(got.fit.omitted.length >= 1);
  assert.equal(got.fit.compare.better, null);
  assert.ok(got.fit.compare.spline < got.fit.compare.affine / 2, JSON.stringify(got.fit.compare));
});

test('points are left out until the fit can be drawn, however many that takes; a search given up for a newer one gives nothing', async () => {
  assert.equal(OMIT_KEEP, 3);
  // Four corners placed truly and the middle said to be far beyond the lower right corner: five points.
  const corner = (x, y) => ({ pixel: [x, y], geo: fromMercator(truth(x, y)), origin: 'entered' });
  const five = [corner(100, 100), corner(1900, 100), corner(1900, 1400), corner(100, 1400), { pixel: [1000, 750], geo: fromMercator(truth(2600, 1900)), origin: 'entered' }];
  // Ten points, of which four are thrown far across the sheet: more than a fifth.
  const ten = [[150, 150], [1000, 120], [1850, 150], [140, 750], [1860, 760], [150, 1350], [1000, 1380], [1850, 1350]].map(([x, y]) => at(x, y))
    .concat([at(700, 500, 1500, 1100), at(1300, 500, 500, 1100)]);
  ten[1] = at(1000, 120, 1000, 1300); ten[6] = at(1000, 1380, 1000, 200);
  // Sixty points scattered, every one of thirty thrown far: nothing near a fit of them all.
  const wild = scattered(60, 30, 99, 2500).pts;
  for (const [points, opts] of [[five, OPTS], [ten, OPTS], [wild, BIG]]) {
    const got = await soundFit(points, opts);
    assert.equal(got.gaveUp, null); assert.equal(got.fold, null); assert.equal(got.short, null);
    assert.ok(got.fit.omitted.length >= 1 && got.fit.used >= 3); assert.equal(got.fit.used + got.fit.omitted.length, points.length);
    assert.equal(got.fit.metres.length, points.length); assert.equal(turnedOver(got.fit, { step: 9.5 }).turned, 0);
    // The straight fits of every point are compared with it, and the one that does better, if one does, is named.
    const { spline, helmert, affine, better } = got.fit.compare;
    assert.ok(spline > 0 && helmert > 0 && affine > 0);
    assert.equal(better, Math.min(helmert, affine) < spline ? (affine <= helmert ? 'polynomial' : 'helmert') : null);
    // Measured at the points the spline uses alone.
    const kept = points.map((_, i) => i).filter((i) => !got.fit.omitted.includes(i)), looAt = (await assess(points, { ...opts, fit: 'polynomial' })).loo;
    assert.ok(Math.abs(affine - rms(kept.map((i) => looAt[i]))) < 1e-6);
    const words = WORDS.spline.straight({ compare: got.fit.compare, n: points.length, used: got.fit.used });
    assert.match(words, new RegExp(`all ${points.length} points`)); assert.equal(words.startsWith('Recommended'), better !== null || got.fit.used < 6);
    // Every point is written to the dataset, those left out among them.
    const doc = controlPointDataset(points, { image: { name: 'm.png', sha256: 'a'.repeat(64), width: opts.width, height: opts.height }, fit: got.fit, when: '2026-12-17T00:00:00Z' });
    assert.equal((doc.document?.spatialEntities ?? doc.spatialEntities ?? doc.dataset?.spatialEntities).length, points.length);
  }
  let asked = 0;
  assert.equal(await soundFit(turned, OPTS, { pause: async () => { asked++; }, cancelled: () => true }), null);
  assert.equal(asked, 1);
});

test('the points left out are kept and said to be left out wherever points are written: the CSV (every point, and it reads back the same), the record, the tiles\' metadata, the GeoTIFF\'s description, the .vrt and the PLATO dataset', async () => {
  // (The points as a file gives them: fifteen figures of each number, which is what the CSV keeps.)
  const points = readPointsCsv(pointsCsv(turned.map((p, i) => ({ ...p, label: `P${i + 1}` }))), { width: W, height: H });
  const { fit: f } = await soundFit(points, OPTS), o = f.omitted[0], n = o + 1;
  // The CSV: all 21 rows, a last column that says which is not used; read back, the same 21 points, and the same point left out again.
  const csv = pointsCsv(points, f), rows = csv.trim().split('\n');
  assert.equal(rows.length, 22); assert.match(rows[0], /,note,used_in_fit$/);
  rows.slice(1).forEach((r, i) => assert.match(r, i === o ? /,no$/ : /,yes$/));
  const back = readPointsCsv(csv, { width: W, height: H });
  assert.deepEqual(back.map((p) => [p.pixel, p.geo, p.label]), points.map((p) => [p.pixel, p.geo, p.label]));
  assert.deepEqual((await soundFit(back, OPTS)).fit.omitted, f.omitted);
  assert.equal(pointsCsv(points).split('\n')[0], 'pixel_x,pixel_y,longitude,latitude,label,name,identifier,source,origin,note');
  assert.equal(pointsCsv(points, await assess(bent, OPTS)).split('\n')[0].includes('used_in_fit'), false, 'a fit of other points says nothing of these');

  // The record: every point, each saying whether the fit uses it; the fit's figures are of the 20.
  const rec = georeferenceRecord(points, f, { image: { name: 'sheet.png', sha256: 'a'.repeat(64) }, licence: 'CC BY 4.0', when: '2026-12-16T00:00:00Z' });
  assert.equal(rec.controlPoints.length, 21);
  rec.controlPoints.forEach((p, i) => assert.equal(p.usedInFit, i !== o));
  assert.equal(rec.controlPointsUsed, 20); assert.deepEqual(rec.controlPointsLeftOut, [n]); assert.match(rec.leftOutBecause, /folded the map over on itself/);
  assert.ok(rec.controlPoints[o].residualMetres > 250); assert.equal(rec.maxMetres, 0); assert.equal(rec.rmsMetres, 0);
  assert.match(rec.conventions.leftOut, /usedInFit false/);
  // The tiles' metadata: the count is of the points used, and the point left out is named.
  const meta = tilesMetadata(points, f, { image: { name: 'sheet.png' }, licence: 'CC BY 4.0', minZoom: 0, maxZoom: 12 });
  assert.equal(meta.georeference.controlPoints, 20); assert.deepEqual(meta.georeference.controlPointsLeftOut, [n]);
  assert.match(meta.description, new RegExp(`placed on the world map by 20 control points \\(Thin plate spline; point ${n} of the 21 left out of the fit\\)`));
  assert.match(meta.georeference.leftOutNote, /Of 21 control points, 1 was left out of the fit/);
  // The GeoTIFF's description.
  assert.match(tiffDescription('warped', { fit: f, licence: 'CC BY 4.0', z: 12 }), new RegExp(`a thin plate spline fit of 20 of its 21 control points \\(point ${n} was left out of the fit, which folded the map over or bent it too sharply with it\\) puts it`));
  // The .vrt: GDAL is given the 20 the fit uses, by their own numbers, and the file says which is not there.
  const vrt = vrtWithGcps(points, { name: 'sheet.png', width: W, height: H, bands: 3, omitted: f.omitted });
  assert.equal((vrt.match(/<GCP /g) || []).length, 20); assert.ok(!vrt.includes(`<GCP Id="${n}"`)); assert.ok(vrt.includes(`<GCP Id="${n === 21 ? 20 : 21}"`));
  assert.match(vrt, new RegExp(`Of the tool's 21 control points, number ${n} is not listed here`));
  assert.throws(() => vrtWithGcps(points.slice(0, 4), { name: 'sheet.png', width: W, height: H, bands: 3, omitted: [0, 1] }), /at least three control points/);
  // The PLATO dataset: 21 places; the note of the one left out says the fit does not use it.
  const doc = controlPointDataset(points, { image: { name: 'sheet.png', sha256: 'a'.repeat(64), width: W, height: H }, fit: f, when: '2026-12-16T00:00:00Z' });
  assert.equal(doc.spatialEntities.length, 21);
  doc.spatialEntities.forEach((e, i) => {
    const note = e.attestations[0].notes;
    if (i === o) assert.match(note, /This point is NOT USED IN THE FIT: with it the fit folded the map over on itself.* through the other 20 control points/);
    else { assert.ok(!/NOT USED/.test(note)); assert.match(note, /Thin plate spline through 20 control points/); }
  });
  // The words the page says: which, why, and what to do; and the same before and after a file is made.
  const words = WORDS.spline.omitted({ numbers: [n], why: 'fold', used: 20 });
  assert.match(words, new RegExp(`^Control point ${n} is left out of this fit: with it the fit folded the map over on itself`));
  assert.match(words, /Nothing is deleted/); assert.match(words, /Place it again and it is used again by itself/); assert.match(words, /the tool cannot tell which is wrong/);
  assert.match(WORDS.spline.omitted({ numbers: [3, 7, 21], why: 'short', used: 40 }), /^Control points 3, 7 and 21 are left out of this fit: with them the fit bent the map too sharply to be drawn truly\. .* from the other 40/);
  assert.match(WORDS.spline.omittedFile({ numbers: [7, 21], used: 19 }), /^Control points 7 and 21 are left out of the fit .* made from the other 19/);
  assert.match(WORDS.spline.omittedMade({ numbers: [7], used: 20 }), /^It was made from 20 control points: point 7 was left out of the fit/);
  assert.match(WORDS.spline.fitted({ fit: 'Thin plate spline', n: 20, left: 1 }), /^Thin plate spline, from 20 of the 21 control points \(1 left out, as said below\):/);
  assert.equal(WORDS.table.omitted, 'left out of the fit');
  assert.ok(rms(f.metres.filter((_, i) => i !== o)) < 0.01);
});

test('a fold one point cures is cured, when none of the three nearby points the others agree with least is it (eight points, one of them put wrongly beside another)', async () => {
  // A county map: seven sound points, and an eighth put 40 pixels from the second and several km wrong. Only one of eight may be left out.
  const points = [[745, 825, -1.404, 50.904], [775, 575, -1.314, 51.063], [1010, 915, -1.09, 50.8], [650, 385, -1.48, 51.208], [395, 1080, -1.78, 50.734], [890, 268, -1.087, 51.266], [1075, 605, -0.937, 51.004], [815, 575, -1.367216, 51.068737]]
    .map(([x, y, lon, lat]) => ({ pixel: [x, y], geo: [lon, lat], origin: 'entered' }));
  const sheet = { width: 1636, height: 1263, fit: 'thinPlateSpline' };
  const got = await soundFit(points, sheet);
  assert.equal(got.gaveUp, null); assert.equal(got.fold, null);
  assert.ok(got.fit.omitted.length === 1 && [1, 7].includes(got.fit.omitted[0]), `left out: ${got.fit.omitted}`);
  assert.equal(turnedOver(got.fit, { round: usedPoints(points, got.fit).map((p) => p.pixel) }).turned, 0, 'no fold, looked for independently');
  assert.deepEqual((await soundFit(points, sheet)).fit.omitted, got.fit.omitted, 'the same points, the same answer');
});
