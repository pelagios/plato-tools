// What Chora keeps in this browser is checked again when it is read, since any page of the site's origin
// can write it (DEVELOPERS.md, "The shared origin"; the security audit of 1 October 2026, L3 and the
// hand-off of before): who was remembered (src/chora/contributor.js), and what it keeps across the page's
// reload for a permission, how long and how often it is used (src/chora/resume.js).
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { IDBFactory, IDBObjectStore } from 'fake-indexeddb';
import { load, remember, orcidUri } from '../src/chora/contributor.js';
import { isFresh, FRESH, READ_MOST, keepForReload, takeResume } from '../src/chora/resume.js';

class Store { constructor() { this.m = new Map(); } getItem(k) { return this.m.has(k) ? this.m.get(k) : null; } setItem(k, v) { this.m.set(k, String(v)); } removeItem(k) { this.m.delete(k); } }
beforeEach(() => { globalThis.localStorage = new Store(); });

test('a remembered ORCID that is not one (planted, or mistyped by an older page) is dropped on load; one that is one is kept, in full', () => {
  for (const bad of ['javascript:alert(1)', 'https://orcid.org/0000-0002-1825-0098', 'https://evil.example.org/0000-0002-1825-0097', 42, '']) {
    localStorage.setItem('chora-contributor', JSON.stringify({ name: 'Ada Test', orcid: bad }));
    assert.deepEqual(load(), { name: 'Ada Test' }, `dropped: ${JSON.stringify(bad)}`);
  }
  // The controls: a right iD, as the address or as the digits alone, is kept as the address; other keys are not carried.
  localStorage.setItem('chora-contributor', JSON.stringify({ name: 'Ada Test', orcid: '0000-0002-1825-0097', role: 'admin' }));
  assert.deepEqual(load(), { name: 'Ada Test', orcid: 'https://orcid.org/0000-0002-1825-0097' });
  remember({ name: 'Ada Test', orcid: orcidUri('https://orcid.org/0000-0002-1825-0097') });
  assert.deepEqual(load(), { name: 'Ada Test', orcid: 'https://orcid.org/0000-0002-1825-0097' });
  // No name: nothing, whatever else is there.
  localStorage.setItem('chora-contributor', JSON.stringify({ orcid: 'https://orcid.org/0000-0002-1825-0097' }));
  assert.equal(load(), null);
  localStorage.setItem('chora-contributor', '[1, 2]');
  assert.equal(load(), null);
});

test('what is kept across a reload is usable for two minutes, not five, and never from the future', () => {
  const now = 1_800_000_000_000;
  assert.equal(FRESH, 2 * 60 * 1000);
  assert.equal(isFresh({ at: now - 1000 }, now), true);
  assert.equal(isFresh({ at: now - FRESH + 1 }, now), true);
  assert.equal(isFresh({ at: now - FRESH }, now), false);
  assert.equal(isFresh({ at: now - 5 * 60 * 1000 + 1 }, now), false, 'what the old limit allowed');
  assert.equal(isFresh({ at: now + 60_000 }, now), false, 'a time stamp from the future is not fresh');
  assert.equal(isFresh({ at: 'yesterday' }, now), false);
  assert.equal(isFresh({}, now), false);
  assert.equal(isFresh(null, now), false);
});

