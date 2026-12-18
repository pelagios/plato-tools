// The map-image tool: the places near a click (src/engine/georef/nearby.js, and nearQueries in name-route.js), the
// choices the tool remembers (src/georef/store.js, georefPrefs). What the page does with them is checked in the
// browser (e2e/app_test.py, georef_layout_checks). A stand-in gazetteer answers here: nothing goes on the network. Every refusal or absence asserted has
// a control beside it in the same test that succeeds or is present.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nearQueries, nearRadiusKm, NEAR_LIMIT, NEAR_HISTORICAL, NEAR_MIN_KM, NEAR_MAX_KM, NEAR_AUTO_POINTS, NEAR_MIN_POINTS, NEAR_PAUSE_MS, kindWord, sourceName, candidatesOf, namedPoint } from '../src/engine/georef/name-route.js';
import { NEAR_SHOWN, NEAR_SAME_MAX_KM, NEAR_ALIAS_KM, NEAR_LIKELY_MIN_KM, nearMarginKm, standingOf, truncated, foldName, nearAnswer, reachKm, NEAR_ORDER_SLACK_M, inScope, groupNear, filterNear, nearNote, createNearCache, isLatin, headName } from '../src/engine/georef/nearby.js';
import { roughKm } from '../src/engine/words.js';
import { controlPoint, pointsCsv, readPointsCsv } from '../src/engine/georef/author.js';
import { createLookup, memoryLedger, WHG_ENDPOINT } from '../src/engine/gazetteer/index.js';
import { georefPrefs, prefsOf, PREFS, SHOW_CHOICES, georefUi, uiOf, UI_PREFS } from '../src/georef/store.js';
import { GEOREF_WORDS as W } from '../src/engine/words.js';

/** A stand-in WHG: `answer(query)` gives the body for one query of a request; every request's body is kept. */
function fakeWhg(answer) {
  const bodies = [];
  const fetch = async (url, init = {}) => {
    const body = JSON.parse(init.body); bodies.push(body);
    const out = { attribution: null };
    for (const [k, q] of Object.entries(body.queries)) out[k] = answer(q);
    return new Response(JSON.stringify(out), { status: 200 });
  };
  return { bodies, lookup: createLookup({ endpoint: WHG_ENDPOINT, token: 'test-token', fetch, shared: false, locks: null, ledger: memoryLedger(), queryRate: null, entityRate: null, maxRetries: 0, sleep: async () => {} }) };
}
const rec = (id, name, point, more = {}) => ({ id, name, score: 0, match: false, description: 'Country: GB', ccodes: ['GB'], repr_point: point, namespace: id.split(':')[1], alt_names: [name.toLowerCase()], has_geom: false, ...more });
const SEED = { lonLat: [-1.308, 51.0632], sigmaKm: 1.5, points: 4 };
const east = (km, lat = 51.0632) => [-1.308 + km / (111.32 * Math.cos((lat * Math.PI) / 180)), lat];

test('the queries for the places near a point: one request of two lists on one disc (GeoNames’ settlements, and the historical gazetteers), an empty name, the position to about 100 m', () => {
  const plan = nearQueries({ point: [-1.30804567, 51.06321234], radiusKm: 6 });
  assert.deepEqual(plan.order, ['settlements', 'gazetteers']);
  assert.deepEqual(plan.queries.map((q) => [q.query, q.type, q.limit]), [['', 'Place', 500], ['', 'Place', 500]]);
  assert.deepEqual(plan.queries[0].params, { lat: 51.063, lng: -1.308, radius: 6, fclasses: ['P'] });
  assert.deepEqual(plan.queries[1].params, { lat: 51.063, lng: -1.308, radius: 6, namespaces: NEAR_HISTORICAL });
  assert.deepEqual(plan.point, [-1.308, 51.063]); assert.equal(plan.radiusKm, 6);
  // The historical gazetteers: none of the large modern sources, nor GB1900; those measured against WHG are among them.
  for (const ns of ['gn', 'wd', 'osm', 'gb']) assert.ok(!NEAR_HISTORICAL.includes(ns), ns);
  for (const ns of ['tgn', 'iv', 'whg', 'pl', 'tm']) assert.ok(NEAR_HISTORICAL.includes(ns), ns);
  // The Scope's own sources, when it names some, in place of them; GeoNames' settlements only if GeoNames is one. Nothing else of the Scope is sent.
  const scoped = nearQueries({ point: [-1.308, 51.0632], radiusKm: 6, scope: { where: { mode: 'countries', countries: ['GB'] }, sources: ['iv', 'tgn'], when: { start: 1500, end: 1700 } } });
  assert.deepEqual(scoped.queries.map((q) => q.params), [{ lat: 51.063, lng: -1.308, radius: 6, namespaces: ['iv', 'tgn'] }]);
  assert.deepEqual(nearQueries({ point: [-1.308, 51.0632], radiusKm: 6, scope: { sources: ['gn', 'iv'] } }).order, ['settlements', 'gazetteers']);
  // Every kind of place: one list with no filter but the disc.
  const every = nearQueries({ point: [-1.308, 51.0632], radiusKm: 3, every: true });
  assert.deepEqual(every.queries.map((q) => q.params), [{ lat: 51.063, lng: -1.308, radius: 3 }]); assert.equal(every.every, true);
  // The key is the queries as sent: the same to about 100 m, another for another radius or another filter.
  assert.equal(nearQueries({ point: [-1.3081, 51.0631], radiusKm: 6 }).key, plan.key);
  assert.notEqual(nearQueries({ point: [-1.308, 51.0632], radiusKm: 3 }).key, plan.key);
  assert.notEqual(nearQueries({ point: [-1.31, 51.0632], radiusKm: 6 }).key, plan.key);
  assert.notEqual(every.key, nearQueries({ point: [-1.308, 51.0632], radiusKm: 3 }).key);
  // No point, or no radius: nothing to send.
  for (const bad of [{ point: null, radiusKm: 5 }, { point: [NaN, 51], radiusKm: 5 }, { point: [-1.3, 51], radiusKm: 0 }, { point: [200, 51], radiusKm: 5 }]) assert.deepEqual(nearQueries(bad), { refused: 'point' });
});

