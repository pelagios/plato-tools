// The words of single steps of Map your data (src/engine/plain-steps.js): what is said is what is done, in one
// vocabulary (a suggestion, a match, your places), and what leaves the computer is said whole.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MODEL, mapOffer, PLAIN_ASKS, notIncluded, doneWords, lookupSends, lookUpButton, PLAIN_WHICH, PLAIN_PANEL, PLAIN_SCOPE, SCOPE_SAID, locatePlain, LOCATE_PLAIN, onTheMap, lookAtMap } from '../src/engine/plain-steps.js';
import { planQueries, PLACE_CHOICES } from '../src/engine/krisis/lookup.js';
import { COUNTS, plan as locatePlan } from '../src/engine/chora/locate.js';
import { LOCATE_TEXT, SCOPE_WORDS, TOKEN_FIELD } from '../src/engine/words.js';
import { tokenHelpHtml } from '../src/lib/token-field.js';
import { setPlain } from '../src/engine/plain-panels.js';
import { emptyScope } from '../src/engine/krisis/scope.js';
import { RECIPES } from '../src/engine/methodos/recipes/index.js';

const HTML = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
/** What the page says of a lookup of `places` with `options` (src/app.js, refreshPreview): planned by the engine, so that words and queries are of one plan. */
function said(places, options = {}, more = {}) {
  const { queries, preview } = planQueries(places, options);
  return { queries, preview, w: lookupSends(preview, { keys: [...new Set(queries.flatMap((q) => Object.keys(q.params || {})))], perDay: 5000, ...more }) };
}
const A = { iri: 'https://e.org/a', label: 'Halle', names: ['Halle', 'Hala'], ccodes: ['DE'], point: [11.9, 51.5] };
const B = { iri: 'https://e.org/b', label: 'Emesa', names: ['Emesa'] };

test('what a lookup sends is said whole: the names alone, and each other thing exactly when a query carries it', () => {
  const plain = said([A, B]);
  assert.equal(plain.w.sent, 'WHG will be sent the names of your 2 places. Nothing else from your table is sent. WHG also sees your token and your internet address.');
  assert.ok(plain.queries.every((q) => !q.params), 'control: these queries carry a name and nothing else of the table');
  assert.equal(said([B]).w.sent.split('.')[0], 'WHG will be sent the name of your 1 place');
  for (const [options, key, words] of [
    [{ nearKm: 25 }, 'radius', /their coordinates\./], [{ countries: true }, 'countries', /their countries\./], [{ lang: 'la' }, 'lang', /the language of the names\./],
    [{ scope: { ...emptyScope(), sources: ['gn'] } }, 'namespaces', /how you narrowed the search\./],
  ]) {
    const x = said([A, B], options);
    assert.ok(x.queries.some((q) => q.params && Object.hasOwn(q.params, key)), `control: ${key} is sent`);
    assert.match(x.w.sent, words, key); assert.doesNotMatch(plain.w.sent, words, key);
  }
  // A language given goes only with the names that have none of their own, and is said so.
  assert.ok(said([A, B], { lang: 'la' }).w.details.includes('Names with no language of their own are sent as la, the language you gave.')); assert.ok(!plain.w.details.join(' ').includes('the language you gave'));
  // The filter by country on, and no place with a country: nothing of the kind is sent, nor said to be.
  assert.doesNotMatch(said([B], { countries: true }).w.sent, /countr/);
  const all = said([A, B], { allNames: true });
  assert.equal(all.queries.length, 3); assert.match(all.w.sent, /the names of your 2 places and other forms of their names\./);
  assert.match(said([A], {}, { whg: false, name: 'example.org' }).w.sent, /^example\.org will be sent .* example\.org also sees your internet address\.$/);
});

test('how much of the day, and how long: nothing of the time for a short lookup, minutes for a long one', () => {
  const many = (k) => Array.from({ length: k }, (_, i) => ({ iri: `https://e.org/${i}`, label: `Place ${i}` }));
  assert.equal(said(many(12)).w.cost, 'This uses under 1% of what WHG allows you in a day.');
  assert.equal(said(many(12)).w.wait, '');
  assert.equal(said(many(400)).w.wait, 'It takes up to a minute. Keep this page open.');
  // Measured, November 2026: 2,000 places in 3 min 5 s, at the 600 searches a minute WHG takes.
  assert.equal(said(many(2000)).w.wait, 'It takes about 3 minutes. Keep this page open.');
  assert.equal(said(many(2000)).w.cost, 'This uses about 2% of what WHG allows you in a day.');
  assert.equal(lookUpButton(1234, 'WHG'), 'Look up 1,234 places in WHG'); assert.equal(lookUpButton(1, 'WHG'), 'Look up 1 place in WHG');
});

