// A map named on Wikimedia Commons as the image to georeference (src/engine/georef/commons.js, and what carries its
// source through the tool). Every refusal or absence asserted here has a control beside it in the same test.
//
// The files in test/fixtures/georef-commons/ have the SHAPE of answers from Commons' API (action=query,
// prop=imageinfo, iiprop=url|size|mime|extmetadata|sha1|timestamp, iiurlwidth=3840), as recorded in the plan's
// spike S1 and MediaWiki's documentation. Their VALUES are made up (titles, sizes, fingerprints, page ids): none
// was fetched from Commons and none describes a real file. No test here asks anything of any site.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import * as core from '../src/lib/permissions-core.js';
import * as permissions from '../src/lib/permissions.js';
import { nameOf, CATEGORY_WORDS, PANEL } from '../src/lib/permission-words.js';
import { GEOREF_WORDS as W } from '../src/engine/words.js';
import { TOOL_NAME, fitPoints, georeferenceRecord } from '../src/engine/georef/author.js';
import { fromMercator } from '../src/engine/georef/index.js';
import { controlPointDataset, datasetProblems, PUBLIC_DOMAIN_MARK } from '../src/engine/georef/dataset.js';
import { res } from './engine.js';
import { explainSchema } from '../src/engine/pipeline.js';
import { MAX_PIXELS, licenceFromForm, licenceOf } from '../src/georef/image.js';
import { aboutOf } from '../src/georef/store.js';
import { SITES, PERMISSION, COPY_WIDTH, MAX_BYTES, MIN_WAIT, MAX_WAIT, parseTitle, pageAddress, infoAddress, apiUserAgent, textOf, siteAddress, webAddress, licenceFrom, readInfo, choiceOf,
  fileNameFor, sourceFor, sourceOf, licenceOffered, licenceConfirmed, waitSeconds, createCommonsClient, CommonsProblem, sha1Hex } from '../src/engine/georef/commons.js';

const fixture = (name) => JSON.parse(readFileSync(new URL(`./fixtures/georef-commons/${name}.json`, import.meta.url), 'utf8'));
const found = (name) => { const a = readInfo(fixture(name)); assert.equal(a.kind, 'found', name); return a.file; };
const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');

// ---- What was typed ------------------------------------------------------------------------------
test('a file is named by its title or by the address of its page on Commons; anything else is refused for what it is', () => {
  const title = 'File:Saxton Hertfordshire (1577).jpg';
  for (const typed of [title, '  file:Saxton_Hertfordshire_(1577).jpg ', 'Image:Saxton Hertfordshire (1577).jpg', 'saxton Hertfordshire (1577).jpg',
    'https://commons.wikimedia.org/wiki/File:Saxton_Hertfordshire_%281577%29.jpg', 'https://commons.m.wikimedia.org/wiki/File:Saxton_Hertfordshire_(1577).jpg?uselang=en-gb',
    'https://commons.wikimedia.org/w/index.php?title=File:Saxton_Hertfordshire_(1577).jpg&action=info', 'https://commons.wikimedia.org/wiki/Category:Maps#/media/File:Saxton_Hertfordshire_(1577).jpg']) {
    assert.deepEqual(parseTitle(typed), { title }, typed);
  }
  assert.deepEqual(parseTitle('File:Ünïcode — карта.PNG'), { title: 'File:Ünïcode — карта.PNG' });
  assert.equal(parseTitle('   ').error, 'empty');
  for (const typed of ['https://en.wikipedia.org/wiki/File:X.jpg', 'https://commons.wikimedia.org.evil.example/wiki/File:X.jpg', 'https://upload.wikimedia.org/wikipedia/commons/a/ab/X.jpg', 'ftp://commons.wikimedia.org/wiki/File:X.jpg'])
    assert.equal(parseTitle(typed).error, 'elsewhere', typed);
  for (const typed of ['Category:Old maps', 'Special:FilePath/X.jpg', 'https://commons.wikimedia.org/wiki/Special:FilePath/X.jpg', 'https://commons.wikimedia.org/wiki/Main_Page', 'Saxton map', 'https://commons.wikimedia.org/'])
    assert.equal(parseTitle(typed).error, 'notFile', typed);
  for (const typed of ['File:A|b.png', 'File:a<b>.png', 'File:x/y.png', 'File:noending', `File:${'x'.repeat(250)}.png`, 'https://commons.wikimedia.org/wiki/File:%E0%A4%A.jpg'])
    assert.equal(parseTitle(typed).error, 'bad', typed);
  for (const kind of ['empty', 'elsewhere', 'notFile', 'bad']) assert.equal(typeof W.commons.typed[kind], 'string', `words for ${kind}`);
  assert.equal(pageAddress(title), 'https://commons.wikimedia.org/wiki/File:Saxton_Hertfordshire_(1577).jpg');
  assert.deepEqual(parseTitle(pageAddress('File:Ünïcode — карта.PNG')), { title: 'File:Ünïcode — карта.PNG' }, 'a page address reads back to its title');
});

test('the one question asked of Commons: a GET address with origin=* in it, the file\'s title, and nothing of the person; the tool names itself and no one else', () => {
  const address = infoAddress('File:Saxton Hertfordshire (1577).jpg'), u = new URL(address);
  assert.equal(u.origin + u.pathname, 'https://commons.wikimedia.org/w/api.php');
  assert.match(address, /[?&]origin=\*(&|$)/, 'origin=* is in the address itself, unescaped');
  assert.deepEqual(Object.fromEntries(u.searchParams), { action: 'query', format: 'json', origin: '*', prop: 'imageinfo', iiprop: 'url|size|mime|extmetadata|sha1|timestamp',
    iiurlwidth: String(COPY_WIDTH), redirects: '1', titles: 'File:Saxton Hertfordshire (1577).jpg' });
  assert.equal(COPY_WIDTH, 3840);
  const agent = apiUserAgent('0.9.0-alpha.3');
  assert.equal(agent, `${TOOL_NAME.replace(/ /g, '-')}/0.9.0-alpha.3 (https://github.com/pelagios/plato-tools)`);
  assert.match(agent, /^[\x21-\x7e]+\/[\x21-\x7e]+ \(https:\/\/github\.com\/pelagios\/plato-tools\)$/);
  assert.doesNotMatch(agent + address, /@|mailto|orcid/i, 'no address or name of a person');
  assert.match('someone@example.org', /@|mailto|orcid/i, 'the control: that search finds one');
});

