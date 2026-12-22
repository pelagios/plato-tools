// Years before the common era (plato-tools#43): PLATO's are historical (-0500 is 500 BCE, and there is no
// year 0); ISO 8601's, and so Linked Places Format's, XSD's and schema.org's, are astronomical (-0499 is 500 BCE).
// Each boundary is tested both ways, with a year of the common era beside it, which must not move.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { PLATO_REPO } from './paths.js';
import { go, textFile, outText } from './engine.js';
import { toAstronomical, toHistorical, inYearZero } from '../src/lib/years.js';
import { featureToRecord, recordToFeature, featureToV2 } from '../src/formats/lpf.js';
import { refPeriod } from '../src/formats/cube.js';
import { timespansFrom } from '../src/engine/chora/adopt.js';
import { navDateWords, mapTimespan } from '../src/engine/chora/seed.js';
import { schemaOrgDataset, deposit } from '../src/engine/agora/fair.js';
import { scheme } from '../src/engine/agora/address.js';

const XSD = 'http://www.w3.org/2001/XMLSchema#', P = 'https://w3id.org/plato#';
// PLATO's year, and the same year in ISO 8601.
const PAIRS = [['-0500', '-0499'], ['-0002', '-0001'], ['-0001', '0000'], ['0001', '0001'], ['1086', '1086'], ['-12000', '-11999'], ['-10000', '-9999'], ['-1000', '-0999'], ['-99999', '-99998'],
  ['-100000', '-100000'], ['-575000000', '-575000000'], ['120000', '120000'], ['-0044-03', '-0043-03'], ['-0044-03-15', '-0043-03-15'], ['-0001-12-31T23:59:59Z', '0000-12-31T23:59:59Z']];
const BC = PAIRS.filter(([h]) => /^-?\d+$/.test(h));

const HEAD = { profile: 'place-centric', gazetteer: { '@id': 'https://ex.org/', title: 'T' } };
const ID = 'https://ex.org/place/1';
const place = (timespans, source = {}) => ({ '@id': ID, label: 'Place', attestations: [{ '@id': 'https://ex.org/a/1', names: [{ toponym: 'Place' }], timespans, sources: [{ '@id': 'https://ex.org/s', title: 'S', ...source }] }] });
const doc = (timespans, source) => textFile(JSON.stringify({ ...HEAD, spatialEntities: [place(timespans, source)] }), 'd.json');
const spansOf = (r) => JSON.parse(outText(r.e, 'd.json')).spatialEntities[0].attestations.flatMap((a) => a.timespans || []);

test('a year goes to ISO 8601 and back as itself, and deep time does not move', () => {
  for (const [h, a] of PAIRS) { assert.equal(toAstronomical(h), a, h); assert.equal(toHistorical(a), h, a); }
  for (const x of ['0000', 'c. 500 BCE', '-500', '-0500~', '', undefined, null, -500]) assert.equal(toAstronomical(x), x, `${x} is not a PLATO date`);
  assert.equal(toHistorical('-0499-03-01-05:00'), '-0500-03-01-05:00');
  // The one year of the other numbering that does not come back.
  assert.equal(toHistorical('-99999'), '-100000');
  assert.deepEqual(['0000', '-0000', '0000-05-01', '0001', '-0001', '00001', 'x'].map(inYearZero), [true, true, true, false, false, false, false]);
});

test('Linked Places Format, both ways: dates, and the year of a citation', async () => {
  for (const [h, a] of PAIRS) {
    const f = recordToFeature(place([{ startEarliest: h, endLatest: h }]), [], () => {});
    assert.deepEqual(f.names[0].when.timespans, [{ start: { in: a } }], h);
    assert.equal(featureToRecord(f).attestations[0].timespans[0].startEarliest, h, a);
  }
  const four = { startEarliest: '-0500', startLatest: '-0450', endEarliest: '-0001', endLatest: '0010' };
  const f = recordToFeature(place([four]), [], () => {});
  assert.deepEqual(f.names[0].when.timespans, [{ start: { earliest: '-0499', latest: '-0449' }, end: { earliest: '0000', latest: '0010' } }]);
  assert.deepEqual(featureToRecord(f).attestations[0].timespans[0], four);
  // LPF's years as numbers, and as short strings, are the same years.
  const read = (when) => featureToRecord({ '@id': ID, type: 'Feature', properties: { title: 'P' }, when }).attestations[0].timespans[0];
  assert.equal(read({ timespans: [{ start: { in: -499 } }] }).startEarliest, '-0500');
  assert.equal(read({ timespans: [{ start: '0' }] }).startEarliest, '-0001');
  for (const [h, a] of BC) {
    const g = recordToFeature(place([], { timespan: { startEarliest: h, endLatest: h } }), [], () => {});
    assert.equal(g.names[0].citations[0].year, Number(a), h);
    const t = featureToRecord(g).attestations[0].sources[0].timespan;
    // Its words are the year as PLATO counts, never the other numbering's beside it.
    assert.deepEqual(t, { sourceLabel: String(Number(h)), startEarliest: h, endLatest: h }, a);
    assert.equal(featureToV2(g).names[0].citations[0].year, String(Number(a)));
  }
  // From file to file, by the converter.
  const lpf = outText((await go([doc([four])], 'convert', 'lpf')).e, 'd.geojson');
  const back = await go([textFile(lpf, 'd.geojson')], 'convert', 'plato-json');
  assert.deepEqual(spansOf(back), [four]);
});

