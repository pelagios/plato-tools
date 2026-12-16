// The map-image tool: a tiled, Deflate-compressed GeoTIFF written a tile at a time (slice B of docs/plans/georeference-a-map.md,
// 14.10). Pure: bytes in, bytes out through a `write` the caller gives, so that the order of work and every refusal can be
// tested without a browser. The page's worker (src/georef/geotiff.worker.js) gives it the pixels (a tile at a time, drawn from
// the decoded image or from the warp) and a file in the browser's private storage.
//
//   writeTiledTiff({ width, height, samples, geo, description, tileAt, digest, write, ... })   the whole file, tile by tile
//   verifyTiff(read, size, expect)                                                              the gate: the file as kept, read again
//   tiffBudget({ gridTiles, dataTiles, samples, textBytes })                                    the most bytes the file can take (worst case)
//   warpedGrid(plan)                                                                            the raster of one zoom's tiles: size, origin, pixel size
//   largestFittingZoom(mesh, from, samples, limit)                                              the highest zoom, not above `from`, whose file is certain to fit
//
// The file: a classic little-endian TIFF, one directory, TILES of 256 by 256 (so that a web map tile is a TIFF tile, and a GIS reads
// a window without decoding the rest), Compression 8 (Adobe Deflate: a zlib stream, made by the browser's CompressionStream),
// Predictor 2 (each sample's difference from its left neighbour: scans and flat map colour compress far better), 8 bits, RGB, or RGBA
// with the alpha as ExtraSamples 2 (unassociated). A tile that is not on the map (outside the warped sheet) is ONE compressed
// transparent tile that every such position points at, so the file does not grow with the empty space. Georeferenced as geotiff.js
// does it: either by a ModelTransformation matrix (the image as it is: turned or sheared as the fit is) or by a tiepoint and a pixel
// scale (the warped raster: north up), EPSG:3857, PixelIsArea.
//
// Offsets in a classic TIFF are 32 bits and WRAP SILENTLY past 4 GiB: so the size is bounded BEFORE the work (tiffBudget, the
// worst case a deflate stream can take) and again as it is written. BigTIFF (64-bit offsets) is NOT written: a file that would not
// fit is refused in words, with the zoom that would.
import { TILE, EXT_METRES, tileOf, tilePlan } from './warp.js';

/** The largest classic TIFF written: every offset must be below 2^32. (Equal to geotiff.js's: a test holds them so.) */
export const MAX_TIFF_BYTES = 2 ** 32 - 1;

/** A refusal in plain words (the page shows its message). */
export class TiffRefusal extends Error { constructor(message) { super(message); this.name = 'TiffRefusal'; } }
const gib = (n) => `${(n / 2 ** 30).toFixed(2)} GiB`;

/** The most bytes a zlib stream of n bytes can take (zlib's own bound, and a little over): what a tile can never exceed. */
export const zlibWorst = (n) => n + (n >> 12) + (n >> 14) + (n >> 25) + 13 + 64;

/**
 * The most bytes a file of these tiles can take, whatever is in them: the head (header, tags, the description and one 4-byte
 * offset and one 4-byte count for each tile of the grid), every distinct tile at its worst, and the one empty tile.
 * `gridTiles` is the tiles of the grid, `dataTiles` how many of them hold pixels (the rest are the one empty tile).
 */
export function tiffBudget({ gridTiles, dataTiles = gridTiles, samples, textBytes = 600 }) {
  const raw = TILE * TILE * samples;
  return 8 + 2 + 12 * 20 + 4 + 1024 + textBytes + 8 * gridTiles + dataTiles * (zlibWorst(raw) + 1) + (dataTiles < gridTiles ? zlibWorst(raw) + 1 : 0);
}

/** Refuses, in words, a file that could take more than a classic TIFF can address. `what` says what is too big; `hint` what to do. */
export function checkBudget(bytes, what, hint) {
  if (bytes > MAX_TIFF_BYTES) throw new TiffRefusal(`${what} could take up to ${gib(bytes)} in the worst case, and a GeoTIFF of the plain kind holds at most 4 GiB (its offsets are 32 bits and would wrap silently into a file other programs cannot read), so it is not made.${hint ? ` ${hint}` : ''}`);
}

