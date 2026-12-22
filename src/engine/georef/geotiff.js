// The map-image tool: files that let a GIS use the ORIGINAL image where it is (no resampling), made from the fit.
// Pure: bytes and text, no page. Three of them (docs/plans/georeference-a-map.md, 14.10):
//
//   auxXml(fit, { bands })               the .aux.xml sidecar GDAL reads beside the image (its CRS and its geotransform); a straight fit only
//   vrtWithGcps(points, { name, width, height, bands })   a .vrt of the image with the control points as GCPs, for any fit, the spline too
//   inspectJpeg(source)                  what a JPEG file is, from its markers: can its bytes be wrapped as they are?
//   geotiffParts(source, fit, opts)      an unwarped GeoTIFF whose one strip is the JPEG file's own bytes: { parts, size, head }
//
// The convention is the tool's own and the GeoTIFF default (PixelIsArea): the affine of the fit maps a pixel position
// measured from the image's top left CORNER to EPSG:3857 metres, x = a*px + b*py + c, y = d*px + e*py + f. GDAL's
// geotransform and the GeoTIFF ModelTransformation tag say exactly that, so the six numbers are written as they are.
// (The world file is the odd one out: it says the CENTRE of the top left pixel, half a pixel in: author.js, worldFile.)
//
// The GeoTIFF is a classic TIFF with one strip, Compression 7 (JPEG), holding the whole JPEG file; the tags are the image's
// size, its colour (grey, RGB or YCbCr with the JPEG's own sampling), ModelTransformation (34264), a GeoKeyDirectory for
// EPSG:3857 and an ImageDescription with the licence. GDAL (3.8 and 3.10) and rasterio read it with no warning and the
// same pixels as the JPEG: see DEVELOPERS.md. Offsets in a classic TIFF are 32 bits and WRAP SILENTLY past 4 GiB
// (a corrupt file and no error), so geotiffParts refuses a file that would not fit.
import { DataError } from '../input.js';
import { TOOL_NAME } from './author.js';
import { toMercator } from './index.js';

/** The largest classic TIFF written: every offset and byte count must be below 2^32. */
export const MAX_TIFF_BYTES = 2 ** 32 - 1;

/** EPSG:3857 as GDAL itself writes it (well-known text, version 1, with its authorities). */
export const WKT_3857 = 'PROJCS["WGS 84 / Pseudo-Mercator",GEOGCS["WGS 84",DATUM["WGS_1984",SPHEROID["WGS 84",6378137,298.257223563,AUTHORITY["EPSG","7030"]],AUTHORITY["EPSG","6326"]],PRIMEM["Greenwich",0,AUTHORITY["EPSG","8901"]],UNIT["degree",0.0174532925199433,AUTHORITY["EPSG","9122"]],AUTHORITY["EPSG","4326"]],PROJECTION["Mercator_1SP"],PARAMETER["central_meridian",0],PARAMETER["scale_factor",1],PARAMETER["false_easting",0],PARAMETER["false_northing",0],UNIT["metre",1,AUTHORITY["EPSG","9001"]],AXIS["Easting",EAST],AXIS["Northing",NORTH],EXTENSION["PROJ4","+proj=merc +a=6378137 +b=6378137 +lat_ts=0 +lon_0=0 +x_0=0 +y_0=0 +k=1 +units=m +nadgrids=@null +wktext +no_defs"],AUTHORITY["EPSG","3857"]]';

const xml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const num = (v) => {
  const s = Number(Number(v).toPrecision(17)).toString();
  return /e/.test(s) ? Number(v).toFixed(12).replace(/0+$/, '').replace(/\.$/, '') : s;
};
const finite6 = (a) => Array.isArray(a) && a.length === 6 && a.every(Number.isFinite);
const sizeOf = (s) => (typeof s?.size === 'number' ? s.size : s?.length);
const gib = (n) => `${(n / 2 ** 30).toFixed(2)} GiB`;

/** GDAL's geotransform [x0, dx/dpx, dx/dpy, y0, dy/dpx, dy/dpy] from the fit's affine [a, b, c, d, e, f]: the same pixel convention. */
export const geoTransformOf = (affine) => [affine[2], affine[0], affine[1], affine[5], affine[3], affine[4]];

/**
 * The sidecar `<image file name>.aux.xml`: GDAL reads it beside the image and gives the image its CRS (which a .prj beside a
 * JPEG or PNG does not) and its geotransform (turned and sheared as the fit is). Only for a straight fit, which has an affine.
 */
