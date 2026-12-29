// Georeference a map, the page's pure parts (src/georef/image.js), what it keeps (src/georef/store.js), and its
// place on the page (index.html, README.md). Every refusal or absence asserted here has a control beside it in
// the same test that succeeds or is present.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { TOOL_NAME, FIT_CHOICES } from '../src/engine/georef/author.js';
import { GEOREF_WORDS as W } from '../src/engine/words.js';
import { MAX_PIXELS, PREVIEW_MAX, ACCEPT, typeOf, sizeRefusal, previewSize, sha256Hex, outputNames, licenceFromForm, licenceOf, fitView, zoomAt, panBy, toImage, toView, onImage, exifOrientation, orientationWords } from '../src/georef/image.js';
import { showMatrix, inverse, storedSize } from '../src/georef/orientation.js';
import { FOLDER as KEPT_FOLDER, RELOADING, takeReloadFlag, forgetUnlessKept } from '../src/lib/georef-kept.js';
import { georefStore, aboutOf, workOf, FOLDER, MAX_POINTS } from '../src/georef/store.js';
import { fakeOpfs } from './opfs-fake.js';
import { toolName, named, NAME_MARK, NAME_TEXT_MARK } from '../scripts/vite-tool-name.mjs';
import { pageSource } from './page-source.js';

test('only PNG, JPEG, WebP and TIFF images are taken, by type or, for a file with no type, by its name', () => {
  assert.equal(ACCEPT, 'image/png,image/jpeg,image/webp,image/tiff,.tif,.tiff', 'a system that does not know a TIFF\'s type lists it by its ending');
  assert.equal(typeOf({ name: 'a.png', type: 'image/png' }), 'image/png');
  assert.equal(typeOf({ name: 'A.JPG', type: '' }), 'image/jpeg');
  assert.equal(typeOf({ name: 'a.webp', type: '' }), 'image/webp');
  assert.equal(typeOf({ name: 'a.tif', type: 'image/tiff' }), 'image/tiff');
  assert.equal(typeOf({ name: 'A.TIFF', type: '' }), 'image/tiff', 'a TIFF with no type, by its name');
  assert.equal(typeOf({ name: 'a.gif', type: 'image/gif' }), null, 'the control: another kind is still refused');
  assert.equal(typeOf({ name: 'a.png', type: 'text/plain' }), null, 'the type, when given, is believed over the name');
  assert.equal(typeOf({ name: 'notes.txt', type: '' }), null);
  assert.match(W.notImage('a.gif'), /a\.gif is not a PNG, JPEG, WebP or TIFF image/);
});

test('an image over about 100 megapixels is refused in plain words, with a size that would be taken; one at the limit is taken', () => {
  assert.equal(sizeRefusal(10000, 10000), null, 'exactly the limit');
  assert.equal(sizeRefusal(2000, 1500), null);
  const said = sizeRefusal(20000, 15000);
  assert.match(said, /20,000 by 15,000 pixels, about 300 megapixels, and the most this tool takes is about 100/);
  const [, w, h] = /for example ([\d,]+) by ([\d,]+) pixels/.exec(said).map((t) => Number(String(t).replace(/,/g, '')));
  assert.ok(w * h <= MAX_PIXELS && w * h > MAX_PIXELS * 0.9, `${w} by ${h}`);
  assert.equal(sizeRefusal(w, h), null, 'the size suggested is one that is taken');
  assert.ok(Math.abs(w / h - 20000 / 15000) < 0.01, 'and of the same shape');
  assert.ok(sizeRefusal(0, 10), 'no size at all is refused too');
});

test('the copy shown is at most 3,840 pixels on its long side; a smaller image is shown as it is', () => {
  assert.equal(PREVIEW_MAX, 3840);
  assert.deepEqual(previewSize(2000, 1500), { width: 2000, height: 1500, scale: 1 });
  assert.deepEqual(previewSize(3840, 100), { width: 3840, height: 100, scale: 1 });
  const p = previewSize(12000, 9000);
  assert.deepEqual([p.width, p.height], [3840, 2880]);
  assert.equal(p.scale, 0.32);
  assert.equal(previewSize(1000, 8000).height, 3840);
});

test('the fingerprint is the SHA-256 of the bytes, as Node gives it', async () => {
  const bytes = new Uint8Array(70000).map((_, i) => (i * 31) % 251);
  assert.equal(await sha256Hex(new Blob([bytes])), createHash('sha256').update(bytes).digest('hex'));
  assert.notEqual(await sha256Hex(new Blob([bytes.slice(1)])), await sha256Hex(new Blob([bytes])));
});

test('the files written are named from the image; the world file takes its own name and the ending its kind asks', () => {
  assert.deepEqual(outputNames('Saxton Herts.png'), { csv: 'Saxton Herts-control-points.csv', record: 'Saxton Herts-georeference.json', world: 'Saxton Herts.pgw', worldExtension: '.pgw', prj: 'Saxton Herts.prj', corners: 'Saxton Herts-corners.json',
    dataset: 'Saxton Herts-control-points.plato.json', lpf: 'Saxton Herts-control-points.lpf.geojson', tiles: 'Saxton Herts.pmtiles', aux: 'Saxton Herts.png.aux.xml', vrt: 'Saxton Herts.vrt', geotiff: 'Saxton Herts-georeferenced.tif' });
  assert.equal(outputNames('a.b.JPEG').aux, 'a.b.JPEG.aux.xml', 'the sidecar is the image\'s whole name and .aux.xml');
  assert.equal(outputNames('a.b.JPEG').world, 'a.b.jgw');
  assert.equal(outputNames('sheet.webp').world, 'sheet.wld');
  assert.equal(outputNames('').csv, 'map-control-points.csv');
});

test('the licence asked once: a name or address, a credit if any; nothing given is refused, and what is read back is checked the same way', () => {
  assert.deepEqual(licenceFromForm('  CC BY  4.0 ', ' British  Library '), { licence: 'CC BY 4.0', attribution: 'British Library' });
  assert.deepEqual(licenceFromForm(W.licence.publicDomainValue), { licence: 'Public domain' });
  assert.equal(licenceFromForm('  ', 'someone').error, W.licence.need);
  assert.equal(licenceFromForm('x'.repeat(301)).error, W.licence.long);
  assert.deepEqual(licenceOf({ licence: 'CC0', attribution: 7 }), { licence: 'CC0' });
  assert.equal(licenceOf({ licence: '' }), null);
  assert.equal(licenceOf('CC0'), null);
  assert.match(W.licence.line({ licence: 'CC BY 4.0', attribution: 'BL' }), /CC BY 4\.0, credit BL\./);
});

