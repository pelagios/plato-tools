// Chronos over a column of dates (src/engine/chronos/): what is written for each row, and that nothing is settled that the words do not settle.
// The reader is the real one, with the real tables; each rule is tried where it holds and where it does not.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as chronos from '../chronos/js/chronos.mjs';
import { ADDED, bounds, covering, readColumn, rowOptions, questionKey, tally, added, table, headingsFor, likelyColumn, isoBefore1583 } from '../src/engine/chronos/column.js';
import { openDates, asCsv, savedName, plainDate } from '../src/engine/chronos/file.js';
import { detect } from '../src/engine/input.js';
import { mappingOf } from '../src/engine/hermes/generic.js';
import { workbookFile } from './workbooks.js';

await chronos.load();
const with_ = { read: chronos.read, places: chronos.places(), yearStyles: chronos.yearStyles() };
const readAll = (rows, o = {}) => readColumn(rows, { column: 'date', ...with_, ...o });
const one = (text, options = {}) => { const r = chronos.read(text, options).readings; assert.equal(r.length, 1, `${text}: ${r.length} readings`); return r[0]; };
/** The row written for one wording. */
const row = async (text, choices = new Map(), o = {}) => { const { items, questions } = await readAll([{ date: text }], o); return added(items[0], questions, choices, 'v'); };

test('a day is written in ISO 8601, in the Gregorian calendar carried back; a whole year or month of the source is written as that year or month', () => {
  const b = (text, o) => { const { earliest, latest } = bounds(one(text, o)); return [earliest, latest]; };
  assert.deepEqual(b('23 August 1338'), ['1338-08-31', '1338-08-31'], 'a day of the Julian calendar, eight days on');
  assert.deepEqual(b('12 May 1999'), ['1999-05-12', '1999-05-12'], 'a day of the Gregorian calendar, as it is');
  assert.deepEqual(b('June 1215'), ['1215-06', '1215-06']);
  assert.deepEqual(b('1212', { year_begins: '01-01' }), ['1212', '1212']);
  assert.deepEqual(b('1752', {}), ['1752', '1752'], 'a year in which the calendar changed is the year');
  assert.deepEqual(b('September 1752'), ['1752-09', '1752-09']);
  assert.deepEqual(b('12 Edward III'), ['1338-02-02', '1339-02-01'], 'a king\'s year is not a calendar year: its days');
  // A year begun on another day is not the calendar's year, whatever its number.
  const lady = chronos.read('1212').readings.find((r) => r.date_from === '1212-03-25');
  assert.deepEqual(bounds(lady), { earliest: '1212-04-01', latest: '1213-03-31' });
});
test('bounds: months of 28, 29, 30 and 31 days, and near misses that stay days', () => {
  const j = (date_from, date_to, calendar = 'julian', calendar_to = calendar) => bounds({ date_from, date_to, calendar, calendar_to, iso_from: 'F', iso_to: 'T' });
  assert.deepEqual(j('1300-02-01', '1300-02-29'), { earliest: '1300-02', latest: '1300-02' }, '1300 is a leap year in the Julian calendar');
  assert.deepEqual(j('1300-02-01', '1300-02-28'), { earliest: 'F', latest: 'T' });
  assert.deepEqual(j('1900-02-01', '1900-02-28', 'gregorian'), { earliest: '1900-02', latest: '1900-02' }, 'and 1900 is none in the Gregorian');
  assert.deepEqual(j('1300-04-01', '1300-05-31'), { earliest: '1300-04', latest: '1300-05' });
  assert.deepEqual(j('1300-04-02', '1300-04-30'), { earliest: 'F', latest: 'T' });
  assert.deepEqual(j('1300-01-01', '1301-12-31'), { earliest: '1300', latest: '1301' });
  assert.deepEqual(j('-0043-01-01', '-0043-12-31'), { earliest: '-0043', latest: '-0043' }, '44 BC, counted as ISO 8601 counts');
  assert.deepEqual(j('1700-03-01', '1700-03-31', 'swedish'), { earliest: 'F', latest: 'T' }, 'Sweden\'s own calendar is not taken for the Julian');
});

