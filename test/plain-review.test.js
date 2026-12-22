// The match review's words in a scholar-facing workflow (src/engine/plain-review.js): one vocabulary (a suggestion, a match,
// a decision), laid over the tools' own, which are said outside one; and what a decision records is not among them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setPlain } from '../src/engine/plain-panels.js';
import { review, guardWords, rowWords, lookupPage, REVIEW_KEPT } from '../src/engine/words.js';
import { REVIEW_SAID, GUARD_SAID, ROW_SAID, LOOKUP_SAID, KEPT_SAID, CARD, PLAIN_REVIEW, PLAIN_GUARD, PLAIN_ROW, PLAIN_LOOKUP, COPY_REVIEW } from '../src/engine/plain-review.js';
import { PLAIN_FINISH } from '../src/engine/plain.js';
import { boxOf, fitTo } from '../src/krisis/map-fit.js';
import { GIVEN_KEYS } from '../src/engine/krisis/evidence.js';

const EXPERT = /attestation|candidate|reconcile|guard|\bFinish\b|dataset|identit/i;
const plainly = (fn) => { setPlain(true); try { return fn(); } finally { setPlain(null); } };

test('the review in plain words: the count is of what is decided, to decide and without a suggestion, and leaves out what there is none of', () => {
  assert.equal(PLAIN_REVIEW.progress({ total: 12, decided: 8, open: 1, none: 3, already: 0, unasked: 0 }, 9), 'Place 9 of 12. 8 decided, 1 to decide, 3 with no suggestion.');
  assert.equal(PLAIN_REVIEW.progress({ total: 4, decided: 0, open: 1, none: 0, already: 1, unasked: 2 }, 0), '0 decided, 1 to decide, 1 matched already in your data, 2 not looked up yet.');
});

test('the review in plain words: none of them an expert\'s, each said only in a scholar-facing workflow, and the tools\' own do say them', () => {
  const left = { total: 1, far: 1, ccodes: 0, kind: 0, km: 50, examples: [] };
  const said = () => [REVIEW_SAID.candidates(2), REVIEW_SAID.basisLabel, REVIEW_SAID.none, REVIEW_SAID.allDone, REVIEW_SAID.nameNeeded, REVIEW_SAID.kindConflict('lake', 'village'),
    GUARD_SAID.passes({ exact: true }), GUARD_SAID.fails('not-top'), GUARD_SAID.orders.guards, GUARD_SAID.accept(4), GUARD_SAID.none, GUARD_SAID.leftOut(left, 2, [2], 1), GUARD_SAID.ties([2, 3]),
    ROW_SAID.noteLabel, ROW_SAID.stateLabel, ...Object.values(ROW_SAID.states), LOOKUP_SAID.findLabel('la'), LOOKUP_SAID.candidates(1), LOOKUP_SAID.tryNames(2), LOOKUP_SAID.state('WHG', { state: 'answered', found: 0, sent: ['a'] })];
  for (const s of plainly(said)) assert.doesNotMatch(s, EXPERT, s);
  assert.ok(said().filter((s) => EXPERT.test(s)).length > 10);
  assert.equal(GUARD_SAID.accept(4), "Accept the 4 that pass WHG's guards");
  assert.equal(plainly(() => GUARD_SAID.accept(4)), 'Accept the 4 clear matches');
  assert.equal(plainly(() => GUARD_SAID.accept(1)), 'Accept the clear match');
  assert.equal(plainly(() => GUARD_SAID.leftOut({ total: 0 }, 1, [2])), '1 place has more than one clear match, and is left to you. 1 place has 2 suggestions of its name where it was looked for, and is left to you.');
  assert.equal(plainly(() => ROW_SAID.states.filter), 'Keep it, without a match');
  assert.equal(rowWords.states.filter, 'Keep without reconciling');
  assert.equal(plainly(() => LOOKUP_SAID.state('WHG', { state: 'answered', found: 0, sent: ['a'] })), 'WHG found nothing for this place.');
  assert.match(plainly(() => LOOKUP_SAID.state('WHG', { state: 'unanswered', sent: ['a'] })), /not a finding that it has no match/);   // never said as a finding
});