// ---- What Commons says ---------------------------------------------------------------------------
test('HTML from a file\'s page becomes plain text: tags, scripts and styles go, entities are read; and what is left is text whatever it looks like', () => {
  assert.equal(textOf('<a href="//commons.wikimedia.org/wiki/Creator:X" title="X">Christopher Saxton</a> (c.&#160;1540&#8211;c.&#160;1610)'), 'Christopher Saxton (c. 1540–c. 1610)');
  assert.equal(textOf('Plain &amp; simple'), 'Plain & simple', 'the control: text with no tags comes through');
  const bad = textOf('<a href="javascript:alert(1)" onclick="x()">Ann <b>Surveyor</b></a><script>window.x = 1</script><style>p{}</style><!-- c --> <img src=x onerror="y()">');
  assert.equal(bad, 'Ann Surveyor');
  // An escaped tag is the author's own characters: it stays, as characters. Nothing in the tool ever reads it as HTML.
  assert.equal(textOf('&lt;script&gt;alert(1)&lt;/script&gt; Ware'), '<script>alert(1)</script> Ware');
  assert.equal(textOf('a‮b\u0000c​d'), 'a b c d', 'control and direction characters are taken out');
  assert.equal(textOf('x'.repeat(500)).length, 300); assert.equal(textOf('x'.repeat(500), 50).length, 50);
  assert.equal(textOf(null), ''); assert.equal(textOf(17), '17');
});

test('a public-domain JPEG: its facts, its author and credit as text, and that Commons says it is in the public domain', () => {
  const f = found('public-domain');
  assert.equal(f.title, 'File:Saxton Hertfordshire 1577.jpg');
  assert.equal(f.page, 'https://commons.wikimedia.org/wiki/File:Saxton_Hertfordshire_1577.jpg');
  assert.deepEqual([f.mime, f.width, f.height, f.bytes, f.sha1, f.timestamp], ['image/jpeg', 9000, 6262, 11873045, '3f'.repeat(20), '2015-03-02T11:22:33Z']);
  assert.equal(f.url, 'https://upload.wikimedia.org/wikipedia/commons/a/a4/Saxton_Hertfordshire_1577.jpg');
  assert.deepEqual(f.copy, { url: 'https://upload.wikimedia.org/wikipedia/commons/thumb/a/a4/Saxton_Hertfordshire_1577.jpg/3840px-Saxton_Hertfordshire_1577.jpg', width: 3840, height: 2672, mime: 'image/jpeg' });
  assert.deepEqual([f.licence, f.licenceUrl, f.publicDomain, f.shareAlike, f.attributionRequired, f.flagged], ['Public domain', null, true, false, false, null]);
  assert.equal(f.author, 'Christopher Saxton (c. 1540–c. 1610)');
  assert.equal(f.credit, 'British Library, Royal MS. 18. D.III');
  assert.equal(f.description, 'Hartfordiae comitatus: the county of Hertfordshire, surveyed by Christopher Saxton, 1577.');
  assert.deepEqual(choiceOf(f, { maxPixels: MAX_PIXELS }), { original: true });
});

test('a share-alike TIFF, an attribution licence of Commons\' own, and a file that says nothing: each read as said, and none guessed at', () => {
  const sa = found('cc-by-sa-igo');
  assert.deepEqual([sa.licence, sa.licenceUrl, sa.termsId, sa.publicDomain, sa.shareAlike, sa.attributionRequired, sa.flagged],
    ['CC BY-SA 3.0 igo', 'https://creativecommons.org/licenses/by-sa/3.0/igo/deed.en', 'CC-BY-SA-3.0', false, true, true, null]);
  assert.equal(sa.author, 'UNESCO'); assert.equal(sa.credit, 'Own work');
  assert.equal(sa.copy.url.startsWith('https://thumb.wikimedia.org/'), true, 'the smaller copy is on the third site');
  assert.equal(sa.copy.mime, 'image/jpeg', 'a TIFF\'s smaller copy is a JPEG (told from its address when the API does not say)');
  const sw = found('attribution-swisstopo');
  assert.deepEqual([sw.licence, sw.licenceUrl, sw.termsId, sw.publicDomain, sw.shareAlike, sw.attributionRequired, sw.flagged], ['Attribution-Swisstopo', null, null, false, false, true, 'unknown']);
  assert.equal(sw.author, 'Bundesamt für Landestopografie swisstopo');
  const none = found('no-extmetadata');
  assert.deepEqual([none.licence, none.licenceUrl, none.publicDomain, none.shareAlike, none.attributionRequired, none.flagged, none.author, none.credit, none.description], [null, null, false, false, null, 'missing', null, null, null]);
  assert.deepEqual([none.width, none.height, none.mime], [1200, 900, 'image/png'], 'the control: the rest of it is read');
  // Never public domain unless Commons says so; and the words for each flag are there.
  assert.equal(licenceFrom({ LicenseShortName: { value: 'CC0' }, License: { value: 'cc0' } }).publicDomain, true);
  assert.equal(licenceFrom({ LicenseShortName: { value: 'Copyrighted free use' } }).publicDomain, false);
  assert.equal(licenceFrom({ LicenseShortName: { value: 'Copyrighted free use' } }).flagged, 'unknown');
  assert.equal(licenceFrom({ LicenseUrl: { value: 'https://creativecommons.org/licenses/by/4.0/' } }).flagged, 'missing', 'an address with no name is still no licence named');
  assert.equal(licenceFrom({ LicenseShortName: { value: 'X' }, LicenseUrl: { value: 'javascript:alert(1)' } }).licenceUrl, null);
  assert.equal(licenceFrom({ LicenseShortName: { value: 'X' }, LicenseUrl: { value: '//creativecommons.org/licenses/by-sa/4.0/' } }).licenceUrl, 'https://creativecommons.org/licenses/by-sa/4.0/');
  assert.match(W.commons.licence.missing, /None is guessed/); assert.match(W.commons.licence.unknown('Attribution-Swisstopo'), /“Attribution-Swisstopo”.*not guessed at/);
  assert.match(W.commons.licence.shareAlike('CC BY-SA 3.0 igo'), /CC BY-SA 3\.0 igo which is share-alike: what is made from the image .* is a derivative of it and must be shared alike, under the same terms/);
  assert.match(read('src/engine/chora/export/licence.js'), /which is share-alike: what is made from it must be shared alike/, 'the licence gate\'s own words, which those follow');
  assert.match(W.commons.licence.publicDomain, /no credit is required, but .* is recommended/);
  assert.match(W.commons.licence.attribution, /name its author and its licence, with a link to the licence’s text/);
});