test('one vocabulary: no "candidate", "query" or "Scope" in what a scholar reads at a step', () => {
  const texts = [MODEL, ...Object.values(PLAIN_WHICH), ...Object.values(PLAIN_PANEL), ...Object.values(PLAIN_ASKS), ...['heading', 'edit', 'editScope', 'lede', 'editorHeading', 'clear'].map((k) => PLAIN_SCOPE[k]),
    ...said([A, B], { nearKm: 5, countries: true, allNames: true }).w.details, lookAtMap(3), lookAtMap(0)];
  assert.ok(texts.length > 20);
  for (const t of texts) assert.doesNotMatch(t, /\bcandidate|\bquer(y|ies)\b|\bScope\b|attestation|dataset/i, t);
  for (const k of PLACE_CHOICES) assert.ok(PLAIN_WHICH[k], k);
  // Every part of the page that is worded here is on it.
  for (const k of Object.keys(PLAIN_PANEL)) assert.ok(HTML.includes(`data-plain-words="${k}"`), k);
  setPlain(true);
  assert.equal(SCOPE_SAID.line(emptyScope()), 'Search not narrowed');
  assert.equal(SCOPE_SAID.line({ ...emptyScope(), sources: ['gn'] }), 'Search narrowed to: gn');
  setPlain(false);
  assert.equal(SCOPE_SAID.line(emptyScope()), SCOPE_WORDS.line(emptyScope()));
  setPlain(null);
});

test('where to get a token is a link, once, until there is a token (W-18: the words had been put over it)', () => {
  const esc = (s) => String(s), none = tokenHelpHtml(esc), has = tokenHelpHtml(esc, { has: true });
  assert.match(none, /<a href="https:\/\/whgazetteer\.org\/" target="_blank" rel="noopener noreferrer">whgazetteer\.org/);
  assert.ok(none.includes(TOKEN_FIELD.help)); assert.doesNotMatch(has, /<a /); assert.ok(has.includes(TOKEN_FIELD.help));
});

test('what the plan leaves out is said by the answer that leaves it out, not as a list of steps', () => {
  const left = RECIPES['map-your-data'].steps.map((s) => s.id).filter((id) => ['regions', 'relate', 'place', 'wikidata', 'mint', 'report', 'site', 'w3id'].includes(id));
  assert.equal(left.length, 8);
  assert.equal(notIncluded(left), 'Not included, because you answered No: looking up within regions; drawing places by hand; Wikidata; publishing. Change an answer above to add any of them.');
  assert.equal(notIncluded(['apply', 'relate']), '', 'the other form of a step that is in the plan is not left out');
});

test('the matched places\' locations: who is left out, by name, and why; one already located keeps its own', () => {
  const list = [['Halle', 'use'], ['Emesa', 'use'], ['Musul', 'no-location'], ['Harran', 'unknown-licence']].map(([label, status]) => ({ label, status }));
  assert.equal(locatePlain(list), '2 of your 4 matched places can take their location from WHG, one point for each. Not included: Musul (WHG has no location for it); Harran (WHG does not say whether its location may be reused).');
  assert.equal(locatePlain(list.slice(0, 2)), 'All 2 of your matched places can take their location from WHG, one point for each.');
  assert.equal(locatePlain([{ label: 'Halle', status: 'located' }]), 'Your matched place already has a location in your table, which is kept.');
  assert.match(locatePlain([{ label: 'Halle', status: 'located' }, { label: 'Emesa', status: 'use' }]), /^1 of your 2 .* Halle already has a location in your table, which is kept\.$/);
  assert.equal(LOCATE_PLAIN.unknown(['Harran']), 'Include Harran anyway. A note saying so, with your name, is written into your data.');
  assert.equal(LOCATE_PLAIN.go(4), 'Add the 4 locations');
  // Every way a place can be left out has its words: none is left out in silence.
  const src = readFileSync(new URL('../src/engine/chora/locate.js', import.meta.url), 'utf8');
  const statuses = [...new Set([...src.matchAll(/(?:status|kind): '([a-z-]+)'/g)].map((m) => m[1]).concat(Object.keys(LOCATE_TEXT.why)))].filter((s) => !['use', 'ok', 'located', 'error'].includes(s));
  assert.ok(statuses.length >= 8, String(statuses)); assert.ok(COUNTS.length && locatePlan);
  for (const status of statuses) assert.match(locatePlain([{ label: 'Halle', status }]), /Not included: Halle \(.+\)\.$/, status);
});

test('the map: how many are on it, and which are not; the step\'s button says where it goes', () => {
  assert.equal(onTheMap({ total: 8, located: 4, names: ['Newton', 'Musul', 'Harran', 'Trafford'] }), '4 on the map. 4 without a location: Newton, Musul, Harran, Trafford.');
  assert.equal(onTheMap({ total: 900, located: 100, names: ['a', 'b', 'c', 'd', 'e', 'f'] }), '100 on the map. 800 without a location: a, b, c, d, e, f and 794 more.');
  assert.equal(onTheMap({ total: 3, located: 3 }), 'All 3 places are on the map.');
  assert.deepEqual([doneWords('read.columns'), doneWords('map.view'), doneWords('map.view', true), doneWords('place')], ['The columns are right', 'Go on to download', 'Looks right: go on to download', 'This step is done']);
  assert.equal(mapOffer(8).head, 'This looks like a list of 8 places.'); assert.equal(mapOffer(null).head, 'This looks like a list of places.');
});
