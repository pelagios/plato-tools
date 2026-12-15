// The background map of the map-image tool's world map: the pure part of its choice (src/georef/basemap-choice.js),
// with Chora's basemaps and the permissions as they are (src/chora/basemaps.js, src/lib/permissions.js), and the
// words the page says (GEOREF_WORDS.basemap). Every refusal or absence asserted here has a control beside it in the
// same test that is allowed or present.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fallbackOf, detailZoom, showZoom, creditOf, aboveBasemap, VILLAGE_ZOOM } from '../src/georef/basemap-choice.js';
import * as basemaps from '../src/chora/basemaps.js';
import * as permissions from '../src/lib/permissions.js';
import { policyFor } from '../src/lib/permissions-core.js';
import { GEOREF_WORDS as W } from '../src/engine/words.js';
import { TOOL_NAME } from '../src/engine/georef/author.js';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const by = () => Object.fromEntries(basemaps.all().map((b) => [b.id, b]));
class Store { constructor() { this.m = new Map(); } getItem(k) { return this.m.has(k) ? this.m.get(k) : null; } setItem(k, v) { this.m.set(k, String(v)); } removeItem(k) { this.m.delete(k); } }
/** This browser, with these grants kept, these sites in the page's policy (as written at load), and this basemap chosen last. */
function browser({ grants = {}, policy = [], chosen = null, pasted = null } = {}) {
  globalThis.localStorage = new Store(); globalThis.sessionStorage = new Store();
  globalThis.__platoCsp = { policy: policyFor(policy), origins: policy };
  permissions.resetForTests();
  localStorage.setItem('plato-tools.permissions', JSON.stringify({ version: 1, grants }));
  if (pasted) localStorage.setItem('chora-basemaps', JSON.stringify(pasted));
  if (chosen) localStorage.setItem('chora-basemap', JSON.stringify(chosen));
}
/** What the page works out: the basemap to show at load, and why the one wanted is not it (as src/georef/app.js, renderBasemaps). */
function atLoad({ chosenHere = null, enforced = true } = {}) {
  const want = basemaps.wanted(), shown = basemaps.current({ chosen: chosenHere });
  return { shown: shown.id, why: fallbackOf(want, shown.id, { permitted: basemaps.permitted(want), refused: basemaps.refused(want), automatic: basemaps.automatic(want), enforced, chosenHere: basemaps.sameBasemap(want, chosenHere) }) };
}
const OFM = 'https://tiles.openfreemap.org', OSM = 'https://tile.openstreetmap.org';

test('with nothing chosen the world map is on Natural Earth, from this site, which needs no permission and has no fallback to explain', () => {
  browser();
  assert.deepEqual(atLoad(), { shown: 'natural-earth', why: null });
  assert.deepEqual(basemaps.subjectsOf(by()['natural-earth']), []);
  assert.equal(basemaps.permitted(by()['natural-earth']), true);
  // The control: one from another site does need a permission.
  assert.deepEqual(basemaps.subjectsOf(by()['ofm-liberty']), [['basemap', 'openfreemap']]);
});

test('OpenFreeMap chosen: Natural Earth with "permission" until its site is allowed AND in this load\'s policy; then it is the one shown', () => {
  browser({ chosen: 'ofm-liberty' });
  assert.deepEqual(atLoad(), { shown: 'natural-earth', why: 'permission' }, 'not allowed');
  browser({ chosen: 'ofm-liberty', grants: { 'basemap:openfreemap': { state: 'allowed' } } });
  assert.deepEqual(atLoad(), { shown: 'natural-earth', why: 'permission' }, 'allowed, but the page was loaded before: not in its policy until the reload');
  browser({ chosen: 'ofm-liberty', grants: { 'basemap:openfreemap': { state: 'allowed' } }, policy: [OFM] });
  assert.deepEqual(atLoad(), { shown: 'ofm-liberty', why: null }, 'allowed and reloaded');
  // Another provider's permission is not this one's.
  browser({ chosen: 'ofm-liberty', grants: { 'basemap:osm': { state: 'allowed' } }, policy: [OSM] });
  assert.deepEqual(atLoad(), { shown: 'natural-earth', why: 'permission' });
  browser({ chosen: 'osm', grants: { 'basemap:osm': { state: 'allowed' } }, policy: [OSM] });
  assert.deepEqual(atLoad(), { shown: 'osm', why: null }, 'the control: OpenStreetMap, whose permission that is');
});

