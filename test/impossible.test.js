// What a check says of one address given to two things (T2-E1), and of values that cannot be true
// (HD-6, N10); and what the version check says of a licence that changed (HD-8). Each has beside it
// what must pass in silence, so that a check which says it of everything fails too.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { go, textFile, env } from './engine.js';
import { RecordCheck, readBound } from '../src/engine/impossible.js';
import { publish } from '../src/engine/agora/index.js';
import { compare } from '../src/engine/compare.js';
import { detect } from '../src/engine/input.js';
import { Report } from '../src/engine/report.js';
import { SeenSet } from '../src/lib/seen.js';

const items = (r, kind) => r.report.items.filter((i) => i.kind === kind);
const count = (r, kind) => items(r, kind).reduce((n, i) => n + i.count, 0);
const HEAD = { profile: 'place-centric', gazetteer: { '@id': 'https://ex.org/', title: 'T' } };
const SRC = { '@id': 'https://ex.org/source/s', title: 'A roll' };
const att = (n, over = {}) => ({ '@id': `https://ex.org/a/${n}`, names: [{ toponym: `Name ${n}` }], sources: [SRC], ...over });
const place = (n, atts = [att(n)], over = {}) => ({ '@id': `https://ex.org/place/${n}`, label: `Place ${n}`, attestations: atts, ...over });
const json = (places, over = {}) => textFile(JSON.stringify({ ...HEAD, spatialEntities: places, ...over }), 'd.json');
const jsonl = (places) => textFile([HEAD, ...places].map((x) => JSON.stringify(x)).join('\n') + '\n', 'd.jsonl');
const check = (f) => go([f], 'check');

test('the data these tests change is clean, so what each reports is its change', async () => {
  for (const f of [json([place(1), place(2)]), jsonl([place(1), place(2)])]) assert.deepEqual((await check(f)).report.items, []);
});
test('two attestations or two places with one address are an error, in JSON and JSON Lines, checked or converted', async () => {
  const places = [place(1), place(2, [att(2), att(2, { names: [{ toponym: 'Another' }] })]), place(1, [att(3)]), place(1, [att(1)])];
  for (const f of [json(places), jsonl(places)]) {
    for (const r of [await check(f), await go([f], 'convert', 'ntriples')]) {
      assert.equal(count(r, 'duplicate-place-id'), 2);
      assert.deepEqual(items(r, 'duplicate-place-id')[0].examples, ['https://ex.org/place/1', 'https://ex.org/place/1']);
      assert.equal(count(r, 'duplicate-attestation-id'), 2);
      assert.equal(items(r, 'duplicate-attestation-id')[0].severity, 'error');
      assert.equal(items(r, 'duplicate-place-id')[0].severity, 'error');
      assert.equal(r.report.errors, 4);
    }
  }
});
test('an attestation-centric document, whose graph would have merged them, is told too', async () => {
  const doc = (b) => textFile(JSON.stringify({ profile: 'attestation-centric', gazetteer: { '@id': 'https://ex.org/', title: 'T' }, attestations: [
    { ...att(1), about: 'https://ex.org/place/1' }, { ...att(b), names: [{ toponym: 'Other' }], about: 'https://ex.org/place/1' }] }), 'c.json');
  assert.equal(count(await check(doc(1)), 'duplicate-attestation-id'), 1);
  assert.equal(count(await check(doc(2)), 'duplicate-attestation-id'), 0);   // two attestations about one place are not a repeat
});
test('two features of Linked Places Format with one @id are an error', async () => {
  const feature = (id, title) => ({ '@id': id, type: 'Feature', properties: { title }, geometry: { type: 'Point', coordinates: [1, 51] }, names: [{ toponym: title, citations: [{ label: 'S', '@id': 'https://ex.org/s' }] }] });
  const lpf = (b) => textFile(JSON.stringify({ type: 'FeatureCollection', '@context': 'https://raw.githubusercontent.com/LinkedPasts/linked-places-format/main/linkedplaces-context-v1.1.jsonld', features: [feature('https://ex.org/1', 'A'), feature(b, 'B')] }), 'f.geojson');
  const r = await check(lpf('https://ex.org/1'));
  assert.deepEqual(items(r, 'duplicate-place-id').map((i) => [i.severity, i.count]), [['error', 1]], JSON.stringify(r.report.items));
  assert.equal(count(await check(lpf('https://ex.org/2')), 'duplicate-place-id'), 0);
});
test('the version check says that a version with a repeated address has problems of its own', async () => {
  const problems = async (second) => {
    const f = () => detect([json([place(1), place(2, [att(second)])], { gazetteer: { ...HEAD.gazetteer, status: 'published', licence: 'https://creativecommons.org/licenses/by/4.0/' } })]);
    return count(await compare({ earlier: await f(), later: await f() }, env()), 'version-has-problems');
  };
  assert.equal(await problems(1), 2);   // one in each version
  assert.equal(await problems(2), 0);
});
test('a repeated address stops publishing a draft whose attestations or places share it, and never a published dataset, whose addresses are frozen', async () => {
  const twice = (status) => detect([json([place(1, [att(1), att(1, { names: [{ toponym: 'Other' }] })]), place(2), place(2, [att(3)])], { gazetteer: { ...HEAD.gazetteer, status, licence: 'https://creativecommons.org/licenses/by/4.0/', uriSpace: 'https://ex.org/' } })]);
  const mint = async (status) => publish({ part: 'mint', input: await twice(status), options: {} }, env());
  const draft = await mint('draft'), published = await mint('published');
  assert.equal(items(draft, 'dataset-has-problems')[0]?.count, 2, JSON.stringify(draft.report.items));   // the attestations' and the places'
  assert.deepEqual(items(published, 'dataset-has-problems'), []);
  for (const kind of ['duplicate-attestation-id', 'duplicate-place-id']) assert.deepEqual(items(published, kind).map((i) => [i.severity, i.count]), [['warning', 1]], kind);
  assert.equal(published.report.errors, 0, JSON.stringify(published.report.items));
});
test('past its limit the check of repeated addresses says so, and accuses nothing wrongly', () => {
  const rep = new Report(), c = new RecordCheck(rep);
  c.ids = new SeenSet({ limit: 3 }); c.sources = new SeenSet({ limit: 2 });
  for (let i = 0; i < 9; i++) c.record(place(i, [{ sources: [{ '@id': `https://ex.org/s${i}`, title: 'T' }] }]));
  c.record(place(1));
  c.finish();
  assert.deepEqual(rep.toJSON().items.map((i) => [i.kind, i.count]), [['duplicate-place-id', 1], ['repeats-not-all', 1]]);
});

