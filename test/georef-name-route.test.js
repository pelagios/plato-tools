// The map-image tool's name route, its pure part (src/engine/georef/name-route.js; docs/plans/georeference-a-map.md,
// 4.3, 13.3 and 14.2): the queries a label and a modern name make within a Scope, what an answer is, the control
// point a candidate chosen makes, and the page's rules that can be read from its source. A stand-in gazetteer
// answers here: nothing goes on the network. Every refusal or absence asserted has a control beside it in the
// same test that succeeds or is present.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { NAME_LIMIT, SHOWN_AT_ONCE, MIN_CHARS, PAUSE_MS, hasWhere, enoughTyped, nameQueries, candidatesOf, answerOf, namedPoint, identityOf, problemKind, createAnswerCache } from '../src/engine/georef/name-route.js';
import { controlPoint, pointsCsv, readPointsCsv, scaleWarning } from '../src/engine/georef/author.js';
import { createLookup, memoryLedger, WHG_ENDPOINT, GazetteerError } from '../src/engine/gazetteer/index.js';
import { placeQuery, WHG_REQUESTS_A_DAY } from '../src/engine/krisis/lookup.js';
import { GEOREF_WORDS as W } from '../src/engine/words.js';
import { pageSource } from './page-source.js';

const HERTS = { where: { mode: 'place', place: { id: 'gn:2647043', label: 'Hertfordshire' } } };
const AREA = { where: { mode: 'area', area: { type: 'Polygon', coordinates: [[[-0.6, 51.6], [0.2, 51.6], [0.2, 52.1], [-0.6, 52.1], [-0.6, 51.6]]] } } };
const GB = { where: { mode: 'countries', countries: ['gb'] } };

/** A stand-in WHG: `answers[query]` is the result for a name, else nothing; every request's body is kept. */
function fakeWhg(answers, { status = 200, perQuery = {} } = {}) {
  const bodies = [], headers = [];
  const fetch = async (url, init = {}) => {
    headers.push(init.headers || {});
    const body = JSON.parse(init.body); bodies.push(body);
    if (status !== 200) return new Response(JSON.stringify({ detail: 'Invalid API token' }), { status, headers: { 'WWW-Authenticate': 'Bearer' } });
    const out = { attribution: null };
    for (const [k, q] of Object.entries(body.queries)) out[k] = { result: answers[q.query] || [], ...(perQuery[q.query] || {}) };
    return new Response(JSON.stringify(out), { status: 200 });
  };
  const lookup = createLookup({ endpoint: WHG_ENDPOINT, token: 'test-token', fetch, shared: false, locks: null, ledger: memoryLedger(), queryRate: null, entityRate: null, maxRetries: 0, sleep: async () => {} });
  return { lookup, bodies, headers };
}
const cand = (id, name, point, more = {}) => ({ id, name, score: 100, match: false, description: 'Country: GB', ccodes: ['GB'], repr_point: point, namespace: id.split(':')[1], alt_names: [], has_geom: false, ...more });
const HERTFORD = cand('place:gn:2647042', 'Hertford', [-0.07854, 51.79588], { place_types: [{ identifier: 'PPLA2', label: 'P' }] });
const HERTFORD_OSM = cand('place:osm:n27365306', 'Hertford', [-0.0779, 51.7959], { score: 97, place_types: [{ identifier: 'town', label: 'osm' }] });
const HARTFORD = cand('place:gn:2647140', 'Hartford End', [0.41, 51.83], { score: 80, place_types: [{ identifier: 'aat:300008372', label: 'tgn' }] });
const COUNTY = cand('place:tgn:7008153', 'Hertfordshire', [-0.25, 51.83], { has_geom: true, place_types: [{ identifier: 'aat:300000774', label: 'tgn' }] });

test('with no Where in the Scope nothing is to be sent, whatever else it holds; with one, the queries are made', () => {
  for (const scope of [null, undefined, {}, { where: { mode: 'anywhere' } }, { types: [{ id: 'aat:300008347', label: 'Inhabited places' }], when: { start: 1500, end: 1600 }, sources: ['gn'] },
    { where: { mode: 'countries', countries: [] } }, { where: { mode: 'place', place: { id: 'not an id' } } }]) {
    assert.equal(hasWhere(scope), false, JSON.stringify(scope));
    assert.deepEqual(nameQueries({ label: 'Hartford', name: 'Hertford', scope }), { refused: 'scope' });
  }
  for (const scope of [HERTS, AREA, GB]) { assert.equal(hasWhere(scope), true); assert.equal(nameQueries({ label: 'Hartford', scope }).queries.length, 1); }
  assert.deepEqual(nameQueries({ label: '  ', name: '', scope: HERTS }), { refused: 'nothing' }, 'and no name is nothing to ask');
  assert.match(W.name.noScope, /^Nothing was sent: a name is looked up only within a Scope/);
  assert.match(W.name.noScope, /the countries, a place in the gazetteer that contains your map \(its county, say\), or an area you draw/);
});