test('HTML in an author, a credit and a description comes out as text, with nothing of a script or a handler left as a tag', () => {
  const f = found('html-in-artist');
  assert.equal(f.author, 'Ann Surveyor <b>of Ware</b>');
  assert.equal(f.credit, 'Own <work> & scan');
  assert.equal(f.description, 'A plan of the estate');
  for (const t of [f.author, f.credit, f.description]) assert.doesNotMatch(t, /__commons_xss|onerror|onclick|javascript:/);
  assert.match(JSON.stringify(fixture('html-in-artist')), /__commons_xss.*onerror|onerror.*__commons_xss/, 'the control: the answer itself holds them');
  assert.deepEqual([f.licence, f.termsId, f.shareAlike, f.flagged], ['CC BY 4.0', 'CC-BY-4.0', false, null]);
});

test('no such file, a title that is not one, and an answer that is not a description are told apart; an address elsewhere is never taken', () => {
  assert.deepEqual(readInfo(fixture('missing')), { kind: 'missing' });
  assert.deepEqual(readInfo(fixture('invalid')), { kind: 'invalid' });
  assert.deepEqual(readInfo(fixture('error')), { kind: 'unanswered', why: 'maxlag' });
  for (const odd of [null, [], 'x', {}, { query: {} }, { query: { pages: {} } }]) assert.equal(readInfo(odd).kind, 'unanswered');
  const moved = fixture('public-domain'), page = Object.values(moved.query.pages)[0];
  for (const url of ['https://upload.wikimedia.org.evil.example/a.jpg', 'http://upload.wikimedia.org/a.jpg', 'https://user:pw@upload.wikimedia.org/a.jpg', 'https://commons.wikimedia.org/wiki/Special:FilePath/../../x', 'blob:x', 7]) {
    page.imageinfo[0].url = url;
    const a = readInfo(moved);
    if (url === 'https://commons.wikimedia.org/wiki/Special:FilePath/../../x') assert.equal(a.kind, 'found', 'one of the three sites: the permission\'s own fetch refuses its redirect');
    else assert.deepEqual(a, { kind: 'unanswered', why: 'shape' }, String(url));
  }
  // The smaller copy: on another site, or refused by Commons, it is simply not offered; the original still is.
  const p2 = Object.values(fixture('public-domain').query.pages)[0].imageinfo[0];
  for (const change of [{ thumburl: 'https://example.org/t.jpg' }, { thumberror: 'too big' }, { thumburl: p2.url }, { thumbwidth: 0 }]) {
    const j = fixture('public-domain'); Object.assign(Object.values(j.query.pages)[0].imageinfo[0], change);
    const a = readInfo(j);
    assert.equal(a.kind, 'found'); assert.equal(a.file.copy, null, JSON.stringify(change));
  }
  assert.ok(found('public-domain').copy, 'the control: unchanged, it is offered');
  // formatversion=2 writes the pages as a list, and "missing" as true: read the same.
  assert.deepEqual(readInfo({ query: { pages: [{ ns: 6, title: 'File:X.png', missing: true }] } }), { kind: 'missing' });
  assert.equal(siteAddress('https://thumb.wikimedia.org/x.jpg'), 'https://thumb.wikimedia.org/x.jpg'); assert.equal(siteAddress('https://thumb.wikimedia.org:8443/x.jpg'), null);
  assert.equal(webAddress('https://creativecommons.org/licenses/by/4.0/'), 'https://creativecommons.org/licenses/by/4.0/'); assert.equal(webAddress('data:text/html,x'), null); assert.equal(webAddress(`https://x.example/${'a'.repeat(300)}`), null);
});

test('what is fetched is decided before any download: the original when the tool can use it; else why not, with the smaller copy only where it is one', () => {
  const limits = { maxPixels: MAX_PIXELS };
  assert.deepEqual(choiceOf(found('public-domain'), limits), { original: true });
  assert.deepEqual(choiceOf(found('cc-by-sa-igo'), limits), { original: false, why: 'tiff', copy: true });
  assert.deepEqual(choiceOf(found('attribution-swisstopo'), limits), { original: false, why: 'pixels', copy: true });
  const pd = found('public-domain');
  assert.deepEqual(choiceOf({ ...pd, bytes: MAX_BYTES + 1 }, limits), { original: false, why: 'bytes', copy: true });
  assert.deepEqual(choiceOf({ ...pd, bytes: MAX_BYTES }, limits), { original: true }, 'at the bound it is taken');
  assert.deepEqual(choiceOf({ ...pd, width: 10000, height: 10000 }, limits), { original: true }, 'at 100 megapixels it is taken');
  assert.deepEqual(choiceOf({ ...pd, width: 10001, height: 10000 }, limits), { original: false, why: 'pixels', copy: true });
  // A copy that is not smaller (Commons serves an enlarged one for a small original) is no lower-resolution copy.
  assert.deepEqual(choiceOf({ ...pd, mime: 'image/tiff', width: 3000, height: 2000 }, limits), { original: false, why: 'tiff', copy: false });
  assert.deepEqual(choiceOf({ ...pd, mime: 'image/tiff', copy: null }, limits), { original: false, why: 'tiff', copy: false });
  assert.deepEqual(choiceOf({ ...pd, mime: 'image/tiff', copy: { ...pd.copy, mime: 'image/gif' } }, limits), { original: false, why: 'tiff', copy: false });
  for (const mime of ['image/svg+xml', 'image/gif', 'image/vnd.djvu', 'image/x-xcf']) assert.deepEqual(choiceOf({ ...pd, mime }, limits), { original: false, why: 'kind', copy: false }, mime);
  for (const mime of ['application/pdf', 'video/webm', 'audio/ogg', 'text/html']) assert.deepEqual(choiceOf({ ...pd, mime }, limits), { original: false, why: 'notImage', copy: false }, mime);
  assert.equal(MAX_BYTES, 200e6);
  // The words: the copy is said to be lower resolution, the points to be on its pixels, the outputs to refer to it, the original not usable in this version.
  const copy = W.commons.choice.copy('image/jpeg');
  for (const said of [/lower-resolution copy/, /about 3,840 pixels wide/, /your control points are placed on the copy’s own grid of pixels/, /the copy is the image that every output refers to/, /do not fit the full-resolution original/, /read from the copy once it has arrived/]) assert.match(copy, said);
  assert.match(W.commons.choice.why.tiff, /TIFF image, which this version of the tool cannot read \(reading TIFF is a later addition\), so the full-resolution original cannot be used in this version/);
  assert.match(W.commons.choice.why.pixels({ width: 40000, height: 25000 }), /about 1,000 megapixels, and the most this tool takes is about 100.*Nothing of it has been downloaded/);
  assert.match(W.commons.choice.why.bytes({ bytes: 895123456, most: MAX_BYTES }), /a file of 895 MB, and the most this tool fetches is 200 MB/);
  assert.equal(fileNameFor(pd, false, 'image/jpeg'), 'Saxton Hertfordshire 1577.jpg');
  assert.equal(fileNameFor(found('cc-by-sa-igo'), true, 'image/jpeg'), 'Carte du Monde UNESCO-lower-resolution-copy.jpg');
});

