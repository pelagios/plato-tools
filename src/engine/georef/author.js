// Georeference a map, the pure part: control points, a fit, its errors, and the text outputs.
//
//   import { fitPoints, leaveOneOut, assess, worldFile, projectionFile, cornersOf, cornerSnippet,
//            pointsCsv, readPointsCsv, georeferenceRecord, scaleWarning, FIT_CHOICES } from './author.js'
//
// A control point is { pixel: [x, y], geo: [longitude, latitude], label?, name?, id?, source?, origin }
// where pixel is in the image's own pixels measured from the top left CORNER of the image (the
// convention of Allmaps and of this repository's georeference module) and origin says how the point
// was made: 'clicked', 'named' or 'proposed' (named from a suggestion made by the fit so far).
//
// The fit itself is Allmaps' (src/engine/georef/index.js, transformerFor), loaded lazily, so a page
// that never georeferences a map image never downloads it. Only Helmert (a rotation, one scale and a
// shift) and polynomial order 1 (an affine map) are offered here: both are affine in Web Mercator, so
// a world file and four corners say exactly what the fit says. Everything here that reports is in
// metres on the ground (great circle), not rounded.
import { DataError } from '../input.js';
import { transformerFor, residualsMetres, groundMetres, toMercator, fromMercator } from './index.js';

/** The name the tool is shown under. Suggested, not confirmed by the owner, so kept in one place. */
export const TOOL_NAME = 'Georeference a map';

/** The fits offered, in the repository's names (index.js TRANSFORMATIONS), with their fewest points. */
export const FIT_CHOICES = Object.freeze({
  helmert: { min: 2, words: 'Helmert (turn, scale and move, keeping the shape)' },
  polynomial: { min: 3, words: 'Affine (also stretch and shear)' },
});
const choose = (name) => {
  if (!FIT_CHOICES[name]) throw new DataError(`The fit ${JSON.stringify(name)} is not one of: ${Object.keys(FIT_CHOICES).join(', ')}.`);
  return FIT_CHOICES[name];
};

const finite = (v) => typeof v === 'number' && Number.isFinite(v);
/**
 * A control point checked and copied, or a DataError in plain words.
 * `width` and `height` bound the pixel when given.
 */
export function controlPoint(p, { width, height } = {}) {
  const px = p?.pixel, geo = p?.geo;
  if (!Array.isArray(px) || px.length !== 2 || !px.every(finite)) throw new DataError('A control point needs a pixel position on the image.');
  if (!Array.isArray(geo) || geo.length !== 2 || !geo.every(finite)) throw new DataError('A control point needs a longitude and a latitude.');
  if (geo[0] < -180 || geo[0] > 180 || geo[1] < -85.0511 || geo[1] > 85.0511) {
    throw new DataError(`The position ${geo[0]}, ${geo[1]} is outside the area Web Mercator can show (longitude -180 to 180, latitude about -85 to 85).`);
  }
  if (finite(width) && finite(height) && (px[0] < 0 || px[1] < 0 || px[0] > width || px[1] > height)) {
    throw new DataError(`The pixel ${px[0]}, ${px[1]} is outside the image (${width} by ${height}).`);
  }
  const origin = ['clicked', 'named', 'proposed'].includes(p.origin) ? p.origin : 'clicked';
  const out = { pixel: [px[0], px[1]], geo: [geo[0], geo[1]], origin };
  for (const k of ['label', 'name', 'id', 'source']) if (typeof p[k] === 'string' && p[k].trim()) out[k] = p[k].trim();
  return out;
}

/** The georeference shape index.js works with, from control points and the image's size. */
const toGeoref = (points, width, height) => ({
  image: { width, height },
  controlPoints: points.map((p) => ({ resource: p.pixel, geo: p.geo })),
});

/**
 * Problems that stop a fit being trusted, in plain words: too few points, two at the same pixel,
 * every point on one line (which no affine fit can place).
 */