test('the modern name is asked first, then the label, in one request of two queries, each within the Scope as every lookup sends it, and each asking for 200', async () => {
  const plan = nameQueries({ label: ' Hartford ', name: 'Hertford', scope: HERTS });
  assert.deepEqual(plan.queries.map((q) => q.query), ['Hertford', 'Hartford']);
  assert.deepEqual(plan.order, ['name', 'label']);
  assert.equal(NAME_LIMIT, 200); assert.ok(plan.queries.every((q) => q.limit === 200));
  // The Scope reaches WHG as contained_in, bounds or countries: the same keys Krisis's own query for a place carries.
  const krisis = placeQuery({ iri: 'https://example.org/p', label: 'Hertford' }, { scope: HERTS }).sent;
  assert.deepEqual(plan.queries[0].params, { contained_in: ['gn:2647043'] }); assert.deepEqual(krisis.contained_in, ['gn:2647043']);
  assert.deepEqual(nameQueries({ label: 'Ware', scope: AREA }).queries[0].params, { bounds: AREA.where.area });
  assert.deepEqual(nameQueries({ label: 'Ware', scope: GB }).queries[0].params, { countries: ['GB'] });
  // Sent: one POST, two queries, the names and the Scope and nothing else (no point, no country of its own, no area_only).
  const whg = fakeWhg({ Hertford: [HERTFORD, HERTFORD_OSM], Hartford: [HARTFORD, HERTFORD] });
  const lists = await whg.lookup.reconcile(plan.queries);
  assert.equal(whg.bodies.length, 1, 'one request');
  assert.deepEqual(whg.bodies[0].queries, { q0: { contained_in: ['gn:2647043'], query: 'Hertford', type: 'Place', limit: 200 }, q1: { contained_in: ['gn:2647043'], query: 'Hartford', type: 'Place', limit: 200 } });
  assert.equal(whg.headers[0].Authorization ?? whg.headers[0].authorization, 'Bearer test-token', 'the token only in the header');
  assert.ok(!JSON.stringify(whg.bodies[0]).includes('test-token'));
  // The label alone, and the two the same name: one query.
  assert.deepEqual(nameQueries({ label: 'Hartford', scope: HERTS }).order, ['label']);
  assert.equal(nameQueries({ label: 'ware', name: 'Ware', scope: HERTS }).queries.length, 1);
  // A different Scope, name or limit is a different request (the cache's key); the same is the same.
  const key = (o) => nameQueries({ label: 'Hartford', name: 'Hertford', scope: HERTS, ...o }).key;
  assert.equal(key({}), key({ label: 'Hartford  ' }));
  assert.equal(new Set([key({}), key({ scope: GB }), key({ name: 'Hertforde' }), key({ limit: 20 })]).size, 4);
  return lists;
});

test('the candidates: the modern name\'s first, in the gazetteer\'s own order, then those only the label found, each once; with kind, source, identifier and position, and no score', async () => {
  const plan = nameQueries({ label: 'Hartford', name: 'Hertford', scope: HERTS });
  const whg = fakeWhg({ Hertford: [HERTFORD, HERTFORD_OSM, COUNTY], Hartford: [HARTFORD, HERTFORD] });
  const a = answerOf(await whg.lookup.reconcile(plan.queries), plan.order);
  assert.equal(a.kind, 'found');
  assert.deepEqual(a.candidates.map((c) => [c.id, c.foundBy]), [['place:gn:2647042', 'both'], ['place:osm:n27365306', 'name'], ['place:tgn:7008153', 'name'], ['place:gn:2647140', 'label']]);
  const [first, , county, village] = a.candidates;
  assert.deepEqual(first, { id: 'place:gn:2647042', iri: 'https://w3id.org/whg/id/place:gn:2647042', name: 'Hertford', description: 'Country: GB', kinds: ['chief town of a second-order division'], kindCodes: [], source: 'gn', coords: [-0.07854, 51.79588], area: false, foundBy: 'both' });
  assert.deepEqual(a.candidates[1].kinds, ['town'], 'a source\'s own word for the kind, in words');
  assert.deepEqual(village.kinds, ['villages'], 'an AAT type by its label');
  assert.equal(county.area, true, 'an outline in the gazetteer: its point is a representative one');
  assert.ok(a.candidates.every((c) => !('score' in c) && !('match' in c) && !('confidence' in c)), 'no score is kept: it is relative to its own answer');
  assert.ok(Object.keys(first).includes('coords'), 'the control: the position is kept');
  // Same-name places are both listed, neither chosen: two Hertfords, in the order given.
  assert.deepEqual(a.candidates.filter((c) => c.name === 'Hertford').map((c) => c.source), ['gn', 'osm']);
  // A re-sort (the proposals' seam) may reorder, and may not lose a candidate: one that does is not used.
  const reversed = candidatesOf(await whg.lookup.reconcile(plan.queries), plan.order, { reorder: (l) => l.reverse() });
  assert.deepEqual(reversed.map((c) => c.id), a.candidates.map((c) => c.id).reverse());
  assert.deepEqual(candidatesOf(await whg.lookup.reconcile(plan.queries), plan.order, { reorder: (l) => l.slice(1) }).map((c) => c.id), a.candidates.map((c) => c.id));
  assert.equal(SHOWN_AT_ONCE, 12);
});

