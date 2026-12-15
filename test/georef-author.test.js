// Georeference a map, the pure part (src/engine/georef/author.js). Every refusal or absence asserted
// here has a control beside it in the same test that succeeds or is present.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DataError } from '../src/engine/input.js';
import { fromMercator, toMercator } from '../src/engine/georef/index.js';
import {
  controlPoint, checkPoints, fitPoints, leaveOneOut, assess, worldFile, worldFileExtension, projectionFile, cornerSnippet,
  cornersOf, pointsCsv, readPointsCsv, georeferenceRecord, scaleWarning, TOOL_NAME,
} from '../src/engine/georef/author.js';

// A synthetic image of 2000 x 1500 px whose true map is a Helmert in Web Mercator: 10 m a pixel,
// turned 20 degrees, with y down in the image and up in the world (a reflection).
const W = 2000, H = 1500, TH = (20 * Math.PI) / 180, S = 10, OX = -20000, OY = 6700000;
const truth = (x, y) => [OX + S * (Math.cos(TH) * x + Math.sin(TH) * y), OY + S * (Math.sin(TH) * x - Math.cos(TH) * y)];
const at = (x, y) => ({ pixel: [x, y], geo: fromMercator(truth(x, y)), origin: 'clicked' });
const GRID = [[100, 100], [1900, 200], [1800, 1400], [200, 1300], [1000, 700], [500, 900]].map(([x, y]) => at(x, y));
const OPTS = { width: W, height: H };
const planted = (km) => GRID.map((p, i) => (i === 4 ? { ...p, geo: [p.geo[0] + km / 111.32 / Math.cos((p.geo[1] * Math.PI) / 180), p.geo[1]] } : p));

test('a Helmert fit recovers a known map to under a metre, anywhere in the image', async () => {
  const f = await fitPoints(GRID, OPTS);
  assert.ok(f.maxMetres < 1, `max ${f.maxMetres}`);
  for (const [x, y] of [[0, 0], [W, H], [1234, 321]]) {
    const [mx, my] = toMercator(f.forward([x, y])), [tx, ty] = truth(x, y);
    assert.ok(Math.hypot(mx - tx, my - ty) < 1, `at ${x},${y}`);
  }
  assert.ok(Math.abs(Math.hypot(f.affine[0], f.affine[3]) - S) < 1e-6, 'ten metres a pixel');
});

test('leave-one-out names a point planted 5 km off, and a clean set raises no flag', async () => {
  const bad = await assess(planted(5), OPTS);
  assert.equal(bad.worstByLoo, 4);
  assert.ok(bad.loo[4] > 4000, `loo ${bad.loo[4]}`);
  assert.ok(bad.flags.some((t) => /point 5 is the point to doubt/.test(t)), bad.flags.join('|'));
  const clean = await assess(GRID, OPTS);
  assert.ok(Math.max(...clean.loo) < 1);
  assert.ok(!clean.flags.some((t) => /point to doubt/.test(t)));
});

test('the residuals are in metres, not rounded to 10 m, and the worst is indexed', async () => {
  const f = await fitPoints(planted(5), OPTS);
  assert.equal(f.metres.length, 6);
  assert.ok(f.metres.some((v) => v % 10 !== 0 && v > 0.01));
  assert.equal(f.worst, f.metres.indexOf(Math.max(...f.metres)));
});

test('the world file and its projection give the corners in Web Mercator', async () => {
  const f = await fitPoints(GRID, OPTS);
  const [a, d, b, e, c, ff] = worldFile(f).trim().split('\n').map(Number);
  // the file's origin is the CENTRE of the top left pixel: pixel (0.5, 0.5) of the image
  const x = (px, py) => a * (px - 0.5) + b * (py - 0.5) + c, y = (px, py) => d * (px - 0.5) + e * (py - 0.5) + ff;
  for (const [px, py] of [[0, 0], [W, H]]) assert.ok(Math.hypot(x(px, py) - truth(px, py)[0], y(px, py) - truth(px, py)[1]) < 1);
  assert.ok(e < 0 === (truth(0, 1)[1] < truth(0, 0)[1]), 'y runs down the image');
  assert.match(projectionFile(), /Pseudo-Mercator/);
  assert.match(projectionFile(), /AXIS\["Northing",NORTH\]/);
  assert.equal(worldFileExtension('x.PNG'), '.pgw');
  assert.equal(worldFileExtension('x.jpeg'), '.jgw');
  assert.equal(worldFileExtension('x.bmp'), '.wld');
});

test('the four corners are clockwise from the top left and match the fit', async () => {
  const f = await fitPoints(GRID, OPTS);
  const c = cornersOf(f);
  assert.equal(c.length, 4);
  const [mx, my] = toMercator(c[2]), [tx, ty] = truth(W, H);
  assert.ok(Math.hypot(mx - tx, my - ty) < 1);
  const snip = JSON.parse(cornerSnippet(f, 'map.png'));
  assert.equal(snip.type, 'image'); assert.equal(snip.url, 'map.png'); assert.equal(snip.coordinates.length, 4);
});