// The reload for a permission (src/chora/resume.js): what Chora shows is kept, taken once, its
// files read before it is deleted; a stale one is not used; and what the page split of before left in the same
// store (the hand-off to Chora's own page, the hand-back from it, the stamp of a round trip) goes with it.
const raw = () => new Promise((resolve, reject) => {
  const q = indexedDB.open('plato-tools-chora', 1);
  q.onupgradeneeded = () => q.result.createObjectStore('kv');
  q.onsuccess = () => { const db = q.result, r = db.transaction('kv').objectStore('kv').getAllKeys(); r.onsuccess = () => { db.close(); resolve(r.result); }; r.onerror = () => reject(r.error); };
  q.onerror = () => reject(q.error);
});
const put = (key, value) => new Promise((resolve, reject) => {
  const q = indexedDB.open('plato-tools-chora', 1);
  q.onupgradeneeded = () => q.result.createObjectStore('kv');
  q.onsuccess = () => { const db = q.result, t = db.transaction('kv', 'readwrite'); t.objectStore('kv').put(value, key); t.oncomplete = () => { db.close(); resolve(); }; t.onerror = () => reject(t.error); };
  q.onerror = () => reject(q.error);
});
test('what Chora keeps across a reload is taken once, a stale one is not used, and what the page split left goes with it', async () => {
  globalThis.indexedDB = new IDBFactory();
  const f = new File(['{"places":[]}'], 'mine.json');
  assert.equal(await keepForReload({ files: [f], placeId: 'p1' }), true);
  const got = await takeResume();
  assert.deepEqual([got.files.map((x) => x.name), got.placeId], [['mine.json'], 'p1']);
  assert.equal(await takeResume(), null, 'never twice');
  assert.deepEqual(await raw(), []);
  // Stale: not used, and gone.
  await keepForReload({ files: [f] });
  assert.equal(await takeResume(Date.now() + FRESH + 1), null);
  assert.deepEqual(await raw(), []);
  // The page split's records (the presence first: they are there), let go at the next start.
  for (const k of ['chora-handoff', 'chora-handback', 'chora-handoff-alive']) await put(k, { at: Date.now() });
  assert.deepEqual((await raw()).sort(), ['chora-handback', 'chora-handoff', 'chora-handoff-alive']);
  assert.equal(await takeResume(), null);
  assert.deepEqual(await raw(), []);
});

// WebKit keeps a File's bytes with the record it was put in: read once the record is gone, "The object can not be found here".
test('the files kept across a reload are read before what was kept is deleted, and are the page\'s own after', async () => {
  globalThis.indexedDB = new IDBFactory();
  const done = [], read = Blob.prototype.arrayBuffer, del = IDBObjectStore.prototype.delete;
  Blob.prototype.arrayBuffer = async function () { const b = await read.call(this); await new Promise((r) => setTimeout(r, 20)); done.push('read'); return b; };
  IDBObjectStore.prototype.delete = function (k) { if (k === 'chora-resume') done.push('deleted'); return del.call(this, k); };
  try {
    await keepForReload({ files: [new File(['{"places":[]}'], 'mine.json', { type: 'application/json', lastModified: 1234 })], placeId: 'p1' });
    const got = await takeResume();
    assert.deepEqual(done, ['read', 'deleted']);
    Blob.prototype.arrayBuffer = read;
    assert.deepEqual([await got.files[0].text(), got.files[0].name, got.files[0].type, got.files[0].lastModified], ['{"places":[]}', 'mine.json', 'application/json', 1234]);
    assert.equal(await takeResume(), null);
  } finally { Blob.prototype.arrayBuffer = read; IDBObjectStore.prototype.delete = del; }
});
test('files too large to read into memory are left where they are kept, not read, and are given once', async () => {
  globalThis.indexedDB = new IDBFactory();
  const size = Object.getOwnPropertyDescriptor(Blob.prototype, 'size');
  Object.defineProperty(Blob.prototype, 'size', { configurable: true, get: () => READ_MOST + 1 });
  try {
    await keepForReload({ files: [new File(['x'], 'large.jsonl')] });
    assert.equal((await takeResume()).files[0].name, 'large.jsonl');
    assert.deepEqual((await raw()).sort(), ['chora-resume', 'chora-resume-taken']);
    // Taken once, though left in place: a second load is given nothing, and lets it go.
    assert.equal(await takeResume(), null); assert.deepEqual(await raw(), []);
  } finally { Object.defineProperty(Blob.prototype, 'size', size); }
});
test('files that could not be read are left where they are, not deleted under the page that was given them, and are given once', async () => {
  globalThis.indexedDB = new IDBFactory();
  const read = Blob.prototype.arrayBuffer;
  Blob.prototype.arrayBuffer = () => Promise.reject(new Error('gone'));
  try {
    await keepForReload({ files: [new File(['x'], 'mine.json')] });
    assert.equal((await takeResume()).files[0].name, 'mine.json');
    assert.deepEqual((await raw()).sort(), ['chora-resume', 'chora-resume-taken']);
    assert.equal(await takeResume(), null);
  } finally { Blob.prototype.arrayBuffer = read; }
});