test('each other reason the one chosen is not shown is told apart: Never, not set up, no protection, a pasted one not yet clicked', () => {
  browser({ chosen: 'osm', grants: { 'basemap:osm': { state: 'never' } } });
  assert.deepEqual(atLoad(), { shown: 'natural-earth', why: 'never' });
  // CARTO with no key (none is given to the tests) is listed, disabled, and never shown.
  browser({ chosen: 'carto-positron', grants: { 'basemap:carto': { state: 'allowed' } }, policy: basemaps.originsOf(by()['carto-positron']) });
  assert.ok(by()['carto-positron'].disabled, 'no key here');
  assert.deepEqual(atLoad(), { shown: 'natural-earth', why: 'disabled' });
  // Allowed and in the policy, but the page's protection was not shown to be enforced: the page shows Natural Earth (app.js, useBasemap).
  browser({ chosen: 'osm', grants: { 'basemap:osm': { state: 'allowed' } }, policy: [OSM] });
  assert.equal(fallbackOf(basemaps.wanted(), 'natural-earth', { permitted: true, refused: false, automatic: true, enforced: false }), 'unprotected');
  assert.equal(fallbackOf(basemaps.wanted(), 'natural-earth', { permitted: true, refused: false, automatic: true, enforced: true }), null, 'the control: enforced, nothing to explain (it is loading)');
  // A pasted one, allowed and in the policy: not at load, only once chosen by a click in this load.
  const MINE = 'https://tiles.example.org', mine = basemaps.fromPaste(`${MINE}/{z}/{x}/{y}.png`);
  browser({ chosen: mine.id, pasted: [mine], grants: { [`basemap:${MINE}`]: { state: 'allowed', added: true } }, policy: [MINE] });
  assert.deepEqual(atLoad(), { shown: 'natural-earth', why: 'click' });
  assert.deepEqual(atLoad({ chosenHere: mine }), { shown: mine.id, why: null }, 'chosen here');
  assert.equal(fallbackOf(null, 'natural-earth', {}), null, 'nothing wanted');
  assert.equal(fallbackOf(by()['natural-earth'], 'osm', {}), null, 'Natural Earth wanted is never a fallback');
});

test('how far in a style\'s own detail goes is read from its tiled sources; a style of GeoJSON files says nothing', () => {
  assert.equal(detailZoom([{ type: 'vector', maxzoom: 14 }, { type: 'raster', maxzoom: 12 }, { type: 'geojson', maxzoom: 18 }]), 14);
  assert.equal(detailZoom([{ type: 'raster', maxzoom: 19 }]), 19);
  assert.equal(detailZoom([{ type: 'geojson', maxzoom: 10 }]), null, 'Natural Earth: its maxzoom is only how finely the browser cuts it up');
  assert.equal(detailZoom([{ type: 'vector' }, null]), null, 'not read yet');
  assert.equal(detailZoom([]), null); assert.equal(detailZoom(undefined), null);
  assert.equal(VILLAGE_ZOOM, 12);
  assert.equal(showZoom(14), 12); assert.equal(showZoom(12), 12);
  assert.equal(showZoom(11), 10, 'the ancient-world tiles stop at 11'); assert.equal(showZoom(null), 10);
  // Each raster basemap's own maxzoom, as its entry records it, reaches the style the map is given.
  for (const b of basemaps.builtIn().filter((x) => x.kind === 'raster')) {
    assert.ok(Number.isFinite(b.maxzoom), b.id);
  }
});

