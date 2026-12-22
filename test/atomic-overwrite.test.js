// --overwrite replaces the last good output only with a whole new one (T2-E8): what is written goes
// beside it, and takes its place when the run has succeeded. A run that fails, is stopped, or is killed
// outright leaves what was there.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, rmSync, readdirSync, symlinkSync, lstatSync, statSync, chmodSync, mkdirSync } from 'node:fs';
import { join, resolve, dirname, basename } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as hostModule from '../src/node/host.js';
const { writeWhole } = hostModule;
import { NodeHost, openFiles } from '../src/node/host.js';
import { res } from './engine.js';
import { PLATO_REPO } from './paths.js';

const CLI = fileURLToPath(new URL('../bin/plato-tools.mjs', import.meta.url));
const GOOD = resolve(PLATO_REPO, 'schemas/examples', 'place-centric-constantinople.json');
const cli = (...args) => { const r = spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf8' }); return { code: r.status, out: r.stdout + r.stderr }; };
// The working names (src/node/host.js, sideName): this program's own, so that nothing of anyone else's has them.
const side = (path, what) => join(dirname(path), `.${basename(path)}.plato-tools-${what}`);
const inDir = (f) => async () => { const dir = mkdtempSync(join(tmpdir(), 'plato-atomic-')); try { await f(dir); } finally { rmSync(dir, { recursive: true, force: true }); } };
const put = async (env, name, text, { close = true } = {}) => { const o = await env.output(name); o.write(text); return close ? o.close() : null; };

test('a conversion that fails with --overwrite leaves the file that was there, and nothing beside it', inDir((dir) => {
  const cut = join(dir, 'keep.json'), out = join(dir, 'out'), kept = join(out, 'keep.nt');
  mkdirSync(out); writeFileSync(kept, 'the last good one\n');
  writeFileSync(cut, readFileSync(GOOD, 'utf8').slice(0, 1500));
  const r = cli('convert', '--to', 'ntriples', '--out', out, '--overwrite', cut);
  assert.notEqual(r.code, 0, r.out);
  assert.equal(readFileSync(kept, 'utf8'), 'the last good one\n');
  assert.deepEqual(readdirSync(out), ['keep.nt']);
  // The control: the same command on a file that is whole replaces it.
  writeFileSync(cut, readFileSync(GOOD, 'utf8'));
  const ok = cli('convert', '--to', 'ntriples', '--out', out, '--overwrite', cut);
  assert.equal(ok.code, 0, ok.out);
  assert.match(ok.out, new RegExp(`Wrote .*keep\\.nt \\(`));
  assert.match(readFileSync(kept, 'utf8'), /purl\.org\/dc\/terms\/title/);
  assert.deepEqual(readdirSync(out), ['keep.nt']);
}));
test('until the run has succeeded the old file is whole; stopped, it stays; what a killed run left is written over', inDir(async (dir) => {
  const at = join(dir, 'x.nt'); writeFileSync(at, 'old');
  const host = new NodeHost({ outDir: dir, overwrite: true });
  const a = host.env(res);
  const made = await put(a.env, 'x.nt', 'new');
  assert.equal(made.path, at, 'the output is called what it will be');
  assert.equal(readFileSync(at, 'utf8'), 'old');
  assert.equal(readFileSync(side(at, 'partial'), 'utf8'), 'new');   // a kill here leaves both
  a.finish(true);
  assert.deepEqual([readFileSync(at, 'utf8'), readdirSync(dir)], ['old', ['x.nt']]);
  await put(host.env(res).env, 'x.nt', 'half', { close: false });
  assert.deepEqual(host.abandon(), [side(at, 'partial')]);
  assert.deepEqual([readFileSync(at, 'utf8'), readdirSync(dir)], ['old', ['x.nt']]);
  writeFileSync(side(at, 'partial'), 'left by a run that was killed, and longer');
  const b = host.env(res);
  await put(b.env, 'x.nt', 'new'); b.finish(false);
  assert.deepEqual([readFileSync(at, 'utf8'), readdirSync(dir)], ['new', ['x.nt']]);
}));
test('a tree is replaced whole or not at all', inDir(async (dir) => {
  const host = new NodeHost({ outDir: dir, overwrite: true });
  const tree = async (text) => { const r = host.env(res), t = await r.env.folder('site'); const f = await t.file(`${text}/index.html`); f.write(text); return { r, made: await f.close() }; };
  (await tree('one')).r.finish(false);
  const two = await tree('two');
  assert.equal(two.made.path, join(dir, 'site', 'two', 'index.html'));
  assert.deepEqual(readdirSync(join(dir, 'site')), ['one']);
  two.r.finish(true);
  assert.deepEqual([readdirSync(join(dir, 'site')), readdirSync(dir)], [['one'], ['site']]);
  (await tree('three')).r.finish(false);
  assert.deepEqual([readdirSync(join(dir, 'site')), readdirSync(dir)], [['three'], ['site']]);
}));
test("what is the user's own beside an output, a backup called .old or .partial, is never touched", inDir(async (dir) => {
  const host = new NodeHost({ outDir: dir, overwrite: true });
  const run = async (text) => { const r = host.env(res), t = await r.env.folder('site'), f = await t.file('index.html'); f.write(text); await f.close(); await put(r.env, 'x.nt', text); r.finish(false); };
  await run('one');
  const mine = [];
  for (const what of ['old', 'partial']) {
    mkdirSync(join(dir, `site.${what}`)); mine.push(join(dir, `site.${what}`, 'precious.txt'), join(dir, `x.nt.${what}`));
  }
  for (const p of mine) writeFileSync(p, 'mine');
  const before = readdirSync(dir).sort();
  await run('two');
  writeWhole(join(dir, 'x.nt'), 'three', { overwrite: true });
  for (const p of mine) assert.equal(readFileSync(p, 'utf8'), 'mine', p);
  assert.deepEqual(readdirSync(dir).sort(), before);
  assert.deepEqual([readFileSync(join(dir, 'x.nt'), 'utf8'), readFileSync(join(dir, 'site', 'index.html'), 'utf8')], ['three', 'two']);
}));
test('a file that may be written to, in a folder that may not, is written in place, and that is said', { skip: process.getuid?.() === 0 && 'root may write anywhere' }, inDir(async (dir) => {
  const shut = join(dir, 'shut'), at = join(shut, 'keep.nt'), data = join(dir, 'keep.json');
  mkdirSync(join(shut, 'site'), { recursive: true }); writeFileSync(at, 'old, and longer than what replaces it'); writeFileSync(join(shut, 'site', 'a.html'), 'old');
  writeFileSync(data, readFileSync(GOOD, 'utf8'));
  chmodSync(shut, 0o555);
  try {
    const said = [], host = new NodeHost({ outDir: shut, overwrite: true, say: (t) => said.push(t) });
    const a = host.env(res); await put(a.env, 'keep.nt', 'new'); a.finish(false);
    assert.equal(readFileSync(at, 'utf8'), 'new');
    assert.equal(said.length, 1); assert.match(said[0], /keep\.nt.*in place/);
    writeWhole(at, 'newer', { overwrite: true, say: (t) => said.push(t) });
    assert.deepEqual([readFileSync(at, 'utf8'), said.length], ['newer', 2]);
    const r = cli('convert', '--to', 'ntriples', '--out', shut, '--overwrite', data);
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /keep\.nt.*in place/);
    assert.match(readFileSync(at, 'utf8'), /purl\.org/);
    // A folder cannot be changed for another there: refused before anything in it is touched.
    const b = host.env(res);
    await assert.rejects(b.env.folder('site'), { code: 'EACCES' }); b.finish(true);
    assert.equal(readFileSync(join(shut, 'site', 'a.html'), 'utf8'), 'old');
  } finally { chmodSync(shut, 0o755); }
}));
test('writeWhole never replaces a file unasked, and asked replaces it at once', inDir((dir) => {
  const at = join(dir, 'new', 'a.txt');
  writeWhole(at, 'one');
  assert.throws(() => writeWhole(at, 'two'), { code: 'EEXIST' });
  assert.equal(readFileSync(at, 'utf8'), 'one');
  writeWhole(at, 'two', { overwrite: true });
  assert.deepEqual([readFileSync(at, 'utf8'), readdirSync(join(dir, 'new'))], ['two', ['a.txt']]);
}));
// Last: a file opened to read is remembered by its inode, which a file system may give again once the file is gone.
test('a link stays a link, a file keeps its permissions, one made read-only is refused, and so is writing over an input that has the working name', inDir(async (dir) => {
  mkdirSync(join(dir, 'far')); mkdirSync(join(dir, 'out'));
  const far = join(dir, 'far', 'x.nt'), link = join(dir, 'out', 'x.nt');
  writeFileSync(far, 'old'); chmodSync(far, 0o640); symlinkSync(far, link);
  const host = new NodeHost({ outDir: join(dir, 'out'), overwrite: true });
  const a = host.env(res); await put(a.env, 'x.nt', 'new'); a.finish(false);
  assert.ok(lstatSync(link).isSymbolicLink());
  assert.deepEqual([readFileSync(far, 'utf8'), statSync(far).mode & 0o777], ['new', 0o640]);
  assert.deepEqual([readdirSync(join(dir, 'far')), readdirSync(join(dir, 'out'))], [['x.nt'], ['x.nt']]);
  const input = side(far, 'partial'); writeFileSync(input, 'being read'); await openFiles([input]);
  const b = host.env(res);
  await assert.rejects(put(b.env, 'x.nt', 'z'), /is one of the files being read/); b.finish(true);
  assert.equal(readFileSync(input, 'utf8'), 'being read');
  rmSync(input);
  if (process.getuid?.() !== 0) {
    chmodSync(far, 0o440);
    const c = host.env(res);
    await assert.rejects(put(c.env, 'x.nt', 'z'), { code: 'EACCES' }); c.finish(true);
    assert.equal(readFileSync(far, 'utf8'), 'new');
  }
}));