// ---- What is recorded ------------------------------------------------------------------------------
test('where the image came from is recorded, and read back only as what it is: the page is made from the title, and a forged part is dropped', () => {
  const sa = found('cc-by-sa-igo'), s = sourceFor(sa, true);
  assert.deepEqual(s, { kind: 'commons', title: 'File:Carte du Monde UNESCO.tif', page: 'https://commons.wikimedia.org/wiki/File:Carte_du_Monde_UNESCO.tif', sha1: '7c'.repeat(20), timestamp: '2019-06-11T08:00:01Z',
    copy: 'thumbnail', original: { width: 28800, height: 20280, bytes: 895123456, mime: 'image/tiff' },
    stated: { licence: 'CC BY-SA 3.0 igo', url: 'https://creativecommons.org/licenses/by-sa/3.0/igo/deed.en', author: 'UNESCO', credit: 'Own work', attributionRequired: true, publicDomain: false, shareAlike: true, flagged: null } });
  assert.equal(sourceFor(found('public-domain'), false).copy, 'original');
  assert.deepEqual(sourceOf(JSON.parse(JSON.stringify(s))), s, 'read back as it was written');
  assert.equal(sourceOf({ ...s, page: 'https://evil.example/' }).page, s.page, 'a page written in storage is not believed');
  assert.equal(sourceOf({ ...s, stated: { ...s.stated, url: 'javascript:alert(1)', author: 'x'.repeat(400), flagged: 'maybe' } }).stated.url, null);
  assert.equal(sourceOf({ ...s, stated: { ...s.stated, author: 'x'.repeat(400) } }).stated.author, null);
  for (const bad of [null, {}, { ...s, kind: 'local' }, { ...s, title: 'Category:X' }, { ...s, title: 'File:carte.tif' }, { ...s, copy: 'both' }, { ...s, original: { ...s.original, width: -1 } }, { ...s, original: null }]) assert.equal(sourceOf(bad), null);
  // In the image's description as it is kept (about.json): there when it is one, absent otherwise, and never a reason to lose the image.
  const about = { kept: 1, name: 'x.jpg', size: 5, type: 'image/jpeg', sha256: 'ab'.repeat(32), width: 10, height: 10, chosen: '2026-12-16T10:00:00.000Z' };
  assert.deepEqual(aboutOf({ ...about, source: s }).source, s);
  assert.equal('source' in aboutOf({ ...about, source: { kind: 'commons', title: 'nonsense' } }), false);
  assert.equal('source' in aboutOf(about), false);
  // The words under the image's name: an original says so; a copy says the points are on the copy and the original cannot be used.
  assert.equal(W.commons.line(sourceFor(found('public-domain'), false)), 'From Wikimedia Commons: File:Saxton Hertfordshire 1577.jpg, the original file.');
  const line = W.commons.line(s);
  for (const said of [/a lower-resolution copy of File:Carte du Monde UNESCO\.tif/, /whose original is 28,800 by 20,280 pixels/, /Your control points are on this copy’s pixels/, /every output refers to the copy/, /full-resolution original cannot be used in this version/]) assert.match(line, said);
});

test('the licence Commons gave is offered to confirm, never taken unasked; confirmed unchanged it keeps the address of its text, and a corrected one does not', () => {
  const sa = sourceFor(found('cc-by-sa-igo'), true), pd = sourceFor(found('public-domain'), false), sw = sourceFor(found('attribution-swisstopo'), true), none = sourceFor(found('no-extmetadata'), false);
  assert.deepEqual(licenceOffered(sa), { licence: 'CC BY-SA 3.0 igo', attribution: 'UNESCO' });
  assert.deepEqual(licenceOffered(pd), { licence: 'Public domain', attribution: 'Christopher Saxton (c. 1540–c. 1610)' });
  assert.equal(licenceOffered(pd).licence, W.licence.publicDomainValue, 'Commons\' own name for it is the one the tool writes the Public Domain Mark for');
  assert.deepEqual(licenceOffered(sw), { licence: '', attribution: 'Bundesamt für Landestopografie swisstopo' }, 'a licence these tools do not know is not put in the field for the user: they say it');
  assert.deepEqual(licenceOffered(none), { licence: '', attribution: '' });
  assert.equal(licenceOffered(null), null);
  const given = licenceFromForm('CC BY-SA 3.0 igo', 'UNESCO');
  assert.deepEqual(licenceConfirmed(given, sa), { licence: 'CC BY-SA 3.0 igo', attribution: 'UNESCO', url: 'https://creativecommons.org/licenses/by-sa/3.0/igo/deed.en' });
  assert.deepEqual(licenceConfirmed(licenceFromForm('CC BY 4.0', 'UNESCO'), sa), { licence: 'CC BY 4.0', attribution: 'UNESCO' }, 'corrected: the address was of another licence');
  assert.deepEqual(licenceConfirmed(given, null), given); assert.deepEqual(licenceConfirmed({ error: 'x' }, sa), { error: 'x' });
  // Kept and read back with its address; an address that is not one is dropped, the licence kept.
  const kept = licenceConfirmed(given, sa);
  assert.deepEqual(licenceOf(JSON.parse(JSON.stringify(kept))), kept);
  assert.deepEqual(licenceOf({ ...kept, url: 'javascript:alert(1)' }), given);
  assert.match(W.licence.line(kept), /CC BY-SA 3\.0 igo \(https:\/\/creativecommons\.org\/licenses\/by-sa\/3\.0\/igo\/deed\.en\), credit UNESCO\./);
  const ask = W.commons.licence.ask({ licence: sa.stated.licence, url: sa.stated.url, author: sa.stated.author });
  assert.match(ask, /Wikimedia Commons gives this for the file: licence CC BY-SA 3\.0 igo \(https:[^)]+\); author UNESCO\. This tool has not checked it\. Read the file’s page, then confirm it here, or correct it\./);
  assert.match(W.commons.licence.ask({ licence: null, url: null, author: null }), /no licence; no author/);
});