test('the radius is three sigma of the fit’s guess, kept between 2 and 12 km; three control points ask unprompted, two by a button; about 400 ms after the click', () => {
  assert.deepEqual([NEAR_MIN_KM, NEAR_MAX_KM, NEAR_LIMIT, NEAR_AUTO_POINTS, NEAR_MIN_POINTS, NEAR_PAUSE_MS, NEAR_SHOWN], [2, 12, 500, 3, 2, 400, 8]);
  assert.equal(nearRadiusKm({ sigmaKm: 0.2 }), 2);
  assert.equal(nearRadiusKm({ sigmaKm: 1.5 }), 5);
  assert.equal(nearRadiusKm({ sigmaKm: 2.1 }), 7, 'rounded up to a whole km');
  assert.equal(nearRadiusKm({ sigmaKm: 40 }), 12);
  assert.equal(nearRadiusKm(null), 2);
});

test('sent as planned through the lookup, and read back: an empty query string is sent, with the disc and the filters as top-level keys', async () => {
  const whg = fakeWhg((q) => ({ result: q.fclasses ? [rec('place:gn:1', 'Crawley', east(2), { place_types: [{ identifier: 'PPL', label: 'P' }] })] : [rec('place:iv:IV1', 'Crawley', east(2.1), { place_types: [{ identifier: 'settlement', label: 'indexvillaris' }] })] }));
  const plan = nearQueries({ point: SEED.lonLat, radiusKm: 5 });
  const lists = await whg.lookup.reconcile(plan.queries);
  assert.equal(whg.bodies.length, 1, 'one request');
  assert.deepEqual(Object.values(whg.bodies[0].queries), [
    { lat: 51.063, lng: -1.308, radius: 5, fclasses: ['P'], query: '', type: 'Place', limit: 500 },
    { lat: 51.063, lng: -1.308, radius: 5, namespaces: NEAR_HISTORICAL, query: '', type: 'Place', limit: 500 }]);
  const a = nearAnswer(lists, plan);
  assert.equal(a.kind, 'found');
  assert.deepEqual(a.records.map((r) => [r.id, r.source, r.modern, r.kinds, r.ccodes]), [['place:gn:1', 'gn', true, ['populated place'], ['GB']], ['place:iv:IV1', 'iv', false, ['settlement'], ['GB']]]);
  assert.ok(a.records.every((r) => !('score' in r) && !('foundBy' in r)), 'no score is kept (every one is 0), nor which list found it');
});

test('a list as long as its limit was cut off; a total, where the gazetteer gives one, decides instead; cut off and not in order of distance, nothing is listed from it', () => {
  const list = (n, more = {}) => Object.assign(Array.from({ length: n }, (_, i) => ({ id: `place:gn:${i}`, name: `P${i}`, coords: east(0.001 * (i + 1)), namespace: 'gn', altNames: [], ccodes: null, raw: {} })), more);
  assert.equal(truncated(list(500), 500), true);
  assert.equal(truncated(list(499), 500), false, 'the control: one short of the limit is whole');
  assert.equal(truncated(list(120, { total: 900 }), 500), true, 'the gazetteer says there are more than it sent');
  assert.equal(truncated(list(500, { total: 500 }), 500), false, 'and a list of exactly its total is whole, though as long as the limit');
  const plan = nearQueries({ point: SEED.lonLat, radiusKm: 5 });
  const shuffled = list(500); [shuffled[10], shuffled[400]] = [shuffled[400], shuffled[10]];
  assert.deepEqual(nearAnswer([list(3), shuffled], plan), { kind: 'capped' }, 'one list of the two cut off and out of order: nothing is listed');
  assert.equal(nearAnswer([list(3), list(500)], plan).kind, 'found', 'the control: the same list in order');
  assert.equal(nearAnswer([list(3), shuffled.slice(0, 499)], plan).kind, 'found', 'order matters only for a list that was cut off');
  assert.equal(nearAnswer([list(3), list(4)], plan).kind, 'found', 'the control');
  assert.deepEqual(nearAnswer([list(0), list(0)], plan), { kind: 'none', radiusKm: 5, cut: false });
  // A list refused or not searched is not "nothing here".
  assert.deepEqual(nearAnswer([list(3), Object.assign([], { unanswered: true })], plan), { kind: 'unanswered' });
  assert.deepEqual(nearAnswer([], plan), { kind: 'unanswered' });
  assert.match(W.name.near.capped(5), /too many places here to list the nearest.*what it left out may be nearer.*Type the name instead/);
  assert.doesNotMatch(W.name.near.capped(5), /nearest \d|the nearest first/, 'a list out of order is never called the nearest');
});

