// Georeference a map, slice 2: the thin plate spline among the fits, the forward mesh and its fold-over check, the
// plan of tiles and its cap, the PMTiles writer, and the gate that reads every tile back (src/engine/georef/warp.js,
// tiler.js, pmtiles-writer.js; author.js for the fit). Every refusal or absence asserted here has a control beside
// it, in the same test, that succeeds or is present; the checks that must be able to fail are made to.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { PMTiles, zxyToTileId, tileIdToZxy } from 'pmtiles';
import { DataError } from '../src/engine/input.js';
import { fromMercator } from '../src/engine/georef/index.js';
import { FIT_CHOICES, STRAIGHT, SPLINE_FEW, MAX_POINTS, isStraight, fitPoints, assess, checkPoints, leaveOneOut, readPointsCsv, pointsCsv, worldFile, cornerSnippet, georeferenceRecord, tilesMetadata, TOOL_NAME } from '../src/engine/georef/author.js';
import {
  TILE, MAX_TILES, ZOOM_LIMIT, BENT_MESH, MESH_DEPTH, MESH_CELLS, MESH_TOLERANCE, HEAD_SPAN, RUN_FILE, LEGACY_FILES, runFiles, headChecksum, PREVIEW_MAX, GROW, MEASURED, forwardMesh, trianglesOf, meshAt, meshSize, foldOver, footprint, boundsOf, metresPerPixel, beyondWorld, zoomChoice,
  tilePlan, keyOf, tileOf, estimate, previewPlan, resolutionAt, lonLat, drawTriangle, drawMesh,
} from '../src/engine/georef/warp.js';
import { layoutPMTiles, buildPMTiles, serializeDirectory, concat, TILE_TYPE } from '../src/engine/georef/pmtiles-writer.js';
import { makeTiles, writeArchive, verifyArchive, Cancelled } from '../src/engine/georef/tiler.js';
import { tiffDescription } from '../src/engine/georef/geotiff.js';
import { workOf } from '../src/georef/store.js';
import { outputNames } from '../src/georef/image.js';
import { GEOREF_WORDS as WORDS } from '../src/engine/words.js';
import * as permissions from '../src/lib/permissions.js';
import { pageSource } from './page-source.js';

// The synthetic map of test/georef-author.test.js: 2000 x 1500 px, 10 m a pixel in Web Mercator, turned 20 degrees.
const W = 2000, H = 1500, TH = (20 * Math.PI) / 180, S = 10, OX = -20000, OY = 6700000, EXT = Math.PI * 6378137;
const truth = (x, y) => [OX + S * (Math.cos(TH) * x + Math.sin(TH) * y), OY + S * (Math.sin(TH) * x - Math.cos(TH) * y)];
// The same sheet bent: each place drawn up to 40 pixels from where a straight map would have it.
const bend = (x, y) => [x + 40 * Math.sin((Math.PI * y) / H), y + 30 * Math.sin((Math.PI * x) / W)];
const DISCS = [100, 500, 900, 1300, 1700].flatMap((x) => [100, 500, 900, 1300].map((y) => [x, y]));
const straight = DISCS.map(([x, y]) => ({ pixel: [x, y], geo: fromMercator(truth(x, y)), origin: 'entered' }));
const bent = DISCS.map(([x, y]) => ({ pixel: [x, y], geo: fromMercator(truth(...bend(x, y))), origin: 'entered' }));
// A set that folds: four corners placed truly, and the middle of the sheet said to be far beyond its lower right corner.
const FOLDED = [[100, 100], [1900, 100], [1900, 1400], [100, 1400]].map(([x, y]) => ({ pixel: [x, y], geo: fromMercator(truth(x, y)), origin: 'entered' }))
  .concat([{ pixel: [1000, 750], geo: fromMercator(truth(2600, 1900)), origin: 'entered' }]);
const OPTS = { width: W, height: H };
const sha = (b) => createHash('sha256').update(b).digest('hex');
const memory = (bytes) => ({ getKey: () => 'memory', getBytes: async (o, n) => ({ data: bytes.buffer.slice(bytes.byteOffset + o, bytes.byteOffset + Math.min(bytes.length, o + n)) }) });

test('a thin plate spline is among the fits offered, from three points: it passes through every point, has no affine, and the page is told plainly what that means', async () => {
  assert.deepEqual(Object.keys(FIT_CHOICES), ['helmert', 'polynomial', 'thinPlateSpline']);
  assert.equal(FIT_CHOICES.thinPlateSpline.min, 3);
  assert.deepEqual([...STRAIGHT], ['helmert', 'polynomial']); assert.equal(isStraight('thinPlateSpline'), false); assert.equal(isStraight('helmert'), true);
  const f = await assess(bent, { ...OPTS, fit: 'thinPlateSpline' });
  assert.equal(f.affine, null, 'no affine: it is not one');
  assert.ok(f.metres.length === bent.length && f.maxMetres < 0.001, `it passes through every point (${f.maxMetres} m)`);
  // The control: the same points through Helmert are missed by tens of metres, so "0" above is the spline's doing.
  const h = await assess(bent, { ...OPTS, fit: 'helmert' });
  assert.ok(h.rmsMetres > 50 && h.affine, `Helmert misses them (${h.rmsMetres} m)`);
  // Leave-one-out still says something of each point, and is the figure the page is told to read.
  assert.ok(f.loo.every((v) => v !== null && v > 0.5), 'each point has a leave-one-out figure');
  assert.ok(f.looRms > 1);
  assert.equal(f.doubt, null, 'no point is named to doubt from misses that are nothing');
  assert.match(f.flags[0], /passes through every control point exactly/); assert.match(f.flags[0], /a point put in the wrong place is not shown up: the map is bent to it instead/);
  assert.match(f.flags[0], /The figure to read is “Left out, the others miss it by”/);
  assert.ok(f.flags.some((t) => new RegExp(`point ${f.worstByLoo + 1} is the point the others agree with least`).test(t)), f.flags.join('|'));
  assert.ok(!f.flags.some((t) => /fewer than/.test(t)), 'twenty points are not few');
  // Few points: warned below SPLINE_FEW, and not at it.
  const few = await assess(bent.slice(0, 5).concat(bent[19]).slice(0, SPLINE_FEW - 1), { ...OPTS, fit: 'thinPlateSpline' });
  assert.ok(few.flags.some((t) => /With fewer than 6 control points a thin plate spline has little to go on/.test(t)), few.flags.join('|'));
  const enough = await assess([bent[0], bent[3], bent[16], bent[19], bent[9], bent[6]], { ...OPTS, fit: 'thinPlateSpline' });
  assert.equal(enough.flags.some((t) => /With fewer than/.test(t)), false);
  // Two points are too few, in words; three on one line are refused as for affine, in the spline's own name.
  assert.match(checkPoints(bent.slice(0, 2), 'thinPlateSpline')[0], /Thin plate spline needs at least 3 control points; there are 2/);
  const line = [[100, 100], [500, 500], [900, 900]].map(([x, y]) => ({ pixel: [x, y], geo: fromMercator(truth(x, y)) }));
  assert.match(checkPoints(line, 'thinPlateSpline')[0], /one straight line across the image, so a thin plate spline cannot tell/);
  assert.match(checkPoints(line, 'polynomial')[0], /so an affine fit cannot tell/);
  assert.deepEqual(checkPoints(line, 'helmert'), []);
});

test('a world file and four corners are refused for a fit that bends, in words, and written for a straight one; the record says the spline by its points, with no affine', async () => {
  const f = await assess(bent, { ...OPTS, fit: 'thinPlateSpline' }), h = await assess(bent, { ...OPTS, fit: 'helmert' });
  assert.throws(() => worldFile(f), (e) => e instanceof DataError && /can say only a fit that keeps straight lines straight/.test(e.message));
  assert.throws(() => cornerSnippet(f), DataError);
  assert.equal(worldFile(h).trim().split('\n').length, 6); assert.match(cornerSnippet(h), /"coordinates"/);
  const r = georeferenceRecord(bent, f, { image: { name: 'sheet.png', sha256: 'a'.repeat(64) }, licence: 'CC BY 4.0', when: '2026-12-16T00:00:00.000Z' });
  assert.equal(r.transformation, 'thinPlateSpline'); assert.equal(r.affine, null); assert.equal(r.rmsMetres, 0); assert.ok(r.looRmsMetres > 1);
  assert.match(r.conventions.affine, /null for a thin plate spline/); assert.match(r.conventions.residuals, /looRmsMetres .* is the figure to read/);
  const rh = georeferenceRecord(bent, h, { image: { name: 'sheet.png', sha256: 'a'.repeat(64) }, licence: 'CC BY 4.0' });
  assert.equal(rh.affine.length, 6); assert.ok(rh.rmsMetres > 50);
  // What is kept in the browser may now name the spline; a fit that is not offered is still not used.
  const about = { sha256: 'a'.repeat(64), width: W, height: H };
  assert.equal(workOf({ kept: 1, sha256: about.sha256, fit: 'thinPlateSpline', points: [] }, about).fit, 'thinPlateSpline');
  assert.equal(workOf({ kept: 1, sha256: about.sha256, fit: 'projective', points: [] }, about).fit, 'helmert');
});

