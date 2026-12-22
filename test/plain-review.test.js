// The match review's words in a scholar-facing workflow (src/engine/plain-review.js): one vocabulary (a suggestion, a match,
// a decision), laid over the tools' own, which are said outside one; and what a decision records is not among them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setPlain } from '../src/engine/plain-panels.js';
import { review, guardWords, rowWords, lookupPage, REVIEW_KEPT } from '../src/engine/words.js';
import { REVIEW_SAID, GUARD_SAID, ROW_SAID, LOOKUP_SAID, KEPT_SAID, CARD, givenLabel, PLAIN_REVIEW, PLAIN_GUARD, PLAIN_ROW, PLAIN_LOOKUP, COPY_REVIEW } from '../src/engine/plain-review.js';
import { PLAIN_FINISH } from '../src/engine/plain.js';
import { tallyOf } from '../src/engine/krisis/tally.js';
import { decide, decisionOf, decideAgain } from '../src/engine/krisis/work.js';
import * as R from '../src/engine/plain-review.js';
import * as FIT from '../src/krisis/map-fit.js';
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
  assert.equal(CARD.zero(12), 'The World Historical Gazetteer (WHG) found no match for any of your 12 places.');
  assert.equal(review.decision(null), 'Not decided yet'); assert.equal(PLAIN_REVIEW.decision(null), '');
  assert.equal(PLAIN_REVIEW.decision({ kind: 'match', identityType: 'exactMatch' }), 'You decided: the same place');
  assert.ok(lookupPage.find('WHG'));
});

test('the review\'s map: fitted to the suggestions near the place, or near the first of them, and those far off named; with none near another, to all; the shorter way round the world', () => {
  const at = (n, x, y) => ({ n, at: [x, y] }), a = at(1, -2.45, 53.26), b = at(2, -2.63, 53.45), us = at(3, -71.2, 42.34);
  assert.deepEqual(FIT.fitTo([a, b, us], null), { points: [a.at, b.at], far: [3] });
  assert.deepEqual(FIT.fitTo([a, us], null), { points: [a.at, us.at], far: [] });
  assert.deepEqual(FIT.fitTo([a, b, us], [-71, 42]), { points: [us.at, [-71, 42]], far: [1, 2] });   // near the place's own point, not the first suggestion
  assert.deepEqual(FIT.fitTo([at(1, 179, -17), at(2, -179, -17), at(3, 0, 0)], null).far, [3]);
  assert.deepEqual(FIT.boxOf([[179, -17], [-179, -16]]), [179, -17, -179, -16]);
  assert.deepEqual(FIT.boxOf([[-3, 50], [2, 51]]), [-3, 50, 2, 51]);
  assert.equal(CARD.map.key(true, [3]), 'Each number is a suggestion below. The dot with no number is your own place. Number 3 is far from here: zoom out to see it.');
  assert.equal(CARD.map.key(false, [1, 2, 4]), 'Each number is a suggestion below. Numbers 1, 2 and 4 are far from here: zoom out to see them.');
});

test('the review opened again is said in plain words: how many places are decided and where it is kept, with no file spoken of', () => {
  const said = plainly(() => KEPT_SAID.reopened({ at: Date.UTC(2026, 11, 1), reviewed: 1 }, 'browser'));
  assert.match(said, /^Your review is open again as you left it on .*, with 1 place decided\. Your decisions are kept in this browser as you go\./);
  assert.doesNotMatch(said, /\bfile\b|reviewed/);
  assert.match(plainly(() => KEPT_SAID.restored({ at: 0, reviewed: 3, fileReviewed: 0 }, 'tab')), /with 3 places decided\. .*this tab only/);
  assert.match(KEPT_SAID.reopened({ at: 0, reviewed: 1 }, 'browser'), /No file has this yet/);
});

test('where each place stands: by its latest lookup that answered, so that a search again which was not answered takes nothing from what an earlier one found', () => {
  const place = { label: 'x', names: ['x'], point: null }, work = { places: { a: place, b: place, c: place, d: place, e: place, f: { ...place, rowState: 'filter' } }, candidates: [
    { candidate_source: 'a' }, { candidate_source: 'a', decision: { kind: 'not-this' } }, { candidate_source: 'e', decision: { kind: 'match' } }, { candidate_source: 'e' }],
  lookups: [{ queries: { a: { state: 'answered', found: 2 }, b: { state: 'answered', found: 0 }, c: { state: 'answered', found: 1 }, d: { state: 'unanswered' } } }, { queries: { b: { state: 'unanswered' }, c: { state: 'pending' } } }] };
  const { at, ...n } = tallyOf(work);
  assert.deepEqual(Object.fromEntries(at), { a: 'open', b: 'none', c: 'already', d: 'unasked', e: 'decided', f: 'decided' });
  assert.deepEqual(n, { total: 6, suggested: 2, open: 1, decided: 2, none: 1, already: 1, unasked: 1 });
  // Answered later, the later answer is the one; and a review with no lookup at all (two datasets matched) has its places with nothing suggested.
  work.lookups.push({ queries: { b: { state: 'answered', found: 3 } } });
  assert.equal(tallyOf(work).at.get('b'), 'already');
  assert.equal(tallyOf({ ...work, lookups: [] }).at.get('b'), 'none');
});

