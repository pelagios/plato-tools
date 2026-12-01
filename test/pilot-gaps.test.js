// What an editor's index of places in a text needed (a pilot, December 2026): a column for where in the source
// a statement is found, the row's language on its other names, the lookup's Scope on the command line (only
// Pleiades), help for one command, and a match written at the gazetteer's own address.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { authorityAddress, recordToFeature } from '../src/formats/lpf.js';

const CLI = fileURLToPath(new URL('../bin/plato-tools.mjs', import.meta.url));
const ENV = Object.fromEntries(Object.entries(process.env).filter(([k]) => k !== 'WHG_TOKEN'));
const run = (args) => spawnSync(process.execPath, [CLI, ...args], { env: ENV, encoding: 'utf8' });
const dir = mkdtempSync(join(tmpdir(), 'plato-tools-gaps-'));
const file = (name, text) => { const p = join(dir, name); writeFileSync(p, text); return p; };
process.on('exit', () => rmSync(dir, { recursive: true, force: true }));

const TABLE = [
  'id,name,alternative names,language,source,locator',
  'Athenae,Athenis,Athenienses;Atheniensium@la,la,"Vitruvius, De architectura",1.6.4',
  'Athenae,Ἀθῆναι,,grc,"Vitruvius, De architectura",',
].join('\n') + '\n';

test('a column headed locator is the citation locator, and the guess says so', () => {
  const p = file('places.csv', TABLE);
  const r = run(['preview', '--same-id', '--limit', '5', '--json', '--base', 'https://example.org/t/', p]);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /"locator":"1\.6\.4"/);
  const c = run(['check', '--same-id', '--base', 'https://example.org/t/', p]);
  assert.match(c.stdout, /locator\s+locator\s+the heading "locator" reads as where in the source/);
});

test('with no locator in a row, the citation has none; with a locator and no source column, the file is the source and the locator follows its place in it', () => {
  const noLoc = run(['preview', '--same-id', '--json', '--base', 'https://example.org/t/', file('a.csv', TABLE)]);
  const lines = noLoc.stdout.match(/"citations":\[[^\]]*\]/g) || [];
  assert.ok(lines.some((l) => !l.includes('locator')), 'the row with an empty locator has no locator');
  const nosrc = run(['preview', '--json', file('b.csv', 'name,locator\nAthenae,1.6.4\n')]);
  assert.match(nosrc.stdout, /"locator":"row 2, 1\.6\.4"/);
});