// The review's scenes (16 December 2026): a true grid of 6 by 5 control points over the sheet, and two more close together, the second
// said to be `shift` pixels from where it is. A fixed 64-cell mesh put control points up to 13 output pixels from such a fit.
function scene(w, h, gap, shift) {
  const s = (S * 2000) / w, at = (x, y) => fromMercator([OX + s * (Math.cos(TH) * x + Math.sin(TH) * y), OY + s * (Math.sin(TH) * x - Math.cos(TH) * y)]);
  const points = [];
  for (let i = 0; i < 6; i++) for (let j = 0; j < 5; j++) { const x = (w * (i + 0.5)) / 6, y = (h * (j + 0.5)) / 5; points.push({ pixel: [x, y], geo: at(x, y), origin: 'entered' }); }
  const x = w * 0.41, y = h * 0.37;
  points.push({ pixel: [x, y], geo: at(x, y), origin: 'entered' }, { pixel: [x + gap, y], geo: at(x + gap - shift, y), origin: 'entered' });
  return points;
}
/** How far a mesh is from its fit, in output pixels at the most detailed zoom that may be asked: at the control points, close round the pair, and all over the sheet. */
function offBy(f, mesh, points, w, h, gap) {
  const res = resolutionAt(zoomChoice(mesh).max), last = points[points.length - 1].pixel;
  let seed = 5;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const d = (p) => { const m = meshAt(mesh, p), t = f.mercator(p); return Math.hypot(m[0] - t[0], m[1] - t[1]) / res; };
  const near = [], over = [];
  for (let i = 0; i < 250; i++) near.push([last[0] - 2 * gap + rnd() * 4 * gap, last[1] - 2 * gap + rnd() * 4 * gap]);
  for (let i = 0; i < 250; i++) over.push([rnd() * w, rnd() * h]);
  return { points: Math.max(...points.map((p) => d(p.pixel))), near: Math.max(...near.map(d)), over: Math.max(...over.map(d)) };
}

test('the forward mesh: two triangles for a straight fit, exact everywhere; for a spline a mesh MEASURED against the fit, within half an output pixel of it at points held out; a coarse mesh is not', async () => {
  const h = await fitPoints(straight, { ...OPTS, fit: 'helmert' }), a = await fitPoints(bent, { ...OPTS, fit: 'polynomial' }), s = await fitPoints(bent, { ...OPTS, fit: 'thinPlateSpline' });
  assert.equal(meshSize(h), 1); assert.equal(meshSize(a), 1); assert.equal(meshSize(s), BENT_MESH); assert.equal(BENT_MESH, 32);
  assert.deepEqual([MESH_DEPTH, MESH_CELLS, MESH_TOLERANCE], [7, 20000, 0.25]);
  assert.deepEqual(s.pixels, bent.map((p) => p.pixel), 'the fit carries its points\' places: the mesh is checked at each');
  const held = [];
  for (let x = 37; x < W; x += 131) for (let y = 53; y < H; y += 127) held.push([x, y]);
  assert.ok(held.length > 150);
  const worst = (f, mesh, z) => Math.max(...held.map((p) => { const m = meshAt(mesh, p), t = f.mercator(p); return Math.hypot(m[0] - t[0], m[1] - t[1]) / resolutionAt(z); }));
  const zs = zoomChoice(forwardMesh(s)).max;
  for (const f of [h, a]) {
    const mesh = forwardMesh(f);
    assert.equal(mesh.n, 1); assert.equal(mesh.tris.length, 6); assert.deepEqual([...mesh.tris], [...trianglesOf(1)]); assert.equal(mesh.short, null);
    assert.ok(worst(f, mesh, zs) < 1e-6, 'two triangles say a straight fit exactly');
  }
  const mesh = forwardMesh(s);
  // A gentle bend asks no more than the cells it starts as: each a fan of eight triangles about its centre.
  assert.deepEqual([mesh.n, mesh.cells, mesh.depth, mesh.tris.length / 3, mesh.short], [32, 1024, 0, 8192, null]);
  assert.ok(mesh.worst < 0.5, `what it measured of itself: ${mesh.worst}`);
  const fine = worst(s, mesh, zs), coarse = worst(s, forwardMesh(s, 2), zs), two = worst(s, forwardMesh(s, 1), zs);
  assert.ok(fine < 0.5, `the mesh is within half a pixel of the fit (${fine})`);
  // The check can fail: the same measure of a mesh too coarse for this bend is well over half a pixel.
  assert.ok(coarse > 0.5 && two > 2, `a 2 by 2 mesh is ${coarse} px out, two triangles ${two}`);
  // And the mesh is the FIT, not the truth: the spline differs from the straight map by tens of pixels at these points.
  const fromStraight = Math.max(...held.map((p) => { const m = meshAt(mesh, p), t = h.mercator(p); return Math.hypot(m[0] - t[0], m[1] - t[1]) / resolutionAt(zs); }));
  assert.ok(fromStraight > 20, `checked against another fit it is ${fromStraight} px out`);
  // The mesh covers the image, corner to corner, every triangle the same way round on it; and its control points land where they were placed.
  assert.deepEqual([Math.min(...mesh.sx), Math.min(...mesh.sy), Math.max(...mesh.sx), Math.max(...mesh.sy)], [0, 0, W, H]);
  let area = 0;
  for (let t = 0; t < mesh.tris.length; t += 3) {
    const [i, j, k] = [mesh.tris[t], mesh.tris[t + 1], mesh.tris[t + 2]], twice = (mesh.sx[j] - mesh.sx[i]) * (mesh.sy[k] - mesh.sy[i]) - (mesh.sy[j] - mesh.sy[i]) * (mesh.sx[k] - mesh.sx[i]);
    assert.ok(twice > 0); area += twice / 2;
  }
  assert.ok(Math.abs(area - W * H) < 1e-3, 'the triangles are the whole image, once');
  for (const p of bent.slice(0, 6)) { const m = meshAt(mesh, p.pixel), t = s.mercator(p.pixel); assert.ok(Math.hypot(m[0] - t[0], m[1] - t[1]) < 0.5 * resolutionAt(zs)); }
});

test('a spline bent sharply between two close control points is drawn by a mesh cut finer there, within half an output pixel everywhere; the fixed 64-cell mesh was many pixels out; past the stated limits the fit is said not to be drawable', async () => {
  for (const [w, h, gap, shift] of [[2000, 1500, 60, 30], [15000, 10000, 60, 30], [15000, 10000, 40, 60], [2000, 1500, 40, 60]]) {
    const points = scene(w, h, gap, shift), f = await fitPoints(points, { width: w, height: h, fit: 'thinPlateSpline' });
    const mesh = forwardMesh(f), off = offBy(f, mesh, points, w, h, gap), label = `${w} by ${h}, ${gap} px apart, ${shift} px out`;
    assert.ok(off.points < 0.5 && off.near < 0.5 && off.over < 0.5, `${label}: ${JSON.stringify(off)}`);
    assert.ok(mesh.short === null && mesh.worst <= 0.5 && mesh.cells > 1024 && mesh.depth >= 2 && mesh.depth <= MESH_DEPTH && mesh.cells <= MESH_CELLS, `${label}: ${mesh.cells} cells, cut ${mesh.depth} times`);
    // The control, and the fault the review measured: the fixed mesh of 64 cells is pixels from the same fit at its own control points.
    const fixed = offBy(f, forwardMesh(f, 64), points, w, h, gap);
    assert.ok(fixed.points > 1, `${label}: the fixed mesh is ${fixed.points} px out at a control point`);
    // No gap between a cell and the smaller ones beside it: the triangles still cover the image exactly once.
    let area = 0;
    for (let t = 0; t < mesh.tris.length; t += 3) { const [i, j, k] = [mesh.tris[t], mesh.tris[t + 1], mesh.tris[t + 2]]; area += ((mesh.sx[j] - mesh.sx[i]) * (mesh.sy[k] - mesh.sy[i]) - (mesh.sy[j] - mesh.sy[i]) * (mesh.sx[k] - mesh.sx[i])) / 2; }
    assert.ok(Math.abs(area - w * h) < 1e-3 * w, label);
  }
  // Held to fewer cells than this bend asks, the mesh says where it falls short and by how much; the words give the place, the figure and the way out.
  const points = scene(15000, 10000, 40, 60), f = await fitPoints(points, { width: 15000, height: 10000, fit: 'thinPlateSpline' });
  const held = forwardMesh(f, null, { cells: 1100 });
  assert.ok(held.short && held.short.error > 0.5 && held.cells <= 1100, JSON.stringify(held.short));
  assert.ok(Math.hypot(held.short.pixel[0] - 15000 * 0.41, held.short.pixel[1] - 10000 * 0.37) < 600, 'the worst place is by the pair');
  assert.ok(forwardMesh(f, null, { depth: 1 }).short, 'and held to one cut');
  const words = WORDS.spline.short({ ...held.short, near: [32, 31], cells: held.cells });
  assert.match(words, /bends the map too sharply to be drawn truly around pixel [\d,]+, [\d,]+ \(near point 32\)/); assert.match(words, /the most allowed is half a pixel\. So web map tiles are not made from it/);
});

