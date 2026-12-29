// The site's tooltips (src/lib/tooltip.js): where one is placed, and that no page or page script
// still gives the browser's own `title` tooltip. The behaviour in a browser (hover, focus, Esc, the
// window's edge) is checked in e2e/app_test.py. Each absence asserted here has a presence beside it:
// the tooltips' texts are found where the titles were, so a file that was not read cannot pass.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { place, clearOf, anchorOf } from '../src/lib/tooltip.js';
import { pageFiles } from './page-source.js';

const view = { width: 1000, height: 800 };
const box = (left, top, w = 40, h = 20) => ({ left, top, right: left + w, bottom: top + h });

test('a tooltip goes below its element, centred on it, when it fits', () => {
  assert.deepEqual(place(box(480, 100), { width: 200, height: 50 }, view), { left: 400, top: 128, side: 'below' });
});

test('a tooltip near the right edge is moved left to stay within the window, and near the left, right', () => {
  const right = place(box(950, 100), { width: 300, height: 50 }, view);
  assert.equal(right.left, 1000 - 8 - 300);
  assert.ok(right.left + 300 <= view.width - 8);
  const left = place(box(0, 100), { width: 300, height: 50 }, view);
  assert.equal(left.left, 8);
  // The control: one with room either side is not moved.
  assert.equal(place(box(480, 100), { width: 300, height: 50 }, view).left, 350);
});

test('a tooltip asked to go above goes above when it fits there, and below when it does not; one not asked still goes below', () => {
  const above = place(box(480, 400), { width: 200, height: 80 }, view, 'above');
  assert.deepEqual(above, { left: 400, top: 400 - 8 - 80, side: 'above' });
  // The control: the same element and tooltip, not asked, goes below as it always did.
  assert.equal(place(box(480, 400), { width: 200, height: 80 }, view).side, 'below');
  // No room above (the element is near the top of the window): below, where there is room.
  const low = place(box(480, 30), { width: 200, height: 80 }, view, 'above');
  assert.equal(low.side, 'below');
  assert.equal(low.top, 50 + 8);
});

test('in a block of buttons in rows a tooltip is placed clear of the whole block, in line with its own button, and covers none of the rows', () => {
  // Three rows of buttons from 400 to 540; the button asked about is in the first row.
  const block = { left: 100, top: 400, right: 900, bottom: 540 }, own = box(480, 400, 120, 40), tip = { width: 300, height: 110 };
  const anchor = clearOf(own, block);
  assert.deepEqual(anchor, { left: 480, right: 600, top: 400, bottom: 540 });
  const p = place(anchor, tip, view, 'above');
  assert.equal(p.side, 'above');
  assert.ok(p.top + tip.height <= block.top, 'it ends above the block');
  assert.equal(p.left, 540 - 150, 'centred on its own button');
  // With no room above the block it goes below the whole block, not below its own row.
  const high = { ...block, top: 60, bottom: 200 }, q = place(clearOf(box(480, 60, 120, 40), high), tip, view, 'above');
  assert.equal(q.side, 'below');
  assert.ok(q.top >= high.bottom, 'it begins below the block');
  // The control: placed against its own box alone, as before, the same tooltip lies over the rows beneath its button.
  const old = place(own, tip, view);
  assert.ok(old.side === 'below' && old.top < block.bottom && old.top + tip.height > own.bottom + 8, 'below its own button is on top of the next row');
  assert.equal(clearOf(own, undefined), own, 'an element in no block is placed against its own box');
});

test('a tooltip goes above its element when there is no room below and more above', () => {
  const p = place(box(480, 740), { width: 200, height: 80 }, view);
  assert.equal(p.side, 'above');
  assert.equal(p.top, 740 - 8 - 80);
  // Taller than the room on either side: kept within the window, on the side with more room.
  const tall = place(box(480, 300), { width: 200, height: 900 }, view);
  assert.ok(tall.top >= 8 && tall.side === 'below');
});

test('a tooltip asked to go beside its element goes there when it fits, and below when it does not', () => {
  // A zoom button at the right edge: to its left, centred on it from top to bottom.
  assert.deepEqual(place(box(950, 100, 30, 30), { width: 80, height: 30 }, view, 'left'), { left: 950 - 8 - 80, top: 100, side: 'left' });
  assert.deepEqual(place(box(10, 100, 30, 30), { width: 80, height: 30 }, view, 'right'), { left: 48, top: 100, side: 'right' });
  // No room to the left: below, as any other.
  assert.equal(place(box(20, 100, 30, 30), { width: 80, height: 30 }, view, 'left').side, 'below');
});