export function auxXml(fit) {
  if (!fit?.affine) throw new DataError('The sidecar can say only a fit that keeps straight lines straight (Helmert or Affine). A thin plate spline has no single transform: use the .vrt, which gives GDAL the control points.');
  if (!finite6(fit.affine)) throw new DataError('The fit gave a position that is not a number; check the control points.');
  return `<PAMDataset>\n  <SRS dataAxisToSRSAxisMapping="1,2">${xml(WKT_3857)}</SRS>\n  <GeoTransform>${geoTransformOf(fit.affine).map(num).join(', ')}</GeoTransform>\n</PAMDataset>\n`;
}

const INTERP = { 1: ['Gray'], 2: ['Gray', 'Alpha'], 3: ['Red', 'Green', 'Blue'], 4: ['Red', 'Green', 'Blue', 'Alpha'] };
/**
 * A .vrt (GDAL's virtual dataset) of the image `name`, with the control points as ground control points in EPSG:3857, for any
 * fit. It holds no map and no pixels: GDAL warps from it on demand (`gdalwarp -tps map.vrt out.tif` for the thin plate spline,
 * `-order 1` for a straight fit: GDAL's affine, never our Helmert), and the spline is then GDAL's own thin plate spline through the same points, which is an
 * approximation of ours and not the same code. `bands` is the number of bands of the image (1 to 4); the VRT refers to the
 * image by the name it has, and is to be kept in the same folder.
 */
export function vrtWithGcps(points, { name, width, height, bands, omitted = [] }) {
  // `omitted`: the points (from 0) left out of the tool's own fit (omit.js): they are not given to GDAL either, and the file says so. The others keep their numbers.
  const out = new Set(omitted);
  if (!Array.isArray(points) || points.length - out.size < 3) throw new DataError('GDAL needs at least three control points to warp from a .vrt; the .aux.xml sidecar can say a fit of two.');
  if (!(width > 0) || !(height > 0)) throw new DataError('The image size is needed for a .vrt.');
  if (!INTERP[bands]) throw new DataError('The number of colour bands of this image is not known, so no .vrt is made for it.');
  const gcps = points.map((p, i) => {
    if (out.has(i)) return null;
    const [x, y] = toMercator(p.geo);
    const info = p.label || p.name ? ` Info="${xml(p.label || p.name)}"` : '';
    return `    <GCP Id="${i + 1}"${info} Pixel="${num(p.pixel[0])}" Line="${num(p.pixel[1])}" X="${num(x)}" Y="${num(y)}"/>`;
  }).filter(Boolean);
  const left = [...out].sort((a, b) => a - b).map((i) => i + 1);
  const leftWords = left.length ? ` Of the tool's ${points.length} control points, ${left.length === 1 ? `number ${left[0]} is` : `numbers ${left.slice(0, -1).join(', ')} and ${left[left.length - 1]} are`} not listed here: left out of the tool's fit, which folded the map over or bent it too sharply with ${left.length === 1 ? 'it' : 'them'}. The others keep their numbers.` : '';
  const band = (b) => `  <VRTRasterBand dataType="Byte" band="${b + 1}">\n    <ColorInterp>${INTERP[bands][b]}</ColorInterp>\n    <SimpleSource><SourceFilename relativeToVRT="1">${xml(name)}</SourceFilename><SourceBand>${b + 1}</SourceBand></SimpleSource>\n  </VRTRasterBand>`;
  return `<VRTDataset rasterXSize="${width}" rasterYSize="${height}">\n`
    + `  <!-- Made by ${xml(TOOL_NAME)}. This file holds no map and no pixels: it points at ${xml(name)} (keep the two in one folder) and lists the control points as GCPs in EPSG:3857, with each pixel measured from the image's top left corner. GDAL warps from it on demand: gdalwarp -tps this-file.vrt warped.tif (thin plate spline) or gdalwarp -order 1 (GDAL's own affine fit; for the tool's Helmert or affine fit itself use the .aux.xml). Its thin plate spline is GDAL's own, through the same points, and approximates the one in the tool.${leftWords} -->\n`
    + `  <GCPList Projection="EPSG:3857">\n${gcps.join('\n')}\n  </GCPList>\n${Array.from({ length: bands }, (_, b) => band(b)).join('\n')}\n</VRTDataset>\n`;
}

// ---- JPEG: what the file is, from its markers -----------------------------------------------------------