/** The length in bytes of a text as UTF-8 (what a TIFF ASCII tag takes), for the budget. */
export const utf8Length = (text) => new TextEncoder().encode(String(text ?? '')).length;

/**
 * The image the worker decoded against what the page asked for, before a byte is written: the size the fit was made for (the page may have
 * taken another image meanwhile) and a fit of six numbers. Throws a TiffRefusal in words; `a` is { width, height } of the decoded image.
 */
export function checkFlatInput(a, { width, height, affine }) {
  if (a.width !== width || a.height !== height) throw new TiffRefusal('The image is not the size the fit was made for, so nothing was written.');
  if (!Array.isArray(affine) || affine.length !== 6 || !affine.every(Number.isFinite)) throw new TiffRefusal('The fit gave a position that is not a number, so nothing was written; check the control points.');
}

/**
 * The raster of the tiles the plan covers at its one zoom (warp.js, tilePlan): the smallest rectangle of whole tiles that holds
 * every tile with pixels. { x0, y0 (the first tile), nx, ny (tiles across and down), width, height (pixels), res (metres to a
 * pixel), originX, originY (EPSG:3857 metres of the raster's top left CORNER), data (how many tiles hold pixels) }.
 */
export function warpedGrid(plan) {
  if (!plan?.exact || !plan.leaves?.size) throw new TiffRefusal('There is nothing to draw: the fit puts no part of the image on the map.');
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const key of plan.leaves.keys()) { const [x, y] = tileOf(key, plan.z); if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  const nx = x1 - x0 + 1, ny = y1 - y0 + 1;
  return { x0, y0, nx, ny, width: nx * TILE, height: ny * TILE, res: plan.res, originX: -EXT_METRES + x0 * TILE * plan.res, originY: EXT_METRES - y0 * TILE * plan.res, data: plan.leaves.size };
}

/** The most tiles of the grid a warped file may have, as a multiple of the cap on tiles that hold pixels (a turned sheet leaves empty corners). */
export const GRID_FACTOR = 16;

/**
 * What a warped file of this plan is certain to take at most, and whether the plan may be made at all: `tooMany` (more tiles with pixels
 * than `limit`) and `tooWide` (a grid of more than GRID_FACTOR times `limit` tiles: a long thin sheet turned across the map) are separate reasons.
 */
export function warpedBudget(plan, samples, limit, textBytes) {
  const g = warpedGrid(plan), tooMany = g.data > limit, tooWide = g.nx * g.ny > GRID_FACTOR * limit;
  return { grid: g, bytes: tiffBudget({ gridTiles: g.nx * g.ny, dataTiles: g.data, samples, textBytes }), tooMany, tooWide };
}

/**
 * The highest zoom, not above `from` and not below `min` (the lowest the page offers), at which a warped file is certain to fit in 4 GiB
 * (and within `limit` tiles), or null when none does. `mesh` is warp.js's forward mesh. Each zoom lower has about a quarter as many tiles.
 */
export function largestFittingZoom(mesh, from, samples, limit, min = 0) {
  for (let z = from; z >= min; z--) {
    const plan = tilePlan(mesh, z, { limit });
    if (!plan.exact) continue;
    const b = warpedBudget(plan, samples, limit);
    if (!b.tooMany && !b.tooWide && b.bytes <= MAX_TIFF_BYTES) return z;
  }
  return null;
}

// ---- Pixels to a compressed tile ------------------------------------------------------------------------

/** Predictor 2 for 8-bit samples, in place: each byte of a row becomes its difference from the same sample of the pixel to its left. */
export function predict(buf, rowBytes, samples) {
  for (let row = 0; row + rowBytes <= buf.length; row += rowBytes) {
    for (let i = rowBytes - 1; i >= samples; i--) buf[row + i] = (buf[row + i] - buf[row + i - samples]) & 255;
  }
  return buf;
}

/** A zlib stream of the bytes (TIFF Compression 8), made by the browser's own CompressionStream('deflate'). */
export async function zlib(bytes) {
  const cs = new CompressionStream('deflate');
  const w = cs.writable.getWriter();
  const fed = (async () => { await w.write(bytes); await w.close(); })();
  const out = new Uint8Array(await new Response(cs.readable).arrayBuffer());
  await fed;
  return out;
}

