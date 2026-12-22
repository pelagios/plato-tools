// Georeferenced Recogito regions (Hermes, pelagios/plato-tools#5): a Recogito export given with the
// IIIF Georeference Annotations of its maps (src/formats/regions.js, AnnotationReader.place). The
// constructed export and the constructed overlapping page are described in
// test/fixtures/annotations/README.md and test/fixtures/georef/README.md. Every kind is shown
// reported where it applies AND not reported where it does not (the control), and every placed
// point is compared with what src/engine/georef/ gives for the same pixels, not with numbers alone.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, rmSync, readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import Ajv2020 from 'ajv/dist/2020.js';
import { addPlatoFormats, strictFormatLogger } from '../src/lib/formats.js';
import { annotationsToDocument, annotationsToDocumentPlaced, ANNOTATION_KINDS } from '../src/formats/annotations.js';
import { NO_ROLE_NOTE, SYMBOL_NOTE, UNEXPECTED, unexpectedRegionErrors, placeRegions, withinControlPoints } from '../src/formats/regions.js';
import { readGeoreference, toWorld, georefNote, georefCitation, georefAnnotationCitation, LABEL_ANCHOR } from '../src/engine/georef/index.js';
import { detect, readable, GEOREF_REASON, MANIFEST_REASON } from '../src/engine/input.js';
import { LOSS_TEXT } from '../src/engine/report.js';
import { go, file, textFile, outText } from './engine.js';

const A = 'test/fixtures/annotations/', G = 'test/fixtures/georef/';
const REGIONS = A + 'recogito-studio-regions-constructed.json';
const ITEMS = JSON.parse(readFileSync(REGIONS, 'utf8'));
const json = (p) => JSON.parse(readFileSync(p, 'utf8'));
const ROCQUE = G + 'bpl-rocque-annotation.json', ROCQUE_M = G + 'bpl-rocque-manifest.json';
const LOC = G + 'loc-chesapeake-annotationpage.json', LOC_OVERLAP = G + 'loc-chesapeake-overlapping-constructed.json';
const CANVAS = 'https://ark.digitalcommonwealth.org/ark:/50959/ks65px29g/canvas/8623qf00m';
const id = (n) => `3b7e2f10-6c4d-4e5a-9f8b-${String(n).padStart(12, '0')}`;
const item = (n) => ITEMS.find((a) => a.id === id(n));

const load = (f) => JSON.parse(readFileSync(`public/plato/${f}`, 'utf8'));
const ajv = addPlatoFormats(new Ajv2020({ strict: false, allErrors: true, logger: strictFormatLogger }));
ajv.addSchema(load('plato.schema.json'), 'https://w3id.org/plato/schemas/plato.schema.json');
ajv.addSchema(load('attestation-centric.schema.json'));
ajv.addSchema(load('place-centric.schema.json'));
const REPRESENTATIVE = 'https://w3id.org/plato#RepresentativePoint';
const AC = 'https://w3id.org/plato/schemas/attestation-centric.schema.json', PC = 'https://w3id.org/plato/schemas/place-centric.schema.json';
const valid = (schema, doc) => { const v = ajv.getSchema(schema); return v(doc) ? null : v.errors.slice(0, 3); };

/**
 * The export placed through the files given ({ georefs, manifests }: paths or Files):
 * { doc, reported: [[kind, example]], of(kind), attestation(n) }.
 */
async function placed({ georefs = [], manifests = [] }, items = ITEMS) {
  const reported = [];
  const f = (x) => (typeof x === 'string' ? file(x) : x);
  const doc = await annotationsToDocumentPlaced(items, 'regions.json', (k, e) => reported.push([k, e]), { georefs: georefs.map(f), manifests: manifests.map(f) });
  const of = (kind) => reported.filter(([k]) => k === kind).map(([, e]) => e);
  const attestation = (n) => doc.attestations.find((a) => a.notes?.includes(`urn:uuid:${id(n)}`));
  return { doc, reported, of, attestation };
}
const unplaced = () => {
  const reported = [];
  const doc = annotationsToDocument(ITEMS, 'regions.json', (k, e) => reported.push([k, e]));
  return { doc, reported, of: (kind) => reported.filter(([k]) => k === kind).map(([, e]) => e), attestation: (n) => doc.attestations.find((a) => a.notes?.includes(`urn:uuid:${id(n)}`)) };
};
const rocque = () => readGeoreference(json(ROCQUE), { manifest: json(ROCQUE_M) });
// A fault in the tools costs a region its point, not the run (annotation-region-unplaced, "an
// unexpected error"), so that a run never ends on one; but no test here may meet one unless it
// means to, and the one that does takes its error back off the list.
after(() => assert.deepEqual(unexpectedRegionErrors.map((e) => String(e && e.stack || e)), [], 'no test met a fault in the tools by accident'));
const exampleFor = (examples, n) => examples.filter((e) => e.startsWith(id(n)));

// ---- independent arithmetic -------------------------------------------------------------------------
/** Great-circle distance (haversine, mean Earth radius 6371.0088 km), written here, not imported. */
function km([a, b], [c, d]) {
  const rad = (x) => (x * Math.PI) / 180;
  const s = Math.sin(rad(d - b) / 2) ** 2 + Math.cos(rad(b)) * Math.cos(rad(d)) * Math.sin(rad(c - a) / 2) ** 2;
  return 2 * 6371.0088 * Math.atan2(Math.sqrt(s), Math.sqrt(1 - s));
}
/** A polygon's area centroid by a fan of triangles from its first vertex. */
function fanCentroid(points) {
  let area = 0, x = 0, y = 0;
  const [p0] = points;
  for (let i = 1; i + 1 < points.length; i++) {
    const [p1, p2] = [points[i], points[i + 1]];
    const t = ((p1[0] - p0[0]) * (p2[1] - p0[1]) - (p2[0] - p0[0]) * (p1[1] - p0[1])) / 2;
    area += t; x += (t * (p0[0] + p1[0] + p2[0])) / 3; y += (t * (p0[1] + p1[1] + p2[1])) / 3;
  }
  return [x / area, y / area];
}
const outlineVertices = (g) => (g.type === 'LineString' ? g.coordinates : g.type === 'Polygon' ? g.coordinates.flat(1) : g.coordinates.flat(2));
/**
 * What the reader must have written for a region with this centre, outline and role: the point is
 * toWorld of the centre; the radius the farthest outline vertex plus the control-point misfit (none
 * for a thin plate spline), rounded up to 0.01 km; the note and citations georef's own.
 */
async function expected(g, centre, outline, role, bbox, transformation, precision) {
  const { geojson: point, record } = await toWorld(g, { type: 'Point', coordinates: centre }, { space: 'image', role, transformation });
  const { geojson: shape } = await toWorld(g, outline, { space: 'image', transformation });
  const far = Math.max(...outlineVertices(shape).map((v) => km(point.coordinates, v))) + (record.controlPointMisfitKm ?? 0);
  return {
    geometry: { geojson: point, ...(role ? { role } : {}), ...(precision ? { spatialPrecision: precision } : {}), precisionKm: [Math.ceil(far * 100 - 1e-9) / 100] },
    far,
    record,
    note: georefNote(record, { misfit: true }),
    citations: [georefCitation(record, { region: bbox }), georefAnnotationCitation(record)],
  };
}

// ---- the fixture ------------------------------------------------------------------------------------
test('the constructed export is in the shape Recogito Studio writes image annotations (key order, target, bodies)', () => {
  assert.equal(ITEMS.length, 16);
  for (const a of ITEMS) {
    assert.deepEqual(Object.keys(a), ['id', 'target', 'motivation', '@context', 'type', 'created', 'creator', 'modified', 'body'], a.id);
    assert.equal(a.modified, a.created, 'a target never edited: updated_at is created_at');
    assert.deepEqual(Object.keys(a.target), ['source', 'type', 'selector'], a.id);
    assert.deepEqual(Object.keys(a.creator), ['id', 'name', 'avatar']);
    for (const b of a.body) assert.deepEqual(Object.keys(b).slice(0, 3), ['created', 'creator', 'purpose']);
  }
  // Checked against what Studio's own exporter wrote for the same regions (the generated fixture,
  // read below): the same annotation keys and the same geotags ({ id, properties: { title,
  // description }, geometry }, no type "Feature"), annotation by annotation.
  const generated = json(A + 'recogito-studio-regions-generated.json');
  for (const [i, a] of ITEMS.entries()) {
    const g = generated[i];
    assert.deepEqual([a.id, Object.keys(a), a.modified], [g.id, Object.keys(g), g.modified], a.id);
    assert.deepEqual(a.body.find((b) => b.purpose === 'geotagging'), g.body.find((b) => b.purpose === 'geotagging'), a.id);
  }
  // Annotorious writes an unrotated rectangle as a media fragment and a rotated one as SVG.
  assert.equal(item(1).target.selector.value, 'xywh=pixel:5120,5600,230,72');
  assert.match(item(3).target.selector.value, /^<svg><rect x="6932" y="5370" width="280" height="40" transform="rotate\(-11\.4591559026164\d* 7072 5390\)" \/><\/svg>$/);
});

// ---- detection ---------------------------------------------------------------------------------------
test('detect(): one export with georeferences and manifests is one input, in any order; the export alone has none', async () => {
  const group = await detect([file(ROCQUE), file(REGIONS), file(ROCQUE_M), file(LOC)]);
  assert.equal(group.format, 'w3c-annotations');
  assert.equal(group.shape, 'array');
  assert.equal(readable(group), true);
  assert.deepEqual(group.files.map((f) => f.name), ['recogito-studio-regions-constructed.json']);
  assert.deepEqual(group.georefs.map((f) => f.name), ['bpl-rocque-annotation.json', 'loc-chesapeake-annotationpage.json']);
  assert.deepEqual(group.manifests.map((f) => f.name), ['bpl-rocque-manifest.json']);
  const alone = await detect([file(REGIONS)]);
  assert.equal(alone.format, 'w3c-annotations');
  assert.equal('georefs' in alone || 'manifests' in alone, false, 'control: one file gives what it always gave');
});
test('detect(): two exports, a georeference or manifest alone, and an export with another kind of file are refused with a reason', async () => {
  const two = await detect([file(REGIONS), file(A + 'recogito-studio-constructed.json'), file(ROCQUE)]);
  assert.equal(two.format, null);
  assert.match(two.reason, /2 of the files chosen are annotation exports/);
  const lone = await detect([file(ROCQUE)]);
  assert.deepEqual([lone.format, lone.reason, readable(lone)], ['georef', GEOREF_REASON, false]);
  const manifest = await detect([file(ROCQUE_M)]);
  assert.deepEqual([manifest.format, manifest.reason, readable(manifest)], ['manifest', MANIFEST_REASON, false]);
  const noExport = await detect([file(ROCQUE), file(ROCQUE_M)]);
  assert.equal(noExport.format, null);
  assert.match(noExport.reason, /No Recogito export was chosen/);
  const other = await detect([file(REGIONS), file(ROCQUE), file('test/fixtures/lpf-readme-example.json')]);
  assert.equal(other.format, null);
  assert.match(other.reason, /lpf-readme-example\.json is neither/);
  // Control: the same export with only georeferences is accepted.
  assert.equal((await detect([file(REGIONS), file(ROCQUE)])).format, 'w3c-annotations');
});

