// The site put together for plato.pelagios.org (scripts/assemble-site.mjs): PLATO's published site at the
// root with every path kept, the tools under tools/, and the two pages for the tools' former addresses.
// What those pages do in a browser is checked in e2e/app_test.py (site_layout_checks).
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { assemble, rootPage, goesToTheSpecification, forwardsHere, MUST_NOT_FORWARD, ROOT_PAGE, FORWARD_SCRIPT, NOT_FOUND_PAGE, ROBOTS, OWNERSHIP } from '../scripts/assemble-site.mjs';

const OLD = '<!DOCTYPE html>\n<html><head>\n<meta http-equiv="refresh" content="0; url=index-en.html">\n</head><body>\n<p>Redirecting to <a href="index-en.html">documentation</a>...</p>\n</body></html>';
const NEW = '<!DOCTYPE html>\n<html><head><script>location.replace(location.hash ? "index-en.html" + location.hash : "guide/")</script></head><body><a href="guide/">guide</a></body></html>';

function fixture(index) {
  const dir = mkdtempSync(join(tmpdir(), 'plato-site-'));
  const plato = join(dir, 'plato'), dist = join(dir, 'dist'), out = join(dir, 'out');
  mkdirSync(join(plato, 'guide'), { recursive: true }); mkdirSync(join(plato, '.git')); mkdirSync(join(dist, 'spike'), { recursive: true });
  writeFileSync(join(plato, '.git', 'HEAD'), 'ref');
  writeFileSync(join(plato, 'guide', 'index.html'), 'GUIDE'); writeFileSync(join(plato, 'index-en.html'), 'SPEC'); writeFileSync(join(plato, 'ontology.ttl'), 'TTL');
  if (index != null) writeFileSync(join(plato, 'index.html'), index);
  writeFileSync(join(dist, 'index.html'), 'TOOLS'); writeFileSync(join(dist, 'spike', 'index.html'), 'SPIKE');
  return { dir, plato, dist, out };
}

test('the root page: PLATO\'s own with the forwarding first in it, or written here while PLATO\'s still goes to index-en.html', () => {
  assert.equal(goesToTheSpecification(OLD), true);
  assert.equal(goesToTheSpecification(NEW), false);
  assert.equal(rootPage(OLD), ROOT_PAGE);
  assert.equal(rootPage(null), ROOT_PAGE);
  assert.equal(rootPage(NEW), '<!DOCTYPE html>' + FORWARD_SCRIPT + NEW.slice('<!DOCTYPE html>'.length));
  for (const page of [ROOT_PAGE, FORWARD_SCRIPT]) for (const k of ['chora', 'chronos', 'tool', 'methodos', 'whg-shared']) assert.ok(page.includes(`k.has('${k}')`), k);
  assert.match(ROOT_PAGE, /'index-en\.html'\+h:'guide\/'/);
  for (const page of [ROOT_PAGE, FORWARD_SCRIPT, NOT_FOUND_PAGE]) assert.doesNotMatch(page, /pelagios\.org/, 'no address is written into the pages: they work wherever the site is');
});

test('the site: every path of PLATO\'s as it is, the tools under tools/, a 404 page, and nothing of the checkout\'s .git', () => {
  const f = fixture(NEW);
  try {
    assemble(f.plato, f.dist, f.out);
    const read = (p) => readFileSync(join(f.out, p), 'utf8');
    assert.equal(read('guide/index.html'), 'GUIDE'); assert.equal(read('index-en.html'), 'SPEC'); assert.equal(read('ontology.ttl'), 'TTL');
    assert.equal(read('tools/index.html'), 'TOOLS'); assert.equal(read('tools/spike/index.html'), 'SPIKE');
    assert.equal(read('404.html'), NOT_FOUND_PAGE); assert.equal(read('index.html'), rootPage(NEW));
    assert.equal(existsSync(join(f.out, '.git')), false);
  } finally { rmSync(f.dir, { recursive: true, force: true }); }
});

test('the site is refused when PLATO\'s has a path this site\'s own would replace, or is not the site expected', () => {
  const f = fixture(OLD);
  try {
    mkdirSync(join(f.plato, 'tools'));
    assert.throws(() => assemble(f.plato, f.dist, f.out), /has a tools of its own/);
    rmSync(join(f.plato, 'tools'), { recursive: true }); rmSync(join(f.plato, 'ontology.ttl'));
    assert.throws(() => assemble(f.plato, f.dist, f.out), /has no ontology\.ttl/);
  } finally { rmSync(f.dir, { recursive: true, force: true }); }
});

// PLATO's former address forwards to this site, page by page, from its gh-pages branch. Those pages, copied
// here in place of PLATO's site (its site branch), would forward to themselves.
const STUB = '<!DOCTYPE html>\n<html lang="en"><head><meta charset="utf-8">\n<meta name="plato-forward" content="https://plato.pelagios.org/">\n<meta name="robots" content="noindex">\n<link rel="canonical" href="https://plato.pelagios.org/guide/">\n<script>location.replace("https://plato.pelagios.org/guide/" + location.search + location.hash)</script>\n<meta http-equiv="refresh" content="0; url=https://plato.pelagios.org/guide/">\n</head><body><a href="https://plato.pelagios.org/guide/">moved</a></body></html>';

