// The map-image tool, the page's pure parts: what image is taken and at what size it is shown, the view
// of it (pan and zoom), the names of the files written, and the licence asked once. Nothing here touches
// the page, so that it is tested in Node (test/georef-page.test.js).
import { GEOREF_WORDS as W } from '../engine/words.js';
import { worldFileExtension } from '../engine/georef/author.js';
import { webAddress } from '../engine/georef/commons.js';
import { licenceTerms } from '../engine/agora/licence.js';

/** The most pixels an image may have (about 100 megapixels), and the longest side of the copy shown. */
export const MAX_PIXELS = 100e6, PREVIEW_MAX = 3840;
/** The kinds of image taken, by media type and by the file name's ending (a file may come with no type). */
export const TYPES = Object.freeze({ 'image/png': ['png'], 'image/jpeg': ['jpg', 'jpeg'], 'image/webp': ['webp'], 'image/tiff': ['tif', 'tiff'] });
/** What the file picker is told: the types, and the endings (a system that does not know a TIFF's type lists it by its ending). */
export const ACCEPT = `${Object.keys(TYPES).join(',')},.tif,.tiff`;

/** The media type of a file this tool takes, from its type or else its name; null for any other. */
export function typeOf(file) {
  const t = String(file?.type || '').toLowerCase();
  if (Object.hasOwn(TYPES, t)) return t;
  if (t) return null;
  const ext = /\.([a-z0-9]+)$/i.exec(file?.name || '')?.[1]?.toLowerCase();
  return Object.keys(TYPES).find((k) => TYPES[k].includes(ext)) ?? null;
}

/**
 * Whether an image of this size is taken: null when it is, else why not in plain words, with a size
 * that would be (the same shape, each side a round number of hundreds of pixels).
 */
export function sizeRefusal(width, height) {
  if (!(width > 0) || !(height > 0)) return W.undecodable('this file');
  if (width * height <= MAX_PIXELS) return null;
  const k = Math.sqrt(MAX_PIXELS / (width * height));
  const round = (v) => Math.max(100, Math.floor((v * k) / 100) * 100);
  return W.tooBig({ width, height, megapixels: Math.round((width * height) / 1e6), suggest: [round(width), round(height)] });
}

export { exifOrientation } from './orientation.js';
/** How a photograph asks to be shown (exifOrientation 2 to 8), in words for GEOREF_WORDS.turned; null for 1 or none. */
export const orientationWords = (n) => W.turnedHow[n] ?? null;

/** The size of the copy shown: the image's own when its long side is within PREVIEW_MAX, else scaled to it. */
export function previewSize(width, height, max = PREVIEW_MAX) {
  const long = Math.max(width, height);
  if (long <= max) return { width, height, scale: 1 };
  const scale = max / long;
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)), scale };
}

/** SHA-256 of a file's bytes, in hexadecimal (Web Crypto). */
export async function sha256Hex(blob) {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer()));
  return [...d].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** The names of the text files written for an image called `name`: the world file takes the image's own name. */
export function outputNames(name) {
  const stem = String(name || 'map').replace(/\.[a-z0-9]+$/i, '') || 'map';
  const ext = worldFileExtension(name);
  return { csv: `${stem}-control-points.csv`, record: `${stem}-georeference.json`, world: `${stem}${ext}`, worldExtension: ext, prj: `${stem}.prj`, corners: `${stem}-corners.json`, dataset: `${stem}-control-points.plato.json`, lpf: `${stem}-control-points.lpf.geojson`, tiles: `${stem}.pmtiles`, aux: `${String(name || 'map')}.aux.xml`, vrt: `${stem}.vrt`, geotiff: `${stem}-georeferenced.tif` };
}

/**
 * The licence and credit from the form's two fields: { licence, attribution? }, or { error } in words. `url`: the address of the
 * licence's text, kept with it (as { url }) only when it is a web address; it is given for a licence Wikimedia Commons named and the
 * user confirmed (src/engine/georef/commons.js, licenceConfirmed), never typed.
 */
export function licenceFromForm(licence, attribution = '', url = null) {
  const l = String(licence ?? '').replace(/\s+/g, ' ').trim(), a = String(attribution ?? '').replace(/\s+/g, ' ').trim();
  if (!l) return { error: W.licence.need };
  if (l.length > 300 || a.length > 300) return { error: W.licence.long };
  const u = webAddress(url);
  return { licence: l, ...(a ? { attribution: a } : {}), ...(u ? { url: u } : {}) };
}
/**
 * A licence read back from storage, checked as the form checks it; null if it is not one. Storage can be written by any
 * page of this site, so the address of the licence's text is believed only when it is one of a licence these tools know
 * (src/engine/agora/licence.js) or is the very address Wikimedia Commons gave for this image (`source`: the image's
 * source as kept with it, commons.js sourceOf); any other is dropped, and the licence kept without it.
 */
export function licenceOf(v, source = null) {
  if (!v || typeof v !== 'object' || typeof v.licence !== 'string') return null;
  const got = licenceFromForm(v.licence, typeof v.attribution === 'string' ? v.attribution : '', typeof v.url === 'string' ? v.url : null);
  if (got.error) return null;
  if (got.url && !licenceTerms(got.url) && got.url !== (source?.stated?.url ?? null)) delete got.url;
  return got;
}

// ---- The view of the image: { s, tx, ty }, the copy shown drawn at s times its size, its top left corner
// at (tx, ty) in the view. Positions on the image are in the copy's pixels, from its top left corner.

/** The whole image in a view of vw by vh, centred, with a little margin. */
export function fitView(vw, vh, pw, ph) {
  const s = Math.min(vw / pw, vh / ph) * 0.96 || 1;
  return { s, tx: (vw - pw * s) / 2, ty: (vh - ph * s) / 2 };
}
/** Zoomed by `factor` about the view's point (x, y), which stays where it is; between `min` and `max`. */
export function zoomAt(view, factor, x, y, { min = 0.02, max = 16 } = {}) {
  const s = Math.min(max, Math.max(min, view.s * factor)), k = s / view.s;
  return { s, tx: x - (x - view.tx) * k, ty: y - (y - view.ty) * k };
}
export const panBy = (view, dx, dy) => ({ s: view.s, tx: view.tx + dx, ty: view.ty + dy });
/** The view's point (x, y) on the copy shown, and back. */
export const toImage = (view, x, y) => [(x - view.tx) / view.s, (y - view.ty) / view.s];
export const toView = (view, px, py) => [px * view.s + view.tx, py * view.s + view.ty];
/** Whether a position on the copy shown is on it at all (its edges included). */
export const onImage = ([px, py], pw, ph) => px >= 0 && py >= 0 && px <= pw && py <= ph;