test('the fold-over check: a spline made to fold is caught, and where is said; a sound spline and every straight fit are not; a fold smaller than a triangle is found from the fit itself; a fold over most of the image is still called the fold', async () => {
  const folded = await fitPoints(FOLDED, { ...OPTS, fit: 'thinPlateSpline' });
  const fold = foldOver(forwardMesh(folded));
  assert.ok(fold, 'the fold is found');
  assert.ok(fold.triangles > 100 && fold.share > 0.1 && fold.share < 0.5 && fold.most === false, `${fold.triangles} of ${fold.of}, ${fold.share} of the image`);
  assert.ok(fold.pixel[0] > 0 && fold.pixel[0] < W && fold.pixel[1] > 0 && fold.pixel[1] < H);
  assert.ok(fold.box[0] <= fold.pixel[0] && fold.pixel[0] <= fold.box[2] && fold.box[1] <= fold.pixel[1] && fold.pixel[1] <= fold.box[3]);
  assert.ok(['the middle', 'the right side', 'the lower right', 'the bottom'].includes(fold.part), fold.part);
  const words = WORDS.spline.fold({ ...fold, near: [5] });
  assert.match(words, /folds the map over on itself in the /); assert.match(words, /around pixel [\d,]+, [\d,]+ \(the nearest control point is point 5\)/);
  assert.match(words, /web map tiles are not made from it; the control points, the record and the dataset can still be saved/); assert.match(words, /marked “!” on the image/);
  assert.match(WORDS.spline.fold({ ...fold, near: [5, 2, 3] }), /\(the nearest control points are points 5, 2 and 3\)/);
  // The controls: the same check finds nothing in a sound spline, nor in the same folded points through Helmert and affine (which cannot fold).
  assert.equal(foldOver(forwardMesh(await fitPoints(bent, { ...OPTS, fit: 'thinPlateSpline' }))), null);
  assert.equal(foldOver(forwardMesh(await fitPoints(FOLDED, { ...OPTS, fit: 'helmert' }))), null);
  assert.equal(foldOver(forwardMesh(await fitPoints(FOLDED, { ...OPTS, fit: 'polynomial' }))), null);
  // A mirrored map is not a fold: every triangle is turned the same way, and that way is the sound one (its points say so).
  const mirrored = bent.map((p) => ({ ...p, pixel: [W - p.pixel[0], p.pixel[1]] }));
  assert.equal(foldOver(forwardMesh(await fitPoints(mirrored, { ...OPTS, fit: 'polynomial' }))), null);
  const mirroredSpline = forwardMesh(await fitPoints(mirrored, { ...OPTS, fit: 'thinPlateSpline' }));
  assert.equal(mirroredSpline.sound, 1); assert.equal(forwardMesh(await fitPoints(bent, { ...OPTS, fit: 'thinPlateSpline' })).sound, -1);
  assert.equal(foldOver(mirroredSpline), null);
  // A mesh with one corner pushed across its neighbours is one: the smallest fold a plain grid can show is caught.
  const mesh = forwardMesh(await fitPoints(bent, { ...OPTS, fit: 'thinPlateSpline' }), 64);
  const k = 30 * 65 + 30; mesh.mx[k] = mesh.mx[k + 3]; mesh.my[k] = mesh.my[k + 3 * 65];
  const small = foldOver(mesh);
  assert.ok(small && small.triangles >= 1 && small.triangles <= 6 && small.part === 'the middle', JSON.stringify(small));

  // The review's case: a sheet of 15,000 by 10,000 pixels, two control points 40 pixels apart, one said to be 60 pixels off, so
  // that the map is turned over between them. A plain grid of 64 cells shows no triangle turned (each is 234 pixels across)...
  const points = scene(15000, 10000, 40, 60), f = await fitPoints(points, { width: 15000, height: 10000, fit: 'thinPlateSpline' });
  const plain = forwardMesh(f, 64);
  assert.equal(foldOver({ ...plain, turned: [] }), null, 'the triangles of a plain grid do not show it');
  // ...but the fit's own turning near its control points does, and so does the measured mesh, cut fine there.
  const byFit = foldOver(plain);
  assert.ok(byFit && byFit.triangles === 0 && byFit.places >= 2, JSON.stringify(byFit));
  assert.ok(Math.hypot(byFit.pixel[0] - (15000 * 0.41 + 20), byFit.pixel[1] - 10000 * 0.37) < 60, `at the pair: ${byFit.pixel}`);
  assert.match(WORDS.spline.fold({ ...byFit, near: [32, 31] }), /the fit turns the map over between control points there, in places smaller than the triangles the image is drawn in/);
  const measured = foldOver(forwardMesh(f));
  assert.ok(measured && measured.triangles > 10 && measured.places >= 2 && measured.share < 0.01 && Math.hypot(measured.pixel[0] - 15000 * 0.41, measured.pixel[1] - 10000 * 0.37) < 200, JSON.stringify(measured));
  // The control: the same sheet with the second point only 5 pixels off is bent there and not folded.
  const gentle = scene(15000, 10000, 60, 5);
  assert.equal(foldOver(forwardMesh(await fitPoints(gentle, { width: 15000, height: 10000, fit: 'thinPlateSpline' }))), null);

  // More than half of the image turned over: the four corners placed truly, and nine points over the middle placed as a
  // mirror would have them. The corners outweigh them, so the sound way round is the corners'; the folded part is the
  // MIDDLE, most of the image, and is called that. (Counting which way most triangles turn named the sound border instead.)
  const inner = [200, 1000, 1800].flatMap((x) => [150, 750, 1350].map((y) => ({ pixel: [x, y], geo: fromMercator(truth(W - x, y)), origin: 'entered' })));
  const half = [[0, 0], [W, 0], [W, H], [0, H]].map(([x, y]) => ({ pixel: [x, y], geo: fromMercator(truth(x, y)), origin: 'entered' })).concat(inner);
  const hf = await fitPoints(half, { ...OPTS, fit: 'thinPlateSpline' }), hm = forwardMesh(hf), most = foldOver(hm);
  assert.equal(hm.sound, -1);
  assert.ok(most && most.most === true && most.share > 0.5 && most.share < 0.9 && most.part === 'the middle', JSON.stringify({ ...most, box: null }));
  assert.match(WORDS.spline.fold({ ...most, near: [9, 6, 8] }), /^This fit folds the map over on itself over more than half of the image, most of all around pixel/);
  const byCount = foldOver({ ...forwardMesh(hf, 64), sound: null, turned: [] });
  assert.ok(byCount.share < 0.5 && byCount.most === false && Math.abs(byCount.share + most.share - 1) < 0.05, `by which way most triangles of a plain grid turn, the sound border was called the fold (${byCount.share} of the image)`);
});