const nt = (value, datatype, p = 'start_earliest') => textFile(`<${ID}> <${P}label> "x" .
<https://ex.org/> <http://www.w3.org/1999/02/22-rdf-syntax-ns#type> <${P}Gazetteer> .
<https://ex.org/> <${P}contains_entity> <${ID}> .
<https://ex.org/> <http://purl.org/dc/terms/temporal> _:p .
_:p <http://www.w3.org/ns/dcat#startDate> "${value}"${datatype ? `^^<${XSD}${datatype}>` : ''} .
<https://ex.org/a> <${P}attests_about> <${ID}> .
<https://ex.org/a> <${P}attests_timespan> _:t .
_:t <${P}${p}> "${value}"${datatype ? `^^<${XSD}${datatype}>` : ''} .
`, 'd.nt');
test('RDF, both ways: a typed date is XSD\'s, and a plain string is PLATO\'s', async () => {
  for (const [h, a] of PAIRS) {
    const file = doc([{ startEarliest: h }]), typed = outText((await go([file], 'convert', 'ntriples', { typing: true })).e, 'd.nt'), plain = outText((await go([file], 'convert', 'ntriples', { typing: false })).e, 'd.nt');
    // A month alone is not typed, so it is PLATO's own.
    const type = /T/.test(h) ? 'dateTime' : /-\d\d-\d\d$/.test(h) ? 'date' : /^-?\d+$/.test(h) ? 'gYear' : null;
    assert.ok(typed.includes(type ? `start_earliest> "${a}"^^<${XSD}${type}> .` : `start_earliest> "${h}" .`), `${h}: ${typed}`);
    assert.ok(plain.includes(`start_earliest> "${h}" .`), h);
    for (const t of [typed, plain]) {
      const r = await go([textFile(t, 'd.nt')], 'convert', 'plato-json');
      assert.deepEqual(spansOf(r), [{ startEarliest: h }], h);
      assert.deepEqual(r.report.items.filter((i) => i.kind === 'literal-datatype'), [], h);
    }
  }
  const got = async (v, dt) => { const d = JSON.parse(outText((await go([nt(v, dt)], 'convert', 'plato-json')).e, 'd.json')); return [d.spatialEntities[0].attestations[0].timespans[0].startEarliest, d.gazetteer.temporal.startDate]; };
  assert.deepEqual(await got('0000', 'gYear'), ['-0001', '-0001']);
  assert.deepEqual(await got('-0499-03', 'gYearMonth'), ['-0500-03', '-0500-03']);
  assert.deepEqual(await got('-0499', 'gYear'), ['-0500', '-0500']);
  assert.deepEqual(await got('-0500'), ['-0500', '-0500']);
  assert.deepEqual(await got('1086', 'gYear'), ['1086', '1086']);
});

test('the Data Cube\'s period is XSD\'s year, whichever way the dates were written', () => {
  assert.deepEqual(refPeriod('-0500', '-0500'), { value: '-0499', datatype: XSD + 'gYear' });
  assert.deepEqual(refPeriod('-0001-03-01', '-0001-03-01'), { value: '0000-03-01', datatype: XSD + 'date' });
  assert.equal(refPeriod('0000', '0000'), null);
});
const STATS = `${PLATO_REPO}/schemas/examples/place-centric-statistics.json`;
test('a cube of figures BCE has its period in XSD\'s years, typed or not, and reads back with nothing over', { skip: !existsSync(STATS) && 'no PLATO checkout' }, async () => {
  const text = readFileSync(STATS, 'utf8').replaceAll('"1851"', '"-0500"');
  for (const typing of [true, false]) {
    const out = outText((await go([textFile(text, 's.json')], 'convert', 'ntriples', { typing, cube: true })).e, 's.nt');
    const periods = out.split('\n').filter((l) => l.includes('dimension#refPeriod> "'));
    assert.ok(periods.length > 0);
    for (const l of periods) assert.ok(l.endsWith(`"-0499"^^<${XSD}gYear> .`), l);
    const back = outText((await go([textFile(out, 's.nt')], 'convert', 'plato-json')).e, 's.json');
    assert.ok(back.includes('"-0500"') && !back.includes('-0499') && !back.includes('refPeriod":'), 'the export\'s own period is known again, and left out');
  }
});