test('the view of the image: the whole image fits, zooming keeps the place under the pointer where it is, and a view position goes to the image and back', () => {
  const v = fitView(800, 600, 2000, 1500);
  assert.ok(Math.abs(v.s - 0.384) < 1e-9);
  const [l, t] = toView(v, 0, 0), [r, b] = toView(v, 2000, 1500);
  assert.ok(l >= 0 && t >= 0 && r <= 800 && b <= 600, 'the whole image is in the view');
  assert.ok(Math.abs(l - (800 - r)) < 1e-9 && Math.abs(t - (600 - b)) < 1e-9, 'centred');
  const before = toImage(v, 300, 200), z = zoomAt(v, 2.5, 300, 200), after = toImage(z, 300, 200);
  assert.ok(Math.abs(z.s - v.s * 2.5) < 1e-12);
  assert.ok(Math.hypot(after[0] - before[0], after[1] - before[1]) < 1e-9, 'the place under the pointer stays');
  assert.notDeepEqual(toImage(z, 0, 0), toImage(v, 0, 0), 'while another place moves');
  assert.equal(zoomAt(v, 1e9, 0, 0).s, 16); assert.equal(zoomAt(v, 1e-9, 0, 0).s, 0.02);
  const p = panBy(z, 30, -12);
  assert.deepEqual(toView(p, 10, 10).map((x, i) => x - toView(z, 10, 10)[i]).map((x) => Math.round(x * 1e9) / 1e9), [30, -12]);
  // Pixels are measured from the image's top left corner: its corner is 0, 0 and its far corner its size.
  assert.deepEqual(toImage(v, ...toView(v, 0, 0)), [0, 0]);
  assert.ok(onImage([0, 0], 2000, 1500) && onImage([2000, 1500], 2000, 1500));
  assert.ok(!onImage([-0.01, 5], 2000, 1500) && !onImage([5, 1500.01], 2000, 1500));
});

// ---- What is kept ------------------------------------------------------------------------------
const BYTES = new Uint8Array(5000).map((_, i) => (i * 7) % 256);
const image = () => new File([BYTES], 'sheet.png', { type: 'image/png' });
const ABOUT = { type: 'image/png', sha256: createHash('sha256').update(BYTES).digest('hex'), width: 2000, height: 1500 };
const POINTS = [{ pixel: [100, 100], geo: [-0.2, 51.5], origin: 'clicked' }, { pixel: [1900.5, 1400.25], geo: [0.1, 51.4], origin: 'clicked', label: 'Ware' }];
const WORK = { fit: 'polynomial', points: POINTS, licence: { licence: 'Public domain' }, opacity: 0.4 };

test('the image and its control points are kept and read back as they were; another image replaces them; forgetting leaves nothing', async () => {
  const fs = fakeOpfs(), store = georefStore({ root: fs.root, estimate: async () => ({ quota: 1e9, usage: 0 }) });
  assert.equal(await store.read(), null, 'nothing kept at first');
  assert.equal(await store.keepImage(image(), ABOUT, { now: new Date('2026-12-15T10:00:00Z') }), 'kept');
  assert.equal(await store.keepWork(ABOUT.sha256, WORK), 'kept');
  const got = await store.read();
  assert.deepEqual(got.about, { name: 'sheet.png', size: 5000, ...ABOUT, chosen: '2026-12-15T10:00:00.000Z' });
  assert.deepEqual(new Uint8Array(await got.file.arrayBuffer()), BYTES);
  assert.equal(got.file.name, 'sheet.png'); assert.equal(got.file.type, 'image/png');
  assert.deepEqual(got.work, WORK);
  // Read again by a store made afresh, as after a reload.
  assert.deepEqual((await georefStore({ root: fs.root }).read()).work.points, POINTS);
  // Work for an image that is not the one kept is not written.
  assert.equal(await store.keepWork('0'.repeat(64), { ...WORK, points: [] }), 'elsewhere');
  assert.equal((await store.read()).work.points.length, 2);
  // Another image: the first, and its points, are gone.
  const other = new File([BYTES.slice(10)], 'other.jpg', { type: 'image/jpeg' }), otherAbout = { ...ABOUT, type: 'image/jpeg', sha256: createHash('sha256').update(BYTES.slice(10)).digest('hex') };
  assert.equal(await store.keepImage(other, otherAbout), 'kept');
  const second = await store.read();
  assert.equal(second.about.name, 'other.jpg');
  assert.deepEqual(second.work, { fit: 'helmert', points: [], licence: null, opacity: 0.7 });
  await store.forget();
  assert.equal(await store.read(), null);
  assert.equal(fs.dirs.has(FOLDER), false);
});

// Two tabs are two stores over one folder.
const tabs = (n, fs = fakeOpfs()) => [fs, ...Array.from({ length: n }, () => georefStore({ root: fs.root, estimate: async () => ({ quota: 1e9, usage: 0 }) }))];
const other = () => new File([BYTES.slice(10)], 'other.png', { type: 'image/png' });
const OTHER = { ...ABOUT, sha256: createHash('sha256').update(BYTES.slice(10)).digest('hex') };

test('two tabs: a map with control points is never written over, or removed, by a tab that does not hold it, and that tab is told', async () => {
  const [fs, a, b] = tabs(2);
  assert.equal(await a.keepImage(image(), ABOUT), 'kept'); assert.equal(await a.keepWork(ABOUT.sha256, WORK), 'kept');
  // Another image in the other tab, which never saw the first: refused, and the first is as it was.
  assert.equal(await b.keepImage(other(), OTHER), 'elsewhere');
  assert.deepEqual(await b.other(), { name: 'sheet.png', points: 2 });
  assert.equal(await b.keepWork(OTHER.sha256, WORK), 'elsewhere');
  await b.forget(OTHER.sha256);
  assert.equal((await tabs(1, fs)[1].read()).work.points.length, 2, 'forgetting the map that is not kept does not take the one that is');
  // Replaced because the user said so: the first tab's next write is refused, and does not land in the other map's folder.
  assert.equal(await b.keepImage(other(), OTHER, { over: true }), 'kept'); assert.equal(await b.keepWork(OTHER.sha256, { ...WORK, points: [POINTS[0]] }), 'kept');
  assert.equal(await a.check(ABOUT.sha256), 'elsewhere'); assert.equal(await a.keepWork(ABOUT.sha256, WORK), 'elsewhere');
  const now = await tabs(1, fs)[1].read();
  assert.equal(now.about.name, 'other.png'); assert.equal(now.work.points.length, 1);
  // Forgotten in one tab: gone in the other, which can keep it again.
  await b.forget(OTHER.sha256);
  assert.equal(await a.keepWork(ABOUT.sha256, WORK), 'gone');
  assert.equal(await a.keepImage(image(), ABOUT, { over: true }), 'kept'); assert.equal(await a.keepWork(ABOUT.sha256, WORK), 'kept');
});

