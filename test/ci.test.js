// What the workflows leave out, and when (scripts/ci.mjs, test/full-set.js, .github/workflows/): each decision given the case it is
// for, and each that would leave tests out given everything that must not be taken for it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FULL_SET_DAYS, changedSinceMain, fullSetRanLately, gatesPassed, onlyMarkdown, passedFor, plan, playwrightPinned } from '../scripts/ci.mjs';
import { FULL_SET, notInFull } from './full-set.js';

const root = new URL('..', import.meta.url).pathname, read = (f) => readFileSync(join(root, f), 'utf8');
const gates = read('.github/workflows/gates.yml'), pages = read('.github/workflows/pages.yml');
const inDir = async (fn) => { const d = mkdtempSync(join(tmpdir(), 'plato-tools-ci-')); try { return await fn(d); } finally { rmSync(d, { recursive: true, force: true }); } };
const SHA = 'a'.repeat(40), OTHER = 'b'.repeat(40), DAY = 86_400_000;
const run = (more) => ({ status: 'completed', conclusion: 'success', path: '.github/workflows/gates.yml', head_sha: SHA, head_branch: 'main', event: 'push', created_at: new Date().toISOString(), ...more });
const answers = (runs, asked = []) => async (url) => { asked.push(String(url)); return new Response(JSON.stringify({ workflow_runs: runs })); };
const env = (more) => ({ GITHUB_REPOSITORY: 'pelagios/plato-tools', GITHUB_SHA: SHA, GITHUB_EVENT_NAME: 'push', CI_RETRY_MS: '0', ...more });

test('only Markdown changed: every path a .md, and at least one', () => {
  assert.ok(onlyMarkdown(['DEVELOPERS.md', 'docs/plans/A plan.MD', 'test/fixtures/x/README.md']));
  // (README.md is given to the page by a browser check, and what is in public/ is served.)
  for (const paths of [[], ['README.md'], ['DEVELOPERS.md', 'README.md'], ['public/notes.md'], ['public/plato/deep/notes.md'], ['DEVELOPERS.md', 'src/main.js'], ['src/main.js'], ['docs/x.md.js'], ['docs/xmd'], ['.github/workflows/gates.yml', 'DEVELOPERS.md']]) assert.ok(!onlyMarkdown(paths), JSON.stringify(paths));
});

test('what has changed since main is asked of git: the branch’s own changes, a renamed file under both its names', () => inDir((d) => {
  const git = (...a) => execFileSync('git', ['-c', 'user.name=T', '-c', 'user.email=t@example.org', '-c', 'commit.gpgsign=false', ...a], { cwd: d, stdio: 'pipe' });
  const commit = (files) => { for (const [f, text] of Object.entries(files)) writeFileSync(join(d, f), text); git('add', '-A'); git('commit', '-qm', 'x'); };
  const isMain = () => git('update-ref', 'refs/remotes/origin/main', 'HEAD');
  git('init', '-q', '-b', 'work'); commit({ 'a.js': 'a long enough line to be told again by\n', 'b.md': 'b\n' });
  assert.throws(() => changedSinceMain(d), 'no main to compare with is not "nothing changed"');
  isMain(); assert.deepEqual(changedSinceMain(d), []);
  commit({ 'b.md': 'c\n', 'naïve plan.md': 'd\n' }); assert.deepEqual(changedSinceMain(d).sort(), ['b.md', 'naïve plan.md']);
  renameSync(join(d, 'a.js'), join(d, 'a.md')); commit({}); assert.ok(changedSinceMain(d).includes('a.js') && !onlyMarkdown(changedSinceMain(d)), 'code renamed to .md is code gone');
  // Main going on without the branch: what is new there is not the branch's.
  isMain(); git('checkout', '-q', '-b', 'other'); commit({ 'c.js': 'c\n' }); isMain(); git('checkout', '-q', 'work'); commit({ 'b.md': 'e\n' });
  assert.deepEqual(changedSinceMain(d), ['b.md']);
}));