const readBytes = async (source, start, end) => {
  const n = sizeOf(source);
  end = Math.min(end, n);
  if (start >= end) return new Uint8Array(0);
  if (typeof source.arrayBuffer === 'function' && typeof source.slice === 'function' && !(source instanceof Uint8Array)) return new Uint8Array(await source.slice(start, end).arrayBuffer());
  return source.subarray(start, end);
};

/**
 * Whether a file's bytes can be wrapped as they are, from its JPEG markers (read from the start only as far as the first scan).
 * Returns { ok: true, width, height, components (1 or 3), sampling: [h, v] of the first component, ycc: whether the colours are
 * YCbCr } or { ok: false, why } in plain words. Only baseline (or extended sequential) 8-bit Huffman JPEG with one or three
 * components is wrapped: progressive, arithmetic-coded, lossless, 12-bit and four-component (CMYK) files are refused.
 */
export async function inspectJpeg(source) {
  const total = sizeOf(source);
  const no0 = (why) => ({ ok: false, why, components: null });
  if (!(total >= 4)) return no0('This file is too short to be a JPEG picture.');
  const head = await readBytes(source, 0, 2);
  if (head[0] !== 0xff || head[1] !== 0xd8) return no0('This file does not begin as a JPEG picture does, so its bytes cannot be wrapped as they are.');
  let i = 2, adobe = null, jfif = false;
  while (i + 4 <= total) {
    const h = await readBytes(source, i, i + 4);
    if (h[0] !== 0xff) return no0('The JPEG markers in this file are out of order, so its bytes cannot be wrapped as they are.');
    const m = h[1];
    if (m === 0xff) { i++; continue; }
    if (m === 0x01 || (m >= 0xd0 && m <= 0xd7)) { i += 2; continue; }
    if (m === 0xd9 || m === 0xda) return no0('This JPEG has no frame header before its picture data, so it cannot be wrapped as it is.');
    const len = (h[2] << 8) | h[3];
    if (len < 2) return no0('The JPEG markers in this file are damaged, so its bytes cannot be wrapped as they are.');
    const isSof = m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc;
    if (isSof) {
      const f = await readBytes(source, i + 4, i + 2 + len);
      const precision = f[0], height = (f[1] << 8) | f[2], width = (f[3] << 8) | f[4], n = f[5];
      const no = (why) => ({ ok: false, why, components: n === 1 || n === 3 ? n : null });   // the bands are known for the .vrt even when the bytes are not wrapped
      if (m === 0xc2 || m === 0xc6 || m === 0xca || m === 0xce) return no('This is a progressive JPEG. Only a baseline JPEG is wrapped as it is; the picture would have to be re-encoded, which is a later step. The sidecar files (.aux.xml, .vrt) work with it.');
      if (m >= 0xc9) return no('This JPEG uses arithmetic coding, which most GIS programs cannot read, so its bytes are not wrapped. The sidecar files (.aux.xml, .vrt) work with it.');
      if (m !== 0xc0 && m !== 0xc1) return no('This JPEG is not a baseline JPEG (it is lossless or differential), so its bytes are not wrapped. The sidecar files (.aux.xml, .vrt) work with it.');
      if (precision !== 8) return no(`This JPEG has ${precision} bits to a colour; only 8 are wrapped as they are.`);
      if (n === 4) return no('This JPEG has four colour channels (CMYK), which a GeoTIFF cannot hold as an ordinary picture, so its bytes are not wrapped. The .aux.xml sidecar works with it.');
      if (n !== 1 && n !== 3) return no(`This JPEG has ${n} colour channels; only grey (1) or colour (3) are wrapped.`);
      if (!(width > 0) || !(height > 0)) return no('This JPEG has no size in its frame header, so it cannot be wrapped as it is.');
      const sampling = [f[7] >> 4, f[7] & 15];
      // Three components are YCbCr unless an Adobe marker says 0 (plain RGB); a file with a JFIF marker is YCbCr.
      const ycc = n === 3 && !(adobe === 0 && !jfif);
      return { ok: true, width, height, components: n, sampling, ycc, baseline: m === 0xc0 };
    }
    if (m === 0xee) {                                                       // APP14 "Adobe": the byte after the 5 + 2 + 2 + 2 of its header is the colour transform
      const a = await readBytes(source, i + 4, i + 2 + len);
      if (a.length >= 12 && a[0] === 0x41 && a[1] === 0x64 && a[2] === 0x6f && a[3] === 0x62 && a[4] === 0x65) adobe = a[11];
    } else if (m === 0xe0) {
      const a = await readBytes(source, i + 4, i + 9);
      if (a[0] === 0x4a && a[1] === 0x46 && a[2] === 0x49 && a[3] === 0x46) jfif = true;
    }
    i += 2 + len;
  }
  return no0('No JPEG frame header was found in this file, so it cannot be wrapped as it is.');
}

