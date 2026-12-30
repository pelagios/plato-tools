// Copy PLATO's normative files, at the commit pinned in package.json, into public/plato/,
// so the tool always checks against a stated version of the ontology, schemas, context
// and table definitions. Fetched from GitHub, so a build is reproducible anywhere.
//   node scripts/vendor-plato.mjs              use the pinned commit
//   node scripts/vendor-plato.mjs --latest     re-pin to the current head of main
//   node scripts/vendor-plato.mjs --ref NAME   re-pin to a named branch's head, or a commit: a draft
//                                              pin, which VERSION.json, the page footer and --version
//                                              mark as not a release, so a branch cannot pass for one
//                                              (test/pin.test.js)
//   node scripts/vendor-plato.mjs --tag        keep the pin, and ask again whether its commit is tagged
//
// Whether the commit pinned is a tagged release of PLATO is kept with the pin (`tag`: its tag, or null for
// none) and copied to VERSION.json, for --version to say. It is asked when the pin is made, or by --tag
// once the commit has been tagged; never by the build, which must not depend on GitHub's API.
import { mkdir, writeFile, readFile } from 'node:fs/promises';

const REPO = 'pelagios/place-attestation-ontology';
const FILES = ['ontology.ttl', 'schemas/plato.schema.json', 'schemas/place-centric.schema.json',
  'schemas/attestation-centric.schema.json', 'schemas/candidate-set.schema.json', 'schemas/plato.context.jsonld',
  'schemas/tables/csv-metadata.json'];
const pkg = JSON.parse(await readFile('package.json', 'utf8'));
const argv = process.argv.slice(2);
const refAt = argv.indexOf('--ref');
const ref = refAt >= 0 ? argv[refAt + 1] : null;
if (refAt >= 0 && (!ref || ref.startsWith('--'))) throw new Error('--ref needs a branch name or a commit');
if (ref && argv.includes('--latest')) throw new Error('choose --latest (main) or --ref NAME, not both');

async function resolve(name) {
  const r = await fetch(`https://api.github.com/repos/${REPO}/commits/${encodeURIComponent(name)}`, { headers: { Accept: 'application/vnd.github.sha' } });
  if (!r.ok) throw new Error(`could not resolve ${name} in ${REPO}: ${r.status}`);
  return (await r.text()).trim();
}
/** The version tag (v0.9.0) of `sha`, or null where it has none. */
async function tagOf(sha) {
  for (let page = 1; ; page++) {
    const r = await fetch(`https://api.github.com/repos/${REPO}/tags?per_page=100&page=${page}`);
    if (!r.ok) throw new Error(`could not read the tags of ${REPO}: ${r.status}`);
    const tags = await r.json();
    const found = tags.find((t) => t.commit?.sha === sha && /^v\d/.test(t.name));
    if (found) return found.name;
    if (tags.length < 100) return null;
  }
}
let commit = pkg.plato?.commit;
if (argv.includes('--latest') || ref || !commit) {
  const name = ref || 'main';
  commit = await resolve(name);
  const tag = await tagOf(commit);
  // A pin to anything but main, or to a release by its tag (--ref v0.9.0-beta.1), is a draft: the ref it came from is kept beside the commit, so that the
  // prebuild vendoring (no flags) writes the same draft marking again.
  pkg.plato = { repository: `https://github.com/${REPO}`, commit, ...(ref && ref !== 'main' && ref !== tag ? { ref, draft: true } : {}), tag };
  await writeFile('package.json', JSON.stringify(pkg, null, 2) + '\n');
} else if (argv.includes('--tag')) {
  pkg.plato = { ...pkg.plato, tag: await tagOf(commit) };
  await writeFile('package.json', JSON.stringify(pkg, null, 2) + '\n');
}
for (const f of FILES) {
  const url = `https://raw.githubusercontent.com/${REPO}/${commit}/${f}`;
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  const out = `public/plato/${f.split('/').pop()}`;
  await mkdir('public/plato', { recursive: true });
  await writeFile(out, await r.text());
}
const ttl = await readFile('public/plato/ontology.ttl', 'utf8');
const versionInfo = (ttl.match(/owl:versionInfo\s+"([^"]+)"/) || [])[1];
const draft = pkg.plato.draft ? { ref: pkg.plato.ref, draft: true, note: `A draft: PLATO's ${pkg.plato.ref} branch, not a release of PLATO.` } : {};
await writeFile('public/plato/VERSION.json', JSON.stringify({ repository: `https://github.com/${REPO}`, commit, versionInfo, ...(pkg.plato.tag !== undefined ? { tag: pkg.plato.tag } : {}), ...draft }, null, 2) + '\n');
console.log(`vendored PLATO ${versionInfo} at ${commit.slice(0, 7)}${draft.draft ? ` (DRAFT: branch ${draft.ref})` : ''} into public/plato/`);