test('two tabs with the same map: points written by one are not written over by the older ones of the other, unless the user says so', async () => {
  const [fs, a] = tabs(1);
  await a.keepImage(image(), ABOUT); await a.keepWork(ABOUT.sha256, { ...WORK, points: [POINTS[0]] });
  const b = tabs(1, fs)[1]; await b.read();
  assert.equal(await b.keepWork(ABOUT.sha256, WORK), 'kept', 'the control: a tab that has read what is there may write it');
  assert.equal(await a.keepWork(ABOUT.sha256, { ...WORK, points: [POINTS[0]], opacity: 1 }), 'newer');
  assert.equal((await tabs(1, fs)[1].read()).work.points.length, 2);
  assert.equal(await a.keepWork(ABOUT.sha256, { ...WORK, points: [POINTS[1]] }, { over: true }), 'kept');
  assert.equal(await b.check(ABOUT.sha256), 'newer'); assert.equal(await b.keepWork(ABOUT.sha256, WORK), 'newer');
});

test('what was read and could not be used is left where it is, and an image chosen after does not take its place; a write that fails says so', async () => {
  const [fs, a] = tabs(1);
  await a.keepImage(image(), ABOUT); await a.keepWork(ABOUT.sha256, WORK);
  const b = tabs(1, fs)[1]; await b.read(); b.leave();
  assert.equal(await b.keepImage(other(), OTHER), 'elsewhere');
  assert.equal((await tabs(1, fs)[1].read()).work.points.length, 2);
  // No room for the points: the last ones written stay, and the answer is 'failed', not 'kept'.
  const c = tabs(1, { ...fs, root: async () => { const r = await fs.root(); return { ...r, getDirectoryHandle: async (...x) => { const d = await r.getDirectoryHandle(...x); return { ...d, getFileHandle: async (n, o) => { const h = await d.getFileHandle(n, o); return o?.create ? { ...h, createWritable: async () => { throw new Error('QuotaExceededError'); } } : h; } }; } }; } })[1];
  await c.read();
  assert.equal(await c.keepWork(ABOUT.sha256, { ...WORK, points: [] }), 'failed');
  assert.equal((await tabs(1, fs)[1].read()).work.points.length, 2);
});

test('a map is let go although something in its folder is held open (a browser then removes nothing of the folder), and when it cannot be let go that is said', async () => {
  // Tiles being made: their file is held, so the folder cannot be removed. The map goes all the same.
  let [fs, a, b] = tabs(2);
  await a.keepImage(image(), ABOUT); await a.keepWork(ABOUT.sha256, WORK);
  fs.dirs.get(FOLDER).set('tiles-0123456789abcdef.spool', BYTES); fs.dirs.get(FOLDER).set('tiles-fedcba9876543210.spool', BYTES); fs.locked.add('tiles-0123456789abcdef.spool');
  assert.equal(await a.forget(ABOUT.sha256), 'gone');
  assert.deepEqual([...fs.dirs.get(FOLDER).keys()], ['tiles-0123456789abcdef.spool'], 'what is held stays; all else goes');
  assert.equal(await tabs(1, fs)[1].read(), null, 'and the map does not come back');
  assert.equal(await b.keepImage(other(), OTHER), 'kept'); assert.equal(await b.keepWork(OTHER.sha256, WORK), 'kept');
  // Another tab still writing the map's own file: it cannot be removed, but is written empty.
  [fs, a] = tabs(1);
  await a.keepImage(image(), ABOUT); await a.keepWork(ABOUT.sha256, WORK); fs.held.add('work.json');
  assert.equal(await a.forget(ABOUT.sha256), 'gone'); assert.equal(await tabs(1, fs)[1].read(), null);
  // Neither: it is said, and the map is still there, points and all.
  [fs, a] = tabs(1);
  await a.keepImage(image(), ABOUT); await a.keepWork(ABOUT.sha256, WORK); fs.locked.add('work.json');
  assert.equal(await a.forget(ABOUT.sha256), 'failed'); assert.equal(await a.keepImage(other(), OTHER), 'failed');
  assert.equal((await tabs(1, fs)[1].read()).work.points.length, 2);
  // The page's own removal, as it starts, does the same.
  assert.equal(await forgetUnlessKept({ keeping: false, root: fs.root }), false);
  fs.locked.clear(); fs.dirs.get(FOLDER).set('x.spool', BYTES); fs.locked.add('x.spool');
  assert.equal(await forgetUnlessKept({ keeping: false, root: fs.root }), true); assert.equal(await tabs(1, fs)[1].read(), null);
});

test('a map kept in place of another tab\'s leaves the tiles and GeoTIFFs in the folder, which may not be saved to disk yet', async () => {
  const [fs, a, b] = tabs(2);
  await a.keepImage(image(), ABOUT); await a.keepWork(ABOUT.sha256, WORK); await b.keepImage(other(), OTHER, { over: true });
  fs.dirs.get(FOLDER).set('tiles-0123456789abcdef.pmtiles', BYTES);
  assert.equal(await a.keepImage(image(), ABOUT, { over: true }), 'kept');
  assert.deepEqual([...fs.dirs.get(FOLDER).keys()].sort(), ['about.json', 'image', 'tiles-0123456789abcdef.pmtiles']);
});

