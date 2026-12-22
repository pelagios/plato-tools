// What reading Linked Places Format (src/formats/lpf.js) does not keep is reported by its name, and the
// prefixed identifiers of GeoNames and Wikidata become the address each gazetteer gives its records.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { go, textFile, outText } from './engine.js';
import { featureToRecord, recordToFeature, expandLpf, LPF_PREFIXES } from '../src/formats/lpf.js';
import { authorityOf } from '../src/engine/hermes/addresses.js';

const ID = 'https://example.org/dover';
const feature = (more = {}) => ({ '@id': ID, type: 'Feature', properties: { title: 'Dover' }, names: [{ toponym: 'Dover' }], ...more });
const read = (f) => { const losses = []; const rec = featureToRecord(f, (l) => losses.push(l)); return { rec, losses, of: (k) => losses.filter((l) => l.kind === k).map((l) => l.value) }; };

test('a when that is a label alone is kept, as a timespan with that label', () => {
  const { rec } = read(feature({ names: [{ toponym: 'Dubris', when: { label: 'Roman period', certainty: 'uncertain' } }] }));
  assert.deepEqual(rec.attestations[0].timespans, [{ label: 'Roman period', qualification: { certaintyLevel: 'https://w3id.org/plato#Uncertain' } }]);
});

test('properties and members the reader has no place for are reported by name, with the feature', () => {
  const point = { type: 'Point', coordinates: [1.3, 51.1] };
  const { rec, of } = read(feature({
    properties: { title: 'Dover', ccodes: ['GB'], population: 1200, region: 'Kent', empty: '', none: null },
    names: [{ toponym: 'Dover', status: 'preferred', when: { timespans: [{ start: { in: '1086' }, note: 'x' }] } }],
    geometry: { type: 'GeometryCollection', geometries: [point, point], when: { timespans: [{ start: { in: '1600' } }] } },
    rank: 3,
  }));
  assert.deepEqual(of('lpf-member'), [`${ID}: rank`, `${ID}: properties.population, properties.region`, `${ID}: names.status`, `${ID}: when.timespans.note`, `${ID}: geometry.when`]);
  assert.equal(rec.attestations.filter((a) => a.geometries).length, 2);
});

test('a feature with only what the reader knows reports nothing', () => {
  const when = { timespans: [{ start: { earliest: '1086' }, end: { latest: '1100' } }], periods: [{ name: 'Norman', uri: 'periodo:p0' }], label: 'Norman', certainty: 'certain' };
  const citations = [{ '@id': 'https://example.org/s', label: 'S', year: 1086 }];
  const { losses, rec } = read(feature({
    '@context': 'x', when, names: [{ toponym: 'Dover', lang: 'en', when, citations }], types: [{ identifier: 'aat:300008347', label: 'town', sourceLabels: [{ label: 'burh' }], when, citations }],
    geometry: { type: 'Point', coordinates: [1.3, 51.1], when, citations, certainty: 'certain' }, relations: [{ relationType: 'gvp:broaderPartitive', relationTo: 'gn:3333158', label: 'Kent', when, citations, certainty: 'certain' }],
    links: [{ type: 'closeMatch', identifier: 'wd:Q179224' }, { type: 'seeAlso', identifier: 'urn:x:1' }], descriptions: [{ value: 'A port', source: 'https://example.org/s' }], depictions: [{ '@id': 'https://example.org/i.jpg', title: 'Dover' }],
  }));
  assert.deepEqual(losses, []);
  assert.ok(rec.attestations.length >= 8);
});

test('GeoNames and Wikidata ids become the addresses those gazetteers give, as in the other readers', () => {
  assert.equal(expandLpf('wd:Q84'), 'http://www.wikidata.org/entity/Q84');
  assert.equal(expandLpf('gn:2643743'), 'https://sws.geonames.org/2643743/');
  assert.equal(expandLpf('pl:579885'), 'https://pleiades.stoa.org/places/579885');
  assert.equal(expandLpf('aat:300008347'), LPF_PREFIXES.aat + '300008347');
  assert.equal(expandLpf('constructor:x'), 'constructor:x');
  // Written in full, an address is the file's own, and is kept.
  assert.equal(expandLpf('https://www.wikidata.org/wiki/Q84'), 'https://www.wikidata.org/wiki/Q84');
  const { rec } = read(feature({ links: [{ type: 'closeMatch', identifier: 'wd:Q84' }, { type: 'exactMatch', identifier: 'gn:2643743' }] }));
  assert.deepEqual(rec.identityRelations.map((i) => [i.object, authorityOf(i.object).key]), [['http://www.wikidata.org/entity/Q84', 'wikidata'], ['https://sws.geonames.org/2643743/', 'geonames']]);
  // The writer gives them as the dataset has them.
  assert.deepEqual(recordToFeature(rec).links.map((l) => l.identifier), ['http://www.wikidata.org/entity/Q84', 'https://sws.geonames.org/2643743/']);
});

test('an unknown prefix is kept as written and reported; an address with a scheme of its own is not', () => {
  const { rec, of } = read(feature({ links: ['unknownprefix:12', 'urn:isbn:1', 'https://example.org/a', 'doi:10.1/x'].map((identifier) => ({ type: 'closeMatch', identifier })) }));
  assert.deepEqual(of('lpf-prefix-unknown'), ['unknownprefix:12']);
  assert.equal(rec.identityRelations[0].object, 'unknownprefix:12');
});

test('the conversion says so in its report', async () => {
  const { report, e } = await go([textFile(JSON.stringify({ type: 'FeatureCollection', features: [feature({ properties: { title: 'Dover', population: 1200 }, links: [{ type: 'closeMatch', identifier: 'nope:1' }] })] }), 'a.geojson')], 'convert', 'plato-json');
  for (const [kind, example] of [['lpf-member', `${ID}: properties.population`], ['lpf-prefix-unknown', 'nope:1']]) {
    const i = report.items.find((x) => x.kind === kind);
    assert.deepEqual(i?.examples, [example]);
    assert.notEqual(i.message, kind);
    assert.equal(i.severity, kind === 'lpf-prefix-unknown' ? 'warning' : 'loss');
  }
  assert.match(outText(e, Object.keys(e.outs)[0]), /"Dover"/);
});