const S = 10, TH = (20 * Math.PI) / 180;
const truth = (x, y) => fromMercator([-20000 + S * (Math.cos(TH) * x + Math.sin(TH) * y), 6700000 + S * (Math.sin(TH) * x - Math.cos(TH) * y)]);
const POINTS = [[100, 100], [1900, 200], [1800, 1400], [200, 1300]].map(([x, y]) => ({ pixel: [x, y], geo: truth(x, y), origin: 'clicked' }));
test('the record and the PLATO dataset say the image is a Commons file: its title, its page, its version, original or copy, and the licence with the address of its text and the credit', async () => {
  const sa = found('cc-by-sa-igo'), source = sourceFor(sa, true), licence = licenceConfirmed(licenceFromForm('CC BY-SA 3.0 igo', 'UNESCO'), source);
  const f = await fitPoints(POINTS, { width: 2000, height: 1400 });
  const image = { name: fileNameFor(sa, true, 'image/jpeg'), sha256: 'cd'.repeat(32), width: 2000, height: 1400, source };
  const r = georeferenceRecord(POINTS, f, { image, licence: licence.licence, licenceUrl: licence.url, attribution: licence.attribution, when: '2026-12-16T00:00:00Z' });
  assert.deepEqual(r.image, { name: 'Carte du Monde UNESCO-lower-resolution-copy.jpg', sha256: 'cd'.repeat(32), width: 2000, height: 1400, source });
  assert.deepEqual([r.licence, r.licenceUrl, r.attribution], ['CC BY-SA 3.0 igo', 'https://creativecommons.org/licenses/by-sa/3.0/igo/deed.en', 'UNESCO']);
  assert.equal(r.image.source.copy, 'thumbnail'); assert.deepEqual(r.image.source.original, { width: 28800, height: 20280, bytes: 895123456, mime: 'image/tiff' });
  // A local file's record is as it was: no source, no licence address.
  const local = georeferenceRecord(POINTS, f, { image: { name: 'm.png', sha256: 'ab'.repeat(32) }, licence: 'CC0', attribution: null });
  assert.deepEqual(Object.keys(local.image), ['name', 'sha256', 'width', 'height']); assert.equal('licenceUrl' in local, false);

  const doc = controlPointDataset(POINTS, { image, licence, fit: f, when: '2026-12-16T00:00:00Z', version: '9.9.9' });
  assert.deepEqual(datasetProblems(doc, res.validators, explainSchema), [], 'it is valid PLATO');
  const src = doc.spatialEntities[0].attestations[0].citations[0].source;
  assert.equal(src['@id'], `urn:sha256:${'cd'.repeat(32)}`, 'cited by the bytes the points are on');
  assert.equal(src.licence, 'https://creativecommons.org/licenses/by-sa/3.0/igo/deed.en');
  for (const said of [/a lower-resolution copy, 2000 by 1400 pixels, made by Wikimedia Commons from its file “File:Carte du Monde UNESCO\.tif”/, /\(https:\/\/commons\.wikimedia\.org\/wiki\/File:Carte_du_Monde_UNESCO\.tif\)/, /whose original is 28800 by 20280 pixels/,
    /in its version of 2019-06-11T08:00:01Z/, /SHA-1 of the original 7c7c/, /the pixel positions are the copy’s/, /Licence as Wikimedia Commons gives it for the file, confirmed by the person who placed the image: CC BY-SA 3\.0 igo \(https:[^)]+\)\. Credit: UNESCO\./]) assert.match(src.citation, said);
  // The original, in the public domain with its author credited (recommended, not required): the Public Domain Mark, and the credit.
  const pd = found('public-domain'), pdSource = sourceFor(pd, false);
  const pdDoc = controlPointDataset(POINTS, { image: { ...image, name: 'Saxton Hertfordshire 1577.jpg', source: pdSource }, licence: licenceConfirmed(licenceFromForm('Public domain', pd.author), pdSource), fit: f });
  const pdSrc = pdDoc.spatialEntities[0].attestations[0].citations[0].source;
  assert.equal(pdSrc.licence, PUBLIC_DOMAIN_MARK);
  assert.match(pdSrc.citation, /The image is the file “File:Saxton Hertfordshire 1577\.jpg” on Wikimedia Commons \(https:[^)]+\), the original, in its version of 2015-03-02T11:22:33Z \(SHA-1 3f3f[0-9a-f]+\)\. Licence as Wikimedia Commons gives it[^:]*: Public domain\. Credit: Christopher Saxton/);
  assert.deepEqual(datasetProblems(pdDoc, res.validators, explainSchema), []);
  // A licence the user corrected is said to be theirs; a local file's citation says nothing of Commons.
  const corrected = controlPointDataset(POINTS, { image, licence: licenceFromForm('CC BY 4.0', 'Someone'), fit: f }).spatialEntities[0].attestations[0].citations[0].source;
  assert.match(corrected.citation, /Licence as stated by the person who placed the image: CC BY 4\.0\. Credit: Someone\./); assert.equal('licence' in corrected, false);
  const mine = controlPointDataset(POINTS, { image: { ...image, source: null }, licence: licenceFromForm('CC BY 4.0', 'Someone'), fit: f }).spatialEntities[0].attestations[0].citations[0].source;
  assert.equal(mine.citation, 'Licence as stated by the person who placed the image: CC BY 4.0. Credit: Someone.');
});

// ---- Asking ------------------------------------------------------------------------------------------
const answerOf = (body, { status = 200, headers = {} } = {}) => new Response(typeof body === 'string' || body instanceof Uint8Array ? body : JSON.stringify(body), { status, headers });
const refusedBy = (kind) => Object.assign(new Error(kind), { name: 'PermissionError', kind });
/** A fetch that answers from `answers` (a list, used in turn; a function is called with the request), and keeps what it was asked. */
function fake(answers) {
  const asked = [];
  const fetch = async (url, init = {}) => {
    asked.push({ url, method: init.method, headers: { ...(init.headers || {}) }, keys: Object.keys(init).sort() });
    const next = answers.length > 1 ? answers.shift() : answers[0];
    const got = typeof next === 'function' ? await next(url, init) : next;
    if (got instanceof Error) throw got;
    return got;
  };
  return { fetch, asked };
}

