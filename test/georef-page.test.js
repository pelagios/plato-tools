// Georeference a map, the page's pure parts (src/georef/image.js), what it keeps (src/georef/store.js), and its
// place on the page (index.html, README.md). Every refusal or absence asserted here has a control beside it in
// the same test that succeeds or is present.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { TOOL_NAME, FIT_CHOICES } from '../src/engine/georef/author.js';
import { GEOREF_WORDS as W } from '../src/engine/words.js';
import { MAX_PIXELS, PREVIEW_MAX, ACCEPT, typeOf, sizeRefusal, previewSize, sha256Hex, outputNames, licenceFromForm, licenceOf, fitView, zoomAt, panBy, toImage, toView, onImage } from '../src/georef/image.js';
import { georefStore, aboutOf, workOf, FOLDER, MAX_POINTS } from '../src/georef/store.js';
import { fakeOpfs } from './opfs-fake.js';
import { toolName, named, NAME_MARK, NAME_TEXT_MARK } from '../scripts/vite-tool-name.mjs';

test('only PNG, JPEG and WebP images are taken, by type or, for a file with no type, by its name', () => {
  assert.equal(ACCEPT, 'image/png,image/jpeg,image/webp');
  assert.equal(typeOf({ name: 'a.png', type: 'image/png' }), 'image/png');
  assert.equal(typeOf({ name: 'A.JPG', type: '' }), 'image/jpeg');
  assert.equal(typeOf({ name: 'a.webp', type: '' }), 'image/webp');
  assert.equal(typeOf({ name: 'a.tif', type: 'image/tiff' }), null);
  assert.equal(typeOf({ name: 'a.png', type: 'text/plain' }), null, 'the type, when given, is believed over the name');
  assert.equal(typeOf({ name: 'notes.txt', type: '' }), null);
  assert.match(W.notImage('a.tif'), /a\.tif is not a PNG, JPEG or WebP image/);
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
    dataset: 'Saxton Herts-control-points.plato.json', lpf: 'Saxton Herts-control-points.lpf.geojson' });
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
  assert.equal(await store.keepImage(image(), ABOUT, new Date('2026-12-15T10:00:00Z')), 'kept');
  assert.equal(await store.keepWork(ABOUT.sha256, WORK), true);
  const got = await store.read();
  assert.deepEqual(got.about, { name: 'sheet.png', size: 5000, ...ABOUT, chosen: '2026-12-15T10:00:00.000Z' });
  assert.deepEqual(new Uint8Array(await got.file.arrayBuffer()), BYTES);
  assert.equal(got.file.name, 'sheet.png'); assert.equal(got.file.type, 'image/png');
  assert.deepEqual(got.work, WORK);
  // Read again by a store made afresh, as after a reload.
  assert.deepEqual((await georefStore({ root: fs.root }).read()).work.points, POINTS);
  // Work for an image that is not the one kept is not written.
  assert.equal(await store.keepWork('0'.repeat(64), { ...WORK, points: [] }), false);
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
  const w = workOf({ kept: 1, sha256: ABOUT.sha256, fit: 'thinPlateSpline', opacity: 7, licence: { licence: '' },
    points: [POINTS[0], { pixel: [5000, 1], geo: [0, 0] }, { pixel: [1, 1], geo: [0, 95] }, 'x', { ...POINTS[1], origin: 'guessed', name: '<b>' }] }, about);
  assert.equal(w.fit, 'helmert', 'a fit not offered is not used'); assert.ok(Object.hasOwn(FIT_CHOICES, w.fit));
  assert.equal(w.opacity, 0.7); assert.equal(w.licence, null);
  assert.deepEqual(w.points, [POINTS[0], { ...POINTS[1], origin: 'clicked', name: '<b>' }], 'points off the image or off the world are left out; the rest are kept');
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
  assert.match(read('vite.config.js'), /plugins: \[cspPlugin\(\), toolNamePlugin\(\)\]/);
  // The page's own script does not import the engine's georeference module for the name: that would load it as the page starts.
  assert.doesNotMatch(read('src/app.js'), /(^|\n)import[^;\n]*from '\.\/engine\/georef\//);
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
  const app = read('src/app.js');
  assert.match(app, /import\('\.\/georef\/app\.js'\)/);
  assert.doesNotMatch(app, /(^|\n)import[^;\n]*from '\.\/georef\//, 'no static import of the page module');
  assert.match(app, /(^|\n)import[^;\n]*from '\.\/engine\/words\.js'/, 'the control: a static import is found by that search');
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
  assert.match(read('src/chora/basemaps.js'), /\bfetch\(/, 'the control: the search finds a request where there is one');
});
