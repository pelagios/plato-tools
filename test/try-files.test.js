// The example files the page and the README offer (examples/try-files/, zipped into public/try/ by scripts/build-try-zip.py):
// every one is run through the command line, and gives what its README says it gives. A file added with nothing said of it
// here fails, as does a zip made before the folder last changed, and a size on the page or in the README that is no longer the zip's.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { unzipSync } from 'fflate';
import { RECIPES } from '../src/engine/methodos/recipes/index.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url)), DIR = join(ROOT, 'examples/try-files'), CLI = join(ROOT, 'bin/plato-tools.mjs');
const ZIP = join(ROOT, 'public/try/plato-tools-try-files.zip');
const README = readFileSync(join(DIR, 'README.md'), 'utf8');
const cli = (...args) => { const r = spawnSync(process.execPath, [CLI, ...args], { cwd: DIR, encoding: 'utf8', maxBuffer: 1 << 26 }); return { code: r.status, out: r.stdout, err: r.stderr }; };
const made = [];
const scratch = () => { const d = mkdtempSync(join(tmpdir(), 'plato-tools-try-')); made.push(d); return d; };
after(() => { for (const d of made) rmSync(d, { recursive: true, force: true }); });

const FILES = readdirSync(DIR, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => join(e.parentPath, e.name).slice(DIR.length + 1)).sort();
// What check says of each: [places, attestations], or { problems: n } (errors), or { refused: words }.
const KING_JOHN = [19, 47];
const EXPECTED = {
  '1-check-and-convert/constantinople.json': [1, 3],
  '1-check-and-convert/customs-attestations.json': [2, 2],
  '1-check-and-convert/customs-tables': [2, 4],
  '1-check-and-convert/customs-tables.zip': [2, 4],
  '1-check-and-convert/judgements.json': [6, 10],
  '1-check-and-convert/king-john-itinerary.ttl': [5, 7],
  '1-check-and-convert/king-john.json': KING_JOHN,
  '1-check-and-convert/king-john.jsonl': KING_JOHN,
  '1-check-and-convert/king-john.jsonl.gz': KING_JOHN,
  '1-check-and-convert/king-john.nt': KING_JOHN,
  '1-check-and-convert/lpf-example.json': [1, 15],
  '1-check-and-convert/lpf-sample.geojson': [1, 2],
  '2-problems/cut-short.json': { problems: 1 },
  '2-problems/not-data.png': { refused: /format of this file could not be recognised/ },
  '2-problems/not-data.txt': { refused: /format of this file could not be recognised/ },
  '2-problems/null-line.jsonl': { problems: 1 },
  '2-problems/unclosed-quote-tables.zip': { problems: 1 },
  '2-problems/windows-1252-places.csv': { problems: 1 },
  '2-problems/windows-1252-tables.zip': { problems: 2 },
  '3-compare-versions/earlier.jsonl': KING_JOHN,
  '3-compare-versions/later-ok.jsonl': [19, 48],
  '3-compare-versions/later-removed.jsonl': [19, 46],
  '3-compare-versions/later-respelt.jsonl': KING_JOHN,
  '4-publish/customs-tables-w3id.zip': [2, 4],
  '4-publish/king-john-draft.json': KING_JOHN,
  '4-publish/king-john-published.jsonl': KING_JOHN,
  '5-readers/iiif/georeference-annotation.json': { refused: /This is a IIIF Georeference Annotation/ },
  '5-readers/recogito/recogito-studio-constructed.json': [2, 2],
  '5-readers/recogito/recogito-v1-constructed.jsonld': [3, 3],
  '5-readers/recogito/recogito-v1-islandia-map.jsonld': [2, 2],
  '5-readers/recogito/recogito-v1-linked-traces-readme.json': [2, 2],
  '5-readers/recogito/recogito-v1-paulinus-csv.jsonld': [25, 42],
  '5-readers/recogito/recogito-v1-pliny-text.jsonld': [51, 55],
  '5-readers/tables-of-places/feature-ids.geojson': [3, 3],
  '5-readers/tables-of-places/no-ids.csv': [2, 2],
  '5-readers/tables-of-places/odd-headers.csv': [6, 7],
  '5-readers/tables-of-places/plain.geojson': [4, 4],
  '5-readers/tables-of-places/pleiades-places-subset.csv': [5, 5],
  '5-readers/tables-of-places/with-ids.csv': [5, 5],
  '5-readers/tei/isicily-ISic000934.xml': [1, 1],
  '5-readers/tei/pointers-constructed.xml': [8, 9],
  '5-readers/tei/prose-constructed.xml': [5, 5],
  '5-readers/tei/verse-constructed.xml': [5, 5],
  '5-readers/tei/whg-constructed.xml': [7, 7],
  '6-match/king-john.json': KING_JOHN,
  '6-match/other-list.csv': [18, 18],
  '7-chora/judgements.json': [6, 10],
  '7-chora/king-john.json': KING_JOHN,
  '7-chora/routes-tables.zip': [8, 18],
  '7-chora/for-tracing/rocque-georeference.json': { refused: /IIIF/ },
  '7-chora/for-tracing/rocque-manifest.json': { refused: /IIIF/ },
  '8-scale/scale-5000.jsonl.gz': [5000, 5000],
  '9-workflows/figures-census.csv': { problems: 1 },
  '9-workflows/map-places-and-counties.csv': [12, 12],
  '9-workflows/match-my-places.csv': [5, 5],
  '9-workflows/match-other-places.json': [5, 5],
};
// Not data: the README itself, and what a table's columns hold, given with --columns below.
// And a table of dates, for Chronos alone.
const NOT_DATA = ['README.md', '9-workflows/figures-census.columns.json', '10-dates/deeds.csv'];