test('the question is asked once for a file, by GET, the tool named in Api-User-Agent; if the browser will not send that header it is asked once more without it, and not named again', async () => {
  const pd = fixture('public-domain');
  const a = fake([() => answerOf(pd)]), client = createCommonsClient({ fetch: a.fetch, agent: apiUserAgent('1.2.3') });
  const first = await client.info('File:Saxton Hertfordshire 1577.jpg'), again = await client.info('File:Saxton Hertfordshire 1577.jpg');
  assert.equal(first.kind, 'found'); assert.equal(again, first, 'the answer is kept for the session');
  assert.equal(a.asked.length, 1);
  assert.deepEqual(a.asked[0], { url: infoAddress('File:Saxton Hertfordshire 1577.jpg'), method: 'GET', headers: { 'Api-User-Agent': apiUserAgent('1.2.3') }, keys: ['headers', 'method', 'signal'] });
  assert.deepEqual(client.counts(), { info: 1, downloads: 0, agent: 'sent' });
  // The browser's own question to Commons (the preflight) fails: the request never left, and fetch says only "network".
  const b = fake([(url, init) => (init.headers ? refusedBy('network') : answerOf(pd))]), second = createCommonsClient({ fetch: b.fetch, agent: apiUserAgent('1.2.3') });
  assert.equal((await second.info('File:Saxton Hertfordshire 1577.jpg')).kind, 'found');
  assert.deepEqual(b.asked.map((x) => Object.keys(x.headers)), [['Api-User-Agent'], []], 'once with it, once without');
  assert.equal((await second.info('File:Another.jpg')).kind, 'found');
  assert.deepEqual(b.asked.map((x) => Object.keys(x.headers)), [['Api-User-Agent'], [], []], 'and not tried with it again');
  assert.equal(second.counts().agent, 'dropped');
  // No network at all: with it, then without it, and that is all; the header is tried again next time, since nothing showed it was the cause.
  const c = fake([refusedBy('network')]), third = createCommonsClient({ fetch: c.fetch, agent: 'x/1 (y)' });
  await assert.rejects(third.info('File:X.jpg'), (e) => e instanceof CommonsProblem && e.kind === 'network');
  assert.equal(c.asked.length, 2); assert.equal(third.counts().agent, null);
  // With no name to give, none is sent.
  const d = fake([() => answerOf(pd)]);
  await createCommonsClient({ fetch: d.fetch }).info('File:X.jpg');
  assert.deepEqual(d.asked[0].headers, {});
  for (const x of [...a.asked, ...b.asked, ...c.asked, ...d.asked]) { assert.equal(x.method, 'GET'); assert.doesNotMatch(JSON.stringify(x), /authorization|cookie|token|body/i); }
});

test('nothing is sent that the permission refuses, and each refusal has its own words; a missing file and an error from the API are not kept as answers of the wrong kind', async () => {
  for (const [kind, as] of [['undecided', 'permission'], ['never', 'never'], ['reload', 'reload'], ['unprotected', 'unprotected'], ['moved', 'moved'], ['address', 'address']]) {
    const a = fake([Object.assign(refusedBy(kind), { message: `the permission's words for ${kind}` })]), client = createCommonsClient({ fetch: a.fetch, agent: 'x/1 (y)' });
    await assert.rejects(client.info('File:X.jpg'), (e) => e instanceof CommonsProblem && e.kind === as && e.message === `the permission's words for ${kind}`, kind);
    assert.equal(a.asked.length, 1, `${kind}: not asked again without the header`);
  }
  for (const kind of ['permission', 'never', 'reload', 'unprotected']) assert.match(W.commons.problem[kind], /^Nothing was asked of Wikimedia Commons/);
  const a = fake([() => answerOf(fixture('missing')), () => answerOf(fixture('error')), () => answerOf(fixture('public-domain'))]), client = createCommonsClient({ fetch: a.fetch });
  assert.deepEqual(await client.info('File:No such map.png'), { kind: 'missing' });
  assert.deepEqual(await client.info('File:No such map.png'), { kind: 'missing' }); assert.equal(a.asked.length, 1, '"no such file" is an answer, and is kept');
  assert.equal((await client.info('File:Saxton Hertfordshire 1577.jpg')).kind, 'unanswered');
  assert.equal((await client.info('File:Saxton Hertfordshire 1577.jpg')).kind, 'found', 'an answer that was none is asked again');
  assert.equal(a.asked.length, 3);
  assert.match(W.commons.problem.missing('File:No such map.png'), /has no file called “File:No such map\.png”.*try again/);
  assert.match(W.commons.problem.unanswered, /does not mean there is no such file/);
});

test('a 429 is honoured: its Retry-After (or five seconds) passes before anything more is sent; other refusals say what they are', async () => {
  assert.equal(waitSeconds('7'), 7); assert.equal(waitSeconds('2'), MIN_WAIT); assert.equal(waitSeconds(null), MIN_WAIT); assert.equal(waitSeconds(''), MIN_WAIT); assert.equal(waitSeconds('soon'), MIN_WAIT);
  assert.equal(waitSeconds('999999'), MAX_WAIT); assert.equal(MIN_WAIT, 5);
  assert.equal(waitSeconds('Wed, 16 Dec 2026 10:00:30 GMT', Date.parse('2026-12-16T10:00:00Z')), 30);
  let clock = 1_000_000;
  const a = fake([() => answerOf('slow down', { status: 429, headers: { 'Retry-After': '7' } }), () => answerOf(fixture('public-domain'))]);
  const client = createCommonsClient({ fetch: a.fetch, now: () => clock });
  await assert.rejects(client.info('File:X.jpg'), (e) => e.kind === 'rate' && e.wait === 7);
  clock += 3000;
  await assert.rejects(client.info('File:X.jpg'), (e) => e.kind === 'wait' && e.wait === 4);
  await assert.rejects(client.download('https://upload.wikimedia.org/a.png'), (e) => e.kind === 'wait' && e.wait === 4, 'a download waits too');
  assert.equal(a.asked.length, 1, 'nothing was sent during the pause');
  clock += 4000;
  assert.equal((await client.info('File:X.jpg')).kind, 'found'); assert.equal(a.asked.length, 2, 'the control: after it, the question goes');
  // A 429 whose Retry-After a page cannot read (the header not exposed): five seconds.
  const b = fake([() => answerOf('', { status: 429 })]);
  await assert.rejects(createCommonsClient({ fetch: b.fetch }).info('File:X.jpg'), (e) => e.kind === 'rate' && e.wait === 5);
  assert.match(W.commons.problem.rate(7), /asked for a pause \(429\)\. Nothing more is asked of it for 7 seconds; then try again\./);
  assert.match(W.commons.problem.wait(4), /4 seconds of it are left\. Nothing was sent/); assert.match(W.commons.problem.wait(1), /1 second of it is left/);
  for (const [status, kind] of [[403, 'refused'], [404, 'gone'], [500, 'server'], [503, 'server'], [301, 'server']]) {
    const c = fake([() => answerOf(status === 301 ? null : 'x', { status: status === 301 ? 200 : status })]);
    if (status === 301) c.fetch = async () => ({ status: 301, headers: new Headers() });
    await assert.rejects(createCommonsClient({ fetch: c.fetch }).info('File:X.jpg'), (e) => e instanceof CommonsProblem && e.kind === kind && e.status === status, String(status));
  }
  for (const k of ['refused', 'gone', 'network', 'address', 'changed', 'cancelled', 'invalid']) assert.equal(typeof W.commons.problem[k], 'string', k);
  assert.match(W.commons.problem.server(502), /\(502\).*does not mean there is no such file/);
  // A 503 that names a pause is one too.
  const d = fake([() => answerOf('', { status: 503, headers: { 'Retry-After': '20' } })]);
  await assert.rejects(createCommonsClient({ fetch: d.fetch }).info('File:X.jpg'), (e) => e.kind === 'rate' && e.wait === 20);
});

