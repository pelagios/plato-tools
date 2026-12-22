// What the workflows ask before they run anything (.github/workflows/gates.yml and pages.yml; DEVELOPERS.md, Testing).
// Each answer that would leave tests out is given only when it is certain: an answer from GitHub that cannot be read, a
// diff that cannot be made, or anything not expected, means that everything runs. No dependency: it runs before npm ci.
//
//   node scripts/ci.mjs plan            for gates.yml: browser=, full= and playwright=, as lines for $GITHUB_OUTPUT
//   node scripts/ci.mjs gates-passed    for pages.yml: true if this very commit has a Gates run that succeeded, else false
//
// Both read GITHUB_REPOSITORY, GITHUB_SHA, GITHUB_EVENT_NAME, and GITHUB_TOKEN (with actions: read). Why is said on stderr.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

/** The full set of unit tests (test/full-set.js) is due on any push once the last run of it is older than this, or did not succeed. */
export const FULL_SET_DAYS = 7;

/** Whether these changed paths are Markdown that no browser check can see, and nothing else. Of none at all: no. README.md is one
 *  they see (e2e/app_test.py gives it to the page as a file it cannot read), and what is in public/ is served as it is. */
export const onlyMarkdown = (paths) => paths.length > 0 && paths.every((p) => /\.md$/i.test(p) && p !== 'README.md' && !p.startsWith('public/'));

/** The paths changed since the commit where the branch left main; a file renamed is both its names. */
export function changedSinceMain(cwd = '.') {
  return execFileSync('git', ['diff', '--name-only', '--no-renames', '-z', 'origin/main...HEAD'], { cwd, encoding: 'utf8', maxBuffer: 2 ** 26 }).split('\0').filter(Boolean);
}

const OURS = /^\.github\/workflows\/gates\.yml(@|$)/;
const succeeded = (r) => r?.status === 'completed' && r.conclusion === 'success' && OURS.test(r.path || '');

/** Of GitHub's list of Gates runs, whether one of this very commit succeeded. */
export const passedFor = (runs, sha) => /^[0-9a-f]{40}$/.test(sha || '') && runs.some((r) => succeeded(r) && r.head_sha === sha);

/** Of GitHub's list of main's completed Gates runs, whether the last that was to have the full set (the nightly one, or one started by
 *  hand) succeeded, in the last FULL_SET_DAYS. One that failed since a success brings the full set back to every push. */
export function fullSetRanLately(runs, now = Date.now()) {
  const full = runs.filter((r) => r?.status === 'completed' && r.head_branch === 'main' && ['schedule', 'workflow_dispatch'].includes(r.event) && OURS.test(r.path || ''));
  if (!full.length || full.some((r) => Number.isNaN(Date.parse(r.created_at)))) return false;
  const last = full.reduce((a, r) => (Date.parse(r.created_at) > Date.parse(a.created_at) ? r : a)), age = now - Date.parse(last.created_at);
  return succeeded(last) && age >= 0 && age < FULL_SET_DAYS * 86_400_000;
}

/** The version of Playwright the browser checks are pinned to, whose image they run in. */
export function playwrightPinned(requirements) {
  const v = requirements.match(/^playwright==(\d+\.\d+\.\d+)\s*$/m)?.[1];
  if (!v) throw new Error('e2e/requirements.txt pins no version of playwright (playwright==1.2.3)');
  return v;
}

async function gatesRuns(query, env, fetching) {
  const url = `${env.GITHUB_API_URL || 'https://api.github.com'}/repos/${env.GITHUB_REPOSITORY}/actions/workflows/gates.yml/runs?${new URLSearchParams({ per_page: '30', ...query })}`;
  let why;
  for (let go = 0; go < 3; go++) {
    if (go) await new Promise((r) => setTimeout(r, env.CI_RETRY_MS === undefined ? 3000 : Number(env.CI_RETRY_MS)));
    try {
      const res = await fetching(url, { headers: { Accept: 'application/vnd.github+json', ...(env.GITHUB_TOKEN ? { Authorization: `Bearer ${env.GITHUB_TOKEN}` } : {}) }, signal: AbortSignal.timeout(20_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const runs = (await res.json()).workflow_runs;
      if (!Array.isArray(runs)) throw new Error('no list of runs in the answer');
      return runs;
    } catch (e) { why = e; }
  }
  throw new Error(`GitHub's list of Gates runs could not be read (${why.message})`);
}

/** For pages.yml: { passed, why }. Never throws. */
export async function gatesPassed(env, fetching = fetch) {
  try {
    const passed = passedFor(await gatesRuns({ status: 'success', head_sha: env.GITHUB_SHA }, env, fetching), env.GITHUB_SHA);
    return { passed, why: passed ? 'this commit has a Gates run that succeeded' : 'no Gates run of this commit has succeeded' };
  } catch (e) { return { passed: false, why: e.message }; }
}

/** For gates.yml: { browser, full, why }. The nightly run, and one started by hand, run everything. Never throws. */
export async function plan(env, { fetching = fetch, changed = changedSinceMain } = {}) {
  if (env.GITHUB_EVENT_NAME !== 'push') return { browser: true, full: true, why: ['not a push: everything runs'] };
  const why = [];
  let browser = true, full = true;
  try {
    const paths = changed();
    browser = !onlyMarkdown(paths);
    why.push(browser ? `browser checks: run (${paths.length} files changed since main)` : `browser checks: not run, as only Markdown they do not read has changed since main (${paths.join(', ')})`);
  } catch (e) { why.push(`browser checks: run, as what has changed since main could not be read (${String(e.message).split('\n')[0]})`); }
  try {
    full = !fullSetRanLately(await gatesRuns({ status: 'completed', branch: 'main' }, env, fetching));
    why.push(full ? `unit tests: the full set, as the last run of it on main did not succeed, or is over ${FULL_SET_DAYS} days old` : 'unit tests: the samples, as the last run of the full set on main succeeded');
  } catch (e) { why.push(`unit tests: the full set, as ${e.message}`); }
  return { browser, full, why };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const what = process.argv[2];
  if (what === 'gates-passed') { const r = await gatesPassed(process.env); console.error(r.why); console.log(r.passed); }
  else if (what === 'plan') {
    const playwright = playwrightPinned(readFileSync('e2e/requirements.txt', 'utf8')), r = await plan(process.env);
    for (const w of r.why) console.error(w);
    console.log(`browser=${r.browser}\nfull=${r.full}\nplaywright=${playwright}`);
  } else { console.error('node scripts/ci.mjs plan | gates-passed'); process.exit(2); }
}