test('an empty answer adds nothing and is said as that; an answer refused, or a Scope WHG could not apply, is not "no place found"', async () => {
  const plan = nameQueries({ label: 'Mancloghay', name: 'Maenclochog', scope: HERTS });
  const none = answerOf(await fakeWhg({}).lookup.reconcile(plan.queries), plan.order);
  assert.deepEqual(none, { kind: 'none' });
  assert.match(W.name.none, /no point was added\. About a quarter of the names on an old map find none: try the other name, a looser spelling, or click the map yourself\.$/);
  // The control: the same names with a candidate are found.
  assert.equal(answerOf(await fakeWhg({ Maenclochog: [HERTFORD] }).lookup.reconcile(plan.queries), plan.order).kind, 'found');
  // A query refused inside a 200 (its empty list is not a finding), and a contained_in WHG could not apply (failed closed).
  const refused = await fakeWhg({}, { perQuery: { Maenclochog: { error: 'Query refused' } } }).lookup.reconcile(plan.queries);
  assert.deepEqual(answerOf(refused, plan.order), { kind: 'unanswered' });
  const closed = await fakeWhg({}, { perQuery: { Maenclochog: { scope: { applied: false } }, Mancloghay: { scope: { applied: false } } } }).lookup.reconcile(plan.queries);
  assert.deepEqual(answerOf(closed, plan.order), { kind: 'failed-closed' });
  assert.deepEqual(answerOf([], plan.order), { kind: 'unanswered' }, 'no answer at all is not an empty one');
  assert.match(W.name.problem.unanswered, /this is not “no place found”/);
});

test('a candidate chosen makes the control point at the gazetteer\'s position: origin named, the record\'s w3id, source WHG, the label and the name kept, and the CSV carries them', async () => {
  const plan = nameQueries({ label: 'Hartford', name: 'Hertford', scope: HERTS });
  const [c] = answerOf(await fakeWhg({ Hertford: [HERTFORD] }).lookup.reconcile(plan.queries), plan.order).candidates;
  const p = namedPoint(c, { pixel: [812.5, 640], label: ' Hartford ', name: 'Hertford' });
  assert.deepEqual(p, { pixel: [812.5, 640], geo: [-0.07854, 51.79588], origin: 'named', source: 'WHG', id: 'https://w3id.org/whg/id/place:gn:2647042', label: 'Hartford', name: 'Hertford' });
  assert.deepEqual(controlPoint(p, { width: 2000, height: 1500 }), { pixel: [812.5, 640], geo: [-0.07854, 51.79588], origin: 'named', label: 'Hartford', name: 'Hertford', id: p.id, source: 'WHG' });
  const csv = pointsCsv([controlPoint(p)]);
  assert.equal(csv.split('\n')[1], '812.5,640,-0.07854,51.79588,Hartford,Hertford,https://w3id.org/whg/id/place:gn:2647042,WHG,named,');
  assert.deepEqual(readPointsCsv(csv), [controlPoint(p)], 'and it reads back as it was');
  // With no modern name given, the gazetteer's own name for the record is the point's name; the label stays the map's.
  assert.deepEqual(identityOf(c, { label: 'Hartford', name: '' }), { source: 'WHG', id: p.id, label: 'Hartford', name: 'Hertford' });
  // A record with no position makes no point of its own (the control above made one).
  assert.equal(namedPoint({ ...c, coords: null }, { pixel: [1, 1], label: 'x' }), null);
});