// ---- The file --------------------------------------------------------------------------------------------

const TYPE = { ASCII: 2, SHORT: 3, LONG: 4, DOUBLE: 12 }, SIZE = { 2: 1, 3: 2, 4: 4, 12: 8 };
const GEO_KEYS = [1, 1, 0, 3, 1024, 0, 1, 1, 1025, 0, 1, 1, 3072, 0, 1, 3857];     // projected, PixelIsArea, EPSG:3857

/** The tags of the file, in increasing order, as [tag, type, count, values]. `geo` is { matrix: [16 numbers] } or { origin: [x, y], pixel: [dx, dy] }. */
function tagsOf({ width, height, samples, geo, text, offsets, counts }) {
  const t = [];
  t.push([256, TYPE.LONG, 1, [width]], [257, TYPE.LONG, 1, [height]], [258, TYPE.SHORT, samples, Array(samples).fill(8)], [259, TYPE.SHORT, 1, [8]], [262, TYPE.SHORT, 1, [2]]);
  if (text) t.push([270, TYPE.ASCII, text.length, text]);
  t.push([277, TYPE.SHORT, 1, [samples]], [284, TYPE.SHORT, 1, [1]], [317, TYPE.SHORT, 1, [2]], [322, TYPE.LONG, 1, [TILE]], [323, TYPE.LONG, 1, [TILE]],
    [324, TYPE.LONG, offsets.length, offsets], [325, TYPE.LONG, counts.length, counts]);
  if (samples === 4) t.push([338, TYPE.SHORT, 1, [2]]);
  if (geo.matrix) t.push([34264, TYPE.DOUBLE, 16, geo.matrix]);
  else t.push([33550, TYPE.DOUBLE, 3, [geo.pixel[0], geo.pixel[1], 0]], [33922, TYPE.DOUBLE, 6, [0, 0, 0, geo.origin[0], geo.origin[1], 0]]);
  t.push([34735, TYPE.SHORT, GEO_KEYS.length, GEO_KEYS]);
  return t.sort((p, q) => p[0] - q[0]);
}

/**
 * The directory of tags, laid out to be written at byte `at`: { bytes, size }. Values of more than four bytes follow the
 * entries, each on an even offset.
 */
function directory(spec, at) {
  const tags = tagsOf(spec), ifd = 2 + 12 * tags.length + 4;
  let extra = 0;
  for (const [, ty, n] of tags) { const len = n * SIZE[ty]; if (len > 4) extra += len + (len & 1); }
  const bytes = new Uint8Array(ifd + extra), dv = new DataView(bytes.buffer);
  dv.setUint16(0, tags.length, true);
  let ex = ifd;
  const put = (o, ty, vals) => vals.forEach((v, k) => { if (ty === TYPE.ASCII) bytes[o + k] = v; else if (ty === TYPE.SHORT) dv.setUint16(o + 2 * k, v, true); else if (ty === TYPE.LONG) dv.setUint32(o + 4 * k, v, true); else dv.setFloat64(o + 8 * k, v, true); });
  tags.forEach(([tag, ty, n, vals], k) => {
    const o = 2 + 12 * k, len = n * SIZE[ty];
    dv.setUint16(o, tag, true); dv.setUint16(o + 2, ty, true); dv.setUint32(o + 4, n, true);
    if (len > 4) { dv.setUint32(o + 8, at + ex, true); put(ex, ty, vals); ex += len + (len & 1); } else put(o + 8, ty, vals);
  });
  return { bytes, size: bytes.length };
}

/**
 * Write a tiled GeoTIFF. `tileAt(tx, ty)` (may be a promise) gives the raw pixels of the tile at that place in the grid, 256 * 256 *
 * samples bytes, rows from the top (an edge tile is padded; the padding is the caller's: zeros), or null when the tile is empty
 * (transparent: needs samples === 4). It may reuse its buffer: it is differenced in place and compressed before the next call.
 * `write(bytes)` appends to the file (a short write is the caller's to throw). `digest(bytes)` is a SHA-256 in hexadecimal (may be a
 * promise). `onProgress({ done, total })` every `every` tiles; `cancelled()` true to stop (throws `cancel()`'s error).
 * Returns { size, tiles: [{ offset, length, sha }] (one per grid position, row by row; an empty tile is the same object every time),
 * header (8 bytes: to be written at offset 0 once the rest is down), nx, ny, ifdAt }.
 */