test('several readings are never settled silently: no day until one is chosen, or all are covered', async () => {
  const waiting = await row('1212');
  assert.deepEqual([waiting.earliest, waiting.latest, waiting.date_status, waiting.date_readings], ['', '', 'to be chosen', '2']);
  assert.match(waiting.date_problem, /fit 2 readings, and none has been chosen: /);
  const key = questionKey('1212', {});
  const second = await row('1212', new Map([[key, 1]]));
  assert.deepEqual([second.earliest, second.latest, second.date_problem], ['1212-04-01', '1213-03-31', '']);
  assert.match(second.date_explanation, /^Reading 2 of 2, chosen by the person who read the table\./);
  const all = await row('1212', new Map([[key, 'all']]));
  assert.deepEqual([all.earliest, all.latest], ['1212', '1213-03-31']);
  assert.match(all.date_in_full, /; or /);
  await assert.rejects(row('1212', new Map([[key, 7]])), /there is no reading 7/);
});
test('what covers several readings runs from the first day of any to the last of any, whatever their order', () => {
  const r = (a, b, n) => ({ date_from: a, date_to: a, calendar: 'gregorian', calendar_to: 'gregorian', iso_from: a, iso_to: b, jdn_from: n, jdn_to: n + 5 });
  assert.deepEqual(covering([r('1500-05-05', '1500-05-10', 50), r('1500-01-05', '1500-01-10', 10), r('1500-09-05', '1500-09-10', 90)]), { earliest: '1500-01-05', latest: '1500-09-10' });
});
test('a date that cannot be read keeps its words and the reason, and an empty cell adds nothing', async () => {
  const no = await row('23/08/1338');
  assert.deepEqual([no.earliest, no.latest, no.date_as_written, no.date_status], ['', '', '23/08/1338', 'not read']);
  assert.match(no.date_problem, /either order/);
  assert.ok(Object.values(await row('   ')).every((v) => v === ''));
});
test('the source\'s own words, its own calendar and the assumptions stand beside the days', async () => {
  const r = await row('Monday before St  Bartholomew, 12 Edward III');
  assert.equal(r.date_as_written, 'Monday before St Bartholomew, 12 Edward III');
  assert.equal(r.date_calendar, 'Julian');
  assert.match(r.date_in_full, /17 August 1338/); assert.equal(r.earliest, '1338-08-25');
  assert.equal(r.chronos_version, 'v'); assert.equal(r.date_status, 'verified');
});

test('a column can say what each row is read with; what is not understood stops the row, and is not passed over', async () => {
  const o = { given: { place: 'england', home: 'england' }, from: { place: 'where', year_begins: 'style' } };
  const said = (r) => rowOptions(r, { ...with_, ...o });
  const sweden = with_.places.find((p) => p.id === 'sweden');
  assert.equal(said({ where: sweden.name.toUpperCase() }).options.place, 'sweden');
  assert.equal(said({ where: '' }).options.place, 'england', 'an empty cell leaves the table\'s');
  assert.match(said({ where: 'Atlantis' }).problem, /“Atlantis”, in the column “where”, is not a place/);
  for (const name of ['03-25', 'on 25 March (Lady Day)', '25 March (Lady Day)']) assert.equal(said({ style: name }).options.year_begins, '03-25', name);
  assert.match(said({ style: 'some day' }).problem, /not a way of beginning the year/);
  const { items, questions } = await readAll([{ date: '1700', where: 'sweden' }, { date: '1700', where: 'Atlantis' }, { date: '2 February 1700', where: '' }], o);
  assert.equal(questions.get(items[0].key).options.place, 'sweden');
  assert.equal(added(items[1], questions, new Map(), 'v').date_status, 'not read');
  for (const [name, good, bad] of [['fair', 'yes', 'perhaps'], ['law_term', '0', '2'], ['year_given', '1471', 'c. 1471']]) {
    const f = { ...with_, from: { [name]: 'x' } };
    assert.ok(name in rowOptions({ x: good }, f).options, name);
    assert.ok(rowOptions({ x: bad }, f).problem, `${name}: ${bad}`);
  }
});
test('the same words read in the same way are one question; read in another way, they are another', async () => {
  const rows = [{ date: '1212' }, { date: ' 1212 ' }, { date: '1212', style: '01-01' }, { date: '' }, { date: 'x' }];
  const r = await readAll(rows, { from: { year_begins: 'style' } });
  assert.equal([...r.questions.values()].filter((q) => q.text === '1212').length, 2);
  assert.deepEqual(tally(r), { rows: 5, empty: 1, read: 1, toChoose: 2, refused: 1, questions: 1 });
  assert.equal(tally(r, new Map([[questionKey('1212', {}), 0]])).toChoose, 0);
});
test('the reading stops when the page says so, and else goes on', async () => {
  const rows = Array.from({ length: 5 }, () => ({ date: '1300' }));
  assert.equal(await readAll(rows, { pause: 2, breathe: (n) => n < 4 }), null);
  assert.equal((await readAll(rows, { pause: 2, breathe: () => true })).items.length, 5);
});