test('no page is made from a Markdown file, so a change to one alone cannot change what the browser checks see', () => {
  const sources = readdirSync(join(root, 'src'), { recursive: true }).filter((f) => /\.(js|css|html)$/.test(f)).map((f) => `src/${f}`);
  assert.ok(sources.length > 100);
  const readsMarkdown = (text) => /(\bfrom|\bimport)\s*\(?\s*['"][^'"]+\.md(\?[^'"]*)?['"]|import\.meta\.glob\([^)]*\.md/.test(text);
  assert.ok(readsMarkdown("import a from './a.md?raw'") && readsMarkdown("await import('../b.md')"), 'control');
  assert.deepEqual([...sources, 'index.html', 'vite.config.js'].filter((f) => readsMarkdown(read(f))), []);
});

test('a commit has passed only with a completed, successful Gates run of that very commit', async () => {
  assert.ok(passedFor([run({ head_sha: OTHER }), run()], SHA));
  for (const r of [run({ head_sha: OTHER }), run({ conclusion: 'failure' }), run({ conclusion: null, status: 'in_progress' }), run({ conclusion: 'cancelled' }), run({ path: '.github/workflows/pages.yml' }), run({ path: 'x/.github/workflows/gates.yml' }), null, {}])
    assert.ok(!passedFor([r], SHA), JSON.stringify(r));
  assert.ok(!passedFor([], SHA)); assert.ok(!passedFor([run({ head_sha: undefined })], undefined), 'no commit named');
  const asked = [];
  assert.equal((await gatesPassed(env(), answers([run()], asked))).passed, true);
  assert.match(asked[0], /^https:\/\/api\.github\.com\/repos\/pelagios\/plato-tools\/actions\/workflows\/gates\.yml\/runs\?/); assert.match(asked[0], new RegExp(`head_sha=${SHA}`));
  for (const [what, f] of Object.entries({ refused: async () => new Response('{}', { status: 403 }), broken: async () => { throw new Error('down'); }, 'not JSON': async () => new Response('<html>'), 'no list': async () => new Response('{}'), 'none': answers([]) }))
    assert.equal((await gatesPassed(env(), f)).passed, false, what);
  let n = 0;
  assert.equal((await gatesPassed(env(), async (u) => (n++ < 2 ? new Response('', { status: 502 }) : answers([run()])(u)))).passed, true, 'asked again after a passing fault');
});

test('the full set is a push’s own to run, unless the last run of main that was to have it, by night or by hand, succeeded within the week', async () => {
  const now = Date.now(), nightly = (days, more) => run({ event: 'schedule', created_at: new Date(now - days * DAY).toISOString(), ...more });
  assert.ok(fullSetRanLately([nightly(FULL_SET_DAYS - 0.1)], now)); assert.ok(fullSetRanLately([nightly(1, { event: 'workflow_dispatch' })], now));
  for (const r of [nightly(FULL_SET_DAYS + 0.1), nightly(-1), nightly(1, { conclusion: 'failure' }), nightly(1, { event: 'push' }), nightly(1, { head_branch: 'x' }), nightly(1, { created_at: 'soon' }), nightly(1, { created_at: undefined })])
    assert.ok(!fullSetRanLately([r], now), JSON.stringify(r));
  assert.ok(!fullSetRanLately([], now));
  // The last one is what counts, in whatever order they are given: a success before a failure is no word for what is on main now.
  for (const conclusion of ['failure', 'cancelled', 'timed_out']) for (const event of ['schedule', 'workflow_dispatch']) {
    const both = [nightly(1, { conclusion, event }), nightly(2)];
    assert.ok(!fullSetRanLately(both, now) && !fullSetRanLately(both.toReversed(), now), `${event}: ${conclusion}, after a success`);
  }
  assert.ok(fullSetRanLately([nightly(2, { conclusion: 'failure' }), nightly(1)], now), 'put right since');
  assert.ok(fullSetRanLately([nightly(0.1, { status: 'in_progress', conclusion: null }), nightly(1)], now), 'one not finished says nothing yet');
  assert.ok(fullSetRanLately([nightly(0.1, { conclusion: 'failure', head_branch: 'x', event: 'workflow_dispatch' }), nightly(1)], now), 'nor does another branch’s');
  // The failures have to be asked for, or they could not be seen.
  const asked = []; await plan(env(), { fetching: answers([], asked), changed: () => ['a.js'] });
  const q = new URL(asked[0]).searchParams; assert.equal(q.get('status'), 'completed'); assert.equal(q.get('branch'), 'main'); assert.equal(q.get('event'), null, 'by night and by hand');
});

test('the plan: a push leaves out what is certain and no more; the nightly run, and one by hand, leave out nothing', async () => {
  const lately = [run({ event: 'schedule' })], of = async (e, fetching, changed) => { const { browser, full } = await plan(env(e), { fetching, changed }); return { browser, full }; };
  assert.deepEqual(await of({}, answers(lately), () => ['a.md']), { browser: false, full: false });
  assert.deepEqual(await of({}, answers(lately), () => ['a.md', 'a.js']), { browser: true, full: false });
  assert.deepEqual(await of({}, answers([]), () => ['a.md']), { browser: false, full: true });
  assert.deepEqual(await of({}, async () => { throw new Error('down'); }, () => { throw new Error('no main'); }), { browser: true, full: true });
  for (const GITHUB_EVENT_NAME of ['schedule', 'workflow_dispatch', undefined]) assert.deepEqual(await of({ GITHUB_EVENT_NAME }, answers(lately), () => ['a.md']), { browser: true, full: true }, String(GITHUB_EVENT_NAME));
});

test('the browser checks run in the image of the version of Playwright pinned, and nothing installs another', () => {
  const pinned = playwrightPinned(read('e2e/requirements.txt'));
  assert.match(pinned, /^\d+\.\d+\.\d+$/);
  for (const bad of ['', 'playwright', 'playwright>=1.2.3', '# playwright==1.2.3', 'playwright-stealth==1.2.3']) assert.throws(() => playwrightPinned(bad), /pins no version/, bad);
  // The tag is the version the job `plan` read from that file, and there is no other image and no other way to a browser.
  assert.deepEqual([...gates.matchAll(/^\s+image: (.*)$/gm)].map((m) => m[1]), ['mcr.microsoft.com/playwright/python:v${{ needs.plan.outputs.playwright }}-noble']);
  assert.ok(gates.includes('      playwright: ${{ steps.what.outputs.playwright }}\n'));
  assert.doesNotMatch(gates, /playwright install|install-deps/);
  const said = spawnSync(process.execPath, ['scripts/ci.mjs', 'plan'], { cwd: root, encoding: 'utf8', env: { ...process.env, GITHUB_EVENT_NAME: 'workflow_dispatch' } });
  assert.equal(said.status, 0, said.stderr); assert.equal(said.stdout, `browser=true\nfull=true\nplaywright=${pinned}\n`);
});

test('gates passes when every job did, or when the browser jobs were skipped because plan said so, and never otherwise', () => {
  const script = gates.slice(gates.indexOf('      - name: Every job passed')).match(/ {8}run: \|\n([^]*)$/)[1].replace(/^ {10}/gm, '');
  const verdict = (browser, results) => {
    const needs = Object.fromEntries(Object.entries({ plan: 'success', unit: 'success', chronos: 'success', e2e: 'success', 'same-checks': 'success', ...results }).filter(([, r]) => r).map(([k, result]) => [k, { result, outputs: k === 'plan' && browser !== undefined ? { browser } : {} }]));
    const r = spawnSync('bash', ['-eo', 'pipefail', '-c', script], { encoding: 'utf8', env: { ...process.env, NEEDS: JSON.stringify(needs) } });
    assert.equal(r.error, undefined); assert.ok([0, 1].includes(r.status), `jq is needed, and its filter to be one: ${r.stderr}`);
    return r.status === 0;
  };
  const skipped = { e2e: 'skipped', 'same-checks': 'skipped' };
  assert.ok(verdict('true')); assert.ok(verdict('false', skipped));
  assert.ok(!verdict('true', skipped), 'skipped though needed'); assert.ok(!verdict(undefined, skipped), 'plan said nothing'); assert.ok(!verdict('', skipped));
  assert.ok(!verdict('false'), 'run though not needed: not what was planned');
  for (const bad of ['failure', 'cancelled', 'skipped', null]) {
    for (const job of ['plan', 'unit', 'chronos', 'e2e', 'same-checks']) assert.ok(!verdict('true', { [job]: bad }), `${job}: ${bad}`);
    for (const job of ['plan', 'unit', 'chronos']) assert.ok(!verdict('false', { ...skipped, [job]: bad }), `Markdown only, ${job}: ${bad}`);
    if (bad !== 'skipped') for (const job of ['e2e', 'same-checks']) assert.ok(!verdict('false', { ...skipped, [job]: bad }), `Markdown only, ${job}: ${bad}`);
  }
  assert.ok(!verdict('true', { another: 'success' }), 'a job this does not know');
  // The jobs skipped are the two, by what plan said; the unit tests, and Chronos's own, are on no condition.
  const job = (name) => gates.slice(gates.indexOf(`\n  ${name}:\n`)).split(/\n(?= {2}[\w-]+:\n)/)[1];
  assert.match(job('e2e'), /^ {4}if: needs\.plan\.outputs\.browser == 'true'$/m); assert.match(job('same-checks'), /^ {4}if: .*needs\.plan\.outputs\.browser == 'true' \}\}$/m);
  assert.doesNotMatch(job('unit'), /^ {4}if:/m); assert.doesNotMatch(job('chronos'), /^ {4}if:/m);
});

