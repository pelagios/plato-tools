// Dates are strict ISO 8601 (decided 29 December 2026, reversing plato-tools#43's historical years): a stored year
// before the common era is astronomical (0000 is 1 BCE, -0001 is 2 BCE, -0499 is 500 BCE), and Linked Places
// Format, XSD, the Data Cube, schema.org and a navDate count the same way. So a date crosses each boundary, both
// ways, exactly as it is, the year 0 is a year like any other, and only what a person reads is in words.
// Each date is named by what it means, so that a year moved by one anywhere fails here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { PLATO_REPO } from './paths.js';
import { go, textFile, outText } from './engine.js';
import * as years from '../src/lib/years.js';
import { featureToRecord, recordToFeature, featureToV2 } from '../src/formats/lpf.js';
import { compare } from '../src/engine/compare.js';
import { revise } from '../src/engine/revise.js';
import { detect } from '../src/engine/input.js';
import { env } from './engine.js';
import { refPeriod } from '../src/formats/cube.js';
import { timespansFrom } from '../src/engine/chora/adopt.js';
import { navDateWords, mapTimespan } from '../src/engine/chora/seed.js';
import { schemaOrgDataset, deposit } from '../src/engine/agora/fair.js';
import { scheme } from '../src/engine/agora/address.js';
import { describe } from '../src/engine/krisis/wikidata.js';

const { aYearLater, displayDate, displayDates, displayEnds, displayLabel, displayEdtf, boundDatatype } = years;
const XSD = 'http://www.w3.org/2001/XMLSchema#', P = 'https://w3id.org/plato#';
// A stored date, and what it means. 1 BCE, 2 BCE and 500 BCE, a day, deep time, and years of the common era beside them.
const MEANT = [['0000', '1 BCE'], ['-0001', '2 BCE'], ['-0499', '500 BCE'], ['-0043-03-15', '15 March 44 BCE'], ['0000-02-29', '29 February 1 BCE'],
  ['-0043-03', 'March 44 BCE'], ['0000-12-31T23:59:59Z', '31 December 1 BCE, 23:59:59Z'], ['-0999', '1000 BCE'], ['-9999', '10000 BCE'], ['-11999', '12000 BCE'], ['-99998', '99999 BCE'],
  ['0001', '0001'], ['1086', '1086'], ['1215-06-22', '1215-06-22'], ['120000', '120000'], ['-100000', '-100000'], ['-575000000', '-575000000']];
const DATES = MEANT.map(([d]) => d);
// What Linked Places Format cannot hold of the test's record, none of it a date's.
const aboutDates = (l) => !(l.kind === 'dropped' && l.key === 'attestation.@id') && l.kind !== 'lpf-fclasses-missing';
const YEARS = DATES.filter((d) => /^-?\d+$/.test(d));

const HEAD = { profile: 'place-centric', gazetteer: { '@id': 'https://ex.org/', title: 'T' } };
const ID = 'https://ex.org/place/1';
const place = (timespans, source = {}) => ({ '@id': ID, label: 'Place', attestations: [{ '@id': 'https://ex.org/a/1', names: [{ toponym: 'Place' }], timespans, sources: [{ '@id': 'https://ex.org/s', title: 'S', ...source }] }] });
const doc = (timespans, source) => textFile(JSON.stringify({ ...HEAD, spatialEntities: [place(timespans, source)] }), 'd.json');
const spansOf = (r) => JSON.parse(outText(r.e, 'd.json')).spatialEntities[0].attestations.flatMap((a) => a.timespans || []);

test('no year is converted anywhere: the functions that did so are gone, and each stored date means what ISO 8601 says', () => {
  for (const gone of ['toAstronomical', 'toHistorical', 'inYearZero', 'dateOf', 'wasUnconverted']) assert.equal(years[gone], undefined, gone);
  for (const [d, said] of MEANT) assert.equal(displayDate(d), said, d);
  // The year 0 has a datatype like any other year.
  assert.deepEqual(['0000', '-0499', '0000-02-29', '0000-12-31T23:59:59Z', '-0043-03', 'x'].map(boundDatatype), [XSD + 'gYear', XSD + 'gYear', XSD + 'date', XSD + 'dateTime', null, null]);
});

