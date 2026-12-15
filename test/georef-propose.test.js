// Name proposals from the fit (src/engine/georef/propose.js). Each absence has a presence control.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fromMercator } from '../src/engine/georef/index.js';
import { seedFor, rerank, roundSeed, proposalWords, createProposalCache, SEED_WEIGHT, TOP_SHOWN, nameScores, cacheParts, proposeOrder, shownOf, originOf, seedSummary } from '../src/engine/georef/propose.js';
import { SHOWN_AT_ONCE } from '../src/engine/georef/name-route.js';
import { candidatesOf, nameQueries, namedPoint } from '../src/engine/georef/name-route.js';

const W = 2000, H = 1500, TH = (20 * Math.PI) / 180, S = 10, OX = -20000, OY = 6700000;
const truth = (x, y) => [OX + S * (Math.cos(TH) * x + Math.sin(TH) * y), OY + S * (Math.sin(TH) * x - Math.cos(TH) * y)];
const at = (x, y) => ({ pixel: [x, y], geo: fromMercator(truth(x, y)), origin: 'clicked' });
const PTS = [[100, 100], [1900, 200], [1800, 1400], [200, 1300], [1000, 700]].map(([x, y]) => at(x, y));
const OPTS = { width: W, height: H };
const near = (g, km) => [g[0] + km / 111.32 / Math.cos((g[1] * Math.PI) / 180), g[1]];

test('the seed lands where the true map puts a pixel, and is absent with one point', async () => {
  const target = at(1400, 500).geo;
  const s = await seedFor([1400, 500], PTS, OPTS);
  assert.ok(Math.hypot((s.lonLat[0] - target[0]) * 70, (s.lonLat[1] - target[1]) * 111) < 0.05, 'within 50 m');
  assert.equal(s.points, 5); assert.equal(s.fit, 'polynomial');
  assert.equal(await seedFor([1400, 500], PTS.slice(0, 1), OPTS), null);
  assert.equal((await seedFor([1400, 500], PTS.slice(0, 2), OPTS)).fit, 'helmert');
});

test('sigma is at least 1 km, widens away from the points and outside their hull, and is half the baseline for two', async () => {
  const inside = await seedFor([1000, 700], PTS, OPTS), outside = await seedFor([-500, -500], PTS, OPTS);
  assert.ok(inside.sigmaKm >= 1);
  assert.ok(outside.sigmaKm > inside.sigmaKm * 2);
  const two = await seedFor([500, 500], PTS.slice(0, 2), OPTS);
  assert.ok(two.sigmaKm > 5 && two.sigmaKm < 20, `${two.sigmaKm}`); // the two points are about 18 km apart
});

const HITS = [
  { id: 'a', score: 100, repr_point: near(at(1400, 500).geo, 40) }, // best name, far away
  { id: 'b', score: 95, repr_point: near(at(1400, 500).geo, 1) },   // near, a little worse name
  { id: 'c', score: 60, repr_point: near(at(1400, 500).geo, 0.5) }, // near, a poor name
  { id: 'd', score: 95, repr_point: null },
];
test('a near candidate with a nearly as good name moves up, a poor name does not overtake, the best name stays marked and present', async () => {
  const seed = await seedFor([1400, 500], PTS, OPTS);
  const r = rerank(HITS, seed);
  assert.equal(r[0].id, 'b');
  assert.ok(r.findIndex((c) => c.id === 'c') > r.findIndex((c) => c.id === 'a'), 'a poor name does not overtake the best');
  assert.equal(r.length, 4, 'nothing dropped');
  assert.equal(r.filter((c) => c.bestName).length, 1);
  assert.equal(r.find((c) => c.bestName).id, 'a');
  assert.equal(r.find((c) => c.id === 'a').beyond, true);
  assert.equal(r.find((c) => c.id === 'b').beyond, false);
  assert.equal(r.find((c) => c.id === 'd').seedDistanceKm, null);
});