const tipsIn = (s) => [...s.matchAll(/data-tip="([^"]*)"/g)].map((m) => m[1]);
const titles = (s) => [...s.matchAll(/<[a-z][^>]*\stitle=/gi), ...s.matchAll(/<title>/g)];

test('the pages give no element a title attribute, and their tooltips are there instead', () => {
  const index = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  // Only the document's own <title>.
  assert.deepEqual(titles(index).map((m) => m[0]), ['<title>']);
  assert.equal(tipsIn(index).length, 11);   // the eleven tools' names, Methodos's and Peripleo's (planned) included
  // A tool's own name, small beside its plain one, says first what it is, then why it is called that.
  assert.ok(tipsIn(index).some((t) => t.startsWith('Methodos: the tool that does this. μέθοδος')));
  assert.ok(tipsIn(index).some((t) => t.startsWith('περιπλέω')));
  assert.ok(tipsIn(index).some((t) => t.startsWith('Elenchos: the tool that does this. ἔλεγχος')));
  // Chora's own controls are in what it puts into its root, in its module (src/chora/markup.js).
  assert.deepEqual(tipsIn(readFileSync(new URL('../src/chora/markup.js', import.meta.url), 'utf8')).slice(0, 1), ['Draw a point']);
  assert.match(index, /<a class="dev-badge" href="https:\/\/github.com\/pelagios\/plato-tools\/issues" data-tip-template="dev-tip">Experimental<\/a>/);
  assert.match(index, /<template id="dev-tip">.*Experimental, under development.*may change or break/);
  assert.match(index, /<script type="module" src=".\/src\/lib\/tooltip.js"><\/script>/);
});

test('the page scripts write no title attribute or SVG title, and say their tooltips with data-tip', () => {
  const dir = new URL('../src/chora/', import.meta.url);
  const files = [...pageFiles(), ...readdirSync(dir).filter((f) => f.endsWith('.js')).map((f) => new URL(f, dir))];
  const all = files.map((f) => readFileSync(f, 'utf8'));
  for (const [i, s] of all.entries()) assert.deepEqual(titles(s).map((m) => m[0]), [], files[i].pathname);
  // The card's badges and timeline rows are written by card.js (renderCard in place-card.js puts them together).
  const chora = all[files.findIndex((f) => f.pathname.endsWith('/chora/card.js'))];
  assert.match(chora, /class="status status-\$\{s\}" data-tip="\$\{esc\(STATUS_TITLES\[s\]\)\}"/);
  assert.match(chora, /<g data-tip="/);
});

test('a block of buttons taller than the room in the window: the tooltip is placed against its own button, not clamped over rows far from it', () => {
  // A phone: the block's rows wrap until it is taller than the window, so the tooltip fits neither above nor below it.
  const phone = { width: 390, height: 800 }, tall = { left: 10, right: 380, top: -120, bottom: 760 }, own = { left: 20, right: 180, top: 300, bottom: 340 }, t = { width: 300, height: 120 };
  assert.equal(anchorOf(own, tall, t, phone), own, 'no room on either side of the block: the element\'s own box');
  const p = place(anchorOf(own, tall, t, phone), t, phone, 'above');
  assert.ok(p.top + t.height <= own.top || p.top >= own.bottom, 'the tooltip does not lie over its own button');
  assert.ok(Math.min(Math.abs(p.top + t.height - own.top), Math.abs(p.top - own.bottom)) <= 8, 'and is next to it');
  // The same placed against the block is clamped into the window, over rows far from the button: what the fallback is for.
  const clamped = place(clearOf(own, tall), t, phone, 'above');
  assert.ok(clamped.top + t.height > own.bottom + 200, 'the control: against the block it would be far from its button');
  // The control: a block with room above it is still what the tooltip is placed against, clear of every row.
  const low = { left: 10, right: 380, top: 250, bottom: 500 };
  assert.deepEqual(anchorOf(own, low, t, phone), clearOf(own, low));
  assert.equal(anchorOf(own, undefined, t, phone), own);
});
