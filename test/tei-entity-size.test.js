// Entities built of entities, each many times over, can make a file of 2 KB stand for gigabytes of text.
// What a file's own entities add to it is limited (tei.js, ENTITY_TEXT_MAX), and a file over the limit is
// refused in plain words; an ordinary file's entities are read as before.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DataError } from '../src/engine/input.js';
import { TeiReader, ENTITY_TEXT_MAX } from '../src/engine/hermes/tei.js';

const REF = 'https://pleiades.stoa.org/places/423025';
const tei = (doctype, body) => `<!DOCTYPE TEI [${doctype}]>\n<TEI xmlns="http://www.tei-c.org/ns/1.0"><teiHeader/><text><body><p>${body}</p></body></text></TEI>`;
const names = (xml) => {
  const r = new TeiReader(() => {}, {});
  return [...r.write(xml), ...r.close()].filter((e) => e.type === 'attestation').flatMap((e) => e.value.names.map((n) => n.toponym));
};
const place = (words) => `<placeName ref="${REF}">${words}</placeName>`;
/** Entities e0 to e<depth>, each ten of the one before; e0 is ten letters. */
const nested = (depth) => `<!ENTITY e0 "abcdefghij">${Array.from({ length: depth }, (_, i) => `<!ENTITY e${i + 1} "${`&e${i};`.repeat(10)}">`).join('')}`;
const refused = (e) => e instanceof DataError && /1,000,000 characters/.test(e.message);

test('nested entities that write out to more than the limit are refused where they are used, naming the entity', () => {
  assert.equal(names(tei(nested(3), place('&e3;')))[0].length, 10000, 'control: three levels are read in full');
  assert.throws(() => names(tei(nested(7), place('&e7;'))), (e) => refused(e) && /&e7;/.test(e.message));
  assert.deepEqual(names(tei(nested(7), place('Roma'))), ['Roma'], 'declared and never used, they stop nothing');
});
test('one long entity used many times is refused once what it adds passes the limit', () => {
  const doctype = `<!ENTITY long "${'a'.repeat(10000)}">`;
  const times = ENTITY_TEXT_MAX / 10000;
  assert.deepEqual(names(tei(doctype, '&long; '.repeat(times - 1) + place('Roma'))), ['Roma'], 'control: under the limit');
  assert.throws(() => names(tei(doctype, '&long; '.repeat(times + 1) + place('Roma'))), refused);
});
test('an entity no longer than its own name, such as &nbsp;, never counts, however often it is used', () => {
  assert.deepEqual(names(tei('<!ENTITY nbsp "&#160;">', '&nbsp;'.repeat(ENTITY_TEXT_MAX + 10) + place('Roma'))), ['Roma']);
});
test('a long file is not refused for what its entities add in proportion to its length; a short one with as much added is', () => {
  const doctype = `<!ENTITY long "${'a'.repeat(5000)}">`, uses = '&long; '.repeat(300);   // 1.5 million characters added
  assert.deepEqual(names(tei(doctype, `${'words '.repeat(100000)}${uses}${place('Roma')}`)), ['Roma']);
  assert.throws(() => names(tei(doctype, uses + place('Roma'))), refused, 'control: the same entities in a file of 7 KB');
});
test('the entity named is the one at fault, not another declared or used after it', () => {
  const small = '<!ENTITY city "Roma"><!ENTITY both "&city; Aeterna">';
  // Declared after entities too long to write out, and used where they are not.
  assert.deepEqual(names(tei(nested(8) + small, place('&both;'))), ['Roma Aeterna']);
  assert.throws(() => names(tei(nested(8) + small, place('&both; &e8;'))), (e) => refused(e) && /&e8;/.test(e.message));
  // The use that passes the limit is of a short entity; the text is the long one's.
  const doctype = `<!ENTITY long "${'a'.repeat(9999)}"><!ENTITY abc "${'b'.repeat(200)}">`;
  const n = Math.floor(ENTITY_TEXT_MAX / 9993);
  assert.throws(() => names(tei(doctype, '&long; '.repeat(n) + '&abc; '.repeat(60))), (e) => refused(e) && /&long;/.test(e.message) && !/&abc;/.test(e.message));
});
test('many entities, each under the limit, that come to far more together are refused as a whole, naming none as at fault', () => {
  const many = nested(5) + Array.from({ length: 60 }, (_, i) => `<!ENTITY m${i} "&e5;">`).join('');
  assert.throws(() => names(tei(many, place('&m59;'))), (e) => e instanceof DataError && /together/.test(e.message));
  assert.deepEqual(names(tei(many, place('Roma'))), ['Roma'], 'control: declared and not used');
});
