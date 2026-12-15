// Name proposals from the fit (src/engine/georef/propose.js). Each absence has a presence control.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fromMercator } from '../src/engine/georef/index.js';
import { seedFor, rerank, roundSeed, proposalWords, createProposalCache, SEED_WEIGHT } from '../src/engine/georef/propose.js';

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