test('the year 0 is reported by a check, is given no datatype, and is no fault in a format that has one', async () => {
  const kinds = async (f, action = 'check') => (await go([f], action, action === 'convert' ? 'ntriples' : undefined, { typing: true })).report.items.map((i) => i.kind);
  for (const d of ['0000', '-0000', '0000-05-01']) assert.deepEqual(await kinds(doc([{ startEarliest: d }])), ['date-year-zero'], d);
  assert.deepEqual(await kinds(doc([], { timespan: { startEarliest: '0000', endLatest: '0010' } })), ['date-year-zero']);
  assert.deepEqual(await kinds(textFile(JSON.stringify({ ...HEAD, gazetteer: { ...HEAD.gazetteer, temporal: { startDate: '0000', endDate: '0100' } }, spatialEntities: [place([])] }), 'd.json')), ['date-year-zero']);
  // A header is looked at once, whichever way the file is read.
  const zero = { ...HEAD.gazetteer, temporal: { startDate: '0000', endDate: '0100' } };
  const att = { ...place([]).attestations[0], about: ID };
  assert.equal((await kinds(textFile(JSON.stringify({ profile: 'attestation-centric', gazetteer: zero, attestations: [att] }), 'c.json'))).filter((k) => k === 'date-year-zero').length, 1);
  const inRdf = (await go([nt('0000', null)], 'check')).report.items.find((i) => i.kind === 'date-year-zero');
  assert.deepEqual([inRdf.count, inRdf.examples], [2, ['https://ex.org/: 0000', 'https://ex.org/a: 0000']]);
  for (const d of ['-0001', '0001']) assert.deepEqual(await kinds(doc([{ startEarliest: d }])), [], d);
  assert.ok((await kinds(nt('0000', null))).includes('date-year-zero'));
  assert.ok(!(await kinds(nt('0000', 'gYear'))).includes('date-year-zero'));
  const feature = { '@id': ID, type: 'Feature', properties: { title: 'P' }, geometry: { type: 'Point', coordinates: [1, 51] }, names: [{ toponym: 'P', when: { timespans: [{ start: { in: '0000' } }] }, citations: [{ label: 'S' }] }] };
  const fc = (f) => textFile(JSON.stringify({ type: 'FeatureCollection', '@context': 'https://raw.githubusercontent.com/LinkedPasts/linked-places-format/main/linkedplaces-context-v1.1.jsonld', features: [f] }), 'f.geojson');
  assert.ok(!(await kinds(fc(feature))).includes('date-year-zero'));
  const out = outText((await go([doc([{ startEarliest: '0000' }])], 'convert', 'ntriples', { typing: true })).e, 'd.nt');
  assert.ok(out.includes('start_earliest> "0000" .'), out);
});

test('29 February is in 1 BCE, 5 BCE and every fourth year before, and in no other', async () => {
  const kinds = async (d) => (await go([doc([{ startEarliest: d }])], 'check')).report.items.map((i) => i.kind);
  for (const d of ['-0001-02-29', '-0005-02-29', '-0045-02-29', '-0501-02-29', '0004-02-29']) assert.deepEqual(await kinds(d), [], d);
  for (const d of ['-0002-02-29', '-0004-02-29', '-0044-02-29', '-0500-02-29', '0001-02-29']) assert.deepEqual(await kinds(d), ['date-impossible'], d);
});

test('Chora: a record adopted, and a map\'s navDate, are ISO 8601\'s', () => {
  assert.deepEqual(timespansFrom({ timespans: [{ start: { in: '-0299' }, end: { earliest: '0410' } }] }), [{ startEarliest: '-0300', startLatest: '-0300', endEarliest: '0410' }]);
  assert.equal(navDateWords('-0149-01-01T00:00:00Z'), '-0150');
  assert.equal(navDateWords('0000-06-01T00:00:00Z'), '-0001-06-01');
  assert.equal(navDateWords('1764-01-01T00:00:00Z'), '1764');
  // What a person writes in the map's date is PLATO's already.
  assert.equal(mapTimespan('-0150').startEarliest, '-0150');
});

test('the period a published dataset covers is ISO 8601 where it is said to be', () => {
  const g = (temporal) => ({ '@id': 'https://ex.org/', title: 'T', temporal });
  assert.equal(schemaOrgDataset(g({ startDate: '-0500', endDate: '-0001' }), {}).temporalCoverage, '-0499/0000');
  assert.equal(schemaOrgDataset(g({ startDate: '-0500' }), {}).temporalCoverage, '-0499/..');
  assert.equal(schemaOrgDataset(g({ startDate: '1200', endDate: '1500' }), {}).temporalCoverage, '1200/1500');
  const files = (temporal) => { const f = deposit(g(temporal), scheme('https://ex.org/')); return [JSON.parse(f['.zenodo.json']).notes, JSON.stringify(JSON.parse(f['datacite.json']))]; };
  const [notes, datacite] = files({ startDate: '-0500', endDate: '-0001' });
  assert.match(notes, /-0499\/0000 \(ISO 8601, in which 0000 is 1 BCE and -0499 is 500 BCE\)/);
  assert.match(datacite, /"date":"-0499\/0000"/);
  assert.match(files({ startDate: '1200', endDate: '1500' })[0], /1200\/1500 \(ISO 8601\)/);
});
