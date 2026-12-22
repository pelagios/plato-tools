// --overwrite replaces the last good output only with a whole new one (T2-E8): what is written goes
// beside it, and takes its place when the run has succeeded. A run that fails, is stopped, or is killed
// outright leaves what was there.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, rmSync, readdirSync, symlinkSync, lstatSync, statSync, chmodSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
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
  assert.equal(readFileSync(at + '.partial', 'utf8'), 'new');   // a kill here leaves both
  a.finish(true);
  assert.deepEqual([readFileSync(at, 'utf8'), readdirSync(dir)], ['old', ['x.nt']]);
  await put(host.env(res).env, 'x.nt', 'half', { close: false });
  assert.deepEqual(host.abandon(), [at + '.partial']);
  assert.deepEqual([readFileSync(at, 'utf8'), readdirSync(dir)], ['old', ['x.nt']]);
  writeFileSync(at + '.partial', 'left by a run that was killed, and longer');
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
test('a link stays a link, a file keeps its permissions, one made read-only is refused, and so is writing over an input that has the working name', inDir(async (dir) => {
  mkdirSync(join(dir, 'far')); mkdirSync(join(dir, 'out'));
  const far = join(dir, 'far', 'x.nt'), link = join(dir, 'out', 'x.nt');
  writeFileSync(far, 'old'); chmodSync(far, 0o640); symlinkSync(far, link);
  const host = new NodeHost({ outDir: join(dir, 'out'), overwrite: true });
  const a = host.env(res); await put(a.env, 'x.nt', 'new'); a.finish(false);
  assert.ok(lstatSync(link).isSymbolicLink());
  assert.deepEqual([readFileSync(far, 'utf8'), statSync(far).mode & 0o777], ['new', 0o640]);
  assert.deepEqual([readdirSync(join(dir, 'far')), readdirSync(join(dir, 'out'))], [['x.nt'], ['x.nt']]);
  const input = far + '.partial'; writeFileSync(input, 'being read'); await openFiles([input]);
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
test('writeWhole never replaces a file unasked, and asked replaces it at once', inDir((dir) => {
  const at = join(dir, 'new', 'a.txt');
  writeWhole(at, 'one');
  assert.throws(() => writeWhole(at, 'two'), { code: 'EEXIST' });
  assert.equal(readFileSync(at, 'utf8'), 'one');
  writeWhole(at, 'two', { overwrite: true });
  assert.deepEqual([readFileSync(at, 'utf8'), readdirSync(join(dir, 'new'))], ['two', ['a.txt']]);
}));
