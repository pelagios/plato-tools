// The control points of a map image as a PLATO dataset, and that dataset as Linked Places Format. Pure.
//
//   (the points' origins are author.js's ORIGINS: clicked, entered, named, proposed)
//   import { pixelLocator, parsePixelLocator, imageSourceId, controlPointDataset, datasetProblems, datasetLpf, dropWords } from './dataset.js'
//
// Each control point is a place (a SpatialEntity) with one attestation: the name as the map writes it, the
// position in the world (WGS84), and a citation of the MAP IMAGE as the evidence (cito:citesAsEvidence, PLATO's
// pattern for a position taken from a map: ontology.ttl, plato:Geometry), whose locator says where on the
// image the point is. PLATO has no field for a pixel position (a geometry and a citation refuse other keys,
// and the vendored schema is not changed here), so the locator carries it in ONE fixed form, made and read
// by the two functions below and by nothing else; a structured field may replace it later. The locator names
// the WHOLE pixel; the exact position, the fit, the miss and the leave-one-out figure in metres, and how the
// point was made, are in the attestation's notes.
//
// The image is a local file with no address: its Source's @id is urn:sha256:<the SHA-256 of its bytes>.
// One fetched from Wikimedia Commons (commons.js) is cited the same way, by the bytes the points are on; its file,
// its page there and its version are said in the Source's citation, with the licence and the address of its text.
// The places' addresses are minted as Chora mints a traced place's (chora/seed.js, mintPlaceId: place/<the
// label as letters, digits and hyphens>) under the repository's stand-in base (agora/address.js,
// STAND_IN_BASE: temporary by its own words, never published, rewritten to the real base at publishing), so
// that nothing is asked of the user here. A gazetteer record chosen for a point is an identity relation of its place.
import { DataError } from '../input.js';
import { STAND_IN_BASE, normaliseBase } from '../agora/address.js';
import { mintPlaceId } from '../chora/seed.js';
import { roleIri } from '../chora/draw.js';
import { WHG_SERVICE } from '../krisis/lookup.js';
import { gazetteerSource } from '../krisis/identity.js';
import { recordToFeature, collectionHead } from '../../formats/lpf.js';
import { LOSS_TEXT, droppedText, FORMAT_WORDS } from '../report.js';
import { GEOREF_WORDS } from '../words.js';
import { TOOL_NAME, FIT_CHOICES, fitIsOf } from './author.js';

const W = GEOREF_WORDS.dataset;
const CITO = 'http://purl.org/spar/cito/';
const PLACE_CENTRIC = 'https://w3id.org/plato/schemas/place-centric.schema.json';
/** The licence address written for an image said to be in the public domain: Creative Commons' Public Domain Mark. */
export const PUBLIC_DOMAIN_MARK = 'https://creativecommons.org/publicdomain/mark/1.0/';
/** Linked Places Format v1.1's context, as the pipeline writes it (pipeline.js, the lpf target). */
const LPF_CONTEXT = 'https://raw.githubusercontent.com/LinkedPasts/linked-places-format/main/linkedplaces-context-v1.1.jsonld';

const finite = (v) => typeof v === 'number' && Number.isFinite(v);

/**
 * Where a control point is on its image, as a citation's locator: "xywh=pixel:X,Y,1,1", the form of a W3C
 * Media Fragment's spatial dimension, X and Y the whole pixel the point falls in (counted from 0 at the image's
 * top left corner; a point on the image's right or bottom edge is given the last pixel), one pixel wide and high (this repository's own region reader,
 * shapes.js parseXywh, refuses a region with no area, and the Media Fragments grammar was not checked for one): the pixel the point falls in. THE ONE place this form is written; parsePixelLocator reads it back.
 */
export function pixelLocator(pixel, { width, height } = {}) {
  if (!Array.isArray(pixel) || pixel.length !== 2 || !pixel.every(finite) || pixel[0] < 0 || pixel[1] < 0) throw new DataError('A control point needs a pixel position on the image.');
  const whole = (v, size) => { const f = Math.floor(v); return finite(size) && size >= 1 ? Math.min(f, Math.floor(size) - 1) : f; };
  return `xywh=pixel:${whole(pixel[0], width)},${whole(pixel[1], height)},1,1`;
}
/** A locator pixelLocator wrote, read back: { x, y } (whole pixels), or null for anything else (never a guess). */
export function parsePixelLocator(text) {
  const m = typeof text === 'string' ? /^xywh=pixel:(0|[1-9]\d*),(0|[1-9]\d*),1,1$/.exec(text) : null;
  return m ? { x: Number(m[1]), y: Number(m[2]) } : null;
}