test('control points whose image or description is damaged are kept and given back, not removed; the same image chosen again takes them up, another does not', async () => {
  const cut = (fs) => fs.dirs.get(FOLDER).set('image', BYTES.slice(0, 100)), garble = (fs) => fs.dirs.get(FOLDER).set('about.json', new TextEncoder().encode('{"kept":'));
  for (const [what, damage, name] of [['the image cut short', cut, 'sheet.png'], ['the image gone', (fs) => fs.dirs.get(FOLDER).delete('image'), 'sheet.png'], ['the description unreadable', garble, null]]) {
    const [fs, a] = tabs(1);
    await a.keepImage(image(), ABOUT); await a.keepWork(ABOUT.sha256, WORK); damage(fs);
    const [, b, c] = tabs(2, fs), got = await b.read();
    assert.equal(got.file, null, what); assert.deepEqual(got.work.points, POINTS, what); assert.equal(got.about?.name ?? null, name, what); assert.equal(got.sha, ABOUT.sha256);
    assert.equal(await c.keepImage(other(), OTHER), 'elsewhere', what); assert.deepEqual(await c.other(), { name, points: 2 });
    assert.equal(await b.resume(other(), OTHER), null, 'another image does not take them');
    const back = await b.resume(image(), ABOUT);
    assert.equal(back.how, 'kept', what); assert.deepEqual(back.work, WORK, what);
    assert.equal(await b.keepWork(ABOUT.sha256, { ...WORK, points: [POINTS[0]] }), 'kept', what);
    assert.equal((await tabs(1, fs)[1].read()).work.points.length, 1, what);
  }
  // The same bytes read at another size: the points were placed on another grid.
  const [fs, a] = tabs(1); await a.keepImage(image(), ABOUT); await a.keepWork(ABOUT.sha256, WORK);
  assert.equal(await tabs(1, fs)[1].resume(image(), { ...ABOUT, width: 1500, height: 2000 }), null);
});

test('the points of a map that could not be opened are deleted only while they are what is there', async () => {
  const [fs, a, b, c] = tabs(3);
  await a.keepImage(image(), ABOUT); await a.keepWork(ABOUT.sha256, WORK);
  const old = await b.read(); b.leave();
  await c.read(); await c.keepWork(ABOUT.sha256, { ...WORK, points: [POINTS[0]] });
  assert.equal(await b.forget(old.sha, { rev: old.rev }), 'elsewhere', 'the same map, changed in another tab since');
  await c.keepImage(other(), OTHER); await c.keepWork(OTHER.sha256, WORK);
  assert.equal(await b.forget(old.sha, { rev: old.rev }), 'elsewhere', 'another map');
  const now = await b.read(); assert.equal(now.work.points.length, 2); b.leave();
  assert.equal(await b.forget(now.sha, { rev: now.rev }), 'gone', 'the control: what was read, still there, goes');
});