test('a cut-off list in order of distance is complete out to its furthest record: that is kept, other lists are held to it, and the radius covered is what is said', () => {
  const at = [-1.308, 51.063], e = (km) => [at[0] + km / (111.32 * Math.cos((at[1] * Math.PI) / 180)), at[1]];
  const rc = (id, km) => ({ id, name: id, coords: km === null ? null : e(km), namespace: id.split(':')[1], altNames: [], ccodes: null, raw: {} });
  const full = (ns, far, n = 500) => Array.from({ length: n }, (_, i) => rc(`place:${ns}:${i}`, (far * (i + 1)) / n));
  const plan = nearQueries({ point: at, radiusKm: 12 });
  assert.equal(NEAR_ORDER_SLACK_M, 50);
  assert.ok(Math.abs(reachKm(full('gn', 0.83), at) - 0.83) < 0.01);
  const a = nearAnswer([full('gn', 0.83), [rc('place:iv:near', 0.5), rc('place:iv:far', 3), rc('place:iv:nowhere', null)]], plan);
  assert.equal(a.kind, 'found'); assert.equal(a.cut, true); assert.ok(a.radiusKm >= 0.81 && a.radiusKm <= 0.83, String(a.radiusKm));
  assert.ok(a.records.some((r) => r.id === 'place:iv:near'));
  assert.ok(!a.records.some((r) => r.id === 'place:iv:far' || r.id === 'place:iv:nowhere'), 'beyond the reach, or with no point: the merged list is complete within it');
  assert.ok(a.records.filter((r) => r.source === 'gn').length >= 490);
  // Two lists cut off: the shorter reach.
  assert.ok(nearAnswer([full('gn', 4), full('iv', 2)], plan).radiusKm <= 2);
  // The control: nothing cut off, the radius asked for, and every record kept.
  const whole = nearAnswer([[rc('place:gn:1', 1)], [rc('place:iv:far', 30), rc('place:iv:nowhere', null)]], plan);
  assert.deepEqual([whole.radiusKm, whole.cut, whole.records.length], [12, false, 3]);
  // A large area overlapping the disc arrives late, by its repr_point, far outside it: the order holds, and no more is claimed than was asked for.
  const county = full('gn', 2); county[499] = rc('place:gn:county', 40);
  const c = nearAnswer([county, []], plan);
  assert.deepEqual([c.kind, c.radiusKm], ['found', 12]);
  assert.ok(!c.records.some((r) => r.id === 'place:gn:county'), 'beyond the radius claimed');
  // The same area put first (as if ordered by its outline, not its point): the check fails, and nothing is claimed.
  assert.deepEqual(nearAnswer([[county[499], ...county.slice(0, 499)], []], plan), { kind: 'capped' });
  // Within the tolerance a record may be a little nearer than the one before it; beyond it, not.
  const wobble = (m) => { const l = full('gn', 2); l[200] = rc('place:gn:200', (2 * 200) / 500 - m / 1000); return reachKm(l, at); };
  assert.ok(wobble(40) > 1.9); assert.equal(wobble(70), null);
  // Records with no point only at the end; and a list with none at all cannot be told.
  assert.ok(reachKm([rc('place:gn:1', 1), rc('place:gn:2', null)], at) > 0.9);
  assert.equal(reachKm([rc('place:gn:2', null), rc('place:gn:1', 1)], at), null);
  assert.equal(reachKm([rc('place:gn:2', null)], at), null);
  assert.match(W.name.near.found(14, 8, 0.83, false), /^14 places within about 830 m, 8 shown\.$/);
  assert.match(W.name.near.found(14, 8, 12, false), /^14 places within about 12 km/);
  assert.match(nearNote({ point: at, radiusKm: a.radiusKm, points: 4 }), new RegExp(`within ${roughKm(a.radiusKm)} of -1\\.308, 51\\.063`));
});