test('a thin plate spline\'s leave-one-out figures come from one fit (Rippa\'s formula) and are those of fitting again without each point; more than 300 control points are refused in words', async () => {
  let seed = 11;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const scattered = (n) => Array.from({ length: n }, () => { const x = rnd() * W, y = rnd() * H, [bx, by] = bend(x, y); return { pixel: [x, y], geo: fromMercator(truth(bx + (rnd() - 0.5) * 6, by + (rnd() - 0.5) * 6)), origin: 'entered' }; });
  for (const points of [bent, scattered(7), scattered(45)]) {
    const quick = await leaveOneOut(points, { ...OPTS, fit: 'thinPlateSpline' }), again = await leaveOneOut(points, { ...OPTS, fit: 'thinPlateSpline', brute: true });
    assert.equal(quick.length, points.length);
    quick.forEach((v, i) => assert.ok(v !== null && again[i] !== null && Math.abs(v - again[i]) < Math.max(0.005, 0.005 * again[i]), `point ${i + 1} of ${points.length}: ${v} m, and ${again[i]} m by fitting again`));
    assert.ok(Math.max(...again) > 1, 'the figures are not all nothing');
  }
  // The check can fail: the figures of one set are not those of another.
  const other = await leaveOneOut(scattered(7), { ...OPTS, fit: 'thinPlateSpline', brute: true }), one = await leaveOneOut(scattered(7), { ...OPTS, fit: 'thinPlateSpline' });
  assert.ok(one.some((v, i) => Math.abs(v - other[i]) > 0.5));
  // Where fitting again cannot say (too few left, or the rest on one line), neither does the formula.
  assert.deepEqual(await leaveOneOut(bent.slice(0, 3), { ...OPTS, fit: 'thinPlateSpline' }), [null, null, null]);
  assert.deepEqual(await leaveOneOut(bent.slice(0, 3), { ...OPTS, fit: 'thinPlateSpline', brute: true }), [null, null, null]);
  const lineAndOne = [[100, 100], [500, 500], [900, 900], [1300, 300]].map(([x, y]) => ({ pixel: [x, y], geo: fromMercator(truth(x, y)), origin: 'entered' }));
  const q = await leaveOneOut(lineAndOne, { ...OPTS, fit: 'thinPlateSpline' }), br = await leaveOneOut(lineAndOne, { ...OPTS, fit: 'thinPlateSpline', brute: true });
  assert.deepEqual(q.map((v) => v === null), br.map((v) => v === null)); assert.equal(q[3], null);
  // Two hundred points: once seconds of fitting again on every change; now one fit. (No time is asserted: that it is the same answer is.)
  const many = scattered(200), f = await assess(many, { ...OPTS, fit: 'thinPlateSpline' });
  assert.ok(f.loo.length === 200 && f.loo.every((v) => v !== null && Number.isFinite(v)) && f.looRms > 0.5);
  // The cap: 300 are fitted, 301 refused in words, by the fit and by the file reader (which reads nothing of such a file).
  assert.equal(MAX_POINTS, 300);
  const cap = scattered(301);
  assert.deepEqual(checkPoints(cap.slice(0, 300), 'helmert'), []);
  assert.match(checkPoints(cap, 'helmert')[0], /There are 301 control points, and this tool fits at most 300/);
  await assert.rejects(fitPoints(cap, { ...OPTS, fit: 'thinPlateSpline' }), (e) => e instanceof DataError && /at most 300/.test(e.message));
  assert.equal(readPointsCsv(pointsCsv(cap.slice(0, 300)), OPTS).length, 300);
  assert.throws(() => readPointsCsv(pointsCsv(cap), OPTS), (e) => e instanceof DataError && /has 301 rows, and this tool takes at most 300 control points/.test(e.message) && /Nothing was read/.test(e.message));
});

test('the zoom offered first is the one nearest the image\'s own detail; none above the first whole zoom beyond it is offered, nor above the stated limit', async () => {
  const mesh = forwardMesh(await fitPoints(straight, { ...OPTS, fit: 'helmert' }));
  assert.ok(Math.abs(metresPerPixel(mesh) - S) < 1e-6);
  const zc = zoomChoice(mesh);
  assert.ok(Math.abs(zc.natural - Math.log2((2 * EXT) / TILE / S)) < 1e-9 && zc.natural > 13.9 && zc.natural < 14);
  assert.deepEqual([zc.nearest, zc.max, zc.choices[0], zc.choices.at(-1)], [14, 14, 14, 9]);
  // An image whose own detail falls just above a whole zoom: the nearest is that zoom, and one more may be asked, no further.
  const at = (s) => zoomChoice({ ...mesh, mx: mesh.mx.map((v) => (v * s) / S), my: mesh.my.map((v) => (v * s) / S) });
  const low = at(S * 2 ** (zc.natural - 13.1));
  assert.ok(Math.abs(low.natural - 13.1) < 1e-9); assert.deepEqual([low.nearest, low.max], [13, 14]);
  assert.ok(resolutionAt(low.max) > low.metresPerPixel / 2, 'never drawn at more than twice its own detail');
  const fine = at(0.001);
  assert.ok(fine.natural > ZOOM_LIMIT); assert.deepEqual([fine.nearest, fine.max], [ZOOM_LIMIT, ZOOM_LIMIT]); assert.equal(ZOOM_LIMIT, 22);
  assert.equal(WORDS.tiles.zoomOption(14, 5.94, true), 'Zoom 14: about 5.9 m to a pixel (nearest the image’s own detail)');
  assert.equal(WORDS.tiles.zoomOption(9, 190.2, false), 'Zoom 9: about 190 m to a pixel');
});

// A stand-in for the canvases: a "tile" is a short text of what it is made of, so that every tile's bytes differ and the order of work can be read.
const fakes = (plan, { fail = null } = {}) => {
  const spool = [], log = [];
  let at = 0;
  return {
    spool: { write(b) { const o = at; spool.push([o, b]); at += b.length; return o; }, read(o, n) { const hit = spool.find(([p, b]) => p === o && b.length === n); if (!hit) throw new Error('not put away'); return hit[1]; } },
    renderLeaf: (x, y, list) => { log.push(['leaf', x, y, list.length]); return `leaf ${plan.z}/${x}/${y} of ${list.length}`; },
    compose: (kids) => { log.push(['compose', kids.length]); return `[${kids.map(([dx, dy, c]) => `${dx}${dy}:${c}`).join(' ')}]`.slice(0, 400); },
    encode: (c, z, x, y) => { if (fail && fail(z, x, y)) return new Uint8Array(0); return new TextEncoder().encode(`${z}/${x}/${y} ${c}`); },
    digest: async (b) => sha(b), log,
  };
};

test('the plan of tiles: every tile the image touches and no other, each lower zoom made from the one above; the count said beforehand is the count made', async () => {
  for (const [name, points, fit] of [['Helmert', straight, 'helmert'], ['thin plate spline', bent, 'thinPlateSpline']]) {
    const mesh = forwardMesh(await fitPoints(points, { ...OPTS, fit })), plan = tilePlan(mesh, 14);
    assert.ok(plan.exact && !plan.over, name);
    assert.equal(plan.total, plan.levels.reduce((s, l) => s + l.size, 0));
    assert.equal(plan.levels.length, 15); assert.equal(plan.levels[0].size, 1); assert.equal(plan.levels[14].size, plan.leaves.size);
    assert.ok(plan.leaves.size > 60 && plan.leaves.size < 110, `${name}: ${plan.leaves.size} tiles at zoom 14`);
    // Every pixel of the image falls in a tile of the plan (2,000 places tried), and the tile it falls in holds the triangle it is in.
    for (let i = 0; i < 2000; i++) {
      const p = [(i * 977) % W + 0.5, (i * 613) % H + 0.5], m = meshAt(mesh, p), x = Math.floor((m[0] + EXT) / plan.res / TILE), y = Math.floor((EXT - m[1]) / plan.res / TILE);
      assert.ok(plan.leaves.has(keyOf(x, y, 14)), `${name}: pixel ${p} falls in tile ${x},${y}, which is not planned`);
    }
    // No tile of the plan is wholly outside the image's footprint (grown by the pixel the plan allows): none is empty.
    const [w, s, e, n] = footprint(mesh);
    for (const key of plan.leaves.keys()) {
      const [x, y] = tileOf(key, 14), x0 = x * TILE * plan.res - EXT, y1 = EXT - y * TILE * plan.res;
      assert.ok(x0 <= e + 2 * plan.res && x0 + TILE * plan.res >= w - 2 * plan.res && y1 >= s - 2 * plan.res && y1 - TILE * plan.res <= n + 2 * plan.res);
    }
    // A straight map turned 20 degrees does not fill its bounding box of tiles: the tiles in the box's empty corners are not planned.
    const xs = [...plan.leaves.keys()].map((k) => tileOf(k, 14)[0]), ys = [...plan.leaves.keys()].map((k) => tileOf(k, 14)[1]);
    assert.ok(plan.leaves.size < (Math.max(...xs) - Math.min(...xs) + 1) * (Math.max(...ys) - Math.min(...ys) + 1), 'fewer than the bounding box of tiles');
    // The count said beforehand against the tiles made: the same number, each tile once.
    const f = fakes(plan), tiles = await makeTiles({ plan, ...f });
    assert.equal(tiles.length, plan.total, `${name}: ${tiles.length} made, ${plan.total} said`);
    assert.equal(estimate(plan, 'png').tiles, tiles.length);
    assert.equal(new Set(tiles.map((t) => `${t.z}/${t.x}/${t.y}`)).size, tiles.length);
    assert.equal(f.log.filter((l) => l[0] === 'leaf').length, plan.leaves.size);
    assert.equal(f.log.filter((l) => l[0] === 'compose').length, plan.total - plan.leaves.size);
    assert.ok(f.log.filter((l) => l[0] === 'compose').every((l) => l[1] >= 1 && l[1] <= 4));
    assert.ok(tiles.every((t) => t.z < 14 || plan.leaves.has(keyOf(t.x, t.y, 14))));
    assert.deepEqual(tiles.at(-1).z, 0, 'the top tile is made last, from all below it');
  }
  // One zoom up is about four times as many at that zoom; the estimate's size and time follow the count.
  const mesh = forwardMesh(await fitPoints(straight, { ...OPTS, fit: 'helmert' })), p14 = tilePlan(mesh, 14), p15 = tilePlan(mesh, 15);
  assert.ok(p15.leaves.size > 3 * p14.leaves.size && p15.leaves.size < 4.5 * p14.leaves.size);
  const e = estimate(p14, 'png', 3), ew = estimate(p14, 'webp', 3);
  assert.equal(e.bytes, p14.total * MEASURED.png.bytes); assert.ok(ew.bytes < e.bytes / 5 && ew.seconds > e.seconds);
  assert.match(WORDS.tiles.estimate({ ...e, z: 14, exact: true }), new RegExp(`^${p14.total} tiles, from zoom 0 to zoom 14; roughly 1\\d\\.\\d MB and roughly \\d+ seconds?`));
});