test('a page that forwards to this site is told from one that only names it', () => {
  assert.equal(forwardsHere(STUB), true);
  // Each of the three signs alone is enough: the mark, the refresh, the script.
  assert.equal(forwardsHere('<meta name="plato-forward" content="x">'), true);
  assert.equal(forwardsHere('<meta http-equiv="refresh" content="0; url=https://plato.pelagios.org/index-en.html">'), true);
  assert.equal(forwardsHere("<meta http-equiv=refresh content='0;url=//plato.pelagios.org/'>"), true);
  assert.equal(forwardsHere('<script>window.location.replace("https://plato.pelagios.org/guide/" + location.hash)</script>'), true);
  assert.equal(forwardsHere('<script>location.href = "https://plato.pelagios.org/"</script>'), true);
  // PLATO's own pages: links to this host, a canonical address on it, a refresh or a script to a path beside the page.
  assert.equal(forwardsHere('<link rel="canonical" href="https://plato.pelagios.org/guide/"><a href="https://plato.pelagios.org/index-en.html">the specification</a>'), false);
  assert.equal(forwardsHere(OLD), false);
  assert.equal(forwardsHere(NEW), false);
  assert.equal(forwardsHere('<meta http-equiv="refresh" content="0; url=https://example.org/">'), false);
  assert.equal(forwardsHere(ROOT_PAGE), false);
  assert.equal(forwardsHere(NOT_FOUND_PAGE), false);
});

test('the site is refused when PLATO\'s pages are the ones that forward to this site: it would forward to itself', () => {
  assert.deepEqual(MUST_NOT_FORWARD, ['index-en.html', 'guide/index.html', 'index.html']);
  for (const file of MUST_NOT_FORWARD) {
    const f = fixture(NEW);
    try {
      // The same tree is taken first, so that the refusal below is the forwarding page's doing and nothing else's.
      assemble(f.plato, f.dist, f.out);
      assert.equal(existsSync(join(f.out, 'tools', 'index.html')), true);
      writeFileSync(join(f.plato, file), STUB);
      assert.throws(() => assemble(f.plato, f.dist, f.out), new RegExp(`${file.replace(/[.]/g, '\\.')} forwards to plato\\.pelagios\\.org`), file);
    } finally { rmSync(f.dir, { recursive: true, force: true }); }
  }
});

test('for search engines: robots.txt names the sitemap, which has the pages that are there by their own addresses, and no other', () => {
  const f = fixture(NEW);
  try {
    writeFileSync(join(f.plato, 'guide', 'chronos.html'), '<link rel="canonical" href="https://plato.pelagios.org/guide/chronos.html" />');
    writeFileSync(join(f.plato, 'guide', 'elsewhere.html'), '<link rel="canonical" href="https://example.org/x.html">');
    for (const p of ['search.html', 'genindex.html']) writeFileSync(join(f.plato, 'guide', p), 'x');
    writeFileSync(join(f.plato, 'guide', 'hidden.html'), '<meta name="robots" content="noindex">');
    assemble(f.plato, f.dist, f.out);
    assert.equal(readFileSync(join(f.out, 'robots.txt'), 'utf8'), ROBOTS); assert.match(ROBOTS, /^Sitemap: https:\/\/plato\.pelagios\.org\/sitemap\.xml$/m); assert.doesNotMatch(ROBOTS, /Disallow/);
    const at = [...readFileSync(join(f.out, 'sitemap.xml'), 'utf8').matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1].replace('https://plato.pelagios.org/', ''));
    // The two files that say whose site it is are at its root, as given, and are not pages to be found.
    assert.deepEqual(Object.keys(OWNERSHIP).sort(), ['BingSiteAuth.xml', 'googleb4fa058b2fda1e63.html']);
    for (const [name, content] of Object.entries(OWNERSHIP)) assert.equal(readFileSync(join(f.out, name), 'utf8'), content);
    assert.deepEqual(at, ['tools/', 'guide/chronos.html', 'guide/elsewhere.html', 'guide/', 'index-en.html']);
  } finally { rmSync(f.dir, { recursive: true, force: true }); }
});

test('what the tools\' page says of itself to a search engine and in a link: its address, a short description, and a picture that is there', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8'), one = (re) => { const all = [...html.matchAll(re)]; assert.equal(all.length, 1, String(re)); return all[0][1]; };
  assert.equal(one(/<link rel="canonical" href="([^"]+)">/g), 'https://plato.pelagios.org/tools/');
  const said = one(/<meta name="description" content="([^"]+)">/g); assert.ok(said.length > 100 && said.length < 200, String(said.length));
  assert.ok(one(/<title>([^<]+)<\/title>/g).length <= 65);
  const png = readFileSync(new URL(one(/property="og:image" content="([^"]+)"/g).replace('https://plato.pelagios.org/tools/', '../public/'), import.meta.url));
  assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [1280, 640]); assert.ok(png.length < 900000);
  assert.equal(one(/<meta property="og:description" content="([^"]+)">/g), said);
});
