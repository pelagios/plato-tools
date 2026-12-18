// The logic of the linked box and the reader (src/engine/georef/read-flow.js): what a click does, when a name is read by itself, when a search is made,
// and what choosing a record from the list does with the two options. The page's use of it is checked in the browser (e2e/app_test.py, georef_read_checks).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clickAction, readsByItself, searchesAtClick, opensAtClick, nearRefusal, afterFirstRead, chooseWith } from '../src/engine/georef/read-flow.js';
import { namedPoint, identityOf } from '../src/engine/georef/name-route.js';
import { uiOf } from '../src/georef/store.js';

test('a click: marks a place of an open box; moves a point that has a box held or a name kept; else makes a new point', () => {
  assert.equal(clickAction({ open: true, point: true, held: true }), 'reader');
  assert.equal(clickAction({ point: true, held: true }), 'move');           // the box stays, the link line follows
  assert.equal(clickAction({ point: true, kept: true }), 'move');           // the kept name stays (it was dropped by a second box being started)
  assert.equal(clickAction({ point: true, held: true, kept: true }), 'move');
  assert.equal(clickAction({ point: true }), 'new');                        // a point with nothing held or kept is moved as before: a new click
  assert.equal(clickAction({ point: false, held: true }), 'new');           // (a box held with no point cannot be: it goes with the point)
  assert.equal(clickAction({}), 'new');
});

test('reading by itself needs the setting on, a token, no failure to load the model, and an image', () => {
  assert.equal(readsByItself({ setting: true }), true);
  assert.equal(readsByItself({ setting: null }), false);                    // never asked for a reading yet: the model is not fetched unasked
  assert.equal(readsByItself({ setting: false }), false);
  assert.equal(readsByItself({ setting: true, gated: true }), false);
  assert.equal(readsByItself({ setting: true, failed: true }), false);      // said once, then as if off
  assert.equal(readsByItself({ setting: true, image: null }), false);
});

test('a click looks up the places near it in Point mode only, reading or not; it opens a box in Linked box mode only; the first reading asked for turns reading on, once chosen it stays', () => {
  assert.equal(searchesAtClick({ mode: 'point' }), true);
  assert.equal(searchesAtClick({ mode: 'point', reads: true }), true);    // (reading belongs to Linked box mode: in Point mode it changes nothing at the click)
  assert.equal(searchesAtClick({ mode: 'box' }), false);
  assert.equal(opensAtClick({ mode: 'point' }), null);
  assert.equal(opensAtClick({ mode: 'box' }), 'linked');
  assert.equal(afterFirstRead(null), true); assert.equal(afterFirstRead(false), false); assert.equal(afterFirstRead(true), true);
});

test('"Show places near here": a reason for each thing that stops it, in order, and none when it can ask', () => {
  assert.equal(nearRefusal({ mode: 'point', ready: true, pref: 'yes', points: 2 }), null);
  assert.equal(nearRefusal({ mode: 'point', ready: true, pref: null, points: 3 }), null);   // (no answer yet: pressing it asks the one question)
  assert.equal(nearRefusal({ mode: 'box', ready: true, pref: 'yes', points: 5 }), 'mode');
  assert.equal(nearRefusal({ mode: 'point', ready: false, pref: 'yes', points: 5 }), 'needs');
  assert.equal(nearRefusal({ mode: 'point', ready: true, pref: 'no', points: 5 }), 'no');
  assert.equal(nearRefusal({ mode: 'point', ready: true, pref: 'yes', points: 1 }), 'few');
  assert.equal(nearRefusal({ mode: 'point', ready: true, pref: 'yes', points: 3, busy: true }), 'busy');
});

test('choosing a record: its position and modern name by default; each option off changes only its own part', () => {
  assert.deepEqual(chooseWith(), { primary: 'use', fromRecord: true });
  assert.deepEqual(chooseWith({ takePos: false }), { primary: 'keep', fromRecord: true });
  assert.deepEqual(chooseWith({ takeName: false }), { primary: 'use', fromRecord: false });
  const c = { iri: 'https://whgazetteer.org/api/place/1/', name: 'Winchester', coords: [-1.31, 51.06] };
  const p = (o) => namedPoint(c, { pixel: [10, 20], label: 'Wintonia', name: '', ...o });
  assert.equal(p({}).name, 'Winchester'); assert.equal(p({}).label, 'Wintonia'); assert.deepEqual(p({}).geo, [-1.31, 51.06]);
  assert.equal(p({ fromRecord: false }).name, undefined);                    // the modern name left as typed (empty)
  assert.equal(p({ name: 'Typed', fromRecord: true }).name, 'Typed');        // never over words the user typed
  assert.equal(p({ name: 'Typed', fromRecord: false }).name, 'Typed');
  assert.equal(identityOf(c, { label: 'x' }).name, 'Winchester');
});

test('the page\'s remembered choices: reading is not chosen until said, the two record options are on until switched off', () => {
  assert.deepEqual(uiOf(null), { draw: null, points: false, fit: false, read: null, takePos: true, takeName: true });
  assert.equal(uiOf({ read: true }).read, true); assert.equal(uiOf({ read: false }).read, false); assert.equal(uiOf({ read: 'yes' }).read, null);
  assert.equal(uiOf({ takePos: false }).takePos, false); assert.equal(uiOf({ takeName: false }).takeName, false); assert.equal(uiOf({ takePos: 0 }).takePos, true);
});