test('a download is one plain GET, read as it arrives with its progress, stopped at the bound and when cancelled, and not made twice for the same file', async () => {
  const bytes = new Uint8Array(100000).map((_, i) => (i * 31) % 251), URL1 = 'https://upload.wikimedia.org/wikipedia/commons/a/a4/X.png';
  const body = () => new ReadableStream({ start(c) { for (let i = 0; i < 100000; i += 25000) c.enqueue(bytes.slice(i, i + 25000)); c.close(); } });
  const a = fake([() => new Response(body(), { status: 200, headers: { 'Content-Length': '100000', 'Content-Type': 'image/png' } })]), client = createCommonsClient({ fetch: a.fetch, agent: 'x/1 (y)' });
  const seen = [];
  const blob = await client.download(URL1, { onProgress: (got, total) => seen.push([got, total]), expected: 100000 });
  assert.deepEqual(new Uint8Array(await blob.arrayBuffer()), bytes); assert.equal(blob.type, 'image/png');
  assert.deepEqual(seen, [[25000, 100000], [50000, 100000], [75000, 100000], [100000, 100000]]);
  assert.deepEqual(a.asked[0], { url: URL1, method: 'GET', headers: {}, keys: ['method', 'signal'] }, 'no header of the tool\'s own: a plain request, which a browser sends without asking first');
  assert.equal(await client.download(URL1), blob); assert.equal(a.asked.length, 1, 'the same file is not fetched twice');
  assert.equal(await sha1Hex(blob), createHash('sha1').update(bytes).digest('hex'), 'its fingerprint is SHA-1 as Node gives it, to set beside the one Commons gave');
  await client.download('https://thumb.wikimedia.org/other.jpg'); assert.equal(a.asked.length, 2, 'the control: another file is fetched');
  assert.deepEqual(client.counts(), { info: 0, downloads: 2, agent: null });
  // Larger than the bound: stopped by what it says of itself before a byte is read, or as soon as it has sent too much.
  const b = fake([() => new Response(body(), { status: 200, headers: { 'Content-Length': '100000' } }), () => new Response(body(), { status: 200 })]), second = createCommonsClient({ fetch: b.fetch });
  await assert.rejects(second.download(URL1, { maxBytes: 60000 }), (e) => e.kind === 'tooLarge' && e.bytes === 100000);
  await assert.rejects(second.download(URL1, { maxBytes: 60000 }), (e) => e.kind === 'tooLarge' && e.bytes === 75000);
  assert.match(W.commons.problem.tooLarge(MAX_BYTES), /larger than the 200 MB this tool fetches/);
  // Cut short: fewer bytes than it said.
  const c = fake([() => new Response(bytes.slice(0, 500), { status: 200, headers: { 'Content-Length': '100000' } })]);
  await assert.rejects(createCommonsClient({ fetch: c.fetch }).download(URL1), (e) => e.kind === 'network');
  // Cancelled while it arrives.
  const stop = new AbortController();
  const slow = new ReadableStream({ start(ctl) { ctl.enqueue(bytes.slice(0, 10)); stop.signal.addEventListener('abort', () => ctl.error(new DOMException('stopped', 'AbortError'))); } });
  const d = fake([() => new Response(slow, { status: 200 })]), fourth = createCommonsClient({ fetch: d.fetch });
  const going = fourth.download(URL1, { signal: stop.signal, onProgress: () => stop.abort() });
  await assert.rejects(going, (e) => e.kind === 'cancelled');
  // An address that is not on the three sites is not asked for at all; statuses are told apart.
  const e = fake([() => answerOf('x', { status: 404 })]), fifth = createCommonsClient({ fetch: e.fetch });
  await assert.rejects(fifth.download('https://example.org/x.png'), (x) => x.kind === 'address'); assert.equal(e.asked.length, 0);
  await assert.rejects(fifth.download(URL1), (x) => x.kind === 'gone'); assert.equal(e.asked.length, 1);
});

