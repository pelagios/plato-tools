// The PLATO guide links to headings and files of this repository. Each is in the list in DEVELOPERS.md ("The PLATO guide
// links to…"), and is here: a heading renamed, or a file moved, breaks the guide where no other test looks. The guide is
// read in PLATO_REPO, at whatever commit that is, so a link listed that its pages do not have (yet, or any more) is no fault.
import { PLATO_REPO } from './paths.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
/** The anchors GitHub gives the headings of a Markdown file: lower case, punctuation but - and _ gone, a space a hyphen; a repeat is numbered. */
function anchors(markdown) {
  const seen = new Map(), out = new Set();
  for (const [, h] of markdown.replace(/^(```|~~~)[\s\S]*?^\1/gm, '').matchAll(/^#{1,6} +(.+?)(?: +#+)? *$/gm)) {
    const slug = h.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').toLowerCase().replace(/[^\p{L}\p{N}\p{M}\s_-]/gu, '').trim().replace(/\s/g, '-');
    const n = seen.get(slug) || 0; seen.set(slug, n + 1); out.add(n ? `${slug}-${n}` : slug);
  }
  return out;
}
/** What a link to this repository asks to be kept: "file#heading" or "file"; null for the repository alone, its Issues and the like. */
function keeps(url) {
  const m = /^https:\/\/github\.com\/pelagios\/plato-tools\/?(?:(?:blob|tree)\/main\/([^#?]+))?(?:\?[^#]*)?(?:#(.+))?$/.exec(url);
  if (!m || (!m[1] && !m[2])) return null;
  return `${m[1] || 'README.md'}${m[2] ? `#${m[2]}` : ''}`;
}
/** Is it here? */
function here(target) {
  const [file, anchor] = target.split('#'), path = join(ROOT, file);
  return existsSync(path) && (!anchor || anchors(readFileSync(path, 'utf8')).has(anchor));
}
const LISTED = (() => {
  const s = readFileSync(join(ROOT, 'DEVELOPERS.md'), 'utf8'), at = s.indexOf('- **The PLATO guide links to these headings and files');
  return [...s.slice(at).split(/\n- /)[0].matchAll(/^ {2}- `([^`]+)`$/gm)].map((m) => m[1]);
})();

test('every heading and file the guide is said to link to is here', () => {
  assert.ok(LISTED.length >= 9, `the list was read (${LISTED.length})`);
  for (const t of LISTED) assert.ok(here(t), `${t} is not in this repository, and the PLATO guide links to it`);
  // Controls: a heading and a file that are not here are found missing, and a heading in a code block is no heading.
  assert.equal(here('README.md#no-such-heading'), false); assert.equal(here('test/fixtures/none.csv'), false);
  assert.deepEqual([...anchors('# A (b), c 2\n```\n# not one\n```\n## A [b](x), c 2\n')], ['a-b-c-2', 'a-b-c-2-1']);
});

test('every link the guide makes to a heading or file of this repository is in the list', () => {
  const docs = join(PLATO_REPO, 'docs'), found = new Map();
  for (const e of readdirSync(docs, { recursive: true })) {
    if (!e.endsWith('.md')) continue;
    for (const [url] of readFileSync(join(docs, e), 'utf8').matchAll(/https:\/\/github\.com\/pelagios\/plato-tools[^\s)>"'`\]]*/g)) { const k = keeps(url); if (k) found.set(k, e); }
  }
  assert.ok(found.has('README.md#from-the-command-line'), 'the guide was read, and its links found');
  for (const [k, page] of found) assert.ok(LISTED.includes(k), `docs/${page} links to ${k}, which DEVELOPERS.md does not list`);
});
