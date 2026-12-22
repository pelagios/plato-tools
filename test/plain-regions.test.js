// The regions' part of Map your data, in plain words (December 2026, a newcomer's walk of it: N1-N4, N11): what runs by
// itself, what each button says, and what is still to decide. The page's half is in e2e/app_test.py (myd_newcomer_checks).
import test from 'node:test';
import assert from 'node:assert/strict';
import { runsItself, backTo, regionOffer, lookUpRegions, regionsOpen, regionsDecided } from '../src/engine/plain-flow.js';
import { doneWords } from '../src/engine/plain-steps.js';
import { setPlain, REGION_SAID } from '../src/engine/plain-panels.js';
import { chooseRegion } from '../src/krisis/region-page.js';
import { newWork } from '../src/engine/krisis/lookup.js';

test('saving the decisions with the regions asks for nothing, so it runs by itself after the review, as saving without them does', () => {
  assert.equal(runsItself('map-your-data', 'relate'), true);
  assert.equal(runsItself('map-your-data', 'review'), false);
  assert.equal(backTo('map-your-data', ['columns', 'check', 'dataset', 'regions', 'lookup', 'review', 'relate']), 'review');
});

test('one level of regions is not called a level, and the button says what it looks up, and where', () => {
  assert.equal(regionOffer(9, ['County ']), 'Your table names 9 regions. Find them first, then your places inside them.');
  assert.equal(regionOffer(1, ['Level 1']), 'Your table names 1 region. Find it first, then your places inside it.');
  assert.equal(regionOffer(6, ['county ', 'parish']), 'Your places lie in 6 regions at 2 levels (county, then parish). Find the counties first, then the parishes inside them, then your places inside their parishes.');
  assert.equal(lookUpRegions(9), 'Look up 9 regions in WHG');
  assert.equal(lookUpRegions(1), 'Look up 1 region in WHG');
  assert.equal(lookUpRegions(2, 'County '), 'Look up 2 regions (county) in WHG');
  assert.equal(lookUpRegions(2, 'Level 1'), 'Look up 2 regions in WHG');
});

test('while a region is open the step says how many, and what to do; once none is, where the way on leads', () => {
  assert.deepEqual(regionsOpen(1), { head: '1 region still to decide:', tail: 'Choose a suggestion, or “None of these” to look for its places everywhere.' });
  assert.deepEqual(regionsOpen(3), { head: '3 regions still to decide:', tail: 'For each, choose a suggestion, or “None of these” to look for its places everywhere.' });
  assert.match(regionsOpen(1, 2).tail, /to look for its places in the region above it\.$/);
  assert.equal(regionsDecided(9), 'All 9 regions decided.');
  assert.equal(regionsDecided(1), 'The region is decided.');
  assert.equal(regionsDecided(2, 'county'), 'All 2 regions (county) decided.');
  assert.equal(doneWords('lookup.levels'), 'Go on to your places');
  setPlain(true);
  try { assert.equal(REGION_SAID.heading, 'Your regions');  } finally { setPlain(null); }
});

test('“This one” on a second suggestion of a region takes the place of the first; “Use both” keeps the two', () => {
  const KEY = 'https://ex.org/region-1', at = '2026-12-22T10:00:00Z';
  const cand = (n) => ({ id: `c${n}`, candidate_source: KEY, candidate_candidate: `https://w3id.org/whg/id/gn:${n}`, similarity_score: 1, candidate_status: 'suggested', generated_at: at, algorithm_version: 'x', other: { label: `York ${n}` } });
  const make = () => Object.assign(newWork({ title: 't', files: [] }, {}), { places: {}, regions: { [KEY]: { level: 1, names: ['Yorks'], label: 'Yorks', outcome: null, within: null } }, candidates: [cand(1), cand(2)] });
  const matched = (w) => w.candidates.filter((c) => c.decision?.kind === 'match').map((c) => c.id);
  const w = make();
  chooseRegion(w, 'c1', { identityType: 'closeMatch' }); assert.deepEqual(matched(w), ['c1']);
  chooseRegion(w, 'c2', { identityType: 'closeMatch' }); assert.deepEqual(matched(w), ['c2']);
  assert.equal(w.regions[KEY].outcome, 'matched');
  chooseRegion(w, 'c1', { identityType: 'closeMatch' }, { both: true }); assert.deepEqual(matched(w), ['c1', 'c2']);
});
