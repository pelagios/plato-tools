// A press on a button that is under way while a field, left by it, tells its change (src/lib/press.js): the button's text node is
// kept, and what is drawn again waits for the release. What the browsers themselves do with such a press is measured in
// e2e/app_test.py (webkit_checks); here, that the module does what it says, and that the page's code goes through it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { label, whenReleased, listenForPresses } from '../src/lib/press.js';

/** An element that holds text as a page's does: setting textContent makes a new text node. */
const button = (text) => {
  const el = { nodes: text === '' ? [] : [{ nodeType: 3, data: text, nextSibling: null }], get firstChild() { return this.nodes[0] || null; }, get textContent() { return this.nodes.map((n) => n.data).join(''); },
    set textContent(v) { this.nodes = v === '' ? [] : [{ nodeType: 3, data: String(v), nextSibling: null }]; } };
  return el;
};
test('a button\'s words are changed on the text node it has, and nothing is written when they are the same', () => {
  const b = button('Look up 3 places in WHG'), node = b.firstChild;
  label(b, 'Look up 3 places in WHG'); assert.equal(b.firstChild, node);
  label(b, 'Look up 2 places in WHG'); assert.equal(b.firstChild, node); assert.equal(b.textContent, 'Look up 2 places in WHG');
  // The control: textContent, as the page wrote it, puts another node in its place.
  b.textContent = 'Look up 2 places in WHG'; assert.notEqual(b.firstChild, node);
  const empty = button(''); label(empty, 'Finish'); assert.equal(empty.textContent, 'Finish'); label(empty, null); assert.equal(empty.textContent, '');
});

test('what a field\'s change draws waits while a button is held down, once however often it is asked for, and otherwise runs at once', async () => {
  const win = new EventTarget(), on = (type, more = {}) => { const e = new Event(type); if (more.in !== undefined) Object.defineProperty(e, 'target', { value: { closest: () => more.in } }); if (more.buttons !== undefined) e.buttons = more.buttons; win.dispatchEvent(e); };
  listenForPresses(win);
  let drawn = 0; const draw = () => { drawn++; return 'drawn'; }, tick = () => new Promise((r) => setTimeout(r, 5));
  assert.equal(await whenReleased(draw), 'drawn'); assert.equal(drawn, 1);
  on('pointerdown', { in: null }); whenReleased(draw); assert.equal(drawn, 2, 'a press on no button holds nothing up'); on('pointerup');
  on('pointerdown', { in: {} });
  const asked = [whenReleased(draw), whenReleased(draw)]; await tick(); assert.equal(drawn, 2, 'held down: not drawn');
  on('pointerup'); assert.equal(drawn, 2, 'not before the click, which comes with the release');
  assert.deepEqual(await Promise.all(asked), ['drawn', 'drawn']); assert.equal(drawn, 3);
  // Released outside the window: seen at the next movement with nothing held.
  on('pointerdown', { in: {} }); whenReleased(draw); on('pointermove', { buttons: 1 }); await tick(); assert.equal(drawn, 3); on('pointermove', { buttons: 0 }); await tick(); assert.equal(drawn, 4);
});

// The whole class, not the buttons found: in the code that draws the page again, no button's words are put with textContent.
const DIRS = ['src/page', 'src/methodos', 'src/krisis', 'src/georef'];
const sources = DIRS.flatMap((d) => readdirSync(d).filter((f) => f.endsWith('.js')).map((f) => join(d, f)));
/** The places in `code` where a button's words are written with textContent: a button of the markup by its id, or of the tracker, whose buttons are named …B. */
function written(code, ids) {
  const button = (id) => ids.has(id) || ids.has(`georef-${id}`) || ids.has(`wikidata-${id}`);
  const named = String.raw`(?:(?:\$|q)\('([\w-]+)'\)|[\w.?]*querySelector\('#([\w-]+)'\))`;
  // Variables that hold a button of the markup.
  const held = new Set([...code.matchAll(new RegExp(String.raw`\b(\w+) = ${named}`, 'g'))].filter((m) => button(m[2] || m[3])).map((m) => m[1]));
  const write = new RegExp(String.raw`(?:${named}|\b(\w+))\.textContent = `, 'g');
  return code.split('\n').flatMap((line) => [...line.matchAll(write)].filter((m) => (m[3] ? held.has(m[3]) || /\wB$/.test(m[3]) : button(m[1] || m[2]))).map(() => line.trim()));
}
test('no button of the page has its words written with textContent as the page is drawn again', () => {
  const ids = new Set([readFileSync('index.html', 'utf8'), ...sources.map((f) => readFileSync(f, 'utf8'))].flatMap((t) => [...t.matchAll(/<button\b[^>]*?\bid="([\w-]+)"/g)].map((m) => m[1])));
  assert.ok(ids.has('lookup-send') && ids.has('regions-start') && ids.has('bulk-accept') && ids.has('finish'));
  assert.equal(written("  $('lookup-send').textContent = 'x'; doneB.textContent = 'y'; $('lookup-progress').textContent = 'z';", ids).length, 2, 'the search finds what it is for, and nothing else');
  assert.equal(written("const use = $('lookup-send'), line = $('lookup-progress');\nuse.textContent = 'x'; line.textContent = 'y'; el.querySelector('#finish').textContent = 'z';", ids).length, 2, 'through a variable, or a query, too');
  assert.deepEqual(sources.flatMap((f) => written(readFileSync(f, 'utf8'), ids).map((l) => `${f}: ${l}`)), []);
});
