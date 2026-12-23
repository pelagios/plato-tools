// Methodos at its seams with the page (Stephen, 12 October 2026, Issue #33 point 5): what a workflow
// keeps in this browser (the user's own file now, beside the files its steps made, under "Keep my
// working data"), the file chosen again when the page starts again (src/methodos/seams.js), and the
// words the tracker says of it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RECIPES, runner } from '../src/engine/methodos/index.js';
import { stepAt, currentInput, startFiles, madeBy, keptBy, keptFor, keptWords } from '../src/methodos/seams.js';
import { refsIn } from '../src/engine/methodos/project.js';
import { outputStore } from '../src/methodos/outputs.js';
import { fakeOpfs } from './opfs-fake.js';

const ref = (type, name, c) => ({ type, name, size: name.length, sha256: c.repeat(64) });
const OWN = ref('files', 'places.csv', 'a');
// Map your data, with drawing, taken to its step "place" (as e2e/methodos-hook.js's placeAt).
function atPlace() {
  const MAP = RECIPES['map-your-data'];
  let s = runner.start(MAP, { 'has-regions': false, 'will-draw': true, 'will-publish': false, target: 'lpf' }, { files: [OWN] });
  for (const [id, out] of [['columns', { mapping: [ref('mapping', 'columns.json', 'b')] }], ['check', {}], ['dataset', { dataset: [ref('dataset', 'places.json', 'c')] }],
    ['lookup', { work: [ref('work.krisis', 'w.krisis.json', 'd')] }], ['review', { work: [ref('work.krisis', 'w.krisis.json', 'e')] }], ['apply', { dataset: [ref('dataset', 'applied.json', 'f')] }],
    // The matched places' locations, none taken here: the dataset handed on as it was (the step's own tests: test/methodos-locate.test.js).
    ['locate', { dataset: [ref('dataset', 'applied.json', 'f')] }]])
    s = runner.complete(runner.next(s), id, out);
  return s;
}

test('the step a workflow is at, and the file chosen again for it: the user\'s own at the start, a step\'s later, the dataset that went to Chora at its step', () => {
  const MAP = RECIPES['map-your-data'];
  const begun = runner.start(MAP, { 'has-regions': false, 'will-draw': true, 'will-publish': false, target: 'lpf' }, { files: [OWN] });
  assert.equal(stepAt(begun).id, 'columns');
  assert.deepEqual(currentInput(begun), [OWN], 'matching the columns: the table the workflow began with');
  const checking = runner.complete(runner.next(begun), 'columns', { mapping: [ref('mapping', 'columns.json', 'b')] });
  assert.equal(stepAt(checking).id, 'check');
  assert.deepEqual(currentInput(checking), [OWN], 'the check: the user\'s own file');
  const p = atPlace();
  assert.equal(stepAt(p).id, 'place');
  assert.deepEqual(currentInput(p), [ref('dataset', 'applied.json', 'f')], 'Chora\'s step: the dataset the decisions were recorded in');
  // The step before it, which takes the matched places' locations, works on the workflow's own files, held in the browser: nothing is chosen in step 1 for it.
  const l = runner.invalidate(p, 'locate');
  assert.equal(stepAt(l).id, 'locate');
  assert.equal(currentInput(l), null);
  // Seen on a map before it is written out: the dataset as it then is (here the one saved on the map at "place") is chosen again, so that the map shows it.
  let v = runner.complete(runner.next(p), 'place', { dataset: [ref('dataset', 'applied.chora.json', '9')] });
  for (const id of ['again', 'compare']) v = runner.complete(runner.next(v), id, {});
  assert.equal(stepAt(v).id, 'see');
  assert.deepEqual(currentInput(v), [ref('dataset', 'applied.chora.json', '9')]);
  // The regions step works on the dataset made from the table, as the lookup does.
  let g = runner.start(MAP, { 'has-regions': true, 'will-draw': false, 'will-publish': false, target: 'lpf' }, { files: [OWN] });
  for (const [id, out] of [['columns', { mapping: [ref('mapping', 'columns.json', 'b')] }], ['check', {}], ['dataset', { dataset: [ref('dataset', 'places.json', 'c')] }]]) g = runner.complete(runner.next(g), id, out);
  assert.equal(stepAt(g).id, 'regions');
  assert.deepEqual(currentInput(g), [ref('dataset', 'places.json', 'c')]);
  // A review's work file is not chosen in step 1: nothing to choose again (the control: a step that has one, above).
  let r = runner.complete(runner.next(checking), 'check', {});
  r = runner.complete(runner.next(r), 'dataset', { dataset: [ref('dataset', 'places.json', 'c')] });
  r = runner.complete(runner.next(r), 'lookup', { work: [ref('work.krisis', 'w.krisis.json', 'd')] });
  assert.equal(stepAt(r).id, 'review');
  assert.equal(currentInput(r), null);
  // A step that stopped is the one the workflow is at; a completed workflow is at none.
  const stopped = runner.stop(runner.next(checking), 'check', { words: 'Put it right.' });
  assert.equal(stepAt(stopped).id, 'check');
  assert.equal(stepAt({ ...p, status: 'completed' }), null);
  assert.equal(stepAt(null), null);
});