test('the table comes back whole, with the columns after its own, and none of its own written over', async () => {
  const headers = ['ref', 'Earliest', 'date'], rows = [{ ref: '1', Earliest: 'mine', date: '1 May 1300' }, { ref: '2', Earliest: '', date: '' }];
  const t = table(headers, rows, await readAll(rows), new Map(), 'v');
  assert.deepEqual(t.fields.slice(0, 5), ['ref', 'Earliest', 'date', 'earliest_2', 'latest']);
  assert.deepEqual(t.data[0].slice(0, 5), ['1', 'mine', '1 May 1300', '1300-05-09', '1300-05-09']);
  assert.equal(new Set(headingsFor(headers).concat(headers).map((h) => h.toLowerCase())).size, headers.length + ADDED.length);
  assert.throws(() => table(headers, rows.slice(1), { items: [{}, {}], questions: new Map() }, new Map(), 'v'), /1 rows, and 2 read/);
});
test('the column of dates is found by its heading, or by what is in it, and else by nobody', () => {
  const sample = [{ a: '1', b: '1 May 1300', Date: 'x' }, { a: '2', b: 'St Bartholomew, 12 Edward III', Date: '' }];
  assert.equal(likelyColumn(['a', 'b', 'Date'], sample, chronos.read), 'Date');
  assert.equal(likelyColumn(['a', 'b'], sample, chronos.read), 'b');
  assert.equal(likelyColumn(['a'], sample, chronos.read), null);
});
test('days written in figures before 1583 are counted, since they are read in the source\'s calendar', async () => {
  const { questions } = await readAll([{ date: '1338-08-23' }, { date: '1338-08-23' }, { date: '1999-08-23' }, { date: '23 August 1338' }]);
  assert.equal(isoBefore1583(questions), 2);
});

const CSV = 'id,name,date\r\n1,Oxford,"Monday before St Bartholomew, 12 Edward III"\r\n2,Bath,1212\r\n3,Wells,23/08/1338\r\n4,Ely,\r\n';
test('a CSV file and a workbook are opened alike, and what is no table is refused', async () => {
  const csv = await openDates(new File([CSV], 'deeds.csv'));
  assert.deepEqual([csv.headers, csv.rows.length], [['id', 'name', 'date'], 4]);
  const book = await openDates(workbookFile([['Deeds', [['id', 'date'], ['1', '1 May 1300']]], ['Other', [['when'], ['1400']]]], 'deeds.xlsx'), { sheet: 'Other' });
  assert.deepEqual([book.sheets, book.sheet, book.headers], [['Deeds', 'Other'], 'Other', ['when']]);
  await assert.rejects(openDates(new File(['{"type":"FeatureCollection","features":[]}'], 'x.json')), /not a table that Chronos can read/);
  assert.equal(savedName('my.deeds.xlsx'), 'my.deeds-dates.csv');
});
test('what Chronos writes, Map your data takes: earliest and latest are the dates, and nothing else added is', async () => {
  const { headers, rows } = await openDates(new File([CSV], 'deeds.csv'));
  const text = asCsv(table(headers.filter((h) => h !== 'date').concat('date'), rows, await readAll(rows), new Map(), 'v'));
  const { mapping } = await mappingOf(await detect([new File([text], 'deeds-dates.csv')]));
  assert.equal(mapping.earliest, 'start'); assert.equal(mapping.latest, 'end');
  assert.deepEqual(ADDED.filter((k) => ['start', 'end'].includes(mapping[k])), ['earliest', 'latest']);
});

test('the columns Chronos adds are read alike wherever they are met: why a date was read so is a note, what says it again is left out; and not in a table Chronos has not read', async () => {
  const { headers, rows } = await openDates(new File([CSV], 'deeds.csv'));
  const fields = async (text) => (await mappingOf(await detect([new File([text], 't.csv')]))).mapping;
  const m = await fields(asCsv(table(headers, rows, await readAll(rows), new Map(), 'v')));
  for (const k of ['date_explanation', 'date_assumptions', 'date_problem', 'chronos_version']) assert.equal(m[k], 'note', k);
  for (const k of ['date_as_written', 'date_in_full', 'date_calendar', 'date_status', 'date_readings']) assert.equal(m[k], 'skip', k);
  assert.equal((await fields('name,date_status\nRye,certain\n')).date_status, 'note', 'a heading of the user\'s own is not taken for one of these');
  const twice = await fields('name,date_status,date_status_2,chronos_version_2\nRye,a,b,v\n');
  assert.deepEqual([twice.date_status_2, twice.chronos_version_2], ['skip', 'note']);
});