export function checkPoints(points, fit = 'helmert') {
  const { min } = choose(fit);
  const problems = [];
  if (points.length < min) problems.push(`${FIT_CHOICES[fit].words.split(' (')[0]} needs at least ${min} control points; there ${points.length === 1 ? 'is' : 'are'} ${points.length}.`);
  const seen = new Set();
  for (const p of points) {
    const k = p.pixel.join(',');
    if (seen.has(k)) { problems.push(`Two control points are at the same pixel (${k}).`); break; }
    seen.add(k);
  }
  if (points.length >= 3 && collinear(points.map((p) => p.pixel))) problems.push('Every control point lies on one straight line across the image, so the map cannot be turned or stretched the right way. Add one off that line.');
  if (points.length >= 3 && collinear(points.map((p) => toMercator(p.geo)))) problems.push('Every control point lies on one straight line on the ground. Add one off that line.');
  return problems;
}
function collinear(ps) {
  const [a] = ps;
  const far = ps.reduce((best, p) => (Math.hypot(p[0] - a[0], p[1] - a[1]) > Math.hypot(best[0] - a[0], best[1] - a[1]) ? p : best), a);
  const len = Math.hypot(far[0] - a[0], far[1] - a[1]);
  if (!len) return true;
  return ps.every((p) => Math.abs(((far[0] - a[0]) * (p[1] - a[1]) - (far[1] - a[1]) * (p[0] - a[0])) / len) <= 1e-6 * Math.max(1, len));
}

/**
 * Fit the points. Returns { fit, width, height, forward(pixel) -> [lon, lat], affine, metres, rmsMetres,
 * maxMetres, worst } where affine is [a, b, c, d, e, f] with x = a*px + b*py + c and y = d*px + e*py + f
 * in EPSG:3857 metres, pixel measured from the image's top left corner, and metres[i] is the miss of
 * point i. A refusal (too few points, a degenerate set) is a DataError.
 */
export async function fitPoints(points, { width, height, fit = 'helmert' } = {}) {
  if (!finite(width) || !finite(height) || width <= 0 || height <= 0) throw new DataError('The image size is needed to fit control points.');
  const problems = checkPoints(points, fit);
  if (problems.length) throw new DataError(problems[0]);
  const g = toGeoref(points, width, height);
  const entry = await transformerFor(g, fit);
  const { t } = entry;
  const merc = (px) => t.transformToGeo(px);
  const forward = (px) => fromMercator(merc(px));
  const o = merc([0, 0]), ex = merc([1, 0]), ey = merc([0, 1]);
  const affine = [ex[0] - o[0], ey[0] - o[0], o[0], ex[1] - o[1], ey[1] - o[1], o[1]];
  const metres = residualsMetres(g, fit, t);
  if (!metres) throw new DataError('The fit gave a position that is not a number; check the control points.');
  const rms = Math.sqrt(metres.reduce((s, v) => s + v * v, 0) / metres.length);
  const worst = metres.indexOf(Math.max(...metres));
  return { fit, width, height, forward, affine, metres, rmsMetres: rms, maxMetres: metres[worst], worst };
}

/**
 * How well each point agrees with the others: the point is left out, the rest are fitted, and the
 * miss at the left-out point is measured on the ground. null for a point when too few remain.
 * A point that fits well with itself but badly without itself is the one to doubt.
 */
export async function leaveOneOut(points, { width, height, fit = 'helmert' } = {}) {
  const { min } = choose(fit);
  const out = [];
  for (let i = 0; i < points.length; i++) {
    const rest = points.filter((_, k) => k !== i);
    if (rest.length < min || checkPoints(rest, fit).length) { out.push(null); continue; }
    const f = await fitPoints(rest, { width, height, fit });
    out.push(groundMetres(f.forward(points[i].pixel), points[i].geo));
  }
  return out;
}

/**
 * The fit with its errors and what to say about them: { ...fit, loo, looRms, worstByLoo, flags }.
 * `flags` are plain-words warnings: the worst point, a poor fit, a scale too small for gazetteer points.
 */
