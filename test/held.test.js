// A file another tab holds open, told from the browser's refusal of it (src/engine/held.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { askForEach, heldElsewhere } from '../src/engine/held.js';

const named = (name, message = '') => Object.assign(new Error(message), { name });
/** A storage that grants a new file's handle, or refuses it with `refusal`; what is left in it. */
const storage = (refusal = null) => { const files = new Set(); return { files, getDirectory: async () => ({
  getFileHandle: async (n) => { files.add(n); return { createSyncAccessHandle: async () => { if (refusal) throw refusal; return { close() {} }; } }; }, removeEntry: async (n) => { files.delete(n); } }) }; };
test('a file held by another tab is told from Chromium\'s and Firefox\'s refusal, and from WebKit\'s where a file of no one\'s is granted', async () => {
  const invalid = named('InvalidStateError', 'The object is in an invalid state.'), s = storage();
  assert.equal(await heldElsewhere(named('NoModificationAllowedError'), s), true);
  assert.equal(await heldElsewhere(invalid, s), true);
  assert.equal(s.files.size, 0, 'the file made for the asking is not left');
});
test('an InvalidStateError that is not a held file\'s is not said to be, nor is any other error', async () => {
  const invalid = named('InvalidStateError'), broken = storage(invalid);
  assert.equal(await heldElsewhere(invalid, broken), false, 'no file at all is granted: the storage is the matter');
  assert.equal(broken.files.size, 0);
  assert.equal(await heldElsewhere(invalid, { getDirectory: async () => { throw named('UnknownError'); } }), false);
  for (const e of [named('NotFoundError'), named('QuotaExceededError'), new Error('The object is in an invalid state.'), null, undefined]) assert.equal(await heldElsewhere(e, storage()), false);
});

test('the pool\'s files are asked for one at a time before it is installed: a held one is told, and none is left held here', async () => {
  const open = new Set(), asked = [];
  const pool = (held) => ({ getDirectory: async () => ({ getDirectoryHandle: async (d) => { if (d !== '.opfs-sahpool') throw named('NotFoundError'); return { getDirectoryHandle: async () => ({
    async *values() { for (const n of ['a', 'b', 'c']) yield { kind: 'file', createSyncAccessHandle: async () => { asked.push(n); assert.equal(open.size, 0, 'one at a time'); if (n === held) throw named('InvalidStateError'); open.add(n); return { close: () => open.delete(n) }; } }; } }) }; } }) });
  await assert.rejects(askForEach('.opfs-sahpool', pool('b')), { name: 'InvalidStateError' });
  assert.deepEqual([asked.splice(0), open.size], [['a', 'b'], 0]);
  await askForEach('.opfs-sahpool', pool(null)); assert.deepEqual([asked.splice(0), open.size], [['a', 'b', 'c'], 0]);
  await askForEach('.opfs-sahpool-chora', pool('a')); assert.deepEqual(asked, [], 'no pool yet: nothing to ask for');
});