test('the cap: more tiles than may be made in one file is refused before anything is drawn, with the way out; a zoom lower is allowed', async () => {
  assert.equal(MAX_TILES, 12000);
  const mesh = forwardMesh(await fitPoints(straight, { ...OPTS, fit: 'helmert' }));
  const ok = tilePlan(mesh, 14), over = tilePlan(mesh, 14, { limit: 100 }), under = tilePlan(mesh, 12, { limit: 100 });
  assert.equal(ok.over, false);
  assert.ok(over.over && over.exact && over.total === ok.total && over.total > 100, 'the same count, now over a lower cap');
  assert.ok(!under.over && under.total <= 100, `two zooms down there are ${under.total}`);
  // Far over (a hundred times the cap): refused from the image's area alone, the tiles never listed.
  const far = tilePlan(mesh, 22);
  assert.ok(far.over && !far.exact && !far.leaves && far.total > 1e6, JSON.stringify({ total: far.total }));
  // Nothing is made from a plan that is over, or not exact; the control: the plan within the cap is made.
  const f = fakes(over);
  await assert.rejects(makeTiles({ plan: over, ...f }), /not one that may be made/);
  await assert.rejects(makeTiles({ plan: far, ...f }), /not one that may be made/);
  assert.equal(f.log.length, 0, 'nothing was drawn');
  assert.equal((await makeTiles({ plan: ok, ...fakes(ok) })).length, ok.total);
  const words = WORDS.tiles.over({ tiles: over.total, cap: 100, exact: true });
  assert.match(words, /the most this tool makes in one file is 100/); assert.match(words, /Choose a lower “Most detailed zoom”: each step down makes about a quarter as many/);
  assert.match(WORDS.tiles.over({ tiles: far.total, cap: MAX_TILES, exact: false }), /^That is about [\d,]+ tiles, and the most this tool makes in one file is 12,000/);
  // Cancelling stops the work where it is; a tile that cannot be encoded stops it too.
  let n = 0;
  const c = fakes(ok);
  await assert.rejects(makeTiles({ plan: ok, ...c, cancelled: () => ++n > 20 }), Cancelled);
  assert.ok(c.log.length > 0 && c.log.length < ok.total, `stopped after ${c.log.length} of ${ok.total}`);
  await assert.rejects(makeTiles({ plan: ok, ...fakes(ok, { fail: (z) => z === 13 }) }), /could not be encoded/);
});

test('the PMTiles writer: tile ids are pmtiles\' own, in its order; the header says the bounds, the centre and the zooms; every tile reads back the same through pmtiles\' reader', async () => {
  const tiles = [];
  for (let z = 0; z <= 5; z++) for (let x = 0; x < 2 ** z; x++) for (let y = 0; y < 2 ** z; y++) if ((x + y + z) % 3 !== 1 || z < 2) tiles.push({ z, x, y, bytes: new TextEncoder().encode(`tile ${z}/${x}/${y}`) });
  // Some tiles are the same picture (a blank one, say): written once, found from each address; three in a row are one run.
  const blank = new TextEncoder().encode('blank');
  for (const t of tiles) if (t.z === 5 && t.y === 7) t.bytes = blank;
  const shuffled = [...tiles].sort((a, b) => sha(a.bytes) < sha(b.bytes) ? -1 : 1);
  const meta = { name: 'sheet.png', attribution: 'A. Mapmaker, CC BY 4.0', georeference: { transformation: 'helmert', rmsMetres: 12.3 } };
  const options = { tileType: 'png', bounds: [-0.2, 51.36, 0.04, 51.49], center: [-0.08, 51.42, 3], metadata: meta };
  const parts = buildPMTiles(shuffled, options);
  const bytes = concat(parts);
  assert.equal(new TextDecoder().decode(bytes.slice(0, 7)), 'PMTiles'); assert.equal(bytes[7], 3);
  const pm = new PMTiles(memory(bytes)), h = await pm.getHeader();
  assert.deepEqual([h.tileType, h.minZoom, h.maxZoom, h.clustered, h.numAddressedTiles, h.centerZoom], [TILE_TYPE.png, 0, 5, true, tiles.length, 3]);
  assert.ok(h.numTileContents < tiles.length && h.numTileEntries < tiles.length, 'the blank tile is held once, and a run of it is one entry');
  for (const [got, want] of [[h.minLon, -0.2], [h.minLat, 51.36], [h.maxLon, 0.04], [h.maxLat, 51.49], [h.centerLon, -0.08], [h.centerLat, 51.42]]) assert.ok(Math.abs(got - want) < 1e-6);
  const m = await pm.getMetadata();
  assert.equal(m.attribution, meta.attribution); assert.deepEqual(m.georeference, meta.georeference); assert.equal(m.type, 'overlay');
  for (const t of tiles) {
    const got = await pm.getZxy(t.z, t.x, t.y);
    assert.ok(got, `${t.z}/${t.x}/${t.y} is in the archive`);
    assert.deepEqual(new Uint8Array(got.data), t.bytes, `${t.z}/${t.x}/${t.y}`);
  }
  // A tile that was not given is not found (the control for "found" above).
  assert.equal(await pm.getZxy(5, 0, 2), undefined); assert.ok(!tiles.some((t) => t.z === 5 && t.x === 0 && t.y === 2));
  // The data is in the order of pmtiles' own ids (clustered): the layout's order, read as ids, only rises.
  const layout = layoutPMTiles(shuffled.map((t) => ({ z: t.z, x: t.x, y: t.y, length: t.bytes.length, key: sha(t.bytes) })), options);
  const ids = layout.order.map((i) => zxyToTileId(shuffled[i].z, shuffled[i].x, shuffled[i].y));
  assert.ok(ids.every((v, i) => i === 0 || v > ids[i - 1]) && ids[0] === 0);
  assert.deepEqual(tileIdToZxy(ids[1]), [1, 0, 0]);
  assert.equal(layout.size, bytes.length); assert.equal(layout.addressed, tiles.length); assert.equal(layout.contents, h.numTileContents);
  // What the format asks: the first offset is written as offset + 1, never 0; a tile given twice, or with no bytes, is refused.
  assert.deepEqual([...serializeDirectory([{ tileId: 0, offset: 0, length: 5, runLength: 1 }, { tileId: 1, offset: 5, length: 7, runLength: 1 }, { tileId: 4, offset: 0, length: 5, runLength: 1 }])], [3, 0, 1, 3, 1, 1, 1, 5, 7, 5, 1, 0, 1]);
  assert.throws(() => buildPMTiles([tiles[3], tiles[3]]), /was given twice/);
  assert.throws(() => layoutPMTiles([{ z: 0, x: 0, y: 0, length: 0, key: 'k' }]), /has no bytes/);
  assert.throws(() => buildPMTiles(tiles, { tileType: 'gif' }), /Not a kind of tile/);
  // Many tiles: the root directory alone would not fit the first 16,384 bytes, so leaf directories are written, and every tile is still found.
  const many = [];
  for (let x = 0; x < 128; x++) for (let y = 0; y < 128; y++) { const b = new Uint8Array(1 + ((x * 7919 + y * 104729 + x * y * 31) % 1811)); b[0] = x; b[1 % b.length] ^= y; b[b.length - 1] ^= (x * 3 + y) & 255; many.push({ z: 7, x, y, bytes: b }); }
  const big = concat(buildPMTiles(many, { tileType: 'webp' })), pmBig = new PMTiles(memory(big)), hb = await pmBig.getHeader();
  assert.ok(hb.leafDirectoryLength > 0 && hb.rootDirectoryLength + 127 <= 16384 && hb.tileType === TILE_TYPE.webp && hb.numAddressedTiles === 16384);
  for (let i = 0; i < many.length; i += 97) { const t = many[i]; assert.deepEqual(new Uint8Array((await pmBig.getZxy(t.z, t.x, t.y)).data), t.bytes, `${t.x},${t.y}`); }
});

