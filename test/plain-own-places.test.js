// Map your data counts, lists and gives back the scholar's own places (December 2026, a newcomer's walk of it: N8, N9, N10):
// the regions made of a column of theirs are no rows of their table. Every absence is asserted beside a presence.
import test from 'node:test';
import assert from 'node:assert/strict';
import Papa from 'papaparse';
import { env, go, textFile } from './engine.js';
import { detect } from '../src/engine/input.js';
import { load } from '../src/engine/chora/store.js';
import * as P from '../src/engine/plain.js';
import { onTheMap } from '../src/engine/plain-steps.js';
import { summary } from '../src/engine/words.js';

const W = 'https://w3id.org/whg/id/place:gn:';
const table = () => textFile('Site name,County ,Parish\nWells,Som,A\nBath,Som,\nEly,,\n', 'mine.csv');
const columns = (more) => ({ 'Site name': 'name', 'County ': 'within', Parish: more ? 'within' : 'note', '(row number)': 'id' });
/** The table's dataset, its regions made of its columns, with `matches` ({ label: [record] }) recorded on the places of those labels. */
async function dataset(cols, matches = {}) {
  const doc = JSON.parse(Object.values((await go([table()], 'convert', 'plato-json', { columns: cols, standInRegions: true })).e.outs)[0].join(''));
  for (const e of doc.spatialEntities) for (const iri of matches[e.label] || []) e.attestations.push({ contributor: { name: 'A Reviewer' }, identities: [{ subject: e['@id'], object: W + iri, identityType: 'exactMatch' }] });
  return textFile(JSON.stringify(doc), 'mine.json');
}
const flat = async (doc, cols, names) => { const r = await go([doc], 'convert', 'table-flat', { ownTable: { files: [table()], columns: cols, names } }); return { report: r.report, rows: Papa.parse(Object.values(r.e.outs)[0].join('').replace(/^\ufeff/, ''), { skipEmptyLines: true }).data }; };