const span = (o) => att(1, { timespans: [o] });
const geom = (o) => att(1, { geometries: [o] });
const said = async (a, over) => (await check(json([place(1, [a], over)]))).report.items.filter((i) => i.severity !== 'error').map((i) => i.kind);
test('a date no calendar has, and a start after its end, are warned of', async () => {
  for (const d of ['1800-13-45', '1800-13', '1800-00', '1801-02-29', '1900-04-31', '2100-02-29', '-0045-02-29']) assert.deepEqual(await said(span({ startEarliest: d })), ['date-impossible'], d);
  for (const d of ['1800-12-31', '1700-02-29', '1900-02-29', '2000-02-29', '-0044-02-29', '0000-02-29', '-12000', '1800-01-01T24:00:00Z']) assert.deepEqual(await said(span({ startEarliest: d })), [], d);
  for (const o of [{ startEarliest: '1900', endLatest: '1800' }, { startEarliest: '1300', startLatest: '1200' }, { endEarliest: '-0100', endLatest: '-0200' }, { startLatest: '1600', endLatest: '1500' }, { startEarliest: '1600', endEarliest: '1500' }, { startEarliest: '1300-06-02', endLatest: '1300-06-01' }]) assert.deepEqual(await said(span(o)), ['date-order'], JSON.stringify(o));
  for (const o of [{ startEarliest: '1300-06-01', endLatest: '1300' }, { startEarliest: '1300', endLatest: '1300-01-01' }, { startEarliest: '-0200', endLatest: '-0100' }, { startEarliest: '1300', startLatest: '1350', endEarliest: '1320', endLatest: '1400' }]) assert.deepEqual(await said(span(o)), [], JSON.stringify(o));
  for (const o of [{ startLatest: '1500', endLatest: '1500' }, { startEarliest: '1500-06', endEarliest: '1500' }, { startLatest: '1600', endEarliest: '1500' }]) assert.deepEqual(await said(span(o)), [], JSON.stringify(o));
  // A source's own date, once however often it is cited.
  const old = { ...SRC, timespan: { startEarliest: '1900', endLatest: '1800' } };
  const r = await check(json([place(1, [att(1, { sources: [old] }), att(2, { sources: [old] })])]));
  assert.equal(count(r, 'date-order'), 1);
  assert.equal(readBound('about 1300'), null);
});
test('a position off the earth, or the wrong way round, and a polygon left open are warned of', async () => {
  const P = (x, y) => ({ geojson: { type: 'Point', coordinates: [x, y] } });
  assert.deepEqual(await said(geom(P(200, 95))), ['position-off-earth']);
  assert.deepEqual(await said(geom(P(35.7, 139.7))), ['position-turned']);
  assert.deepEqual(await said(geom({ wkt: 'POINT(35.7 139.7)' })), ['position-turned']);
  assert.deepEqual(await said(geom({ reprPoint: [181, 0] })), ['position-off-earth']);
  assert.deepEqual(await said(geom({ ...P(28.9, 41), reprPoint: [41, 28.9] })), ['point-turned']);
  assert.deepEqual(await said(geom({ wkt: 'POINT(35.7 139.7)', sourceCrs: 'http://www.opengis.net/def/crs/OGC/1.3/CRS84' })), ['position-turned']);
  // EPSG:4326 is latitude first by its own definition, and longitude first in much software: not judged.
  for (const sourceCrs of ['EPSG:4326', 'http://www.opengis.net/def/crs/EPSG/0/4326']) assert.deepEqual(await said(geom({ wkt: 'POINT (51.5 100.5)', sourceCrs })), [], sourceCrs);
  for (const g of [P(180, -90), P(28.9, 41), { ...P(28.9, 41), reprPoint: [28.95, 41.01] }, { wkt: '<http://www.opengis.net/def/crs/EPSG/0/4326> POINT(41 128)' }, { wkt: 'POINT(530000 180000)', sourceCrs: 'EPSG:27700' }, { wkt: 'POINT Z (1 2 3000)' }]) assert.deepEqual(await said(geom(g)), [], JSON.stringify(g));
  const ring = [[0, 0], [1, 0], [1, 1], [0, 0]], open = [[0, 0], [1, 0], [1, 1], [0, 1]];
  for (const g of [{ type: 'Polygon', coordinates: [open] }, { type: 'MultiPolygon', coordinates: [[ring], [ring, open]] }, { type: 'Polygon', coordinates: [[[0, 0], [1, 1], [0, 0]]] }]) assert.deepEqual(await said(geom({ geojson: g })), ['polygon-not-closed'], JSON.stringify(g));
  assert.deepEqual(await said(geom({ wkt: 'POLYGON((0 0, 1 0, 1 1, 0 1))' })), ['polygon-not-closed']);
  for (const g of [{ geojson: { type: 'Polygon', coordinates: [ring] } }, { wkt: 'MULTIPOLYGON(((0 0, 1 0, 1 1, 0 0)))' }, { geojson: { type: 'LineString', coordinates: open } }]) assert.deepEqual(await said(geom(g)), [], JSON.stringify(g));
});
test('a place matched with itself or inside itself, and one source with two titles, are warned of', async () => {
  const me = 'https://ex.org/place/1', same = (object) => ({ object, identityType: 'exactMatch' });
  const inside = (relatesTo) => att(1, { relations: [{ relationType: 'https://w3id.org/plato#ContainedIn', relatesTo }] });
  assert.deepEqual(await said(att(1), { identityRelations: [same(me)] }), ['identity-with-itself']);
  assert.deepEqual(await said(att(1, { identities: [{ subject: me, ...same(me) }] })), ['identity-with-itself']);
  assert.equal(count(await check(json([place(1)], { identityRelations: [{ subject: me, ...same(me) }] })), 'identity-with-itself'), 1);
  assert.deepEqual(await said(att(1), { identityRelations: [same('https://ex.org/other')] }), []);
  assert.deepEqual(await said(inside(me)), ['contained-in-itself']);
  assert.deepEqual(await said(inside('https://ex.org/other')), []);
  const r = await check(json([place(1), place(2, [att(2, { sources: [{ ...SRC, title: 'Another roll' }] })]), place(3, [att(3, { sources: [{ ...SRC, title: 'Another roll' }] })])]));
  assert.equal(count(r, 'source-titles-differ'), 1);
  assert.match(items(r, 'source-titles-differ')[0].examples[0], /source\/s: Another roll/);
});
test('a citation of Linked Places Format, whose label may name the page, is not a source given two titles', async () => {
  const feature = (n, label) => ({ '@id': `https://ex.org/${n}`, type: 'Feature', properties: { title: `P${n}` }, geometry: { type: 'Point', coordinates: [1, 51] }, names: [{ toponym: `P${n}`, citations: [{ label, '@id': 'https://ex.org/smith' }] }] });
  const fs = [feature(1, 'Smith 1900, p. 12'), feature(2, 'Smith 1900, p. 47')], context = 'https://raw.githubusercontent.com/LinkedPasts/linked-places-format/main/linkedplaces-context-v1.1.jsonld';
  const lpf = textFile(JSON.stringify({ type: 'FeatureCollection', '@context': context, features: fs }), 'f.geojson');
  assert.equal(count(await check(lpf), 'source-titles-differ'), 0);
  // The tools' own Linked Places Format, from one source cited at two pages, in both its forms.
  const cited = (n) => att(n, { sources: undefined, citations: [{ source: SRC, locator: `p. ${n}` }] });
  for (const target of ['lpf', 'lpf-seq']) {
    const out = await go([json([place(1, [cited(1)]), place(2, [cited(2)])])], 'convert', target), [name] = Object.keys(out.e.outs);
    const back = await check(new File(out.e.outs[name], name));
    assert.equal(back.report.counts.places, 2);
    assert.equal(count(back, 'source-titles-differ'), 0, target);
  }
});
test('the same is said of a graph and of the spreadsheet tables; what a graph has merged is not', async () => {
  // The tables have a check of their own for a latitude, so it is not said again; WKT there is any text.
  const span = { timespans: [{ startEarliest: '1900', endLatest: '1800' }] };
  for (const [target, geometry, off] of [['ntriples', { reprPoint: [200, 95], geojson: { type: 'Point', coordinates: [200, 95] } }, 1],
    ['tables', { reprPoint: [200, 95], geojson: { type: 'Point', coordinates: [200, 95] } }, 0], ['tables', { reprPoint: [1, 2], wkt: 'LINESTRING(1 2, 200 95)' }, 1]]) {
    const bad = [place(1, [att(1, { ...span, geometries: [geometry] })])];
    const out = await go([json(bad)], 'convert', target);
    const [name] = Object.keys(out.e.outs);
    const again = await check(new File(out.e.outs[name], name));
    assert.ok(count(again, 'date-order') >= 1, `${target}: ${JSON.stringify(again.report.items)}`);   // a row each for the name and the location
    assert.equal(count(again, 'position-off-earth'), off, `${target}: ${JSON.stringify(again.report.items)}`);
  }
});
test('nothing a record may hold in place of a value stops the check', () => {
  const c = new RecordCheck(new Report());
  for (const x of [null, 5, 'x', [], [null], {}, { a: 1 }]) {
    c.event({ type: 'record', value: x }); c.event({ type: 'attestation', value: x }); c.event({ type: 'idr', value: x });
    c.record({ '@id': x, attestations: [{ '@id': x, timespans: x, geometries: [{ geojson: { type: 'Polygon', coordinates: x }, wkt: x, reprPoint: x, bbox: x }], sources: x, citations: x, identities: x, relations: x }], identityRelations: x });
  }
});

