// Methodos's workflow for a map image placed on the world map (src/engine/methodos/recipes/georeference-a-map.js;
// docs/plans/georeference-a-map.md, 4.8 and 13.3): the interview's new want and its one route, the plan it gives,
// its two operations (interactive, done in the map-image tool, handing nothing on: no hand-off type until something
// takes a georeference), and a runner that starts it with no file and is done by saying so. Every absence asserted
// has a presence beside it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { HAVE, WANT, choose, questionsFor, answersFor, answered, plan, baseAsked, feedbackUrl } from '../src/engine/methodos/interview.js';
import { RECIPES, OPERATIONS, runner, checkRecipe, digest } from '../src/engine/methodos/index.js';
import { TYPES } from '../src/engine/methodos/handoffs.js';
import { TOOL_NAME } from '../src/engine/georef/author.js';
import { PERMISSION as COMMONS_PERMISSION } from '../src/engine/georef/commons.js';
import { CATEGORIES, REGISTRY } from '../src/lib/permissions-core.js';
import { FILES, PAGE } from './methodos-source.js';

const R = RECIPES['georeference-a-map'];
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test('the recipe: well formed, begins from no file, asks nothing, two steps, its digest over every word; it is titled by what it does, never by the tool\'s name', () => {
  assert.equal(checkRecipe(R), R);
  assert.deepEqual(R.files, {}); assert.deepEqual(R.asks, {});
  assert.equal(R.digest, digest({ ...R, digest: undefined }));
  assert.deepEqual(R.steps.map((s) => [s.id, s.op, s.from]), [['place', 'georeference', {}], ['save', 'georeference.save', {}]]);
  assert.equal(R.title, 'Place a map image on the world map');
  assert.equal(R.title, WANT.find((w) => w.key === 'georeference').words, 'the workflow is named as the interview asks for it');
  // The tool's name is kept in one place: none of Methodos's files spells it (test/georef-page.test.js holds every source file to that).
  for (const f of ['src/engine/methodos/recipes/georeference-a-map.js', 'src/engine/methodos/operations.js', 'src/engine/methodos/interview.js', ...Object.keys(FILES)]) assert.ok(!read(f).includes(TOOL_NAME), f);
  assert.ok(read('src/engine/georef/author.js').includes(TOOL_NAME), 'the control: the search finds it where it is');
  assert.match(PAGE, /#georef-h \[data-georef-name\]/, 'the page reads the name from where it is written');
});

test('the operations: interactive, with no tool name of their own, taking nothing and giving nothing; no new type of hand-off', () => {
  const place = OPERATIONS.georeference, save = OPERATIONS['georeference.save'];
  for (const op of [place, save]) {
    assert.equal(op.kind, 'interactive'); assert.equal(op.tool, null); assert.equal(op.available, true);
    assert.deepEqual(op.takes, {}); assert.deepEqual(op.gives, {});
    assert.doesNotMatch(op.waitsFor, /step \d/i);
  }
  // What it CAN ask, each only when the user chooses what needs it: WHG for a point placed by its name, Wikimedia Commons for a
  // map named there, a background map's provider when one on another site is chosen. Held here to what the tool's own modules ask under.
  assert.deepEqual(place.permissions, [['gazetteer', 'whg'], ['iiif', 'commons'], ['basemap', '<provider>']]);
  const src = (f) => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8');
  const tool = src('georef/app.js') + src('georef/commons-ui.js');
  assert.deepEqual([...COMMONS_PERMISSION], place.permissions[1]);
  assert.match(tool, /permissions\.needs\(needs, cat, subj\)/, 'Commons is asked in the tool\'s own line');
  const named = new Set([...tool.matchAll(/permissions\.(?:needs|allowed|fetch)\([^)]*?'([a-z]+)', '([a-z]+)'/g)].map((m) => `${m[1]}:${m[2]}`));
  assert.deepEqual([...named], ['gazetteer:whg'], 'every permission the tool names outright is declared (Commons\' is the engine\'s PERMISSION, a basemap\'s is whichever is chosen)');
  assert.match(tool, /for \(const \[c, subj\] of basemaps\.subjectsOf\(want\)\)/, 'the basemap\'s provider is known only once one is chosen');
  for (const [cat, subj] of place.permissions) { assert.ok(Object.hasOwn(CATEGORIES, cat), cat); if (!subj.startsWith('<')) assert.ok(Object.hasOwn(REGISTRY[cat], subj), `${cat}:${subj}`); }
  assert.ok(CATEGORIES.basemap.sites, 'a background\'s provider may be a site');
  const comment = src('engine/methodos/operations.js');
  assert.match(comment, /Nothing reads this list to ask or to allow anything/); assert.doesNotMatch(comment, /It asks another site only where the user places a point by its name/);
  for (const f of [...Object.keys(FILES).map((x) => x.replace('src/', '')), 'engine/methodos/adapters.js', 'engine/methodos/runner.js'].filter((x) => existsSync(new URL(`../src/${x}`, import.meta.url))))
    assert.doesNotMatch(src(f), /\bop\.permissions\b|\.permissions\s*\.(map|some|every|filter|forEach|length)|OPERATIONS\[[^\]]+\]\.permissions/, `${f} does not read an operation's permissions`);
  assert.equal(place.networked, true);
  assert.deepEqual(save.permissions, []); assert.equal(save.networked, false);
  assert.match(place.waitsFor, /mark places on it and on the world map \(or find them by name\) until the image is fitted/);
  assert.match(save.waitsFor, /the first one saved does this step/);
  assert.deepEqual(Object.keys(TYPES), ['files', 'dataset', 'mapping', 'work.krisis', 'work.hermes-text', 'deposit', 'site', 'w3id', 'map'], 'the types of hand-off are as they were');
  assert.deepEqual(OPERATIONS['map.export'].gives, { map: 'map' }, 'the control: an operation that hands something on says so');
});

