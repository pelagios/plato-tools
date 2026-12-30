// The address to give people, https://plato.pelagios.org/tools/chronos/ (src/chronos/landing.html): where its script sends the
// reader, on which day, and what a social network can read of it without running the script.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import vm from 'node:vm';
import { chronosFiles } from '../scripts/vite-chronos.mjs';
import { load, read } from '../chronos/js/chronos.mjs';
import { sayToday } from '../src/chronos/today.js';
import { tablesJson } from '../chronos/tools/build.mjs';

const html = String(chronosFiles().get('index.html')());
const script = /<script>([^]*?)<\/script>/.exec(html)[1];
/** Where the page goes, opened with this query. */
function goes(search = '') {
  let to = null;
  vm.runInNewContext(script, { URLSearchParams, location: { search, replace: (x) => { to = x; } } });
  const u = new URL(to, 'https://plato.pelagios.org/tools/chronos/');
  return [u.pathname, Object.fromEntries(new URLSearchParams(u.hash.slice(1)))];
}

test('it opens Chronos at today, or at a date given in ?q=, with every calendar', () => {
  assert.deepEqual(goes(), ['/tools/', { chronos: 'today', calendars: 'all' }]);
  assert.deepEqual(goes('?q=Michaelmas+14+Henry+VI'), ['/tools/', { chronos: 'one', q: 'Michaelmas 14 Henry VI', calendars: 'all' }]);
  // Nothing in a query can lead anywhere but to Chronos, on this site.
  assert.deepEqual(goes('?q=' + encodeURIComponent('x&chronos=list#//example.org')), ['/tools/', { chronos: 'one', q: 'x&chronos=list#//example.org', calendars: 'all' }]);
});

test('today is the day on the reader\'s own clock, and every day of a year, so written, is read by Chronos as that day and no other', async () => {
  assert.equal(sayToday(new Date(2027, 0, 1, 0, 0, 1)), '1 January 2027'); assert.equal(sayToday(new Date(2027, 0, 1, 23, 59)), '1 January 2027', 'late in the evening too');
  assert.equal(sayToday(new Date(2028, 1, 29)), '29 February 2028');
  const kept = globalThis.fetch;
  globalThis.fetch = async () => new Response(tablesJson());
  try { await load('https://example.org/tables.json'); } finally { globalThis.fetch = kept; }
  for (let d = new Date(2027, 0, 1, 12); d.getFullYear() === 2027; d.setDate(d.getDate() + 1)) {
    const q = sayToday(d), r = read(q), iso = `2027-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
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
  assert.match(html, /<body>\s*<p><a href="\.\.\/#chronos=today&amp;calendars=all">/, 'and without a script there is a link');
});