test('with no seed the order WHG returned is kept; with a seed ties keep that order', async () => {
  const r0 = rerank(HITS, null);
  assert.deepEqual(r0.map((c) => c.id), ['a', 'b', 'c', 'd']);
  assert.ok(r0.every((c) => c.seedDistanceKm === null));
  const ties = [{ id: 'x', score: 90, repr_point: [0, 0] }, { id: 'y', score: 90, repr_point: [0, 0] }];
  assert.deepEqual(rerank(ties, { lonLat: [0, 0], sigmaKm: 5, points: 3 }).map((c) => c.id), ['x', 'y']);
  assert.deepEqual(rerank([...ties].reverse(), { lonLat: [0, 0], sigmaKm: 5, points: 3 }).map((c) => c.id), ['y', 'x']);
});

test('a wrong seed far away changes nothing, so a poisoned guess cannot hide the best name', async () => {
  const far = { lonLat: near(at(1400, 500).geo, 34), sigmaKm: 5, points: 5 };
  assert.deepEqual(rerank(HITS, far).map((c) => c.id), ['a', 'b', 'd', 'c'], 'the returned order is kept');
  assert.equal(rerank(HITS, far)[0].id, 'a');
  assert.ok(SEED_WEIGHT <= 15);
});

test('the seed sent anywhere is rounded to three decimals; the words say how it was suggested', async () => {
  assert.deepEqual(roundSeed([-0.123456, 51.987654]), [-0.123, 51.988]);
  const seed = await seedFor([1400, 500], PTS, OPTS);
  const r = rerank(HITS, seed);
  assert.match(proposalWords(r.find((c) => c.id === 'b'), seed), /Suggested by the fit so far \(5 points\)/);
  assert.match(proposalWords(r.find((c) => c.id === 'a'), seed), /much further than the fit expects/);
  assert.doesNotMatch(proposalWords(r.find((c) => c.id === 'b'), seed), /much further/);
  assert.equal(proposalWords(r[0], null), '');
});

test('the cache is keyed on text, Scope and limit, not the seed, and forgets on clear', () => {
  const c = createProposalCache();
  c.set('Sithney ', 'scope1', 200, [1]);
  assert.deepEqual(c.get(' sithney', 'scope1', 200), [1]);
  assert.equal(c.get('sithney', 'scope2', 200), undefined);
  assert.equal(c.get('sithney', 'scope1', 20), undefined);
  assert.equal(c.size, 1); c.clear(); assert.equal(c.size, 0);
});

// ---- The wiring's pure parts: what the page (src/georef/app.js) does with an answer ---------------------------------

// A lookup's answer as the page has it: two lists (the modern name's, then the label's), candidates as createLookup gives them.
const cand = (id, name, score, coords) => ({ id, name, score, coords, namespace: 'gn', hasGeom: false });
const HERE = at(1400, 500).geo;
const LISTS = [
  [cand('far', 'Stanstead', 100, near(HERE, 40)), cand('near', 'Stanstead Abbots', 95, near(HERE, 1)), cand('poor', 'Stansted', 60, near(HERE, 0.5))],
  [cand('near', 'Stanstead Abbots', 100, near(HERE, 1)), cand('nowhere', 'Stanstead St Margarets', 90, null)],
];
const listed = () => candidatesOf(LISTS, ['name', 'label']);

test('the name scores are read once, by id, the highest of the lists a candidate is in; a candidate with none counts as 0', () => {
  const s = nameScores(LISTS);
  assert.deepEqual([...s], [['far', 100], ['near', 100], ['poor', 60], ['nowhere', 90]]);
  assert.deepEqual([...nameScores([[{ id: 'x' }, { id: 'y', score: 'high' }], null])], [['x', 0], ['y', 0]]);
  assert.equal(nameScores(null).size, 0);
});