test('the control points CSV round-trips to the same fit, with awkward text kept', async () => {
  const pts = GRID.map((p, i) => ({ ...p, label: i === 0 ? 'Saint "Ives", Cornwall' : undefined, name: i === 1 ? 'Sithney' : undefined, id: i === 1 ? 'https://whgazetteer.org/api/place/1' : undefined, origin: i === 1 ? 'named' : 'clicked' }));
  const back = readPointsCsv(pointsCsv(pts), OPTS);
  assert.equal(back.length, 6);
  assert.equal(back[0].label, 'Saint "Ives", Cornwall');
  assert.equal(back[1].origin, 'named');
  assert.equal(back[1].id, 'https://whgazetteer.org/api/place/1');
  const a = await fitPoints(pts, OPTS), b = await fitPoints(back, OPTS);
  assert.deepEqual(a.affine.map((v) => +v.toPrecision(9)), b.affine.map((v) => +v.toPrecision(9)));
});

test('a CSV from elsewhere with common column names is read; one without a position is refused in words', () => {
  const ok = readPointsCsv('x,y,lon,lat\n10,20,-0.5,51.5\n30,40,-0.4,51.4\n');
  assert.deepEqual(ok[0].pixel, [10, 20]); assert.deepEqual(ok[0].geo, [-0.5, 51.5]);
  assert.throws(() => readPointsCsv('a,b\n1,2\n'), (e) => e instanceof DataError && /pixel_x/.test(e.message));
  assert.throws(() => readPointsCsv('x,y,lon,lat\n10,20,-0.5,99\n'), (e) => e instanceof DataError && /Row 2/.test(e.message));
});

test('too few, duplicate and collinear points are refused with a reason; a good set has none', async () => {
  assert.deepEqual(checkPoints(GRID), []);
  assert.match(checkPoints([GRID[0]])[0], /at least 2/);
  assert.match(checkPoints([GRID[0], GRID[0]])[0], /same pixel/);
  const line = [0, 1, 2].map((i) => at(100 + i * 100, 100 + i * 100));
  assert.match(checkPoints(line).join(' '), /one straight line/);
  await assert.rejects(fitPoints([GRID[0]], OPTS), DataError);
  await assert.rejects(fitPoints(GRID, { width: 0, height: 5 }), DataError);
  assert.equal((await fitPoints(GRID.slice(0, 2), OPTS)).metres.length, 2);
});

test('leave-one-out is null where too few points remain, and affine needs three left', async () => {
  assert.deepEqual(await leaveOneOut(GRID.slice(0, 2), OPTS), [null, null]);
  assert.ok((await leaveOneOut(GRID.slice(0, 3), OPTS)).every((v) => v !== null));
  assert.deepEqual(await leaveOneOut(GRID.slice(0, 3), { ...OPTS, fit: 'polynomial' }), [null, null, null]);
});

test('a small map is warned about and a large one is not', async () => {
  const f = await fitPoints(GRID, OPTS); // about 12 km across
  assert.match(scaleWarning(cornersOf(f)), /only about/);
  // the same image at 400 m a pixel: about 800 km across
  const wide = [[100, 100], [1900, 200], [1800, 1400], [200, 1300]].map(([x, y]) => ({ pixel: [x, y], geo: fromMercator([x * 400 - 400000, 6000000 - y * 400]), origin: 'clicked' }));
  const g = await fitPoints(wide, OPTS);
  assert.equal(scaleWarning(cornersOf(g)), null);
});

test('a control point outside the image or the world is refused, and one inside is kept', () => {
  assert.throws(() => controlPoint({ pixel: [W + 1, 5], geo: [0, 0] }, OPTS), DataError);
  assert.throws(() => controlPoint({ pixel: [5, 5], geo: [0, 89] }), DataError);
  assert.deepEqual(controlPoint({ pixel: [5, 5], geo: [0, 51], label: ' x ' }, OPTS).label, 'x');
});

test('the record says what it is and is not a Georeference Annotation', async () => {
  const f = await fitPoints(GRID, OPTS);
  const r = georeferenceRecord(GRID, f, { image: { name: 'm.png', sha256: 'ab' }, licence: 'CC0', attribution: 'Anon', when: '2026-12-15T00:00:00Z' });
  assert.equal(r.type, 'PlatoGeoreferenceRecord');
  assert.equal(r.crs, 'EPSG:3857'); assert.equal(r.licence, 'CC0'); assert.equal(r.controlPoints.length, 6);
  assert.ok(!/Annotation/.test(JSON.stringify(r)));
  assert.equal(TOOL_NAME, 'Georeference a map');
});