test('a candidate kept as the identity only: the position is the one marked, the point is the user\'s (origin clicked), and the record is still named; a position marked that is the gazetteer\'s own is recorded as the gazetteer\'s; this is the rule under the scale gate and for an area', () => {
  const c = { id: 'place:tgn:7008153', iri: 'https://w3id.org/whg/id/place:tgn:7008153', name: 'Hertfordshire', coords: [-0.25, 51.83], area: true };
  const p = namedPoint(c, { pixel: [10, 20], label: 'Hartfordshire', name: '', geo: [-0.1234567891, 51.7654321987] });
  assert.deepEqual(p, { pixel: [10, 20], geo: [-0.1234568, 51.7654322], origin: 'clicked', source: 'WHG', id: c.iri, label: 'Hartfordshire', name: 'Hertfordshire' });
  assert.notDeepEqual(p.geo, c.coords, 'not the gazetteer\'s point');
  assert.equal(namedPoint(c, { pixel: [10, 20], label: 'Hartfordshire' }).origin, 'named', 'the control: without a click it is the gazetteer\'s');
  // The world map's centre marked where "Show it on the world map" had put it is the gazetteer's position, and is recorded as that:
  // never as a place the user found. A hair away (the seventh place of a degree, about a centimetre) it is the user's.
  assert.equal(namedPoint(c, { pixel: [10, 20], geo: [-0.25, 51.83] }).origin, 'named');
  assert.equal(namedPoint(c, { pixel: [10, 20], geo: [-0.25000001, 51.83] }).origin, 'named', 'the same to seven places');
  assert.equal(namedPoint(c, { pixel: [10, 20], geo: [-0.2500002, 51.83] }).origin, 'clicked');
  assert.equal(namedPoint({ ...c, coords: null }, { pixel: [10, 20], geo: [-0.25, 51.83] }).origin, 'clicked', 'a record with no position of its own gave none');
  assert.match(W.name.identityNext('Hertfordshire'), /Hertfordshire is kept as this point’s identity; its position is yours to give\..*The world map has not been moved to the gazetteer’s position\.$/);
  // The gate is author.js's: a map under about 20 km across; a county map is not gated.
  const box = (w, s, e, n) => [[w, n], [e, n], [e, s], [w, s]];
  assert.match(scaleWarning(box(-0.10, 51.75, 0.0, 51.80)), /covers only about/);
  assert.equal(scaleWarning(box(-0.75, 51.6, 0.2, 52.1)), null);
  assert.match(W.name.scaleGate, /kept as the name’s identity only: you then click where the map draws it/);
  assert.match(W.name.area, /only a representative one/);
});

test('when to ask: three letters or more on a pause of about 400 ms, never per letter; the failures in words; the answers kept in memory only', () => {
  assert.equal(MIN_CHARS, 3); assert.equal(PAUSE_MS, 400);
  assert.equal(enoughTyped('Wa', ''), false); assert.equal(enoughTyped('War', ''), true); assert.equal(enoughTyped('', ' Ware '), true); assert.equal(enoughTyped('  W a ', ''), true);
  assert.equal(problemKind(null), null);
  assert.equal(problemKind(new GazetteerError('x', { status: 429, kind: 'quota' })), 'quota');
  assert.equal(problemKind(new GazetteerError('x', { status: 401, kind: 'auth' })), 'auth');
  assert.equal(problemKind(Object.assign(new Error('no'), { name: 'PermissionError' })), 'permission');
  assert.equal(problemKind(new Error('odd')), 'server');
  for (const k of ['permission', 'quota', 'auth', 'rate', 'network', 'server', 'unanswered']) assert.ok(W.name.problem[k], k);
  // "At least": the lookup sends a request again when the gazetteer asks for a pause (up to five times), and the tool counts each asking once.
  assert.equal(W.name.usedShort(7, WHG_REQUESTS_A_DAY), 'Requests from this tab: at least 7 (of 5,000 a day).');
  assert.match(W.name.usedTip, /counted once\. The daily allowance is for your token, shared with every other lookup/);
  assert.match(read('src/engine/gazetteer/index.js'), /if \(tries < maxRetries\) \{ await sleep\(backoff\(tries, 1000\), signal\); continue; \}/, 'the lookup does send again');
  const cache = createAnswerCache(2);
  cache.set('a', { kind: 'none' }); cache.set('b', { kind: 'none' }); cache.set('c', { kind: 'found', candidates: [] });
  assert.equal(cache.get('a'), null, 'the oldest let go'); assert.deepEqual(cache.get('c'), { kind: 'found', candidates: [] }); assert.equal(cache.size, 2);
});

