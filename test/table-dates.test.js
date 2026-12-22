// Dates, sources and formulas in the two kinds of table (src/formats/flat.js, tables.js): what a column
// cannot say is reported, and the tables' own word "undated" is not read as a source's.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { unzipSync, strFromU8 } from 'fflate';
import Papa from 'papaparse';
import { go, textFile } from './engine.js';
import { FlatTable } from '../src/formats/flat.js';
import { recordToRows, rowToAttestation, tableIds, runsAsFormula } from '../src/formats/tables.js';
import { LOSS_TEXT } from '../src/engine/report.js';

const ID = 'https://example.org/place/dover';
const rec = (...attestations) => ({ '@id': ID, label: 'Dover', attestations });
const named = (more) => ({ names: [{ toponym: 'Dover' }], ...more });
const flat = (r) => { const losses = []; const t = new FlatTable({ loss: (l) => losses.push(l) }); t.record({ value: r }); const { header, rows } = t.table(); return { row: Object.fromEntries(header.map((h, i) => [h, rows[0][i]])), of: (k) => losses.filter((l) => l.kind === k).map((l) => l.value) }; };
const sheets = (r) => { const losses = []; const rows = recordToRows(r, { place: () => 'dover', source: () => 's' }, (l) => losses.push(l)); return { rows, of: (k) => losses.filter((l) => l.kind === k).map((l) => l.value) }; };

test('the flat table shows no start for "no later than", nor an end for "no earlier than", and says so', () => {
  const start = flat(rec(named({ timespans: [{ startLatest: '1250' }] })));
  assert.deepEqual([start.row.label, start.row.start, start.row.end], ['Dover', '', '']);
  assert.deepEqual(start.of('flat-date-open'), [`${ID}: start no later than 1250`]);
  assert.deepEqual(start.of('flat-date-in-words'), []);
  const end = flat(rec(named({ timespans: [{ startEarliest: '1100', endEarliest: '1200' }] })));
  assert.deepEqual([end.row.start, end.row.end], ['1100', '']);
  assert.deepEqual(end.of('flat-date-open'), [`${ID}: end no earlier than 1200`]);
  const whole = flat(rec(named({ timespans: [{ startEarliest: '1100', endLatest: '1200' }] })));
  assert.deepEqual([whole.row.start, whole.row.end, whole.of('flat-date-open')], ['1100', '1200', []]);
});

test('the flat table names a source once, given in full in one place and by its address in another', () => {
  const S = { '@id': 'https://example.org/s', title: 'Domesday Book' };
  for (const [sources, source] of [[[S, 'https://example.org/s2'], S['@id']], [['https://example.org/s', 'https://example.org/s2'], S]]) {
    assert.equal(flat(rec(named({ sources, citations: [{ source }] }))).row.source, 'Domesday Book; https://example.org/s2');
  }
  assert.equal(flat(rec(named({ sources: [S] }), named({ sources: [{ title: 'Rental' }, { title: 'Rental' }, S['@id']] }))).row.source, 'Domesday Book; Rental');
});

test('the tables report a start or an end known exactly, where from and to do not say it', () => {
  const exact = (t) => sheets(rec(named({ timespans: [t] }))).of('tables-date-exact');
  assert.deepEqual(exact({ startEarliest: '1950-01-01', startLatest: '1950-01-01' }), [ID]);
  assert.deepEqual(exact({ startEarliest: '1200', startLatest: '1200', endEarliest: '1300', endLatest: '1300' }), [ID]);
  assert.deepEqual(exact({ endEarliest: '1300', endLatest: '1300' }), [ID]);
  // One year in all four is what from and to say of a single year; and a range says no more than its two ends.
  assert.deepEqual(exact({ startEarliest: '1086', startLatest: '1086', endEarliest: '1086', endLatest: '1086' }), []);
  assert.deepEqual(exact({ startEarliest: '1200', endLatest: '1300' }), []);
  const { rows, of } = sheets(rec(named({ timespans: [{ startEarliest: '1200', startLatest: '1250' }] })));
  assert.deepEqual([rows.names[0].from, rows.names[0].to, of('four-date-bounds').length, of('tables-date-exact').length], ['1200', '', 1, 0]);
});