test('the style a raster basemap is given carries its own maxzoom and its attribution, with the licence where its provider states one', async () => {
  for (const b of basemaps.builtIn().filter((x) => x.kind === 'raster')) {
    const style = await basemaps.styleFor(b), src = style.sources.basemap;
    assert.equal(detailZoom(Object.values(style.sources)), b.maxzoom, b.id);
    assert.equal(src.attribution, b.attribution, b.id);
    assert.ok(src.attribution.length > 10, `${b.id} has an attribution`);
  }
  const all = by();
  assert.match(all.cawm.attribution, /CC BY 4\.0/); assert.match(all.dare.attribution, /CC BY-SA 3\.0/); assert.match(all.osm.attribution, /OpenStreetMap<\/a> contributors/);
  assert.equal(showZoom(all.osm.maxzoom), VILLAGE_ZOOM, 'OpenStreetMap reaches village scale');
  assert.equal(showZoom(all.cawm.maxzoom), 10); assert.equal(showZoom(all.dare.maxzoom), 10);
});

test('what is owed for each background map is said from its own entry: credit, licence, its data\'s, or that none is known', () => {
  const all = by();
  assert.deepEqual(creditOf(all['natural-earth']), { credit: 'Natural Earth (public domain), https://www.naturalearthdata.com', licence: 'https://creativecommons.org/publicdomain/mark/1.0/', data: null, terms: null, known: true });
  const ofm = creditOf(all['ofm-liberty']);
  assert.equal(ofm.credit, '© OpenMapTiles © OpenStreetMap contributors'); assert.equal(ofm.licence, 'https://creativecommons.org/licenses/by/4.0/');
  assert.deepEqual(ofm.data, { credit: '© OpenStreetMap contributors', licence: 'https://opendatacommons.org/licenses/odbl/1-0/' });
  assert.equal(creditOf(all.osm).licence, 'https://creativecommons.org/licenses/by-sa/2.0/');
  assert.equal(creditOf(all.dare).licence, 'https://creativecommons.org/licenses/by-sa/3.0/');
  assert.equal(creditOf(all.cawm).licence, 'https://creativecommons.org/licenses/by/4.0/');
  const carto = creditOf(all['carto-positron']);
  assert.equal(carto.licence, null); assert.match(carto.terms, /CARTO's own commercial terms/); assert.equal(carto.known, true);
  const mine = creditOf(basemaps.fromPaste('https://tiles.example.org/style.json'));
  assert.deepEqual(mine, { credit: null, licence: null, data: null, terms: null, known: false });
  // Every built-in one has something said of it: a licence, or why there is none.
  for (const b of basemaps.builtIn()) assert.ok(creditOf(b).known, b.id);
  // In words.
  assert.match(W.basemap.credit(ofm), /^Credit: © OpenMapTiles © OpenStreetMap contributors; licence https:\/\/creativecommons\.org\/licenses\/by\/4\.0\/; its data, © OpenStreetMap contributors, https:\/\/opendatacommons\.org\/licenses\/odbl\/1-0\/\. The credit its provider asks is also on the map itself/);
  assert.match(W.basemap.credit(carto), /^CARTO's basemaps are under CARTO's own commercial terms/);
  assert.match(W.basemap.credit(mine), /^This tool does not know the licence of a background map you pasted/);
  assert.doesNotMatch(W.basemap.credit(ofm), /does not know/, 'the control');
});

test('the image\'s layer is above the background map when every layer its style came with is below it, whatever they are called', () => {
  assert.equal(aboveBasemap(['background', 'water', 'place_label', 'chora-overview-points', 'georef-image'], ['background', 'water', 'place_label'], 'georef-image'), true);
  assert.equal(aboveBasemap(['basemap', 'georef-image', 'td-point'], ['basemap'], 'georef-image'), true, 'layers above it that are not the style\'s do not matter');
  assert.equal(aboveBasemap(['background', 'georef-image', 'place_label'], ['background', 'place_label'], 'georef-image'), false, 'a label of the style above it');
  assert.equal(aboveBasemap(['background'], ['background'], 'georef-image'), false, 'not there at all');
  assert.equal(aboveBasemap(['georef-image'], [], 'georef-image'), true);
});

test('the words say which background map, where its detail comes from, and the allow step when the one chosen is not yet allowed', () => {
  const B = W.basemap;
  assert.equal(B.on('OpenFreeMap Liberty'), 'Background map: OpenFreeMap Liberty.');
  assert.match(B.own, /Natural Earth’s, kept on this site/); assert.match(B.own, /Nothing is asked of any other site/); assert.match(B.own, /too coarse to find a village/);
  assert.match(B.from('tiles.openfreemap.org'), /comes from tiles\.openfreemap\.org, which is asked for the part of the world you look at.*Your map image is never sent/);
  assert.match(B.detail(14, true), /as far as zoom 14, enough to tell a village/); assert.match(B.detail(11, false), /zoom 11, which is not enough/);
  const said = B.fallback.permission('OpenFreeMap Liberty');
  assert.match(said, /not yet allowed, so the world map is on Natural Earth, from this site, and nothing has been asked of OpenFreeMap Liberty’s site/);
  assert.match(said, /allow it on the line below; the page then reloads, and your map image and its points are kept/);
  for (const k of ['permission', 'never', 'unprotected', 'click']) assert.match(B.fallback[k]('X'), /Natural Earth, from this site/, k);
  assert.match(B.fallback.disabled('CARTO Positron', 'not set up on this site: it needs a key from CARTO'), /CARTO Positron is chosen, but it is not set up on this site/);
  assert.match(B.failed('OpenStreetMap standard', OSM, 'none of its tiles could be loaded'), /could not be loaded from https:\/\/tile\.openstreetmap\.org \(none of its tiles could be loaded\), so the world map is back on Natural Earth/);
  // The tool's name is written in one place only, and no title attribute is.
  const flat = JSON.stringify([B.on('x'), B.own, B.from('x'), B.detail(1, true), B.change, B.chooserNote, B.pastedNote, B.useRemembered, ...Object.values(B.fallback).map((f) => f('x', 'y'))]);
  assert.ok(!flat.includes(TOOL_NAME)); assert.ok(TOOL_NAME.length > 3, 'the control: there is a name to look for');
});

test('the page uses Chora\'s basemaps and choice, never asks a site not allowed, and shows the permissions\' own line', () => {
  const page = read('src/georef/app.js'), pure = read('src/georef/basemap-choice.js');
  assert.match(page, /useBasemap\(basemaps\.current\(\)\);/, 'at load: the one chosen last if it may be used, else Natural Earth');
  assert.match(page, /if \(!enforced \|\| !basemaps\.permitted\(b\)\) b = naturalEarth\(\);/, 'one not permitted is never given to the map');
  assert.match(page, /mapApi\.use\(basemaps\.subjectsOf\(b\)\);/, 'the map\'s guard is told which sites the one shown may ask');
  assert.match(page, /permissions\.needs\(p, c, subj/, 'the "Needs permission" line is the permissions\' own');
  assert.match(page, /basemaps\.choose\(b\);/, 'the choice is kept where Chora keeps it');
  assert.match(read('src/chora/basemaps.js'), /put\('chora-basemap', b\.id\)/, 'which is this key');
  assert.doesNotMatch(page + pure, /localStorage\./, 'and under no key of the tool\'s own');
  assert.match(read('src/chora/basemaps.js'), /localStorage\./, 'the control: the search finds storage where it is used');
  assert.doesNotMatch(pure, /\bfetch\(|import /, 'the pure part asks nothing and imports nothing');
  assert.deepEqual([...(page + pure).matchAll(/<[a-z][^>]*\stitle=/gi)].map((m) => m[0]), []);
  assert.match(page, /data-tip=/, 'the control: its tips are the site\'s own');
});
