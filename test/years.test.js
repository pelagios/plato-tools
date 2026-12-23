// Years before the common era (plato-tools#43): PLATO's are historical (-0500 is 500 BCE, and there is no
// year 0); ISO 8601's, and so Linked Places Format's, XSD's and schema.org's, are astronomical (-0499 is 500 BCE).
// Each boundary is tested both ways, with a year of the common era beside it, which must not move.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { PLATO_REPO } from './paths.js';
import { go, textFile, outText } from './engine.js';
import { toAstronomical, toHistorical, inYearZero, aYearLater, displayDate, displayDates, displayEnds, displayLabel, displayEdtf } from '../src/lib/years.js';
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

test('the year 0 is left out of Linked Places Format, and said: the rest of the date is kept, and it is never written -0000', () => {
  const write = (t, source) => { const losses = []; const f = recordToFeature(place(t, source), [], (l) => losses.push(l)); return { when: f.names[0].when, year: f.names[0].citations[0].year, zero: losses.filter((l) => l.kind === 'lpf-year-zero').map((l) => l.value) }; };
  for (const z of ['0000', '-0000', '0000-05-01']) {
    assert.deepEqual(write([{ startEarliest: z, endLatest: z }]), { when: undefined, year: undefined, zero: [z] }, z);
    assert.deepEqual(write([{ startEarliest: z, endLatest: '0100' }]), { when: { timespans: [{ start: { latest: '0100' }, end: { latest: '0100' } }] }, year: undefined, zero: [z] }, z);
    assert.deepEqual(write([], { timespan: { startEarliest: z, endLatest: z } }), { when: undefined, year: undefined, zero: [z] }, z);
  }
  // The year before it is written, as the 0000 it is there.
  assert.deepEqual(write([{ startEarliest: '-0001', endLatest: '-0001' }], { timespan: { startEarliest: '-0001', endLatest: '-0001' } }), { when: { timespans: [{ start: { in: '0000' } }] }, year: 0, zero: [] });
});

// ---- files the tools wrote before this (their typed RDF and LPF had PLATO's year unchanged) ----------
const G = { '@id': 'https://ex.org/release/v1', title: 'G', licence: 'https://creativecommons.org/licenses/by/4.0/', status: 'published', version: 'v1', uriSpace: 'https://ex.org/' };
const G2 = { ...G, '@id': 'https://ex.org/', version: undefined, status: 'draft' };
const dated = (n, year, more = {}) => ({ '@id': `${ID}#a-${n}`, names: [{ toponym: `N${n}` }], timespans: [{ startEarliest: year, endLatest: '0100' }], sources: [{ '@id': 'https://ex.org/s', title: 'S' }], created: '2026-01-01T00:00:00Z', ...more });
const dataset = (g, atts) => ({ profile: 'place-centric', gazetteer: g, spatialEntities: [{ '@id': ID, label: 'P', attestations: atts }] });
const inJson = (d) => textFile(JSON.stringify(d), 'v.json');
const inNt = async (d) => outText((await go([inJson(d)], 'convert', 'ntriples', { typing: true })).e, 'v.nt');
/** The same as the tools wrote it before: every typed year as PLATO has it. */
const oldNt = async (d) => { const t = await inNt(d), was = t.replace(/"(-\d{4}|0000)"(?=\^\^<[^>]*gYear>)/g, (_, y) => `"${toHistorical(y)}"`); assert.notEqual(was, t); return textFile(was, 'v.nt'); };
const cmp = async (a, b) => (await compare({ earlier: await detect([a]), later: await detect([b]) }, env())).report;
const has = (r, kind) => r.items.find((i) => i.kind === kind);