/**
 * The number of 8-bit bands GDAL will see in an image file, for the .vrt: from the JPEG's frame header or the PNG's header; null
 * when it is not known (a palette or 16-bit PNG, a CMYK JPEG, a WebP, any other file).
 */
export async function bandsOf(source, type) {
  if (type === 'image/jpeg') return (await inspectJpeg(source)).components ?? null;
  if (type === 'image/png') {
    const h = await readBytes(source, 0, 26);
    const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
    if (h.length < 26 || sig.some((b, i) => h[i] !== b) || h[12] !== 0x49 || h[13] !== 0x48 || h[14] !== 0x44 || h[15] !== 0x52 || h[24] !== 8) return null;
    return { 0: 1, 2: 3, 4: 2, 6: 4 }[h[25]] ?? null;
  }
  return null;
}

// ---- The TIFF ---------------------------------------------------------------------------------------------

const TYPE = { ASCII: 2, SHORT: 3, LONG: 4, DOUBLE: 12 };
const SIZE = { 2: 1, 3: 2, 4: 4, 12: 8 };

/** The text of the ImageDescription tag: what the file is, the licence and credit, in plain words. */
function describe({ fit, licence, attribution, version }) {
  const how = fit.fit === 'helmert' ? 'a Helmert (similarity) fit' : 'an affine fit';
  return [`The original map image, not resampled, placed on the world in EPSG:3857 (Web Mercator) by ${how} of its control points, made with ${TOOL_NAME}${version ? ` ${version}` : ''}.`,
    licence ? `Licence of the image: ${licence}.` : null, attribution ? `Credit: ${attribution}.` : null].filter(Boolean).join(' ');
}

/**
 * The ImageDescription of a GeoTIFF written again from the pixels (src/georef/geotiff.worker.js): what the file is, how it was
 * placed, the licence and credit, in plain words. kind: 'flat' (the image as it is) or 'warped' (north up, drawn at zoom `z`);
 * `beyond`: in words, how much of the image lies past the edge of the world and so is not in a 'warped' one, or null.
 */
export function tiffDescription(kind, { fit, licence, attribution, version, z = null, beyond = null }) {
  const how = fit.fit === 'helmert' ? 'a Helmert (similarity) fit' : fit.fit === 'thinPlateSpline' ? 'a thin plate spline fit' : 'an affine fit';
  // Control points left out of the fit (omit.js) are said where the fit is: how many it is of, and which are not in it.
  const left = (fit.omitted || []).map((i) => i + 1), all = fit.metres?.length ?? 0;
  const of = left.length ? `${all - left.length} of its ${all} control points (${left.length === 1 ? `point ${left[0]} was` : `points ${left.slice(0, -1).join(', ')} and ${left[left.length - 1]} were`} left out of the fit, which folded the map over or bent it too sharply with ${left.length === 1 ? 'it' : 'them'})` : 'its control points';
  const what = kind === 'warped' ? `The map image drawn north up where ${how} of ${of} puts it, in EPSG:3857 (Web Mercator), at zoom ${z}, see-through outside the map,`
    : `The original map image, its pixels written again and not resampled, placed on the world in EPSG:3857 (Web Mercator) by ${how} of its control points,`;
  return [`${what} made with ${TOOL_NAME}${version ? ` ${version}` : ''}.`, kind === 'warped' ? beyond : null, licence ? `Licence of the image: ${licence}.` : null, attribution ? `Credit: ${attribution}.` : null].filter(Boolean).join(' ');
}

function tooBig(total, n) {
  if (total > MAX_TIFF_BYTES) throw new DataError(`This image file is ${gib(n)}. A GeoTIFF of the plain kind holds at most 4 GiB, offsets included, and the tool would write a file that other programs cannot read, so it is not made. Use the sidecar files (.aux.xml, .vrt) beside the image instead.`);
}

/**
 * An unwarped GeoTIFF of a JPEG file: a TIFF holding the file's own bytes as its one strip, with the fit's affine as the
 * ModelTransformation (EPSG:3857, PixelIsArea). `source` is a Blob (a File) or a Uint8Array; its bytes are not copied: the
 * result is `parts`, [head, source], to be joined as `new Blob(parts)` (a Blob does not copy either). `fit` is a fit with an
 * `affine` (Helmert or affine); `opts`: width and height of the image (they must be the JPEG's own), licence, attribution, version.
 * Refusals are a DataError in plain words: a fit that bends, a file that is not a baseline JPEG, a size that does not fit in 32 bits.
 * Returns { parts, size, head (Uint8Array), jpeg (the inspection) }.
 */
