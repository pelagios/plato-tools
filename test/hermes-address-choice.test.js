// Which column of a table is guessed to hold the places' own web addresses when several could, and when
// rows made one place are a warning (the column was only a guess) or a note (it plainly is the address).
// Every test that asserts an absence asserts, in the same test, a presence it could have missed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detect } from '../src/engine/input.js';
import { Report } from '../src/engine/report.js';
import { genericSource, mappingOf } from '../src/engine/hermes/generic.js';
import { guessColumns } from '../src/engine/hermes/columns.js';
import { textFile } from './engine.js';

async function readAll(csv, options = {}) {
  const input = await detect([textFile(csv, 'x.csv')]);
  const rep = new Report();
  let read = 0;
  for await (const ev of genericSource(input, rep, options)) if (ev.type !== 'header') read++;
  const { items } = rep.toJSON();
  return { input, read, of: (k) => items.find((i) => i.kind === k) };
}
const E = 'https://example.org/';
const WD = (n) => `http://www.wikidata.org/entity/Q${n}`;
/** The guess for rows given as lists of values under the headings. */
const guess = (headings, rows) => guessColumns(headings, rows.map((r) => Object.fromEntries(headings.map((h, i) => [h, r[i]]))));
const range = (n, f) => Array.from({ length: n }, (_, i) => f(i));

test('a gazetteer column filled on few rows does not displace a full column of addresses, whichever comes first', async () => {
  const rows = range(20, (i) => [`P${i}`, i < 3 ? WD(i + 1) : '', `${E}${i}`]);
  for (const hs of [['name', 'wikidata', 'record_url'], ['name', 'record_url', 'wikidata']]) {
    const g = guess(hs, rows.map(([n, w, u]) => (hs[1] === 'wikidata' ? [n, w, u] : [n, u, w])));
    assert.equal(g.mapping.record_url, 'address', hs.join());
    assert.equal(g.mapping.wikidata, 'note', hs.join());
    assert.match(g.reasons.wikidata, /3 of the 20 rows looked at.*"record_url" gives one in 20/);
  }
  const r = await readAll(`name,wikidata,record_url\n${rows.map((x) => x.join(',')).join('\n')}\n`);
  assert.equal(r.read, 20, 'every row is read');
  // The controls: a gazetteer's column filled on half the rows, or on as many as the other, is the address.
  const half = guess(['name', 'record_url', 'wikidata'], rows.map(([n, , u], i) => [n, u, i < 10 ? WD(i + 1) : '']));
  assert.deepEqual([half.mapping.wikidata, half.mapping.record_url], ['address', 'note']);
  const asMany = guess(['name', 'record_url', 'wikidata'], rows.map(([n, w, u], i) => [n, i < 3 ? u : '', w]));
  assert.deepEqual([asMany.mapping.wikidata, asMany.mapping.record_url], ['address', 'note']);
});

test('several names under one plain address are a note, not a warning on every row; the note gives the names', async () => {
  const csv = (h) => `${h},name,language\n${WD(1)},Roma,it\n${WD(1)},Rome,en\n${WD(1)},Rom,de\n`;
  const r = await readAll(csv('uri'));
  assert.equal(r.read, 3, 'present: each row is read');
  assert.equal(r.of('generic-address-merges-names'), undefined);
  assert.equal(r.of('generic-address-shared').severity, 'note');
  assert.equal(r.of('generic-address-shared').count, 2);
  assert.match(r.of('generic-address-shared').examples[0], /^row 3 \("Rome"\) and row 2 \("Roma"\) both give /);
  // A column the user chose, or made into addresses through a pattern, is no guess either.
  const chosen = await readAll(csv('source_url'), { columns: { source_url: 'address', name: 'name', language: 'language' } });
  assert.ok(chosen.of('generic-address-shared') && !chosen.of('generic-address-merges-names'));
  const pattern = await readAll('place_url,name\n1,Roma\n1,Rome\n', { columns: { place_url: { field: 'address', pattern: `${E}{id}` }, name: 'name' } });
  assert.ok(pattern.of('generic-address-shared') && !pattern.of('generic-address-merges-names'));
});

test('a column guessed from a heading that only ends like an address warns, also when the page sends the guess back unchanged', async () => {
  // The two rows that share an address are past the 50 the guess looks at.
  const csv = `name,my_url\n${range(60, (i) => `P${i},${E}${i === 59 ? 0 : i}`).join('\n')}\n`;
  const r = await readAll(csv);
  assert.equal(r.of('generic-address-merges-names').severity, 'warning');
  assert.equal(r.of('generic-address-merges-names').count, 1);
  const { mapping } = await mappingOf(r.input);
  assert.equal(mapping.my_url, 'address', 'present: the guess');
  assert.ok((await readAll(csv, { columns: { ...mapping } })).of('generic-address-merges-names'));
});

test('a column of a known gazetteer\'s addresses is the address though rows share one; another site\'s is not', () => {
  const at = (h, v) => guess(['name', h], [['Roma', v], ['Rome', v], ['Ostia', `${v}1`]]).mapping[h];
  for (const [h, v] of [['getty_uri', 'http://vocab.getty.edu/tgn/7000874'], ['viaf_uri', 'https://viaf.org/viaf/1'], ['osm_url', 'https://www.openstreetmap.org/relation/41485'],
    ['dbpedia_uri', 'http://dbpedia.org/resource/Rome'], ['gnd_uri', 'https://d-nb.info/gnd/4050471-4'], ['link', WD(220)]]) assert.equal(at(h, v), 'address', h);
  assert.equal(at('osm_url', `${E}relation/1`), 'note', 'control: the values, not the heading, are what is known');
  assert.equal(at('getty_uri', 'http://vocab.getty.edu/aat/300008347'), 'note', 'control: the Getty\'s kinds of place are no places');
  assert.equal(at('osm_url', 'https://openstreetmap.org.example.org/relation/1'), 'note', 'control: the whole host is compared');
  // A gazetteer's address of the county each place is in is still the county's.
  for (const h of ['county_uri', 'parish_uri', 'country_uri']) assert.equal(at(h, WD(23)), 'note', h);
});

test('a word within another is not taken for it, and a page or a county is the address only when nothing else is', () => {
  const two = [['A', `${E}1`], ['B', `${E}2`]];
  for (const h of ['prototype_url', 'subtitle_url', 'page_url', 'county_uri']) assert.equal(guess(['name', h], two).mapping[h], 'address', h);
  for (const h of ['type_uri', 'title_url']) assert.equal(guess(['name', h], two).mapping[h], 'note', `control: ${h}`);
  for (const h of ['page_url', 'county_uri']) {
    const g = guess(['name', h, 'my_url'], two.map(([n, u]) => [n, u, `${u}/x`]));
    assert.deepEqual([g.mapping[h], g.mapping.my_url], ['note', 'address'], `${h}, first, gives way`);
    assert.equal(guess(['name', h], [...two, ['C', `${E}2`]]).mapping[h], 'note', `${h}, shared`);
  }
});

test('the reason names what the heading\'s own word says', () => {
  const why = (h) => guess(['name', h], [['A', `${E}1`]]).reasons[h];
  assert.match(why('source_url'), /the web address of a source, not of the place itself.*read as the source instead/);
  assert.match(why('image_url'), /the web address of a picture, not of the place itself/);
  assert.doesNotMatch(why('image_url'), /source/);
  assert.match(why('licence_url'), /of a licence, not/);
  assert.match(why('type_uri'), /of a kind of place, not/);
});