test('the full set: every test with a sample is listed, the night’s run asks for it, and a run that was to have it and had not fails', () => {
  const used = readdirSync(join(root, 'test')).filter((f) => f.endsWith('.test.js') && f !== 'ci.test.js').flatMap((f) => [...read(`test/${f}`).matchAll(/\bamount\(t, '([^']+)'/g)].map((m) => m[1]));
  assert.deepEqual([...new Set(used)].sort(), [...FULL_SET].sort());
  for (const f of readdirSync(join(root, 'test')).filter((n) => n.endsWith('.test.js') && n !== 'ci.test.js')) assert.ok(!read(`test/${f}`).includes('PLATO_FULL_TESTS'), `${f} asks for itself: amount() says in the log what was run`);
  const said = (how) => FULL_SET.map((n) => `ℹ full set: ${n}: ${how}\n`).join('');
  assert.deepEqual(notInFull(said('in full')), []); assert.deepEqual(notInFull(said('a sample')), FULL_SET); assert.deepEqual(notInFull(''), FULL_SET);
  assert.deepEqual(notInFull(said('in full') + `ℹ full set: ${FULL_SET[0]}: a sample\n`), [FULL_SET[0]]);
  assert.match(gates, /PLATO_FULL_TESTS: \$\{\{ needs\.plan\.outputs\.full != 'false' && '1' \|\| '0' \}\}/, 'in full unless plan said in so many words that it need not be');
  assert.match(gates, /if: needs\.plan\.outputs\.full != 'false'\n {8}run: node test\/full-set\.js --ran unit\.log/); assert.match(gates, /^ {2}schedule:\n {4}- cron: /m);
  const asks = (v) => spawnSync(process.execPath, ['--input-type=module', '-e', "import { FULL } from './test/full-set.js'; console.log(FULL)"], { cwd: root, encoding: 'utf8', env: { ...process.env, PLATO_FULL_TESTS: v } });
  assert.equal(asks('1').stdout, 'true\n'); assert.equal(asks('0').stdout, 'false\n'); assert.equal(asks('').stdout, 'false\n'); assert.notEqual(asks('true').status, 0, 'a value not known is refused, not taken for the samples');
});

test('pages.yml leaves the tests out on a push only for the word of a Gates run, and by nothing else', () => {
  assert.ok(pages.includes(`if [ "\${{ github.event_name }}" = push ] && [ "$(node scripts/ci.mjs gates-passed || true)" = true ]; then tested=true;`));
  assert.equal(pages.match(/tested=true/g).length, 2, 'that, and the commit already deployed on a run that is not a push');
  const steps = pages.split(/\n(?= {6}- )/), one = (name) => { const s = steps.filter((x) => x.includes(`- name: ${name}`)); assert.equal(s.length, 1, name); return s[0]; };
  for (const name of ['Unit and conversion tests', 'Install as npx does', 'rsvg-convert']) assert.match(one(name), /if: needs\.plan\.outputs\.tested != 'true'/);
  assert.match(one('Unit and conversion tests'), /^ {10}PLATO_FULL_TESTS: '1'$/m, 'run here only when no Gates run vouches for the commit, so in full');
  for (const name of ['Build \\(vendors'.replace('\\', ''), 'Shaded relief', 'The vendored files', 'The site']) assert.doesNotMatch(one(name), /^ {8}if:/m, `${name} is made and checked at every deploy`);
  const none = spawnSync(process.execPath, ['scripts/ci.mjs', 'gates-passed'], { cwd: root, encoding: 'utf8', env: { ...process.env, ...env(), GITHUB_API_URL: 'http://127.0.0.1:1', GITHUB_TOKEN: '' } });
  assert.equal(none.stdout, 'false\n', none.stderr); assert.match(none.stderr, /could not be read/);
});

test('apt: an attempt that fails is followed by one without the mirror it used, and three failures are a failure', () => inDir((d) => {
  // sudo, stood in for: it writes down what it was asked, and `timeout …` fails as many times as told.
  const go = (failures) => {
    const bin = join(d, `bin-${failures}`), log = join(bin, 'log'); mkdirSync(bin); writeFileSync(join(bin, 'left'), String(failures));
    writeFileSync(join(bin, 'sudo'), `#!/usr/bin/env bash\necho "$*" >> '${log}'\nn=$(cat '${bin}/left')\nif [ "$1" = timeout ] && [ "$n" -gt 0 ]; then echo $((n - 1)) > '${bin}/left'; exit 124; fi\nexit 0\n`);
    writeFileSync(join(bin, 'rsvg-convert'), '#!/usr/bin/env bash\necho here\n'); for (const f of ['sudo', 'rsvg-convert']) chmodSync(join(bin, f), 0o755);
    const r = spawnSync('bash', [join(root, 'scripts/ci-rsvg.sh')], { encoding: 'utf8', env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, CI_APT_WAIT: '0' } });
    return { status: r.status, asked: existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n') : [] };
  };
  const first = go(0); assert.equal(first.status, 0); assert.ok(!first.asked.some((l) => l.includes('azure')), 'the mirror is kept while it serves');
  const second = go(1); assert.equal(second.status, 0);
  const at = (re) => second.asked.findIndex((l) => re.test(l)); assert.ok(at(/sed .*azure/) > at(/update/) && at(/install -y/) > at(/sed .*azure/), second.asked.join('\n'));
  assert.ok(second.asked.filter((l) => l.includes('apt-get')).every((l) => /^timeout -k 10 \d+ apt-get/.test(l)), 'every one has a limit');
  assert.equal(go(3).status, 1);
}));