test('every example file is one something is expected of, and each is named in the README', () => {
  const given = FILES.filter((f) => !NOT_DATA.includes(f)).map((f) => f.replace(/^(1-check-and-convert\/customs-tables)\/.*/, '$1'));
  assert.ok(FILES.length > 50, 'the folder was read');
  assert.deepEqual([...new Set(given)].sort(), Object.keys(EXPECTED).sort());
  // The TEI editions, the Recogito exports and the map for tracing are named by their folder there.
  const folders = ['5-readers/tei/', '5-readers/recogito/', '7-chora/for-tracing/'];
  for (const f of FILES) if (f !== 'README.md' && !f.includes('/customs-tables/') && !folders.some((d) => f.startsWith(d))) assert.ok(README.includes(f.split('/').pop()), `${f} is not named in the README`);
});

test('every example gives what is expected of it when it is checked', () => {
  const names = Object.keys(EXPECTED), r = cli('check', '--json', ...names);
  const said = r.out.trim().split('\n').map((l) => JSON.parse(l)).filter((x) => x.type === 'input');
  assert.equal(said.length, names.length, r.err);
  for (const name of names) {
    const want = EXPECTED[name], got = said.find((x) => x.input.replace(/\/$/, '') === name);
    assert.ok(got, `${name} was not reported on`);
    if (want.refused) { assert.equal(got.status, 'failed', name); assert.match(got.message, want.refused, name); }
    else if (want.problems) { assert.equal(got.status, 'problems', name); assert.equal(got.errors, want.problems, name); }
    else { assert.equal(got.status, 'ok', `${name}: ${JSON.stringify(got.items.filter((x) => x.severity === 'error'))}`); assert.deepEqual([got.counts.places, got.counts.attestations], want, name); }
  }
});

test('the later versions compare with the earlier one as the README says, and the one with a deletion can be released', () => {
  const v = (f) => `3-compare-versions/${f}.jsonl`;
  const ok = cli('compare', v('earlier'), v('later-ok')); assert.equal(ok.code, 0); assert.match(ok.out, /47 unchanged\. .*1 of them new/);
  const respelt = cli('compare', v('earlier'), v('later-respelt')); assert.equal(respelt.code, 1); assert.match(respelt.out, /says something different in the later one/);
  const removed = cli('compare', v('earlier'), v('later-removed')); assert.equal(removed.code, 1); assert.match(removed.out, /is not in the later one/);
  const revised = cli('revise', v('later-removed'), '--previous', v('earlier'), '--reviewer', 'Someone', '--release', '2', '--out', scratch());
  assert.equal(revised.code, 0, revised.out); assert.match(revised.out, /Wrote .*later-removed-revised\.json/);
});

