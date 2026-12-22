// Dates on their way to Linked Places Format (src/formats/lpf.js) say as much as the data does, and never
// more: "from 1300" is not "in 1300", and "until 1200" is not a start of 1200. Each absence asserted here
// stands beside something read from the same output.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import Ajv from 'ajv';
import Papa from 'papaparse';
import { readFileSync } from 'node:fs';
import { go, textFile, outText } from './engine.js';
import { featureToRecord, recordToFeature } from '../src/formats/lpf.js';
import { LOSS_TEXT } from '../src/engine/report.js';

const P = 'https://w3id.org/plato#';
const ID = 'https://example.org/place/dover';
const write = (attestations, more = {}) => { const losses = []; const f = recordToFeature({ '@id': ID, label: 'Dover', attestations, ...more }, [], (l) => losses.push(l)); return { f, losses, of: (k) => losses.filter((l) => l.kind === k) }; };
const read = (when) => featureToRecord({ '@id': ID, type: 'Feature', properties: { title: 'Dover' }, when }).attestations[0]?.timespans?.[0];
const BOUNDS = ['startEarliest', 'startLatest', 'endEarliest', 'endLatest'];
// What a timespan says once what follows from it is said too: it ends no earlier than it starts, and
// starts no later than it ends.
const meaning = (t) => { const o = { ...t }; if (o.endEarliest === undefined && o.startEarliest !== undefined) o.endEarliest = o.startEarliest; if (o.startLatest === undefined && o.endLatest !== undefined) o.startLatest = o.endLatest; return BOUNDS.map((k) => o[k]); };
const ajv = new Ajv({ strict: false, logger: false, validateFormats: false, unicodeRegExp: false });
const SCHEMA = JSON.parse(readFileSync('src/vendor/whg-lpf_v2.0.json', 'utf8'));
ajv.addSchema({ $id: 'https://whgazetteer.org/schema/csl-citation.json' });
ajv.addSchema(SCHEMA, 'lpf');
const whgTakes = ajv.compile({ $ref: 'lpf#/definitions/time/definitions/when' });

test('every combination of the four dates goes to LPF and back meaning the same, or is left out and reported', () => {
  let written = 0, left = 0;
  const years = { distinct: ['1200', '1250', '1300', '1350'], starts: ['1200', '1200', '1300', '1300'], single: ['1200', '1200', '1200', '1200'], ends: ['1200', '1300', '1300', '1300'] };
  for (const [name, ys] of Object.entries(years)) for (let mask = 1; mask < 16; mask++) {
    const t = Object.fromEntries(BOUNDS.map((k, i) => [k, ys[i]]).filter((_, i) => mask & (1 << i)));
    const { f, of } = write([{ timespans: [t] }]);
    const said = `${name} ${JSON.stringify(t)} -> ${JSON.stringify(f.when)}`;
    // Only a start's latest, or only an end's earliest, has no true LPF timespan.
    if (mask === 2 || mask === 4) { left++; assert.equal(f.when, undefined, said); assert.equal(of('lpf-date-open').length, 1, said); assert.ok(of('lpf-date-open')[0].value.endsWith(Object.values(t)[0]), said); continue; }
    written++;
    assert.equal(of('lpf-date-open').length, 0, said);
    assert.ok(f.when.timespans[0].start, `LPF requires a start: ${said}`);
    assert.ok(whgTakes(f.when), `${said}: ${JSON.stringify(whgTakes.errors)}`);
    assert.deepEqual(meaning(read(f.when)), meaning(t), said);
    // Read back, it has no date the data did not give, unless the single year of from and to.
    if (new Set(Object.values(t)).size > 1 || mask === 1 || mask === 8) assert.deepEqual(Object.keys(read(f.when)).filter((k) => !(k in t)), [], said);
  }
  assert.deepEqual([written, left], [52, 8]);
});

test('open dates are written open, and a single year as a single year', () => {
  const when = (t) => write([{ timespans: [t] }]).f.when.timespans[0];
  assert.deepEqual(when({ startEarliest: '1300' }), { start: { earliest: '1300' } });
  assert.deepEqual(when({ endLatest: '1200' }), { start: { latest: '1200' }, end: { latest: '1200' } });
  assert.deepEqual(when({ startEarliest: '1300', startLatest: '1300' }), { start: { in: '1300' }, end: { earliest: '1300' } });
  assert.deepEqual(when({ startEarliest: '1200', endLatest: '1300' }), { start: { earliest: '1200' }, end: { latest: '1300' } });
  assert.deepEqual(when({ startEarliest: '1086', endLatest: '1086' }), { start: { in: '1086' } });
  // Dates that contradict each other are written as they are.
  assert.deepEqual(when({ startEarliest: '1086', startLatest: '1090', endLatest: '1086' }), { start: { earliest: '1086', latest: '1090' }, end: { latest: '1086' } });
});