test('what a workflow keeps is the user\'s own file and every file its steps made, let go together', () => {
  const p = atPlace();
  assert.deepEqual(startFiles(p), [OWN]);
  const made = madeBy(p).map((x) => x.name);
  // (applied.json twice: recorded by one step, and handed on as it was by the step that takes the matched places' locations, none taken here.)
  assert.deepEqual(made, ['columns.json', 'places.json', 'w.krisis.json', 'w.krisis.json', 'applied.json', 'applied.json']);
  assert.deepEqual(keptBy(p).map((x) => x.name), ['places.csv', ...made]);
  // The control: before the user's file was kept too, what was let go was the steps' alone.
  assert.ok(!madeBy(p).some((x) => x.sha256 === OWN.sha256));
  assert.deepEqual(startFiles(null), []);
});

test('the tracker says what is kept honestly: your file, the steps\' files, their size, that they are sent nowhere unless saved to WHG; or that nothing of yours is kept', () => {
  const own = [OWN];
  const both = keptWords({ files: [{ sha256: OWN.sha256, size: 1000 }, { sha256: 'c'.repeat(64), size: 1048 }, { sha256: 'f'.repeat(64), size: 48 }], own });
  assert.equal(both, 'Kept in this browser for the next steps: your file and 2 files the steps made (2 KB). They are sent nowhere unless you save the project to WHG. ');
  assert.match(keptWords({ files: [{ sha256: OWN.sha256, size: 10 }], own }), /^Kept in this browser for the next steps: your file \(10 bytes\)/);
  assert.match(keptWords({ files: [{ sha256: 'c'.repeat(64), size: 10 }], own }), /: 1 file the steps made \(10 bytes\)/);
  assert.match(keptWords({ files: [{ sha256: 'a'.repeat(64), size: 1 }, { sha256: 'b'.repeat(64), size: 1 }], own: [OWN, ref('files', 'b.csv', 'b')] }), /: your 2 files \(/);
  assert.ok(!/never your own/.test(both), 'the old promise is gone');
  assert.equal(keptWords({ files: [], own }), '', 'nothing kept, nothing said');
  const off = keptWords({ files: [], own, keeping: false });
  assert.match(off, /^Nothing of yours is kept in this browser: “Keep my working data” is off/);
  assert.match(off, /so after a reload you choose your file again/);
  assert.equal(keptWords({ keeping: false, workflow: false }), '', 'no workflow, nothing to say');
});

// ---- The user's own file kept in OPFS (src/methodos/outputs.js keepOwn), under "Keep my working data".
const sha = async (f) => Buffer.from(await crypto.subtle.digest('SHA-256', await f.arrayBuffer())).toString('hex');

test('the user\'s own file is kept in the browser where working data is kept, found again by a later page, and let go with the workflow', async () => {
  const disk = fakeOpfs();
  const file = new File(['name,lat,lon\nAbingdon,51.67,-1.28\n'], 'places.csv');
  const r = { type: 'files', name: file.name, size: file.size, sha256: await sha(file) };
  const page1 = outputStore({ root: disk.root, keep: () => true });
  assert.equal(await page1.keepOwn(r, file), 'browser');
  assert.equal(page1.held(r), file, 'the tab holds the user\'s own File, not a copy');
  const { files } = await page1.kept();
  assert.deepEqual(files, [{ sha256: r.sha256, size: file.size }]);
  assert.match(keptWords({ files, own: [r] }), /your file \(/);
  // A later page (after a reload) finds it, the same bytes under the same name.
  const page2 = outputStore({ root: disk.root, keep: () => true });
  const again = await page2.get(r);
  assert.equal(again.name, 'places.csv');
  assert.equal(await again.text(), await file.text());
  // Let go with the workflow (Leave): nothing is left.
  await page2.drop([r]);
  assert.equal(await outputStore({ root: disk.root, keep: () => true }).get(r), null);
  assert.deepEqual((await page2.kept()).files, []);
});

test('with "Keep my working data" off, nothing of the user\'s is written to the browser: the file lasts for the tab, and is not found by a later page', async () => {
  const disk = fakeOpfs();
  const file = new File(['a,b\n1,2\n'], 'mine.csv');
  const r = { type: 'files', name: file.name, size: file.size, sha256: await sha(file) };
  // The presence first: kept, it is on the disk.
  assert.equal(await outputStore({ root: disk.root, keep: () => true }).keepOwn(r, file), 'browser');
  assert.ok(disk.dirs.get('methodos-outputs')?.has(r.sha256));
  const off = outputStore({ root: disk.root, keep: () => false });
  assert.equal(await off.keepOwn(r, file), 'tab');
  assert.equal(off.held(r), file, 'still chosen in the tab');
  assert.equal(disk.dirs.has('methodos-outputs'), false, 'what was kept went, the folder too');
  assert.equal(await outputStore({ root: disk.root, keep: () => false }).get(r), null);
  assert.deepEqual(await off.kept(), { count: 0, bytes: 0, files: [] });
});

test('"Clear them", and working data turned off, never read the user\'s own file into memory: held as chosen it stays, read from OPFS it is no longer held; the steps\' files are copied', async () => {
  const disk = fakeOpfs();
  const file = new File(['x,y\n'], 'own.csv'), made = new File(['{"made":1}'], 'made.json');
  const r = { type: 'files', name: file.name, size: file.size, sha256: await sha(file) };
  const m = { type: 'dataset', name: made.name, size: made.size, sha256: await sha(made) };
  await outputStore({ root: disk.root, keep: () => true }).keepOwn(r, file);
  await outputStore({ root: disk.root, keep: () => true }).put(m, made);
  // A later page holds both from the disk (after a reload).
  let keeping = true;
  const page = outputStore({ root: disk.root, keep: () => keeping });
  const fromDisk = await page.get(r);
  await page.keepOwn(r, fromDisk); await page.get(m);   // chosen again in step 1, as the page does: its own
  // Held as read from OPFS, then marked as the user's (as the page does on choosing it): watched for whole reads.
  let readWhole = 0;
  for (const k of ['arrayBuffer', 'text', 'bytes']) { const f = page.held(r); const orig = f[k].bind(f); f[k] = (...a) => { readWhole++; return orig(...a); }; }
  keeping = false; await page.forget();
  assert.equal(disk.dirs.has('methodos-outputs'), false);
  assert.equal(readWhole, 0, 'the user\'s own file was not read into memory');
  assert.equal(page.held(r), undefined, 'no longer held: it is chosen again by hand');
  assert.equal(await page.held(m).text(), '{"made":1}', 'the steps\' file is copied into memory, as before');
  // The user's own File as they chose it (no copy) stays held through "Clear them".
  keeping = true;
  const page2 = outputStore({ root: disk.root, keep: () => keeping });
  assert.equal(await page2.keepOwn(r, file), 'browser');
  await page2.clear();
  assert.equal(page2.held(r), file);
  assert.equal(disk.dirs.has('methodos-outputs'), false);
});

test('the user\'s own file is not written where the browser says there is not room for it, and a failed write is said', async () => {
  const disk = fakeOpfs();
  const file = new File(['a'.repeat(5000)], 'big.csv');
  const r = { type: 'files', name: file.name, size: file.size, sha256: await sha(file) };
  const short = outputStore({ root: disk.root, keep: () => true, estimate: async () => ({ quota: 2_000_000, usage: 1_500_000 }) });
  assert.equal(await short.keepOwn(r, file), 'short');
  assert.equal(disk.dirs.get('methodos-outputs')?.has(r.sha256) ?? false, false, 'nothing written');
  assert.equal(short.held(r), file, 'still chosen in the tab');
  // The control: with room, it is kept.
  const roomy = outputStore({ root: disk.root, keep: () => true, estimate: async () => ({ quota: 1e9, usage: 0 }) });
  assert.equal(await roomy.keepOwn(r, file), 'browser');
  // A write the browser refuses is 'failed', and leaves nothing.
  const broken = { root: async () => ({ getDirectoryHandle: async () => ({ getFileHandle: async (n, o) => { if (!o?.create) throw Object.assign(new Error('nf'), { name: 'NotFoundError' }); return { createWritable: async () => { throw new Error('QuotaExceededError'); } }; }, removeEntry: async () => {} }) }) };
  assert.equal(await outputStore({ ...broken, keep: () => true, estimate: async () => ({ quota: 1e9, usage: 0 }) }).keepOwn(r, file), 'failed');
  // The tracker says it, by name.
  assert.match(keptWords({ files: [], own: [r], missed: [{ name: 'big.csv', why: 'short' }] }), /^big\.csv could not be kept in this browser \(it has not room enough\): after a reload, choose it again/);
  assert.match(keptWords({ files: [{ sha256: 'c'.repeat(64), size: 10 }], own: [r], missed: [{ name: 'big.csv', why: 'failed' }] }), /file the steps made .*big\.csv could not be kept in this browser \(it would not keep it\)/);
});

// November 2026, the WebKitGTK check (F2): with createWritable refused, the file getFileHandle had made for a step's
// output stayed, empty, and the tracker counted it: "1 file the steps made (0 bytes)".
test('a step\'s output the browser would not write is the tab\'s, and no empty file is left or counted as kept', async () => {
  const made = new File(['{"made":1}'], 'made.json');
  const m = { type: 'dataset', name: made.name, size: made.size, sha256: await sha(made) };
  // The presence first: written, it is kept in the browser and counted.
  const good = fakeOpfs(), kept = outputStore({ root: good.root, keep: () => true });
  assert.equal((await kept.put(m, made)).kept, 'browser');
  assert.deepEqual(await kept.kept(), { count: 1, bytes: made.size, files: [{ sha256: m.sha256, size: made.size }] });
  // createWritable refused (a Safari before 26, as the check approximated it): the file is made, then nothing is written.
  const disk = fakeOpfs(), real = await disk.root();
  const refuse = async () => { throw Object.assign(new Error('refused'), { name: 'NotSupportedError' }); };
  const refusing = async () => ({ getDirectoryHandle: async (...a) => {
    const d = await real.getDirectoryHandle(...a);
    return { getFileHandle: async (...b) => ({ ...(await d.getFileHandle(...b)), createWritable: refuse }), removeEntry: (n) => d.removeEntry(n), entries: () => d.entries() };
  }, removeEntry: (n) => real.removeEntry(n) });
  const store = outputStore({ root: refusing, keep: () => true });
  const r = await store.put(m, made);
  assert.equal(r.kept, 'tab'); assert.equal(await r.file.text(), '{"made":1}');
  assert.equal(disk.dirs.get('methodos-outputs')?.has(m.sha256) ?? false, false, 'the empty file is not left behind');
  assert.deepEqual(await store.kept(), { count: 0, bytes: 0, files: [] });
  // And one left by an earlier visit (or another tab) is not counted, nor taken for the output.
  disk.dirs.get('methodos-outputs').set(m.sha256, new Uint8Array(0));
  assert.deepEqual(await outputStore({ root: disk.root, keep: () => true }).kept(), { count: 0, bytes: 0, files: [] });
  assert.equal(await outputStore({ root: disk.root, keep: () => true }).get(m), null);
});

test('what a step made is chosen in step 1 from the copy kept for the workflow, not from the engine\'s outputs folder, which the next run empties', async () => {
  const disk = fakeOpfs(), root = await disk.root();
  // The run's own file, in the engine's outputs folder, read as a browser reads a file of OPFS: from the folder, when it is read.
  const outputs = await root.getDirectoryHandle('outputs', { create: true });
  const h = await outputs.getFileHandle('bay.located.json', { create: true });
  const w = (await h.createWritable()).getWriter();
  await w.write(new TextEncoder().encode('{"located":1}')); await w.close();
  const first = await h.getFile();
  const made = { name: first.name, size: first.size, type: '', stream: () => first.stream(), text: async () => (await h.getFile()).text() };
  const r = { type: 'dataset', name: made.name, size: made.size, sha256: await sha(first) };
  const store = outputStore({ root: disk.root, keep: () => true });
  await store.put(r, made);   // as the tracker keeps what the step made (page.js, refsHeld)
  const [chosen] = keptFor([r], [made], store.held);
  assert.notEqual(chosen, made, 'the kept copy, not the run\'s own file');
  assert.equal(chosen.name, 'bay.located.json');
  // The next run begins: the engine empties its outputs folder (worker.js, runEnv).
  await outputs.removeEntry('bay.located.json');
  await assert.rejects(() => made.text(), { name: 'NotFoundError' }, 'the run\'s own file is gone');
  assert.equal(await chosen.text(), '{"located":1}', 'the copy kept for the workflow is still there to read');
  // Where no copy is held (or one of several is not), the run's own files, as they were.
  assert.deepEqual(keptFor([r], [made], () => undefined), [made]);
  assert.deepEqual(keptFor([r, { ...r, sha256: 'c'.repeat(64) }], [made, made], store.held), [made, made]);
  assert.deepEqual(keptFor([], [made], store.held), [made]);
});

test('the review of a lookup gone back to is a file of the workflow: kept, saved in its project, and checked in its record', () => {
  const work = ref('work.krisis', 'bay.krisis.json', 'e'), table = ref('files', 'bay.csv', 'a');
  const wf = { ...runner.start(RECIPES['map-your-data'], { target: 'table-flat' }, { [Object.keys(RECIPES['map-your-data'].files)[0]]: [table] }), id: 'w', earlier: { work: [work], answered: true } };
  assert.deepEqual(keptBy(wf).map((r) => r.name), ['bay.csv', 'bay.krisis.json']);
  assert.deepEqual(refsIn(wf).map((r) => r.name), ['bay.csv', 'bay.krisis.json']);
  assert.deepEqual(runner.deserialise(runner.serialise(wf)).earlier, wf.earlier);
  assert.throws(() => runner.deserialise(runner.serialise({ ...wf, earlier: { work: ['x'] } })), /the review kept with it is not a reference/);
  // The regions' review, which is no file of the workflow until its step is done, is named by its key.
  assert.equal(runner.deserialise(runner.serialise({ ...wf, reviewing: 'f'.repeat(64) })).reviewing, 'f'.repeat(64));
  assert.throws(() => runner.deserialise(runner.serialise({ ...wf, reviewing: 'bay.krisis.json' })), /the review it names is not named by its key/);
});

test('at the revise step of "Release a new version" the new version is the file chosen again, as at its check', () => {
  const s = runner.start(RECIPES['release-a-new-version'], { 'will-publish': false, target: 'lpf' }, { files: [OWN] });
  assert.equal(stepAt(s).id, 'check');
  assert.deepEqual(currentInput(s), [OWN]);
  const r = runner.complete(runner.next(s), 'check', {});
  assert.equal(stepAt(r).id, 'revise');
  assert.deepEqual(currentInput(r), [OWN]);
});