test('the review in plain words: what is recorded with a decision stays the engine\'s own words, whatever the page says', () => {
  for (const g of [PLAIN_GUARD, PLAIN_REVIEW, PLAIN_ROW, PLAIN_LOOKUP]) assert.equal(Object.hasOwn(g, 'basis'), false);
  assert.equal(plainly(() => GUARD_SAID.basis({ exact: true })), guardWords.basis({ exact: true }));
});

test('the review in plain words: a copy of the review is downloaded, by its button\'s own name, and no line sends the reader to a button that is not there', () => {
  assert.equal(PLAIN_FINISH.copy, COPY_REVIEW);
  const at = Date.UTC(2026, 11, 1), about = { at, reviewed: 3, fileReviewed: 1, chars: 6_000_000 };
  const lines = () => [KEPT_SAID.kept('browser'), KEPT_SAID.kept('tab'), KEPT_SAID.restored(about, 'browser'), KEPT_SAID.offered(about, 'browser'), KEPT_SAID.reopened(about, 'browser'), KEPT_SAID.tooBig(about), KEPT_SAID.notKept];
  for (const s of plainly(lines)) assert.doesNotMatch(s, /save the review/i, s);
  assert.ok(lines().filter((s) => /save the review/i.test(s)).length >= 4);
  assert.match(plainly(() => KEPT_SAID.tooBig(about)), new RegExp(COPY_REVIEW));
  assert.equal(KEPT_SAID.kept('browser'), REVIEW_KEPT.kept('browser'));
});

test('the review in plain words: each fact of a row with no heading of its own has one, and the button says how many matches it saves', () => {
  for (const k of GIVEN_KEYS) assert.ok(CARD.given[k], k);
  assert.equal(CARD.save(1), 'Save my match and go on');
  assert.equal(CARD.save(8), 'Save my 8 matches and go on');
  assert.equal(CARD.zero(12), 'WHG found no match for any of your 12 places.');
  assert.equal(CARD.someNone(9, 12, 3), '9 of your 12 places have suggestions. 3 have none:');
  assert.equal(CARD.someNone(0, 12, 3), 'WHG found nothing for 3 of your 12 places:');   // the rest matched already in the data
  assert.equal(CARD.still(0), '');
  assert.equal(review.decision(null), 'Not decided yet'); assert.equal(PLAIN_REVIEW.decision(null), '');
  assert.equal(PLAIN_REVIEW.decision({ kind: 'match', identityType: 'exactMatch' }), 'You decided: the same place');
  assert.ok(lookupPage.find('WHG'));
});

test('the review\'s map: fitted to the suggestions near the place, or near the first of them, and those far off named; with none near another, to all; the shorter way round the world', () => {
  const at = (n, x, y) => ({ n, at: [x, y] }), a = at(1, -2.45, 53.26), b = at(2, -2.63, 53.45), us = at(3, -71.2, 42.34);
  assert.deepEqual(fitTo([a, b, us], null), { points: [a.at, b.at], far: [3] });
  assert.deepEqual(fitTo([a, us], null), { points: [a.at, us.at], far: [] });
  assert.deepEqual(fitTo([a, b, us], [-71, 42]), { points: [us.at, [-71, 42]], far: [1, 2] });   // near the place's own point, not the first suggestion
  assert.deepEqual(fitTo([at(1, 179, -17), at(2, -179, -17), at(3, 0, 0)], null).far, [3]);
  assert.deepEqual(boxOf([[179, -17], [-179, -16]]), [179, -17, -179, -16]);
  assert.deepEqual(boxOf([[-3, 50], [2, 51]]), [-3, 50, 2, 51]);
  assert.equal(CARD.map.key(true, [3]), 'Each number is a suggestion below. The dot with no number is your own place. Number 3 is far from here: zoom out to see it.');
  assert.equal(CARD.map.key(false, [1, 2, 4]), 'Each number is a suggestion below. Numbers 1, 2 and 4 are far from here: zoom out to see them.');
});