test('records are one place when they have the same name, or share an alternative name, within max(1 km, sigma); places are listed nearest first, the historical gazetteers’ records before the modern ones', () => {
  const lists = [[
    rec('place:gn:10', 'Kings Worthy', east(3.0)),
    rec('place:gn:11', 'Crawley', east(6.0)),
    rec('place:gn:12', 'Crawley', east(0.5), { ccodes: ['US'] }),               // the same name, 5.5 km from the other: another place
    rec('place:gn:13', 'Nowhere', null),
  ], [
    rec('place:iv:1', 'Kingsworthy', east(3.4), { alt_names: ['Kings Worthy', 'kingsworthy'] }),   // shares a name with gn:10, 0.4 km away
    rec('place:tgn:2', 'Kings Worthy', east(4.2)),                              // 1.2 km from gn:10, 0.8 from iv:1: within sigma (1.5) of both
    rec('place:iv:3', 'Crawley', east(6.3)),
    rec('place:pl:4', 'Venta', east(1.0), { alt_names: ['Venta Belgarum'] }),
    rec('place:iv:5', 'Kings Worthy', east(9.0)),                               // the same name, 6 km off: not the same place
  ]].map((l) => l.map((c) => ({ ...c, altNames: c.alt_names, coords: c.repr_point, raw: c })));
  const a = nearAnswer(lists, { queries: [{ limit: 500 }, { limit: 500 }] });
  const places = groupNear(a.records, SEED);
  assert.deepEqual(places.map((p) => [p.name, p.members.map((m) => m.id), p.km === null ? null : Math.round(p.km * 10) / 10]), [
    ['Crawley', ['place:gn:12'], 0.5],
    ['Venta', ['place:pl:4'], 1],
    ['Kings Worthy', ['place:iv:1', 'place:tgn:2', 'place:gn:10'], 3],   // headed by the modern name (GeoNames'); the record the card uses is still the historical gazetteer's
    ['Crawley', ['place:iv:3', 'place:gn:11'], 6],
    ['Kings Worthy', ['place:iv:5'], 9],
    ['Nowhere', ['place:gn:13'], null],
  ]);
  assert.deepEqual(places[2].sources, ['Index Villaris', 'Getty TGN', 'GeoNames'], 'the historical gazetteers first, each source once');
  assert.deepEqual([places[2].id, places[2].nameFrom, places[2].spellings], ['place:iv:1', 'gn', [{ name: 'Kingsworthy', source: 'Index Villaris' }]], 'what the historical gazetteers write, where it differs, beside the modern name');
  assert.deepEqual([places[1].name, places[1].nameFrom, places[1].spellings], ['Venta', null, []], 'no modern record: the historical name');
  assert.ok(places.every((p) => p.likely === null), 'all of them beyond the margin (2 km here) or of one source with no standing: distance alone');
  assert.equal(places.reduce((n, p) => n + p.members.length, 0), a.records.length, 'every record is a member of exactly one place: nothing is dropped');
  // With a tighter fit (sigma under 1 km, so 1 km), the record 1.2 km off is joined only through the one between them; with that one gone it stands alone.
  const tight = groupNear(a.records.filter((r) => r.id !== 'place:iv:1'), { ...SEED, sigmaKm: 0.3 });
  assert.deepEqual(tight.filter((p) => p.name === 'Kings Worthy').map((p) => p.members.map((m) => m.id)), [['place:gn:10'], ['place:tgn:2'], ['place:iv:5']]);
  // What is typed filters the list here: by any member's name or alternative name, folded.
  assert.deepEqual(filterNear(places, 'kings w').map((p) => p.id), ['place:iv:1', 'place:iv:5']);
  assert.deepEqual(filterNear(places, '', 'BELGARUM').map((p) => p.id), ['place:pl:4']);
  assert.equal(filterNear(places, '  ', '').length, places.length, 'nothing typed: all of them');
  assert.deepEqual(filterNear(places, 'zzz'), []);
  assert.equal(foldName('  Saint-Étienne  d’Eau '), 'saint etienne d eau');
  // The Scope's countries and drawn area are applied to the answer: another country's record goes; one that names no country stays.
  const gb = inScope(a.records, { where: { mode: 'countries', countries: ['GB'] } });
  assert.deepEqual([gb.applied, gb.dropped, gb.records.some((r) => r.id === 'place:gn:12')], ['countries', 1, false]);
  assert.equal(inScope([{ ...a.records[0], ccodes: null }], { where: { mode: 'countries', countries: ['FR'] } }).records.length, 1, 'a record that names no country is kept');
  const e = east(2)[0], w = east(4)[0];
  const area = inScope(a.records, { where: { mode: 'area', area: { type: 'Polygon', coordinates: [[[e, 51.0], [w, 51.0], [w, 51.1], [e, 51.1], [e, 51.0]]] } } });
  assert.deepEqual([area.applied, area.records.map((r) => r.id).sort()], ['area', ['place:gn:10', 'place:iv:1']]);
  assert.deepEqual([inScope(a.records, null).applied, inScope(a.records, null).dropped], [null, 0], 'no Scope: nothing is left out');
  assert.equal(inScope(a.records, { where: { mode: 'place', place: { id: 'gn:2647043', label: 'Hertfordshire' } } }).dropped, 0, 'a containing place cannot be applied here, and leaves them as they are');
});