test('with two points or more the nearer candidate is listed first, marked as moved up, and a point made from it is proposed; with one point nothing moves and it is named', async () => {
  const marks = nameScores([LISTS[0]]), list = candidatesOf([LISTS[0]], ['name']);
  assert.deepEqual(list.map((c) => c.id), ['far', 'near', 'poor'], 'the gazetteer\'s own order');
  // One point: no seed, the gazetteer's order, nothing moved, no words, and a point made from any of them is named.
  const none = await seedFor([1400, 500], PTS.slice(0, 1), OPTS);
  const plain = proposeOrder(list, marks, none);
  assert.equal(none, null);
  assert.deepEqual(plain.map((c) => c.id), ['far', 'near', 'poor']);
  assert.deepEqual(plain.map((c) => [c.movedUp, c.words, c.beyond, c.seedDistanceKm]), [[false, '', false, null], [false, '', false, null], [false, '', false, null]]);
  assert.deepEqual(plain.map(originOf), ['named', 'named', 'named']);
  // Two points and five: the nearer one, its name a little worse, comes first; the best name match is still there, marked.
  for (const n of [2, 5]) {
    const seed = await seedFor([1400, 500], PTS.slice(0, n), OPTS);
    const r = proposeOrder(list, marks, seed);
    assert.deepEqual(r.map((c) => c.id), ['near', 'far', 'poor'], `${n} points`);
    assert.deepEqual(r.map((c) => c.bestName), [false, true, false]);
    assert.deepEqual(r.map((c) => c.movedUp), [true, false, false]);
    assert.deepEqual(r.map(originOf), ['proposed', 'named', 'named'], 'proposed only for the one the seed moved up');
    assert.deepEqual(r.map((c) => c.position), [1, 0, 2]);
    assert.match(r[0].words, new RegExp(`^Suggested by the fit so far \\(${n} points\\): (about 1 km|less than 1 km) from where this point should fall`));
    assert.equal(r.length, list.length, 'none dropped');
    assert.deepEqual(seedSummary(seed).points, n);
  }
  // Beyond three sigma: flagged in its words, still listed.
  const five = await seedFor([1400, 500], PTS, OPTS), r5 = proposeOrder(list, marks, five);
  assert.equal(r5.find((c) => c.id === 'far').beyond, true); assert.match(r5.find((c) => c.id === 'far').words, /much further than the fit expects; check it/);
  assert.equal(r5.find((c) => c.id === 'near').beyond, false);
  // The page's candidate is passed on as it was, and no score with it.
  const { bestName, topName, seedDistanceKm, beyond, position, movedUp, words, ...rest } = r5[0];
  assert.deepEqual(rest, list[1]);
  assert.equal(JSON.stringify(r5).includes('score'), false); assert.equal(JSON.stringify(r5).includes('repr_point'), false);
  assert.ok(JSON.stringify(rerank([{ id: 'a', score: 1, repr_point: null }], five)).includes('nameScore'), 'the control: rerank itself has them');
  assert.equal(seedSummary(null), null);
  assert.deepEqual(seedSummary({ lonLat: [-0.123456, 51.987654], sigmaKm: 2.3456, points: 3, fit: 'helmert' }), { lonLat: [-0.123, 51.988], sigmaKm: 2.35, points: 3, fit: 'helmert' });
});

test('candidates of two queries: the first with the best name score is the one marked; one with no position is not moved up, and says so; nothing is chosen', async () => {
  const seed = await seedFor([1400, 500], PTS, OPTS);
  const r = proposeOrder(listed(), nameScores(LISTS), seed);
  assert.deepEqual(r.map((c) => c.id), ['near', 'far', 'nowhere', 'poor']);
  assert.deepEqual(r.filter((c) => c.bestName).map((c) => c.id), ['far'], 'one mark, on the gazetteer\'s own first');
  const nowhere = r.find((c) => c.id === 'nowhere');
  assert.equal(nowhere.movedUp, false, 'it stands above a poorer name by its name alone: the seed, which knows nothing of it, did not move it');
  assert.ok(r.indexOf(nowhere) < nowhere.position, 'though it is listed higher than the merged lists had it');
  assert.deepEqual(r.map((c) => c.movedUp), [true, false, false, false], 'the control: the one the seed did move');
  assert.match(nowhere.words, /has no position for this one/);
  assert.equal(namedPoint(nowhere, { pixel: [1, 2] }), null, 'and no point can be made at a position it does not have');
  assert.ok(r.every((c) => !('chosen' in c) && !('selected' in c)));
  // The point a chosen candidate makes: the name route's, with the origin this module gives.
  const p = { ...namedPoint(r[0], { pixel: [1400, 500], label: 'Stansted Abbatis' }), origin: originOf(r[0]) };
  assert.equal(p.origin, 'proposed'); assert.equal(p.source, 'WHG'); assert.deepEqual(p.geo.map((v) => Math.round(v * 1e3)), near(HERE, 1).map((v) => Math.round(v * 1e3)));
  assert.equal({ ...namedPoint(r[1], { pixel: [1400, 500] }), origin: originOf(r[1]) }.origin, 'named');
});