test('another name has the language it is written with after an @, and none otherwise: the language column is the name\'s only', () => {
  const r = run(['preview', '--same-id', '--json', '--limit', '1', '--base', 'https://example.org/t/', file('c.csv', TABLE)]);
  const names = JSON.stringify(JSON.parse(r.stdout)).match(/\{"toponym":"[^}]*\}/g);
  assert.ok(names.includes('{"toponym":"Athenis","language":"la"}'), names.join(' '));
  assert.ok(names.includes('{"toponym":"Athenienses"}'), 'no language is the honest default for another name: Roma\'s Rome is not Latin');
  assert.ok(names.includes('{"toponym":"Atheniensium","language":"la"}'));
});

test('lookup --sources is sent as WHG namespaces; a code WHG has not, an empty list, another service and another command are refused', () => {
  const p = file('d.json', JSON.stringify({ $schema: 'https://w3id.org/plato/schemas/place-centric.schema.json', profile: 'place-centric', gazetteer: { title: 't' }, spatialEntities: [{ '@id': 'https://example.org/t/place/a', label: 'Athenae', attestations: [{ names: [{ toponym: 'Athenae' }] }] }] }));
  const ok = run(['lookup', '--dry-run', '--sources', 'pl', p]);
  assert.equal(ok.status, 0, ok.stderr);
  assert.match(ok.stdout, /"namespaces":\["pl"\]/);
  assert.match(ok.stdout, /Its sources narrow WHG's search itself/);
  const two = run(['lookup', '--dry-run', '--sources', 'PL, gn', p]);
  assert.match(two.stdout, /"namespaces":\["gn","pl"\]/);
  const bad = run(['lookup', '--dry-run', '--sources', 'plx', p]);
  assert.equal(bad.status, 2); assert.match(bad.stderr, /plx is not a source of WHG/);
  assert.equal(run(['lookup', '--dry-run', '--sources', ',', p]).status, 2);
  assert.equal(run(['lookup', '--dry-run', '--gazetteer', 'https://example.org/reconcile', '--sources', 'pl', p]).status, 2);
  assert.equal(run(['check', '--sources', 'pl', p]).status, 2);
  const without = run(['lookup', '--dry-run', p]);
  assert.ok(!without.stdout.includes('namespaces'));
});

test('--help after a command gives that command\'s usage and options only', () => {
  const h = run(['lookup', '--help']);
  assert.equal(h.status, 0);
  assert.match(h.stdout, /^plato-tools lookup/);
  for (const flag of ['--sources', '--lang', '--dry-run', '--all-names', '--reviewer']) assert.ok(h.stdout.includes(flag), flag);
  for (const flag of ['--gzip', '--cube', '--columns']) assert.ok(!h.stdout.includes(flag), `${flag} is not for lookup`);
  const c = run(['convert', '--help']);
  for (const flag of ['--authority-links', '--gzip', '--to']) assert.ok(c.stdout.includes(flag), flag);
  assert.ok(!c.stdout.includes('--sources'));
  const whole = run(['--help']);
  assert.ok(whole.stdout.includes('--sources') && whole.stdout.includes('--gzip'));
  assert.equal(run(['nonesuch', '--help']).stdout, whole.stdout, 'a word that is no command gets the whole help');
});

test('a match with a record WHG holds is written at the gazetteer\'s own address, only for the gazetteers whose ids are theirs and only when asked', () => {
  assert.equal(authorityAddress('https://w3id.org/whg/id/place:pl:423025'), 'https://pleiades.stoa.org/places/423025');
  assert.equal(authorityAddress('https://w3id.org/whg/id/place:wd:Q220'), 'http://www.wikidata.org/entity/Q220');
  assert.equal(authorityAddress('https://w3id.org/whg/id/place:gn:2988507'), 'https://sws.geonames.org/2988507/');
  assert.equal(authorityAddress('https://w3id.org/whg/id/place:tgn:7000874'), 'http://vocab.getty.edu/tgn/7000874');
  for (const x of ['https://w3id.org/whg/id/place:osm:12', 'https://w3id.org/whg/id/place:pl:57-9885', 'https://w3id.org/whg/id/place:wd:220', 'https://w3id.org/whg/id/place:whg:1415:223', 'https://pleiades.stoa.org/places/1', 'x', undefined])
    assert.equal(authorityAddress(x), undefined, String(x));
  const rec = { '@id': 'https://example.org/t/place/a', label: 'Roma', attestations: [], identityRelations: [{ subject: 'https://example.org/t/place/a', object: 'https://w3id.org/whg/id/place:pl:423025', identityType: 'exactMatch' }, { subject: 'https://example.org/t/place/a', object: 'https://w3id.org/whg/id/place:osm:5', identityType: 'closeMatch' }] };
  const told = [];
  const plain = recordToFeature(rec, [], () => {});
  assert.deepEqual(plain.links.map((l) => l.identifier), ['https://w3id.org/whg/id/place:pl:423025', 'https://w3id.org/whg/id/place:osm:5']);
  const own = recordToFeature(rec, [], () => {}, null, null, { authorityLinks: true, note: (k, v) => told.push([k, v]) });
  assert.deepEqual(own.links.map((l) => l.identifier), ['https://pleiades.stoa.org/places/423025', 'https://w3id.org/whg/id/place:osm:5']);
  assert.deepEqual(told, [['authority-link', 'https://w3id.org/whg/id/place:pl:423025 → https://pleiades.stoa.org/places/423025']]);
});

test('convert --authority-links is for the LPF targets; it writes the gazetteer\'s address and the report says so', () => {
  const doc = { $schema: 'https://w3id.org/plato/schemas/place-centric.schema.json', profile: 'place-centric', gazetteer: { title: 't' }, spatialEntities: [{ '@id': 'https://example.org/t/place/a', label: 'Roma', attestations: [{ names: [{ toponym: 'Roma' }], identities: [{ subject: 'https://example.org/t/place/a', object: 'https://w3id.org/whg/id/place:pl:423025', identityType: 'exactMatch' }] }] }] };
  const p = file('m.json', JSON.stringify(doc));
  assert.equal(run(['convert', '--to', 'plato-json', '--authority-links', '--out', dir, p]).status, 2);
  const o = run(['convert', '--to', 'lpf', '--authority-links', '--out', dir, p]);
  assert.equal(o.status, 0, o.stderr + o.stdout);
  assert.match(o.stdout, /linked at that gazetteer's own address/);
  assert.match(readFileSync(join(dir, 'm.geojson'), 'utf8'), /"identifier":"https:\/\/pleiades\.stoa\.org\/places\/423025"/);
});

test('a JSON file in a shape of its own is refused with the way to bring it in: its rows as a CSV file', () => {
  const p = file('own.json', JSON.stringify({ schema: 2, entities: [{ id: 'athens', kind: 'place', name: 'Atenas', aliases: ['Athenae'], loci: ['1.6.4'] }] }));
  for (const cmd of ['check', 'preview']) {
    const r = run([cmd, p]);
    const text = r.stdout + r.stderr;
    assert.match(text, /not a PLATO document|neither a PLATO document/, cmd);
    assert.match(text, /write its rows out as a CSV file, one row for each statement/, cmd);
    assert.match(text, /guide\/tables-of-places\.html/, cmd);
  }
});