test('a point made from a place found near the click says so in its note, through the CSV and back; and the page warns that such a position confirms the fit with itself', () => {
  const note = nearNote({ point: [-1.308, 51.063], radiusKm: 5, points: 4 });
  assert.match(note, /^Found by position, not by a search for its name: it was among the places the gazetteer holds within about 5 km of -1\.308, 51\.063 \(longitude, latitude\), where the fit so far \(4 control points\) put this place\./);
  assert.match(note, /it does not test the fit\.$/);
  assert.equal(nearNote({ point: null, radiusKm: 5 }), null);
  // Kept as the name's identity only, the position marked by hand: the note says that, and does not say the position is the fit's.
  const byHand = nearNote({ point: [-1.308, 51.063], radiusKm: 5, points: 4, identity: true });
  assert.match(byHand, /^Named by position, not by a search for its name: .*its position was marked by hand\.$/); assert.doesNotMatch(byHand, /does not test the fit/);
  const c = { id: 'place:iv:1', iri: 'https://w3id.org/whg/id/place:iv:1', name: 'Kingsworthy', coords: [-1.2977, 51.0886] };
  const p = controlPoint({ ...namedPoint(c, { pixel: [10, 20], label: '', name: '', note }), origin: 'proposed' }, { width: 100, height: 100 });
  assert.equal(p.note, note); assert.equal(p.origin, 'proposed'); assert.equal(p.name, 'Kingsworthy'); assert.equal(p.id, c.iri);
  const back = readPointsCsv(pointsCsv([p]), { width: 100, height: 100 });
  assert.equal(back[0].note, note, 'the note is in the CSV, and is read back');
  assert.match(W.name.near.selfConfirm, /confirms the fit with itself and is no check on it/);
  assert.match(W.name.near.ask(5000), /spends one of the 5,000 requests a day.*sends that position \(never your image\) to the gazetteer.*remembered in this browser/);
  assert.equal(W.name.near.away(0.4), 'less than 1 km away');
  assert.equal(W.name.near.away(3.6), 'about 4 km away');
  // The one line of warning that stays in sight over the list says the same thing as the whole of it, which is under "About this list".
  assert.match(W.name.near.selfShort, /confirms the fit with itself, and is no check on it/);
});

test('a click is one request, and the page says so', () => {
  assert.match(W.name.near.ask(5000), /Each click spends one of the 5,000 requests/);
  assert.doesNotMatch(W.name.near.ask(5000), /or two|closer in/);
  assert.match(W.name.near.switchTip(5000), /each click on the map image then spends one of the 5,000 requests a day.*sends it the position the fit predicts/);   // (the switch's own label is short; its "?" says this)
  assert.match(W.name.near.cut(3.86), /sends the nearest first, so this list reaches about 4 km/);
  assert.match(W.name.near.everyCapped(3), /could not be listed.*within about 3 km.*what it left out may be nearer.*The list is as it was/);
  assert.doesNotMatch(W.name.near.everyCapped(3), /nearest/);
});

test('kinds of place are said in plain words, never as a bare GeoNames code; a code with no word is not passed off as one', () => {
  assert.equal(kindWord('gn:P.PPL'), 'populated place');
  assert.equal(kindWord('gn:P.PPLX'), 'part of a populated place');
  assert.equal(kindWord('gn:S.HTL'), 'hotel');
  assert.equal(kindWord('gn:P.PPLZZ'), 'populated place', 'a code not listed, by its class');
  assert.equal(kindWord('gn:T.XXXX'), 'hill, mountain or other landform');
  assert.equal(kindWord('aat:300008347'), 'inhabited places');
  assert.equal(kindWord('indexvillaris:settlement'), 'settlement');
  assert.equal(kindWord('aat:300999999'), null); assert.equal(kindWord('wikidata:Q41176999'), null);
  const [c] = candidatesOf([[{ id: 'place:gn:1', name: 'X', namespace: 'gn', coords: [0, 0], raw: { namespace: 'gn', place_types: [{ identifier: 'PPL', label: 'P' }, { identifier: 'aat:300999999', label: 'tgn' }] } }]]);
  assert.deepEqual([c.kinds, c.kindCodes], [['populated place'], ['aat:300999999']]);
  assert.equal(W.name.kind(c.kinds, c.kindCodes), 'Kind of place: populated place');
  assert.equal(W.name.kind([], ['aat:300999999']), 'Kind of place: given only as a code (aat:300999999)');
  assert.equal(W.name.kind([], []), 'Kind of place: not said');
  assert.equal(sourceName('iv'), 'Index Villaris'); assert.equal(sourceName('zz'), 'zz');
});

test('answers are kept in memory by the queries as sent, the oldest let go', () => {
  const cache = createNearCache(2);
  cache.set('a', 1); cache.set('b', 2); cache.set('c', 3);
  assert.deepEqual([cache.get('a'), cache.get('b'), cache.get('c'), cache.size], [null, 2, 3, 2]);
});