export async function geotiffParts(source, fit, { width, height, licence = null, attribution = null, version = null } = {}) {
  if (!fit?.affine) throw new DataError('A GeoTIFF of the image as it is can say only a fit that keeps straight lines straight (Helmert or Affine). A thin plate spline has no single transform: use the .vrt, or the web map tiles.');
  if (!finite6(fit.affine)) throw new DataError('The fit gave a position that is not a number; check the control points.');
  const n = sizeOf(source);
  if (!(n > 0)) throw new DataError('There are no image bytes to wrap.');
  const text = new TextEncoder().encode(`${describe({ fit, licence, attribution, version })}\0`);
  // The size first, before a byte is read: the head is under 1,024 bytes and the description, so this is exact to within a few hundred bytes.
  tooBig(1024 + text.length + n, n);
  const jpeg = await inspectJpeg(source);
  if (!jpeg.ok) throw new DataError(jpeg.why);
  if (width !== undefined && height !== undefined && (jpeg.width !== width || jpeg.height !== height)) throw new DataError(`This JPEG says it is ${jpeg.width} by ${jpeg.height} pixels and the tool has it as ${width} by ${height}, so it is not wrapped.`);
  const [a, b, c, d, e, f] = fit.affine;
  const samples = jpeg.components, photometric = samples === 1 ? 1 : jpeg.ycc ? 6 : 2;
  const entries = [];                                                       // [tag, type, count, values]
  const add = (tag, type, count, values) => entries.push({ tag, type, count, values });
  add(256, TYPE.LONG, 1, [jpeg.width]); add(257, TYPE.LONG, 1, [jpeg.height]);
  add(258, TYPE.SHORT, samples, Array(samples).fill(8));
  add(259, TYPE.SHORT, 1, [7]); add(262, TYPE.SHORT, 1, [photometric]);
  add(270, TYPE.ASCII, text.length, text);
  add(273, TYPE.LONG, 1, [0]);                                              // StripOffsets: set below, once the head's size is known
  add(277, TYPE.SHORT, 1, [samples]); add(278, TYPE.LONG, 1, [jpeg.height]); add(279, TYPE.LONG, 1, [n]);
  add(284, TYPE.SHORT, 1, [1]);
  if (photometric === 6) { add(530, TYPE.SHORT, 2, jpeg.sampling); add(531, TYPE.SHORT, 1, [1]); }
  add(34264, TYPE.DOUBLE, 16, [a, b, 0, c, d, e, 0, f, 0, 0, 0, 0, 0, 0, 0, 1]);
  add(34735, TYPE.SHORT, 16, [1, 1, 0, 3, 1024, 0, 1, 1, 1025, 0, 1, 1, 3072, 0, 1, 3857]);
  entries.sort((p, q) => p.tag - q.tag);
  const ifdBytes = 2 + 12 * entries.length + 4;
  let extra = 0;
  for (const en of entries) { const len = en.count * SIZE[en.type]; if (len > 4) { en.at = 8 + ifdBytes + extra; extra += len + (len & 1); } }
  const headLength = 8 + ifdBytes + extra;
  tooBig(headLength + n, n);
  entries.find((en) => en.tag === 273).values = [headLength];
  const head = new Uint8Array(headLength), dv = new DataView(head.buffer);
  head[0] = 0x49; head[1] = 0x49; dv.setUint16(2, 42, true); dv.setUint32(4, 8, true);
  dv.setUint16(8, entries.length, true);
  const put = (at, type, values) => {
    if (type === TYPE.ASCII) head.set(values, at);
    else values.forEach((v, k) => { if (type === TYPE.SHORT) dv.setUint16(at + 2 * k, v, true); else if (type === TYPE.LONG) dv.setUint32(at + 4 * k, v, true); else dv.setFloat64(at + 8 * k, v, true); });
  };
  entries.forEach((en, k) => {
    const o = 10 + 12 * k;
    dv.setUint16(o, en.tag, true); dv.setUint16(o + 2, en.type, true); dv.setUint32(o + 4, en.count, true);
    if (en.count * SIZE[en.type] > 4) { dv.setUint32(o + 8, en.at, true); put(en.at, en.type, en.values); } else put(o + 8, en.type, en.values);
  });
  return { parts: [head, source], size: headLength + n, head, jpeg };
}
