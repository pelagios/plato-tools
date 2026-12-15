// The control points as a PLATO dataset and as Linked Places Format (src/engine/georef/dataset.js). Every absence
// asserted here has a presence beside it in the same test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { res } from './engine.js';
import { explainSchema } from '../src/engine/pipeline.js';
import { STAND_IN_BASE, isStandIn, rewriteStandIn } from '../src/engine/agora/address.js';
import { fromMercator } from '../src/engine/georef/index.js';
import { TOOL_NAME, assess, fitPoints } from '../src/engine/georef/author.js';
import { DataError } from '../src/engine/input.js';
import { pixelLocator, parsePixelLocator, imageSourceId, controlPointDataset, datasetProblems, datasetLpf, dropWords, PUBLIC_DOMAIN_MARK } from '../src/engine/georef/dataset.js';

const W = 6000, H = 4000, TH = (20 * Math.PI) / 180, S = 10, OX = -20000, OY = 6700000;
const truth = (x, y) => fromMercator([OX + S * (Math.cos(TH) * x + Math.sin(TH) * y), OY + S * (Math.sin(TH) * x - Math.cos(TH) * y)]);
const SHA = 'ab'.repeat(32);
const WHG = 'https://w3id.org/whg/id/place:gn:2647042', WHG2 = 'https://w3id.org/whg/id/place:gn:2634723', WHG3 = 'https://w3id.org/whg/id/place:gn:2643743';
// Five points: one clicked and unnamed; one named at the gazetteer's position; one proposed; one clicked with a
// gazetteer record as its identity only; one clicked with a label and no record.
const POINTS = [
  { pixel: [1234.5, 678.9], geo: truth(1234.5, 678.9), origin: 'clicked' },
  { pixel: [5000, 400], geo: truth(5003, 398), origin: 'named', label: 'Hartford', name: 'Hertford', id: WHG, source: 'WHG' },
  { pixel: [4800.25, 3600], geo: truth(4797, 3604), origin: 'proposed', label: 'Ware', name: 'Ware', id: WHG2, source: 'WHG' },
  { pixel: [600, 3500], geo: truth(600, 3500), origin: 'clicked', label: 'London', id: WHG3, source: 'WHG' },
  { pixel: [3000, 2000], geo: truth(3000, 2000), origin: 'clicked', label: 'S. Albans' },
];
const IMAGE = { name: 'sheet 12.png', sha256: SHA, width: W, height: H };
const WHEN = '2026-12-15T10:00:00.000Z';
const make = async (over = {}) => controlPointDataset(POINTS, { image: IMAGE, licence: { licence: 'CC BY 4.0', attribution: 'The Library' }, fit: await assess(POINTS, { width: W, height: H, fit: 'helmert' }), when: WHEN, version: '9.9.9', ...over });