test('a date moved one year later is the one the older tools meant, wherever a record keeps one', () => {
  const rec = place([{ startEarliest: '-0501', endLatest: '-0002-05-01' }], { timespan: { startEarliest: '-0301', endLatest: '-0301', sourceLabel: '-301' } });
  const [a] = aYearLater(rec).attestations;
  assert.deepEqual([a.timespans[0], a.sources[0].timespan], [{ startEarliest: '-0500', endLatest: '-0001-05-01' }, { startEarliest: '-0300', endLatest: '-0300', sourceLabel: '-300' }]);
  assert.equal(rec.attestations[0].timespans[0].startEarliest, '-0501', 'the record given is not changed');
  const ce = place([{ startEarliest: '1086', endLatest: '-100000', sourceLabel: 'c. -5' }]);
  assert.equal(aYearLater(ce), ce, 'nothing to move: the same record');
});
test('the version check says when a version was written before years BCE were converted, and which; and does not say it of a year corrected by hand', async () => {
  const v1 = dataset(G, [dated(1, '-0500'), dated(2, '-0001'), dated(3, '0050')]), v2 = dataset({ ...G, version: 'v2' }, v1.spatialEntities[0].attestations);
  assert.equal(has(await cmp(textFile(await inNt(v1), 'v.nt'), inJson(v2)), 'attestation-changed'), undefined, 'control: written now, nothing changed');
  for (const [earlier, later, word] of [[await oldNt(v1), inJson(v2), 'earlier'], [inJson(v1), await oldNt(v2), 'later']]) {
    const r = await cmp(earlier, later), i = has(r, 'years-one-out');
    assert.equal(has(r, 'attestation-changed').count, 2, word);
    assert.deepEqual([i?.severity, i?.count, i?.examples[0]], ['warning', 2, `${ID}#a-1`], JSON.stringify(r.items));
    assert.match(i.message, new RegExp(`^The ${word} version`));
  }
  // The same difference between two files that never had the fault is a correction.
  const other = dataset({ ...G, version: 'v2' }, [dated(1, '-0499'), dated(2, '-0001'), dated(3, '0050')]);
  for (const [a, b] of [[v1, other], [{ ...other, gazetteer: G }, { ...v1, gazetteer: { ...G, version: 'v2' } }]]) { const r = await cmp(inJson(a), inJson(b)); assert.equal(has(r, 'attestation-changed').count, 1); assert.equal(has(r, 'years-one-out'), undefined); }
  // Changed otherwise as well, or by more than a year: not this.
  for (const a of [dated(1, '-0500', { names: [{ toponym: 'Other' }] }), dated(1, '-0498')]) { const r = await cmp(await oldNt(dataset(G, [dated(1, '-0500')])), inJson(dataset({ ...G, version: 'v2' }, [a]))); assert.equal(has(r, 'attestation-changed').count, 1); assert.equal(has(r, 'years-one-out'), undefined); }
});
test('attestations with no address, a source\'s own date, and LPF, are seen to be a year out too', async () => {
  const bare = (y) => { const { '@id': _, ...a } = dated(4, y); void _; return a; };
  const some = (g) => dataset(g, [dated(3, '0050'), bare('-0500')]);
  const r = await cmp(await oldNt(some(G)), inJson(some({ ...G, version: 'v2' })));
  assert.deepEqual([has(r, 'attestation-gone').count, has(r, 'years-one-out')?.count], [1, 1], JSON.stringify(r.items));
  const src = (g) => dataset(g, [dated(1, '0050', { sources: [{ '@id': 'https://ex.org/s', title: 'S', timespan: { startEarliest: '-0300', endLatest: '-0300' } }] })]);
  const s = await cmp(await oldNt(src(G)), inJson(src({ ...G, version: 'v2' })));
  assert.deepEqual([has(s, 'description-changed').count, has(s, 'years-one-out')?.examples[0]], [1, 'https://ex.org/s'], JSON.stringify(s.items));
  const lpf = async (y) => { const f = recordToFeature({ '@id': ID, label: 'P', attestations: [dated(1, '-0500', { sources: [{ title: 'S', timespan: { startEarliest: '-0300', endLatest: '-0300' } }] })] }, [], () => {}); return textFile(JSON.stringify({ type: 'FeatureCollection', '@context': 'https://raw.githubusercontent.com/LinkedPasts/linked-places-format/main/linkedplaces-context-v1.1.jsonld', features: [f] }).replace('"-0499"', `"${y[0]}"`).replace('-299', y[1]), 'v.geojson'); };
  const now = await lpf(['-0499', '-299']), was = await lpf(['-0500', '-300']);
  assert.equal(has(await cmp(now, now), 'years-one-out'), undefined);
  const l = await cmp(was, now);
  assert.equal(has(l, 'years-one-out')?.count, 1, JSON.stringify(l.items));
});
test('a revision refuses a version whose years BCE are a year out, rather than replace every one; and takes a correction', async () => {
  const rev = async (earlier, later) => { const e = env(); const r = await revise({ earlier: await detect([earlier]), later: await detect([later]), options: { reviewer: { name: 'R. Viewer' }, release: 'v2', date: '2026-12-23T12:00:00Z' } }, e); return { r, out: r.outputs.length, i: has(r.report, 'years-one-out') }; };
  const v1 = dataset(G, [dated(1, '-0500'), dated(3, '0050')]), v2 = dataset(G2, v1.spatialEntities[0].attestations);
  const bare = dataset(G2, v2.spatialEntities[0].attestations.map(({ '@id': _, ...a }) => { void _; return a; }));
  for (const [a, b, word] of [[await oldNt(v1), inJson(v2), 'previous'], [inJson(v1), await oldNt(v2), 'new'], [await oldNt(v1), inJson(bare), 'previous']]) {
    const x = await rev(a, b);
    assert.deepEqual([x.out, x.i?.severity], [0, 'error'], JSON.stringify(x.r.report.items));
    assert.match(x.i.message, new RegExp(`^The ${word} `));
  }
  // A source's own date is not in what an attestation says, and is refused all the same.
  const src = (g) => dataset(g, [dated(1, '0050', { sources: [{ '@id': 'https://ex.org/s', title: 'S', timespan: { startEarliest: '-0300', endLatest: '-0300' } }] })]);
  for (const [a, b] of [[await oldNt(src(G)), inJson(src(G2))], [inJson(src(G)), await oldNt(src(G2))]]) { const x = await rev(a, b); assert.deepEqual([x.out, x.i?.severity], [0, 'error'], JSON.stringify(x.r.report.items)); }
  const fine = await rev(textFile(await inNt(v1), 'v.nt'), inJson(v2)), corrected = await rev(inJson(v1), inJson(dataset(G2, [dated(1, '-0499'), dated(3, '0050')])));
  assert.ok(fine.out && !fine.i && !fine.r.report.counts.changed, JSON.stringify(fine.r.report.items));
  assert.ok(corrected.out && !corrected.i && corrected.r.report.counts.changed === 1, JSON.stringify(corrected.r.report.items));
});
test('a revision refuses years a year out in any record of a place given twice, and under an address given twice; and revises the same data written now', async () => {
  const rev = async (earlier, later) => { const r = await revise({ earlier: await detect([earlier]), later: await detect([later]), options: { reviewer: { name: 'R. Viewer' }, release: 'v2', date: '2026-12-23T12:00:00Z' } }, env()); return { r, out: r.outputs.length, errors: r.report.items.filter((i) => i.severity === 'error'), c: r.report.counts }; };
  const records = (g, ...l) => ({ ...dataset(g, []), spatialEntities: l.map((attestations) => ({ '@id': ID, label: 'P', attestations })) });
  const refused = (x, word, name) => { assert.deepEqual([x.out, x.errors.map((i) => i.kind)], [0, ['years-one-out']], `${name}: ${JSON.stringify(x.r.report.items)}`); assert.match(x.errors[0].message, new RegExp(`^The ${word} `), name); };
  const ce = dated(1, '0050'), bce = dated(2, '-0500'), other = dated(2, '-0300', { names: [{ toponym: 'Other' }] });
  // The date BCE is in the second record only, or under an address used twice: in one record, in both, for one thing or for two.
  for (const [name, ...l] of [['in the second record', [ce], [bce]], ['one attestation in both records', [ce, bce], [bce]], ['twice in the second', [ce], [bce, bce]], ['two things under one address', [ce], [bce, other]], ['the same, in two records', [ce, bce], [other]]]) {
    refused(await rev(await oldNt(records(G, ...l)), inJson(records(G2, ...l))), 'previous', name);
    refused(await rev(inJson(records(G, ...l)), await oldNt(records(G2, ...l))), 'new', name);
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

test('a stored year BCE is read as "500 BCE", with its month and day where it has them; every other date as it is stored', () => {
  for (const [x, said] of [['-0500', '500 BCE'], ['-0001', '1 BCE'], ['-12000', '12000 BCE'], ['-99999', '99999 BCE'], [-44, '44 BCE'],
    ['-0044-03', 'March 44 BCE'], ['-0044-03-15', '15 March 44 BCE'], ['-0500-12-01', '1 December 500 BCE'], ['-0044-03-15T12:00Z', '15 March 44 BCE, 12:00Z']]) assert.equal(displayDate(x), said, String(x));
  for (const x of ['0500', '1086', '1746-05', '1746-05-01', '1746-05-01T10:00:00Z', '12000', '0000', '-100000', '-575000000', '-0044-13', '-0044-03-00', '-500', 'c. 500 BCE', '']) assert.equal(displayDate(x), x, `${x} is left as it is`);
  assert.deepEqual([displayDate(1086), displayDate(undefined), displayDate(null)], ['1086', '', '']);
});

test('a range says the era once within it, and at both ends across it; of the common era it is as it was', () => {
  for (const [a, b, said] of [['-0500', '-0200', '500–200 BCE'], ['-0500', '-0500', '500 BCE'], ['-0050', '0070', '50 BCE–70 CE'], ['-0050', undefined, '50 BCE–'], ['-0050', '…', '50 BCE–…'],
    ['-0044-03-15', '-0043', '15 March 44 BCE–43 BCE'], ['-0044-03', '0014-08-19', 'March 44 BCE–0014-08-19'], [-50, 70, '50 BCE–70 CE'],
    ['1086', '1086', '1086–1086'], ['0100', '0200', '0100–0200'], ['1215-06-01', '1215-06-03', '1215-06-01–1215-06-03'], ['1086', null, '1086–'],
    ['-575000000', '-12000', '-575000000–-12000'], ['-575000000', '1900', '-575000000–1900']]) assert.equal(displayDates(a, b), said, `${a}, ${b}`);
  assert.equal(displayDates('-0500', '-0200', ' to '), '500 to 200 BCE');
  assert.deepEqual([displayEnds(-500, -200), displayEnds(-50, 70), displayEnds(100, 200)], [['500 BCE', '200 BCE'], ['50 BCE', '70 CE'], ['100', '200']]);
});

test('a label that only repeats the stored years is written as they are; the source\'s words are not touched', () => {
  for (const [l, a, b, said] of [['-0500', '-0500', '-0500', '500 BCE'], ['-500', '-0500', '-0500', '500 BCE'], ['-0500--0200', '-0500', '-0200', '500–200 BCE'], ['-500 to -200', '-0500', '-0200', '500–200 BCE'], ['-0050/0070', '-0050', '0070', '50 BCE–70 CE'], ['-0044-03-15', '-0044-03-15', '-0044-03-15', '15 March 44 BCE']]) assert.equal(displayLabel(l, a, b), said, l);
  for (const [l, a, b] of [['BC 144 - AD 99', '-0144', '0099'], ['-0499', '-0500', '-0500'], ['Augustan', '-0027', '0014'], ['1086', '1086', '1086'], ['500', '0500', '0500'], ['-0500', undefined, undefined], [null, '-0500', '-0500'], [undefined, '-0500', '-0500']]) assert.equal(displayLabel(l, a, b), l, String(l));
});

test('an EDTF date is ISO 8601\'s: -0499 is read as 500 BCE', () => {
  for (const [x, said] of [['-0499', '500 BCE'], ['-0499/-0199', '500–200 BCE'], ['0000/0014', '1 BCE–14 CE']]) assert.equal(displayEdtf(x), said);
  for (const x of ['-0499~', '1086/1100', '-04XX', '-0499/..', undefined]) assert.equal(displayEdtf(x), x);
});