test('the tool remembers which pane is shown and whether to offer the places near a click, in this browser, and checks what it reads back', () => {
  const kept = new Map(), storage = () => ({ getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v) });
  const prefs = georefPrefs({ storage });
  assert.deepEqual(prefs.read(), { show: null, nearby: null }, 'nothing chosen yet: the width decides which pane, and the question has not been asked');
  prefs.set({ show: 'image' }); prefs.set({ nearby: 'yes' });
  assert.deepEqual(JSON.parse(kept.get(PREFS)), { show: 'image', nearby: 'yes' });
  assert.deepEqual(georefPrefs({ storage }).read(), { show: 'image', nearby: 'yes' }, 'read back by another load');
  assert.deepEqual(SHOW_CHOICES, ['both', 'image', 'world']);
  // What another page of the origin could have written is not believed.
  assert.deepEqual(prefsOf({ show: 'everything', nearby: true }), { show: null, nearby: null });
  kept.set(PREFS, '{not json');
  assert.deepEqual(georefPrefs({ storage }).read(), { show: null, nearby: null });
  // A browser that refuses storage: kept for the page only, and nothing thrown.
  const refused = georefPrefs({ storage: () => { throw new Error('denied'); } });
  assert.deepEqual(refused.set({ nearby: 'no' }), { show: null, nearby: 'no' }); assert.deepEqual(refused.read(), { show: null, nearby: 'no' });
});

test('how the page is used (the drawing mode, the control points\' pane and the fit\'s notes left open) is kept under its own key, apart from the preferences, and checked as it is read back', () => {
  const kept = new Map(), storage = () => ({ getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v) });
  const u = georefUi({ storage });
  assert.deepEqual(u.read(), { draw: null, points: false, fit: false, read: null, takePos: true, takeName: true }, 'nothing chosen: Point, and both panes folded');
  u.set({ draw: 'box' }); u.set({ points: true });
  assert.deepEqual(JSON.parse(kept.get(UI_PREFS)), { draw: 'box', points: true, fit: false, read: null, takePos: true, takeName: true });
  assert.equal(kept.get(PREFS), undefined, 'the preferences\' own key is not written');
  assert.deepEqual(uiOf({ draw: 'lasso', points: 'yes', fit: 1 }), { draw: null, points: false, fit: false, read: null, takePos: true, takeName: true }, 'what is not one of its values is not believed');
  kept.set(UI_PREFS, '{not json');
  assert.deepEqual(georefUi({ storage }).read(), { draw: null, points: false, fit: false, read: null, takePos: true, takeName: true });
  const refused = georefUi({ storage: () => { throw new Error('denied'); } });
  assert.deepEqual(refused.set({ fit: true }), { draw: null, points: false, fit: true, read: null, takePos: true, takeName: true }); assert.deepEqual(refused.read(), { draw: null, points: false, fit: true, read: null, takePos: true, takeName: true });
});

test('two tabs of one browser: an answer changed in one is what the other reads next, and a tab that last saw "yes" does not write it back when it changes something else', () => {
  const kept = new Map(), storage = () => ({ getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v) });
  const a = georefPrefs({ storage }), b = georefPrefs({ storage });
  a.set({ nearby: 'yes' });
  assert.equal(b.read().nearby, 'yes', 'the control: the second tab reads what the first wrote');
  a.set({ nearby: 'no' });
  assert.equal(b.read().nearby, 'no', 'withdrawn in one tab, it is withdrawn in the other at its next read');
  assert.deepEqual(b.set({ show: 'world' }), { show: 'world', nearby: 'no' }, 'and the other tab\'s change of pane does not put "yes" back');
  assert.deepEqual(JSON.parse(kept.get(PREFS)), { show: 'world', nearby: 'no' });
  assert.deepEqual(a.read(), { show: 'world', nearby: 'no' });
});

test('however unsure the fit, records of one name more than a few km apart are not one place', () => {
  const r = (id, km) => ({ id, name: 'Newton', altNames: [], coords: east(km), source: id.split(':')[1], modern: id.includes(':gn:') });
  const loose = { ...SEED, sigmaKm: 40 };
  assert.equal(NEAR_SAME_MAX_KM, 3);
  assert.deepEqual(groupNear([r('place:gn:1', 0), r('place:iv:2', 10)], loose).map((p) => p.members.map((m) => m.id)), [['place:gn:1'], ['place:iv:2']], '10 km apart: two places, though the fit is unsure by 40 km');
  assert.deepEqual(groupNear([r('place:gn:1', 0), r('place:iv:2', 2.5)], loose).map((p) => p.members.map((m) => m.id)), [['place:iv:2', 'place:gn:1']], 'the control: 2.5 km apart, within the limit, they are one');
});