export async function writeTiledTiff({ width, height, samples, geo, description = null, dataTiles = null, tileAt, digest, write, onProgress = () => {}, cancelled = () => false, cancel = () => new Error('cancelled'), every = 10 }) {
  if (samples !== 3 && samples !== 4) throw new TiffRefusal('A GeoTIFF is written with three colour bands, or four with see-through.');
  if (!(width > 0) || !(height > 0)) throw new TiffRefusal('The size of the picture is not known.');
  const nx = Math.ceil(width / TILE), ny = Math.ceil(height / TILE), total = nx * ny, text = description ? new TextEncoder().encode(`${description}\0`) : null;
  checkBudget(tiffBudget({ gridTiles: total, dataTiles: dataTiles ?? total, samples, textBytes: text?.length ?? 0 }), 'This GeoTIFF', 'Use the web map tiles, or the sidecar files beside the image.');
  const tiles = [];
  let pos = 0, empty = null;
  const out = (bytes) => { write(bytes); pos += bytes.length; };
  const room = (n) => { if (pos + n > MAX_TIFF_BYTES - 16384) throw new TiffRefusal(`The file passed 4 GiB while it was written, which a GeoTIFF of the plain kind cannot address, so it is not made. ${gib(pos)} had been written.`); };
  out(new Uint8Array(8));                                                       // the header, put at 0 last
  const put = async (bytes) => {
    room(bytes.length + 1);
    const t = { offset: pos, length: bytes.length, sha: await digest(bytes) };
    out(bytes); if (pos & 1) out(new Uint8Array(1));
    return t;
  };
  for (let ty = 0; ty < ny; ty++) {
    for (let tx = 0; tx < nx; tx++) {
      if (cancelled()) throw cancel();
      const raw = await tileAt(tx, ty);
      if (raw === null) {
        if (samples !== 4) throw new TiffRefusal('A tile with no pixels needs an alpha band.');
        empty ??= await put(await zlib(new Uint8Array(TILE * TILE * 4)));
        tiles.push(empty);
      } else {
        if (raw.length !== TILE * TILE * samples) throw new TiffRefusal('A tile is not the size it should be.');
        tiles.push(await put(await zlib(predict(raw, TILE * samples, samples))));
      }
      if (tiles.length % every === 0 || tiles.length === total) onProgress({ done: tiles.length, total });
    }
  }
  const at = pos + (pos & 1);
  const spec = { width, height, samples, geo, text, offsets: tiles.map((t) => t.offset), counts: tiles.map((t) => t.length) };
  const dir = directory(spec, at);
  if (at + dir.size > MAX_TIFF_BYTES) throw new TiffRefusal('The file passed 4 GiB with its directory, so it is not made.');
  if (pos & 1) out(new Uint8Array(1));
  out(dir.bytes);
  const header = new Uint8Array(8);
  header.set([0x49, 0x49, 42, 0]); new DataView(header.buffer).setUint32(4, at, true);
  return { size: pos, tiles, header, nx, ny, ifdAt: at };
}

/** The bytes a zlib stream unpacks to, as a length, or -1 when it is not a whole valid stream. */
export async function inflatedLength(bytes) {
  try {
    const ds = new DecompressionStream('deflate');
    const w = ds.writable.getWriter();
    const fed = (async () => { await w.write(bytes); await w.close(); })().catch(() => {});
    const n = (await new Response(ds.readable).arrayBuffer()).byteLength;
    await fed;
    return n;
  } catch { return -1; }
}