test('two suggestions that read the same are told apart by where they are, one from the other; what reads differently, or has no point, is left as it is', () => {
  const of = (name, ...at) => ({ name, at: at.length ? at : null });
  const [a, b, c, d] = FIT.namedApart([of('N|GB', -2.45, 53.26), of('N|GB', -2.63, 53.45), of('N|US', -71, 42), of('N|GB')]);
  assert.deepEqual([a, c, d], [null, null, null]);
  assert.equal(CARD.from(b), '24 km north-west of number 1');
  assert.equal(CARD.from({ of: 1, km: 0.4, way: 'east' }), 'within 1 km of number 1');
  assert.equal(FIT.namedApart([of('N', 179.9, 0), of('N', -179.9, 0)])[1].way, 'east');   // across the antimeridian, the short way
});

test('a suggestion whose number lies under another on the map says so, one with no location says why it is not there, and the chosen one is told from its namesakes', () => {
  assert.deepEqual(FIT.sameSpot([[-2.4, 52.8], [-4.833, 52.017], [-4.833, 52.017], null, [-4.8335, 52.017], [-4.9, 52.017]]), [0, 0, 2, 0, 2, 0]);
  assert.equal(CARD.sameSpot(3), 'same spot as number 3'); assert.equal(CARD.nowhere, 'no location in WHG, so not on the map');
  assert.equal(CARD.lastSame('Newport', 3, 'Shropshire'), 'matched to number 3, Newport (Shropshire)');
  assert.equal(CARD.lastSame('Whitby', 0, ''), 'matched to Whitby');
});
test('what a bulk accept is saved as is said at its button, by the kind chosen for it; what it accepted is named', () => {
  assert.equal(R.savedAs('closeMatch', 8), 'They are saved as “much the same place”, until you confirm them one by one with “Same place”.');
  assert.equal(R.savedAs('closeMatch', 1), 'It is saved as “much the same place”, until you confirm it with “Same place”.');
  assert.equal(R.savedAs('exactMatch', 2), 'They are saved as “the same place”.');
  assert.equal(CARD.acceptedAs('Barnard Castelle', 'Barnard Castle'), 'Barnard Castelle as Barnard Castle'); assert.equal(CARD.acceptedAs('Whitby', 'Whitby'), 'Whitby');
  assert.equal(CARD.acceptedAs(CARD.apart('Whitby', 'row 6 of the sheet'), 'Whitby', 'Whitby'), 'Whitby, row 6 of the sheet');
});
test('a search again reports what it came to, and says what was asked and where', () => {
  assert.equal(CARD.foundAgain(['Mulgreve'], 3), 'Found suggestions for 1 of 3: “Mulgreve”.');
  assert.match(CARD.foundAgain([], 3), /nothing more was found\.$/);
  assert.equal(CARD.everywhere(['Mulgreve', 'Mulgrave'], false), 'Looked up everywhere, as Mulgreve and Mulgrave.');
  assert.equal(CARD.everywhere(['Mulgreve'], true), 'Looked up as you narrowed the search, as Mulgreve.');
  assert.match(CARD.tryNone(3), /these 3 with other forms of the names, and the other names in your table$/);
});
test('undone, an answer that was changed goes back to what it was, its reason and certainty with it; one made for the first time goes back to none', () => {
  const work = { candidates: [{ id: 'a', candidate_status: 'suggested' }, { id: 'b', candidate_status: 'suggested', decision: null }] };
  decide(work, 'a', 'distinct', { basis: 'Another county', at: '2026-12-01T10:00:00.000Z' });
  const before = structuredClone(work.candidates[0]), was = decisionOf(work, 'a'), none = decisionOf(work, 'b');
  decide(work, 'a', 'match'); decide(work, 'b', 'not-this');
  assert.equal(work.candidates[0].decision.kind, 'match');
  decideAgain(work, was); decideAgain(work, none);
  assert.deepEqual(work.candidates[0], before);
  assert.equal(work.candidates[0].decision.basis, 'Another county');
  assert.deepEqual(work.candidates[1], { id: 'b', candidate_status: 'suggested', decision: null });
  assert.throws(() => decideAgain(work, { id: 'z' }), /No candidate z/);
});

test('a column of the table is shown under its own heading, one named like a part of every object too; a field the tools know has its plain name', () => {
  for (const k of ['constructor', 'toString', '__proto__', 'Hundred']) assert.equal(givenLabel(k), k);
  assert.equal(givenLabel('within'), 'In');
});
