// Reading a name from a box drawn on the map image: the parts that need no browser (src/engine/georef/read-box.js). The model itself
// and the box on the page are checked in the browser (e2e/app_test.py, georef_read_checks).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { READ_SYMBOLS, READ_HEIGHT, READ_MIN_WIDTH, READ_MAX_WIDTH, cutOf, drawSize, tensorOf, spell, joinLines, editDistance } from '../src/engine/georef/read-box.js';
import { READ_CHARS } from '../src/engine/georef/read-chars.js';
import { GEOREF_WORDS as W } from '../src/engine/words.js';

test('the model\'s symbols: nothing, the 836 characters, a space (838, as its answers have), long s included', () => {
  assert.equal([...READ_CHARS].length, 836); assert.equal(READ_SYMBOLS.length, 838);
  assert.equal(READ_SYMBOLS[0], ''); assert.equal(READ_SYMBOLS[837], ' '); assert.equal(READ_SYMBOLS[1], '0');
  assert.ok(READ_CHARS.includes('ſ')); assert.ok(READ_CHARS.includes('A') && READ_CHARS.includes('z'));
});

test('a box is cut with a tenth of its height all round, kept on the image, and drawn 48 high', () => {
  assert.deepEqual(cutOf({ x: 100, y: 200, w: 160, h: 50 }, 1000, 800), { x: 95, y: 195, w: 170, h: 60 });
  assert.deepEqual(cutOf({ x: 0, y: 0, w: 160, h: 50 }, 1000, 800), { x: 0, y: 0, w: 165, h: 55 });            // at the corner: kept on the image
  assert.deepEqual(cutOf({ x: 900, y: 760, w: 300, h: 80 }, 1000, 800), { x: 892, y: 752, w: 108, h: 48 });
  assert.equal(cutOf({ x: 2000, y: 100, w: 50, h: 20 }, 1000, 800), null);                                      // none of it on the image
  assert.deepEqual(drawSize(170, 60), { width: 136, height: 48 });
  assert.equal(drawSize(10, 100).width, 16); assert.equal(drawSize(100000, 10).width, READ_MAX_WIDTH);
});

test('the picture is given to the model blue, green, red, each (v / 255 - 0.5) / 0.5, 48 high and at least 320 across, the rest blank', () => {
  const w = 4, px = new Uint8ClampedArray(w * READ_HEIGHT * 4);
  for (let i = 0; i < w * READ_HEIGHT; i++) px.set([255, 0, 128, 255], i * 4);              // red 255, green 0, blue 128
  const t = tensorOf(px, w), plane = READ_HEIGHT * READ_MIN_WIDTH;
  assert.equal(t.padded, READ_MIN_WIDTH); assert.equal(t.data.length, 3 * plane);
  assert.ok(Math.abs(t.data[0] - (128 / 255 - 0.5) / 0.5) < 1e-6, 'the first plane is blue');
  assert.equal(t.data[plane], -1, 'the second is green (0 -> -1)'); assert.equal(t.data[2 * plane], 1, 'the third is red (255 -> 1)');
  assert.equal(t.data[w], 0, 'beyond the picture it is blank'); assert.equal(t.data[plane - 1], 0);
  assert.equal(tensorOf(new Uint8ClampedArray(400 * READ_HEIGHT * 4), 400).padded, 400, 'a longer line is not cut');
});

test('the letters are those the best scores spell: repeats run together, "nothing" between them keeps a double letter, a space is a symbol', () => {
  const sym = READ_SYMBOLS.length, ix = (c) => READ_SYMBOLS.indexOf(c);
  const answer = (cs) => { const a = new Float32Array(cs.length * sym); cs.forEach((c, t) => { a[t * sym + (c === '' ? 0 : ix(c))] = 1; }); return a; };
  const steps = ['', 'S', 'S', '', 'h', 'e', 'e', '', 'e', 'p', '', ' ', 'c', 'o', '', 'o', 't', ''];
  assert.equal(spell(answer(steps), steps.length).text, 'Sheep coot');
  assert.equal(spell(answer(['', '', '']), 3).text, '');
  assert.equal(spell(answer([' ', 'a', ' ']), 3).text, 'a', 'spaces at either end go');
  assert.equal(joinLines(['Abbots', ' Barton ', '', null]), 'Abbots Barton');
});

test('how far a reading is from a name: single-letter changes, capitals ignored', () => {
  assert.equal(editDistance('Winchester', 'winchester'), 0); assert.equal(editDistance('Wiches', 'Winchester'), 4);
  assert.equal(editDistance('Matingley', 'Mattingley'), 1); assert.equal(editDistance('', 'abc'), 3);
});

