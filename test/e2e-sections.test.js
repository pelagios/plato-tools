// The browser checks are shared among the gates' jobs by e2e/sections.py: that no section, and no check, can be left out
// of all of them without this, or the job same-checks, saying so. Each guard is given the fault it is for.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = new URL('..', import.meta.url).pathname, app = readFileSync(join(root, 'e2e/app_test.py'), 'utf8');
const python = (args) => { const r = spawnSync('python3', args, { cwd: root, encoding: 'utf8', env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' } }); assert.equal(r.error, undefined, 'python3 is needed'); return r; };
const sections = (...args) => python(['e2e/sections.py', ...args]);
const inDir = (fn) => { const d = mkdtempSync(join(tmpdir(), 'plato-tools-sections-')); try { return fn(d); } finally { rmSync(d, { recursive: true, force: true }); } };

test('every function of browser checks is reached from a section that is listed, and one that is not is named', () => {
  const ok = sections('--check'); assert.equal(ok.status, 0, ok.stdout + ok.stderr);
  inDir((d) => {
    const check = (source) => { writeFileSync(join(d, 'app.py'), source); return sections('--check', join(d, 'app.py')); };
    const stray = check(`${app}\ndef stray_checks(pw):\n    check('a check nobody runs', True)\n`);
    assert.equal(stray.status, 1); assert.match(stray.stdout, /stray_checks\(\) makes checks and no section reaches it/);
    const gone = check(app.replace('def whg_checks(', 'def whg_checked('));
    assert.equal(gone.status, 1); assert.match(gone.stdout, /the section whg is run by whg_checks\(\), which app_test\.py does not have/); assert.match(gone.stdout, /whg_checked\(\) makes checks/);
    const twice = check(app.replace('def recipes_checks(pw, url, tmp):\n', 'def recipes_checks(pw, url, tmp):\n    whg_checks(pw, url, tmp)\n'));
    assert.equal(twice.status, 1); assert.match(twice.stdout, /whg_checks\(\) is a section of its own and is called by another too/);
  });
});

test('the jobs planned have every section once in each mode, however many they are', () => {
  const listed = sections('--list').stdout.trim().split('\n').map((l) => l.split(/\s/)[0]).sort();
  assert.ok(listed.length > 30 && listed.includes('chora') && listed.includes('walkthrough'));
  for (const [a, b] of [[7, 4], [1, 1], [60, 2]]) {
    const jobs = JSON.parse(sections(`--plan=e2e:${a},prove-it-fails:${b}`).stdout);
    for (const mode of ['e2e', 'prove-it-fails']) assert.deepEqual(jobs.filter((j) => j.mode === mode).flatMap((j) => j.sections.split(',')).sort(), listed, `${mode}, of ${a} and ${b}`);
    assert.ok(jobs.every((j) => j.sections && j.leg >= 1));
  }
});

test('after the jobs: all that was recorded is held against the list and the source, and each thing left out is named', () => {
  // What a whole run would have recorded, by the source itself: every line of a check, a name for each, every section done, in two jobs of each mode.
  const all = JSON.parse(python(['-c', `import sys, json; sys.path.insert(0, 'e2e'); import sections as s
tops, sites = s.read(open('e2e/app_test.py').read()); print(json.dumps({'sections': list(s.functions()), 'sites': list(s.not_run(open('e2e/app_test.py').read(), [])), 'least': s.CHECKS_AT_LEAST}))`]).stdout);
  assert.ok(all.sites.length > 400 && all.least > 700);
  const half = (list, k) => list.filter((_, i) => i % 2 === k);
  const names = Array.from({ length: all.least }, (_, i) => `check ${i}`);
  const record = (mode, k) => ({ mode, done: half(all.sections, k), names: half(names, k), sites: half(all.sites, k), shortened: mode === 'e2e' ? 0 : 5, failed: [] });
  const joined = (change = () => {}) => inDir((d) => {
    const files = Object.fromEntries(['e2e', 'prove-it-fails'].flatMap((m) => [[`ran-${m}-1/ran-${m}-1.json`, record(m, 0)], [`ran-${m}-2/ran-${m}-2.json`, record(m, 1)], [`ran-${m}-1/walked-${m}.txt`, 'RESULT: ALL PASS\n']]));
    change(files);
    for (const [name, v] of Object.entries(files)) { mkdirSync(join(d, name, '..'), { recursive: true }); writeFileSync(join(d, name), typeof v === 'string' ? v : JSON.stringify(v)); }
    return sections(`--join=${d}`);
  });
  const fails = (change, words) => { const r = joined(change); assert.equal(r.status, 1, r.stdout); assert.match(r.stdout, words); };
  const ok = joined(); assert.equal(ok.status, 0, ok.stdout + ok.stderr); assert.match(ok.stdout, new RegExp(`e2e: ${all.least} checks in ${all.sections.length} sections, 2 jobs`));
  const one = 'ran-e2e-1/ran-e2e-1.json', two = 'ran-prove-it-fails-2/ran-prove-it-fails-2.json';
  fails((f) => { delete f[one]; }, new RegExp(`e2e: no job ran the section ${all.sections[0]} to its end`));                    // a job's record missing
  fails((f) => { f[one].done.shift(); }, /e2e: no job ran the section main-page to its end/);                                   // a section stopped early
  fails((f) => { f[one].done.push(f['ran-e2e-2/ran-e2e-2.json'].done[0]); }, /was run more than once/);
  fails((f) => { f[one].sites.pop(); }, /e2e: the check at line \d+ of e2e\/app_test\.py \(\w+\) was not run/);
  fails((f) => { f[two].names[0] = 'another'; }, /only in e2e: check 1\n[^]*only in prove-it-fails: another/);
  fails((f) => { f[one].names.push('check 0'); }, /only in e2e: check 0/);                                                      // run twice in one mode
  fails((f) => { for (const v of Object.values(f)) if (v.names) v.names = v.names.filter((n) => n !== 'check 7'); }, /checks ran, and there were at least/);   // taken out of both
  fails((f) => { delete f['ran-e2e-1/walked-e2e.txt']; }, /e2e: the walkthrough was run by 0 jobs/);
  fails((f) => { for (const v of Object.values(f)) if (v.shortened) v.shortened = 0; }, /no wait on the page with no tools was cut short/);
  assert.equal(inDir((d) => sections(`--join=${d}`)).status, 1, 'nothing recorded at all is not a pass');
});

test('a check given again in an except is one with that of its try: either is enough, neither is not', () => {
  const source = "def a_checks():\n    try: check('a', True)\n    except Exception as e: check('a', False)\n    check('b', True)\n";
  const left = (reached) => JSON.parse(python(['-c', 'import sys, json; sys.path.insert(0, "e2e"); import sections as s; print(json.dumps(s.not_run(sys.argv[1], json.loads(sys.argv[2]))))', source, JSON.stringify(reached)]).stdout);
  assert.deepEqual(left([2, 4]), {}); assert.deepEqual(left([3, 4]), {});
  assert.deepEqual(left([4]), { 2: 'a_checks' }); assert.deepEqual(left([2]), { 4: 'a_checks' });
});

test('the gates take the jobs from that plan, and their last job stands for all the others', () => {
  const yml = readFileSync(join(root, '.github/workflows/gates.yml'), 'utf8');
  assert.match(yml, /include: \$\{\{ fromJSON\(needs\.plan\.outputs\.jobs\) \}\}/); assert.match(yml, /--sections=\$\{\{ matrix\.sections \}\}/);
  const jobs = [...yml.slice(yml.indexOf('\njobs:')).matchAll(/^ {2}([\w-]+):$/gm)].map((m) => m[1]);
  assert.deepEqual(jobs, ['plan', 'unit', 'chronos', 'e2e', 'same-checks', 'gates']);
  assert.ok(yml.includes(`needs: [${jobs.slice(0, -1).join(', ')}]\n    if: always()`), 'gates waits for every other job, whatever became of it');
  assert.ok(yml.includes(`keys == ${JSON.stringify(jobs.slice(0, -1).sort()).replaceAll(',', ', ')} and`), 'and asks for each by name (what it makes of them: test/ci.test.js)');
});
