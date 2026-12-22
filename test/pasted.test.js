// A pasted list of names (src/engine/hermes/pasted.js): the CSV text made of it, as before; and the two things a line may
// have that are no part of its name, a list's number before it and a region after a comma, found and never taken off unasked.
import test from 'node:test';
import assert from 'node:assert/strict';
import { pastedListCsv, pastedListFile, pastedLines, pastedDoubts } from '../src/engine/hermes/pasted.js';
import { PLAIN_COLUMNS } from '../src/engine/plain-columns.js';
import { doneWords } from '../src/engine/plain-steps.js';

const LIST = 'Newport, Salop\n\n3. Whitby\n(4) Bath\n- Wells\n12 Acres\nSaint-Denis\n';
test('a pasted list is two columns, its lines as they were typed, unless it is asked for otherwise', () => {
  assert.equal(pastedListCsv('Newport, Salop\nNewport'), 'id,name\n"newport-salop","Newport, Salop"\n"newport","Newport"\n');
  assert.equal(pastedListCsv(' \n '), null);
  assert.deepEqual(pastedLines(pastedListCsv(LIST)), { names: ['Newport, Salop', '3. Whitby', '(4) Bath', '- Wells', '12 Acres', 'Saint-Denis'], regions: null });
  assert.deepEqual(pastedLines(pastedListCsv('The "Rose", Ely')).names, ['The "Rose", Ely']);
});
test('N25: a number or a mark of the list before a name, and what follows a comma, are found, each with its first example; a name that begins with a number is not', () => {
  const d = pastedDoubts(pastedLines(pastedListCsv(LIST)).names);
  assert.deepEqual(d, { listed: { count: 3, example: '3. Whitby' }, followed: { count: 1, example: 'Newport, Salop' } });
  assert.deepEqual(pastedDoubts(['Bath', '12 Acres', 'Saint-Denis', '-', 'York,']), { listed: null, followed: null });
});
test('N25: asked for, the numbers are taken off, and what follows the comma is a column of its own', async () => {
  assert.deepEqual(pastedLines(pastedListCsv(LIST, { unlisted: true })).names, ['Newport, Salop', 'Whitby', 'Bath', 'Wells', '12 Acres', 'Saint-Denis']);
  const both = pastedLines(await pastedListFile(LIST, { unlisted: true, regions: true }).text());
  assert.deepEqual([both.names[0], both.regions], ['Newport', ['Salop', '', '', '', '', '']]);
  assert.equal(pastedListCsv('Newport, Salop, England', { regions: true }), 'id,name,region\n"newport","Newport","Salop, England"\n');
});
test('N25: what is said of a pasted list is of names, not of columns', () => {
  const P = PLAIN_COLUMNS.pasted;
  assert.equal(P.head(6), '6 names. Do they look right?'); assert.equal(P.head(1), '1 name. Is it right?'); assert.equal(P.line(1), 'Your pasted list: 1 name');
  assert.equal(P.listed({ count: 1, example: '3. Whitby' }), '“3. Whitby” begins with a number or a mark of your list. It would be looked up with it.');
  assert.equal(P.followed({ count: 2, example: 'Newport, Salop' }), '2 names (such as “Newport, Salop”) have a comma. Is what follows it the region the place is in?');
  assert.equal(doneWords('read.columns', false, true), 'Go on'); assert.equal(doneWords('read.columns'), 'The columns are right');
});