test('an open date with the source\'s words is reported once, with them', () => {
  const { f, losses } = write([{ timespans: [{ startLatest: '1250', sourceLabel: 'by 1250' }] }]);
  assert.equal(f.when, undefined);
  assert.deepEqual(losses.filter((l) => /^lpf-(date-open|undated)$/.test(l.kind)), [{ kind: 'lpf-date-open', value: 'by 1250: start no later than 1250' }]);
  assert.deepEqual(write([{ timespans: [{ sourceLabel: 'long ago' }] }]).of('lpf-undated').map((l) => l.value), ['long ago']);
});

test("a start with both its dates and no end is read as LPF says: the end is in the start's own interval", () => {
  const range = { earliest: '1200', latest: '1250' };
  const t = read({ timespans: [{ start: range }] });
  assert.deepEqual(t, { startEarliest: '1200', startLatest: '1250', endEarliest: '1200', endLatest: '1250' });
  assert.deepEqual(write([{ timespans: [t] }]).f.when.timespans, [{ start: range, end: range }]);
  // A start with only one of them says nothing of the end.
  assert.deepEqual(read({ timespans: [{ start: { earliest: '1200' } }] }), { startEarliest: '1200' });
  assert.deepEqual(read({ timespans: [{ start: { latest: '1250' } }] }), { startLatest: '1250' });
});

test('only one same year is written as a start alone; two equal ranges are both written', () => {
  const when = (t) => write([{ timespans: [t] }]).f.when.timespans[0];
  const range = { earliest: '1200', latest: '1250' };
  assert.deepEqual(when({ startEarliest: '1200', startLatest: '1250', endEarliest: '1200', endLatest: '1250' }), { start: range, end: range });
  assert.deepEqual(when({ startEarliest: '1200', startLatest: '1200', endEarliest: '1200', endLatest: '1200' }), { start: { in: '1200' } });
});

test('a table with an open date goes through LPF to the tables and the flat table still open, and nothing is said of dates it never gave', async () => {
  const csv = 'id,name,type,start,end,lat,lon\n1,Dover,town,1300,,51.1,1.3\n2,Hythe,town,,1200,51.0,1.1\n';
  const lpf = await go([textFile(csv, 'towns.csv')], 'convert', 'lpf');
  const text = outText(lpf.e, Object.keys(lpf.e.outs)[0]);
  const { e, report } = await go([textFile(text, 'towns.geojson')], 'convert', 'table-flat');
  const rows = Papa.parse(outText(e, Object.keys(e.outs)[0]).replace(/^\uFEFF/, ''), { header: true, skipEmptyLines: true }).data;
  assert.deepEqual(rows.map((r) => [r.label, r.start, r.end]), [['Dover', '1300', ''], ['Hythe', '', '1200']]);
  const tables = await go([textFile(text, 'towns.geojson')], 'convert', 'tables');
  assert.ok(tables.report.items.length, 'a control: the tables report something');
  for (const r of [report, tables.report]) assert.deepEqual(r.items.map((i) => i.kind).filter((k) => /four-date|date-open|date-exact/.test(k)), []);
});

test('a table with only a start, or only an end, keeps both open in every LPF output', async () => {
  const csv = 'id,name,type,start,end,lat,lon\n1,Dover,town,1300,,51.1,1.3\n2,Hythe,town,,1200,51.0,1.1\n3,Lydd,town,1086,1086,50.9,0.9\n';
  for (const target of ['lpf', 'lpf2', 'lpf-seq', 'lpf2-seq']) {
    const { e } = await go([textFile(csv, 'towns.csv')], 'convert', target);
    const text = outText(e, Object.keys(e.outs)[0]);
    const features = target.endsWith('seq') ? text.split('\n').map((l) => l.replace(/^\x1e/, '')).filter(Boolean).map((l) => JSON.parse(l)).filter((x) => x.type === 'Feature') : JSON.parse(text).features;
    const spans = (title) => { const out = new Set(); JSON.stringify(features.find((f) => f.properties.title === title), (k, v) => { if (k === 'timespans') out.add(JSON.stringify(v)); return v; }); return [...out].map((s) => JSON.parse(s)); };
    assert.deepEqual(spans('Dover'), [[{ start: { earliest: '1300' } }]], target);
    assert.deepEqual(spans('Hythe'), [[{ start: { latest: '1200' }, end: { latest: '1200' } }]], target);
    assert.deepEqual(spans('Lydd'), [[{ start: { in: '1086' } }]], target);
  }
});