export async function assess(points, opts = {}) {
  const f = await fitPoints(points, opts);
  const loo = await leaveOneOut(points, opts);
  const known = loo.filter((v) => v !== null);
  const looRms = known.length ? Math.sqrt(known.reduce((s, v) => s + v * v, 0) / known.length) : null;
  const worstByLoo = known.length ? loo.indexOf(Math.max(...known)) : null;
  const flags = [];
  const label = (i) => points[i].label || points[i].name || `point ${i + 1}`;
  if (worstByLoo !== null && known.length >= 3) {
    // the worst stands out when it misses, left out, by far more than the typical other point does
    const others = known.filter((v, k) => k !== known.indexOf(loo[worstByLoo])).sort((x, y) => x - y);
    const median = others[Math.floor(others.length / 2)];
    if (loo[worstByLoo] > 3 * Math.max(median, 1)) {
      flags.push(`${label(worstByLoo)} is the point to doubt: without it the rest place it ${fmtMetres(loo[worstByLoo])} away from where you put it.`);
    }
  }
  if (points.length === FIT_CHOICES[opts.fit ?? 'helmert'].min) flags.push('There are only as many control points as this fit needs, so it cannot show whether any one is wrong. Add more.');
  const sw = scaleWarning(cornersOf(f));
  if (sw) flags.push(sw);
  return { ...f, loo, looRms, worstByLoo, flags };
}