test('an answer is kept under the names, the Scope as sent and the limit: the same request is found again, another Scope or limit is not, and the seed is no part of it', () => {
  const uk = { where: { mode: 'countries', countries: ['GB'] } }, fr = { where: { mode: 'countries', countries: ['FR'] } };
  const a = nameQueries({ label: 'Hartford', name: 'Hertford', scope: uk }), b = nameQueries({ label: 'Hartford', name: 'Hertford', scope: fr });
  const c = nameQueries({ label: 'Hartford', name: 'Hertford', scope: uk, limit: 20 }), d = nameQueries({ label: 'hartford ', name: ' HERTFORD', scope: uk });
  const cache = createProposalCache();
  cache.set(...cacheParts(a.queries), 'kept');
  assert.equal(cache.get(...cacheParts(a.queries)), 'kept');
  assert.equal(cache.get(...cacheParts(d.queries)), 'kept', 'the same names in other capitals');
  assert.equal(cache.get(...cacheParts(b.queries)), undefined);
  assert.equal(cache.get(...cacheParts(c.queries)), undefined);
  assert.equal(cacheParts(a.queries).length, 3); assert.equal(cacheParts(a.queries)[2], 200);
  assert.equal(JSON.stringify(cacheParts(a.queries)).includes('GB'), true);
});