test('the date column says an open date is open', () => {
  const date = (t) => sheets(rec(named({ timespans: t ? [t] : [] }))).rows.names[0].date;
  assert.deepEqual([{ startEarliest: '1300' }, { endLatest: '1200' }, { startLatest: '1250' }, { startEarliest: '1200', endLatest: '1300' }, { startEarliest: '1300', sourceLabel: 'c. 1300' }, null].map(date),
    ['1300 or later', '1200 or earlier', 'start no later than 1250', '1200-1300', 'c. 1300', 'undated']);
});

test('a source\'s date column says an open date is open too', async () => {
  const S = (id, timespan) => ({ names: [{ toponym: 'Dover' }], sources: [{ '@id': `https://example.org/${id}`, title: id, timespan }] });
  const doc = { $schema: 'https://w3id.org/plato/schemas/place-centric.schema.json', profile: 'place-centric', gazetteer: { title: 'T' },
    spatialEntities: [rec(S('a', { startEarliest: '1300' }), S('b', { endLatest: '1200' }), S('c', { startEarliest: '1200', endLatest: '1300' }), S('d'))] };
  const { e } = await go([textFile(JSON.stringify(doc), 'a.json')], 'convert', 'tables');
  const rows = Papa.parse(strFromU8(unzipSync(Object.values(e.outs)[0][0])['sources.csv']), { header: true, skipEmptyLines: true }).data;
  assert.deepEqual(rows.map((r) => [r.title, r.date]), [['a', '1300 or later'], ['b', '1200 or earlier'], ['c', '1200-1300'], ['d', 'undated']]);
});

test('"undated" in the tables is no date, for a source and for a row; beside a year it is kept', () => {
  const src = { d: { source_id: 'd', title: 'Deed', date: 'undated' }, r: { source_id: 'r', title: 'Roll', date: 'undated', from: '1200' }, c: { source_id: 'c', title: 'Chart', date: 'c. 1600' } };
  const ids = tableIds('https://example.org/', (id) => src[id]);
  assert.deepEqual(ids.source('d'), { '@id': 'https://example.org/source/d', title: 'Deed', authorityType: 'source' });
  assert.deepEqual(ids.source('r').timespan, { sourceLabel: 'undated', startEarliest: '1200' });
  assert.deepEqual(ids.source('c').timespan, { sourceLabel: 'c. 1600' });
  const row = (date) => rowToAttestation('names', { name: 'Dover', date, source_id: 'd' }, ids);
  assert.deepEqual([row('undated').names[0].toponym, 'timespans' in row('undated')], ['Dover', false]);
  assert.deepEqual(row('c. 1086').timespans, [{ sourceLabel: 'c. 1086' }]);
  assert.deepEqual(rowToAttestation('relations', { relation_type: 'MemberOf', related_label: 'x', date: 'undated', duration: 'P2D', source_id: 'd' }, ids).timespans, [{ duration: 'P2D' }]);
});

test('a cell of the tables that a spreadsheet would run is written as it stands, and reported', async () => {
  const doc = { $schema: 'https://w3id.org/plato/schemas/place-centric.schema.json', profile: 'place-centric', gazetteer: { title: 'T' },
    spatialEntities: [{ '@id': ID, label: 'Dover', attestations: [{ names: [{ toponym: '=HYPERLINK("https://example.org")' }], notes: '-1.5', sources: [{ '@id': 'https://example.org/s', title: '@SUM(A1)' }], timespans: [{ startEarliest: '-0500', endLatest: '-0400' }] }] }] };
  const { e, report } = await go([textFile(JSON.stringify(doc), 'a.json')], 'convert', 'tables');
  const parts = Object.values(e.outs)[0], zip = unzipSync(parts[0]);
  assert.equal(Papa.parse(strFromU8(zip['names.csv']), { header: true }).data[0].name, '=HYPERLINK("https://example.org")');
  const i = report.items.find((x) => x.kind === 'tables-formula');
  // The span of years is one too: a spreadsheet works out -0500--0400, and shows -100.
  assert.deepEqual(i.examples.sort(), ['names.csv, date: -0500--0400', 'names.csv, name: =HYPERLINK("https://example.org")', 'sources.csv, title: @SUM(A1)']);
  // Once for each such cell of the files, and a warning: the value is there.
  const cells = Object.values(zip).flatMap((b) => Papa.parse(strFromU8(b)).data.flat()).filter(runsAsFormula);
  assert.deepEqual([i.count, i.severity], [cells.length, 'warning']);
  assert.equal(i.message, LOSS_TEXT['tables-formula']);
});