test('the datasets to publish give what the README says, part by part', () => {
  const part = (p, f, ...more) => cli('publish', p, '--out', scratch(), ...more, `4-publish/${f}`), repo = ['--repo', 'pelagios/plato-test'], who = ['--maintainer', 'someone'];
  const is = (r, code, words) => { assert.equal(r.code, code, r.out + r.err); assert.match(r.out, words); };
  is(part('report', 'king-john-published.jsonl'), 0, /Nothing stops publication\. 18 of 18 FAIR checks/);
  is(part('site', 'king-john-published.jsonl', ...repo), 0, /A site of 19 places and 3 sources/);
  is(part('w3id', 'king-john-published.jsonl', ...repo, ...who), 0, /with 99 addresses to test/);
  is(part('w3id', 'king-john-published.jsonl', ...repo), 1, /at least one \(--maintainer/);
  is(part('report', 'king-john-draft.json'), 0, /17 of 18 FAIR checks[\s\S]*has no version/);
  is(part('mint', 'king-john-draft.json'), 0, /Gave 47 attestations addresses/);
  is(part('site', 'king-john-draft.json', ...repo), 0, /Marked as a draft[\s\S]*× 47/);
  is(part('w3id', 'king-john-draft.json', ...repo, ...who), 1, /does not say that it is published/);
  is(part('mint', 'customs-tables-w3id.zip'), 0, /Gave 4 attestations addresses/);
  for (const p of ['report', 'site']) is(part(p, 'customs-tables-w3id.zip', ...repo), 1, /× 4  Attestations have no address of their own/);
  is(part('w3id', 'customs-tables-w3id.zip', ...repo, ...who), 0, /with 73 addresses to test/);
});

test('the two matches suggest what the README says', () => {
  const pairs = (mine, others, base) => {
    const out = scratch(), r = cli('match', mine, '--with', others, '--base', base, '--out', out);
    assert.equal(r.code, 0, r.out + r.err);
    const work = JSON.parse(readFileSync(join(out, readdirSync(out)[0]), 'utf8')), last = (a) => a.split('/').pop();
    return { r, got: work.candidates.map((c) => `${last(c.candidate_source)} ${last(c.candidate_candidate)} ${c.similarity_score.toFixed(2)}`).sort() };
  };
  const john = pairs('6-match/king-john.json', '6-match/other-list.csv', 'https://example.org/other/');
  assert.equal(john.got.length, 12); assert.equal(john.got.filter((x) => x.endsWith(' 1.00')).length, 8);
  for (const x of ['cirencester p09 0.98', 'clarendon p11 0.91', 'corfe p12 0.88', 'abingdon p14 0.87']) assert.ok(john.got.includes(x), `${x} is not in ${john.got}`);
  const mine = pairs('9-workflows/match-my-places.csv', '9-workflows/match-other-places.json', 'https://example.org/mine/');
  assert.deepEqual(mine.got, ['neuton newton 0.91', 'newton newton 1.00', 'windermere windermere 1.00', 'windermere windermere-lake 1.00']);
  assert.match(mine.r.out, /1 pair already linked/);
});

test('the county table is read with its regions, and the census figures with their columns make a cube that passes every check', () => {
  const [read] = cli('check', '--json', '9-workflows/map-places-and-counties.csv').out.trim().split('\n').map((l) => JSON.parse(l));
  const as = Object.fromEntries(read.columns.map((c) => [c.column, c.level ? `${c.field} ${c.level}` : c.field]));
  assert.deepEqual(as, { id: 'id', name: 'name', county: 'within 2', country: 'within 1', date: 'date', source: 'source', remarks: 'note' });
  const out = scratch();
  const made = cli('convert', '--to', 'ntriples', '--cube', '--base', 'https://example.org/census/', '--columns', '9-workflows/figures-census.columns.json', '--out', out, '9-workflows/figures-census.csv');
  assert.equal(made.code, 0, made.out + made.err); assert.match(made.out, /5 cells of figures: 4 figures, 1 printed dash/); assert.match(made.out, /the total looked for, has no figure/);
  const cube = cli('datacube', '--codes', join(out, 'figures-census.codes.nt'), join(out, 'figures-census.nt'));
  assert.equal(cube.code, 0, cube.out); assert.equal((cube.out.match(/ passes, /g) || []).length, 10, cube.out);
});

test('the table of dates is read by Chronos as the README says, with the column of countries and without it', () => {
  const read = (...more) => cli('dates', '--column', 'date', '--out', scratch(), ...more, '10-dates/deeds.csv');
  const plain = read(); assert.equal(plain.code, 1); assert.match(plain.err, /9 rows: 3 read, 3 to be chosen, 2 not read, 1 empty/);
  const by = read('--place-column', 'country'); assert.equal(by.code, 1); assert.match(by.err, /9 rows: 4 read, 2 to be chosen, 2 not read, 1 empty/);
});

test('the zip holds the folder as it is now, and its size is given rightly on the page and in the README', () => {
  const zip = readFileSync(ZIP), held = unzipSync(zip);
  assert.deepEqual(Object.keys(held).sort(), FILES.map((f) => `try-files/${f}`).sort(), 'run python3 scripts/build-try-zip.py');
  for (const f of FILES) assert.ok(Buffer.from(held[`try-files/${f}`]).equals(readFileSync(join(DIR, f))), `${f} is not as it is in the zip: run python3 scripts/build-try-zip.py`);
  const kb = Math.round(zip.length / 1000);
  for (const f of ['README.md', 'index.html']) {
    const said = /\(zip, (\d+) KB\)/.exec(readFileSync(join(ROOT, f), 'utf8'));
    assert.ok(said, `${f} says the zip's size`); assert.ok(Math.abs(said[1] - kb) <= 2, `${f} says ${said[1]} KB; the zip is ${kb} KB`);
  }
});

test('every workflow is named in the README, and has files to try it with (or is said to need your own) in the examples\' README', () => {
  const titles = Object.values(RECIPES).map((r) => r.title), front = readFileSync(join(ROOT, 'README.md'), 'utf8');
  assert.ok(titles.length >= 9);
  for (const t of titles) { assert.ok(front.includes(`<i>${t}</i>`), `the README does not name ${t}`); assert.ok(README.includes(`\n| ${t} | `), `the examples' README has no row for ${t}`); }
  // Each file a row names is there.
  for (const [, f] of README.matchAll(/`(\d-[a-z-]+\/[^`]*)`/g)) assert.ok(FILES.some((x) => x === f || x.startsWith(f)), `${f} is not in the folder`);
});
