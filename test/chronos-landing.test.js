// The address to give people, https://plato.pelagios.org/tools/chronos/ (src/chronos/landing.html): where its script sends the
// reader, on which day, and what a social network can read of it without running the script.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import vm from 'node:vm';
import { chronosFiles } from '../scripts/vite-chronos.mjs';
import { load, read } from '../chronos/js/chronos.mjs';
import { tablesJson } from '../chronos/tools/build.mjs';

const html = String(chronosFiles().get('index.html')());
const script = /<script>([^]*?)<\/script>/.exec(html)[1];
/** Where the page goes, opened on this day (the reader's own clock) with this query. */
function goes(year, month, day, search = '', hour = 0) {
  let to = null;
  const clock = class extends Date { constructor() { super(year, month - 1, day, hour, 1); } };
  vm.runInNewContext(script, { Date: clock, URLSearchParams, location: { search, replace: (x) => { to = x; } } });
  return new URL(to, 'https://plato.pelagios.org/tools/chronos/');
}
const asked = (u) => { const q = new URLSearchParams(u.hash.slice(1)); return [u.pathname, q.get('chronos'), q.get('q')]; };

test('it opens Chronos at the day it is where the reader is, and at a date given in ?q=', () => {
  assert.deepEqual(asked(goes(2027, 1, 1)), ['/tools/', 'one', '1 January 2027']);
  assert.deepEqual(asked(goes(2027, 1, 1, '', 23)), ['/tools/', 'one', '1 January 2027'], 'late in the evening too');
  assert.deepEqual(asked(goes(2028, 2, 29)), ['/tools/', 'one', '29 February 2028']);
  assert.deepEqual(asked(goes(2027, 1, 1, '?q=Michaelmas+14+Henry+VI')), ['/tools/', 'one', 'Michaelmas 14 Henry VI']);
  // Nothing in a query can lead anywhere but to Chronos, on this site.
  assert.deepEqual(asked(goes(2027, 1, 1, '?q=' + encodeURIComponent('x&chronos=list#//example.org'))), ['/tools/', 'one', 'x&chronos=list#//example.org']);
});

test('every day of a year, as the page writes it, is read by Chronos as that day and no other', async () => {
  const kept = globalThis.fetch;
  globalThis.fetch = async () => new Response(tablesJson());
  try { await load('https://example.org/tables.json'); } finally { globalThis.fetch = kept; }
  for (let d = new Date(2027, 0, 1, 12); d.getFullYear() === 2027; d.setDate(d.getDate() + 1)) {
    const q = asked(goes(2027, d.getMonth() + 1, d.getDate()))[2], r = read(q), iso = `2027-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    assert.equal(r.readings.length, 1, q); assert.ok(JSON.stringify(r.readings[0]).includes(iso), `${q}: ${iso}`);
  }
});

test('what is shown of a link is in the page itself: a title, a description, and a picture that is there', () => {
  const og = (p) => new RegExp(`<meta property="og:${p}" content="([^"]+)">`).exec(html)?.[1];
  assert.equal(og('url'), 'https://plato.pelagios.org/tools/chronos/'); assert.equal(og('title'), 'Chronos: read a historical date');
  assert.ok(og('description').length < 200); assert.ok(og('image:alt'));
  const picture = og('image').replace('https://plato.pelagios.org/tools/', '../public/');
  const file = new URL(picture, import.meta.url); assert.ok(existsSync(file));
  const png = readFileSync(file); assert.equal(png.readUInt32BE(16), Number(og('image:width'))); assert.equal(png.readUInt32BE(20), Number(og('image:height')));
  assert.ok(png.length < 900000, 'Bluesky takes a picture of up to about a megabyte');
  assert.match(html, /<body>\s*<p><a href="\.\.\/#chronos=one">/, 'and without a script there is a link');
});