test('N9, N8: the spreadsheet has the table’s rows alone, each with what its region was matched to, and the match by its record’s name', async () => {
  const doc = await dataset(columns(false), { Wells: ['1'], Som: ['2'] });
  const { rows: [head, ...rows], report } = await flat(doc, columns(false), { [`${W}1`]: 'Wells, city', [`${W}2`]: 'Somerset' });
  assert.deepEqual(head.slice(0, 11), ['Site name', 'County ', 'Parish', 'matched to', 'match link', 'gazetteer', 'latitude', 'longitude', 'matched by', 'region matched to', 'region link']);
  assert.deepEqual(rows.map((r) => r[0]), ['Wells', 'Bath', 'Ely']);
  assert.deepEqual(rows[0].slice(3, 6), ['Wells, city', `${W}1`, 'World Historical Gazetteer']);
  assert.deepEqual(rows.map((r) => [r[9], r[10]]), [['Somerset', `${W}2`], ['Somerset', `${W}2`], ['', '']]);
  assert.ok(!head.includes('is a region'));
  assert.equal(report.counts['table rows'], 3);
  assert.equal(report.items.find((i) => i.kind === 'flat-no-match-recorded').count, 2, 'the regions are not counted among those with no match');
  // A record whose name is not known is told by its address; and where no region was matched there are no columns for them.
  const bare = (await flat(await dataset(columns(false), { Wells: ['1'] }), columns(false))).rows;
  assert.equal(bare[1][3], `${W}1`); assert.ok(!bare[0].some((h) => /^region/.test(h)));
});
test('N9: with regions at two levels, each level has its two columns, under the heading it was given', async () => {
  const doc = await dataset(columns(true), { Som: ['2'], 'A (Som)': ['3'] });
  const { rows: [head, ...rows] } = await flat(doc, columns(true), { [`${W}2`]: 'Somerset', [`${W}3`]: 'Aller' });
  const at = head.indexOf('County matched to');
  assert.deepEqual(head.slice(at, at + 4), ['County matched to', 'County link', 'Parish matched to', 'Parish link']);
  assert.deepEqual(rows.map((r) => r.slice(at, at + 4)), [['Somerset', `${W}2`, 'Aller', `${W}3`], ['Somerset', `${W}2`, '', ''], ['', '', '', '']]);
});
test('N9: the check, the decisions saved and the map count the places alone; the tools’ own words still say the regions', async () => {
  const { report } = await go([table()], 'check', undefined, { columns: columns(false), standInRegions: true });
  assert.equal(report.counts.places, 4); assert.equal(P.ownPlaces(report).counts.places, 3);
  assert.match(summary(P.ownPlaces(report), 'check').counted, /^Read 3 rows?, 3 places, |3 places,/); assert.doesNotMatch(summary(P.ownPlaces(report), 'check').counted, /region/);
  assert.match(summary(report, 'check').counted, /4 places \(1 of them a region\)/);
  const counts = { attestations: 1, relations: 1, places: 4, regions: 1, versionCheck: { earlier: 8, later: 9, added: 1 } };
  assert.match(P.decisionsSummary({ counts }).counted, /Your 3 places, and the region they are in, had 8 statements/);
  assert.match(P.decisionsSummary({ counts: { ...counts, regions: 2 } }).counted, /Your 2 places, and the 2 regions they are in, had/);
  // The regions matched are said apart from the places matched.
  assert.match(P.decisionsSummary({ counts: { ...counts, attestations: 5, relations: 5, regionRelations: 4 } }).counted, /^Saved 5 decisions: 1 match accepted, 4 regions matched\. /);
  assert.match(P.decisionsSummary({ counts: { ...counts, attestations: 4, relations: 4, regionRelations: 4 } }).counted, /^Saved 4 decisions: 4 regions matched\. /);
  // The dataset made of the table, checked again later, still knows which of its places are regions.
  const later = (await go([await dataset(columns(true))], 'check')).report;
  assert.deepEqual([later.counts.places, later.counts.regions, P.ownPlaces(later).counts.places], [5, 2, 3]);
  const { default: init } = await import('@sqlite.org/sqlite-wasm'), sqlite = await init();
  const store = await load(await detect([await dataset(columns(false))]), await env(), new sqlite.oo1.DB(':memory:'));
  try {
    assert.equal(store.loaded.places, 4); assert.deepEqual(store.loaded.own, { places: 3, withGeometry: 0, unlocated: ['Wells', 'Bath', 'Ely'] });
    assert.match(onTheMap({ total: store.loaded.own.places, located: 0, names: store.loaded.own.unlocated }), /3 without a location: Wells, Bath, Ely\.$/);
    const labels = (r) => [r.total, r.items.map((p) => p.label), r.next === null];
    assert.deepEqual(labels(store.search('')), [4, ['Som', 'Wells', 'Bath', 'Ely'], true]);
    assert.deepEqual(labels(store.search('', { own: true })), [3, ['Wells', 'Bath', 'Ely'], true]);
    assert.deepEqual(labels(store.search('', { own: true, limit: 2 })), [3, ['Wells', 'Bath'], false]);
    assert.deepEqual([labels(store.search('som')), labels(store.search('som', { own: true }))], [[1, ['Som'], true], [0, [], true]]);
    assert.deepEqual([labels(store.search('so')), labels(store.search('so', { own: true }))], [[1, ['Som'], true], [0, [], true]]);
    assert.deepEqual(labels(store.search('wel', { own: true })), [1, ['Wells'], true]);
  } finally { store.close(); }
});
test('N10: once the regions are taken, the check does not say that they are not used', async () => {
  const kinds = async (standInRegions) => (await go([table()], 'check', undefined, { columns: columns(false), standInRegions })).report.items.map((i) => i.kind);
  assert.ok((await kinds(undefined)).includes('generic-within-no-base'), 'the control: not taken, it is said');
  assert.ok(!(await kinds(true)).includes('generic-within-no-base'));
});