test('Linked Places Format, both ways: dates, and the year of a citation, are the same there', async () => {
  for (const d of DATES) {
    const losses = [], f = recordToFeature(place([{ startEarliest: d, endLatest: d }]), [], (l) => losses.push(l));
    assert.deepEqual(f.names[0].when.timespans, [{ start: { in: d } }], d);
    assert.deepEqual(losses.filter(aboutDates), [], d);
    assert.deepEqual(featureToRecord(f).attestations[0].timespans[0], { startEarliest: d, startLatest: d, endEarliest: d, endLatest: d }, d);
  }
  const four = { startEarliest: '-0499', startLatest: '-0449', endEarliest: '0000', endLatest: '0010' };
  const f = recordToFeature(place([four]), [], () => {});
  assert.deepEqual(f.names[0].when.timespans, [{ start: { earliest: '-0499', latest: '-0449' }, end: { earliest: '0000', latest: '0010' } }]);
  assert.deepEqual(featureToRecord(f).attestations[0].timespans[0], four);
  // LPF's years as numbers, and as short strings, are the same years.
  const read = (when) => featureToRecord({ '@id': ID, type: 'Feature', properties: { title: 'P' }, when }).attestations[0].timespans[0];
  assert.equal(read({ timespans: [{ start: { in: -499 } }] }).startEarliest, '-0499');
  assert.equal(read({ timespans: [{ start: '0' }] }).startEarliest, '0000');
  assert.equal(read({ timespans: [{ start: { in: 0 } }] }).startEarliest, '0000');
  assert.equal(read({ timespans: [{ start: '-1' }] }).startEarliest, '-0001');
  for (const d of YEARS) {
    const losses = [], g = recordToFeature(place([], { timespan: { startEarliest: d, endLatest: d } }), [], (l) => losses.push(l));
    assert.equal(g.names[0].citations[0].year, Number(d), d);
    assert.deepEqual(losses.filter(aboutDates), [], d);
    // Its words are the year as it is written there, which is the year stored.
    assert.deepEqual(featureToRecord(g).attestations[0].sources[0].timespan, { sourceLabel: String(Number(d)), startEarliest: d, endLatest: d }, d);
    assert.equal(featureToV2(g).names[0].citations[0].year, String(Number(d)));
  }
  // From file to file, by the converter: every date at once, and the four bounds.
  for (const spans of [[four], DATES.map((d) => ({ startEarliest: d, endLatest: d }))]) {
    const lpf = outText((await go([doc(spans)], 'convert', 'lpf')).e, 'd.geojson');
    for (const t of spans) for (const d of Object.values(t)) assert.ok(lpf.includes(`"${d}"`), `${d} is in the file as it is stored`);
    assert.ok(!/"-0500"|"-0002"|"-0044/.test(lpf), 'and no year beside it');
    const back = await go([textFile(lpf, 'd.geojson')], 'convert', 'plato-json');
    assert.deepEqual(spansOf(back).map(({ startEarliest, startLatest, endEarliest, endLatest }) => (spans.length === 1 ? { startEarliest, startLatest, endEarliest, endLatest } : { startEarliest, endLatest })), spans);
  }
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
test('RDF, both ways: a date is the same typed or as a plain string', async () => {
  for (const d of DATES) {
    const file = doc([{ startEarliest: d }]), typed = outText((await go([file], 'convert', 'ntriples', { typing: true })).e, 'd.nt'), plain = outText((await go([file], 'convert', 'ntriples', { typing: false })).e, 'd.nt');
    // A month alone has no datatype of its shape here.
    const type = /T/.test(d) ? 'dateTime' : /-\d\d-\d\d$/.test(d) ? 'date' : /^-?\d+$/.test(d) ? 'gYear' : null;
    assert.ok(typed.includes(type ? `start_earliest> "${d}"^^<${XSD}${type}> .` : `start_earliest> "${d}" .`), `${d}: ${typed}`);
    assert.ok(plain.includes(`start_earliest> "${d}" .`), d);
    for (const t of [typed, plain]) {
      const r = await go([textFile(t, 'd.nt')], 'convert', 'plato-json');
      assert.deepEqual(spansOf(r), [{ startEarliest: d }], d);
      assert.deepEqual(r.report.items.filter((i) => i.kind === 'literal-datatype'), [], d);
    }
  }
  const got = async (v, dt) => { const d = JSON.parse(outText((await go([nt(v, dt)], 'convert', 'plato-json')).e, 'd.json')); return [d.spatialEntities[0].attestations[0].timespans[0].startEarliest, d.gazetteer.temporal.startDate]; };
  assert.deepEqual(await got('0000', 'gYear'), ['0000', '0000']);
  assert.deepEqual(await got('0000'), ['0000', '0000']);
  assert.deepEqual(await got('-0001', 'gYear'), ['-0001', '-0001']);
  assert.deepEqual(await got('-0499-03', 'gYearMonth'), ['-0499-03', '-0499-03']);
  assert.deepEqual(await got('-0499', 'gYear'), ['-0499', '-0499']);
  assert.deepEqual(await got('-0499'), ['-0499', '-0499']);
  assert.deepEqual(await got('-0043-03-15', 'date'), ['-0043-03-15', '-0043-03-15']);
  assert.deepEqual(await got('1086', 'gYear'), ['1086', '1086']);
});

test('the Data Cube\'s period is the date as it is stored, the year 0 among them', () => {
  assert.deepEqual(refPeriod('-0499', '-0499'), { value: '-0499', datatype: XSD + 'gYear' });
  assert.deepEqual(refPeriod('-0001', '-0001'), { value: '-0001', datatype: XSD + 'gYear' });
  assert.deepEqual(refPeriod('0000-03-01', '0000-03-01'), { value: '0000-03-01', datatype: XSD + 'date' });
  assert.deepEqual(refPeriod('0000', '0000'), { value: '0000', datatype: XSD + 'gYear' });
});
const STATS = `${PLATO_REPO}/schemas/examples/place-centric-statistics.json`;
test('a cube of figures BCE has its period as stored, typed or not, and reads back with nothing over', { skip: !existsSync(STATS) && 'no PLATO checkout' }, async () => {
  for (const year of ['-0499', '0000']) {
    const text = readFileSync(STATS, 'utf8').replaceAll('"1851"', `"${year}"`);
    assert.ok(text.includes(`"${year}"`));
    for (const typing of [true, false]) {
      const out = outText((await go([textFile(text, 's.json')], 'convert', 'ntriples', { typing, cube: true })).e, 's.nt');
      const periods = out.split('\n').filter((l) => l.includes('dimension#refPeriod> "'));
      assert.ok(periods.length > 0);
      for (const l of periods) assert.ok(l.endsWith(`"${year}"^^<${XSD}gYear> .`), l);
      const back = outText((await go([textFile(out, 's.nt')], 'convert', 'plato-json')).e, 's.json');
      assert.ok(back.includes(`"${year}"`) && !back.includes('-0500') && !back.includes('-0001') && !back.includes('refPeriod":'), 'the export\'s own period is known again, and left out');
    }
  }
});

test('the year 0 is 1 BCE, a year like any other: no check warns of it, it is typed in RDF, and Linked Places Format has it', async () => {
  const kinds = async (f, action = 'check') => (await go([f], action, action === 'convert' ? 'ntriples' : undefined, { typing: true })).report.items.map((i) => i.kind);
  for (const d of ['0000', '-0000', '0000-05-01', '-0001', '0001']) assert.deepEqual(await kinds(doc([{ startEarliest: d }])), [], d);
  assert.deepEqual(await kinds(doc([], { timespan: { startEarliest: '0000', endLatest: '0010' } })), []);
  const zero = { ...HEAD.gazetteer, temporal: { startDate: '0000', endDate: '0100' } };
  assert.deepEqual(await kinds(textFile(JSON.stringify({ ...HEAD, gazetteer: zero, spatialEntities: [place([])] }), 'd.json')), []);
  const att = { ...place([]).attestations[0], about: ID };
  assert.deepEqual((await kinds(textFile(JSON.stringify({ profile: 'attestation-centric', gazetteer: zero, attestations: [att] }), 'c.json'))).filter((k) => /year|date/.test(k)), []);
  for (const f of [nt('0000', null), nt('0000', 'gYear')]) assert.deepEqual((await go([f], 'check')).report.items.filter((i) => /year|date/.test(i.kind)), []);
  const feature = { '@id': ID, type: 'Feature', properties: { title: 'P' }, geometry: { type: 'Point', coordinates: [1, 51] }, names: [{ toponym: 'P', when: { timespans: [{ start: { in: '0000' } }] }, citations: [{ label: 'S' }] }] };
  const fc = (f) => textFile(JSON.stringify({ type: 'FeatureCollection', '@context': 'https://raw.githubusercontent.com/LinkedPasts/linked-places-format/main/linkedplaces-context-v1.1.jsonld', features: [f] }), 'f.geojson');
  assert.deepEqual((await kinds(fc(feature))).filter((k) => /year|date/.test(k)), []);
  const out = outText((await go([doc([{ startEarliest: '0000' }])], 'convert', 'ntriples', { typing: true })).e, 'd.nt');
  assert.ok(out.includes(`start_earliest> "0000"^^<${XSD}gYear> .`), out);
  // The order of dates across it: 2 BCE, 1 BCE, 1 CE.
  assert.deepEqual(await kinds(doc([{ startEarliest: '-0001', startLatest: '0000', endEarliest: '0000', endLatest: '0001' }])), []);
  assert.deepEqual(await kinds(doc([{ startEarliest: '0000', endLatest: '-0001' }])), ['date-order']);
  assert.deepEqual(await kinds(doc([{ startEarliest: '0001', endLatest: '0000' }])), ['date-order']);
});

test('29 February is in the year 0 (1 BCE), -4 (5 BCE) and every fourth year before, and in no other; and in a Julian leap year that the Gregorian calendar lacks', async () => {
  const kinds = async (d) => (await go([doc([{ startEarliest: d }])], 'check')).report.items.map((i) => i.kind);
  for (const d of ['0000-02-29', '-0004-02-29', '-0044-02-29', '-0500-02-29', '0004-02-29', '-0100-02-29', '1700-02-29', '1900-02-29', '2000-02-29']) assert.deepEqual(await kinds(d), [], d);
  for (const d of ['-0001-02-29', '-0003-02-29', '-0005-02-29', '-0043-02-29', '-0499-02-29', '0001-02-29', '2100-02-29', '0000-02-30']) assert.deepEqual(await kinds(d), ['date-impossible'], d);
});

test('Chora: a record adopted, and a map\'s navDate, are kept as they are', () => {
  assert.deepEqual(timespansFrom({ timespans: [{ start: { in: '-0299' }, end: { earliest: '0410' } }] }), [{ startEarliest: '-0299', startLatest: '-0299', endEarliest: '0410' }]);
  assert.deepEqual(timespansFrom({ timespans: [{ start: { in: '0000' } }] })[0].startEarliest, '0000');
  assert.equal(navDateWords('-0149-01-01T00:00:00Z'), '-0149');
  assert.equal(navDateWords('0000-06-01T00:00:00Z'), '0000-06-01');
  assert.equal(navDateWords('0000-01-01T00:00:00Z'), '0000');
  assert.equal(navDateWords('1764-01-01T00:00:00Z'), '1764');
  // What a person writes in the map's date is stored as it is written.
  assert.equal(mapTimespan('-0149').startEarliest, '-0149');
});

test('the period a published dataset covers is the dataset\'s own dates, which are ISO 8601\'s', () => {
  const g = (temporal) => ({ '@id': 'https://ex.org/', title: 'T', temporal });
  assert.equal(schemaOrgDataset(g({ startDate: '-0499', endDate: '0000' }), {}).temporalCoverage, '-0499/0000');
  assert.equal(schemaOrgDataset(g({ startDate: '-0499' }), {}).temporalCoverage, '-0499/..');
  assert.equal(schemaOrgDataset(g({ startDate: '1200', endDate: '1500' }), {}).temporalCoverage, '1200/1500');
  const files = (temporal) => { const f = deposit(g(temporal), scheme('https://ex.org/')); return [JSON.parse(f['.zenodo.json']).notes, JSON.stringify(JSON.parse(f['datacite.json']))]; };
  const [notes, datacite] = files({ startDate: '-0499', endDate: '0000' });
  assert.match(notes, /-0499\/0000 \(ISO 8601, in which 0000 is 1 BCE and -0499 is 500 BCE\)/);
  assert.match(datacite, /"date":"-0499\/0000"/);
  assert.match(files({ startDate: '1200', endDate: '1500' })[0], /1200\/1500 \(ISO 8601\)/);
});

test('a description for Wikidata says the years in words, from ISO 8601\'s', () => {
  for (const [ys, said] of [[[-499, -199], '500–200 BCE'], [[-499, -499], '500 BCE'], [[-49, 70], '50 BCE–70 CE'], [[0, 0], '1 BCE'], [[0, 5], '1 BCE–5 CE'], [[1086, 1100], '1086–1100'], [[1086, 1086], '1086']]) assert.equal(describe({ kindWord: 'village', years: ys }), `village, attested ${said}`);
});

// ---- files written while PLATO's years were historical (-0500 for 500 BCE, -0001 for 1 BCE, no year 0) ----
const G = { '@id': 'https://ex.org/release/v1', title: 'G', licence: 'https://creativecommons.org/licenses/by/4.0/', status: 'published', version: 'v1', uriSpace: 'https://ex.org/' };
const G2 = { ...G, '@id': 'https://ex.org/', version: undefined, status: 'draft' };
const dated = (n, year, more = {}) => ({ '@id': `${ID}#a-${n}`, names: [{ toponym: `N${n}` }], timespans: [{ startEarliest: year, endLatest: '0100' }], sources: [{ '@id': 'https://ex.org/s', title: 'S' }], created: '2026-01-01T00:00:00Z', ...more });
const dataset = (g, atts) => ({ profile: 'place-centric', gazetteer: g, spatialEntities: [{ '@id': ID, label: 'P', attestations: atts }] });
const inJson = (d) => textFile(JSON.stringify(d), 'v.json');
const inNt = async (d) => outText((await go([inJson(d)], 'convert', 'ntriples', { typing: true })).e, 'v.nt');
/** The year as a file wrote it before: one earlier, where it is before the common era. */
const before = (d) => { const [, sign, y, rest] = /^(-?)(\d{4,})(.*)$/.exec(d); return sign || Number(y) === 0 ? `-${String(Number(y) + 1).padStart(4, '0')}${rest}` : d; };
const ntFile = async (d) => textFile(await inNt(d), 'v.nt');
const cmp = async (a, b) => (await compare({ earlier: await detect([a]), later: await detect([b]) }, env())).report;
const has = (r, kind) => r.items.find((i) => i.kind === kind);
/** A dataset as a file of each kind, written now (its years as given) and before (each year BCE one earlier). */
const three = (y) => [dated(1, y('-0499')), dated(2, y('0000')), dated(3, y('0050'))];

test('a date moved one year later is the one a file written before meant, wherever a record keeps one', () => {
  const rec = place([{ startEarliest: '-0500', endLatest: '-0001-05-01' }], { timespan: { startEarliest: '-0300', endLatest: '-0300', sourceLabel: '-300' } });
  const [a] = aYearLater(rec).attestations;
  assert.deepEqual([a.timespans[0], a.sources[0].timespan], [{ startEarliest: '-0499', endLatest: '0000-05-01' }, { startEarliest: '-0299', endLatest: '-0299', sourceLabel: '-299' }]);
  assert.equal(rec.attestations[0].timespans[0].startEarliest, '-0500', 'the record given is not changed');
  // The year 0, which no such file had, the common era and deep time do not move.
  const ce = place([{ startEarliest: '1086', startLatest: '0000', endEarliest: '0001', endLatest: '-100000', sourceLabel: 'c. -5' }]);
  assert.equal(aYearLater(ce), ce, 'nothing to move: the same record');
  for (const y of ['-0499', '0000', '-0001', '-0043-03-15', '1086']) assert.deepEqual(aYearLater({ startEarliest: before(y) }), { startEarliest: y }, y);
});
test('the version check says when a version has its years BCE a year early, whatever its format, and which; a year corrected by one cannot be told from it, and any other change is not this', async () => {
  const v1 = dataset(G, three((y) => y)), v2 = dataset({ ...G, version: 'v2' }, three((y) => y));
  const o1 = dataset(G, three(before)), o2 = dataset({ ...G, version: 'v2' }, three(before));
  assert.deepEqual(o1.spatialEntities[0].attestations.map((a) => a.timespans[0].startEarliest), ['-0500', '-0001', '0050']);
  for (const [a, b] of [[await ntFile(v1), inJson(v2)], [inJson(v1), await ntFile(v2)], [inJson(v1), inJson(v2)], [await ntFile(o1), inJson(o2)], [inJson(o1), inJson(o2)]]) {
    const r = await cmp(a, b);
    assert.deepEqual([has(r, 'attestation-changed'), has(r, 'years-one-out')], [undefined, undefined], 'control: both written the same way, nothing changed');
  }
  for (const [earlier, later, word] of [[inJson(o1), inJson(v2), 'earlier'], [await ntFile(o1), inJson(v2), 'earlier'], [inJson(o1), await ntFile(v2), 'earlier'],
    [inJson(v1), inJson(o2), 'later'], [inJson(v1), await ntFile(o2), 'later'], [await ntFile(v1), inJson(o2), 'later']]) {
    const r = await cmp(earlier, later), all = r.items.filter((i) => i.kind === 'years-one-out');
    assert.equal(has(r, 'attestation-changed').count, 2, word);
    assert.equal(all.length, 1, 'one version is named, not both');
    assert.deepEqual([all[0].severity, all[0].count, all[0].examples[0]], ['warning', 2, `${ID}#a-1`], JSON.stringify(r.items));
    assert.match(all[0].message, new RegExp(`^The ${word} version`));
    assert.match(all[0].message, /-0500 becomes -0499, -0001 becomes 0000/);
  }
  // One date a year later in the other version is the same difference, and is said of the version with the earlier year.
  const other = dataset({ ...G, version: 'v2' }, [dated(1, '-0498'), dated(2, '0000'), dated(3, '0050')]);
  for (const [a, b, word] of [[v1, other, 'earlier'], [{ ...other, gazetteer: G }, { ...v1, gazetteer: { ...G, version: 'v2' } }, 'later']]) {
    const r = await cmp(inJson(a), inJson(b));
    assert.equal(has(r, 'attestation-changed').count, 1);
    assert.deepEqual([has(r, 'years-one-out')?.count, has(r, 'years-one-out')?.message.startsWith(`The ${word} version`)], [1, true]);
  }
  // Changed otherwise as well, by more than a year, across the year 0 into the common era, or within it: not this.
  for (const [was, is] of [[dated(1, '-0500'), dated(1, '-0499', { names: [{ toponym: 'Other' }] })], [dated(1, '-0500'), dated(1, '-0498')], [dated(1, '0000'), dated(1, '0001')], [dated(1, '0050'), dated(1, '0051')], [dated(1, '-100001'), dated(1, '-100000')]]) {
    for (const file of [inJson, ntFile]) {
      const r = await cmp(await file(dataset(G, [was])), inJson(dataset({ ...G, version: 'v2' }, [is])));
      assert.equal(has(r, 'attestation-changed').count, 1, `${was.timespans[0].startEarliest} to ${is.timespans[0].startEarliest}`);
      assert.equal(has(r, 'years-one-out'), undefined, `${was.timespans[0].startEarliest} to ${is.timespans[0].startEarliest}`);
    }
  }
});
test('attestations with no address, a source\'s own date, and LPF, are seen to be a year out too', async () => {
  const bare = (y) => { const { '@id': _, ...a } = dated(4, y); void _; return a; };
  const some = (g, y) => dataset(g, [dated(3, '0050'), bare(y('-0499'))]);
  for (const file of [inJson, ntFile]) {
    const r = await cmp(await file(some(G, before)), inJson(some({ ...G, version: 'v2' }, (y) => y)));
    assert.deepEqual([has(r, 'attestation-gone').count, has(r, 'years-one-out')?.count], [1, 1], JSON.stringify(r.items));
    const src = (g, y) => dataset(g, [dated(1, '0050', { sources: [{ '@id': 'https://ex.org/s', title: 'S', timespan: { startEarliest: y('-0299'), endLatest: y('-0299') } }] })]);
    const s = await cmp(await file(src(G, before)), inJson(src({ ...G, version: 'v2' }, (y) => y)));
    assert.deepEqual([has(s, 'description-changed').count, has(s, 'years-one-out')?.examples[0]], [1, 'https://ex.org/s'], JSON.stringify(s.items));
  }
  const lpf = (y) => { const f = recordToFeature({ '@id': ID, label: 'P', attestations: [dated(1, y('-0499'), { sources: [{ title: 'S', timespan: { startEarliest: y('-0299'), endLatest: y('-0299') } }] })] }, [], () => {}); return textFile(JSON.stringify({ type: 'FeatureCollection', '@context': 'https://raw.githubusercontent.com/LinkedPasts/linked-places-format/main/linkedplaces-context-v1.1.jsonld', features: [f] }), 'v.geojson'); };
  const now = lpf((y) => y), was = lpf(before);

  assert.equal(has(await cmp(now, now), 'years-one-out'), undefined);
  assert.equal(has(await cmp(was, was), 'years-one-out'), undefined);
  const l = await cmp(was, now);
  assert.equal(has(l, 'years-one-out')?.count, 1, JSON.stringify(l.items));
  assert.match(has(l, 'years-one-out').message, /^The earlier version/);
});
test('a revision refuses a version whose years BCE are a year early, whatever its format, rather than replace every one; and takes a date corrected by more', async () => {
  const rev = async (earlier, later) => { const e = env(); const r = await revise({ earlier: await detect([earlier]), later: await detect([later]), options: { reviewer: { name: 'R. Viewer' }, release: 'v2', date: '2026-12-23T12:00:00Z' } }, e); return { r, out: r.outputs.length, i: has(r.report, 'years-one-out') }; };
  const two = (y) => [dated(1, y('-0499')), dated(3, '0050')];
  const v1 = dataset(G, two((y) => y)), v2 = dataset(G2, two((y) => y)), o1 = dataset(G, two(before)), o2 = dataset(G2, two(before));
  const noId = (d) => dataset(G2, d.spatialEntities[0].attestations.map(({ '@id': _, ...a }) => { void _; return a; }));
  for (const [a, b, word] of [[inJson(o1), inJson(v2), 'previous'], [await ntFile(o1), inJson(v2), 'previous'], [inJson(v1), inJson(o2), 'new'], [inJson(v1), await ntFile(o2), 'new'], [inJson(o1), inJson(noId(v2)), 'previous'], [await ntFile(o1), inJson(noId(v2)), 'previous']]) {
    const x = await rev(a, b);
    assert.deepEqual([x.out, x.i?.severity], [0, 'error'], JSON.stringify(x.r.report.items));
    assert.match(x.i.message, new RegExp(`^The ${word} `));
    assert.match(x.i.message, /-0500 becomes -0499, -0001 becomes 0000/);
  }
  // A source's own date is not in what an attestation says, and is refused all the same.
  const src = (g, y) => dataset(g, [dated(1, '0050', { sources: [{ '@id': 'https://ex.org/s', title: 'S', timespan: { startEarliest: y('-0299'), endLatest: y('-0299') } }] })]);
  for (const [a, b] of [[inJson(src(G, before)), inJson(src(G2, (y) => y))], [await ntFile(src(G, before)), inJson(src(G2, (y) => y))], [inJson(src(G, (y) => y)), inJson(src(G2, before))], [inJson(src(G, (y) => y)), await ntFile(src(G2, before))]]) { const x = await rev(a, b); assert.deepEqual([x.out, x.i?.severity], [0, 'error'], JSON.stringify(x.r.report.items)); }
  // Both written the same way, now or before: revised, with nothing changed.
  for (const [a, b] of [[await ntFile(v1), inJson(v2)], [inJson(v1), inJson(v2)], [inJson(o1), inJson(o2)], [await ntFile(o1), inJson(o2)]]) {
    const fine = await rev(a, b);
    assert.ok(fine.out && !fine.i && !fine.r.report.counts.changed, JSON.stringify(fine.r.report.items));
  }
  // A date corrected by two years, or in the common era by one, is a correction, and is taken.
  for (const atts of [[dated(1, '-0497'), dated(3, '0050')], [dated(1, '-0499'), dated(3, '0051')]]) {
    const corrected = await rev(inJson(v1), inJson(dataset(G2, atts)));
    assert.ok(corrected.out && !corrected.i && corrected.r.report.counts.changed === 1, JSON.stringify(corrected.r.report.items));
  }
  // One corrected by exactly a year cannot be told from a file written before, and is refused, with the version of the earlier year named.
  const one = await rev(inJson(v1), inJson(dataset(G2, [dated(1, '-0498'), dated(3, '0050')])));
  assert.deepEqual([one.out, one.i?.severity, one.i?.message.startsWith('The previous ')], [0, 'error', true], JSON.stringify(one.r.report.items));
});
test('a revision refuses years a year out in any record of a place given twice, and under an address given twice; and revises the same data written now', async () => {
  const rev = async (earlier, later) => { const r = await revise({ earlier: await detect([earlier]), later: await detect([later]), options: { reviewer: { name: 'R. Viewer' }, release: 'v2', date: '2026-12-23T12:00:00Z' } }, env()); return { r, out: r.outputs.length, errors: r.report.items.filter((i) => i.severity === 'error'), c: r.report.counts }; };
  const records = (g, ...l) => ({ ...dataset(g, []), spatialEntities: l.map((attestations) => ({ '@id': ID, label: 'P', attestations })) });
  const refused = (x, word, name) => { assert.deepEqual([x.out, x.errors.map((i) => i.kind)], [0, ['years-one-out']], `${name}: ${JSON.stringify(x.r.report.items)}`); assert.match(x.errors[0].message, new RegExp(`^The ${word} `), name); };
  const ce = dated(1, '0050'), bce = dated(2, '-0499'), other = dated(2, '-0299', { names: [{ toponym: 'Other' }] });
  const old = (l) => l.map((as) => as.map((a) => ({ ...a, timespans: a.timespans.map((t) => ({ ...t, startEarliest: before(t.startEarliest) })) })));
  // The date BCE is in the second record only, or under an address used twice: in one record, in both, for one thing or for two.
  for (const [name, ...l] of [['in the second record', [ce], [bce]], ['one attestation in both records', [ce, bce], [bce]], ['twice in the second', [ce], [bce, bce]], ['two things under one address', [ce], [bce, other]], ['the same, in two records', [ce, bce], [other]]]) {
    for (const file of [inJson, ntFile]) {
      refused(await rev(await file(records(G, ...old(l))), inJson(records(G2, ...l))), 'previous', name);
      refused(await rev(inJson(records(G, ...l)), await file(records(G2, ...old(l)))), 'new', name);
    }
    const same = await rev(inJson(records(G, ...l)), inJson(records(G2, ...l)));
    assert.deepEqual([same.out > 0, same.errors.length, same.c.kept, same.c.superseded, same.c.retracted], [true, 0, l.flat().length, 0, 0], `${name}: ${JSON.stringify(same.r.report.items)}`);
    const now = await rev(textFile(await inNt(records(G, ...l)), 'v.nt'), inJson(records(G2, ...l)));
    assert.ok(now.out && !now.errors.length, `${name}, written now: ${JSON.stringify(now.r.report.items)}`);
  }
  const split = await rev(textFile(await inNt(records(G, [ce], [bce])), 'v.nt'), inJson(records(G2, [ce], [bce])));
  assert.deepEqual([split.c.kept, split.c.superseded, split.c.retracted], [2, 0, 0]);
  const whole = await rev(inJson(records(G, [ce], [bce])), textFile(await inNt(records(G2, [ce, bce])), 'v.nt'));
  assert.deepEqual([whole.errors.length, whole.c.kept, whole.c.superseded, whole.c.retracted], [0, 2, 0, 0], JSON.stringify(whole.r.report.items));
  // Linked Places Format keeps the two records apart: the one a year out is the second of the new version's own.
  const feature = (n, year) => ({ '@id': ID, type: 'Feature', properties: { title: 'P' }, names: [{ toponym: `N${n}`, when: { timespans: [{ start: { in: year } }] } }] });
  const lpf = (year) => textFile(JSON.stringify({ type: 'FeatureCollection', '@context': 'https://raw.githubusercontent.com/LinkedPasts/linked-places-format/main/linkedplaces-context-v1.1.jsonld', features: [feature(1, '0050'), feature(2, year)] }), 'v.geojson');
  const g = await go([lpf('-0499')], 'convert', 'plato-json'), base = JSON.parse(outText(g.e, g.outputs[0].name));
  const was = inJson(records(G, ...base.spatialEntities.map((p, k) => p.attestations.map((a, i) => ({ ...a, '@id': `${ID}#a-${k}${i}` })))));
  assert.equal(base.spatialEntities.length, 2);
  const viaBase = async (f) => { const r = await revise({ earlier: await detect([was]), later: await detect([f]), options: { base: 'https://ex.org/', reviewer: { name: 'R. Viewer' }, release: 'v2', date: '2026-12-23T12:00:00Z' } }, env()); return { r, out: r.outputs.length, errors: r.report.items.filter((i) => i.severity === 'error'), c: r.report.counts }; };
  const good = await viaBase(lpf('-0499'));
  assert.deepEqual([good.errors.length, good.c.superseded, good.c.retracted], [0, 0, 0], JSON.stringify(good.r.report.items));
  refused(await viaBase(lpf('-0500')), 'new', 'LPF');
});

test('a stored year BCE is read in words, one more than the year stored, with its month and day where it has them; every other date as it is stored', () => {
  for (const [x, said] of [['-0499', '500 BCE'], ['0000', '1 BCE'], ['-0000', '1 BCE'], ['-0001', '2 BCE'], ['-11999', '12000 BCE'], ['-99998', '99999 BCE'], ['-99999', '100000 BCE'], [-43, '44 BCE'], [0, '1 BCE'], [-499, '500 BCE'],
    ['-0043-03', 'March 44 BCE'], ['-0043-03-15', '15 March 44 BCE'], ['-0499-12-01', '1 December 500 BCE'], ['0000-02-29', '29 February 1 BCE'], ['-0043-03-15T12:00Z', '15 March 44 BCE, 12:00Z']]) assert.equal(displayDate(x), said, String(x));
  for (const x of ['0001', '0500', '1086', '1746-05', '1746-05-01', '1746-05-01T10:00:00Z', '12000', '-100000', '-575000000', '-0043-13', '-0043-03-00', '0000-13', '-500', '0', 'c. 500 BCE', '']) assert.equal(displayDate(x), x, `${x} is left as it is`);
  assert.deepEqual([displayDate(1086), displayDate(1), displayDate(undefined), displayDate(null), displayDate(-0.5)], ['1086', '1', '', '', '-0.5']);
});

test('a range says the era once within it, and at both ends across it; of the common era it is as it was', () => {
  for (const [a, b, said] of [['-0499', '-0199', '500–200 BCE'], ['-0499', '-0499', '500 BCE'], ['0000', '0000', '1 BCE'], ['-0049', '0070', '50 BCE–70 CE'], ['0000', '0001', '1 BCE–1 CE'], ['-0001', '0000', '2–1 BCE'], ['-0049', undefined, '50 BCE–'], ['-0049', '…', '50 BCE–…'],
    ['-0043-03-15', '-0042', '15 March 44 BCE–43 BCE'], ['-0043-03', '0014-08-19', 'March 44 BCE–0014-08-19'], [-49, 70, '50 BCE–70 CE'], [0, 20, '1 BCE–20 CE'],
    ['1086', '1086', '1086–1086'], ['0100', '0200', '0100–0200'], ['1215-06-01', '1215-06-03', '1215-06-01–1215-06-03'], ['1086', null, '1086–'],
    ['-575000000', '-11999', '-575000000–-11999'], ['-575000000', '1900', '-575000000–1900']]) assert.equal(displayDates(a, b), said, `${a}, ${b}`);
  assert.equal(displayDates('-0499', '-0199', ' to '), '500 to 200 BCE');
  assert.deepEqual([displayEnds(-499, -199), displayEnds(-49, 70), displayEnds(100, 200), displayEnds(-10, 0), displayEnds(0, 20), displayEnds(1, 20)], [['500 BCE', '200 BCE'], ['50 BCE', '70 CE'], ['100', '200'], ['11 BCE', '1 BCE'], ['1 BCE', '20 CE'], ['1', '20']]);
});

test('a label that only repeats the stored years is written as they are; the source\'s words are not touched', () => {
  for (const [l, a, b, said] of [['-0499', '-0499', '-0499', '500 BCE'], ['-499', '-0499', '-0499', '500 BCE'], ['0', '0000', '0000', '1 BCE'], ['0000', '0000', '0000', '1 BCE'], ['-0499--0199', '-0499', '-0199', '500–200 BCE'], ['-499 to -199', '-0499', '-0199', '500–200 BCE'], ['-0049/0070', '-0049', '0070', '50 BCE–70 CE'], ['-0043-03-15', '-0043-03-15', '-0043-03-15', '15 March 44 BCE']]) assert.equal(displayLabel(l, a, b), said, l);
  // (-0500 beside a stored -0499 is not the stored year again: it may be the source's own count, and stays.)
  for (const [l, a, b] of [['BC 144 - AD 99', '-0143', '0099'], ['-0500', '-0499', '-0499'], ['500 BCE', '-0499', '-0499'], ['Augustan', '-0026', '0014'], ['1086', '1086', '1086'], ['500', '0500', '0500'], ['-0499', undefined, undefined], [null, '-0499', '-0499'], [undefined, '-0499', '-0499']]) assert.equal(displayLabel(l, a, b), l, String(l));
});

test('an EDTF date counts as the stored dates do: -0499 is read as 500 BCE', () => {
  for (const [x, said] of [['-0499', '500 BCE'], ['-0499/-0199', '500–200 BCE'], ['0000/0014', '1 BCE–14 CE'], ['0000', '1 BCE']]) assert.equal(displayEdtf(x), said);
  for (const x of ['-0499~', '1086/1100', '-04XX', '-0499/..', undefined]) assert.equal(displayEdtf(x), x);
});