test('the gate: every tile is read back and compared with its checksum; one byte changed inside a tile is caught and the archive refused, as is a tile missing or a wrong count', async () => {
  const mesh = forwardMesh(await fitPoints(bent, { ...OPTS, fit: 'thinPlateSpline' })), plan = tilePlan(mesh, 13);
  const f = fakes(plan), tiles = await makeTiles({ plan, ...f });
  const out = [], made = writeArchive({ tiles, spool: f.spool, out: { write: (b) => out.push(b) }, options: { tileType: 'png', bounds: boundsOf(mesh), metadata: { name: 'sheet.png' } } });
  assert.ok(tiles.length > 20);
  const bytes = concat(out);
  assert.equal(bytes.length, made.size); assert.equal(made.addressed, tiles.length); assert.deepEqual([made.minZoom, made.maxZoom], [0, 13]);
  // The archive as written: every tile checked, none bad.
  const options = { tileType: 'png', bounds: boundsOf(mesh), metadata: { name: 'sheet.png' } };
  const good = await verifyArchive(memory(bytes), tiles, async (b) => sha(b), { tileType: 'png', expect: options });
  assert.deepEqual(good, { checked: tiles.length, bad: [] });
  // What the archive says of itself is held to what was written: other bounds, another centre, other metadata (a licence changed, say) are each caught.
  const said = async (expect) => (await verifyArchive(memory(bytes), tiles, async (b) => sha(b), { tileType: 'png', expect })).bad.map((b) => [b.z, b.why]);
  const [bw, bs, be, bn] = boundsOf(mesh);
  assert.deepEqual(await said({ bounds: [bw, bs, be, bn], center: [(bw + be) / 2, (bs + bn) / 2, 0], metadata: { name: 'sheet.png' } }), []);
  assert.deepEqual(await said({ ...options, bounds: [bw + 0.001, bs, be, bn] }), [[null, 'the archive’s bounds are not those of the map']]);
  assert.deepEqual(await said({ ...options, center: [0, 0, 0] }), [[null, 'the archive’s centre is not the map’s']]);
  assert.match((await said({ ...options, metadata: { name: 'sheet.png', attribution: 'Another' } }))[0][1], /metadata \(the licence, the credit, the fit\) is not what was written/);
  assert.match(WORDS.tiles.problem.verifyWhole, /what it says of itself .* was not what was written\. It has been removed and is not offered/);
  // The checksum of the archive's start (its header and root directory), by which the page knows the file it offers is still the one checked:
  // the same for the same bytes, another for an archive cut short, for one whose header is changed, and for another archive.
  const read = (b) => async (o, n) => b.slice(o, o + n).buffer, head = await headChecksum(read(bytes), bytes.length, async (b) => sha(b));
  assert.equal(HEAD_SPAN, 16384); assert.match(head, /^[0-9a-f]{64}$/);
  assert.equal(await headChecksum(read(bytes.slice()), bytes.length, async (b) => sha(b)), head);
  const short = bytes.slice(0, 9000), other = bytes.slice(); other[100] ^= 1;
  assert.notEqual(await headChecksum(read(short), short.length, async (b) => sha(b)), head);
  assert.notEqual(await headChecksum(read(other), other.length, async (b) => sha(b)), head);
  // A run's files carry its id, and only such names (and an earlier build's two) are ever swept.
  assert.deepEqual(runFiles('0123abcd0123abcd'), { archive: 'tiles-0123abcd0123abcd.pmtiles', spool: 'tiles-0123abcd0123abcd.spool' });
  assert.deepEqual(RUN_FILE.exec('tiles-0123abcd0123abcd.pmtiles').slice(1), ['0123abcd0123abcd', 'pmtiles']); assert.deepEqual([...LEGACY_FILES], ['tiles.pmtiles', 'tiles.spool']);
  for (const name of ['image', 'about.json', 'work.json', 'tiles.pmtiles', 'tiles-.pmtiles', 'tiles-0123abcd0123abcd.png', 'xtiles-0123abcd0123abcd.spool']) assert.equal(RUN_FILE.test(name), false, name);
  // One byte changed inside one tile's data: that tile is named, and only that one.
  const victim = tiles[Math.floor(tiles.length / 2)];
  const pm = new PMTiles(memory(bytes)), h = await pm.getHeader();
  const whole = new Uint8Array((await pm.getZxy(victim.z, victim.x, victim.y)).data);
  let at = -1;
  for (let i = h.tileDataOffset; i < bytes.length - whole.length + 1 && at < 0; i++) { let same = true; for (let k = 0; k < whole.length && same; k++) same = bytes[i + k] === whole[k]; if (same) at = i; }
  assert.ok(at >= h.tileDataOffset, 'the tile\'s bytes are found in the archive');
  const flipped = bytes.slice(); flipped[at + 3] ^= 0x01;
  const caught = await verifyArchive(memory(flipped), tiles, async (b) => sha(b), { tileType: 'png' });
  assert.equal(caught.bad.length, 1); assert.equal(caught.checked, tiles.length - 1);
  assert.deepEqual([caught.bad[0].z, caught.bad[0].x, caught.bad[0].y], [victim.z, victim.x, victim.y]); assert.match(caught.bad[0].why, /checksum differs/);
  // The page's words for it say the file is removed and not offered.
  assert.match(WORDS.tiles.problem.verify(1), /one tile was not as drawn. It has been removed and is not offered/);
  // A tile recorded but not in the archive, a count that is not the archive's, a kind of tile that is not the archive's, and an archive cut short.
  const extra = await verifyArchive(memory(bytes), [...tiles, { z: 13, x: 1, y: 1, sha: 'x' }], async (b) => sha(b), { tileType: 'png' });
  assert.ok(extra.bad.some((b) => b.z === null && /holds \d+ tiles where \d+ were made/.test(b.why)) && extra.bad.some((b) => b.z === 13 && /is not in the archive/.test(b.why)));
  assert.ok((await verifyArchive(memory(bytes), tiles, async (b) => sha(b), { tileType: 'webp' })).bad.some((b) => /kind/.test(b.why)));
  const cut = await verifyArchive(memory(bytes.slice(0, bytes.length - 40)), tiles, async (b) => sha(b), { tileType: 'png' });
  assert.ok(cut.bad.length >= 1 && cut.checked < tiles.length, 'an archive cut short is not passed');
  const junk = await verifyArchive(memory(new Uint8Array(500)), tiles, async (b) => sha(b));
  assert.deepEqual([junk.checked, junk.bad.length, junk.bad[0].z], [0, 1, null]);
});

test('what a spline is shown as on the world map: a picture with its sides east and north over the fit\'s whole footprint, no longer than 4,096 pixels, its corners where the fit puts them', async () => {
  const f = await fitPoints(bent, { ...OPTS, fit: 'thinPlateSpline' }), mesh = forwardMesh(f);
  const p = previewPlan(mesh, W, H), [w, s, e, n] = footprint(mesh);
  assert.ok(p.width <= PREVIEW_MAX && p.height <= PREVIEW_MAX && PREVIEW_MAX === 4096);
  assert.ok(Math.abs(p.res - metresPerPixel(mesh)) < 1e-9, 'a copy shown at the image\'s own size is drawn at the image\'s own detail');
  assert.ok(p.west === w && p.north === n && p.west + p.width * p.res >= e && p.north - p.height * p.res <= s, 'the whole footprint is inside it');
  assert.ok(p.width * p.res - (e - w) < p.res && p.height * p.res - (n - s) < p.res, 'and no more than a pixel beyond');
  // Its corners: top left, top right, bottom right, bottom left, sides along the parallels and meridians.
  assert.deepEqual(p.corners[0], lonLat([w, n]));
  assert.ok(p.corners[0][1] === p.corners[1][1] && p.corners[2][1] === p.corners[3][1] && p.corners[0][0] === p.corners[3][0] && p.corners[1][0] === p.corners[2][0]);
  assert.ok(p.corners[1][0] > p.corners[0][0] && p.corners[0][1] > p.corners[3][1]);
  // Every control point, drawn through the mesh into that picture, is at the place the fit gives it, to under half a picture pixel:
  // what is seen is the fit. The control: the image's own four corners as a straight picture would have them are tens of pixels off.
  const inPicture = ([mx, my]) => [(mx - p.west) / p.res, (p.north - my) / p.res];
  for (const cp of bent) {
    const a = inPicture(meshAt(mesh, cp.pixel)), b = inPicture(f.mercator(cp.pixel));
    assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.5);
    assert.ok(a[0] >= 0 && a[0] <= p.width && a[1] >= 0 && a[1] <= p.height);
  }
  const corners4 = [[0, 0], [W, 0], [W, H], [0, H]].map((c) => f.mercator(c));
  const twoTriangles = ([x, y]) => { const u = x / W, v = y / H; return [0, 1].map((i) => corners4[0][i] * (1 - u) * (1 - v) + corners4[1][i] * u * (1 - v) + corners4[2][i] * u * v + corners4[3][i] * (1 - u) * v); };
  const off = Math.max(...bent.map((cp) => { const a = twoTriangles(cp.pixel), b = f.mercator(cp.pixel); return Math.hypot(a[0] - b[0], a[1] - b[1]) / p.res; }));
  assert.ok(off > 10, `the four-corner picture would be ${off} px out`);
  // A smaller copy shown (a 100-megapixel scan is shown at 3,840): drawn no finer than that copy; a huge one is held to 4,096.
  const small = previewPlan(mesh, W / 4, H / 4);
  assert.ok(Math.abs(small.res - 4 * p.res) < 1e-6 && small.width < p.width / 3.9);
  const held = previewPlan({ ...mesh, width: W * 10, height: H * 10 }, W * 10, H * 10);
  assert.equal(Math.max(held.width, held.height), PREVIEW_MAX);
  assert.equal(previewPlan({ ...mesh, mx: mesh.mx.map(() => NaN) }, W, H), null);
});

