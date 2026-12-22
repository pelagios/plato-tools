// Georeference a map, the pure part (src/engine/georef/author.js). Every refusal or absence asserted
// here has a control beside it in the same test that succeeds or is present.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DataError } from '../src/engine/input.js';
import { fromMercator, toMercator } from '../src/engine/georef/index.js';
import {
  controlPoint, checkPoints, fitPoints, leaveOneOut, assess, pointToDoubt, pointsKey, fitIsOf, affineScale, worldFile, worldFileExtension, projectionFile, cornerSnippet,
  cornersOf, pointsCsv, readPointsCsv, georeferenceRecord, scaleWarning, TOOL_NAME, ORIGINS,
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

// One point about 4.9 km out, on an otherwise exact grid: the case the largest leave-one-out miss alone did not name
// with few points (Helmert with five) or with an affine fit (five and six), because every fit made without one of the
// GOOD points still holds the bad one.
const NINE = [[100, 100], [1900, 200], [1800, 1400], [200, 1300], [1000, 700], [500, 900], [1500, 400], [900, 1200], [1300, 1000]];
const off = (p, km) => ({ ...p, geo: [p.geo[0] + km / 111.32 / Math.cos((p.geo[1] * Math.PI) / 180), p.geo[1]] });
// The point nearest the middle of the image among the first n, and one at a corner.
const central = (n) => NINE.slice(0, n).map((p, i) => [Math.hypot(p[0] - W / 2, p[1] - H / 2), i]).sort((x, y) => x[0] - y[0])[0][1];
const CASES = [['helmert', 4], ['helmert', 5], ['helmert', 6], ['helmert', 9], ['polynomial', 5], ['polynomial', 6], ['polynomial', 9]];

test('the point to doubt is named for one point 4.9 km out, in the middle or at a corner, with four, five, six and nine points (Helmert) and five, six and nine (affine); the same sets with no bad point name none', async () => {
  for (const [fit, n] of CASES) {
    const clean = NINE.slice(0, n).map(([x, y]) => at(x, y));
    const none = await assess(clean, { ...OPTS, fit });
    assert.equal(none.doubt, null, `${fit}, ${n} points, all good`);
    assert.ok(!none.flags.some((t) => /point to doubt/.test(t)), `${fit}, ${n} points, all good: ${none.flags.join('|')}`);
    for (const [where, bad] of [['central', central(n)], ['corner', 0], ['corner', 2]]) {
      const a = await assess(clean.map((p, i) => (i === bad ? off(p, 4.9) : p)), { ...OPTS, fit });
      assert.equal(a.doubt, bad, `${fit}, ${n} points, the ${where} point ${bad + 1} out: named ${a.doubt === null ? 'none' : a.doubt + 1}`);
      assert.ok(a.flags.some((t) => new RegExp(`^point ${bad + 1} is the point to doubt: without it the rest place it 4\\.\\d+ km away from where you put it, and agree with each other to within 0 m\\.$`).test(t)), a.flags.join('|'));
      assert.equal(a.flags.filter((t) => /point to doubt/.test(t)).length, 1, 'one point is named, not several');
    }
  }
});

test('a set scattered as clicking scatters it, with no bad point, names no point to doubt; the same sets with one point far out name that one', async () => {
  // A fixed sequence (no Math.random): 60 sets for each case, the points anywhere on the image, each position out by about 30 m.
  let seed = 20261215;
  const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  const gauss = () => Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(2 * Math.PI * rnd());
  const noisy = (x, y) => { const [mx, my] = truth(x, y); return { pixel: [x, y], geo: fromMercator([mx + 30 * gauss(), my + 30 * gauss()]), origin: 'clicked' }; };
  for (const [fit, n] of [['helmert', 6], ['helmert', 9], ['polynomial', 7], ['polynomial', 9]]) {
    let named = 0, found = 0;
    for (let t = 0; t < 60; t++) {
      const pts = Array.from({ length: n }, () => noisy(Math.round(100 + rnd() * 1800), Math.round(100 + rnd() * 1300)));
      if ((await assess(pts, { ...OPTS, fit })).doubt !== null) named++;
      if ((await assess(pts.map((p, i) => (i === 1 ? off(p, 4.9) : p)), { ...OPTS, fit })).doubt === 1) found++;
    }
    assert.equal(named, 0, `${fit}, ${n} points: ${named} of 60 good sets had a point named`);
    assert.ok(found >= 57, `the control, ${fit}, ${n} points: the bad point was named in ${found} of 60`);
  }
});

test('the rule itself: the point whose removal leaves the rest agreeing is named only with a clear gap, more so with fewer points to spare; and never with one point more than the fit needs', () => {
  const left = (rests, misses) => rests.map((restRms, i) => ({ restRms, miss: misses[i] }));
  // Six points, Helmert (three to spare when one is left out): a factor of 4.
  assert.equal(pointToDoubt(left([900, 2, 950, 800, 870, 990], [500, 4000, 400, 600, 700, 300]), { min: 2 }), 1);
  assert.equal(pointToDoubt(left([900, 2, 7, 800, 870, 990], [500, 4000, 400, 600, 700, 300]), { min: 2 }), null, 'no gap: leaving out another point does nearly as well');
  assert.equal(pointToDoubt(left([900, 2, 950, 800, 870, 990], [500, 7, 400, 600, 700, 300]), { min: 2 }), null, 'the rest do not place it far from where it is');
  // Four points, Helmert (one to spare): the same figures need a factor of 12.
  assert.equal(pointToDoubt(left([900, 100, 950, 800], [500, 4000, 400, 600]), { min: 2 }), null);
  assert.equal(pointToDoubt(left([900, 60, 950, 800], [500, 4000, 400, 600]), { min: 2 }), 1, 'the control: with the gap wide enough it is named');
  // Below a metre nothing is counted: an exact set is never flagged for a difference of millimetres.
  assert.equal(pointToDoubt(left([0.001, 0.00001, 0.002, 0.001, 0.003, 0.002], [0.5, 0.9, 0.4, 0.6, 0.7, 0.3]), { min: 2 }), null);
  // One point more than the fit needs, or a figure missing: nothing is named.
  assert.equal(pointToDoubt(left([0, 0, 0], [3000, 3000, 3000]), { min: 2 }), null);
  assert.equal(pointToDoubt([{ restRms: 1, miss: 5000 }, null, { restRms: 900, miss: 5 }, { restRms: 900, miss: 5 }], { min: 2 }), null);
});

test('with one control point more than the fit needs, the page is told it can show a disagreement but not which point is wrong', async () => {
  const three = await assess(GRID.slice(0, 3).map((p, i) => (i === 1 ? off(p, 4.9) : p)), OPTS);
  assert.equal(three.doubt, null);
  assert.ok(three.flags.some((t) => /only one control point more than this fit needs, so it can show that the points disagree but not which of them is wrong/.test(t)), three.flags.join('|'));
  assert.ok(!(await assess(GRID, OPTS)).flags.some((t) => /more than this fit needs/.test(t)), 'the control: not said of six points');
});

test('the residuals are in metres, not rounded to 10 m, and the worst is indexed', async () => {
  const f = await fitPoints(planted(5), OPTS);
  assert.equal(f.metres.length, 6);
  assert.ok(f.metres.some((v) => v % 10 !== 0 && v > 0.01));
  assert.equal(f.worst, f.metres.indexOf(Math.max(...f.metres)));
});

// A map that is NOT a reflection of a Helmert: sheared and stretched, so that all six numbers of its affine differ
// and no two of a world file's lines can be swapped unnoticed (in the Helmert above b equals d).
const SHEAR = [7.25, 1.5, -31000, -2.75, -11.5, 6712000];   // x = a*px + b*py + c, y = d*px + e*py + f
const sheared = (x, y) => [SHEAR[0] * x + SHEAR[1] * y + SHEAR[2], SHEAR[3] * x + SHEAR[4] * y + SHEAR[5]];
const SHEARED = [[100, 100], [1900, 200], [1800, 1400], [200, 1300], [1000, 700]].map(([x, y]) => ({ pixel: [x, y], geo: fromMercator(sheared(x, y)), origin: 'clicked' }));

test('the world file is six lines in the order a, d, b, e, then the CENTRE of the top left pixel, for a map whose six numbers all differ', async () => {
  // The exact text, from numbers chosen so that no two lines are alike: line 2 is d (not b), line 3 is b, and lines 5
  // and 6 are the affine at pixel 0.5, 0.5 (half a pixel in from the corner the affine itself counts from).
  assert.equal(worldFile({ affine: [2, 0.25, 1000, -0.5, -3, 5000] }), '2\n-0.5\n0.25\n-3\n1001.125\n4998.25\n');
  assert.notEqual(worldFile({ affine: [2, 0.25, 1000, -0.5, -3, 5000] }).split('\n')[4], '1000', 'not the corner');
  // And from a fit: an affine fit of a sheared map gives that map's numbers, each on its own line.
  const f = await fitPoints(SHEARED, { ...OPTS, fit: 'polynomial' });
  assert.ok(f.maxMetres < 0.01, `max ${f.maxMetres}`);
  const lines = worldFile(f).split('\n');
  assert.equal(lines.length, 7); assert.equal(lines[6], '', 'six lines, each ended');
  const [A, D, B, E, C, F] = lines.slice(0, 6).map(Number);
  const [a, b, c, d, e, ff] = SHEAR;
  for (const [got, want, what] of [[A, a, 'line 1: a'], [D, d, 'line 2: d'], [B, b, 'line 3: b'], [E, e, 'line 4: e']]) assert.ok(Math.abs(got - want) < 1e-6, `${what}: ${got} for ${want}`);
  assert.ok(Math.abs(B - D) > 4, 'the control: in this map b and d differ, so their order is tested');
  assert.ok(Math.abs(C - (c + a / 2 + b / 2)) < 1e-3 && Math.abs(F - (ff + d / 2 + e / 2)) < 1e-3, `lines 5 and 6: the centre of the top left pixel (${C}, ${F})`);
  assert.ok(Math.abs(C - c) > 4 && Math.abs(F - ff) > 6, 'the control: the corner itself is several metres away, so the half pixel is tested');
  // Read as a GIS reads it (pixel centres), the file places the image's own corners where the map does.
  const x = (px, py) => A * (px - 0.5) + B * (py - 0.5) + C, y = (px, py) => D * (px - 0.5) + E * (py - 0.5) + F;
  for (const [px, py] of [[0, 0], [W, 0], [W, H], [0, H]]) assert.ok(Math.hypot(x(px, py) - sheared(px, py)[0], y(px, py) - sheared(px, py)[1]) < 0.01, `corner ${px},${py}`);
  assert.match(projectionFile(), /Pseudo-Mercator/);
  assert.match(projectionFile(), /AXIS\["Northing",NORTH\]/);
  assert.equal(worldFileExtension('x.PNG'), '.pgw');
  assert.equal(worldFileExtension('x.jpeg'), '.jgw');
  assert.equal(worldFileExtension('x.bmp'), '.wld');
});

test('the four corners are top left, top right, bottom right, bottom left: each where the map puts that corner, and no two alike', async () => {
  for (const [points, fit, map] of [[GRID, 'helmert', truth], [SHEARED, 'polynomial', sheared]]) {
    const f = await fitPoints(points, { ...OPTS, fit });
    const c = cornersOf(f);
    assert.equal(c.length, 4);
    const want = [[0, 0], [W, 0], [W, H], [0, H]];
    want.forEach(([px, py], i) => {
      const [mx, my] = toMercator(c[i]), [tx, ty] = map(px, py);
      assert.ok(Math.hypot(mx - tx, my - ty) < 1, `${fit}: corner ${i} is the image's ${px},${py}`);
    });
    // The control: the corners are far apart, so one in another's place (top right for bottom left, say) would not pass.
    const [tr, bl] = [toMercator(c[1]), map(0, H)];
    assert.ok(Math.hypot(tr[0] - bl[0], tr[1] - bl[1]) > 10000, `${fit}: top right is not bottom left`);
    const snip = JSON.parse(cornerSnippet(f, 'map.png'));
    assert.equal(snip.type, 'image'); assert.equal(snip.url, 'map.png');
    assert.deepEqual(snip.coordinates, c.map((p) => p.map((v) => Number(v.toFixed(8)))), 'the snippet gives the same four, in the same order');
  }
});

test('the control points CSV round-trips to the same fit, with awkward text kept', async () => {
  const pts = GRID.map((p, i) => ({ ...p, label: i === 0 ? 'Saint "Ives", Cornwall' : undefined, name: i === 1 ? 'Sithney' : undefined, id: i === 1 ? 'https://whgazetteer.org/api/place/1' : undefined, origin: i === 1 ? 'named' : 'clicked' }));
  const back = readPointsCsv(pointsCsv(pts), OPTS);
  assert.equal(back.length, 6);
  assert.equal(back[0].label, 'Saint "Ives", Cornwall');
  assert.equal(back[1].origin, 'named'); assert.equal(back[0].origin, 'clicked', 'an origin the file gives is kept');
  assert.equal(back[1].id, 'https://whgazetteer.org/api/place/1');
  const a = await fitPoints(pts, OPTS), b = await fitPoints(back, OPTS);
  assert.deepEqual(a.affine.map((v) => +v.toPrecision(9)), b.affine.map((v) => +v.toPrecision(9)));
});

test('a CSV from elsewhere with common column names is read, its points recorded as entered; one without a position is refused in words', () => {
  const ok = readPointsCsv('x,y,lon,lat\n10,20,-0.5,51.5\n30,40,-0.4,51.4\n');
  assert.deepEqual(ok[0].pixel, [10, 20]); assert.deepEqual(ok[0].geo, [-0.5, 51.5]);
  assert.deepEqual(ok.map((p) => p.origin), ['entered', 'entered'], 'a file that does not say how a point was made does not make it "clicked"');
  assert.throws(() => readPointsCsv('a,b\n1,2\n'), (e) => e instanceof DataError && /pixel_x/.test(e.message));
  assert.throws(() => readPointsCsv('x,y,lon,lat\n10,20,-0.5,99\n'), (e) => e instanceof DataError && /Row 2/.test(e.message));
});

test('an origin is one of four, and a point that does not say (or says something else) is entered, never clicked', () => {
  assert.deepEqual([...ORIGINS], ['clicked', 'entered', 'named', 'proposed']);
  for (const o of ORIGINS) assert.equal(controlPoint({ pixel: [1, 1], geo: [0, 51], origin: o }).origin, o);
  assert.equal(controlPoint({ pixel: [1, 1], geo: [0, 51] }).origin, 'entered');
  assert.equal(controlPoint({ pixel: [1, 1], geo: [0, 51], origin: 'guessed' }).origin, 'entered');
  // Old files that say clicked, named or proposed are read as they say; a new one that says entered, too; an empty or unknown origin is entered.
  const back = readPointsCsv('pixel_x,pixel_y,longitude,latitude,origin\n1,1,0,51,clicked\n2,2,0.1,51,named\n3,3,0.2,51,proposed\n4,4,0.3,51,entered\n5,5,0.4,51,\n6,6,0.5,51,traced\n');
  assert.deepEqual(back.map((p) => p.origin), ['clicked', 'named', 'proposed', 'entered', 'entered', 'entered']);
  assert.match(pointsCsv([controlPoint({ pixel: [1, 1], geo: [0, 51] })]).split('\n')[1], /,entered,$/);
});

test('a CSV row with an empty cell for a number is refused, by its row and column, and is not read as 0; mapX and mapY are not taken for pixels', () => {
  const head = 'pixel_x,pixel_y,longitude,latitude\n';
  assert.deepEqual(readPointsCsv(`${head}10,20,-0.5,51.5\n0,0,0,0\n`).map((p) => [...p.pixel, ...p.geo]), [[10, 20, -0.5, 51.5], [0, 0, 0, 0]], 'the control: a full row is read, and a 0 that is written is a 0');
  for (const [row, what] of [['10,20,,51.5', /Row 3 of the control points file: it has no longitude \(column “longitude”\)\. An empty cell is not read as 0/], [',20,-0.5,51.5', /Row 3 .* no pixel across \(column “pixel_x”\)/],
    ['10, ,-0.5,', /Row 3 .* no pixel down \(column “pixel_y”\) and no latitude \(column “latitude”\)/]]) {
    assert.throws(() => readPointsCsv(`${head}1,2,0.1,51\n${row}\n`), (e) => e instanceof DataError && what.test(e.message), row);
  }
  assert.throws(() => readPointsCsv(`${head}1,2,east,51\n`), (e) => e instanceof DataError && /Row 2 of the control points file: its longitude \(“east”\) is not a number\./.test(e.message));
  // QGIS writes mapX, mapY for the WORLD position and sourceX, sourceY for the pixel: a file with only mapX/mapY has no pixel columns here.
  assert.throws(() => readPointsCsv('mapX,mapY,lon,lat\n10,20,-0.5,51.5\n'), (e) => e instanceof DataError && /needs columns for the pixel/.test(e.message));
  assert.deepEqual(readPointsCsv('sourceX,sourceY,lon,lat\n10,20,-0.5,51.5\n')[0].pixel, [10, 20], 'the control: sourceX and sourceY are the pixel');
});

test('too few points and two at one pixel are refused with a reason; a good set has none', async () => {
  assert.deepEqual(checkPoints(GRID), []);
  assert.match(checkPoints([GRID[0]])[0], /at least 2/);
  assert.match(checkPoints([GRID[0], GRID[0]])[0], /same pixel/);
  await assert.rejects(fitPoints([GRID[0]], OPTS), DataError);
  await assert.rejects(fitPoints(GRID, { width: 0, height: 5 }), DataError);
  assert.equal((await fitPoints(GRID.slice(0, 2), OPTS)).metres.length, 2);
});

test('two control points at one place in the world (under a metre apart) are refused in words, for either fit; about two metres apart they are fitted', async () => {
  const twice = [GRID[0], { ...GRID[1], geo: [...GRID[0].geo] }, GRID[2]];
  for (const fit of ['helmert', 'polynomial']) {
    assert.match(checkPoints(twice, fit).join(' '), /Control points 1 and 2 are at the same place on the world map \(less than a metre apart\) but at different places on the image/);
    await assert.rejects(fitPoints(twice, { ...OPTS, fit }), (e) => e instanceof DataError && /same place on the world map/.test(e.message));
  }
  // Two points only, at one place: the fit that gave the image no size at all.
  await assert.rejects(fitPoints(twice.slice(0, 2), OPTS), (e) => e instanceof DataError && /same place on the world map/.test(e.message));
  // Half a metre apart is still one place; found among many, and named by their numbers.
  const [mx, my] = toMercator(GRID[3].geo);
  const close = [...GRID, { pixel: [700, 300], geo: fromMercator([mx + 0.5, my]), origin: 'clicked' }];
  assert.match(checkPoints(close).join(' '), /Control points 4 and 7 are at the same place/);
  // The control: three metres apart in the projection (nearly two on the ground here) is two places, and is fitted.
  const apart = [...GRID, { pixel: [203, 1300], geo: fromMercator([mx + 3, my]), origin: 'clicked' }];
  assert.deepEqual(checkPoints(apart), []);
  assert.ok((await fitPoints(apart, OPTS)).rmsMetres < 30);
  // A fit is refused when its scale is not above zero: the measure is 0 for an affine that flattens the image, and the map's own for a good fit.
  assert.equal(affineScale([0, 0, 5, 0, 0, 7]), 0); assert.equal(affineScale([2, 4, 5, 1, 2, 7]), 0);
  assert.ok(Math.abs(affineScale((await fitPoints(GRID, OPTS)).affine) - S) < 1e-6);
});

test('points on one straight line are enough for Helmert, and are refused for an affine fit, which says to add one off the line or choose Helmert', async () => {
  const line = [0, 1, 2, 3].map((i) => at(100 + i * 400, 100 + i * 300));
  assert.deepEqual(checkPoints(line, 'helmert'), []);
  const f = await fitPoints(line, OPTS);
  assert.ok(f.maxMetres < 1, `max ${f.maxMetres}`);
  const [mx, my] = toMercator(f.forward([1500, 200])), [tx, ty] = truth(1500, 200);
  assert.ok(Math.hypot(mx - tx, my - ty) < 1, 'and it places a pixel well off the line where the map does');
  assert.match(checkPoints(line, 'polynomial').join(' '), /one straight line across the image, so an affine fit cannot tell .* or choose Helmert/);
  await assert.rejects(fitPoints(line, { ...OPTS, fit: 'polynomial' }), (e) => e instanceof DataError && /one straight line/.test(e.message));
  // Leave-one-out: Helmert has a figure for each point of a line (the rest are still enough), and for a set whose
  // rest are on a line when one point is left out; an affine fit has none where the rest are on a line.
  const loo = await leaveOneOut(line, OPTS);
  assert.ok(loo.every((v) => v !== null && v < 1), JSON.stringify(loo));
  const tee = [...line.slice(0, 3), at(1500, 200)];   // three on a line and one off it
  assert.ok((await leaveOneOut(tee, OPTS)).every((v) => v !== null && v < 1));
  const affineLoo = await leaveOneOut([...tee, at(300, 1200)], { ...OPTS, fit: 'polynomial' });
  assert.ok(affineLoo.every((v) => v !== null), 'the control: an affine fit whose rest span an area has its figures');
  assert.deepEqual((await leaveOneOut(tee, { ...OPTS, fit: 'polynomial' })).map((v) => v === null), [false, false, false, true], 'the point off the line left out, the rest are on a line: no figure for it');
  assert.equal((await assess(line, OPTS)).doubt, null);
});

test('control points on both sides of the 180° meridian are refused in words; a set on one side of it is not', async () => {
  const across = [{ pixel: [100, 100], geo: [179.5, 10], origin: 'entered' }, { pixel: [1900, 100], geo: [-179.5, 10], origin: 'entered' }, { pixel: [1000, 1400], geo: [179.9, 9.6], origin: 'entered' }];
  assert.match(checkPoints(across).join(' '), /both sides of the 180° meridian/);
  await assert.rejects(fitPoints(across, OPTS), (e) => e instanceof DataError && /180° meridian/.test(e.message));
  const oneSide = across.map((p) => ({ ...p, geo: [p.geo[0] > 0 ? p.geo[0] - 2 : -p.geo[0] - 1, p.geo[1]] }));   // 177.5, 178.5 and 177.9 east
  assert.deepEqual(checkPoints(oneSide), []);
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

test('the record says what it is and is not a Georeference Annotation; it says how its numbers are to be read', async () => {
  const f = await fitPoints(GRID, OPTS);
  const r = georeferenceRecord(GRID, f, { image: { name: 'm.png', sha256: 'ab' }, licence: 'CC0', attribution: 'Anon', when: '2026-12-15T00:00:00Z' });
  assert.equal(r.type, 'PlatoGeoreferenceRecord');
  assert.equal(r.crs, 'EPSG:3857'); assert.equal(r.licence, 'CC0'); assert.equal(r.controlPoints.length, 6);
  assert.ok(!/Annotation/.test(JSON.stringify(r)));
  assert.match(JSON.stringify(r), /PlatoGeoreferenceRecord/, 'the control: the search reads the record');
  assert.equal(TOOL_NAME, 'Georeference a map');
  assert.match(r.conventions.affine, /\[a, b, c, d, e, f\]: x = a\*px \+ b\*py \+ c and y = d\*px \+ e\*py \+ f/);
  assert.match(r.conventions.pixels, /top left CORNER of the image \(0, 0\)/);
  assert.match(r.conventions.worldFile, /pixel CENTRES: its six lines are a, d, b, e, then x and y at px = 0\.5, py = 0\.5/);
  assert.match(r.conventions.corners, /clockwise from the top left/);
  // What conventions.affine says is true of the record's own numbers: at each control point's pixel they give its position.
  const [a, b, c, d, e, ff] = r.affine;
  for (const p of r.controlPoints) { const [x, y] = toMercator(p.geo); assert.ok(Math.hypot(a * p.pixel[0] + b * p.pixel[1] + c - x, d * p.pixel[0] + e * p.pixel[1] + ff - y) < 1); }
});

test('nothing is written from a fit that is not the fit of the points given: a point placed again, the fit not yet made anew', async () => {
  const f = await fitPoints(GRID, OPTS);
  assert.equal(f.of, pointsKey(GRID, 'helmert')); assert.equal(fitIsOf(f, GRID), true);
  // The same count, one point moved (placed again): the old fit's misses are not these points'.
  const moved = GRID.map((p, i) => (i === 2 ? { ...p, pixel: [p.pixel[0] - 40, p.pixel[1]] } : p));
  assert.equal(moved.length, GRID.length); assert.equal(fitIsOf(f, moved), false);
  assert.throws(() => georeferenceRecord(moved, f, { image: { name: 'm.png', sha256: 'ab' } }), (e) => e instanceof DataError && /not the fit of these control points/.test(e.message));
  assert.equal(fitIsOf(f, GRID.slice(0, 5)), false); assert.equal(fitIsOf(null, GRID), false);
  assert.equal(fitIsOf(await fitPoints(GRID, { ...OPTS, fit: 'polynomial' }), GRID), true, 'either fit knows its own points');
  // The control: the points' own fit is written, with each point's miss.
  const r = georeferenceRecord(moved, await fitPoints(moved, OPTS), { image: { name: 'm.png', sha256: 'ab' } });
  assert.equal(r.controlPoints.length, 6); assert.ok(r.controlPoints[2].residualMetres > 100);
  assert.equal((await assess(GRID, OPTS)).of, f.of, 'assess() carries it too');
});

test('a name that a spreadsheet would run as a formula is written to the CSV with an apostrophe before it, and is read back as it was', () => {
  const names = ['=1+1', '+cmd', '-x', '@SUM(A1)', "'=quoted", "'tis Ware", '-5', '−', 'Ware', "-1+cmd|' /C calc'!A0", '+1+1', '-1.5e3', '+.5', '-1.2.3', "'-1+1", "'-5"];
  const pts = names.map((label, i) => controlPoint({ pixel: [i, i], geo: [-i - 0.5, -i], label }));
  const rows = pointsCsv(pts).trim().split('\n').slice(1).map((r) => r.split(','));
  assert.deepEqual(rows.map((r) => r[4]), ["'=1+1", "'+cmd", "'-x", "'@SUM(A1)", "''=quoted", "'tis Ware", '-5', '−', 'Ware', "'-1+cmd|' /C calc'!A0", "'+1+1", '-1.5e3', '+.5', "'-1.2.3", "''-1+1", "'-5"]);
  assert.equal(rows[0][2], '-0.5', 'a number is not touched');
  assert.deepEqual(readPointsCsv(pointsCsv(pts)).map((p) => p.label), names);
});
