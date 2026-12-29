// What a place's own row says of it, for the review to show (src/engine/krisis/evidence.js): read from the
// dataset made from the table as from the table itself, kept in the work file, and never in what is written.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { env, textFile } from './engine.js';
import { detect } from '../src/engine/input.js';
import { gather } from '../src/engine/krisis/match.js';
import { givenOf, isGiven, FACTS, FACT_CHARS } from '../src/engine/krisis/evidence.js';
import { newWork, startLookup, planLookup, WHG_SERVICE } from '../src/engine/krisis/lookup.js';
import { readWork, serialiseWork } from '../src/engine/krisis/work.js';
import { withinNote, chainOfNote } from '../src/engine/hermes/within.js';

const CSV = 'id,Place,County,First mentioned,Source,Notes\n1,Newton,Cheshire,1259,Pipe Roll,near Middlewich\n2,Newton,Lancashire,,Lay Subsidy,see https://example.org/n: a note\n3,Bare,,,,\n';
const COLUMNS = { id: 'id', Place: 'name', County: { field: 'within', level: 1 }, Source: 'source' };
const table = () => detect([textFile(CSV, 'places.csv')]);
const byLabel = (ps) => ps.map((p) => p.given);

test('evidence: the county, the other columns under their own headings and the source of each row, so that two places of one name are told apart; of a place with nothing else, its row alone', async () => {
  const g = await gather({ subjects: await table(), options: { columns: COLUMNS, base: 'https://example.org/' } }, env());
  assert.deepEqual(byLabel(g.places), [
    [['within', 'Cheshire'], ['First mentioned', '1259'], ['Notes', 'near Middlewich'], ['source', 'Pipe Roll']],
    [['within', 'Lancashire'], ['Notes', 'see https://example.org/n: a note'], ['source', 'Lay Subsidy']],
    [['row', '4']],   // (a row that names a source of its own cites that, and not its place in the file)
  ]);
});

test('evidence: the note that keeps a place\'s regions is read back by its own reader, without the place\'s name; no other line is', () => {
  const chain = [{ value: 'Lancashire' }, { value: 'Ashby' }];
  assert.deepEqual(chainOfNote(withinNote(chain, 'Newton'), 'Newton'), ['Lancashire', 'Ashby']);
  assert.deepEqual(chainOfNote(withinNote(chain), 'Newton'), ['Lancashire', 'Ashby']);
  assert.equal(chainOfNote('Within: Lancashire', 'Newton'), null);
});

test('evidence: dates, a description and free notes; what is denied, the table given as its own source, and what is over the limit are left out', () => {
  const r = { label: 'Newton', attestations: [
    { timespans: [{ sourceLabel: 'c. 1212', startEarliest: '1212' }, { startEarliest: '1212', endLatest: '1259' }, { startEarliest: '1300' }], properties: [{ property: 'http://purl.org/dc/terms/description', value: 'A vill.' }],
      notes: `Seen by me\nhttps://example.org/x\n${withinNote([{ value: 'Cheshire' }], 'Newton')}`, citations: [{ source: { title: 'places.csv' }, locator: 'row 3, f. 12' }, { source: { title: 'Pipe Roll' }, locator: 'm. 4' }] },
    { negated: true, notes: 'Not: this' }] };
  assert.deepEqual(givenOf(r), [['row', '3'], ['within', 'Cheshire'], ['date', 'c. 1212'], ['date', '1212 to 1259'], ['date', 'from 1300'], ['description', 'A vill.'], ['note', 'Seen by me'], ['note', 'https://example.org/x'], ['source', 'Pipe Roll, m. 4']]);
  // A cell of several lines is one fact, under its own heading; and the values of a column with none are a note, with no stray colon.
  assert.deepEqual(givenOf({ attestations: [{ notes: 'Notes: a line\nbreak in here\n: check\nFolio: 3' }] }), [['Notes', 'a line break in here'], ['note', 'check'], ['Folio', '3']]);
  const many = givenOf({ attestations: [{ notes: Array.from({ length: 20 }, (_, i) => `H${i}: ${'x'.repeat(500)}`).join('\n'), citations: [{ source: { title: 'Pipe Roll' } }] }] });
  assert.equal(many.length, FACTS);
  assert.equal(many[0][1].length, FACT_CHARS);
  assert.deepEqual(many.at(-1), ['source', 'Pipe Roll']);
  // L1: the row the file gives is beside the facts, not in the place of one: the source is still there.
  const inFile = givenOf({ attestations: [{ notes: Array.from({ length: 20 }, (_, i) => `H${i}: x${i}`).join('\n'), citations: [{ source: { title: 'places.csv' }, locator: 'row 3' }, { source: { title: 'Pipe Roll' } }] }] });
  assert.deepEqual([inFile[0], inFile.length, inFile.at(-1)], [['row', '3'], FACTS + 1, ['source', 'Pipe Roll']]);
  assert.deepEqual(givenOf({}), []);
});

test('evidence: a lookup keeps it in the work file, which is read back with it; one written before has none and is read; one that is not pairs of words is refused', async () => {
  const g = await gather({ subjects: await table(), options: { columns: COLUMNS, base: 'https://example.org/' } }, env());
  const work = newWork(g.subjects);
  startLookup(work, { service: WHG_SERVICE, parameters: {}, plan: planLookup({ places: g.places, options: {} }) });
  const [one] = g.places, read = await readWork(serialiseWork(work));
  assert.deepEqual(read.places[one.iri].given, one.given);
  // Nothing of it goes to the service: the queries sent are the names.
  assert.ok(!JSON.stringify(work.lookups[0].queries).includes('Middlewich'));
  delete work.places[one.iri].given;
  assert.equal((await readWork(serialiseWork(work))).places[one.iri].given, undefined);
  work.places[one.iri].given = [{ no: 1 }];
  await assert.rejects(async () => readWork(serialiseWork(work)), /not given as pairs of words/);
  assert.equal(isGiven([['a', 'b']]), true);
});

test('evidence: a date BCE is in words, though the table wrote -499 (ISO 8601\'s year for 500 BCE); one in the source\'s words, or of the common era, as it is written', () => {
  const said = (t) => givenOf({ attestations: [{ timespans: [t] }] }).filter(([k]) => k === 'date').map(([, v]) => v).join();
  assert.equal(said({ startEarliest: '-0499', endLatest: '-0499', sourceLabel: '-499' }), '500 BCE');
  assert.equal(said({ startEarliest: '0000', endLatest: '0000', sourceLabel: '0' }), '1 BCE');
  assert.equal(said({ startEarliest: '-0499', endLatest: '-0199' }), '500 to 200 BCE');
  assert.equal(said({ startEarliest: '-0499' }), 'from 500 BCE');
  assert.equal(said({ endLatest: '-0043-03-15' }), 'until 15 March 44 BCE');
  assert.equal(said({ startEarliest: '-0026', endLatest: '0014', sourceLabel: 'Augustan' }), 'Augustan');
  assert.equal(said({ startEarliest: '1212', endLatest: '1259' }), '1212 to 1259');
});