// ---- The permission ----------------------------------------------------------------------------------
class Store { constructor() { this.m = new Map(); } getItem(k) { return this.m.has(k) ? this.m.get(k) : null; } setItem(k, v) { this.m.set(k, String(v)); } removeItem(k) { this.m.delete(k); } }
let calls = [];
beforeEach(() => {
  globalThis.localStorage = new Store(); globalThis.sessionStorage = new Store(); globalThis.__platoCsp = { policy: '', origins: [] };
  calls = [];
  permissions.resetForTests();
  permissions.configure({ fetch: async (url, init) => { calls.push({ url, init }); return answerOf(fixture('public-domain')); }, enforced: async () => true });
});
test('Commons is one permission among "Historical maps", on three sites, each in the policy for requests and for images; nothing is asked until it is allowed and in the policy', async () => {
  assert.deepEqual(PERMISSION, ['iiif', 'commons']);
  assert.deepEqual(core.originsFor(...PERMISSION), [...SITES]);
  assert.deepEqual([...SITES], ['https://commons.wikimedia.org', 'https://upload.wikimedia.org', 'https://thumb.wikimedia.org']);
  assert.deepEqual(core.parse('iiif:commons'), { cat: 'iiif', subj: 'commons' });
  assert.equal(nameOf(...PERMISSION), 'Wikimedia Commons');
  assert.match(CATEGORY_WORDS.iiif.learns, /Wikimedia Commons, asked for a map by its file name, sees which file that is and that it was fetched, and is told the name of the tool that asks; nothing is ever written or uploaded there\./);
  assert.match(CATEGORY_WORDS.iiif.learns, /^A historical map’s server sees which map you view/, 'the words that were there stand');
  assert.match(PANEL.sitesShort('iiif:commons', [...SITES]), /commons\.wikimedia\.org .* upload\.wikimedia\.org and thumb\.wikimedia\.org/);
  // The policy: with nothing allowed, none of the three; allowed, exactly policyFor(its sites), each site in connect-src and in img-src.
  const none = core.policyFor(core.allowedOrigins({}, []));
  for (const s of SITES) assert.equal(none.includes(s), false, s);
  const grants = core.normalise({ 'iiif:commons': { state: 'allowed' } }), origins = core.allowedOrigins(grants, []);
  assert.deepEqual(origins, [...SITES].sort());
  const policy = core.policyFor(origins);
  assert.equal(policy, core.policyFor([...SITES].sort()));
  const directive = (name) => policy.split('; ').find((d) => d.startsWith(`${name} `)).split(' ');
  for (const s of SITES) { assert.ok(directive('connect-src').includes(s), `connect-src ${s}`); assert.ok(directive('img-src').includes(s), `img-src ${s}`); assert.equal(directive('script-src').includes(s), false); }
  // The command line's --allow-host commons names the service, as it does Allmaps.
  assert.deepEqual(core.fromFlags({ allowHost: ['commons'] }), { grants: { 'iiif:commons': { state: 'allowed' } }, refused: [] });

  // The client, on the page's own fetch: undecided, nothing is sent; allowed but not yet in the policy, nothing is sent; then it goes, with no cookies and no redirect followed.
  const client = createCommonsClient({ agent: apiUserAgent('1.0.0'), fetch: (url, init) => permissions.fetch(url, { cat: PERMISSION[0], subj: PERMISSION[1], ...init }) });
  await assert.rejects(client.info('File:Saxton Hertfordshire 1577.jpg'), (e) => e.kind === 'permission'); assert.equal(calls.length, 0);
  permissions.set(...PERMISSION, 'allowed');
  await assert.rejects(client.info('File:Saxton Hertfordshire 1577.jpg'), (e) => e.kind === 'reload'); assert.equal(calls.length, 0);
  globalThis.__platoCsp = { policy: core.policyFor([...SITES]), origins: [...SITES] };
  assert.equal((await client.info('File:Saxton Hertfordshire 1577.jpg')).kind, 'found');
  assert.equal(calls.length, 1, 'the control: allowed and in the policy, the same question is sent');
  assert.equal(calls[0].url, infoAddress('File:Saxton Hertfordshire 1577.jpg'));
  assert.deepEqual([calls[0].init.method, calls[0].init.credentials, calls[0].init.redirect, calls[0].init.headers], ['GET', 'omit', 'manual', { 'Api-User-Agent': apiUserAgent('1.0.0') }]);
  // An address of the image elsewhere is refused by the permission itself, and a redirect is not followed (Special:FilePath answers with one).
  await assert.rejects(permissions.fetch('https://example.org/x.jpg', { cat: 'iiif', subj: 'commons' }), { kind: 'address' });
  permissions.configure({ fetch: async () => ({ type: 'opaqueredirect', status: 0, url: '' }) });
  await assert.rejects(client.download('https://commons.wikimedia.org/wiki/Special:FilePath/X.jpg'), (e) => e.kind === 'moved');
  permissions.set(...PERMISSION, 'never');
  await assert.rejects(client.info('File:Another.jpg'), (e) => e.kind === 'never');
});

// ---- The page's module -------------------------------------------------------------------------------
test('the form\'s module asks only through the permission, writes what Commons says only as text, has no title attribute, and is loaded apart from the tool\'s page', () => {
  const ui = read('src/georef/commons-ui.js'), engine = read('src/engine/georef/commons.js'), page = read('src/georef/app.js');
  assert.deepEqual([...ui.matchAll(/\bfetch\(/g)].length, 1); assert.match(ui, /fetch: \(url, init\) => permissions\.fetch\(url, \{ cat, subj, \.\.\.init \}\)/, 'its one fetch is the permission\'s');
  assert.doesNotMatch(ui + engine, /XMLHttpRequest|WebSocket|sendBeacon|globalThis\.fetch|window\.fetch|credentials|['"]POST['"]|['"]PUT['"]|action=(edit|upload)|csrf/i, 'nothing but GET, no credentials, nothing that writes');
  assert.match(engine, /method: 'GET'/); assert.equal([...engine.matchAll(/method: '([A-Z]+)'/g)].every((m) => m[1] === 'GET'), true);
  assert.doesNotMatch(ui, /innerHTML|outerHTML|insertAdjacentHTML|document\.write|DOMParser|\stitle=|setAttribute\('title'|\.title\s*=[^=]/, 'what Commons says is never put in the page as HTML, and nothing has a title attribute');
  assert.match(ui, /e\.textContent = text/, 'the control: it is put there as text');
  assert.doesNotMatch(ui + page, /https?:\/\//, 'no address of any site is written in the page\'s modules: Commons\' are the engine\'s to know');
  assert.match(engine, /https:\/\/commons\.wikimedia\.org/, 'the control: that search finds one where there is one');
  assert.doesNotMatch(engine + ui, /Special:FilePath\/|Special:Redirect/, 'the redirecting address is never built');
  assert.match(page, /import\('\.\/commons-ui\.js'\)/); assert.doesNotMatch(page, /(^|\n)import[^;\n]*from '\.\/commons-ui\.js'/, 'not a static import');
  assert.doesNotMatch(ui + engine, new RegExp(TOOL_NAME), 'the tool\'s name is spelt in one place');
  assert.match(W.commons.note, /nothing is ever written or uploaded there/); assert.match(W.commons.note, /The image itself is fetched only if you then choose to use it/);
});