test("a source's year is written only where the source is dated to one year", () => {
  const cited = (timespan) => { const w = write([{ names: [{ toponym: 'Dover' }], sources: [{ '@id': 'https://example.org/s', title: 'S', timespan }] }]); return [w.f.names[0].citations[0].year, w.losses.map((l) => l.key).filter(Boolean)]; };
  assert.deepEqual(cited({ startEarliest: '1086', endLatest: '1086' }), [1086, []]);
  assert.deepEqual(cited({ startEarliest: '1086' }), [undefined, ['source.timespan.startEarliest']]);
  assert.deepEqual(cited({ startEarliest: '1480', endLatest: '1485' }), [undefined, ['source.timespan.startEarliest', 'source.timespan.endLatest']]);
});

test("several dates of the place itself keep every label, and their certainty only where they agree", () => {
  const dated = (y, label, level) => ({ timespans: [{ startEarliest: y, endLatest: y, sourceLabel: label, ...(level ? { qualification: { certaintyLevel: P + level } } : {}) }] });
  const both = write([dated('1550', 'in the 16th c.', 'Uncertain'), dated('1750', 'in the 18th c.', 'Uncertain')]);
  assert.deepEqual(both.f.when, { timespans: [{ start: { in: '1550' } }, { start: { in: '1750' } }], label: 'in the 16th c.; in the 18th c.', certainty: 'uncertain' });
  assert.equal(both.of('lpf-when-certainty').length, 0);
  for (const other of [undefined, 'Certain']) {
    const mixed = write([dated('1550', 'in the 16th c.', 'Uncertain'), dated('1750', 'in the 18th c.', other)]);
    assert.equal('certainty' in mixed.f.when, false);
    assert.equal(mixed.f.when.timespans.length, 2);
    assert.deepEqual(mixed.of('lpf-when-certainty').map((l) => l.value), ['in the 16th c.; in the 18th c.']);
    // The same two dates in one attestation.
    const one = write([{ timespans: [...dated('1550', 'a', 'Uncertain').timespans, ...dated('1750', 'b', other).timespans] }]);
    assert.equal('certainty' in one.f.when, false);
    assert.equal(one.of('lpf-when-certainty').length, 1);
  }
});

test('the dates and sources of descriptions, depictions, links and feature classes are reported', () => {
  const S1 = { '@id': 'https://example.org/s1', title: 'First' }, S2 = { '@id': 'https://example.org/s2', title: 'Second' };
  const more = { timespans: [{ startEarliest: '1500', endLatest: '1600' }], sources: [S1, S2], citations: [{ source: S1, locator: 'p. 4' }] };
  const prop = (property, value) => ({ properties: [{ property, value }], ...more });
  const parts = { descriptions: prop('http://purl.org/dc/terms/description', 'A port'), depictions: prop('http://xmlns.com/foaf/0.1/depiction', 'https://example.org/i.jpg'), links: prop('http://www.w3.org/2000/01/rdf-schema#seeAlso', 'https://example.org/x'), fclasses: { types: [{ identifier: 'http://www.geonames.org/ontology#P', label: 'P' }], ...more } };
  for (const [part, a] of Object.entries(parts)) {
    const { f, of } = write([a]);
    assert.ok(part === 'fclasses' ? f.properties.fclasses.length : f[part].length, part);
    assert.deepEqual(of('lpf-part-date').map((l) => l.value), [`${ID}: ${part}`]);
    assert.deepEqual(of('lpf-part-source').map((l) => l.value), [`${ID}: ${part}`]);
  }
  // A control: a name has room for both, and a description for its one source's address.
  const name = write([{ names: [{ toponym: 'Dover' }], ...more }]);
  assert.equal(name.f.names[0].citations.length, 2);
  const plain = write([{ properties: [{ property: 'http://purl.org/dc/terms/description', value: 'A port' }], sources: [{ '@id': 'https://example.org/s1', title: 'https://example.org/s1' }] }]);
  assert.deepEqual(plain.f.descriptions, [{ value: 'A port', source: 'https://example.org/s1' }]);
  for (const w of [name, plain]) assert.deepEqual([...w.of('lpf-part-date'), ...w.of('lpf-part-source')], []);
  // Beside a name of the same attestation, which carries the date and the sources, nothing is lost.
  for (const a of Object.values(parts)) {
    const w = write([{ ...a, names: [{ toponym: 'Dover' }] }]);
    assert.equal(w.f.names[0].citations.length, 2);
    assert.ok(w.f.names[0].when);
    assert.deepEqual([...w.of('lpf-part-date'), ...w.of('lpf-part-source')], []);
  }
  // A type that is only a feature class carries neither.
  assert.equal(write([{ ...parts.descriptions, types: parts.fclasses.types }]).of('lpf-part-date').length, 2);
  // The sources of a date of the place itself.
  assert.deepEqual(write([{ ...more }]).of('lpf-part-source').map((l) => l.value), [`${ID}: when`]);
  for (const k of ['lpf-date-open', 'lpf-when-certainty', 'lpf-part-date', 'lpf-part-source']) assert.ok(LOSS_TEXT[k], k);
});