test('a lock another tab never lets go is given up, and the answer is that the map is not kept', async () => {
  const fs = fakeOpfs(), stuck = { request: (name, { signal }, fn) => new Promise((ok, no) => { if (!stuck.on) { ok(fn()); return; } signal.addEventListener('abort', () => no(signal.reason)); }) };
  const s = georefStore({ root: fs.root, estimate: async () => null, locks: stuck, wait: 20 });
  assert.equal(await s.keepImage(image(), ABOUT), 'kept'); stuck.on = true;
  assert.equal(await s.keepWork(ABOUT.sha256, WORK), 'failed'); assert.equal(await s.keepImage(image(), ABOUT), 'failed'); assert.equal(await s.forget(ABOUT.sha256), 'failed');
  await assert.rejects(s.read()); await s.settled(); stuck.on = false;
  assert.match(readFileSync(new URL('../src/georef/app.js', import.meta.url), 'utf8'), /await Promise\.race\(\[store\.settled\(\), new Promise\(\(r\) => \{ setTimeout\(r, LOCK_WAIT/, 'a reload for a permission does not wait for ever either');
  assert.equal(await s.keepWork(ABOUT.sha256, WORK), 'kept', 'and once it is let go, the next write is made');
});

test('an image the browser has not room for is not kept, and says so; one it has room for is', async () => {
  const fs = fakeOpfs();
  assert.equal(await georefStore({ root: fs.root, estimate: async () => ({ quota: 1e6, usage: 999000 }) }).keepImage(image(), ABOUT), 'short');
  assert.equal(fs.dirs.has(FOLDER), false);
  assert.equal(await georefStore({ root: fs.root, estimate: async () => ({ quota: 1e9, usage: 0 }) }).keepImage(image(), ABOUT), 'kept');
  assert.equal(fs.dirs.has(FOLDER), true);
});

test('what is read back is checked: a description or a point that is not one is not used, and a copy not whole is let go', async () => {
  const good = { kept: 1, name: 'sheet.png', size: 5000, ...ABOUT, chosen: '2026-12-15T10:00:00.000Z' };
  assert.ok(aboutOf(good));
  for (const [what, bad] of Object.entries({
    'a path for a name': { ...good, name: '../x.png' }, 'another kind of file': { ...good, type: 'text/html' }, 'no fingerprint': { ...good, sha256: 'abc' },
    'too many pixels': { ...good, width: 20000, height: 20000 }, 'a size that is not a number': { ...good, width: '2000' }, 'not ours': { ...good, kept: 2 }, 'no date': { ...good, chosen: 'yesterday' },
  })) assert.equal(aboutOf(bad), null, what);
  // The work: for this image, each point checked as a new one is.
  const about = aboutOf(good);
  const w = workOf({ kept: 1, sha256: ABOUT.sha256, fit: 'projective', opacity: 7, licence: { licence: '' },
    points: [POINTS[0], { pixel: [5000, 1], geo: [0, 0] }, { pixel: [1, 1], geo: [0, 95] }, 'x', { ...POINTS[1], origin: 'guessed', name: '<b>' }] }, about);
  assert.equal(w.fit, 'helmert', 'a fit not offered is not used'); assert.ok(Object.hasOwn(FIT_CHOICES, w.fit));
  assert.equal(w.opacity, 0.7); assert.equal(w.licence, null);
  assert.deepEqual(w.points, [POINTS[0], { ...POINTS[1], origin: 'entered', name: '<b>' }], 'points off the image or off the world are left out; the rest are kept, one whose origin is not one of ours as entered');
  assert.deepEqual(workOf({ kept: 1, sha256: '1'.repeat(64), points: POINTS }, about).points, [], 'work for another image is not this image\'s');
  assert.equal(workOf({ kept: 1, sha256: ABOUT.sha256, points: Array.from({ length: MAX_POINTS + 50 }, () => POINTS[0]) }, about).points.length, MAX_POINTS);
  // In the store: the image cut short after it was kept is let go, where the whole one was read.
  const fs = fakeOpfs(), store = georefStore({ root: fs.root, estimate: async () => null });
  await store.keepImage(image(), ABOUT);
  assert.ok(await store.read());
  fs.dirs.get(FOLDER).set('image', BYTES.slice(0, 100));
  assert.equal(await georefStore({ root: fs.root }).read(), null);
  assert.equal(fs.dirs.has(FOLDER), false, 'and removed');
});

// ---- The tool on the page ----------------------------------------------------------------------
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const walk = (dir) => readdirSync(new URL(`../${dir}`, import.meta.url)).flatMap((f) => {
  const p = `${dir}/${f}`; return statSync(new URL(`../${p}`, import.meta.url)).isDirectory() ? (f === 'vendor' ? [] : walk(p)) : /\.(js|css|html)$/.test(f) ? [p] : [];
});

test('the tool\'s name is written in one place: no source file but author.js spells it, and the page takes it from there', () => {
  const sources = [...walk('src'), 'index.html'];
  assert.ok(sources.length > 50 && sources.includes('src/georef/app.js') && sources.includes('src/app.js'));
  const spelt = sources.filter((p) => read(p).includes(TOOL_NAME));
  assert.deepEqual(spelt, ['src/engine/georef/author.js'], 'the control: the search finds the one place it is');
  const html = read('index.html');
  assert.equal((html.match(/<span data-georef-name><\/span>/g) || []).length, 2, 'its card and its heading');
  assert.equal(html.split(NAME_TEXT_MARK).length - 1, 1, 'and its card\'s More, as text');
  // Written into the page as it is built or served (scripts/vite-tool-name.mjs), read from author.js's own text.
  assert.equal(toolName(), TOOL_NAME);
  const built = named(html);
  assert.equal(built.split(`<span data-georef-name>${TOOL_NAME}</span>`).length - 1, 2);
  assert.ok(built.includes(`<span class="visually-hidden"> about ${TOOL_NAME}</span>`));
  assert.ok(!built.includes(NAME_MARK) && !built.includes(NAME_TEXT_MARK));
  assert.match(built, new RegExp(`<h2 id="georef-h" tabindex="-1"><span data-georef-name>${TOOL_NAME}</span></h2>`));
  assert.throws(() => toolName('export const OTHER = 1;'), /has no line/);
  assert.throws(() => named('<p>no mark</p>'), /has no <span data-georef-name>/);
  assert.match(read('vite.config.js'), /plugins: \[cspPlugin\(\), toolNamePlugin\(\), chronosPlugin\(\)\]/);
  // The page's own script does not import the engine's georeference module for the name: that would load it as the page starts.
  assert.doesNotMatch(pageSource(), /(^|\n)import[^;\n]*from '\.{1,2}\/engine\/georef\//);
});

test('the toolbox: the tool has its card, a link to #georef among "Identify and locate", its group counted, and its row in the README', () => {
  const html = read('index.html');
  const group = html.slice(html.lastIndexOf('<div class="tool-set"', html.indexOf('id="tg-locate"')), html.indexOf('</ul>\n    </div>', html.indexOf('id="tg-locate"')));
  const cards = [...group.matchAll(/<li class="tool"><a class="tool-link" href="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(cards, ['#tool=match', '#chora', '#georef']);
  assert.match(group, /^<div class="tool-set" data-cards="3">/);
  assert.match(html, /<section id="georef" class="georef" aria-labelledby="georef-h" hidden>/);
  assert.match(html, /<button type="button" id="georef-leave">Leave<\/button>/);
  assert.match(html, /<!-- plato:csp -->/);
  const readme = read('README.md');
  const row = readme.split('\n').find((l) => l.startsWith('<tr>') && l.includes(`<b>${TOOL_NAME}</b>`));
  assert.ok(row, `the README's table of tools has no row for ${TOOL_NAME}`);
  assert.match(row, /public\/icons\/locate-fixed\.svg/);
  assert.match(read('public/icons/locate-fixed.svg'), /Lucide .*locate-fixed.*ISC licence/);
});

test('the tool is loaded only when it is opened, makes no request of its own, and writes no title attribute', () => {
  const app = pageSource();
  assert.match(app, /import\('\.\.\/georef\/app\.js'\)/);
  assert.doesNotMatch(app, /(^|\n)import[^;\n]*from '\.{1,2}\/georef\//, 'no static import of the page module');
  assert.match(app, /(^|\n)import[^;\n]*from '\.{1,2}\/engine\/words\.js'/, 'the control: a static import is found by that search');
  for (const f of ['app.js', 'image.js', 'store.js']) {
    const src = read(`src/georef/${f}`);
    assert.deepEqual([...src.matchAll(/<[a-z][^>]*\stitle=/gi)].map((m) => m[0]), [], f);
    assert.doesNotMatch(src, /\bfetch\(|XMLHttpRequest|WebSocket|sendBeacon/, `${f} asks nothing of any site`);
  }
  // The dataset's check is made in a worker of the tool's own, started only when a dataset is saved: the worker, and
  // nothing else of the tool, asks for anything, and only this site, for PLATO's own files beside the page.
  const rules = read('src/georef/rules.js'), checker = read('src/georef/rules.worker.js');
  assert.doesNotMatch(rules, /\bfetch\(|XMLHttpRequest|WebSocket|sendBeacon|<[a-z][^>]*\stitle=/, 'rules.js asks nothing of any site');
  assert.match(rules, /new Worker\(new URL\('\.\/rules\.worker\.js', import\.meta\.url\), \{ type: 'module' \}\)/);
  assert.deepEqual([...checker.matchAll(/\bfetch\(([^)]*)\)/g)].map((m) => m[1]), ['new URL(f, base'], 'its one request is for a file under the base');
  assert.match(checker, /const base = new URL\('plato\/', data\.base\);/);
  assert.doesNotMatch(checker + rules, /https?:\/\/|XMLHttpRequest|WebSocket|sendBeacon/, 'no address of any other site');
  assert.doesNotMatch(read('src/georef/app.js'), /from '\.\.\/engine\/(pipeline|resources)\.js'|new Worker\(/, 'the engine is not loaded with the tool, and the page module starts no worker itself');
  assert.match(checker, /from '\.\.\/engine\/pipeline\.js'/, 'the control: it is loaded, later, by the checker');
  const page = read('src/georef/app.js');
  assert.match(page, /data-tip="\$\{esc\(W\.outTip\.csv\)\}"/, 'its tooltips are the site\'s own');
  assert.match(page, /createMap\(\$\('map'\)/); assert.match(page, /builtIn\(\)\.find\(\(b\) => b\.local\)/);
  assert.doesNotMatch(page + read('src/georef/basemap-choice.js'), /https?:\/\//, 'no address of any site is written in the tool\'s page: a background map\'s is Chora\'s to know (test/georef-basemap.test.js)');
  assert.match(read('src/chora/basemaps.js'), /\bfetch\(/, 'the control: the search finds a request where there is one');
});

// ---- A photograph that asks to be shown turned (EXIF orientation) ---------------------------------
/** The first bytes of a JPEG: SOI, an APP0, then an APP1 "Exif" whose first directory has `entries` ([tag, value] shorts), in either byte order. */
function jpegHead(entries, { little = true, before = [0xff, 0xe0, 0x00, 0x04, 0x4a, 0x46] } = {}) {
  const u16 = (v) => (little ? [v & 255, v >> 8] : [v >> 8, v & 255]), u32 = (v) => (little ? [v & 255, (v >> 8) & 255, 0, 0] : [0, 0, (v >> 8) & 255, v & 255]);
  const tiff = [...(little ? [0x49, 0x49] : [0x4d, 0x4d]), ...u16(42), ...u32(8), ...u16(entries.length),
    ...entries.flatMap(([tag, value]) => [...u16(tag), ...u16(3), ...u32(1), ...u16(value), 0, 0]), 0, 0, 0, 0];
  const app1 = [0x45, 0x78, 0x69, 0x66, 0, 0, ...tiff], len = app1.length + 2;
  return new Uint8Array([0xff, 0xd8, ...before, 0xff, 0xe1, len >> 8, len & 255, ...app1, 0xff, 0xda, 0, 2, 1, 2, 3]);
}
/** The TIFF block alone (a PNG's eXIf, a WebP's EXIF) with orientation n. */
function tiffBlock(n, little = true) {
  const u16 = (v) => (little ? [v & 255, v >> 8] : [v >> 8, v & 255]);
  return [...(little ? [0x49, 0x49] : [0x4d, 0x4d]), ...u16(42), ...(little ? [8, 0, 0, 0] : [0, 0, 0, 8]), ...u16(1), ...u16(0x0112), ...u16(3), ...(little ? [1, 0, 0, 0] : [0, 0, 0, 1]), ...u16(n), 0, 0, 0, 0, 0, 0];
}
const be32 = (v) => [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255], le32 = (v) => [v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255];
const text = (s) => [...s].map((c) => c.charCodeAt(0));
/** A PNG made of chunks [type, bytes]; the CRCs are not checked by the reader (nor needed here). */
const png = (chunks) => new Uint8Array([0x89, ...text('PNG'), 0x0d, 0x0a, 0x1a, 0x0a, ...chunks.flatMap(([t, d]) => [...be32(d.length), ...text(t), ...d, 0, 0, 0, 0])]);
/** A WebP made of chunks [fourcc, bytes], each padded to an even length. */
const webp = (chunks) => { const body = [...text('WEBP'), ...chunks.flatMap(([t, d]) => [...text(t), ...le32(d.length), ...d, ...(d.length & 1 ? [0] : [])])]; return new Uint8Array([...text('RIFF'), ...le32(body.length), ...body]); };
test('EXIF orientation is read from a JPEG, a PNG (eXIf) and a WebP (EXIF), in either byte order, wherever the block lies; a file that says none, is none of these, or is cut short or garbled gives none; and the words say how it asks to be shown', async () => {
  for (let n = 1; n <= 8; n++) {
    assert.equal(await exifOrientation(jpegHead([[0x010f, 7], [0x0112, n], [0x0128, 2]])), n, `JPEG little-endian, ${n}`);
    assert.equal(await exifOrientation(jpegHead([[0x0112, n]], { little: false })), n, `JPEG big-endian, ${n}`);
    assert.equal(await exifOrientation(png([['IHDR', new Array(13).fill(0)], ['eXIf', tiffBlock(n)], ['IDAT', [1, 2, 3]], ['IEND', []]])), n, `PNG before the picture, ${n}`);
    assert.equal(await exifOrientation(png([['IHDR', new Array(13).fill(0)], ['IDAT', new Array(5000).fill(7)], ['IDAT', [1]], ['eXIf', tiffBlock(n, false)], ['IEND', []]])), n, `PNG after the picture, big-endian, ${n}`);
    assert.equal(await exifOrientation(webp([['VP8X', new Array(10).fill(0)], ['VP8L', [1, 2, 3, 4, 5]], ['EXIF', tiffBlock(n)]])), n, `WebP after the picture (odd chunk before it), ${n}`);
    assert.equal(await exifOrientation(webp([['VP8X', new Array(10).fill(0)], ['EXIF', [...text('Exif\0\0'), ...tiffBlock(n, false)]], ['VP8L', [1, 2, 3, 4]]])), n, `WebP with the Exif header, ${n}`);
  }
  assert.equal(await exifOrientation(new Blob([jpegHead([[0x0112, 8]])])), 8, 'a Blob too');
  assert.equal(await exifOrientation(jpegHead([[0x0112, 6]], { before: [] })), 6, 'with no segment before the EXIF one');
  // As Chromium and Firefox do (measured): found after more than 256 KB of other segments; and a tag that is not one SHORT turns nothing.
  const filler = Array.from({ length: 5 }, () => [0xff, 0xe2, 0xfd, 0xea, ...new Array(65000).fill(1)]).flat(), near = [...jpegHead([[0x0112, 3]], { before: [] })];
  assert.equal(await exifOrientation(Uint8Array.from([...near.slice(0, 2), ...filler, ...near.slice(2)])), 3, 'a JPEG with 325 KB before its EXIF block');
  const long = jpegHead([[0x0112, 3]], { before: [] }), tag = long.findIndex((v, i) => v === 0x12 && long[i + 1] === 1);
  assert.equal(await exifOrientation(long), 3, 'the control'); long[tag + 2] = 4;
  assert.equal(await exifOrientation(long), null, 'the tag as a LONG: no browser follows it');
  assert.equal(await exifOrientation(jpegHead([[0x010f, 7], [0x0128, 2]])), null, 'EXIF data with no orientation in it');
  assert.equal(await exifOrientation(jpegHead([[0x0112, 9]])), null, 'a number that is no orientation');
  assert.equal(await exifOrientation(png([['IHDR', new Array(13).fill(0)], ['eXIf', tiffBlock(9)]])), null, 'PNG: a number that is no orientation');
  assert.equal(await exifOrientation(png([['IHDR', new Array(13).fill(0)], ['IDAT', [1]], ['IEND', []]])), null, 'a PNG with no EXIF');
  assert.equal(await exifOrientation(webp([['VP8L', [1, 2, 3, 4]]])), null, 'a WebP with no EXIF');
  assert.equal(await exifOrientation(new Uint8Array([0xff, 0xd8, 0xff, 0xda, 0, 2, 0xff, 0xe1, 0, 16])), null, 'nothing before the picture begins');
  assert.equal(await exifOrientation(new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0, 0, 0, 0, 0, 0, 0, 0])), null, 'a GIF');
  assert.equal(await exifOrientation(jpegHead([[0x0112, 6]]).slice(0, 30)), null, 'a JPEG cut short: not guessed');
  assert.equal(await exifOrientation(png([['IHDR', new Array(13).fill(0)], ['eXIf', tiffBlock(6)]]).slice(0, 40)), null, 'a PNG cut inside its block');
  assert.equal(await exifOrientation(webp([['VP8L', [1, 2]], ['EXIF', tiffBlock(6)]]).slice(0, 36)), null, 'a WebP cut inside its block');
  const lying = png([['IHDR', new Array(13).fill(0)]]); lying.set(be32(0xffffffff), 8);
  assert.equal(await exifOrientation(lying), null, 'a PNG chunk longer than the file');
  assert.equal(await exifOrientation(new Uint8Array(0)), null); assert.equal(await exifOrientation(null), null);
  assert.equal(await exifOrientation(Uint8Array.from({ length: 300 }, (_, i) => (i * 37 + 11) & 255)), null, 'garbage');
  // The words: none for "as stored" or nothing said; a quarter turn, a half turn and a flip each said as that.
  assert.equal(orientationWords(1), null); assert.equal(orientationWords(null), null);
  assert.equal(orientationWords(6), 'turned a quarter turn clockwise'); assert.equal(orientationWords(8), 'turned a quarter turn anticlockwise');
  assert.equal(orientationWords(3), 'turned upside down'); assert.equal(orientationWords(2), 'flipped left to right');
  for (let n = 2; n <= 8; n++) assert.ok(orientationWords(n), String(n));
  assert.match(W.turned(orientationWords(6)), /should be shown turned a quarter turn clockwise\. It is shown here as its pixels are stored, not turned or flipped, because that is the grid a GIS program reads/);
  assert.match(W.chooseSmall, /A photograph is used as its pixels are stored: a camera’s note to show it turned is not followed\./);
  // The page decodes through decodeStored (browsers turn a picture even when told 'none': measured), and shows a copy of the pixels as stored.
  const page = read('src/georef/app.js');
  assert.match(page, /decodeStored\(file, \{ tiff: tiffInWorker/);
  assert.doesNotMatch(page, /createImageBitmap\(file/, 'never decoded turned as the camera asks');
  assert.match(read('src/georef/tiler.worker.js'), /decodeStored\(file, \{ tiff: tiffToBitmap \}\)/);
  assert.doesNotMatch(read('src/georef/tiler.worker.js'), /createImageBitmap\(file/);
  assert.match(page, /if \(size\.scale !== 1 \|\| turned \|\| type === 'image\/tiff'\) \{/, 'a file that asks to be turned is shown from a copy of its pixels as stored');
  assert.match(read('src/styles.css'), /\.georef-stage img \{[^}]*image-orientation: none;/);
});
test('the matrices that turn a picture back are exact: for each of the 8 orientations, a pixel goes where the note says and the inverse returns it', () => {
  const w = 5, h = 3;
  // Each stored pixel (x, y) is shown at: 2 mirror, 3 half turn, 4 flipped over, 5 transposed, 6 quarter clockwise, 7 transverse, 8 quarter anticlockwise.
  const at = { 1: (x, y) => [x, y], 2: (x, y) => [w - 1 - x, y], 3: (x, y) => [w - 1 - x, h - 1 - y], 4: (x, y) => [x, h - 1 - y], 5: (x, y) => [y, x], 6: (x, y) => [h - 1 - y, x], 7: (x, y) => [h - 1 - y, w - 1 - x], 8: (x, y) => [y, w - 1 - x] };
  for (let n = 1; n <= 8; n++) {
    const [a, b, c, d, e, f] = showMatrix(n, w, h), inv = inverse(showMatrix(n, w, h));
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      // pixel centres: the matrix acts on the centre (x + 0.5, y + 0.5)
      const X = a * (x + 0.5) + c * (y + 0.5) + e, Y = b * (x + 0.5) + d * (y + 0.5) + f;
      assert.deepEqual([Math.floor(X), Math.floor(Y)], at[n](x, y), `orientation ${n}, pixel ${x},${y}`);
      const [p, q] = [inv[0] * X + inv[2] * Y + inv[4], inv[1] * X + inv[3] * Y + inv[5]];
      assert.ok(Math.abs(p - (x + 0.5)) < 1e-9 && Math.abs(q - (y + 0.5)) < 1e-9, `inverse, ${n}`);
    }
    const s = storedSize(n, n >= 5 ? h : w, n >= 5 ? w : h);
    assert.deepEqual(s, { width: w, height: h }, `stored size from the shown one, ${n}`);
  }
});

// ---- What is kept, when working data is not kept and the tool is never opened again -------------
test('as the page starts, the tool\'s kept map is let go unless working data is kept or this load follows the reload for a permission; and the page does it without loading the tool', async () => {
  assert.equal(KEPT_FOLDER, FOLDER, 'the folder the page lets go is the one the tool keeps its map in');
  const kept = async () => { const fs = fakeOpfs(); await georefStore({ root: fs.root, estimate: async () => null }).keepImage(image(), ABOUT); assert.ok(fs.dirs.has(FOLDER)); return fs; };
  // Working data not kept, an ordinary load: gone.
  let fs = await kept();
  assert.equal(await forgetUnlessKept({ keeping: false, reloaded: false, root: fs.root }), true);
  assert.equal(fs.dirs.has(FOLDER), false);
  // Kept between visits; and not kept, but this load is the reload a permission asked for: both left as they were (the same call, the same folder).
  for (const [keeping, reloaded] of [[true, false], [false, true], [true, true]]) {
    fs = await kept();
    assert.equal(await forgetUnlessKept({ keeping, reloaded, root: fs.root }), false, `${keeping} ${reloaded}`);
    assert.ok(fs.dirs.has(FOLDER) && fs.dirs.get(FOLDER).has('image'), `${keeping} ${reloaded}: still there`);
  }
  // Nothing there, or no private storage at all: no error.
  assert.equal(await forgetUnlessKept({ keeping: false, root: fakeOpfs().root }), true);
  assert.equal(await forgetUnlessKept({ keeping: false, root: async () => { throw new Error('no storage'); } }), true);
  // The flag is read once: the load after the reload is an ordinary one.
  const session = new Map(), storage = { getItem: (k) => session.get(k) ?? null, removeItem: (k) => session.delete(k) };
  assert.equal(takeReloadFlag(storage), false);
  session.set(RELOADING, '1');
  assert.equal(takeReloadFlag(storage), true); assert.equal(session.has(RELOADING), false); assert.equal(takeReloadFlag(storage), false);
  assert.equal(takeReloadFlag({ getItem() { throw new Error('refused'); } }), false);
  // The page: it does this as it starts, from a module that is not the tool's (so the tool is not loaded for it), and tells the tool what it found.
  const app = pageSource();
  assert.match(app, /import \{ takeReloadFlag as georefReloadFlag, forgetUnlessKept as georefForgetUnlessKept \} from '\.\.\/lib\/georef-kept\.js';/);
  assert.match(app, /const georefReloaded = georefReloadFlag\(\);\nconst georefForgotten = georefForgetUnlessKept\(\{ keeping: permissions\.keepWorkingData\(\), reloaded: georefReloaded \}\);/);
  assert.match(app, /reloaded: georefReloaded, forgotten: georefForgotten,/);
  assert.match(app, /if \(!georef && !georefLoading\) georefForgetUnlessKept\(\{ keeping: false \}\);/, 'and when the setting is turned off with the tool not opened');
  assert.doesNotMatch(read('src/lib/georef-kept.js'), /(^|\n)import\b/, 'the module the page loads for this imports nothing');
  assert.match(read('src/georef/store.js'), /(^|\n)import\b/, 'the control: an import is found by that search');
  const page = read('src/georef/app.js');
  assert.match(page, /const reloaded = typeof host\.reloaded === 'boolean' \? host\.reloaded : takeReloadFlag\(\);/);
  assert.match(page, /await Promise\.resolve\(host\.forgotten\)\.catch\(\(\) => \{\}\);/);
});

test('the tips do not say the .prj is enough: the world file gives the corners, and the projection (EPSG:3857) is to be told to the program', () => {
  assert.match(W.outTip.world, /give the image’s corners in Web Mercator/);
  assert.match(W.outTip.world, /It does not say which projection its numbers are in: tell the program it is EPSG:3857 \(QGIS asks; GDAL takes -a_srs EPSG:3857\)\./);
  assert.match(W.outTip.prj, /for the programs that read a \.prj beside an image\. Not all do \(GDAL does not, beside a PNG\)/);
  assert.doesNotMatch(W.outTip.world, /with its projection file/);
  assert.match(W.outTip.record, /fingerprint/, 'the control: the tips are read');
});

test('the figures said of a GeoTIFF are rounded for reading, never a float written out in full', () => {
  const G = W.geotiff;
  const north = G.where({ kind: 'warped', z: 12, geo: { origin: [-156543.03392804097, 6706633.611730803], pixel: [38.21851414258813, 38.21851414258813] } });
  assert.match(north, /each pixel is 38\.219 m square \(zoom 12/);
  assert.match(north, /x = -156543\.03, y = 6706633\.61;/);
  const flat = G.where({ kind: 'flat', geo: { matrix: [9.396926207859085, 3.4202014332566875, 0, -20000.000000000004, 3.4202014332566875, -9.396926207859085, 0, 6700000.000000001, 0, 0, 0, 0, 0, 0, 0, 1] } });
  assert.match(flat, /x = 9\.396926 px \+ 3\.420201 py \+ -20000; y = 3\.420201 px \+ -9\.396926 py \+ 6700000 /);
  for (const said of [north, flat]) {
    assert.doesNotMatch(said, /\d\.\d{7,}/, 'no figure with seven or more decimal places');
    assert.match(said, /the file holds them in full/, 'and it says that the file has the exact ones');
  }
  // The control: the figures given are of the kind that was shown in full before.
  assert.match(String(38.21851414258813), /\d\.\d{7,}/);
});

test('what speaks of needing a permission is apart from the notes, so that it can be put away once the permission is allowed', () => {
  assert.doesNotMatch(W.commons.note, /needs this permission/);
  assert.match(W.commons.noteNeeds, /^It needs this permission; allowing it reloads the page/);
  assert.doesNotMatch(W.whgNote, /needs this permission/);
  assert.match(W.whgNeeds, /^That needs this permission; allowing it reloads the page, and your map and its points are kept/);
  assert.match(W.whgNote, /World Historical Gazetteer/, 'the control: the note still says what the permission is for');
  // Both are shown only while the "Needs permission" line beside them is: the stylesheet ties each to its line.
  const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8');
  assert.match(css, /#georef-choose:has\(\.georef-whg\[hidden\]\) \.georef-whg-needs, #georef-commons-form:has\(#georef-commons-permission\[hidden\]\) \.georef-commons-needs \{ display: none; \}/);
});

test('the question asked before a map with control points is replaced names both images and how many points would go', () => {
  const one = W.replace.ask('new.png', 'old.jpg', 1), many = W.replace.ask('new.png', 'old.jpg', 8);
  assert.match(one, /^Use new\.png in place of old\.jpg\? old\.jpg has 1 control point, and it would be removed with it/);
  assert.match(many, /old\.jpg has 8 control points, and they would be removed with it/);
  assert.match(W.replace.kept('old.jpg'), /old\.jpg is kept, with its control points/);
  assert.ok(W.replace.csv && W.replace.keep && W.replace.go);
});