/** A distance in plain words: metres below 1 km, kilometres above. */
export const fmtMetres = (m) => (m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(m < 10000 ? 2 : 1)} km`);

/** The four corners of the image as [longitude, latitude], clockwise from the top left. */
export function cornersOf(f) {
  const { width: w, height: h } = f;
  return [[0, 0], [w, 0], [w, h], [0, h]].map((p) => f.forward(p));
}

/**
 * A map small enough that a gazetteer point (often a few hundred metres from where a map draws a
 * place) is a large part of it. The gate named in the plan: under about 20 km across.
 */
export function scaleWarning(corners) {
  const across = Math.max(groundMetres(corners[0], corners[1]), groundMetres(corners[3], corners[2]), groundMetres(corners[0], corners[3]), groundMetres(corners[1], corners[2]));
  if (across < 20000) {
    return `This map covers only about ${fmtMetres(across)} across. A gazetteer's point for a place can be 300 m or more from where the map draws it, which is a large part of that. Click the map's own position for each place, and keep the name only as its identity.`;
  }
  return null;
}

// ---- Text outputs -------------------------------------------------------------------------------

const num = (v) => {
  const s = Number(v.toPrecision(15)).toString();
  return /e/.test(s) ? v.toFixed(12).replace(/0+$/, '').replace(/\.$/, '') : s;
};

/**
 * A world file (six lines: pixel size along x, the two rotations, the negative pixel size along y, then
 * the CENTRE of the top left pixel), for the image in EPSG:3857. Use with projectionFile() and the
 * image's own name with its extension changed (.pgw for a PNG, .jgw for a JPEG, or .wld).
 */
export function worldFile(f) {
  const [a, b, , d, e] = f.affine;
  const [cx, cy] = [f.affine[0] * 0.5 + f.affine[1] * 0.5 + f.affine[2], f.affine[3] * 0.5 + f.affine[4] * 0.5 + f.affine[5]];
  return [a, d, b, e, cx, cy].map(num).join('\n') + '\n';
}
/** The world file's extension for an image's own file name, or '.wld'. */
export function worldFileExtension(fileName) {
  const m = /\.([a-z0-9]+)$/i.exec(fileName || '')?.[1]?.toLowerCase();
  return { png: '.pgw', jpg: '.jgw', jpeg: '.jgw', webp: '.wld', tif: '.tfw', tiff: '.tfw' }[m] ?? '.wld';
}
/** The projection file that goes with the world file: EPSG:3857, Web Mercator, as well-known text. */
export function projectionFile() {
  return 'PROJCS["WGS 84 / Pseudo-Mercator",GEOGCS["WGS 84",DATUM["WGS_1984",SPHEROID["WGS 84",6378137,298.257223563]],PRIMEM["Greenwich",0],UNIT["degree",0.0174532925199433]],PROJECTION["Mercator_1SP"],PARAMETER["central_meridian",0],PARAMETER["scale_factor",1],PARAMETER["false_easting",0],PARAMETER["false_northing",0],UNIT["metre",1],AXIS["Easting",EAST],AXIS["Northing",NORTH],EXTENSION["PROJ4","+proj=merc +a=6378137 +b=6378137 +lat_ts=0 +lon_0=0 +x_0=0 +y_0=0 +k=1 +units=m +nadgrids=@null +wktext +no_defs"]]\n';
}

/**
 * The four corners as the snippet MapLibre GL takes for an image source (a JSON object), top left,
 * top right, bottom right, bottom left, each [longitude, latitude]. `url` is the image's address.
 */
export function cornerSnippet(f, url = 'MAP-IMAGE-ADDRESS') {
  return JSON.stringify({ type: 'image', url, coordinates: cornersOf(f).map((c) => c.map((v) => Number(v.toFixed(8)))) }, null, 2) + '\n';
}

const CSV_HEAD = ['pixel_x', 'pixel_y', 'longitude', 'latitude', 'label', 'name', 'identifier', 'source', 'origin'];
const csvCell = (v) => { const s = v === undefined || v === null ? '' : String(v); return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
/** The control points as CSV (a header, then one row each), the form this tool reads back. */
export function pointsCsv(points) {
  const rows = points.map((p) => [num(p.pixel[0]), num(p.pixel[1]), num(p.geo[0]), num(p.geo[1]), p.label, p.name, p.id, p.source, p.origin].map(csvCell).join(','));
  return [CSV_HEAD.join(','), ...rows].join('\n') + '\n';
}
function csvRows(text) {
  const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
    else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim() !== ''));
}
/**
 * Control points from CSV: our own file, or one that has pixel x, pixel y, longitude and latitude
 * columns under common names (so that work begun elsewhere can go on). A DataError in plain words
 * for a file that has none of them.
 */
export function readPointsCsv(text, size = {}) {
  const rows = csvRows(String(text).replace(/^﻿/, ''));
  if (rows.length < 2) throw new DataError('The control points file has no rows.');
  const head = rows[0].map((h) => h.trim().toLowerCase());
  const col = (...names) => head.findIndex((h) => names.includes(h));
  const ix = col('pixel_x', 'pixelx', 'x', 'sourcex', 'source_x', 'mapx'), iy = col('pixel_y', 'pixely', 'y', 'sourcey', 'source_y', 'mapy');
  const ilon = col('longitude', 'lon', 'lng', 'long', 'targetx', 'target_x', 'x_geo'), ilat = col('latitude', 'lat', 'targety', 'target_y', 'y_geo');
  if ([ix, iy, ilon, ilat].some((i) => i < 0)) throw new DataError('The control points file needs columns for the pixel (pixel_x, pixel_y) and the position (longitude, latitude).');
  const opt = { label: col('label'), name: col('name'), id: col('identifier', 'id'), source: col('source'), origin: col('origin') };
  return rows.slice(1).map((r, n) => {
    const get = (i) => (i >= 0 ? (r[i] ?? '').trim() : '');
    const o = { pixel: [Number(get(ix)), Number(get(iy))], geo: [Number(get(ilon)), Number(get(ilat))] };
    for (const k of Object.keys(opt)) { const v = get(opt[k]); if (v) o[k] = v; }
    try { return controlPoint(o, size); } catch (e) { throw new DataError(`Row ${n + 2} of the control points file: ${e.message}`); }
  });
}

/**
 * The georeference record: our own JSON, not a Georeference Annotation (which an image that is not
 * on a IIIF server cannot honestly be). Plain data; nothing in it is a secret.
 */
export function georeferenceRecord(points, f, { image, licence, attribution, when = new Date().toISOString(), version = '' } = {}) {
  const corners = cornersOf(f);
  return {
    type: 'PlatoGeoreferenceRecord',
    tool: `${TOOL_NAME}${version ? ` (PLATO Tools ${version})` : ''}`,
    created: when,
    image: { name: image?.name ?? null, sha256: image?.sha256 ?? null, width: f.width, height: f.height },
    licence: licence ?? null,
    attribution: attribution ?? null,
    crs: 'EPSG:3857',
    transformation: f.fit,
    controlPoints: points.map((p, i) => ({
      pixel: p.pixel, geo: p.geo, label: p.label ?? null, name: p.name ?? null, identifier: p.id ?? null, source: p.source ?? null, origin: p.origin,
      residualMetres: round1(f.metres[i]),
    })),
    affine: f.affine,
    corners,
    rmsMetres: round1(f.rmsMetres),
    maxMetres: round1(f.maxMetres),
  };
}
const round1 = (v) => (v === null || v === undefined ? null : Math.round(v * 10) / 10);