test('the likely places come first within the fit’s margin of error: towns, villages, places in two sources or more, each by distance; then the rest, and all beyond the margin, by distance', () => {
  const T = (...ids) => ({ place_types: ids.map((i) => ({ identifier: i, label: i.startsWith('aat:') ? 'tgn' : 'x' })) });
  const lists = [[
    rec('place:gn:1', 'Newtown Estate', east(0.4), { place_types: [{ identifier: 'PPLX', label: 'P' }] }),   // a suburb, nearest of all
    rec('place:gn:2', 'Odiham', east(2.2), { place_types: [{ identifier: 'PPL', label: 'P' }] }),
    rec('place:gn:3', 'Long Sutton', east(1.3), { place_types: [{ identifier: 'PPL', label: 'P' }] }),
    rec('place:gn:4', 'Hook', east(2.9), { place_types: [{ identifier: 'PPL', label: 'P' }] }),
    rec('place:gn:5', 'Farton', east(7.0), { place_types: [{ identifier: 'PPL', label: 'P' }] }),
  ], [
    rec('place:iv:1', 'Eashapt', east(2.0), { place_types: [{ identifier: 'settlement', label: 'indexvillaris' }] }),   // a 1680 spelling, of one source
    rec('place:tgn:2', 'Odiham', east(2.1), T('aat:300008347', 'aat:300008375')),                                       // towns
    rec('place:iv:2', 'ODIHAM', east(2.3), { alt_names: ['Odiham'], place_types: [{ identifier: 'settlement', label: 'indexvillaris' }] }),
    rec('place:tgn:3', 'Long Sutton', east(1.4), T('aat:300008347', 'aat:300008372')),                                  // villages
    rec('place:iv:4', 'Hook', east(3.0), { place_types: [{ identifier: 'settlement', label: 'indexvillaris' }] }),      // two sources, no standing said
    rec('place:tgn:5', 'Farton', east(7.1), T('aat:300008347', 'aat:300008375')),                                       // a town, beyond the margin
  ]].map((l) => l.map((c) => ({ ...c, altNames: c.alt_names, coords: c.repr_point, raw: c })));
  const a = nearAnswer(lists, { queries: [{ limit: 500 }, { limit: 500 }] });
  const by = (id) => a.records.find((r) => r.id === id);
  assert.deepEqual(['place:tgn:2', 'place:tgn:3', 'place:gn:2', 'place:gn:1', 'place:iv:1'].map((id) => standingOf(by(id))), ['town', 'village', null, null, null],
    'GeoNames says "populated place" of a town and of a suburb alike, and Index Villaris "settlement": neither tells a town');
  assert.equal(standingOf({ kinds: [], kindCodes: ['market-town'] }), 'town'); assert.equal(standingOf({ kinds: ['farm village'], kindCodes: [] }), null); assert.equal(standingOf({ kinds: ['chief town of a fourth-order division'] }), null);
  // The margin: the fit's sigma, and never less than 2 km.
  assert.deepEqual([NEAR_LIKELY_MIN_KM, nearMarginKm({ sigmaKm: 0.4 }), nearMarginKm({ sigmaKm: 4.23 }), nearMarginKm(null)], [2, 2, 4.2, 2]);
  const seed = { ...SEED, sigmaKm: 4.2 };
  const places = groupNear(a.records, seed);
  assert.deepEqual(places.map((p) => [p.name, p.likely, Math.round(p.km * 10) / 10]), [
    ['Odiham', 'town', 2.1],            // fourth by distance, first here
    ['Long Sutton', 'village', 1.3],
    ['Hook', 'several', 2.9],
    ['Newtown Estate', null, 0.4],      // then the rest by distance
    ['Eashapt', null, 2],
    ['Farton', null, 7],                // a town, but beyond the margin: by distance
  ]);
  // The control: by distance alone, as it was, the town is fourth; and with a fit sure to 2 km only what is within 2 km is put first.
  assert.deepEqual([...places].sort((x, y) => x.km - y.km).map((p) => p.name), ['Newtown Estate', 'Long Sutton', 'Eashapt', 'Odiham', 'Hook', 'Farton']);
  assert.deepEqual(groupNear(a.records, { ...SEED, sigmaKm: 0.5 }).map((p) => [p.name, p.likely]), [['Long Sutton', 'village'], ['Newtown Estate', null], ['Eashapt', null], ['Odiham', null], ['Hook', null], ['Farton', null]]);
  // The card: headed by the modern name, with what the historical gazetteers write beside it; its record (id, distance, position) is still the first member's.
  const odiham = places[0];
  assert.deepEqual([odiham.name, odiham.nameFrom, odiham.id, odiham.members.map((m) => m.id), odiham.spellings], ['Odiham', 'gn', 'place:tgn:2', ['place:tgn:2', 'place:iv:2', 'place:gn:2'], [{ name: 'ODIHAM', source: 'Index Villaris' }]]);
  assert.equal(places.reduce((n, p) => n + p.members.length, 0), a.records.length, 'nothing is dropped');
  assert.match(W.name.near.ordered(4.2, true), /Towns, villages and places in two sources or more come first where they are within about 4 km.*then the rest by distance/);
  assert.equal(W.name.near.ordered(4.2, false), 'In order of distance.');
  assert.doesNotMatch(W.name.near.found(169, 8, 12, false), /nearest/, 'a list in this order is not called the nearest');
});