test('the locator is one fixed form, the whole pixel a point falls in, and reads back; anything else is not read', () => {
  assert.equal(pixelLocator([1234.5, 678.9], IMAGE), 'xywh=pixel:1234,678,1,1');
  assert.deepEqual(parsePixelLocator('xywh=pixel:1234,678,1,1'), { x: 1234, y: 678 });
  for (const px of [[0, 0], [0.99, 3999.5], [5999.999, 0.5], [17, 4]]) {
    const back = parsePixelLocator(pixelLocator(px, IMAGE));
    assert.deepEqual(back, { x: Math.floor(px[0]), y: Math.floor(px[1]) }, px.join());
    assert.equal(pixelLocator([back.x, back.y], IMAGE), pixelLocator(px, IMAGE), 'the locator of what was read back is the same locator');
  }
  // A point on the right or bottom edge is given the last pixel, which exists; without a size it is not moved.
  assert.equal(pixelLocator([6000, 4000], IMAGE), 'xywh=pixel:5999,3999,1,1');
  assert.equal(pixelLocator([6000, 4000]), 'xywh=pixel:6000,4000,1,1');
  for (const bad of ['xywh=pixel:1,2,3,4', 'xywh=1,2,0,0', 'xywh=pixel:1.5,2,1,1', 'xywh=percent:1,2,0,0', 'xywh=pixel:01,2,1,1', ' xywh=pixel:1,2,1,1', 'pixel 1, 2', '', null, 12]) assert.equal(parsePixelLocator(bad), null, String(bad));
  assert.deepEqual(parsePixelLocator('xywh=pixel:1,2,1,1'), { x: 1, y: 2 }, 'the control: one that is of the form is read');
  assert.throws(() => pixelLocator([-1, 5], IMAGE), /needs a pixel position/);
  assert.throws(() => pixelLocator([NaN, 5], IMAGE), /needs a pixel position/);
  // Written in one place: no other source file of the tool spells the form.
  for (const f of ['src/georef/app.js', 'src/engine/georef/author.js', 'src/engine/georef/name-route.js', 'src/engine/georef/propose.js']) assert.doesNotMatch(readFileSync(f, 'utf8'), /xywh=pixel/, f);
  assert.match(readFileSync('src/engine/georef/dataset.js', 'utf8'), /`xywh=pixel:\$\{/, 'the control: the search finds it where it is written');
});

test('five control points make a place-centric PLATO dataset that the repository\'s own validators accept; one made invalid is refused in words', async () => {
  const doc = await make();
  assert.deepEqual(datasetProblems(doc, res.validators, explainSchema), []);
  assert.equal(doc.profile, 'place-centric'); assert.equal(doc.gazetteer.status, 'draft');
  assert.equal(doc.spatialEntities.length, 5);
  assert.ok(doc.gazetteer.description.includes(TOOL_NAME));
  // Each place: one attestation, a point in WGS84, the image cited as the evidence at the point's whole pixel.
  for (const [i, e] of doc.spatialEntities.entries()) {
    const a = e.attestations[0], p = POINTS[i], g = a.geometries[0], c = a.citations[0];
    assert.equal(e.attestations.length, 1);
    assert.deepEqual(g.geojson, { type: 'Point', coordinates: p.geo }); assert.deepEqual(g.reprPoint, p.geo);
    assert.equal(g.role, 'https://w3id.org/plato#RepresentativePoint');
    assert.equal(c.citationFunction, 'http://purl.org/spar/cito/citesAsEvidence');
    assert.equal(c.source['@id'], `urn:sha256:${SHA}`); assert.equal(c.source.title, 'sheet 12.png'); assert.equal(c.source.authorityType, 'source');
    assert.deepEqual(parsePixelLocator(c.locator), { x: Math.floor(p.pixel[0]), y: Math.floor(p.pixel[1]) });
    assert.equal(a.created, WHEN);
    assert.ok(a.notes.includes(`pixel ${p.pixel[0]}, ${p.pixel[1]}, measured from the top left corner of an image 6000 by 4000 pixels`), a.notes);
    assert.ok(a.notes.includes(`(origin: ${p.origin})`), a.notes);
    assert.match(a.notes, /The fit is Helmert through 5 control points, worked in Web Mercator \(EPSG:3857\)\. This point misses the fit by \d+(\.\d)? m\. Left out, the other points place it \d+(\.\d)? m from here\./);
    assert.ok(a.notes.includes('WGS84 longitude and latitude'));
    assert.ok(a.notes.includes(`(${TOOL_NAME} 9.9.9)`));
  }
  // The exact sub-pixel position is in the notes and NOT in the locator (which has it whole).
  const first = doc.spatialEntities[0].attestations[0];
  assert.ok(first.notes.includes('1234.5, 678.9')); assert.ok(!first.citations[0].locator.includes('.'));
  // Refused, in words, when it would not be valid: a place with no label, a geometry with a key PLATO does not have, a header with none.
  const noLabel = structuredClone(doc); delete noLabel.spatialEntities[2].label;
  const extra = structuredClone(doc); extra.spatialEntities[0].attestations[0].geometries[0].pixel = [1, 2];
  const noTitle = structuredClone(doc); delete noTitle.gazetteer.title;
  for (const [bad, where] of [[noLabel, /^control point 3: /], [extra, /^control point 1: /], [noTitle, /^its description: /]]) {
    const why = datasetProblems(bad, res.validators, explainSchema);
    assert.equal(why.length, 1, JSON.stringify(why)); assert.match(why[0], where);
  }
  assert.match(datasetProblems({ ...doc, spatialEntities: [] }, res.validators, explainSchema).join(' '), /it has no places/);
  assert.match(datasetProblems(doc, null).join(' '), /cannot be checked/, 'with no rules at hand nothing is called valid');
  assert.throws(() => controlPointDataset([], { image: IMAGE }), /no control points/);
  assert.throws(() => controlPointDataset(POINTS, { image: { ...IMAGE, sha256: 'nope' } }), /fingerprint/);
});

test('a point with a gazetteer record links it, and one without does not; the name as the map writes it is the attested name', async () => {
  const doc = await make(), [plain, named, proposed, identity, labelled] = doc.spatialEntities;
  // Named: the WHG record is the place's identity, and the gazetteer is cited for the position, by that record.
  assert.deepEqual(named.identityRelations.map((r) => [r.object, r.identityType]), [[WHG, 'exactMatch']]);
  assert.match(named.identityRelations[0].basis, /World Historical Gazetteer/);
  assert.deepEqual(named.attestations[0].citations.map((c) => [c.source.title, c.locator, c.citationFunction.split('/').pop()]),
    [['sheet 12.png', 'xywh=pixel:5000,400,1,1', 'citesAsEvidence'], ['World Historical Gazetteer', WHG, 'citesAsDataSource']]);
  assert.equal(named.label, 'Hertford'); assert.deepEqual(named.attestations[0].names, [{ toponym: 'Hartford' }]);
  assert.ok(named.attestations[0].notes.includes(`representative point for the record ${WHG}, which was chosen by name (origin: named)`));
  assert.ok(proposed.attestations[0].notes.includes('this record moved up by that fit (origin: proposed)'));
  assert.equal(proposed.identityRelations[0].object, WHG2);
  // Identity only: linked, but the position is the click, so the gazetteer is not cited for it.
  assert.equal(identity.identityRelations[0].object, WHG3);
  assert.equal(identity.attestations[0].citations.length, 1);
  assert.ok(identity.attestations[0].notes.includes(`was marked on the world map by the person placing the image (origin: clicked); the gazetteer record ${WHG3} was chosen by name as its identity only, and the gazetteer’s own position for it was not used.`), identity.attestations[0].notes);
  // The record HAS a position in the gazetteer (it was not used): the note does not say it gave none.
  assert.equal(JSON.stringify(doc).includes('gave no position'), false);
  assert.ok(JSON.stringify(doc).includes('position for it was not used'), 'the control: what it says instead is found by that search');
  // Unnamed, and labelled without a record: no link, no name it was not given, and no gazetteer cited.
  for (const e of [plain, labelled]) { assert.equal('identityRelations' in e, false); assert.equal(e.attestations[0].citations.length, 1); assert.equal(JSON.stringify(e).includes('w3id.org/whg'), false); }
  assert.equal('names' in plain.attestations[0], false); assert.equal(plain.label, 'Control point 1');
  assert.deepEqual(labelled.attestations[0].names, [{ toponym: 'S. Albans' }]);
  assert.ok(JSON.stringify(named).includes('w3id.org/whg'), 'the control: the search finds a link where there is one');
  // An identifier that is not a web address (a file read from elsewhere) is not made a link; the schema would refuse it.
  const odd = controlPointDataset([{ ...POINTS[1], id: 'gn:2647042' }, POINTS[0]], { image: IMAGE, when: WHEN });
  assert.equal('identityRelations' in odd.spatialEntities[0], false);
  assert.deepEqual(datasetProblems(odd, res.validators, explainSchema), []);
  assert.ok(odd.spatialEntities[0].attestations[0].notes.includes('No fit had been made'), 'with no fit the notes say so');
  assert.equal(odd.spatialEntities[0].attestations[0].notes.includes('misses the fit'), false);
});

test('the places are addressed as Chora addresses a traced place, under the stand-in base, each its own; a base given is used', async () => {
  const doc = await make();
  const ids = doc.spatialEntities.map((e) => e['@id']);
  assert.deepEqual(ids, ['control-point-1', 'hertford', 'ware', 'london', 's-albans'].map((k) => `${STAND_IN_BASE}place/${k}`));
  assert.equal(doc.gazetteer.uriSpace, STAND_IN_BASE); assert.equal(doc.gazetteer['@id'], STAND_IN_BASE);
  assert.ok(ids.every(isStandIn));
  // Two points of one name are two places.
  const twice = controlPointDataset([POINTS[4], { ...POINTS[4], pixel: [10, 10] }], { image: IMAGE, when: WHEN });
  assert.deepEqual(twice.spatialEntities.map((e) => e['@id'].split('/').pop()), ['s-albans', 's-albans-2']);
  // At publishing the stand-in is rewritten to the real base (agora/address.js): nothing of it is left, and it is still valid.
  const real = rewriteStandIn(doc, 'https://example.net/sheet12/');
  assert.equal(JSON.stringify(real).includes('temporary.invalid'), false);
  assert.ok(JSON.stringify(doc).includes('temporary.invalid'), 'the control: it was there to rewrite');
  assert.deepEqual(datasetProblems(real, res.validators, explainSchema), []);
  const own = await make({ base: 'https://example.net/sheet12' });
  assert.equal(own.spatialEntities[1]['@id'], 'https://example.net/sheet12/place/hertford');
  assert.throws(() => controlPointDataset(POINTS, { image: IMAGE, base: 'sheet12' }), /not a web address/);
});

test('the image\'s licence: an address is written as the licence, public domain as the Public Domain Mark, words kept as words; a contributor only when one is known', async () => {
  const src = (doc) => doc.spatialEntities[0].attestations[0].citations[0].source;
  const words = await make();
  assert.equal('licence' in src(words), false);
  assert.equal(src(words).citation, 'Licence as stated by the person who placed the image: CC BY 4.0. Credit: The Library.');
  const url = await make({ licence: { licence: 'https://creativecommons.org/licenses/by/4.0/' } });
  assert.equal(src(url).licence, 'https://creativecommons.org/licenses/by/4.0/');
  const pd = await make({ licence: { licence: 'Public domain' } });
  assert.equal(src(pd).licence, PUBLIC_DOMAIN_MARK); assert.equal(src(pd).citation, 'Licence as stated by the person who placed the image: Public domain.');
  const none = await make({ licence: null });
  assert.equal('licence' in src(none), false); assert.equal('citation' in src(none), false);
  for (const d of [words, url, pd, none]) assert.deepEqual(datasetProblems(d, res.validators, explainSchema), []);
  assert.equal(imageSourceId(SHA), `urn:sha256:${SHA}`);
  // The contributor.
  assert.equal('contributor' in words.spatialEntities[0].attestations[0], false);
  const by = await make({ contributor: { name: ' A. Tester ', orcid: 'https://orcid.org/0000-0002-1825-0097' } });
  assert.deepEqual(by.spatialEntities[0].attestations[0].contributor, { name: 'A. Tester', orcid: 'https://orcid.org/0000-0002-1825-0097' });
  assert.deepEqual(datasetProblems(by, res.validators, explainSchema), []);
});

test('as Linked Places Format: the same points, the gazetteer links and the pixel locator are kept; what is left out is reported by the writer itself', async () => {
  const doc = await make(), { collection, drops } = datasetLpf(doc);
  assert.equal(collection.type, 'FeatureCollection'); assert.equal(collection.features.length, 5);
  assert.equal(collection.title, doc.gazetteer.title);
  for (const [i, f] of collection.features.entries()) {
    assert.equal(f['@id'], doc.spatialEntities[i]['@id']); assert.equal(f.properties.title, doc.spatialEntities[i].label);
    assert.deepEqual(f.geometry.coordinates, POINTS[i].geo); assert.equal(f.geometry.type, 'Point');
    // The locator survives in the citation's label, and reads back from it.
    const cit = f.geometry.citations[0];
    assert.equal(cit['@id'], `urn:sha256:${SHA}`);
    assert.deepEqual(parsePixelLocator(cit.label.slice('sheet 12.png, '.length)), { x: Math.floor(POINTS[i].pixel[0]), y: Math.floor(POINTS[i].pixel[1]) });
  }
  assert.deepEqual(collection.features.map((f) => (f.links || []).map((l) => `${l.type} ${l.identifier}`)), [[], [`exactMatch ${WHG}`], [`exactMatch ${WHG2}`], [`exactMatch ${WHG3}`], []]);
  assert.deepEqual(collection.features.map((f) => (f.names || []).map((n) => n.toponym)), [[], ['Hartford'], ['Ware'], ['London'], ['S. Albans']]);
  // What it drops: the notes (so the exact pixel, the fit, the misses and the origin), among others; each is said.
  const text = JSON.stringify(collection);
  assert.equal(text.includes('1234.5'), false); assert.equal(text.includes('origin:'), false); assert.equal(text.includes('misses the fit'), false);
  assert.ok(JSON.stringify(doc).includes('1234.5') && JSON.stringify(doc).includes('origin:'), 'the control: the PLATO dataset has them');
  const kinds = drops.map((d) => (d.what ? `${d.kind} ${d.what}` : d.kind)).sort();
  assert.deepEqual(kinds, ['bundled-attestation', 'citation-function', 'dropped attestation.created', 'dropped attestation.notes', 'dropped gazetteer.uriSpace', 'dropped geometry.spatialPrecision',
    'dropped source.authorityType', 'dropped source.citation', 'geometry-role', 'identity-certainty-or-basis', 'lpf-fclasses-missing']);
  const words = dropWords(drops);
  assert.equal(words.length, drops.length); assert.ok(words.every((w) => typeof w === 'string' && w.length > 20 && !/^[a-z-]+$/.test(w)), words.join(' | '));
});

test('a point typed in or read from a file is said to be entered, with or without a gazetteer record, and is never said to have been clicked or marked on the world map', async () => {
  const pts = [{ ...POINTS[0], origin: 'entered' }, { ...POINTS[3], origin: 'entered' }, POINTS[4], { pixel: [4000, 1000], geo: truth(4000, 1000) }];
  const doc = controlPointDataset(pts, { image: IMAGE, when: WHEN });
  const notes = doc.spatialEntities.map((e) => e.attestations[0].notes);
  assert.ok(notes[0].includes('Its position in the world was given as numbers, typed in or read from a file of control points, by the person placing the image; how those numbers were first found is not recorded (origin: entered).'), notes[0]);
  assert.ok(notes[1].includes(`(origin: entered). The gazetteer record ${WHG3} is given as its identity.`), notes[1]);
  assert.ok(notes[3].includes('(origin: entered)'), 'a point that does not say how it was made is not said to have been clicked');
  for (const n of [notes[0], notes[1], notes[3]]) assert.doesNotMatch(n, /clicked|marked on the world map/);
  assert.match(notes[2], /was marked on the world map by the person placing the image \(origin: clicked\)/, 'the control: a point that was clicked says so');
  assert.equal(doc.spatialEntities[1].identityRelations[0].object, WHG3);
  assert.equal(doc.spatialEntities[1].attestations[0].citations.length, 1, 'the gazetteer is not cited for a position it did not give');
  assert.deepEqual(datasetProblems(doc, res.validators, explainSchema), []);
});

test('a fit of other points is refused: a dataset never gives each point the miss of a fit made before a point was moved', async () => {
  const fit = await assess(POINTS, { width: W, height: H, fit: 'helmert' });
  const moved = POINTS.map((p, i) => (i === 4 ? { ...p, pixel: [p.pixel[0] + 25, p.pixel[1]] } : p));
  assert.throws(() => controlPointDataset(moved, { image: IMAGE, fit, when: WHEN }), (e) => e instanceof DataError && /not the fit of these control points/.test(e.message));
  // The same count of points and of misses was all that was asked before: a fit with no account of its points is refused too.
  assert.throws(() => controlPointDataset(moved, { image: IMAGE, fit: { fit: 'helmert', metres: fit.metres, loo: fit.loo }, when: WHEN }), /not the fit of these control points/);
  // The controls: the points' own fit is written, and no fit at all is said as that.
  const own = controlPointDataset(moved, { image: IMAGE, fit: await fitPoints(moved, { width: W, height: H }), when: WHEN });
  assert.match(own.spatialEntities[4].attestations[0].notes, /This point misses the fit by \d+(\.\d)? m\./);
  assert.match(controlPointDataset(moved, { image: IMAGE, when: WHEN }).spatialEntities[4].attestations[0].notes, /No fit had been made when this was saved/);
});