test('the version check warns of a licence changed, given or taken away between releases', async () => {
  const BY = 'https://creativecommons.org/licenses/by/4.0/', NC = 'https://creativecommons.org/licenses/by-nc/4.0/';
  const version = async (licence, status = 'published') => detect([json([place(1)], { gazetteer: { ...HEAD.gazetteer, status, ...(licence ? { licence } : {}) } })]);
  const cmp = async (a, b) => compare({ earlier: await version(a), later: await version(b) }, env());
  for (const [a, b, example] of [[BY, NC, `${BY}, then ${NC}`], [BY, null, `${BY}, then none`], [null, NC, `none, then ${NC}`]]) {
    const r = await cmp(a, b);
    assert.deepEqual(items(r, 'licence-changed').map((i) => [i.severity, i.examples[0]]), [['warning', example]]);
    assert.equal(r.report.errors, 0);
  }
  assert.deepEqual(items(await cmp(BY, BY), 'licence-changed'), []);
  assert.deepEqual(items(await cmp(null, null), 'licence-changed'), []);
  // The same address in another spelling is the same licence, and nobody was given anything under a draft's.
  for (const same of ['http://creativecommons.org/licenses/by/4.0/', 'https://creativecommons.org/licenses/by/4.0', 'HTTPS://CreativeCommons.org/licenses/by/4.0/']) assert.deepEqual(items(await cmp(BY, same), 'licence-changed'), [], same);
  for (const was of [null, NC]) assert.deepEqual(items(await compare({ earlier: await version(was, 'draft'), later: await version(BY) }, env()), 'licence-changed'), []);
});