/** The address of an image known only by its bytes: urn:sha256:<64 hexadecimal digits>. A DataError for anything else. */
export function imageSourceId(sha256) {
  if (typeof sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(sha256)) throw new DataError('The image has no SHA-256 fingerprint, so it cannot be cited.');
  return `urn:sha256:${sha256}`;
}

const isWeb = (v) => typeof v === 'string' && /^https?:\/\/[^\s/?#]+[^\s]*$/.test(v);
const metres = (v) => (finite(v) ? Math.round(v * 10) / 10 : null);

/** The image as a PLATO Source: its name, its address by fingerprint, and its licence as the user gave it. */
function imageSource(image, licence) {
  const s = { '@id': imageSourceId(image?.sha256), title: String(image?.name || 'A map image'), authorityType: 'source' };
  const l = typeof licence?.licence === 'string' ? licence.licence.trim() : '';
  // PLATO's licence is a web address: one given as an address is written as it is, "public domain" as the Public
  // Domain Mark's; anything else is words, and is kept in words (with the credit) where PLATO has a place for them.
  // A licence Wikimedia Commons named, and the user confirmed, comes with the address of its text (licence.url).
  const url = isWeb(licence?.url) ? licence.url : null, from = image?.source?.kind === 'commons' ? image.source : null;
  if (isWeb(l)) s.licence = l;
  else if (url) s.licence = url;
  else if (l === GEOREF_WORDS.licence.publicDomainValue) s.licence = PUBLIC_DOMAIN_MARK;
  const stated = l ? W.licenceStated({ licence: l, url: isWeb(l) ? null : url, commons: !!from && from.stated?.licence === l,
    attribution: typeof licence.attribution === 'string' && licence.attribution.trim() ? licence.attribution.trim() : null }) : '';
  // An image fetched from Commons says so: its file, its page, its version, and whether it is the original or a smaller copy.
  const cited = [from ? GEOREF_WORDS.commons.cited(from, { width: image.width, height: image.height }) : '', stated].filter(Boolean).join(' ');
  if (cited) s.citation = cited;
  return s;
}

/**
 * The control points as a PLATO place-centric document (a draft): one place for each point, in their order.
 * - points: the tool's control points ({ pixel, geo, label?, name?, id?, source?, origin });
 * - image: { name, sha256, width, height, source? (an image from Wikimedia Commons: commons.js) }; licence: { licence, attribution?, url? } as the tool keeps it, or null;
 * - fit: what assess() gave ({ fit, metres, loo, of }) for exactly these points, or null when they are not fitted
 *   (a fit of other points, one made before a point was moved, say, is refused: its misses are not these points');
 * - contributor: { name, orcid? } when one is known (it is not required, and not asked for);
 * - when: an ISO date-time; version: the tools' version; base: the base address (default: the stand-in).
 * A DataError, in plain words, for no points, an image with no fingerprint, a base that is not a web address, or a fit that is not of these points.
 */
export function controlPointDataset(points, { image, licence = null, fit = null, contributor = null, when = new Date().toISOString(), version = '', base = STAND_IN_BASE } = {}) {
  if (!Array.isArray(points) || !points.length) throw new DataError('There are no control points to save.');
  if (fit && !fitIsOf(fit, points)) throw new DataError('The fit is not the fit of these control points: they have changed since it was made. Nothing was written; try again in a moment.');
  const b = normaliseBase(base);
  if (!b) throw new DataError('The base address is not a web address (it begins https://).');
  const size = { width: image?.width, height: image?.height };
  if (!finite(size.width) || !finite(size.height)) throw new DataError('The image size is needed to say where each control point is on it.');
  const source = imageSource(image, licence);
  const who = contributor && typeof contributor.name === 'string' && contributor.name.trim()
    ? { name: contributor.name.trim(), ...(typeof contributor.orcid === 'string' && /^https:\/\/orcid\.org\/\d{4}-\d{4}-\d{4}-\d{3}[0-9X]$/.test(contributor.orcid) ? { orcid: contributor.orcid } : {}) } : null;
  const taken = new Set();
  const spatialEntities = points.map((p, i) => {
    const n = i + 1;
    const label = p.name || p.label || W.label(n);
    const id = mintPlaceId(b, label, taken); taken.add(id);
    const record = isWeb(p.id) ? p.id : null;
    const fromGazetteer = p.origin === 'named' || p.origin === 'proposed';
    const how = p.origin === 'clicked' ? 'clicked' : 'entered';   // a point that does not say is not said to have been clicked
    const origin = fromGazetteer ? W.origin[p.origin](record) : record ? W.origin[`${how}Identity`](record) : W.origin[how];
    // A point left out of the fit (omit.js) is written as every other is, and its note says that the fit does not use it.
    const leftOut = !!fit?.omitted?.includes(i);
    const fitted = fit && finite(fit.metres?.[i]) ? { name: FIT_CHOICES[fit.fit]?.words.split(' (')[0] ?? fit.fit, points: points.length - (fit.omitted?.length ?? 0), miss: metres(fit.metres[i]), loo: metres(fit.loo?.[i]), leftOut, why: leftOut ? fit.omittedWhy : null } : null;
    const citations = [{ source: { ...source }, locator: pixelLocator(p.pixel, size), citationFunction: `${CITO}citesAsEvidence` }];
    // A position that is the gazetteer's own cites the gazetteer for it too, by its record.
    if (fromGazetteer && p.source === 'WHG' && record) citations.push({ source: gazetteerSource(WHG_SERVICE), locator: record, citationFunction: `${CITO}citesAsDataSource` });
    const attestation = {
      ...(p.label ? { names: [{ toponym: p.label }] } : {}),
      geometries: [{ geojson: { type: 'Point', coordinates: [p.geo[0], p.geo[1]] }, reprPoint: [p.geo[0], p.geo[1]], role: roleIri('RepresentativePoint'), spatialPrecision: ['approximate'] }],
      citations,
      ...(who ? { contributor: who } : {}),
      created: when,
      notes: W.note({ n, total: points.length, image: source.title, tool: TOOL_NAME, version, pixel: p.pixel, width: size.width, height: size.height, origin, fit: fitted }) + (p.note ? ` ${p.note}` : ''),
    };
    return { '@id': id, label, attestations: [attestation],
      ...(record ? { identityRelations: [{ object: record, identityType: 'exactMatch', basis: W.basis({ tool: TOOL_NAME, source: p.source || null }) }] } : {}) };
  });
  return {
    $schema: PLACE_CENTRIC, profile: 'place-centric',
    gazetteer: { '@id': b, title: W.title(source.title), description: W.description({ image: source.title, n: points.length, tool: TOOL_NAME }), status: 'draft', uriSpace: b },
    spatialEntities,
  };
}

/**
 * What stops a document being valid PLATO, in plain words (none: it may be written). `validators` are the
 * repository's own, prepared (pipeline.js prepare(): resources.validators); `explain(errors)` puts a schema's
 * errors in words (pipeline.js explainSchema). Each place is checked as a place of a place-centric document.
 */
export function datasetProblems(doc, validators, explain = (errs) => (errs || []).map((e) => `${e.instancePath || 'the document'} ${e.message}`).join('; ')) {
  const V = validators?.['place-centric'];
  if (!V?.header || !V?.entity) return ['PLATO’s rules for a place-centric dataset are not at hand, so it cannot be checked.'];
  const out = [];
  const { spatialEntities, ...head } = doc || {};
  if (!V.header(head)) out.push(`its description: ${explain(V.header.errors, false)}`);
  if (!Array.isArray(spatialEntities) || !spatialEntities.length) out.push('it has no places.');
  for (const [i, rec] of (Array.isArray(spatialEntities) ? spatialEntities : []).entries()) {
    if (!V.entity(rec)) out.push(`control point ${i + 1}: ${explain(V.entity.errors, false)}`);
  }
  return out;
}

/**
 * The document as Linked Places Format v1 (a FeatureCollection), made by the repository's own writer
 * (formats/lpf.js: recordToFeature, collectionHead, as the pipeline's lpf target does), with what that writer
 * said it could not hold: { collection, drops: [{ kind, what, count }] }, each kind once, in the order met.
 */
export function datasetLpf(doc) {
  const drops = new Map();
  const loss = (l) => { const what = l.key ?? null, k = `${l.kind}|${what ?? ''}`; const d = drops.get(k) || { kind: l.kind, what, count: 0 }; d.count++; drops.set(k, d); };
  const { '@id': id, ...own } = collectionHead(doc.gazetteer, loss);
  const features = (doc.spatialEntities || []).map((rec) => recordToFeature(rec, [], loss));
  return { collection: { type: 'FeatureCollection', '@context': LPF_CONTEXT, ...(id ? { '@id': id } : {}), ...own, features }, drops: [...drops.values()] };
}
/** What datasetLpf's drops are, each in the words every conversion's report uses (report.js). */
export const dropWords = (drops) => (drops || []).map((d) => (d.kind === 'dropped' && d.what ? droppedText(d.what, FORMAT_WORDS.lpf) : LOSS_TEXT[d.kind] || d.kind));