test('the best name match is never behind "show more": with a dozen nearer places listed first it is kept in view, marked, with the others whose names match as well, up to a cap', async () => {
  const seed = await seedFor([1400, 500], PTS, OPTS);
  // Thirteen homonyms the gazetteer scores 100, all 40 km and more away, and twelve places a little worse by name right where the fit puts the point.
  const homonyms = Array.from({ length: 13 }, (_, i) => cand(`h${i}`, 'Newton', 100, near(HERE, 40 + i)));
  const nearby = Array.from({ length: 12 }, (_, i) => cand(`n${i}`, `Newton ${i}`, 95, near(HERE, 0.1 * i)));
  const lists = [[...homonyms, ...nearby]], list = candidatesOf(lists, ['label']);
  const ranked = proposeOrder(list, nameScores(lists), seed);
  assert.equal(ranked.length, 25);
  assert.deepEqual(ranked.slice(0, SHOWN_AT_ONCE).map((c) => c.id), nearby.map((c) => c.id), 'the fit lists the twelve nearer places first');
  const best = ranked.findIndex((c) => c.bestName);
  assert.equal(ranked[best].id, 'h0'); assert.ok(best >= SHOWN_AT_ONCE, `the best name match is number ${best + 1} in the fit's order: behind "show more" if only the first twelve were shown`);
  assert.equal(ranked.filter((c) => c.topName).length, 13); assert.ok(ranked.filter((c) => c.topName).every((c) => c.id.startsWith('h')));
  // In view: the first twelve, then every one of the thirteen, each marked as kept in view; the best name match among them, marked as that.
  const view = shownOf(ranked, SHOWN_AT_ONCE);
  assert.deepEqual(view.slice(0, 12).map((c) => c.id), nearby.map((c) => c.id));
  assert.deepEqual(view.slice(12).map((c) => c.id), homonyms.map((c) => c.id));
  assert.ok(view.slice(12).every((c) => c.pinned === true) && view.slice(0, 12).every((c) => !c.pinned));
  assert.equal(view.filter((c) => c.bestName).length, 1); assert.equal(view.find((c) => c.bestName).id, 'h0');
  assert.equal(JSON.stringify(view).includes('score'), false, 'and still no score is passed on');
  // With all of them asked for, none is pinned (the control for the mark), and none is listed twice.
  const all = shownOf(ranked, 36);
  assert.equal(all.length, 25); assert.ok(all.every((c) => !c.pinned)); assert.equal(new Set(all.map((c) => c.id)).size, 25);
  // A cap: of forty homonyms, TOP_SHOWN are kept in view, and the best name match is always one of them, even when it would be the last.
  const forty = [[...nearby, ...Array.from({ length: 40 }, (_, i) => cand(`h${i}`, 'Newton', 100, near(HERE, 40 + i)))]];
  const many = shownOf(proposeOrder(candidatesOf(forty, ['label']), nameScores(forty), seed), SHOWN_AT_ONCE);
  assert.equal(TOP_SHOWN, 24); assert.equal(many.length, 12 + 24); assert.ok(many.some((c) => c.bestName));
  const farBest = [[...Array.from({ length: 30 }, (_, i) => cand(`h${i}`, 'Newton', 100, near(HERE, 80 - i)))]];
  const rankedFar = proposeOrder(candidatesOf(farBest, ['label']), nameScores(farBest), seed);
  assert.ok(shownOf(rankedFar, 12, { cap: 12 }).some((c) => c.bestName), 'the best name match is in view whatever the cap');
  assert.equal(shownOf(rankedFar, 12, { cap: 12 }).length, 12 + (rankedFar.findIndex((c) => c.bestName) >= 12 ? 1 : 0));
  // With no seed (the gazetteer's own order) the same holds: a best match only the second query found, far down the merged list, is in view.
  const merged = [[...Array.from({ length: 14 }, (_, i) => cand(`a${i}`, `Aston ${i}`, 80 - i, near(HERE, i)))], [cand('b', 'Aston', 100, near(HERE, 3))]];
  const plain = shownOf(proposeOrder(candidatesOf(merged, ['name', 'label']), nameScores(merged), null), SHOWN_AT_ONCE);
  assert.equal(plain.length, 13); assert.equal(plain[12].id, 'b'); assert.equal(plain[12].bestName, true); assert.equal(plain[12].pinned, true);
  assert.deepEqual(shownOf([], 12), []); assert.deepEqual(shownOf(null, 12), []);
});

test('the seed\'s sigma is from a leave-one-out figure of the seed\'s OWN fit: one made with another fit is not used, and its own is worked out', async () => {
  // Five points, so the seed is an affine fit. One point is out by about 3 km, so the leave-one-out figure is large and sigma with it.
  const pts = PTS.map((p, i) => (i === 4 ? { ...p, geo: near(p.geo, 3) } : p));
  const own = await seedFor([1400, 500], pts, OPTS);
  assert.equal(own.fit, 'polynomial');
  assert.ok(own.sigmaKm > 3, `its own leave-one-out figure widens sigma: ${own.sigmaKm}`);
  // The page's fit is Helmert here: its figure, however small or large, is not the affine seed's.
  const helmertSmall = await seedFor([1400, 500], pts, { ...OPTS, looRmsMetres: 1, looFit: 'helmert' });
  const helmertHuge = await seedFor([1400, 500], pts, { ...OPTS, looRmsMetres: 500000, looFit: 'helmert' });
  assert.equal(helmertSmall.sigmaKm, own.sigmaKm); assert.equal(helmertHuge.sigmaKm, own.sigmaKm);
  assert.equal((await seedFor([1400, 500], pts, { ...OPTS, looRmsMetres: 500000 })).sigmaKm, own.sigmaKm, 'nor one that does not say which fit it is of');
  // The control: a figure of the same fit is used as given.
  const same = await seedFor([1400, 500], pts, { ...OPTS, looRmsMetres: 500000, looFit: 'polynomial' });
  assert.ok(same.sigmaKm > 100 * own.sigmaKm / 10 && same.sigmaKm > 900, `${same.sigmaKm}`);
});