/**
 * The gate: the file as kept, read again. `read(offset, length)` gives bytes (may be a promise); `size` its length; `expect` is what was
 * written: { size, width, height, samples, geo, description, tiles (from writeTiledTiff), ifdAt, digest }. Reads the header and the directory
 * as any reader would and holds every entry to what was meant (its tag, in the order a TIFF needs, its type, its count and its value; every
 * value kept outside the entry on an even offset; no second directory), then reads every DISTINCT tile once, holds its stored bytes to the
 * SHA-256 taken when it was made, and unpacks it (unless `inflate` is false) to see that it is a whole zlib stream of exactly one tile of
 * pixels. Returns { checked (distinct tiles), bad: [text] }; only { bad: [] } is a file to offer.
 */
export async function verifyTiff(read, size, expect, { inflate = true } = {}) {
  const bad = [];
  let checked = 0;
  const no = (why) => { bad.push(why); return { checked, bad }; };
  if (size !== expect.size) return no('the file is not as long as the file written');
  const head = new Uint8Array(await read(0, 8)), hv = new DataView(head.buffer, head.byteOffset, 8);
  if (head[0] !== 0x49 || head[1] !== 0x49 || hv.getUint16(2, true) !== 42) return no('the file does not begin as a TIFF does');
  const at = hv.getUint32(4, true);
  if (at !== expect.ifdAt || at % 2) return no('the directory is not where it was written');
  const two = new Uint8Array(await read(at, 2)), n = two[0] | (two[1] << 8);
  const ent = new Uint8Array(await read(at + 2, 12 * n + 4)), ev = new DataView(ent.buffer, ent.byteOffset, ent.byteLength);
  const found = [];
  for (let k = 0; k < n; k++) {
    const tag = ev.getUint16(12 * k, true), type = ev.getUint16(12 * k + 2, true), count = ev.getUint32(12 * k + 4, true), len = (SIZE[type] ?? 0) * count;
    let raw;
    if (len <= 4) raw = ent.subarray(12 * k + 8, 12 * k + 8 + len);
    else {
      const where = ev.getUint32(12 * k + 8, true);
      if (where % 2) bad.push(`the value of tag ${tag} is not on an even offset`);
      if (where + len > size) { bad.push(`the value of tag ${tag} lies outside the file`); continue; }
      raw = new Uint8Array(await read(where, len));
    }
    const dv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength), v = [];
    for (let j = 0; j < count; j++) v.push(type === TYPE.SHORT ? dv.getUint16(2 * j, true) : type === TYPE.LONG ? dv.getUint32(4 * j, true) : type === TYPE.DOUBLE ? dv.getFloat64(8 * j, true) : raw[j]);
    found.push([tag, type, count, v]);
  }
  if (ev.getUint32(12 * n, true) !== 0) bad.push('there is a second directory');
  const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
  const want = tagsOf({ ...expect, text: expect.description ? new TextEncoder().encode(`${expect.description}\0`) : null, offsets: expect.tiles.map((t) => t.offset), counts: expect.tiles.map((t) => t.length) });
  if (want.length !== found.length) bad.push(`the directory has ${found.length} tags where ${want.length} were written`);
  want.forEach(([tag, type, count, vals], i) => {
    const f = found[i];
    if (!f || f[0] !== tag) bad.push(`tag ${tag} is not where it was written (the tags are out of order or missing)`);
    else if (f[1] !== type || f[2] !== count) bad.push(`tag ${tag} is not of the type and count that were written`);
    else if (!same(f[3], Array.from(vals))) bad.push(`tag ${tag} is not what was written`);
  });
  if (bad.length) return { checked, bad };
  const seen = new Set(), tileBytes = TILE * TILE * expect.samples;
  for (const t of expect.tiles) {
    if (seen.has(t.offset)) continue;
    seen.add(t.offset);
    if (t.offset % 2) { bad.push(`the tile at ${t.offset} is not on an even offset`); continue; }
    if (t.offset + t.length > size) { bad.push('a tile lies outside the file'); continue; }
    const bytes = new Uint8Array(await read(t.offset, t.length));
    if ((await expect.digest(bytes)) !== t.sha) { bad.push(`the tile at ${t.offset} is not the tile that was made`); continue; }
    if (inflate && (await inflatedLength(bytes)) !== tileBytes) { bad.push(`the tile at ${t.offset} does not unpack to a whole tile`); continue; }
    checked++;
  }
  return { checked, bad };
}
