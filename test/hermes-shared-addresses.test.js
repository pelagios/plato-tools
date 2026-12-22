// Rows of a table are never made one place without the user being told (issue #42, the rest of it): a
// column headed source_url, image_url and the like is not guessed to be the place's own web address, and
// rows that do share an address are reported whether or not the table has ids. Every test that asserts an
// absence asserts, in the same test, a presence it could have missed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detect } from '../src/engine/input.js';
import { Report, LOSS_TEXT } from '../src/engine/report.js';
import { genericSource } from '../src/engine/hermes/generic.js';
import { GENERIC_KINDS, guessColumns } from '../src/engine/hermes/columns.js';
import { textFile } from './engine.js';

async function readAll(csv, options = {}) {
  const input = await detect([textFile(csv, 'x.csv')]);
  const rep = new Report();
  const events = [];
  for await (const ev of genericSource(input, rep, options)) events.push(ev);
  const { items } = rep.toJSON();
  return { items, of: (k) => items.find((i) => i.kind === k), places: events.filter((e) => e.type === 'record').map((e) => e.value), about: events.filter((e) => e.type === 'attestation').map((e) => e.value.about) };
}
const S = 'https://example.org/s', T = 'https://example.org/t';
const guess = (heading, values, more = {}) => guessColumns(['name', heading], values.map((v, i) => ({ name: `P${i}`, [heading]: v, ...more })));

test('a column named for a source, a picture or the like is a note, and its rows stay places of their own, with no ids', async () => {
  for (const h of ['source_url', 'reference_url', 'image_url', 'source_uri', 'title_uri', 'Photo URL', 'ref_url', 'licence_url']) {
    const r = await readAll(`name,${h}\nDover,${S}\nHythe,${S}\nDeal,${T}\n`);
    assert.deepEqual(r.places.map((p) => p.label), ['Dover', 'Hythe', 'Deal'], h);
    assert.deepEqual(r.about, [], h);
    assert.equal(r.places[0].attestations[0].notes, `${h}: ${S}`, 'the address is kept, in the notes');
    // One to a row, it is still not the place's.
    assert.equal(guess(h, [S, T]).mapping[h], 'note', h);
    assert.match(guess(h, [S, T]).reasons[h], /not of the place itself/, h);
  }
  // The control: headings that do name the place's address are read as it.
  for (const h of ['uri', 'url', 'place_uri', 'wikidata_uri', 'resource_uri', 'authority_uri', 'wikipedia_url', 'link']) assert.equal(guess(h, [S, T]).mapping[h], 'address', h);
});

test('any other heading ending in url, and "link", is the address only while no two rows looked at share one', () => {
  for (const h of ['link', 'wikipedia_url', 'my_url']) {
    const g = guess(h, [S, S, T]);
    assert.equal(g.mapping[h], 'note', h);
    assert.ok(g.reasons[h].includes(S), 'the reason gives the shared address');
    assert.equal(guess(h, [S, T]).mapping[h], 'address', `control: ${h} with an address to each row`);
  }
  assert.equal(guess('uri', [S, S, T]).mapping.uri, 'address', 'control: a heading exactly uri is the address, shared or not');
});

test('a column plainly named for the address is taken before one that only ends like one, whichever comes first', () => {
  const row = (i) => ({ name: `P${i}`, my_url: `${S}/${i}`, uri: `${T}/${i}` });
  const g = guessColumns(['name', 'my_url', 'uri'], [row(1), row(2)]);
  assert.equal(g.mapping.uri, 'address');
  assert.equal(g.mapping.my_url, 'note');
  assert.equal(guessColumns(['name', 'my_url', 'uri'], [{ ...row(1), uri: '' }]).mapping.my_url, 'address', 'control: an empty uri column takes nothing from it');
});

test('a source\'s column is not among those the page asks about as a possible place address', () => {
  const g = guessColumns(['name', 'source_url', 'my_url'], [{ name: 'A', source_url: S, my_url: '' }]);
  assert.deepEqual(g.gazetteer, ['my_url']);
});

// A heading that only may be the address, with the rows that share one past the 50 the guess looks at.
const LATE = `${Array.from({ length: 50 }, (_, i) => `P${i},${T}/${i}`).join('\n')}\n`;
test('rows with different names under one guessed address are warned of, naming the address, the rows and the names, with no ids', async () => {
  const r = await readAll(`name,my_url\n${LATE}Dover,${S}\nHythe,${S}\n`);
  assert.deepEqual(r.about.slice(-2), [S, S], 'present: read as evidence about one place');
  const m = r.of('generic-address-merges-names');
  assert.equal(m.severity, 'warning');
  assert.equal(m.count, 1);
  assert.deepEqual(m.examples, [`row 53 ("Hythe") and row 52 ("Dover") both give ${S}`]);
  assert.equal(GENERIC_KINDS['generic-address-merges-names'], 'warning');
  assert.ok(LOSS_TEXT['generic-address-merges-names']);
});

test('different names under one address and one id are reported too; different ids are reported once, as before', async () => {
  const same = await readAll(`id,name,uri\na,Dover,${S}\na,Hythe,${S}\n`);
  assert.equal(same.of('generic-address-shared').count, 1);
  assert.equal(same.of('generic-address-merges-ids'), undefined);
  const other = await readAll(`id,name,uri\na,Dover,${S}\nb,Hythe,${S}\n`);
  assert.equal(other.of('generic-address-merges-ids').count, 1);
  assert.equal(other.of('generic-address-shared'), undefined);
});

test('rows of one name under one address are said to be one place, as a note; one row to an address says nothing', async () => {
  const r = await readAll(`name,uri\nNewton,${S}\nnewton,${S}\nDeal,${T}\n`);
  const m = r.of('generic-address-shared');
  assert.equal(m.severity, 'note');
  assert.deepEqual(m.examples, [`row 3 and row 2 both give ${S}`]);
  assert.equal(r.of('generic-address-merges-names'), undefined);
  const single = await readAll(`name,uri\nNewton,${S}\nDeal,${T}\n`);
  assert.equal(single.about.length, 2, 'present: both rows read');
  assert.equal(single.of('generic-address-shared'), undefined);
});

test('a row with no name does not hide a later difference of names', async () => {
  const r = await readAll(`name,my_url\n${LATE},${S}\nDover,${S}\nHythe,${S}\n`);
  assert.deepEqual(r.of('generic-address-merges-names').examples, [`row 54 ("Hythe") and row 53 ("Dover") both give ${S}`]);
});

test('a source\'s column the user chooses as the address still merges rows, and says so', async () => {
  const r = await readAll(`name,source_url\nDover,${S}\nHythe,${S}\n`, { columns: { name: 'name', source_url: 'address' } });
  assert.deepEqual(r.about, [S, S]);
  assert.equal(r.of('generic-address-shared').count, 1);
});