test('years and ISO dates taken as they stand: their own bounds, Chronos not asked; without that, 1212 is a question', async () => {
  const rows = ['1212', '1300-05-04', '1212-1259', '12 Edward III', ''].map((date) => ({ date }));
  const kept = await readAll(rows, { plain: plainDate }), days = (r) => rows.map((_, i) => { const a = added(r.items[i], r.questions, new Map(), 'v'); return [a.earliest, a.latest, a.date_status]; });
  assert.deepEqual(days(kept).slice(0, 3), [['1212', '1212', 'as it stands'], ['1300-05-04', '1300-05-04', 'as it stands'], ['1212', '1259', 'as it stands']]);
  assert.equal(days(kept)[3][0], '1338-02-02', 'and what is no plain year is read by Chronos');
  assert.equal(kept.questions.size, 1);
  assert.deepEqual(tally(kept, new Map()), { rows: 5, empty: 1, read: 4, toChoose: 0, refused: 0, questions: 0 });
  assert.equal(added(kept.items[0], kept.questions, new Map(), 'v').date_explanation, 'A year or ISO date, taken as it stands.');
  assert.equal(days(await readAll(rows))[0][2], 'to be chosen');
});

test('the example shown beside a date column is its first value that is no plain year, and there is none where all are', async () => {
  const worded = async (text) => (await mappingOf(await detect([new File([text], 't.csv')]))).worded;
  assert.equal((await worded('name,date\nRye,1212\nHull,12 Edward III\n')).date, '12 Edward III');
  assert.equal((await worded('name,date\nRye,1212\nHull,1300-05-04\n')).date, undefined);
});

test('rows left out are left out of the dates too, and the headings may be in a row of their own', async () => {
  const { rows, headers } = await openDates(new File(['Deeds of Kent\nname,date\nRye,1212\nHull,1213\n'], 'k.csv'), { headingRow: 2 });
  assert.deepEqual([headers, rows.length], [['name', 'date'], 2]);
});

const CLI = fileURLToPath(new URL('../bin/plato-tools.mjs', import.meta.url));
const cli = (args, input) => spawnSync(process.execPath, [CLI, 'dates', ...args], { encoding: 'utf8', input });
test('the command line: a table to a file, the rows still to settle said and the exit code 1; choices; one date; JSON Lines', () => {
  const dir = mkdtempSync(join(tmpdir(), 'chronos-'));
  try {
    writeFileSync(join(dir, 'deeds.csv'), CSV);
    const args = [join(dir, 'deeds.csv'), '--column', 'date', '--out', dir];
    const r = cli(args);
    assert.equal(r.status, 1, r.stderr);
    assert.match(r.stderr, /4 rows: 1 read, 1 to be chosen, 1 not read, 1 empty/);
    const out = readFileSync(join(dir, 'deeds-dates.csv'), 'utf8');
    assert.match(out, /1338-08-25,1338-08-25/); assert.match(out, /23\/08\/1338,,,/);
    assert.equal(cli(args).status, 2, 'a file that is there is not written over');
    assert.match(cli([...args, '--overwrite', '--several', 'all']).stderr, /2 read, 0 to be chosen/);
    assert.match(cli([...args, '--overwrite', '--year-begins', '01-01']).stderr, /2 read, 0 to be chosen/);
    assert.equal(cli([join(dir, 'deeds.csv'), '--column', 'when']).status, 2);
    writeFileSync(join(dir, 'plain.csv'), 'name,date\nRye,1212\nHull,12 Edward III\n');
    const plain = [join(dir, 'plain.csv'), '--column', 'date', '--out', dir, '--overwrite'];
    assert.match(cli(plain).stderr, /1 read, 1 to be chosen/);
    const keeps = cli([...plain, '--keep-plain']);
    assert.match(keeps.stderr, /2 read, 0 to be chosen/); assert.equal(keeps.status, 0);
    assert.equal(cli([...args, '--place', 'atlantis', '--overwrite']).status, 2);
    const lines = cli(['--json-lines'], '{"text":"1212","options":{"year_begins":"01-01"}}\n\n{"text":"nonsense"}\n');
    const [a, b] = lines.stdout.trim().split('\n').map((l) => JSON.parse(l));
    assert.deepEqual([a.readings.length, a.readings[0].date_from], [1, '1212-01-01']); assert.ok(b.refusal);
    assert.equal(lines.status, 0);
    assert.equal(cli(['--json-lines'], 'not json\n').status, 2);
    const single = cli(['--read', 'eve of St Bartholomew, 12 Edward III']);
    assert.match(single.stdout, /1338-08-31/); assert.equal(single.status, 0);
  } finally { rmSync(dir, { recursive: true }); }
});