test('a neighbour that lists a place’s name is not taken for it: no card is headed with one place and gives another’s position', () => {
  // From the live answer near Odiham: Index Villaris “Hill-Side” lists “Hook” among its names, 2.65 km from Getty TGN’s Hook, which is 2.07 km from GeoNames’.
  const r = (id, name, km, altNames = []) => ({ id, name, altNames, coords: east(km), source: id.split(':')[1], modern: id.includes(':gn:') });
  const hook = [r('place:iv:1', 'Hill-Side', 0, ['Hook']), r('place:tgn:2', 'Hook', 2.65), r('place:gn:3', 'Hook', 4.7)];
  const places = groupNear(hook, { ...SEED, sigmaKm: 3 });
  assert.equal(NEAR_ALIAS_KM, 1);
  assert.deepEqual(places.map((p) => [p.name, p.members.map((m) => m.id)]), [['Hook', ['place:tgn:2', 'place:gn:3']], ['Hill-Side', ['place:iv:1']]]);
  // The controls: a respelling close by is still one place, and records of one name further apart still join.
  assert.deepEqual(groupNear([r('place:iv:1', 'Kingsworthy', 0, ['Kings Worthy']), r('place:gn:2', 'Kings Worthy', 0.4)], { ...SEED, sigmaKm: 3 }).map((p) => [p.name, p.members.length]), [['Kings Worthy', 2]]);
  // What still chains through records of the card's own name does not rename it: the modern record is too far from the one the card uses.
  const chained = groupNear([r('place:iv:1', 'Newton', 0), r('place:tgn:2', 'Newton', 2.5, ['Newtown']), r('place:gn:3', 'Newtown', 3.2)], { ...SEED, sigmaKm: 3 });
  assert.deepEqual(chained.map((p) => [p.name, p.id, p.members.length]), [['Newton', 'place:iv:1', 3]]);
});

test('a list cut or capped short of how far out the fit may be never gives its own reach as that uncertainty', () => {
  for (const likely of [true, false]) {
    const said = W.name.near.ordered(33, likely, 3.86);
    assert.match(said, /The list reaches about 4 km, and the fit may be out by more than that\.$/);
    assert.doesNotMatch(said, /which is how far out|3\.86/);
  }
  assert.match(W.name.near.ordered(2, true, 12), /within about 2 km, which is how far out the fit may be/);
  assert.doesNotMatch(W.name.near.ordered(2, true, 12), /more than that/);
  assert.match(W.name.near.none(3.86, 33), /within about 4 km of where the fit so far puts your click, and the fit may be out by more than that\./);
  assert.doesNotMatch(W.name.near.none(12, 2), /more than that/);
  assert.match(nearNote({ point: [-1.308, 51.063], radiusKm: 3.86, points: 4 }), /within about 4 km of/);
  assert.deepEqual([roughKm(0.004), roughKm(0.83), roughKm(0.999), roughKm(12)], ['about 10 m', 'about 830 m', 'about 1 km', 'about 12 km']);
});

test('a card is headed by a Latin-script name, English where the records of the place show it (WHG titles GeoNames records “Ярмут” and “Saŭtamptono”)', () => {
  const at = [-1.404, 50.904];
  const r = (id, name, altNames = []) => ({ id, name, altNames, coords: at, source: id.split(':')[1], modern: /:(gn|wd|osm):/.test(id) });
  const head = (records) => { const [p] = groupNear(records, { lonLat: at, sigmaKm: 1 }); return [p.name, p.nameFrom, p.names]; };
  const soton = [r('place:gn:1', 'Saŭtamptono', ['Southampton', 'southampton', 'saŭtamptono', 'Саутгемптон']), r('place:tgn:2', 'Southampton'), r('place:iv:3', 'SOUTHAMP.', ['Southampton'])];
  assert.equal(head([...soton, r('place:tm:4', 'Southampton')])[0], 'Southampton');
  assert.ok(head([...soton, r('place:tm:4', 'Southampton')])[2].includes(foldName('Саутгемптон')), 'the other names are still searched by typing');
  const yar = r('place:gn:5', 'Ярмут', ['Yarmouth på Isle of Wight', 'Yarmouth', 'ярмут', 'yarmouth']);
  assert.deepEqual(head([yar, r('place:osm:6', 'Yarmouth')]).slice(0, 2), ['Yarmouth', 'osm']);
  // Alone: an alternative name in Latin letters.
  assert.deepEqual(head([yar]).slice(0, 2), ['Yarmouth', null]);
  // A neighbour with a longer name, written by more records, does not take the town's head.
  assert.equal(headName(yar, [yar, r('place:tgn:7', 'Yarmouth', []), r('place:wd:8', 'Yarmouth Castle'), r('place:iv:9', 'Yarmouth Castle')]).name, 'Yarmouth');
  // Controls: a modern name that others write, or that nothing outvotes, stands; so does one in other letters with no Latin name at all.
  assert.equal(head([r('place:gn:1', 'Kings Worthy'), r('place:iv:2', 'Kingsworthy', ['Kings Worthy']), r('place:tm:3', 'Kingsworthy', ['Kings Worthy'])])[0], 'Kings Worthy');
  assert.equal(head([r('place:gn:1', 'Saŭtamptono', ['Southampton'])])[0], 'Saŭtamptono', 'nothing says which name is English: it stands');
  assert.equal(head([r('place:gn:1', 'Ярмут')])[0], 'Ярмут');
  assert.deepEqual(['Saŭtamptono', 'Hawaiʻi', 'Ярмут', '1680'].map(isLatin), [true, true, false, false]);
});