test('a triangle is drawn clipped to itself grown outward, as the spike grew it (0.75 px over its inner radius, about its centre), from the part of the image it needs; one with no area is not drawn', () => {
  assert.equal(GROW, 0.75);
  const calls = [], g = { save: () => calls.push(['save']), restore: () => calls.push(['restore']), beginPath() {}, closePath() {}, clip: () => calls.push(['clip']),
    setTransform: (...a) => calls.push(['transform', ...a]), moveTo: (...a) => calls.push(['to', ...a]), lineTo: (...a) => calls.push(['to', ...a]), drawImage: (...a) => calls.push(['draw', ...a]) };
  // A right triangle of the source, 100 px on a side, drawn at twice its size at (10, 20) on a 256 px canvas.
  assert.equal(drawTriangle(g, 'image', [0, 0, 100, 0, 0, 100], [10, 20, 210, 20, 10, 220], 2000, 1500, 256, 256), true);
  const path = calls.filter((c) => c[0] === 'to').map((c) => c.slice(1));
  // The clip is the triangle scaled about its centre by 1 + 0.75 / (its inner radius): every side moves outward, the two
  // short sides of this one by 0.85 px (to 9.146 and 19.146) and its long side by 0.60: each more than half a pixel.
  const r = (200 * 200) / (200 + 200 + Math.hypot(200, 200)), out = (0.75 / r) * (200 / 3);
  assert.ok(Math.abs(out - 0.8536) < 1e-3);
  assert.ok(Math.abs(path[0][0] - (10 - out)) < 1e-9 && Math.abs(path[0][1] - (20 - out)) < 1e-9, JSON.stringify(path));
  assert.ok(Math.abs(path[2][0] - (10 - out)) < 1e-9 && Math.abs(path[1][1] - (20 - out)) < 1e-9);
  const long = (p) => (p[0] - 10 + p[1] - 20 - 200) / Math.SQRT2;   // how far a point is beyond the long side
  assert.ok(long(path[1]) > 0.55 && long(path[1]) < 0.65 && Math.abs(long(path[1]) - long(path[2])) < 1e-9);
  assert.deepEqual(calls.filter((c) => c[0] === 'transform')[1].slice(1), [2, 0, 0, 2, 10, 20], 'the source triangle is carried onto the destination one');
  const draw = calls.find((c) => c[0] === 'draw');
  assert.deepEqual(draw.slice(1), ['image', 0, 0, 102, 102, 0, 0, 102, 102], 'only the triangle\'s own part of the image, grown by two pixels and held to the image');
  // With no growth the clip is the triangle itself (the control for the 0.75).
  calls.length = 0;
  drawTriangle(g, 'image', [0, 0, 100, 0, 0, 100], [10, 20, 210, 20, 10, 220], 2000, 1500, 256, 256, 0);
  assert.deepEqual(calls.filter((c) => c[0] === 'to').map((c) => c.slice(1).map((v) => Math.round(v * 1e6) / 1e6)), [[10, 20], [210, 20], [10, 220]]);
  // A triangle with no area, on the image or on the canvas, and one wholly off the canvas, are not drawn.
  calls.length = 0;
  assert.equal(drawTriangle(g, 'image', [0, 0, 50, 50, 100, 100], [0, 0, 50, 0, 0, 50], 2000, 1500, 256, 256), false);
  assert.equal(drawTriangle(g, 'image', [0, 0, 100, 0, 0, 100], [0, 0, 50, 50, 100, 100], 2000, 1500, 256, 256), false);
  assert.equal(drawTriangle(g, 'image', [0, 0, 100, 0, 0, 100], [1000, 1000, 1100, 1000, 1000, 1100], 2000, 1500, 256, 256), false);
  assert.equal(calls.length, 0);
  // A mesh's triangles drawn for one tile: only those listed, each from the mesh's own corners.
  const mesh = { n: 1, width: 200, height: 100, sx: Float64Array.of(0, 200, 0, 200), sy: Float64Array.of(0, 0, 100, 100) };
  assert.equal(drawMesh(g, 'image', mesh, trianglesOf(1), Float64Array.of(300, 500, 300, 500), Float64Array.of(300, 300, 400, 400), { ox: 256, oy: 256, iw: 200, ih: 100, cw: 256, ch: 256 }), 2);
  assert.equal(drawMesh(g, 'image', mesh, trianglesOf(1), Float64Array.of(300, 500, 300, 500), Float64Array.of(300, 300, 400, 400), { list: [1], ox: 256, oy: 256, iw: 200, ih: 100, cw: 256, ch: 256 }), 1);
});

test('the file\'s metadata says the tool, the licence and credit given, the fit and how far it misses; nothing is written from a fit of other points', async () => {
  const f = await assess(bent, { ...OPTS, fit: 'thinPlateSpline' }), h = await assess(bent, { ...OPTS, fit: 'helmert' });
  const about = { image: { name: 'sheet.png', sha256: 'b'.repeat(64) }, licence: 'CC BY 4.0', attribution: 'A. Mapmaker', version: '9.9.9', when: '2026-12-16T00:00:00.000Z', format: 'webp', minZoom: 0, maxZoom: 14, mesh: 32, meshTriangles: 8192, meshWithin: 0.31415 };
  const m = tilesMetadata(bent, f, about);
  assert.equal(m.name, 'sheet.png'); assert.equal(m.attribution, 'A. Mapmaker, CC BY 4.0'); assert.equal(m.type, 'overlay'); assert.equal(m.format, 'webp');
  assert.match(m.description, /placed on the world map by 20 control points \(Thin plate spline\)/); assert.ok(m.description.includes(`${TOOL_NAME} (PLATO Tools 9.9.9)`));
  const g = m.georeference;
  assert.deepEqual([g.transformation, g.controlPoints, g.rmsMetres, g.crs, g.tileSize, g.minZoom, g.maxZoom, g.mesh, g.meshTriangles, g.meshWithinPixels, g.licence, g.attribution], ['thinPlateSpline', 20, 0, 'EPSG:3857', 256, 0, 14, 32, 8192, 0.31, 'CC BY 4.0', 'A. Mapmaker']);
  assert.ok(g.looRmsMetres > 1); assert.deepEqual(g.image, { name: 'sheet.png', sha256: 'b'.repeat(64), width: W, height: H });
  const mh = tilesMetadata(bent, h, { ...about, attribution: null, mesh: 1, meshTriangles: 2, meshWithin: null });
  assert.deepEqual([mh.georeference.mesh, mh.georeference.meshTriangles, mh.georeference.meshWithinPixels], [1, 2, null]);
  assert.equal(mh.georeference.transformation, 'helmert'); assert.ok(mh.georeference.rmsMetres > 50); assert.equal(mh.attribution, 'CC BY 4.0');
  assert.throws(() => tilesMetadata(bent.slice(1), f, about), (e) => e instanceof DataError && /not the fit of these control points/.test(e.message));
  // Only what was given: the keys are these, and nothing of the person but the credit they typed.
  assert.deepEqual(Object.keys(g).sort(), ['attribution', 'controlPoints', 'created', 'crs', 'image', 'licence', 'looRmsMetres', 'maxMetres', 'maxZoom', 'mesh', 'meshTriangles', 'meshWithinPixels', 'minZoom', 'note', 'rmsMetres', 'tileSize', 'tool', 'transformation']);
  assert.equal(outputNames('Saxton Herts.jpg').tiles, 'Saxton Herts.pmtiles');
});