// ---- no georeferences: exactly as before ---------------------------------------------------------------
// Digests of what the Recogito fixtures converted to, and what they reported, computed by digests()
// below on hermes-landing 5adecc1, before georeferenced regions existed (the same run twice gave the
// same digests). Only a change meant to alter how the Recogito reader reads these fixtures may
// change them. The five Recogito v1 fixtures' were recomputed on merging georeferenced regions into
// hermes-next, whose canonical addresses (hermes-addresses 1) rewrite their http Pleiades and
// GeoNames addresses, with a note: their output then was byte for byte hermes-next 774ef7c's.
// The N-Triples digests (the last of each) were recomputed in December 2026, when a place with no label
// stopped being given its address as one in RDF: those lines, and the warning's words, are all that changed.
const BEFORE = {
  'recogito-studio-constructed.json': ['e3d9a40ad81071be149abb6b17d5ef1f90b9ed38cdbcb9251da9f59f05b69c99', '0280424f635de0d76c00623313d72801b1585f943b465c80f835540dcfeb33de', '2a8275d88d0a87ff44b8d107d456edfe34feaddc017e89bc6d925fc04e995499', 'be83e1f0a5a048763f3b7ee7ddeb8abc239b1df436ca101d8aacb97d94f30751'],
  'recogito-v1-constructed.jsonld': ['4a065503df771827a58ed8727d544ed7b629471039b9a4aa6d79176b60edbc63', 'a6b2a9e3c7d6b7a4badfb429206687bbacadcdd4691f8fe99fd238e9d5d285dc', '86a4081614f49664cf6b657ede4eb18b74a96d60553294bbf09e05658c6d7b26', 'f3c5c79ef229604529289f302d4b48e0fab6aa475d556458bd0c06366ccceb38'],
  'recogito-v1-islandia-map.jsonld': ['37776d5d7838d564a632ae93d4dbc12349a523098b28fdaf11f60dda05ae0cc6', '7a1c3f2b4a8721e28dd238712621f3ed1b7832a7ec290612eae0efe109d63112', '1a26ec14b31f7ec59b616026799f7507cdcab916f2a529897a656447a57f94f3', 'ad19f7f4726fd1e80d213729ce298bc6e87365959aedf9441fecb136343f0502'],
  'recogito-v1-linked-traces-readme.json': ['ddd46e2d56025127646ff3047d1d5dd19d984c22567f41d10ffd6169759942b0', 'e355e2bbcae0c5a5edb791691a52c63b1b84543c8988d032ddb71c36186ae8a3', 'd6490bc9f902ad4334d7adee6c14acead472f3c4233891e7d71b62bf3deb3434', 'a2722362db35e4c909468f5b7efdc1aacd3d19b7d6cf7d587d9642651afb8a06'],
  'recogito-v1-paulinus-csv.jsonld': ['c0fd9d3f88964288b76483b833663eeb9fc2a0602149e257e32486068acfdd42', 'deb0d0567fde6f684154b34dcae7139d9d755c17c57f51d8d54a6edd1c1c95e5', '3a41495e123fbe440aade9488c85ad868d32b18aeed2b217cec6d310f9c18b06', '667471111581708a40626ea9dd4de2bbd87c61d223966bb0189a134edd31d9a9'],
  'recogito-v1-pliny-text.jsonld': ['a4977e0358225a482f9353c6d372552914d0c1ace1f322de9b667aafd1984526', '9fadcdf8b20e8083885ae48b9e963a6ef47cdefa707221c33abe7b9502b8a952', 'a03412da8ce74787beae891bbe0c7c7b29d546ffa0583652eeade186f0f444de', '6c918ea837158361a67ed1d0fa3eb6a20f7647399961a7cce0c74aefa715cd70'],
};
const sha = (s) => createHash('sha256').update(s).digest('hex');
async function digests(f) {
  const reported = [];
  const doc = annotationsToDocument(json(A + f), f, (k, e) => reported.push([k, e]));
  const out = [sha(JSON.stringify({ doc, reported }))];
  for (const [t, ext] of [['plato-json', '.json'], ['plato-jsonl', '.jsonl'], ['ntriples', '.nt']]) {
    const r = await go([file(A + f)], 'convert', t);
    out.push(sha(outText(r.e, f.replace(/\.[^.]+$/, '') + ext) + '\n--report--\n' + JSON.stringify(r.report)));
  }
  return out;
}
test('without georeferences, the existing Recogito fixtures convert and report byte for byte as before', async () => {
  // The two regions fixtures came with or after georeferenced regions, so have no digest from before.
  const existing = readdirSync(A).filter((f) => /\.json(ld)?$/.test(f) && !['recogito-studio-regions-constructed.json', 'recogito-studio-regions-generated.json'].includes(f)).sort();
  assert.deepEqual(existing, Object.keys(BEFORE).sort(), 'every existing fixture is covered');
  for (const [f, want] of Object.entries(BEFORE)) assert.deepEqual(await digests(f), want, f);
  // Control: the comparison can fail (one fixture's digests are not another's).
  assert.notDeepEqual(await digests('recogito-v1-pliny-text.jsonld'), BEFORE['recogito-v1-islandia-map.jsonld']);
});
test('without georeferences the regions stay locators in words, and each SVG shape is reported as before', () => {
  const u = unplaced();
  assert.equal(u.doc.attestations.filter((a) => a.geometries).length, 0);
  assert.equal(u.of('annotation-selector').length, 4, 'the polygon, the rotated rectangle, the ellipse and the curve');
  assert.equal(u.reported.filter(([k]) => k.startsWith('annotation-region') || k.startsWith('annotation-georef')).length, 0);
  assert.equal(u.attestation(1).citations[0].locator, 'region at x 5120, y 5600, 230 by 72 pixels');
});
test('without georeferences Allmaps is never loaded; with them it is, once (in a process of its own)', () => {
  const script = `
    const { go, file } = await import(${JSON.stringify(new URL('./engine.js', import.meta.url).href)});
    const { allmapsImportCount } = await import(${JSON.stringify(new URL('../src/engine/georef/index.js', import.meta.url).href)});
    const before = allmapsImportCount();
    const a = await go([file(${JSON.stringify(REGIONS)})], 'convert', 'plato-json');
    const without = allmapsImportCount();
    const b = await go([file(${JSON.stringify(REGIONS)}), file(${JSON.stringify(ROCQUE)})], 'convert', 'plato-json');
    console.log(JSON.stringify({ before, without, with: allmapsImportCount(), attestations: [a.report.counts.attestations, b.report.counts.attestations] }));`;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', script], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const counts = JSON.parse(r.stdout.trim().split('\n').pop());
  assert.deepEqual(counts.attestations, [16, 16], 'both runs converted the export');
  assert.equal(counts.before, 0);
  assert.equal(counts.without, 0, 'no georeferences: nothing of Allmaps loaded');
  assert.equal(counts.with, 1, 'control: the counter moves when a georeference is used');
  // Nor is the georeference module itself (regions.js, and src/engine/georef/ through it) in the
  // reader's static imports, so the built page's worker does not carry it.
  const reader = readFileSync('src/formats/annotations.js', 'utf8');
  assert.doesNotMatch(reader, /(^|\n)\s*import\b[^;]*?from\s*['"](\.\/regions\.js|\.\.\/engine\/georef\/)/);
  assert.match(reader, /await import\('\.\/regions\.js'\)/, 'control: the dynamic import is there');
  assert.match("import { a } from './regions.js';", /(^|\n)\s*import\b[^;]*?from\s*['"](\.\/regions\.js|\.\.\/engine\/georef\/)/, 'control: the pattern finds a static import');
});

// ---- placed: the Rocque/Dury map, with its manifest -----------------------------------------------------
let main;
const MAIN = () => (main ??= placed({ georefs: [ROCQUE], manifests: [ROCQUE_M] }));
const rotated = (x, y, w, h, rot) => {
  const cx = x + w / 2, cy = y + h / 2, c = Math.cos(rot), s = Math.sin(rot);
  return [[x, y], [x + w, y], [x + w, y + h], [x, y + h]].map(([px, py]) => [cx + (px - cx) * c - (py - cy) * s, cy + (px - cx) * s + (py - cy) * c]);
};
const bboxOf = (pts) => { const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]); return [Math.min(...xs), Math.min(...ys), Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)]; };
const ring = (pts) => ({ type: 'Polygon', coordinates: [[...pts, pts[0]]] });
const ONTARIO = [[5524, 5352], [5906, 5350], [5908, 5410], [5522, 5414]];
const GEORGES = rotated(6932, 5370, 280, 40, -0.2);
// Each placed region: its centre worked out here, its outline, its role, and its pixel bbox. (St
// Georges Bank, 3, and the "45" in the border, 8, lie beyond the control points, and are not placed:
// see annotation-region-beyond-control-points, where the rotated rectangle is placed moved inside.)
const CASES = {
  1: { what: 'the rectangle round LAKE ERIE, with a transcription', centre: [5120 + 115, 5600 + 36], outline: { xywh: '5120,5600,230,72' }, role: LABEL_ANCHOR, bbox: [5120, 5600, 230, 72] },
  2: { what: 'the polygon round LAKE ONTARIO, with a quote', centre: fanCentroid(ONTARIO), outline: ring(ONTARIO), role: LABEL_ANCHOR, bbox: bboxOf(ONTARIO) },
  4: { what: 'the ellipse round LAKE HURON', centre: [5040, 5170], outline: { svg: item(4).target.selector.value }, role: LABEL_ANCHOR, bbox: [4850, 5138, 380, 64] },
  5: { what: 'Montreal, with no transcription', centre: [6140 + 70, 5074 + 16], outline: { xywh: '6140,5074,140,32' }, role: undefined, bbox: [6140, 5074, 140, 32] },
  6: { what: 'the Worcester symbol, tagged "symbol" (a representative point, approximate)', centre: [6358 + 7.5, 5510 + 7.5], outline: { xywh: '6358,5510,15,15' }, role: REPRESENTATIVE, precision: ['approximate'], note: SYMBOL_NOTE, bbox: [6358, 5510, 15, 15] },
  9: { what: 'Boston, on the full-size picture', centre: [6278 + 60, 5480 + 15], outline: { xywh: '6278,5480,120,30' }, role: LABEL_ANCHOR, bbox: [6278, 5480, 120, 30] },
  16: { what: 'Albany, tagged "Label"', centre: [6096 + 55, 5482 + 14], outline: { xywh: '6096,5482,110,28' }, role: LABEL_ANCHOR, bbox: [6096, 5482, 110, 28] },
};
const NOTE = (c) => c.note ?? (c.role ? undefined : NO_ROLE_NOTE);
for (const [n, c] of Object.entries(CASES)) {
  test(`placed: ${c.what}: the point is toWorld of its centre, the radius holds its outline, the citations and note are georef's own`, async () => {
    const { attestation } = await MAIN();
    const g = await rocque();
    const want = await expected(g, c.centre, c.outline, c.role, c.bbox, undefined, c.precision);
    const att = attestation(Number(n));
    assert.deepEqual(att.geometries, [want.geometry]);
    // The radius holds the whole outline, and is no more than 0.01 km beyond it.
    const radius = att.geometries[0].precisionKm[0];
    assert.ok(radius >= want.far && radius - want.far < 0.01 + 1e-9, `${radius} for ${want.far}`);
    assert.ok(want.far > 0.5, 'the outline is not a point');
    // The image's citation (as it is without georeferences) gives way to the map's, then the
    // georeference's: one evidence citation.
    const image = unplaced().attestation(Number(n)).citations;
    assert.equal(image.length, 1);
    assert.deepEqual(att.citations, want.citations);
    assert.equal(att.citations[0].citationFunction, 'http://purl.org/spar/cito/citesAsEvidence');
    assert.equal(att.citations[1].citationFunction, 'http://purl.org/spar/cito/usesMethodIn');
    assert.ok(!att.citations.some((x) => x.source['@id'] === image[0].source['@id']), 'the image is not cited as well');
    const notes = att.notes.split('\n');
    assert.ok(notes.includes(want.note), att.notes);
    assert.match(want.note, /retrieval date not recorded\./);
    assert.ok(want.note.endsWith('The georeference passes through its control points exactly, so its error elsewhere is not estimated.'), 'a thin plate spline: no misfit, and the note says so');
    assert.equal(want.record.controlPointMisfitKm, null);
    assert.equal(want.note.includes('The position is where the map writes the name'), c.role === LABEL_ANCHOR, 'the label-anchor sentence exactly when the role is LabelAnchor');
    for (const x of [NO_ROLE_NOTE, SYMBOL_NOTE]) assert.equal(notes.includes(x), NOTE(c) === x, x);
    // The region in words would say nothing the map's locator does not (this canvas is the image's
    // size, and the box is not padded), so it is not in the notes; see the half-size canvas below.
    assert.ok(!notes.some((l) => l.startsWith('Drawn on the map')), att.notes);
    assert.equal(valid(AC, { profile: 'attestation-centric', gazetteer: { title: 't' }, attestations: [att] }), null);
  });
}
test('placed: a region whose place is given by an address the rules rewrite is about the canonical address, with both the address note and the georeference\'s', async () => {
  // Item 1 (LAKE ERIE) with its geotag's address in a form hermes-addresses rewrites.
  const items = structuredClone(ITEMS);
  const one = items.find((a) => a.id === id(1));
  one.body[0].value.id = 'http://pleiades.stoa.org/places/423025';
  const { attestation, of } = await placed({ georefs: [ROCQUE], manifests: [ROCQUE_M] }, items);
  const att = attestation(1);
  assert.equal(att.about, 'https://pleiades.stoa.org/places/423025');
  const notes = att.notes.split('\n');
  assert.ok(notes.includes('Place address given as http://pleiades.stoa.org/places/423025 (rule pleiades-https, hermes-addresses 1)'), att.notes);
  // Placed as before: the point, the map and the georeference cited, and the georeference's note.
  const { attestation: as } = await MAIN();
  assert.deepEqual(att.geometries, as(1).geometries);
  assert.deepEqual(att.citations, as(1).citations);
  for (const l of as(1).notes.split('\n')) assert.ok(notes.includes(l), l);
  assert.ok(of('annotation-region-shape').some((e) => e.startsWith(id(1))));
  // Control: the unmodified export is about Wikidata, with no address note.
  assert.equal(as(1).about, 'http://www.wikidata.org/entity/Q5492');
  assert.ok(!as(1).notes.includes('Place address given as'));
});
test('placed through a polynomial georeference: the radius adds its control-point misfit (136.80 km on the Rocque map), and the note says so', async () => {
  // The Rocque annotation, declaring a first-order polynomial instead of its thin plate spline.
  const annotation = json(ROCQUE);
  annotation.body.transformation = { type: 'polynomial', options: { order: 1 } };
  const poly = textFile(JSON.stringify(annotation), 'rocque-polynomial.json');
  const r = await placed({ georefs: [poly], manifests: [ROCQUE_M] }, [item(1)]);
  const [att] = r.doc.attestations;
  // Independently: the real annotation, with the transformation chosen through toWorld's option.
  const want = await expected(await rocque(), CASES[1].centre, CASES[1].outline, LABEL_ANCHOR, CASES[1].bbox, 'polynomial');
  assert.equal(want.record.controlPointMisfitKm, 136.8);
  assert.deepEqual(att.geometries[0].geojson, want.geometry.geojson);
  assert.deepEqual(att.geometries[0].precisionKm, want.geometry.precisionKm);
  const tps = (await MAIN()).attestation(1).geometries[0].precisionKm[0];
  assert.ok(att.geometries[0].precisionKm[0] > 136.8 && att.geometries[0].precisionKm[0] > tps, 'control: more than the misfit alone, and than the spline gives');
  const note = att.notes.split('\n').find((l) => l.startsWith('Georeferenced through'));
  assert.match(note, /\(polynomial order 1, 22 control points\)/);
  assert.match(note, /The georeference misses its own control points by 136\.80 km on average \(root mean square; at most \d+\.\d\d km\)/);
});
test('a canvas half the image\'s size: the region is cited on the canvas, scaled, and its exact pixels go to the notes; an SVG shape\'s words do not', async () => {
  const manifest = json(ROCQUE_M);
  const canvas = manifest.sequences[0].canvases[0];
  assert.deepEqual([canvas.width, canvas.height], [11436, 6268]);
  Object.assign(canvas, { width: 5718, height: 3134 });
  const r = await placed({ georefs: [ROCQUE], manifests: [textFile(JSON.stringify(manifest), 'half.json')] }, [item(1), item(2)]);
  const [erie, ontario] = r.doc.attestations;
  assert.equal(erie.citations[0].locator, `${CANVAS}#xywh=2560,2800,115,36`);
  assert.ok(erie.notes.split('\n').includes('Drawn on the map: region at x 5120, y 5600, 230 by 72 pixels.'), erie.notes);
  assert.ok(!ontario.notes.includes('Drawn on the map'), 'the polygon\'s words, "a shape drawn on the image", add nothing');
  // The point does not depend on the canvas: it is placed in image pixels.
  assert.deepEqual(erie.geometries, (await MAIN()).attestation(1).geometries);
});
test('placed: the points differ from each other and lie where the map is (a control on the comparison above)', async () => {
  const { doc } = await MAIN();
  const points = doc.attestations.filter((a) => a.geometries).map((a) => a.geometries[0].geojson.coordinates);
  assert.equal(points.length, Object.keys(CASES).length);
  assert.equal(new Set(points.map((p) => p.join())).size, points.length);
  // Every one: the "45" in the border, far from every control point, which the georeference put at
  // about -127.8, 57.4, is no longer placed.
  for (const n of Object.keys(CASES)) {
    const [lon, lat] = (await MAIN()).attestation(Number(n)).geometries[0].geojson.coordinates;
    assert.ok(lon > -90 && lon < -60 && lat > 40 && lat < 47, `${n}: ${lon}, ${lat}`);
  }
  // Lake Erie's label is placed within 100 km of the lake's middle (-81.2, 42.2), Lake Ontario's of its (-77.9, 43.7).
  assert.ok(km((await MAIN()).attestation(1).geometries[0].geojson.coordinates, [-81.2, 42.2]) < 100);
  assert.ok(km((await MAIN()).attestation(2).geometries[0].geojson.coordinates, [-77.9, 43.7]) < 100);
});
test('placed: the whole document, and the PLATO JSON converted from it, are valid; the points survive the conversion', async () => {
  const { doc } = await MAIN();
  assert.equal(valid(AC, doc), null);
  const r = await go([file(REGIONS), file(ROCQUE), file(ROCQUE_M)], 'convert', 'plato-json');
  assert.equal(r.report.errors, 0, JSON.stringify(r.report.items.filter((i) => i.severity === 'error')));
  const pc = JSON.parse(outText(r.e, 'recogito-studio-regions-constructed.json'));
  assert.equal(valid(PC, pc), null);
  const geoms = pc.spatialEntities.flatMap((p) => p.attestations.flatMap((a) => a.geometries || []));
  assert.equal(geoms.length, Object.keys(CASES).length);
  assert.equal(geoms.filter((x) => x.role === LABEL_ANCHOR).length, 5);
  assert.equal(geoms.filter((x) => x.role !== undefined && x.role !== LABEL_ANCHOR).length, 1);
  const symbol = pc.spatialEntities.find((p) => p['@id'] === 'http://www.wikidata.org/entity/Q49179').attestations.find((a) => a.geometries);
  assert.deepEqual(symbol.geometries, (await MAIN()).attestation(6).geometries, 'the symbol, with its role and spatialPrecision, survives the conversion');
  assert.equal(symbol.geometries[0].role, REPRESENTATIVE);
  assert.deepEqual(symbol.geometries[0].spatialPrecision, ['approximate']);
  const erie = pc.spatialEntities.find((p) => p['@id'] === 'http://www.wikidata.org/entity/Q5492').attestations.find((a) => a.geometries);
  assert.deepEqual(erie.geometries, (await MAIN()).attestation(1).geometries);
  // Control: the same export alone gives no geometry at all.
  const alone = await go([file(REGIONS)], 'convert', 'plato-json');
  const pc0 = JSON.parse(outText(alone.e, 'recogito-studio-regions-constructed.json'));
  assert.equal(pc0.spatialEntities.flatMap((p) => p.attestations.flatMap((a) => a.geometries || [])).length, 0);
  assert.equal(pc0.spatialEntities.length, pc.spatialEntities.length);
});

// ---- each kind, with its control -----------------------------------------------------------------------
test('every region kind has words, and a severity the report knows', () => {
  const kinds = Object.keys(ANNOTATION_KINDS).filter((k) => /^annotation-(region|georef|manifest)-/.test(k));
  assert.equal(kinds.length, 16);
  for (const k of kinds) { assert.ok(LOSS_TEXT[k], k); assert.ok(['loss', 'warning', 'error'].includes(ANNOTATION_KINDS[k]), k); }
});
test('annotation-region-shape: once for each placed region, and for nothing else', async () => {
  const { of } = await MAIN();
  const shapes = of('annotation-region-shape');
  assert.deepEqual(shapes.map((e) => e.slice(0, 36)).sort(), Object.keys(CASES).map((n) => id(n)).sort());
  assert.equal(ANNOTATION_KINDS['annotation-region-shape'], 'loss');
});
test('annotation-region-no-label-evidence: the region with no transcription, quote or "label" tag; not the symbol, nor the others', async () => {
  const { of, attestation } = await MAIN();
  assert.deepEqual(of('annotation-region-no-label-evidence'), [id(5)]);
  assert.equal('role' in attestation(5).geometries[0], false);
  assert.equal('spatialPrecision' in attestation(5).geometries[0], false, 'control: an untagged region with no evidence has no precision qualifier either');
  assert.equal(attestation(6).geometries[0].role, REPRESENTATIVE, 'the symbol is a representative point');
  assert.equal(attestation(1).geometries[0].role, LABEL_ANCHOR, 'control: a transcription makes a label');
  assert.equal(attestation(2).geometries[0].role, LABEL_ANCHOR, 'control: a quote makes a label');
  assert.equal(attestation(16).geometries[0].role, LABEL_ANCHOR, 'control: a tag "Label" makes a label');
});
test('the symbol note, pinned', () => {
  assert.equal(SYMBOL_NOTE, "The position is the centre of the region drawn round the map's symbol, not the symbol itself.");
});
test('the tag conventions: "label" (any case, free or from a vocabulary) makes a label; "symbol" makes a representative point, approximate, even beside a transcription', async () => {
  const six = item(6), five = item(5);
  const words = { created: six.created, creator: six.body[0].creator, purpose: 'transcribing', value: 'Worcester' };
  const vocabTag = (label) => ({ ...six.body[1], value: { label, id: `http://example.org/vocab/${label.replace(/ /g, '-')}` }, format: 'application/json' });
  const cases = [
    // Label evidence and a tag "symbol" together: the symbol wins (the precedence in roleOf).
    [{ ...six, body: [six.body[0], vocabTag('Map symbols'), words] }, REPRESENTATIVE, SYMBOL_NOTE],
    [{ ...six, body: [six.body[0], { ...six.body[1], value: ' SYMBOL ' }] }, REPRESENTATIVE, SYMBOL_NOTE],
    [{ ...five, body: [five.body[0], { ...six.body[1], value: 'symbol' }, { ...six.body[1], value: 'label' }] }, REPRESENTATIVE, SYMBOL_NOTE],
    [{ ...six, body: [six.body[0], words] }, LABEL_ANCHOR, null],
    [{ ...six, body: [six.body[0], { ...six.body[1], value: 'Symbolic' }] }, null, NO_ROLE_NOTE],
    [{ ...five, body: [five.body[0], { ...six.body[1], value: ' LABEL ' }] }, LABEL_ANCHOR, null],
    [{ ...five, body: [five.body[0], vocabTag('Map labels')] }, LABEL_ANCHOR, null],
    [{ ...five, body: [five.body[0], { ...six.body[1], value: 'labelled' }] }, null, NO_ROLE_NOTE],
  ];
  for (const [i, [a, role, note]] of cases.entries()) {
    const r = await placed({ georefs: [ROCQUE], manifests: [ROCQUE_M] }, [a]);
    const [att] = r.doc.attestations;
    assert.equal(att.geometries?.[0].role ?? null, role, `case ${i}`);
    assert.deepEqual(att.geometries?.[0].spatialPrecision ?? null, role === REPRESENTATIVE ? ['approximate'] : null, `case ${i}: spatialPrecision`);
    assert.equal(r.of('annotation-region-no-label-evidence').length > 0, role === null, `case ${i}: the no-label warning`);
    assert.equal(valid(AC, { profile: 'attestation-centric', gazetteer: { title: 't' }, attestations: [att] }), null, `case ${i}: schema`);
    for (const x of [NO_ROLE_NOTE, SYMBOL_NOTE]) assert.equal(att.notes.split('\n').includes(x), note === x, `case ${i}: ${x}`);
  }
});
test('annotation-region-outside-map: a centre outside the mask, wholly or partly; no geometry for either', async () => {
  const { of, attestation } = await MAIN();
  const out = of('annotation-region-outside-map');
  assert.equal(out.length, 2);
  assert.match(exampleFor(out, 7)[0], /has its centre outside the map .*56425c69f9cd4f1b, and lies wholly outside$/);
  assert.match(exampleFor(out, 15)[0], /has its centre outside the map .*, though part of it is inside$/);
  assert.equal(attestation(7).geometries, undefined);
  assert.equal(attestation(15).geometries, undefined);
  assert.equal(exampleFor(out, 8).length, 0, 'control: a region reaching outside with its centre inside is not reported as outside the map');
});
test('annotation-region-crosses-map-edge: a box whose centre is inside the mask and the control points, but which reaches beyond the mask, placed; not a region wholly inside', async () => {
  // The Rocque annotation with its mask's right edge moved in to x 6000, through the control points'
  // hull, and a box across that edge, its centre (5980, 5020) inside both.
  const annotation = json(ROCQUE);
  annotation.target.selector.value = annotation.target.selector.value.replace('10776,6112 10752,976', '6000,6112 6000,976');
  const cut = textFile(JSON.stringify(annotation), 'rocque-cut.json');
  const box = { ...item(1), target: { ...item(1).target, selector: { ...item(1).target.selector, value: 'xywh=pixel:5880,5000,200,40' } } };
  const r = await placed({ georefs: [cut], manifests: [ROCQUE_M] }, [box, item(2)]);
  const x = r.of('annotation-region-crosses-map-edge');
  assert.equal(x.length, 1);
  assert.match(x[0], new RegExp(`^${id(1)}: the rectangle xywh=pixel:5880,5000,200,40 on .* reaches beyond the map .*56425c69f9cd4f1b$`));
  assert.ok(r.attestation(1).geometries, 'it is placed');
  assert.equal(ANNOTATION_KINDS['annotation-region-crosses-map-edge'], 'warning');
  assert.equal(exampleFor(x, 2).length, 0, 'control: Lake Ontario is wholly inside the cut mask');
  // Control: the same box with the real mask is wholly inside, and not reported.
  assert.deepEqual((await placed({ georefs: [ROCQUE], manifests: [ROCQUE_M] }, [box])).of('annotation-region-crosses-map-edge'), []);
  // The loose box round the "45", reaching beyond the mask, is not placed at all, so not reported.
  assert.equal(exampleFor((await MAIN()).of('annotation-region-crosses-map-edge'), 8).length, 0);
});
test('annotation-region-beyond-control-points: the "45" in the border and St Georges Bank, centres inside the mask but beyond the control points; no geometry', async () => {
  const { of, attestation } = await MAIN();
  const b = of('annotation-region-beyond-control-points');
  assert.deepEqual(b.map((e) => e.slice(0, 36)), [id(3), id(8)]);
  assert.match(exampleFor(b, 8)[0], new RegExp(`^${id(8)}: the rectangle xywh=pixel:188,2190,192,60 on .* has its centre beyond the control points of the map .*56425c69f9cd4f1b$`));
  assert.match(exampleFor(b, 3)[0], new RegExp(`^${id(3)}: an SVG shape on .* has its centre beyond the control points of the map .*56425c69f9cd4f1b$`));
  for (const n of [3, 8]) {
    assert.equal(attestation(n).geometries, undefined, n);
    assert.deepEqual(attestation(n).citations, unplaced().attestation(n).citations, `${n}: the image's citation stays`);
  }
  assert.equal(exampleFor(b, 1).length, 0, 'control: Lake Erie, inside the control points, is not reported');
  assert.ok(attestation(1).geometries, 'and is placed');
  assert.equal(ANNOTATION_KINDS['annotation-region-beyond-control-points'], 'loss');
  assert.match(LOSS_TEXT['annotation-region-beyond-control-points'], /^A region lies beyond the map's control points, where the georeference can only guess, so no position in the world is given for it\./);
  // Why: the thin plate spline would put the "45" (centre 284, 2220) far off the map, near -127.8, 57.4.
  const [lon, lat] = (await toWorld(await rocque(), { type: 'Point', coordinates: [284, 2220] }, { space: 'image' })).geojson.coordinates;
  assert.ok(Math.abs(lon + 127.8) < 0.1 && Math.abs(lat - 57.4) < 0.1, `${lon}, ${lat}`);
});
test('annotation-region-beyond-control-points: near the hull\'s edge, inside or within 1% of its diagonal, placed; farther out, not', async () => {
  // The Rocque control points' hull has the edge (7274, 5023)-(6351, 5690), its box 3269 by 1515
  // pixels, so the tolerance is 1% of hypot(3269, 1515), 36.03 pixels. Points off the edge's middle:
  const [a, b] = [[7274, 5023], [6351, 5690]];
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const out = [(b[1] - a[1]) / len, -(b[0] - a[0]) / len]; // the outward normal (the hull is up and left of it)
  const at = (t) => [Math.round((a[0] + b[0]) / 2 + t * out[0]), Math.round((a[1] + b[1]) / 2 + t * out[1])];
  const beyond = ([x, y]) => (x - a[0]) * out[0] + (y - a[1]) * out[1]; // signed distance outwards, written here
  assert.ok(Math.abs(0.01 * Math.hypot(7274 - 4005, 5811 - 4296) - 36.03) < 0.01);
  const g = await rocque();
  // Inside, 10 pixels from the edge: St Georges Bank's rotated rectangle, moved there, is placed at
  // toWorld of its centre.
  const [cx, cy] = at(-10);
  assert.ok(beyond([cx, cy]) < 0 && beyond([cx, cy]) > -11);
  const svg = item(3).target.selector.value.replace(/x="6932" y="5370"/, `x="${cx - 140}" y="${cy - 20}"`).replace(' 7072 5390)', ` ${cx} ${cy})`);
  const moved = { ...item(3), target: { ...item(3).target, selector: { ...item(3).target.selector, value: svg } } };
  const inside = await placed({ georefs: [ROCQUE], manifests: [ROCQUE_M] }, [moved]);
  assert.deepEqual(inside.of('annotation-region-beyond-control-points'), []);
  const pts = rotated(cx - 140, cy - 20, 280, 40, -0.2);
  const want = await expected(g, [cx, cy], ring(pts), LABEL_ANCHOR, bboxOf(pts));
  assert.deepEqual(inside.attestation(3).geometries[0].geojson, want.geometry.geojson);
  // Outside by 25 pixels, within the tolerance: placed. By 60: not.
  const box = ([x, y]) => ({ ...item(1), target: { ...item(1).target, selector: { ...item(1).target.selector, value: `xywh=pixel:${x - 10},${y - 10},20,20` } } });
  const near = at(25), far = at(60);
  assert.ok(beyond(near) > 24 && beyond(near) < 26 && beyond(far) > 59 && beyond(far) < 61);
  const r = await placed({ georefs: [ROCQUE], manifests: [ROCQUE_M] }, [box(near)]);
  assert.deepEqual(r.of('annotation-region-beyond-control-points'), []);
  assert.deepEqual(r.attestation(1).geometries[0].geojson, (await toWorld(g, { type: 'Point', coordinates: near }, { space: 'image', role: LABEL_ANCHOR })).geojson);
  const f = await placed({ georefs: [ROCQUE], manifests: [ROCQUE_M] }, [box(far)]);
  assert.equal(f.of('annotation-region-beyond-control-points').length, 1);
  assert.equal(f.attestation(1).geometries, undefined);
});
test('a two-point Helmert (or straight) georeference, a similarity, places a region inside its mask though off the segment its points span; a two-point polynomial is refused when read', async () => {
  // The Rocque annotation cut to two control points, (4658, 4466) and (6153, 5811).
  const two = (type) => {
    const annotation = json(ROCQUE);
    annotation.body.features = [annotation.body.features[0], annotation.body.features[12]];
    annotation.body.transformation = { type };
    return annotation;
  };
  for (const type of ['helmert', 'straight']) {
    const annotation = two(type);
    const g = await readGeoreference(annotation, { manifest: json(ROCQUE_M) });
    assert.equal(withinControlPoints(g, CASES[1].centre), false, 'Lake Erie is off the segment the two points span: the hull rule would refuse it');
    const r = await placed({ georefs: [textFile(JSON.stringify(annotation), `rocque-${type}.json`)], manifests: [ROCQUE_M] }, [item(1), item(7)]);
    assert.deepEqual(r.of('annotation-region-beyond-control-points'), [], type);
    const want = await expected(g, CASES[1].centre, CASES[1].outline, LABEL_ANCHOR, CASES[1].bbox);
    assert.deepEqual(r.attestation(1).geometries, [want.geometry], type);
    assert.match(r.attestation(1).notes, new RegExp(`\\(${type === 'helmert' ? 'Helmert' : 'straight'}, 2 control points\\)`));
    // The mask still applies: the region outside it is not placed.
    assert.equal(r.of('annotation-region-outside-map').length, 1, type);
    assert.equal(r.attestation(7).geometries, undefined);
  }
  // Control: a polynomial through the same two points is refused when read, so places nothing.
  const poly = await placed({ georefs: [textFile(JSON.stringify(two('polynomial')), 'rocque-poly2.json')], manifests: [ROCQUE_M] }, [item(1)]);
  assert.match(poly.of('annotation-georef-unreadable')[0], /^rocque-poly2\.json: .*2 control points, too few for a polynomial order 1 transformation, which needs at least 3/);
  assert.equal(poly.attestation(1).geometries, undefined);
});
test('annotation-region-image-url: the picture address, with full size assumed for "max"; not for the canvas', async () => {
  const { of, attestation } = await MAIN();
  assert.deepEqual(of('annotation-region-image-url'), [`${id(9)}: https://iiif.digitalcommonwealth.org/iiif/2/commonwealth:8623qf00m/full/max/0/default.jpg (size "max": the full size was assumed)`]);
  assert.ok(attestation(9).geometries, 'it is placed');
  assert.equal(ANNOTATION_KINDS['annotation-region-image-url'], 'warning');
  // A picture at size "full" is the whole image, so nothing is assumed.
  const full = { ...item(9), target: { ...item(9).target, source: item(9).target.source.replace('/full/max/', '/full/full/') } };
  const r = await placed({ georefs: [ROCQUE] }, [full]);
  assert.deepEqual(r.of('annotation-region-image-url'), [`${id(9)}: https://iiif.digitalcommonwealth.org/iiif/2/commonwealth:8623qf00m/full/full/0/default.jpg`]);
});
test('annotation-region-no-georef: a cropped picture (saying why), the second sheet, and a map whose georeference was not given', async () => {
  const { of, attestation } = await MAIN();
  const none = of('annotation-region-no-georef');
  assert.equal(none.length, 3);
  assert.match(exampleFor(none, 10)[0], /is a cropped picture of the image https:\/\/iiif\.digitalcommonwealth\.org\/iiif\/2\/commonwealth:8623qf00m/);
  assert.match(exampleFor(none, 12)[0], /canvas\/qr46xn78z, which no georeference given is for/);
  assert.match(exampleFor(none, 14)[0], /ct008615, which no georeference given is for/);
  for (const n of [10, 12, 14]) assert.equal(attestation(n).geometries, undefined);
});
test('annotation-region-not-iiif: a region on a Recogito v1 document; not one on a IIIF canvas', async () => {
  const { of } = await MAIN();
  assert.deepEqual(of('annotation-region-not-iiif'), [`${id(13)}: the rectangle xywh=pixel:1200,800,300,60 on https://recogito.pelagios.org/part/7d2c4e1a-0b3f-4a5e-9c8d-1e2f3a4b5c6d`]);
});
test('the report names a missing or empty source "an unnamed image", never "undefined" or nothing', async () => {
  const g = await rocque();
  const att = () => ({ citations: [{ source: { title: 't', authorityType: 'source' } }] });
  const run = async (target, ctx = {}) => {
    const reported = [];
    await placeRegions({ ...item(1), target }, [att()], { maps: [{ g, file: 'rocque.json', used: 0 }], where: id(1), label: true, ...ctx }, (k, e) => reported.push([k, e]));
    return reported;
  };
  const sel = item(1).target.selector;
  // An empty source: no georeference is for it.
  const empty = await run({ ...item(1).target, source: '' });
  assert.deepEqual(empty.filter(([k]) => k === 'annotation-region-no-georef').map(([, e]) => e), [`${id(1)}: the rectangle xywh=pixel:5120,5600,230,72 on an unnamed image, which no georeference given is for`]);
  // A Recogito v1 export, with no source.
  const v1 = await run({ type: 'SpecificResource', selector: sel }, { v1: true });
  assert.deepEqual(v1.filter(([k]) => k === 'annotation-region-not-iiif').map(([, e]) => e), [`${id(1)}: the rectangle xywh=pixel:5120,5600,230,72 on an unnamed image`]);
  for (const [, e] of [...empty, ...v1]) assert.ok(!/on (undefined|,)/.test(String(e)), e);
  // Control: a source that is named is written as itself.
  const other = await run({ ...item(1).target, source: 'https://example.org/canvas/x' });
  assert.deepEqual(other.filter(([k]) => k === 'annotation-region-no-georef').map(([, e]) => e), [`${id(1)}: the rectangle xywh=pixel:5120,5600,230,72 on https://example.org/canvas/x, which no georeference given is for`]);
});
test('annotation-region-unplaced: a curved outline, with the reason; the run goes on', async () => {
  const { of, attestation } = await MAIN();
  const u = of('annotation-region-unplaced');
  assert.equal(u.length, 1);
  assert.match(u[0], new RegExp(`^${id(11)}: an SVG shape on .*: The SVG path uses the command "C"`));
  assert.equal(attestation(11).geometries, undefined);
  assert.ok(attestation(12), 'annotations after it were read');
});
test('a straight horizontal or vertical line (Studio\'s path tool, or <line>) is placed, cited by a box 1 pixel across; a diagonal line, the control, by its own box', async () => {
  const line = (svg) => ({ ...item(4), target: { ...item(4).target, selector: { ...item(4).target.selector, value: svg } } });
  const lineGeom = (a, b) => ({ type: 'LineString', coordinates: [a, b] });
  const cases = [
    ['horizontal path', '<svg><path d="M 6000,5000 L 6200,5000"/></svg>', [6000, 5000], [6200, 5000], [6000, 4999.5, 200, 1], `${CANVAS}#xywh=6000,4999,200,2`],
    ['vertical line', '<svg><line x1="6100" y1="4950" x2="6100" y2="5050"/></svg>', [6100, 4950], [6100, 5050], [6099.5, 4950, 1, 100], `${CANVAS}#xywh=6099,4950,2,100`],
    ['diagonal path (control)', '<svg><path d="M 6000,4950 L 6200,5050"/></svg>', [6000, 4950], [6200, 5050], [6000, 4950, 200, 100], `${CANVAS}#xywh=6000,4950,200,100`],
  ];
  const g = await rocque();
  for (const [what, svg, a, b, bbox, locator] of cases) {
    const r = await placed({ georefs: [ROCQUE], manifests: [ROCQUE_M] }, [line(svg)]);
    assert.deepEqual(r.of('annotation-region-unplaced'), [], what);
    assert.equal(r.of('annotation-region-shape').length, 1, what);
    const att = r.attestation(4);
    const want = await expected(g, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], lineGeom(a, b), LABEL_ANCHOR, bbox);
    assert.deepEqual(att.geometries, [want.geometry], what);
    assert.deepEqual(att.citations, want.citations, what);
    assert.equal(att.citations[0].locator, locator, what);
  }
});
test('a fault in the tools while placing a region costs that region its point, reported with the error, never the run', async () => {
  const g = await rocque();
  // A georeference naming no transformation the tools know cannot come from readGeoreference; here
  // it stands for any fault in them, met while placing.
  const broken = { ...g, transformation: 'no-such-transformation' };
  const reported = [];
  const att = { citations: [{ source: { '@id': CANVAS, title: 't', authorityType: 'source' } }] };
  const before = unexpectedRegionErrors.length;
  await placeRegions(item(1), [att], { maps: [{ g: broken, file: 'broken.json', used: 0 }], where: id(1), label: true }, (k, e) => reported.push([k, e]));
  const caught = unexpectedRegionErrors.splice(before);
  assert.equal(caught.length, 1, 'recorded for the tests to see');
  assert.ok(!(caught[0] instanceof Error && caught[0].constructor.name === 'DataError'));
  const u = reported.filter(([k]) => k === 'annotation-region-unplaced').map(([, e]) => e);
  assert.equal(u.length, 1);
  assert.ok(u[0].startsWith(`${id(1)}: the rectangle xywh=pixel:5120,5600,230,72 on `) && u[0].includes(`: ${UNEXPECTED} (`), u[0]);
  assert.equal(att.geometries, undefined);
  assert.equal(reported.filter(([k]) => k === 'annotation-region-shape').length, 0);
  // Control: the same region through the real georeference is placed, and records nothing.
  const ok = { citations: [...att.citations] };
  await placeRegions(item(1), [ok], { maps: [{ g, file: 'rocque.json', used: 0 }], where: id(1), label: true }, () => {});
  assert.equal(ok.geometries.length, 1);
  assert.equal(unexpectedRegionErrors.length, before);
});
test('annotation-region-ambiguous: inside both masks of the constructed page, naming both; inside one of the real page, placed', async () => {
  const both = await placed({ georefs: [LOC_OVERLAP] });
  const amb = both.of('annotation-region-ambiguous');
  assert.equal(amb.length, 1);
  assert.match(amb[0], new RegExp(`^${id(14)}: the rectangle xywh=pixel:2750,5000,100,40 on .* is inside 2 maps: `));
  assert.ok(amb[0].includes('https://example.org/constructed/loc-chesapeake-overlapping/7b478a66b60e91b3') && amb[0].includes('https://annotations.allmaps.org/maps/d1e107975cac64ec'), amb[0]);
  assert.equal(both.attestation(14).geometries, undefined);
  // Control: the real page, whose masks do not overlap, finds the same region in its second map
  // only; but its three control points enclose a small triangle, which the region is beyond.
  const real = await placed({ georefs: [LOC] });
  assert.deepEqual(real.of('annotation-region-ambiguous'), []);
  assert.match(real.of('annotation-region-beyond-control-points')[0], new RegExp(`^${id(14)}: .* beyond the control points of the map .*https://annotations\\.allmaps\\.org/maps/d1e107975cac64ec$`));
  assert.equal(real.attestation(14).geometries, undefined);
  // Moved inside that triangle, it is placed through the second map.
  const att = (await placed({ georefs: [LOC] }, [INSIDE_D1E])).attestation(14);
  assert.equal(att.geometries.length, 1);
  assert.equal('role' in att.geometries[0], false, 'no transcription: no role');
  assert.equal(att.citations[1].source['@id'], 'https://annotations.allmaps.org/maps/d1e107975cac64ec');
  // No manifest: the canvas's size is unknown, so the region is cited on the image, in image pixels.
  assert.match(att.citations[0].locator, /^https:\/\/tile\.loc\.gov\/image-services\/iiif\/service:gmd:gmd384:g3842:g3842c:ct008615#xywh=\d+,\d+,\d+,\d+$/);
  // The real page's masks really do not overlap: a region between them is in neither.
  const gap = { ...item(14), target: { ...item(14).target, selector: { ...item(14).target.selector, value: 'xywh=pixel:2450,5000,100,40' } } };
  assert.match((await placed({ georefs: [LOC] }, [gap])).of('annotation-region-outside-map')[0], /has its centre outside each of the maps .*7b478a66b60e91b3; .*d1e107975cac64ec, and lies wholly outside$/);
});
/** Region 14 moved to the middle of the control points of the Chesapeake page's second map. */
const INSIDE_D1E = { ...item(14), target: { ...item(14).target, selector: { ...item(14).target.selector, value: 'xywh=pixel:3746,5258,100,40' } } };
test('annotation-georef-unused: a map that placed nothing is named; the maps that placed something are not', async () => {
  const r = await placed({ georefs: [ROCQUE, LOC], manifests: [ROCQUE_M] }, [...ITEMS.filter((a) => a !== item(14)), INSIDE_D1E]);
  const unused = r.of('annotation-georef-unused');
  assert.equal(unused.length, 1);
  assert.match(unused[0], /https:\/\/annotations\.allmaps\.org\/maps\/7b478a66b60e91b3 \(loc-chesapeake-annotationpage\.json\)$/);
  assert.ok(r.attestation(14).geometries, 'the other map on the page placed the Chesapeake region');
  assert.ok(r.attestation(1).geometries, 'and the Rocque map its regions');
});
test('annotation-georef-duplicate: one map given twice (alone and in a page holding it) places as with one, naming both files; one map alone reports nothing', async () => {
  const page = textFile(JSON.stringify({ type: 'AnnotationPage', '@context': 'http://www.w3.org/ns/anno.jsonld', items: [json(ROCQUE)] }), 'rocque-page.json');
  const twice = await placed({ georefs: [ROCQUE, page], manifests: [ROCQUE_M] });
  const once = await MAIN();
  assert.deepEqual(twice.of('annotation-georef-duplicate'), ['https://annotations.allmaps.org/maps/56425c69f9cd4f1b is given in bpl-rocque-annotation.json and again in rocque-page.json; the first is used']);
  assert.equal(ANNOTATION_KINDS['annotation-georef-duplicate'], 'warning');
  assert.deepEqual(twice.of('annotation-region-ambiguous'), [], 'no region is ambiguous between the map and itself');
  assert.deepEqual(twice.doc.attestations, once.doc.attestations, 'placed exactly as with the map given once');
  assert.deepEqual(twice.of('annotation-georef-unused'), [], 'the copy left out is not reported as unused');
  assert.deepEqual(once.of('annotation-georef-duplicate'), [], 'control: once, no duplicate');
  // Two versions of the map: the later modified is used, whichever is given first.
  const v2 = json(ROCQUE);
  v2.body._allmaps.version = 'https://annotations.allmaps.org/maps/56425c69f9cd4f1b@ffff';
  v2.modified = '2026-01-01T00:00:00.000Z';
  for (const order of [[ROCQUE, 'v2'], ['v2', ROCQUE]]) {
    const r = await placed({ georefs: order.map((x) => (x === 'v2' ? textFile(JSON.stringify(v2), 'rocque-v2.json') : x)), manifests: [ROCQUE_M] }, [item(1)]);
    const [d] = r.of('annotation-georef-duplicate');
    assert.match(d, /is given in two versions, .*; the later modified, in rocque-v2\.json, is used$/, d);
    assert.ok(r.attestation(1).notes.includes('Annotation version https://annotations.allmaps.org/maps/56425c69f9cd4f1b@ffff, modified 2026-01-01T00:00:00.000Z.'), r.attestation(1).notes);
    assert.deepEqual(r.of('annotation-region-ambiguous'), []);
  }
});
test('annotation-georef-unreadable: a broken georeference or manifest is an error, and the run goes on with the rest', async () => {
  const r = await placed({ georefs: [textFile('{"type": "Annotation", ', 'broken.json'), textFile(JSON.stringify({ type: 'Annotation', motivation: 'painting' }), 'painting.json'), ROCQUE], manifests: [textFile('[1, 2', 'broken-manifest.json')] });
  const bad = r.of('annotation-georef-unreadable');
  assert.equal(bad.length, 3, bad.join('\n'));
  assert.match(bad.find((e) => e.startsWith('broken.json')), /^broken\.json: it is not well-formed JSON/);
  assert.match(bad.find((e) => e.startsWith('painting.json')), /^painting\.json: .*not "georeferencing"/);
  assert.match(bad.find((e) => e.startsWith('broken-manifest.json')), /^broken-manifest\.json: it is not well-formed JSON/);
  assert.equal(ANNOTATION_KINDS['annotation-georef-unreadable'], 'error');
  assert.ok(r.attestation(1).geometries, 'control: the good georeference still placed its regions');
  // With no georeference readable at all, every region is one no georeference is for.
  const none = await placed({ georefs: [textFile('nope', 'nope.json')] });
  assert.equal(none.of('annotation-region-no-georef').length, 15, 'every region but the one on a Recogito v1 document');
  assert.equal(none.of('annotation-region-not-iiif').length, 1);
});
test('annotation-manifest-unused: a manifest of another object; the map\'s own manifest is used and not named', async () => {
  const r = await placed({ georefs: [ROCQUE], manifests: [ROCQUE_M, G + 'lynn-atlas-manifest.json'] });
  assert.deepEqual(r.of('annotation-manifest-unused'), ['lynn-atlas-manifest.json']);
  assert.match(r.attestation(1).notes, /of manifest https:\/\/ark\.digitalcommonwealth\.org\/ark:\/50959\/ks65px29g\/manifest\./);
  // A manifest given without any georeference: named, and nothing is placed.
  const alone = await go([file(REGIONS), file(ROCQUE_M)], 'check');
  assert.deepEqual(alone.report.items.find((i) => i.kind === 'annotation-manifest-unused')?.examples, ['bpl-rocque-manifest.json']);
  assert.equal(alone.report.items.filter((i) => i.kind.startsWith('annotation-region')).length, 0);
});
test('annotation-manifest-matched-by-image: a manifest whose id differs (http for https) but which shows the map\'s image is used, naming both ids; the exact manifest is not reported', async () => {
  const manifest = json(ROCQUE_M);
  manifest['@id'] = manifest['@id'].replace(/^https:/, 'http:');
  const r = await placed({ georefs: [ROCQUE], manifests: [textFile(JSON.stringify(manifest), 'rocque-http.json')] });
  assert.deepEqual(r.of('annotation-manifest-matched-by-image'), ['bpl-rocque-annotation.json names the manifest https://ark.digitalcommonwealth.org/ark:/50959/ks65px29g/manifest; rocque-http.json, the manifest http://ark.digitalcommonwealth.org/ark:/50959/ks65px29g/manifest, shows its image https://iiif.digitalcommonwealth.org/iiif/2/commonwealth:8623qf00m, and is used']);
  assert.equal(ANNOTATION_KINDS['annotation-manifest-matched-by-image'], 'warning');
  assert.deepEqual(r.of('annotation-manifest-unused'), []);
  assert.match(r.attestation(1).notes, /of manifest http:\/\/ark\.digitalcommonwealth\.org\/ark:\/50959\/ks65px29g\/manifest\./);
  assert.deepEqual(r.attestation(1).geometries, (await MAIN()).attestation(1).geometries);
  // Control: the manifest whose id is the one named is paired by id, with no warning.
  assert.deepEqual((await MAIN()).of('annotation-manifest-matched-by-image'), []);
  // Control: a manifest of another object is not matched by image.
  assert.deepEqual((await placed({ georefs: [ROCQUE], manifests: [G + 'lynn-atlas-manifest.json'] }, [item(1)])).of('annotation-manifest-matched-by-image'), []);
});
test('annotation-manifest-mismatch: a manifest with the id named but not showing the map\'s image is reported once, as a warning; the map is placed without it, and the run has no errors', async () => {
  const manifest = json(ROCQUE_M);
  const canvas = manifest.sequences[0].canvases[0];
  canvas['@id'] = 'https://example.org/constructed/another-canvas';
  canvas.images[0].resource.service['@id'] = 'https://example.org/constructed/another-image';
  const wrong = textFile(JSON.stringify(manifest), 'rocque-wrong.json');
  const r = await placed({ georefs: [ROCQUE], manifests: [wrong] }, [item(1)]);
  assert.deepEqual(r.of('annotation-manifest-mismatch'), ["rocque-wrong.json, with bpl-rocque-annotation.json: the manifest given does not show this map's image (https://iiif.digitalcommonwealth.org/iiif/2/commonwealth:8623qf00m)"]);
  assert.equal(ANNOTATION_KINDS['annotation-manifest-mismatch'], 'warning');
  assert.deepEqual(r.of('annotation-georef-unreadable'), [], 'not also an error');
  assert.deepEqual(r.of('annotation-manifest-unused'), [], 'not also unused');
  assert.ok(r.attestation(1).geometries, 'placed without the manifest');
  const run = await go([file(REGIONS), file(ROCQUE), wrong], 'check');
  assert.equal(run.report.errors, 0, JSON.stringify(run.report.items.filter((i) => i.severity === 'error')));
  assert.ok(run.report.items.some((i) => i.kind === 'annotation-manifest-mismatch'));
  // Control: the right manifest is not reported.
  assert.deepEqual((await MAIN()).of('annotation-manifest-mismatch'), []);
});
test('a manifest shows the map when it has any canvas the annotation names in partOf, as readGeoreference decides: the second of two is matched; an unrelated manifest is not', async () => {
  // The annotation names two canvases: one of another manifest, then the Rocque canvas.
  const annotation = json(ROCQUE);
  const rocqueCanvas = annotation.target.source.partOf[0];
  annotation.target.source.partOf = [{ id: 'https://example.org/constructed/canvas/1', type: 'Canvas', partOf: [{ id: 'https://example.org/constructed/manifest', type: 'Manifest' }] }, rocqueCanvas];
  const two = () => textFile(JSON.stringify(annotation), 'rocque-two-canvases.json');
  // The Rocque manifest, its image service written so that only the canvas says it is the map.
  const manifest = json(ROCQUE_M);
  manifest.sequences[0].canvases[0].images[0].resource.service['@id'] = 'https://example.org/constructed/the-image-written-another-way';
  const second = textFile(JSON.stringify(manifest), 'rocque-second.json');
  const r = await placed({ georefs: [two()], manifests: [second] }, [item(1)]);
  assert.deepEqual(r.of('annotation-manifest-mismatch'), []);
  assert.deepEqual(r.of('annotation-manifest-unused'), []);
  assert.deepEqual(r.of('annotation-georef-unreadable'), []);
  assert.equal(r.of('annotation-manifest-matched-by-image').length, 1);
  assert.ok(r.attestation(1).geometries, 'placed on the canvas the manifest gives');
  // readGeoreference, given the same manifest, agrees that it shows the map.
  assert.equal((await readGeoreference(annotation, { manifest })).canvasId, CANVAS);
  // Control: an unrelated manifest is not matched; it is unused, and the region is not placed.
  const u = await placed({ georefs: [two()], manifests: [G + 'lynn-atlas-manifest.json'] }, [item(1)]);
  assert.deepEqual(u.of('annotation-manifest-matched-by-image'), []);
  assert.deepEqual(u.of('annotation-manifest-unused'), ['lynn-atlas-manifest.json']);
  assert.equal(u.attestation(1).geometries, undefined);
});
test('with georeferences, an SVG shape is reported by its region kind, never also as annotation-selector, and never dropped', async () => {
  const { of, reported } = await MAIN();
  assert.deepEqual(of('annotation-selector'), []);
  // The four SVG shapes (2, 3, 4 placed; 11 unplaced) each have a region kind.
  for (const n of [2, 3, 4, 11]) assert.ok(reported.some(([k, e]) => k.startsWith('annotation-region') && e.startsWith(id(n))), n);
  assert.equal(unplaced().of('annotation-selector').length, 4, 'control: without georeferences they are reported as before');
  // An annotation that cannot be converted (a second target with neither a source nor a selector:
  // one with a selector and no source is a position in an unnamed document, and is converted) is
  // not placed, so its shape is reported as annotation-selector, as it would be without georeferences.
  const broken = { ...item(2), target: [item(2).target, { type: 'SpecificResource' }] };
  const r = await placed({ georefs: [ROCQUE] }, [broken]);
  assert.deepEqual(r.of('annotation-selector'), ['SvgSelector: the shape drawn on the image']);
  assert.equal(r.of('annotation-malformed').length, 1);
});
test('with georeferences, an SVG shape nested in refinedBy (never placed) is reported as annotation-selector, as without them; a target\'s own shape is not', async () => {
  const nested = { ...item(1), target: { ...item(1).target, selector: { ...item(1).target.selector, refinedBy: { type: 'SvgSelector', value: '<svg><polygon points="5130,5610 5300,5610 5300,5660" /></svg>' } } } };
  const r = await placed({ georefs: [ROCQUE], manifests: [ROCQUE_M] }, [nested]);
  assert.deepEqual(r.of('annotation-selector'), ['SvgSelector: the shape drawn on the image'], 'the nested shape is not dropped silently');
  assert.ok(r.attestation(1).geometries, 'the rectangle it refines is placed');
  assert.equal(r.reported.filter(([k]) => k.startsWith('annotation-region') && k !== 'annotation-region-shape').length, 0);
  const plain = [];
  assert.equal(annotationsToDocument([nested], 'n.json', (k, e) => plain.push([k, e])).attestations.length, 1);
  assert.deepEqual(plain.filter(([k]) => k === 'annotation-selector').map(([, e]) => e), r.of('annotation-selector'), 'control: the same report without georeferences');
  // Control: a target's own SVG shape, placed, is reported by its region kind only.
  assert.deepEqual((await placed({ georefs: [ROCQUE], manifests: [ROCQUE_M] }, [item(2)])).of('annotation-selector'), []);
});
test('an annotation linking one region to two places gives both attestations the point, and reports the shape once', async () => {
  const one = item(1);
  const two = { ...one, body: [...one.body, { ...one.body[0], value: { ...one.body[0].value, id: 'http://www.wikidata.org/entity/Q1163' } }] };
  const r = await placed({ georefs: [ROCQUE], manifests: [ROCQUE_M] }, [two]);
  assert.equal(r.doc.attestations.length, 2);
  assert.deepEqual(r.doc.attestations[0].geometries, r.doc.attestations[1].geometries);
  assert.notEqual(r.doc.attestations[0].geometries, r.doc.attestations[1].geometries, 'not one object shared');
  assert.equal(r.of('annotation-region-shape').length, 1);
});

// ---- the command line ------------------------------------------------------------------------------------
const CLI = fileURLToPath(new URL('../bin/plato-tools.mjs', import.meta.url));
const cli = (...args) => { const r = spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf8' }); return { code: r.status, out: r.stdout, err: r.stderr }; };
test('--georef and --manifest: the command line writes what the engine gives for the files dropped together', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'plato-tools-regions-'));
  try {
    const r = cli('convert', '--to', 'plato-json', '--out', dir, '--georef', ROCQUE, '--manifest', ROCQUE_M, REGIONS);
    assert.equal(r.code, 0, r.out + r.err);
    assert.match(r.out, /W3C Web Annotations \(as Recogito exports them\), with 1 georeference and 1 IIIF manifest to place its regions/);
    const written = readFileSync(join(dir, 'recogito-studio-regions-constructed.json'), 'utf8');
    const engine = await go([file(REGIONS), file(ROCQUE), file(ROCQUE_M)], 'convert', 'plato-json');
    assert.equal(written, outText(engine.e, 'recogito-studio-regions-constructed.json'));
    assert.ok(written.includes(LABEL_ANCHOR));
    // Control: without the flags, the same export gives no point.
    const plain = cli('convert', '--to', 'plato-json', '--out', dir, '--overwrite', REGIONS);
    assert.equal(plain.code, 0, plain.out + plain.err);
    assert.ok(!readFileSync(join(dir, 'recogito-studio-regions-constructed.json'), 'utf8').includes(LABEL_ANCHOR));
    // Repeatable: two georeferences, as a JSON line saying which were given.
    const two = cli('check', '--json', '--georef', ROCQUE, '--georef', LOC, REGIONS);
    assert.equal(two.code, 0, two.out + two.err);
    const line = JSON.parse(two.out.split('\n')[0]);
    assert.deepEqual(line.georefs, [ROCQUE, LOC]);
    assert.ok(line.items.some((i) => i.kind === 'annotation-georef-unused'), 'the Chesapeake page\'s first map placed nothing');
    assert.ok(!line.items.some((i) => i.kind === 'annotation-region-no-georef' && i.examples.some((e) => e.startsWith(id(14)))), 'its second placed region 14');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
test('--georef given twice with the same file: the map is used once, the regions placed as with one', async () => {
  const twice = cli('check', '--json', '--georef', ROCQUE, '--georef', ROCQUE, REGIONS);
  const once = cli('check', '--json', '--georef', ROCQUE, REGIONS);
  assert.equal(twice.code, 0, twice.out + twice.err);
  const items = (r) => JSON.parse(r.out.split('\n')[0]).items;
  const dup = items(twice).find((i) => i.kind === 'annotation-georef-duplicate');
  assert.deepEqual(dup?.examples, ['https://annotations.allmaps.org/maps/56425c69f9cd4f1b is given twice, in bpl-rocque-annotation.json both times; it is used once']);
  assert.ok(!items(twice).some((i) => i.kind === 'annotation-region-ambiguous'));
  const shapes = (r) => items(r).find((i) => i.kind === 'annotation-region-shape')?.count;
  assert.equal(shapes(twice), 7);
  assert.equal(shapes(twice), shapes(once), 'as many placed as with the file given once');
  assert.ok(!items(once).some((i) => i.kind === 'annotation-georef-duplicate'), 'control: once, no duplicate');
});
test('--georef and --manifest: a usage error (exit 2) with anything but a Recogito export, with compare, for a missing file, or a manifest alone', () => {
  const lpf = cli('check', '--georef', ROCQUE, 'test/fixtures/lpf-readme-example.json');
  assert.equal(lpf.code, 2);
  assert.match(lpf.err, /--georef and --manifest are for a Recogito export \(W3C Web Annotations\), and test\/fixtures\/lpf-readme-example\.json is a Linked Places Format FeatureCollection/);
  assert.equal(cli('check', 'test/fixtures/lpf-readme-example.json').code, 0, 'control: the same file checks without the flag');
  const cmp = cli('compare', '--georef', ROCQUE, REGIONS, REGIONS);
  assert.equal(cmp.code, 2);
  assert.match(cmp.err, /are for check and convert/);
  const missing = cli('check', '--georef', 'no-such-georef.json', REGIONS);
  assert.equal(missing.code, 2);
  assert.match(missing.err, /no-such-georef\.json, given with --georef or --manifest, cannot be read: there is no such file/);
  const manifestOnly = cli('check', '--manifest', ROCQUE_M, REGIONS);
  assert.equal(manifestOnly.code, 2);
  assert.match(manifestOnly.err, /give the georeference too/);
  assert.match(cli('--help').out, /--georef FILE/);
});

// ---- the export generated by Recogito Studio's own exporter ---------------------------------------------
// test/fixtures/annotations/recogito-studio-regions-generated.json: the same 16 regions, written by
// recogito-client's annotationsToW3C (see the fixtures' README). Where it differs from the
// constructed file, it is what Studio writes.
const GENERATED = A + 'recogito-studio-regions-generated.json';
const GEN = json(GENERATED);
const gen = (n) => GEN.find((a) => a.id === id(n));
const UNNAMED = [9, 10, 13];
const UNNAMED_TITLE = 'The annotated document (the export does not name it)';
const plainRun = (items) => {
  const reported = [];
  const doc = annotationsToDocument(items, 'gen.json', (k, e) => reported.push([k, e]));
  return { doc, reported, of: (kind) => reported.filter(([k]) => k === kind).map(([, e]) => e), attestation: (n) => doc.attestations.find((a) => a.notes?.includes(`urn:uuid:${id(n)}`)) };
};
test('the generated export: Studio writes no target source for a picture or a Recogito v1 part (9, 10, 13), and a source for the canvas of a manifest', () => {
  assert.equal(GEN.length, 16);
  for (const n of UNNAMED) assert.deepEqual(Object.keys(gen(n).target), ['type', 'selector'], n);
  for (const a of GEN.filter((x) => !UNNAMED.some((n) => x.id === id(n)))) assert.deepEqual(Object.keys(a.target), ['source', 'type', 'selector'], a.id);
});
test('DEVELOPERS.md names the generated export as the authority, and links to a heading the fixtures README has', () => {
  const dev = readFileSync('DEVELOPERS.md', 'utf8');
  const readme = readFileSync(A + 'README.md', 'utf8');
  const slug = (h) => h.trim().toLowerCase().replace(/[^\w\s-]/g, '').replace(/\s+/g, '-');
  const headings = [...readme.matchAll(/^#+ (.*)$/gm)].map((m) => slug(m[1]));
  const at = dev.indexOf('recogito-studio-regions-generated.json');
  assert.ok(at > 0, 'the generated file is named');
  assert.match(dev, /the generated file is right/);
  const links = [...dev.matchAll(/\(test\/fixtures\/annotations\/README\.md#([\w-]+)\)/g)].map((m) => m[1]);
  assert.ok(links.includes('generated-by-recogito-studios-own-exporter'), JSON.stringify(links));
  for (const l of links) assert.ok(headings.includes(l), `${l} is a heading of the README`);
  // The stale sentence is gone (and the pattern does match the sentence as it was).
  assert.doesNotMatch(dev, /constructed until a real Recogito Studio export/);
  assert.match('The fixture is constructed until a real Recogito Studio export of regions', /constructed until a real Recogito Studio export/);
  // Control: a heading the README does not have is not found.
  assert.ok(!headings.includes('no-such-heading') && headings.includes('the-mapping'));
});
test('annotation-target-no-source: a target with a selector and no source is converted, cited by a source with a title and no address, with a warning; one with neither stays malformed', async () => {
  const r = plainRun(GEN);
  assert.deepEqual(r.of('annotation-malformed'), []);
  assert.equal(r.doc.attestations.length, 16, 'every annotation converted');
  assert.deepEqual(r.of('annotation-target-no-source'), UNNAMED.map(id));
  assert.equal(ANNOTATION_KINDS['annotation-target-no-source'], 'warning');
  assert.ok(LOSS_TEXT['annotation-target-no-source'].includes('Recogito Studio does not write the address of an image that is not part of a IIIF manifest'));
  assert.deepEqual(r.attestation(9).citations, [{ source: { title: UNNAMED_TITLE, authorityType: 'source' }, locator: 'region at x 6278, y 5480, 120 by 30 pixels' }]);
  assert.equal(r.attestation(13).citations[0].source['@id'], undefined, 'no address is made up');
  // Control: a target that names its document is not reported, and keeps its address.
  assert.equal(r.attestation(1).citations[0].source['@id'], CANVAS);
  // Control: a target with neither a source nor a selector says nothing, and is still malformed.
  const empty = plainRun([{ ...gen(9), target: { type: 'SpecificResource' } }]);
  assert.deepEqual([empty.of('annotation-malformed').length, empty.doc.attestations.length, empty.of('annotation-target-no-source').length], [1, 0, 0]);
  // A selector that gives no position (an empty one, or "xywh=…" as a string) is no position in
  // an unnamed document: still malformed, with no source of a title alone.
  for (const selector of [{}, 'xywh=pixel:6278,5480,120,30', []]) {
    const bad = plainRun([{ ...gen(9), target: { type: 'SpecificResource', selector } }]);
    assert.deepEqual([bad.of('annotation-malformed').length, bad.doc.attestations.length, bad.of('annotation-target-no-source').length], [1, 0, 0], JSON.stringify(selector));
  }
  // Control: the same target with a real xywh selector and no source converts, with its locator.
  const real = plainRun([{ ...gen(9), target: { type: 'SpecificResource', selector: { type: 'FragmentSelector', conformsTo: 'http://www.w3.org/TR/media-frags/', value: 'xywh=pixel:6278,5480,120,30' } } }]);
  assert.deepEqual([real.of('annotation-malformed').length, real.doc.attestations.length, real.of('annotation-target-no-source').length], [0, 1, 1]);
  assert.equal(real.attestation(9).citations[0].locator, 'region at x 6278, y 5480, 120 by 30 pixels');
  // The whole run: warnings, no errors.
  const run = await go([file(GENERATED)], 'check');
  assert.equal(run.report.errors, 0, JSON.stringify(run.report.items.filter((i) => i.severity === 'error')));
  assert.equal(run.report.items.find((i) => i.kind === 'annotation-target-no-source')?.count, 3);
});
test('annotation-region-no-georef "the image is not named": with georeferences, a region on a target with no source is reported so, and not placed; without georeferences, nothing new', async () => {
  const r = await placed({ georefs: [ROCQUE], manifests: [ROCQUE_M] }, GEN);
  const none = r.of('annotation-region-no-georef');
  assert.deepEqual(UNNAMED.map((n) => exampleFor(none, n)), [
    [`${id(9)}: the rectangle xywh=pixel:6278,5480,120,30: the image is not named`],
    [`${id(10)}: the rectangle xywh=pixel:290,150,260,40: the image is not named`],
    [`${id(13)}: the rectangle xywh=pixel:1200,800,300,60: the image is not named`],
  ]);
  for (const n of UNNAMED) assert.equal(r.attestation(n).geometries, undefined, n);
  for (const n of UNNAMED) assert.equal(r.attestation(n).citations[0].source.title, UNNAMED_TITLE, n);
  assert.deepEqual(r.of('annotation-malformed'), []);
  // Control: without georeferences, no region kind at all.
  assert.equal(plainRun(GEN).reported.filter(([k]) => k.startsWith('annotation-region')).length, 0);
  const run = await go([file(GENERATED), file(ROCQUE), file(ROCQUE_M)], 'check');
  assert.equal(run.report.errors, 0, JSON.stringify(run.report.items.filter((i) => i.severity === 'error')));
});
test('the generated export with the Rocque georeference and manifest: 6 placed (label tags LabelAnchor, the popup tags {label} read), each region reported once, no errors', async () => {
  const r = await placed({ georefs: [ROCQUE], manifests: [ROCQUE_M] }, GEN);
  const roles = Object.fromEntries(r.doc.attestations.filter((a) => a.geometries).map((a) => {
    const n = Number(/urn:uuid:3b7e2f10-6c4d-4e5a-9f8b-(\d{12})/.exec(a.notes)[1]);
    return [n, a.geometries.map((g) => [g.role ?? null, g.spatialPrecision ?? null])];
  }));
  assert.deepEqual(roles, {
    1: [[LABEL_ANCHOR, null]], 2: [[LABEL_ANCHOR, null]], 4: [[LABEL_ANCHOR, null]],
    5: [[null, null]],                                  // a comment only: no evidence of a label
    6: [[REPRESENTATIVE, ['approximate']]],             // the popup tag {"label": "symbol"}
    16: [[LABEL_ANCHOR, null]],                         // the popup tag {"label": "Label"}
  });
  // Every region reported by exactly one region kind; the counts pinned.
  const counts = Object.fromEntries(['annotation-region-shape', 'annotation-region-no-georef', 'annotation-region-beyond-control-points', 'annotation-region-outside-map', 'annotation-region-unplaced', 'annotation-region-not-iiif', 'annotation-region-ambiguous', 'annotation-region-no-label-evidence', 'annotation-region-image-url'].map((k) => [k, r.of(k).length]));
  assert.deepEqual(counts, {
    'annotation-region-shape': 6, 'annotation-region-no-georef': 5, 'annotation-region-beyond-control-points': 2, 'annotation-region-outside-map': 2,
    'annotation-region-unplaced': 1, 'annotation-region-not-iiif': 0, 'annotation-region-ambiguous': 0, 'annotation-region-no-label-evidence': 1, 'annotation-region-image-url': 0,
  });
  const byRegion = (k) => r.of(k).map((e) => Number(e.slice(24, 36))).sort((x, y) => x - y);
  assert.deepEqual(byRegion('annotation-region-no-georef'), [9, 10, 12, 13, 14]);
  assert.deepEqual(byRegion('annotation-region-beyond-control-points'), [3, 8]);
  assert.deepEqual(byRegion('annotation-region-outside-map'), [7, 15]);
  assert.deepEqual(byRegion('annotation-region-unplaced'), [11]);
  assert.deepEqual(byRegion('annotation-region-no-label-evidence'), [5]);
  // A region on a Recogito v1 part with no source (13) is not named, so not known to be Recogito v1's.
  assert.deepEqual(r.of('annotation-georef-unused'), []);
  for (const [, att] of Object.entries(r.doc.attestations)) assert.equal(valid(AC, { profile: 'attestation-centric', gazetteer: { title: 't' }, attestations: [att] }), null, att.notes);
  const run = await go([file(GENERATED), file(ROCQUE), file(ROCQUE_M)], 'convert', 'plato-json');
  assert.equal(run.report.errors, 0, JSON.stringify(run.report.items.filter((i) => i.severity === 'error')));
  assert.equal(run.report.items.find((i) => i.kind === 'annotation-region-shape')?.count, 6);
  // Control: the constructed file, which names every image, places 7 (Boston, 9, on the picture's address too).
  assert.equal((await MAIN()).of('annotation-region-shape').length, 7);
});
test('a tag whose value is the object {"label": …} (format application/json, Studio\'s region popup) reads as the free tag the string form (its annotation card) gives', async () => {
  // The two forms appear in real exports: annotations 6 and 16 have the popup's, the rest the card's.
  assert.deepEqual(gen(6).body[1], { created: gen(6).body[1].created, creator: gen(6).body[1].creator, purpose: 'tagging', value: { label: 'symbol' }, format: 'application/json' });
  assert.equal(gen(1).body[1].value, 'label');
  const r = plainRun(GEN);
  assert.match(r.attestation(6).notes, /^Tag: symbol$/m);
  assert.match(r.attestation(16).notes, /^Tag: Label$/m);
  assert.equal(r.attestation(6).types, undefined, 'a label with no concept address is not a type');
  assert.deepEqual(r.reported.filter(([k, e]) => k === 'annotation-body' || (k === 'annotation-key' && /^body\./.test(e))), [], 'neither the object nor its format is reported as lost');
  // Placed, each form gives the same role as the other.
  const asString = (n, text) => ({ ...gen(n), body: [gen(n).body[0], { ...gen(n).body[1], value: text, format: undefined }] });
  const roleOf = async (a) => (await placed({ georefs: [ROCQUE], manifests: [ROCQUE_M] }, [a])).doc.attestations[0].geometries?.[0]?.role;
  assert.equal(await roleOf(gen(6)), REPRESENTATIVE);
  assert.equal(await roleOf(asString(6, 'symbol')), REPRESENTATIVE);
  assert.equal(await roleOf(gen(16)), LABEL_ANCHOR);
  assert.equal(await roleOf(asString(16, 'Label')), LABEL_ANCHOR);
  // Control: an object whose label is empty is no tag (reported), and the region has no role.
  const empty = { ...gen(16), body: [gen(16).body[0], { ...gen(16).body[1], value: { label: '' } }] };
  const e = await placed({ georefs: [ROCQUE], manifests: [ROCQUE_M] }, [empty]);
  assert.deepEqual(e.of('annotation-body'), ['an empty tag']);
  assert.equal(e.doc.attestations[0].geometries[0].role, undefined);
  assert.deepEqual(e.of('annotation-region-no-label-evidence'), [id(16)]);
});
test('a curved path as Studio\'s path tool writes it (SvgSelector "M … C … Z") is refused as unplaced geometry with the reason, not crashed on; the same outline in straight lines is placed', async () => {
  assert.match(gen(11).target.selector.value, /^<svg><path d="M [\d ]+ C [\d ]+ C [\d ]+ L [\d ]+ C [\d ]+ Z" \/><\/svg>$/);
  const r = await placed({ georefs: [ROCQUE], manifests: [ROCQUE_M] }, [gen(11)]);
  assert.deepEqual(r.of('annotation-region-unplaced'), [`${id(11)}: an SVG shape on ${CANVAS}: The SVG path uses the command "C", which is not read: only straight lines (M, L, H, V and Z) can be transformed, not curves or arcs`]);
  assert.ok(!r.of('annotation-region-unplaced')[0].includes(UNEXPECTED), 'refused as data, not a fault in the tools');
  assert.equal(r.doc.attestations.length, 1, 'still converted');
  assert.equal(r.attestation(11).geometries, undefined);
  assert.equal(r.attestation(11).citations[0].locator, 'a shape drawn on the image');
  // Without georeferences it is a shape reported as before.
  assert.deepEqual(plainRun([gen(11)]).of('annotation-selector'), ['SvgSelector: the shape drawn on the image']);
  // Controls. Nantucket lies beyond the control points, so the same corners joined by straight
  // lines are read and refused for that, not for their shape; moved onto Lake Erie (inside them),
  // the curve is still refused for its "C", and the straight outline is placed.
  const withPath = (d) => ({ ...gen(11), target: { ...gen(11).target, selector: { type: 'SvgSelector', value: `<svg><path d="${d}" /></svg>` } } });
  const kinds = async (d) => (await placed({ georefs: [ROCQUE], manifests: [ROCQUE_M] }, [withPath(d)])).reported.filter(([k]) => k.startsWith('annotation-region')).map(([k]) => k);
  const STRAIGHT = 'M 6550 5640 L 6725 5642 L 6725 5676 L 6550 5676 Z';
  assert.deepEqual(await kinds(STRAIGHT), ['annotation-region-beyond-control-points']);
  const curve = /d="([^"]+)"/.exec(gen(11).target.selector.value)[1];
  const moved = (d) => d.replace(/(\d+) (\d+)/g, (_, x, y) => `${x - 1430} ${y - 40}`);
  assert.equal(moved(STRAIGHT), 'M 5120 5600 L 5295 5602 L 5295 5636 L 5120 5636 Z');
  assert.deepEqual(await kinds(moved(curve)), ['annotation-region-unplaced']);
  assert.deepEqual(await kinds(moved(STRAIGHT)), ['annotation-region-shape']);
});