test('the interview: "A map image", to "Place a map image on the world map", leads to it with nothing more asked and no base address; the answers that were there are as they were', () => {
  assert.deepEqual(WANT.map((w) => w.key), ['map', 'publish', 'version', 'convert', 'match', 'cube', 'commons', 'georeference', 'unsure']);
  assert.equal(WANT.find((w) => w.key === 'commons').words, 'A map image for Wikipedia or Commons');
  assert.equal(HAVE.find((h) => h.key === 'map').words, 'A map image');
  const c = choose('map', 'georeference');
  assert.deepEqual(c, { kind: 'recipe', recipe: 'georeference-a-map', set: {}, ask: [] });
  assert.deepEqual(questionsFor(c), []);
  assert.equal(baseAsked(c, {}), null); assert.equal(answered(c, {}), true); assert.deepEqual(answersFor(c, {}), {});
  // The same image, traced into a dataset, is still the other workflow.
  assert.equal(choose('map', 'map').recipe, 'trace-a-map'); assert.equal(choose('map', 'publish').recipe, 'trace-a-map');
  // From anything else, no workflow: why, and the tool that does it.
  for (const h of HAVE.filter((x) => x.key !== 'map')) {
    const none = choose(h.key, 'georeference');
    assert.equal(none.kind, 'none', h.key); assert.deepEqual(none.tools, ['georef']);
    assert.match(none.why, /starts from the image itself, a scan or a photograph of a map: no dataset is needed/);
  }
  assert.match(feedbackUrl('table', 'georeference'), /Place%20a%20map%20image%20on%20the%20world%20map/);
});

test('the plan: its two steps, both the user\'s; what it cannot do and what the name route costs are said before it is followed', () => {
  const p = plan('georeference-a-map', answersFor(choose('map', 'georeference'), {}));
  assert.deepEqual(p.steps.map((s) => [s.id, s.kind, s.tool, s.available]), [['place', 'interactive', null, true], ['save', 'interactive', null, true]]);
  assert.deepEqual(p.left, []); assert.deepEqual(p.unavailable, []); assert.deepEqual(p.notes, []);
  assert.equal(p.title, 'Place a map image on the world map');
  assert.equal(p.cannot.length, 2);
  assert.match(p.cannot[0], /The image itself is not written again: what is saved is text/);
  assert.match(p.cannot[1], /may be a few hundred metres from where the map draws it/);
  assert.equal(p.before.length, 1);
  assert.match(p.before[0], /within a Scope you set \(countries, a containing place, or an area drawn\): its cap is 5,000 requests a day per token/);
  assert.match(p.before[0], /Clicking both maps asks nothing of anyone\.$/);
});

test('the runner: started with no file, each step waits for the user and is done with nothing handed on; a hand-off given to it is refused', () => {
  const a = answersFor(choose('map', 'georeference'), {});
  assert.throws(() => runner.start(R, a, { files: [{ type: 'files', name: 'sheet.png', size: 10, sha256: 'c'.repeat(64) }] }), /does not take files called "files"/);
  let st = runner.start(R, a, {});
  assert.deepEqual(st.files, {});
  st = runner.next(st);
  assert.equal(st.status, 'waiting'); assert.equal(st.current, 'place');
  assert.match(st.steps[0].why, /^Waiting for you to choose the map image in the tool/);
  assert.throws(() => runner.complete(st, 'place', { dataset: [{ type: 'dataset', name: 'x.json', size: 1, sha256: 'd'.repeat(64) }] }), /gives no "dataset"/);
  assert.throws(() => runner.complete(st, 'save', {}), /./, 'a step not at hand is not done');
  st = runner.complete(st, 'place', {});
  assert.equal(st.steps[0].state, 'done'); assert.deepEqual(st.steps[0].outputs, {});
  st = runner.next(st);
  assert.equal(st.current, 'save'); assert.equal(st.status, 'waiting');
  st = runner.next(runner.complete(st, 'save', {}));
  assert.equal(st.status, 'completed');
  assert.deepEqual(st.steps.map((s) => s.state), ['done', 'done']);
});