// ---- The page's rules that its source shows (the behaviour itself is checked in a browser: e2e/app_test.py, georef_checks) ----
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
test('the page: it asks only through the page\'s one lookup, checks the Scope before the permission and the token, keeps nothing of an answer in storage, reads no score itself (the proposals\' module does, and passes none on), and puts the candidates in order with that module', () => {
  const page = read('src/georef/app.js'), pure = read('src/engine/georef/name-route.js'), propose = read('src/engine/georef/propose.js');
  assert.match(page, /host\.lookup\(\)\.reconcile\(plan\.queries/);
  assert.doesNotMatch(page, /createLookup|\bfetch\(|XMLHttpRequest|sendBeacon/, 'no lookup or request of its own');
  assert.match(pageSource(), /createLookup\(/, 'the control: the search finds a lookup made where one is (the page\'s)'); assert.match(read('src/chora/basemaps.js'), /\bfetch\(/, 'and a request where one is');
  assert.match(pageSource(), /lookup: \(\) => whgLookup\(\), onRefused: \(f\) => refusedToo\.add\(f\),\n\s+\/\/ Within the Scope in force/, 'the page gives it its one lookup');
  // The order of the refusals: the Scope first (nothing is sent with no Where, whatever else stands).
  const [scope, permission, token] = ["refuseName('scope')", "refuseName('permission')", "refuseName('token')"].map((t) => page.indexOf(`{ ${t}; return; }`));
  assert.ok(scope > 0 && scope < permission && permission < token && token < page.indexOf('host.lookup().reconcile'), [scope, permission, token].join(' '));
  // What is written to storage is the count alone; the token is never read but to know there is one.
  assert.deepEqual([...page.matchAll(/sessionStorage\.setItem\(([A-Z_]+)/g)].map((m) => m[1]).sort(), ['RELOADING', 'REQUESTS']);
  assert.doesNotMatch(page, /localStorage/);
  assert.match(read('src/lib/kept-file.js'), /localStorage/, 'the control: the search finds it where it is used'); assert.match(page, /sessionStorage/, 'and the page\'s own storage is the session\'s');
  assert.deepEqual([...page.matchAll(/permissions\.token\.get\(\)[^;,)]*/g)].map((m) => m[0].replace(/\s+/g, ' ')).filter((t) => !/(===|!==) null/.test(t)), [], 'the token is only ever compared with null');
  assert.doesNotMatch(page, /console\.(log|info|debug)/);
  assert.match(page, /console\.warn\(/, 'the control: the page\'s one warning is found by a search of that shape');
  // No score is read by the page or by the pure name route. ONE module reads it, propose.js (nameScores and rerank, to put the
  // candidates in order), and what it hands the page has none (test/georef-propose.test.js: no score is passed on).
  assert.doesNotMatch(page + pure, /\.score\b|confidence/, 'no score is read or shown by the page or the name route');
  assert.match(propose, /\.score\b/, 'the control: the search finds a score where it is read');
  assert.doesNotMatch(propose, /confidence/);
  assert.deepEqual([...propose.matchAll(/\.score\b/g)].length, [...propose.matchAll(/c\??\.score \?\? 0|typeof c\?\.score === 'number' && Number\.isFinite\(c\.score\) \? c\.score/g)].reduce((n, m) => n + m[0].split('.score').length - 1, 0), 'and only in nameScores and rerank');
  assert.match(pure, /typesOf\(c\)/, 'the control: the search finds what the module does read of a candidate');
  // The fit-seeded proposals are another module (propose.js), which the page uses: the answer is re-sorted where it is
  // shown, kept in propose.js's cache (in memory), and a point's origin is that module's to say. The pure name route
  // does not import it: its order is the gazetteer's.
  assert.match(page, /import \{ seedFor, createProposalCache, nameScores, cacheParts, proposeOrder, shownOf, originOf, seedSummary \} from '\.\.\/engine\/georef\/propose\.js';/);
  assert.match(page, /const answers = createProposalCache\(\);/);
  assert.match(page, /ranked: proposeOrder\(found, marks, seed\)/);
  assert.match(page, /origin: rankedForNow\(\) \? originOf\(c\) : 'named'/, 'proposed only from a list put in order for the pixel being placed');
  assert.equal([...page.matchAll(/host\.lookup\(\)\.reconcile\(/g)].length, 2, 'two places ask the gazetteer (a name searched for, and the places near a click: test/georef-nearby.test.js): putting the candidates in order asks nothing');
  assert.doesNotMatch(pure, /from '[^']*propose\.js'/);
  assert.match(pure, /from '\.\.\/krisis\/lookup\.js'/, 'the control: an import is found by that search');
  assert.match(pure, /reorder/);
  // Nothing of an answer is written to any storage: the cache is a Map in memory, and the page's only writes are the two flags above.
  assert.doesNotMatch(page + propose, /indexedDB|localStorage|getDirectory|caches\.open/);
  assert.match(read('src/georef/store.js') + read('src/lib/georef-kept.js'), /getDirectory/, 'the control: the search finds the private storage where the tool does use it (for the image and the points)');
  assert.doesNotMatch(propose, /sessionStorage/);
  assert.match(page, /sessionStorage\.setItem\(REQUESTS/, 'the control: found where the page writes its count');
  assert.match(propose, /const m = new Map\(\);/, 'the control: where the cache keeps what it keeps');
});

test('the page: keeping a candidate as the identity only does not move the world map to it or put the focus on "Mark the centre"; a list is put in order again for the pixel now clicked whatever the form was doing; a stale answer leaves a shown one alone', () => {
  const page = read('src/georef/app.js');
  const body = (name) => { const a = page.indexOf(`function ${name}(`); assert.ok(a > 0, name); return page.slice(a, page.indexOf('\n}\n', a)); };
  const keep = body('keepIdentity');
  assert.match(keep, /pending\.identity = \{ candidate: c,/);
  assert.doesNotMatch(keep, /jumpTo|flyTo|easeTo|setCenter|map-centre/, 'the map stays where the user has it, and Enter marks nothing');
  assert.match(keep, /\$\('next'\)\.focus\(/, 'the focus goes to the line that says what to do next');
  assert.match(page, /mapApi\.map\.jumpTo\(\{ center: c\.coords/, 'the control: "Show it on the world map" does move the map, and is found by that search');
  // Item: the list is always in the order of the CURRENT pixel.
  const mark = body('markImage');
  assert.match(mark, /if \(naming\.open && naming\.answer\?\.kind === 'found'\) showAnswer\(/);
  assert.doesNotMatch(mark, /naming\.phase/, 'not only when the form is at rest with an answer');
  assert.match(body('askName'), /if \(naming\.phase === 'asking' && naming\.asked === plan\.key\) \{ naming\.phase = 'idle'; naming\.asked = null; \}/);
  assert.match(body('renderName'), /inSight\.map\(\(c\) => \{/, 'what is listed is what shownOf() puts in view');
  // Files written from the fit wait for the fit of the points as they are.
  assert.match(body('output'), /const fit = kind === 'prj' \? null : await currentFit\(\);/); assert.match(body('output'), /if \(!fit && kind !== 'csv' && kind !== 'prj'\)/);   // (the control points are written with or without a fit; with one, the file says which points it leaves out)
  assert.match(body('saveDataset'), /const fit = await currentFit\(\);/);
  // What is proposed from the fit so far (the seed of the names, the places near a click) is proposed from the points the fit uses: not one left out of it (omit.js).
  assert.match(page, /const seedPoints = \(\) => work\.points\.filter\(\(_, i\) => i !== redo && !isOmitted\(i\)\);/);
  assert.doesNotMatch(body('output') + body('saveDataset'), /worldFile\(fitted\)|cornerSnippet\(fitted\)|georeferenceRecord\(work\.points, fitted|fit: fitted/, 'never from whatever fit happens to be at hand');
  assert.match(body('output'), /worldFile\(fit\)/, 'the control: the world file is written, from the fit waited for');
  assert.match(page, /origin: 'entered' \}, null, said\)/, 'a point typed as numbers is recorded as entered');
});

// ---- The widened searches (the fallback for a name the Scope's own search does not find) ----------------------------------
import { widenOf, widenNote, discRadiusKm, MIN_DISC_KM } from '../src/engine/georef/name-route.js';
import { proposeOrder, nameScores } from '../src/engine/georef/propose.js';

/** A stand-in that answers by what each query carries: nothing inside a Scope, the far place with no filter, the near one in a disc. Also counts requests at once in flight. */
function fakeWhgByFilter({ far, near }) {
  const bodies = []; let inFlight = 0, most = 0;
  const fetch = async (url, init = {}) => {
    inFlight++; most = Math.max(most, inFlight); await new Promise((r) => setTimeout(r, 15));
    const body = JSON.parse(init.body); bodies.push(body); inFlight--;
    const out = { attribution: null };
    for (const [k, q] of Object.entries(body.queries)) out[k] = { result: q.radius !== undefined ? [near] : q.countries || q.contained_in || q.bounds ? [] : [far, near] };
    return new Response(JSON.stringify(out), { status: 200 });
  };
  const lookup = createLookup({ endpoint: WHG_ENDPOINT, token: 'test-token', fetch, shared: false, locks: null, ledger: memoryLedger(), queryRate: null, entityRate: null, maxRetries: 0, sleep: async () => {} });
  return { lookup, bodies, most: () => most };
}
const FAR = cand('place:gn:1', 'Fernley', [2.35, 48.85]);                       // Paris: far from the map
const NEAR = cand('place:gn:2', 'Fernley', [-0.08, 51.8], { score: 90 });       // near Hertford
const SEED = { lonLat: [-0.0785, 51.796], sigmaKm: 4, points: 3, fit: 'helmert' };

test('an empty answer from the Scope is the cue to OFFER a wider search: nothing wider is planned or sent by nameQueries unless the widen is given', async () => {
  const w = fakeWhgByFilter({ far: FAR, near: NEAR });
  const plan = nameQueries({ label: 'Fernley', scope: GB });
  const scoped = answerOf(await w.lookup.reconcile(plan.queries), plan.order);
  assert.deepEqual(scoped, { kind: 'none' });
  assert.equal(w.bodies.length, 1, 'the scoped search was one request; the widened ones are not run by anything here');
  assert.equal(plan.widen, undefined);
  // The control: with the Scope the stand-in gave nothing, and with no filter it gives something, so the empty answer is the Scope's doing.
  const w2 = nameQueries({ label: 'Fernley', widen: widenOf('wide') });
  assert.equal(answerOf(await w.lookup.reconcile(w2.queries), w2.order).kind, 'found');
});

test('a widened search with no Scope sends no filter at all (no countries, contained_in, bounds, lat, lng or radius), needs no Scope, and the candidates are the gazetteer\'s own, none chosen', async () => {
  const w = fakeWhgByFilter({ far: FAR, near: NEAR });
  const plan = nameQueries({ label: 'Fernley', name: 'Fernleigh', scope: null, widen: widenOf('wide') });   // no Scope set: the refusal does not apply to a stated exception
  assert.equal(plan.refused, undefined);
  assert.deepEqual(nameQueries({ label: 'Fernley', scope: null }), { refused: 'scope' }, 'the control: without the exception the Scope is still mandatory');
  assert.deepEqual(plan.queries.map((q) => q.params), [undefined, undefined]);
  assert.ok(plan.queries.every((q) => q.limit === NAME_LIMIT && q.type === 'Place'));
  const lists = await w.lookup.reconcile(plan.queries);
  const sent = Object.values(w.bodies[0].queries);
  assert.ok(sent.every((q) => !['countries', 'contained_in', 'bounds', 'lat', 'lng', 'radius'].some((k) => k in q)), JSON.stringify(sent));
  const found = answerOf(lists, plan.order);
  assert.deepEqual(found.candidates.map((c) => c.id), ['place:gn:1', 'place:gn:2']);
  assert.equal(plan.widen.kind, 'wide');
  // Even with a Scope set, 'wide' does not use it.
  const withScope = nameQueries({ label: 'Fernley', scope: GB, widen: widenOf('wide') });
  assert.deepEqual(withScope.queries[0].params, undefined);
  assert.notEqual(withScope.key, nameQueries({ label: 'Fernley', scope: GB }).key, 'and a widened answer is kept under its own key');
});

test('a widened candidate far beyond 3 sigma of the fit is flagged, not hidden, and not put first; with no fit nothing is flagged and the words say so', async () => {
  const w = fakeWhgByFilter({ far: FAR, near: NEAR });
  const plan = nameQueries({ label: 'Fernley', widen: widenOf('wide') });
  const lists = await w.lookup.reconcile(plan.queries);
  const found = answerOf(lists, plan.order).candidates;
  const ranked = proposeOrder(found, nameScores(lists), SEED);
  assert.deepEqual(ranked.map((c) => [c.id, c.beyond]).sort(), [['place:gn:1', true], ['place:gn:2', false]], 'the far one is flagged, the near one is not, both are there');
  assert.match(ranked.find((c) => c.id === 'place:gn:1').words, /much further than the fit expects/);
  assert.equal(ranked.length, 2, 'nothing dropped');
  const none = proposeOrder(found, nameScores(lists), null);
  assert.deepEqual(none.map((c) => [c.id, c.beyond]), [['place:gn:1', false], ['place:gn:2', false]], 'the control: no fit, no flag, the gazetteer\'s order');
  assert.match(W.name.wideNoFit, /fewer than two control points/);
});

test('a disc search sends lat, lng and radius only (no Scope key), the radius three sigma and at least 10 km; it needs a seed; its answer is the near place', async () => {
  const w = fakeWhgByFilter({ far: FAR, near: NEAR });
  assert.equal(widenOf('disc', null), null, 'no fit, no disc');
  assert.equal(widenOf('disc', { lonLat: [NaN, 1], sigmaKm: 3 }), null);
  assert.equal(discRadiusKm({ sigmaKm: 0.2 }), MIN_DISC_KM); assert.equal(discRadiusKm({ sigmaKm: 4 }), 12); assert.equal(discRadiusKm({ sigmaKm: 4.1 }), 13);
  const widen = widenOf('disc', SEED);
  assert.deepEqual(widen, { kind: 'disc', point: [-0.0785, 51.796], radiusKm: 12 });
  const plan = nameQueries({ label: 'Fernley', scope: GB, widen });
  assert.deepEqual(plan.queries[0].params, { lat: 51.796, lng: -0.0785, radius: 12 });
  assert.deepEqual(nameQueries({ label: 'Fernley', widen: { kind: 'disc', point: [0, 0], radiusKm: 0 } }), { refused: 'widen' });
  const found = answerOf(await w.lookup.reconcile(plan.queries), plan.order);
  const sent = Object.values(w.bodies[0].queries)[0];
  assert.deepEqual([sent.lat, sent.lng, sent.radius, sent.countries, sent.contained_in, sent.bounds], [51.796, -0.0785, 12, undefined, undefined, undefined]);
  assert.deepEqual(found.candidates.map((c) => c.id), ['place:gn:2']);
});

test('the note a point made from a widened search carries says so, with the Scope or the disc used; no widen, no note; it is kept in the record, the CSV and the dataset text', () => {
  assert.equal(widenNote(null, 'Scope: GB'), null);
  assert.match(widenNote(widenOf('wide'), 'Scope: GB'), /^Found by a search wider than the Scope: the name was searched with no Scope at all.* The Scope set was Scope: GB; it was not used/);
  assert.match(widenNote(widenOf('disc', SEED)), /^Found by a search wider than the Scope: the name was searched within 12 km of -0\.0785, 51\.796 \(longitude, latitude\)/);
  const note = widenNote(widenOf('wide'), 'Scope: GB');
  const p = namedPoint(NEAR_CANDIDATE(), { pixel: [5, 5], label: 'Fernley', note });
  assert.equal(p.note, note); assert.equal(p.origin, 'named');
  assert.equal(namedPoint(NEAR_CANDIDATE(), { pixel: [5, 5], label: 'Fernley' }).note, undefined, 'the control: an ordinary point has no note');
  const kept = controlPoint(p);
  assert.equal(kept.note, note);
  const back = readPointsCsv(pointsCsv([kept]));
  assert.equal(back[0].note, note, 'the note survives the CSV (it has a comma in it)');
  assert.equal(controlPoint({ pixel: [1, 1], geo: [0, 51] }).note, undefined);
});
const NEAR_CANDIDATE = () => ({ id: NEAR.id, iri: 'https://w3id.org/whg/id/place:gn:2', name: 'Fernley', coords: NEAR.repr_point });

test('one request in flight: a wider search asked while another is out waits its turn in the page\'s one lookup, and the page runs neither of its offers by itself', async () => {
  const w = fakeWhgByFilter({ far: FAR, near: NEAR });
  const a = nameQueries({ label: 'Fernley', scope: GB }), b = nameQueries({ label: 'Fernley', widen: widenOf('wide') }), c = nameQueries({ label: 'Fernley', widen: widenOf('disc', SEED) });
  await Promise.all([a, b, c].map((p) => w.lookup.reconcile(p.queries)));
  assert.equal(w.bodies.length, 3);
  assert.equal(w.most(), 1, 'never two requests at once');
  // The page: the wide and disc searches start only from a button's click handler, never from the typing, Enter or the Scope's change.
  const page = readFileSync(new URL('../src/georef/app.js', import.meta.url), 'utf8');
  assert.deepEqual([...page.matchAll(/askName\(([^)]*)\)/g)].map((m) => m[1]).filter((a) => /widen/.test(a) && !/=/.test(a)), ['true, widen'], 'only widenName passes a widen');
  assert.match(page, /else if \(b\.id === 'georef-name-wide'\) widenName\('wide'\);/);
  assert.match(page, /if \(!naming\.open \|\| !pending\.pixel \|\| !naming\.scopedEmpty \|\| nameFlight \|\| naming\.phase === 'asking'\) return;/);
  assert.equal([...page.matchAll(/host\.lookup\(\)\.reconcile\(/g)].length, 2);   // the name's search, and the places near a click, which gives way to it (stopNear)
  assert.equal(PAUSE_MS, 400); assert.equal(SHOWN_AT_ONCE, 12);
});