test('the model asked of this site is the one committed: its sha256 file says so, and its words say a reading is a guess', () => {
  const sha = readFileSync(new URL('../public/reading/inference.onnx.sha256', import.meta.url), 'utf8').split(/\s+/)[0];
  assert.match(sha, /^[0-9a-f]{64}$/);
  const worker = readFileSync(new URL('../src/georef/read.js', import.meta.url), 'utf8');
  assert.ok(worker.includes(sha), 'the page-side file names the same sha256'); assert.ok(worker.includes('8041927'));
  const fetcher = readFileSync(new URL('../scripts/fetch-reading-model.mjs', import.meta.url), 'utf8');
  assert.ok(fetcher.includes('map-reading-v2'));
  try { assert.equal(createHash('sha256').update(readFileSync(new URL('../public/reading/inference.onnx', import.meta.url))).digest('hex'), sha); } catch (e) { if (e.code !== 'ENOENT') throw e; }   // (when the build has put it there, it is the committed one)
  const R = W.boxRead;
  assert.match(R.hint, /a guess/); assert.match(R.hint, /Saxton/); assert.match(R.hint, /stays on your computer/);
  assert.match(R.done('Ware', true), /It is a guess/); assert.match(R.done('Ware', false), /left as they are/);
  assert.equal(R.go(1), 'Read this box'); assert.equal(R.go(2), 'Read these lines');
  for (const k of ['missing', 'wrong', 'fetch']) assert.ok(R.problem[k].length > 20);
});

import { lineBoxOf, frameOf, levelMatrix, nearestOnBox, LINE_MIN } from '../src/engine/georef/read-box.js';
test('a box marked by underlining: the left end is first whichever was clicked first, the height is at right angles to the line, and a short line or a top below the line is refused', () => {
  const b = lineBoxOf([200, 100], [100, 100], [150, 60]);
  assert.deepEqual(b, { kind: 'line', p0: [100, 100], p1: [200, 100], h: 40 });
  assert.equal(lineBoxOf([100, 100], [100 + LINE_MIN - 1, 100], [100, 50]).problem, 'short');
  assert.equal(lineBoxOf([100, 100], [200, 100], [150, 130]).problem, 'below');
  const t = lineBoxOf([100, 100], [200, 130], [120, 60]);      // up the slope: the height is measured at right angles to the line, not straight up the page
  const l = Math.hypot(100, 30), vx = 30 / l, vy = -100 / l;
  assert.ok(Math.abs(t.h - ((120 - 100) * vx + (60 - 100) * vy)) < 1e-9);
});
test('the levelled picture: the underline lies along the bottom, left to right, and the top of the box along the top, whatever the slope', () => {
  for (const [a, c] of [[[100, 100], [200, 100]], [[100, 100], [200, 130]], [[300, 400], [180, 330]]]) {
    const b = lineBoxOf(a, c, [(a[0] + c[0]) / 2 + (c[1] - a[1]) * 0.3, (a[1] + c[1]) / 2 - (c[0] - a[0]) * 0.3]);
    if (b.problem) continue;
    const f = frameOf(b), width = 400, M = levelMatrix(b, f, width), k = width / f.width, ap = (x, y) => [M[0] * x + M[2] * y + M[4], M[1] * x + M[3] * y + M[5]];
    const [x0, y0] = ap(...b.p0), [x1, y1] = ap(...b.p1);
    assert.ok(Math.abs(y0 - y1) < 1e-6 && x1 > x0, 'the underline is level');
    assert.ok(Math.abs(y0 - k * (f.h + f.m)) < 1e-6 && Math.abs(x0 - k * f.m) < 1e-6, 'it lies along the bottom, a margin in');
    assert.ok(Math.abs((x1 - x0) - k * f.l) < 1e-6, 'its length is kept (no shear)');
    const top = ap(b.p0[0] + f.v[0] * b.h, b.p0[1] + f.v[1] * b.h);
    assert.ok(Math.abs(top[0] - x0) < 1e-6 && Math.abs(top[1] - k * f.m) < 1e-6, 'the top is a margin from the top of the picture');
  }
});
test('the line that links the point to the box ends at its nearest edge, and at the point itself when the point is in the box', () => {
  const b = lineBoxOf([100, 100], [200, 100], [150, 60]);
  assert.deepEqual(nearestOnBox(b, [150, 200]).map(Math.round), [150, 100]);
  assert.deepEqual(nearestOnBox(b, [150, 80]), [150, 80]);
  assert.deepEqual(nearestOnBox({ kind: 'box', x: 10, y: 10, w: 20, h: 10 }, [0, 15]), [10, 15]);
});