test('MapLibre\'s guard lets the tool\'s own tile protocol through, a tile address of it only; anything else in its name, and another site, are refused', () => {
  globalThis.location ??= { href: 'https://plato.pelagios.org/tools/', origin: 'https://plato.pelagios.org' };
  const blocked = [];
  const tr = permissions.transformRequest(() => [], { onBlocked: (o) => blocked.push(o) });
  assert.deepEqual(tr('plato-georef://14/8171/5429'), { url: 'plato-georef://14/8171/5429' });
  assert.deepEqual(tr('plato-relief://7/72/49'), { url: 'plato-relief://7/72/49' }, 'the relief\'s own is as it was');
  const bad = ['plato-georef://evil.example.org/14/8171/5429', 'plato-georef://14/8171/5429?x=https://evil.example.org', 'plato-georef://14/8171', 'plato-georef://14/8171/5429/1', 'plato-georef://a/b/c',
    'plato-georef://14/8171/5429.png', 'PLATO-GEOREF://14/8171/5429', 'plato-georefs://14/8171/5429', 'https://tiles.example.org/14/8171/5429.png'];
  for (const url of bad) assert.throws(() => tr(url), /Refused a request/, url);
  assert.equal(blocked.length, bad.length);
  // The page's side asks the same shape, and the layer it draws is its own.
  const view = readFileSync(new URL('../src/georef/tiles-view.js', import.meta.url), 'utf8');
  assert.match(view, /^const TILE_ADDRESS = \/\^plato-georef:\\\/\\\/\(\\d\+\)\\\/\(\\d\+\)\\\/\(\\d\+\)\$\/;/m);
  // One definition of the tiles' source and layer, and nothing exported that nothing uses.
  assert.deepEqual([...view.matchAll(/^export (?:async )?(?:const|function) (\w+)/gm)].map((m) => m[1]).sort(), ['SOURCE', 'add', 'close', 'open', 'remove']);
  assert.doesNotMatch(readFileSync(new URL('../src/georef/app.js', import.meta.url), 'utf8'), /addSource\([^)]*plato-georef|type: 'raster', tiles:/);
  assert.match(view, /addProtocol\(PROTOCOL,/);
  assert.doesNotMatch(view, /plato-relief:\/\/\{/);
});

test('the page: the panel says what was tested and what was not, offers PNG first, and nothing of the tile maker is loaded with the page or with the tool until tiles are made', () => {
  const T = WORDS.tiles;
  assert.match(T.lede, /Tested in Chromium \(Chrome, Edge\) and Firefox; other browsers, Safari among them, have not been tested/);
  assert.match(T.png, /the safe choice/); assert.match(T.webp, /lossy/);
  assert.match(T.done({ name: 'sheet.pmtiles', tiles: 1234, size: 5e6, minZoom: 0, maxZoom: 14, seconds: 12, format: 'png' }), /^sheet\.pmtiles is made: 1,234 PNG tiles, zoom 0 to zoom 14, 5\.0 MB, in 12 seconds\. Checked: every tile was read back from the file and is the tile that was drawn\.$/);
  assert.match(T.own, /your own copy/); assert.match(T.howToCode('sheet.pmtiles'), /pmtiles:\/\/https:\/\/YOUR-SITE\/sheet\.pmtiles/);
  // A name with a space, an apostrophe or a quotation mark is written as an address has it, so the example is still one piece of text.
  const code = T.howToCode('Saxton\'s "Hants" map.pmtiles');
  assert.ok(code.includes("url: 'pmtiles://https://YOUR-SITE/Saxton%27s%20%22Hants%22%20map.pmtiles', tileSize: 256"), code); assert.equal(code.split("'").length, T.howToCode('a.pmtiles').split("'").length);
  // What is said when it is not so simple: files that could not be removed at a cancel, files an earlier visit left, a file gone from under the page, too little room.
  assert.match(T.cancelled, /nothing of the tiles was kept/); assert.match(T.cancelledLeft, /could not be removed .* it is removed the next time this tool is opened/); assert.doesNotMatch(T.cancelledLeft, /nothing of the tiles was kept/);
  assert.match(T.leftover(1.2e9), /left in this browser’s storage by an earlier visit \(1\.20 GB\) have been removed/);
  assert.match(T.gone, /no longer in this browser’s storage as it was made/); assert.match(T.problem.save('x'), /It is still in this browser’s storage, as it was made/);
  assert.match(T.problem.room({ need: 2e9, free: 5e8 }), /may need about 2\.00 GB .* it has about 500\.0 MB left/);
  const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
  const panel = read('src/georef/tiles-panel.js'), app = read('src/georef/app.js'), worker = read('src/georef/tiler.worker.js');
  // The worker is started from a blob: (under the page's policy), by its address, and only when tiles are made; the file's view is imported when asked for.
  assert.match(panel, /import workerUrl from '\.\/tiler\.worker\.js\?worker&url';/);
  assert.match(panel, /url = permissions\.blobWorkerUrl\(workerUrl\); worker = new Worker\(url, \{ type: 'module' \}\)/); assert.match(panel, /URL\.revokeObjectURL\(run\.url\)/);
  assert.match(panel, /await import\('\.\/tiles-view\.js'\)/); assert.doesNotMatch(panel + app, /^import[^\n]*tiles-view\.js/m);
  assert.doesNotMatch(pageSource(), /tiles-panel|tiler\.worker|georef\/warp/);
  // The file is opened again and held to its checksum before it is saved or shown, and "still here" is said only after that.
  assert.match(panel, /async function save\(\) \{\n    if \(!result\) return;\n    const f = await offered\(\);\n    if \(!f\) \{ await drop\(T\.gone\); return; \}/);
  assert.match(panel, /const f = await offered\(\);\n    if \(!f\) \{ await drop\(T\.gone\); return; \}\n    try \{\n      viewApi \?\?= await import/);
  // The gate reads the file as kept: the handle it was written through is closed first, and the file opened again from the folder.
  assert.match(worker, /out\.close\(\); out = null;\n\n    \/\/ The gate[^\n]*\n    say\(\{ stage: 'check'[^\n]*\n    let kept;\n    try \{ kept = await \(await dir\.getFileHandle\(p\.name\)\)\.getFile\(\); \}/);
  // The worker loads neither the fitting library nor the page's words: it is given the mesh.
  assert.doesNotMatch(worker, /@allmaps|engine\/words\.js|georef\/index\.js|georef\/author\.js/);
  assert.match(worker, /decodeStored\(file, \{ tiff: tiffToBitmap \}\)/); assert.doesNotMatch(worker, /createImageBitmap\(file/, 'as stored, the note of a camera undone (src/georef/orientation.js)');
  // No title attributes in what the panel writes (tips are data-tip here), and no GeoTIFF in this slice.
  assert.doesNotMatch(panel, /\btitle=/); assert.match(app, /data-tip=/);
  assert.doesNotMatch(panel + worker, /geotiff/i);
});

// ---- Past the edge of the world ------------------------------------------------------------------
test('an image that reaches past 180 degrees, or past 85.05, is said to, by how much and on which side; one that does not is not', async () => {
  const mercY = (lat) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)), latOf = (y) => ((2 * Math.atan(Math.exp(y)) - Math.PI / 2) * 180) / Math.PI;
  const sheet = async (lon0, top, d, fit = 'helmert') => {
    const geo = (x, y) => [lon0 + x * d, latOf(mercY(top) - (y * d * Math.PI) / 180)];
    return assess([[200, 1800], [2600, 1900], [2500, 2700], [300, 2600], [1500, 2200]].map((pixel) => ({ pixel, geo: geo(...pixel), origin: 'clicked' })), { width: 4000, height: 3000, fit });
  };
  const inside = await sheet(170, -15, 0.001), over = await sheet(177, -15, 0.001), bent = await sheet(177, -15, 0.001, 'thinPlateSpline');
  assert.equal(beyondWorld(forwardMesh(inside)), null);
  const b = beyondWorld(forwardMesh(over));
  assert.deepEqual(b.sides, ['east']); assert.ok(Math.abs(b.share - 0.25) < 1e-6, `177 to 181 is a quarter past 180: ${b.share}`);
  assert.ok(Math.abs(beyondWorld(forwardMesh(bent)).share - 0.25) < 1e-3, 'and by the mesh of a fit that bends');
  const north = beyondWorld(forwardMesh(await sheet(0, 85.33, 0.002)));
  assert.deepEqual(north.sides, ['north']); assert.ok(north.share > 0.01 && north.share < 0.9, north.share);
  // Four corners with no longitude for one of them are not written; nor are they in the record, which says why.
  assert.throws(() => cornerSnippet(over), /past 180°/);
  assert.ok(JSON.parse(cornerSnippet(inside)).coordinates.every(([lon]) => Math.abs(lon) <= 180));
  const said = 'About 25% of the image lies past the edge.';
  assert.match(tiffDescription('warped', { fit: over, beyond: said }), /About 25%/); assert.doesNotMatch(tiffDescription('flat', { fit: over, beyond: said }), /About 25%/);
});
test('the record and the tiles of a map past 180 degrees say so, with no corner past it', async () => {
  const points = [[200, 200], [2800, 300], [2500, 2700], [300, 2600]].map((pixel) => ({ pixel, geo: [177 + pixel[0] * 0.001, -15 - pixel[1] * 0.001], origin: 'clicked' })), west = points.map((p) => ({ ...p, geo: [p.geo[0] - 10, p.geo[1]] }));
  const f = await assess(points, { width: 4000, height: 3000 }), g = await assess(west, { width: 4000, height: 3000 });
  const r = georeferenceRecord(points, f, {}), ok = georeferenceRecord(west, g, {});
  assert.equal(r.corners, null); assert.match(r.conventions.corners, /null here: a corner lies past 180°/);
  assert.equal(ok.corners.length, 4); assert.doesNotMatch(ok.conventions.corners, /null here/);
  const m = tilesMetadata(points, f, { beyond: 'About a quarter is not here.' });
  assert.match(m.description, /About a quarter is not here\./); assert.equal(m.georeference.notInTheTiles, 'About a quarter is not here.');
  assert.equal('notInTheTiles' in tilesMetadata(west, g, {}).georeference, false);
});
