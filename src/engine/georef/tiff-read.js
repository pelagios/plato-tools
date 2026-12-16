// A TIFF reader for the map-image tool: the pixels of an ordinary (classic) TIFF, a band of rows at a time, read from a Blob or
// File with slice() so that the whole file is never in memory. Written here, not taken from a library: the one that was tried
// reads big-endian files wrongly, and the others do far more than a map scan needs (docs/plans/georeference-a-map.md, 13.4).
//
// What is read (measured of 145 real TIFFs on Wikimedia Commons: 90% are uncompressed strips, 96% uncompressed or LZW):
//   - classic TIFF, little or big endian; BigTIFF is refused in words. The first image of the file only, or the largest of those
//     not marked as a reduced-resolution copy (NewSubfileType bit 0) or a mask (bit 2): thumbnails and overviews are never the image.
//   - Compression 1 (none) and 5 (LZW, new style, with the horizontal predictor 2 for 8-bit samples), in strips or in tiles.
//   - PlanarConfiguration 1, 8 bits per sample, 1 sample (grey; WhiteIsZero is turned round), 3 (RGB) or 4 (RGB and a fourth that
//     ExtraSamples says is alpha, kept as it is: nothing is composited, and an associated alpha is not divided out).
// Refused, each in a word for the page (TiffRefusal.code, and its words in src/engine/words.js, GEOREF_WORDS.tiff): any other
// compression (JPEG, Deflate, PackBits, fax), other than 8 bits per sample, a palette, CMYK, YCbCr or Lab, separate planes, a size
// over `maxPixels`, a file cut short, strips or tiles that do not add up, an LZW stream that does not decode.
//
// Out: pixels as RGBA, bytes 0 to 255, in bands of rows from the top: onRows(y, count, rgba), where `rgba` is a Uint8ClampedArray
// that is REUSED for the next band (use it before returning). Memory is about one strip (uncompressed: at most BAND_BYTES of it
// at once, however long the strip; LZW: the strip's compressed bytes, and the same band) plus one band of output.
// The orientation tag is read (info.orientation, 1 to 8, or null) and NOT applied: the pixels are as stored, as the tool
// holds every image (src/georef/orientation.js).
//
// No page, no worker, nothing but bytes: tested in Node (test/georef-tiff.test.js), run in a worker (src/georef/tiff.worker.js).

/** The tool's own cap on pixels (src/georef/image.js, MAX_PIXELS: a test holds the two equal); the default of `maxPixels`. */
export const DEFAULT_MAX_PIXELS = 100e6;
/** The most uncompressed bytes of a strip, or rows of one, held at once (8 MB), and the most of one tile or one row of tiles (64 MB: a row of tiles is held whole, so a layout whose row is longer is refused). */
export const BAND_BYTES = 8 * 1024 * 1024, MAX_TILE_BYTES = 64e6, MAX_TILE_ROW_BYTES = 64e6;
const MAX_ENTRIES = 4096, MAX_IFDS = 64, MAX_OFFSETS = 8e6, MAX_ROW_BYTES = 64e6;
/** The longest side taken, in pixels: the most a canvas can be in Chromium and Firefox (Safari's is 16,384; a side that long is refused there by the browser, in words, as 'memory'). */
export const MAX_SIDE = 32767;

/** A TIFF this reader will not read, or cannot: `code` says which (GEOREF_WORDS.tiff.refuse), `detail` the numbers the words use. */
export class TiffRefusal extends Error {
  constructor(code, detail = {}) { super(`TIFF: ${code}`); this.name = 'TiffRefusal'; this.code = code; this.detail = detail; }
}
const refuse = (code, detail) => { throw new TiffRefusal(code, detail); };

const TYPE_SIZE = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 6: 1, 7: 1, 8: 2, 9: 4, 10: 8, 11: 4, 12: 8 };
const TAG = { subfile: 254, width: 256, length: 257, bits: 258, compression: 259, photometric: 262, stripOffsets: 273, orientation: 274, samples: 277, rowsPerStrip: 278, stripCounts: 279,
  planar: 284, predictor: 317, colourMap: 320, tileWidth: 322, tileLength: 323, tileOffsets: 324, tileCounts: 325, extra: 338, sampleFormat: 339 };

const asBlob = (src) => (src instanceof Blob ? src : new Blob([src]));
async function bytes(file, at, n) {
  if (!(at >= 0) || at + n > file.size) refuse('cut');
  const b = new Uint8Array(await file.slice(at, at + n).arrayBuffer());
  if (b.length !== n) refuse('cut');
  return b;
}

// ---- The directories ----------------------------------------------------------------------------------

/** One directory: its entries by tag, each { type, count, field: DataView of its 4-byte value field }, and where the next directory is. */
async function readDirectory(file, little, at) {
  const n = new DataView((await bytes(file, at, 2)).buffer).getUint16(0, little);
  if (n === 0 || n > MAX_ENTRIES) refuse('cut');
  const raw = await bytes(file, at + 2, n * 12 + 4), dv = new DataView(raw.buffer);
  const entries = new Map();
  for (let k = 0; k < n; k++) {
    const e = k * 12;
    entries.set(dv.getUint16(e, little), { type: dv.getUint16(e + 2, little), count: dv.getUint32(e + 4, little), at: e + 8, dv });
  }
  return { entries, next: dv.getUint32(n * 12, little) };
}
/** The values of an entry (SHORT, LONG or BYTE only) as an array of numbers; null for a tag that is absent. */
async function values(file, little, entry, limit = MAX_OFFSETS) {
  if (!entry) return null;
  const size = TYPE_SIZE[entry.type];
  if (!size || ![1, 3, 4].includes(entry.type) || entry.count < 1 || entry.count > limit) refuse('cut');
  const total = size * entry.count;
  let dv;
  if (total <= 4) dv = new DataView(entry.dv.buffer, entry.dv.byteOffset + entry.at, 4);
  else {
    const offset = entry.dv.getUint32(entry.at, little);
    dv = new DataView((await bytes(file, offset, total)).buffer);
  }
  const out = new Array(entry.count);
  for (let i = 0; i < entry.count; i++) out[i] = entry.type === 1 ? dv.getUint8(i) : entry.type === 3 ? dv.getUint16(i * 2, little) : dv.getUint32(i * 4, little);
  return out;
}
const one = async (file, little, d, tag, fallback) => ((await values(file, little, d.entries.get(tag), 1))?.[0] ?? fallback);

/**
 * What the file is, without reading its pixels: { width, height, samples, photometric, alpha (bool), compression (1 or 5),
 * predictor (1 or 2), tiled, tileWidth, tileLength, rowsPerStrip, orientation (1 to 8 or null), littleEndian, units: the
 * offsets and byte counts of the strips or tiles, and `ifd` (which image: 0 for the first) }. Throws TiffRefusal.
 * `src`: a Blob, File, ArrayBuffer or Uint8Array. `maxPixels`: the most pixels taken.
 */
export async function readTiffInfo(src, { maxPixels = DEFAULT_MAX_PIXELS } = {}) {
  const file = asBlob(src);
  if (file.size < 8) refuse('notTiff');
  const head = await bytes(file, 0, 8), little = head[0] === 0x49 && head[1] === 0x49;
  if (!little && !(head[0] === 0x4d && head[1] === 0x4d)) refuse('notTiff');
  const hv = new DataView(head.buffer), magic = hv.getUint16(2, little);
  if (magic === 43) refuse('bigTiff');
  if (magic !== 42) refuse('notTiff');
  // Every directory in the chain, each looked at once; the image is the largest of those not marked as a reduced copy or a mask.
  let at = hv.getUint32(4, little);
  // TIFF 6.0: the first directory is the image. It is the first one not marked a reduced-resolution copy (NewSubfileType bit 0) or a mask
  // (bit 2); the directories after it are never read, so one that is damaged cannot spoil it. (If every directory is marked, the first is taken.)
  const seen = new Set();
  let pick = null, first = null;
  for (let n = 0; at && n < MAX_IFDS && !seen.has(at); n++) {
    seen.add(at);
    let one1;
    try {
      const d = await readDirectory(file, little, at);
      one1 = { d, w: await one(file, little, d, TAG.width, 0), h: await one(file, little, d, TAG.length, 0), sub: await one(file, little, d, TAG.subfile, 0), k: n };
    } catch (e) { if (first && e instanceof TiffRefusal) break; throw e; }   // a later directory that is damaged is not the image
    first ??= one1;
    if (!(one1.sub & 1) && !(one1.sub & 4)) { pick = one1; break; }
    at = one1.d.next;
  }
  pick ??= first;
  if (!pick || !(pick.w > 0) || !(pick.h > 0)) refuse('noImage');
  if (pick.w > MAX_SIDE || pick.h > MAX_SIDE) refuse('side', { width: pick.w, height: pick.h });
  const d = pick.d, width = pick.w, height = pick.h;
  if (width * height > maxPixels) refuse('tooBig', { width, height });

  const compression = await one(file, little, d, TAG.compression, 1);
  if (compression !== 1 && compression !== 5) refuse('compression', { value: compression });
  if ((await one(file, little, d, TAG.planar, 1)) !== 1) refuse('planar');
  const photometric = await one(file, little, d, TAG.photometric, -1), samples = await one(file, little, d, TAG.samples, 1);
  if (photometric === 3) refuse('palette');
  if (![0, 1, 2].includes(photometric)) refuse('photometric', { value: photometric });
  let bits = (await values(file, little, d.entries.get(TAG.bits), 16)) ?? [1];
  if (bits.length === 1 && samples > 1) bits = Array(samples).fill(bits[0]);          // one value for every sample, as libtiff reads it
  if (bits.some((b) => b !== 8)) refuse('bits', { bits: bits.every((b) => b === bits[0]) ? bits[0] : bits.join(', ') });
  const grey = photometric < 2;
  if (!(grey ? samples === 1 : samples === 3 || samples === 4)) refuse('samples', { samples, photometric });
  if (bits.length !== samples) refuse('bitsCount', { bits: bits.length, samples });
  const format = (await values(file, little, d.entries.get(TAG.sampleFormat), 16)) ?? [1];
  if (format.some((f) => f !== 1)) refuse('format');
  const extra = (await values(file, little, d.entries.get(TAG.extra), 16)) ?? [];
  const alpha = samples === 4 && (extra[0] === 1 || extra[0] === 2);
  const predictor = compression === 5 ? await one(file, little, d, TAG.predictor, 1) : 1;
  if (predictor !== 1 && predictor !== 2) refuse('predictor', { value: predictor });
  const o = await one(file, little, d, TAG.orientation, null);
  const orientation = o >= 1 && o <= 8 ? o : null;
  const rowBytes = width * samples;
  if (rowBytes > MAX_ROW_BYTES) refuse('tooBig', { width, height });

  const tiled = d.entries.has(TAG.tileWidth) || d.entries.has(TAG.tileOffsets);
  const info = { width, height, samples, photometric, alpha, compression, predictor, tiled, orientation, littleEndian: little, ifd: pick.k, rowBytes };
  if (tiled) {
    const tw = await one(file, little, d, TAG.tileWidth, 0), tl = await one(file, little, d, TAG.tileLength, 0);
    if (!(tw > 0) || !(tl > 0) || tw * tl * samples > MAX_TILE_BYTES || tl * rowBytes > MAX_TILE_ROW_BYTES) refuse('tileSize', { tileWidth: tw, tileLength: tl });
    const offsets = await values(file, little, d.entries.get(TAG.tileOffsets)), counts = await values(file, little, d.entries.get(TAG.tileCounts));
    const n = Math.ceil(width / tw) * Math.ceil(height / tl);
    if (!offsets || offsets.length !== n || (counts && counts.length !== n) || (compression === 5 && !counts)) refuse('unitCount', { found: offsets?.length ?? 0, expected: n, what: 'tiles' });
    Object.assign(info, { tileWidth: tw, tileLength: tl, offsets, counts });
  } else {
    const rpsRaw = await one(file, little, d, TAG.rowsPerStrip, height), rps = Math.min(rpsRaw || height, height);
    const offsets = await values(file, little, d.entries.get(TAG.stripOffsets)), counts = await values(file, little, d.entries.get(TAG.stripCounts));
    const n = Math.ceil(height / rps);
    if (!offsets || offsets.length !== n || (counts && counts.length !== n)) refuse('unitCount', { found: offsets?.length ?? 0, expected: n, what: 'strips' });
    // One strip with no byte count (some writers leave it out): it runs to the end of the file, which is as long as it can be.
    if (!counts && compression === 5 && n !== 1) refuse('unitCount', { found: 0, expected: n, what: 'strip byte counts' });
    Object.assign(info, { rowsPerStrip: rps, offsets, counts: counts ?? (compression === 5 ? [Math.min(file.size - offsets[0], Math.floor(Math.min(rps, height) * rowBytes * 1.5) + 16)] : null) });
  }
  validateUnits(info, file.size);
  return info;
}

/** The uncompressed bytes of strip or tile k. */
const expectedOf = (info, k) => (info.tiled ? info.tileWidth * info.tileLength * info.samples : Math.min(info.rowsPerStrip, info.height - k * info.rowsPerStrip) * info.rowBytes);
/**
 * Every strip's or tile's place and size checked against the file, BEFORE anything is allocated or read: where it lies must be inside
 * the file; an uncompressed one must be as long as its rows say; an LZW one must have a byte count that its output can come from
 * (a code is at most 12 bits and gives at least a byte, and at most 4,096), and all together they cannot be longer than the file.
 */
function validateUnits(info, size) {
  let total = 0;
  for (let k = 0; k < info.offsets.length; k++) {
    const need = expectedOf(info, k), at = info.offsets[k], count = info.counts?.[k];
    if (info.compression === 1) {
      if (at + need > size || (count !== undefined && count < need)) refuse('cut');
    } else {
      if (!(count > 0) || at + count > size) refuse('cut');
      if (count > need * 1.5 + 16 || need > count * 4096 + 64) refuse('corrupt', { why: 'count' });
      total += count;
      if (total > size) refuse('cut');
    }
  }
}

// ---- LZW ----------------------------------------------------------------------------------------------

const CLEAR = 256, EOI = 257, LZW_CHUNK = 1 << 20;
/**
 * Decode one LZW stream (TIFF's: new style, most significant bit first, a code one wider a code early) of `src`, handing
 * the output on in chunks to emit(Uint8Array) (copy it: it is reused), and stopping at `expected` bytes, which is the strip's size,
 * however much more the stream holds. A stream that ends before that, or has a code that is not in its table, throws TiffRefusal
 * 'corrupt'; every code takes at least nine input bits, so it ends. Old-style streams (a first byte 0 and a second with the low bit set) are refused.
 */
export function lzwDecode(src, expected, emit) {
  if (src.length >= 2 && src[0] === 0 && (src[1] & 1)) refuse('lzwOld');
  const prefix = new Uint16Array(4096), suffix = new Uint8Array(4096), first = new Uint8Array(4096), length = new Uint16Array(4096);
  for (let i = 0; i < 256; i++) { suffix[i] = i; first[i] = i; length[i] = 1; }
  const buf = new Uint8Array(LZW_CHUNK + 4096);
  let next = 258, width = 9, prev = -1, bitBuf = 0, bitCount = 0, ip = 0, op = 0, produced = 0;
  while (produced < expected) {
    while (bitCount < width) {
      if (ip >= src.length) refuse('corrupt', { why: 'ended' });
      bitBuf = ((bitBuf << 8) | src[ip++]) & 0xfffff; bitCount += 8;
    }
    const code = (bitBuf >> (bitCount - width)) & ((1 << width) - 1);
    bitCount -= width; bitBuf &= (1 << bitCount) - 1;
    if (code === EOI) refuse('corrupt', { why: 'ended' });
    if (code === CLEAR) { next = 258; width = 9; prev = -1; continue; }
    let at;                                                    // the table entry whose string is written
    if (prev === -1) {
      if (code > 255) refuse('corrupt', { why: 'code' });
      at = code;
    } else {
      if (code > next) refuse('corrupt', { why: 'code' });
      at = code;
      if (next < 4096) {                                       // a full table is not added to (the writer clears it)
        prefix[next] = prev; suffix[next] = first[code < next ? code : prev]; first[next] = first[prev]; length[next] = length[prev] + 1;
        next++;
        if (next === 511) width = 10; else if (next === 1023) width = 11; else if (next === 2047) width = 12;
      }
    }
    let len = length[at], c = at;
    for (let k = len - 1; k >= 0; k--) { buf[op + k] = suffix[c]; c = prefix[c]; }
    prev = code;
    if (len > expected - produced) len = expected - produced;
    op += len; produced += len;
    if (op >= LZW_CHUNK) { emit(buf.subarray(0, op)); op = 0; }
  }
  if (op) emit(buf.subarray(0, op));
}

// ---- Rows ---------------------------------------------------------------------------------------------

/** Takes decoded bytes in any lengths and gives them back as whole rows, with the horizontal predictor undone: onRows(firstRow, count, bytes). */
class RowSink {
  constructor(rowBytes, samples, predictor, maxBytes, onRows) {
    this.rowBytes = rowBytes; this.samples = samples; this.predictor = predictor; this.onRows = onRows;
    this.bandRows = Math.max(1, Math.floor(maxBytes / rowBytes));
    this.band = null;
  }
  start(rows, y0) { this.rows = rows; this.y = y0; this.left = rows; this.fill = 0; }
  push(chunk) {
    const { rowBytes } = this;
    let at = 0;
    while (at < chunk.length && this.left > 0) {
      const room = Math.min(this.bandRows, this.left) * rowBytes;
      if (!this.band) this.band = new Uint8Array(this.bandRows * rowBytes);
      const take = Math.min(chunk.length - at, room - this.fill);
      this.band.set(chunk.subarray(at, at + take), this.fill);
      this.fill += take; at += take;
      if (this.fill === room) this.flush();
    }
  }
  flush() {
    const n = this.fill / this.rowBytes;
    if (this.predictor === 2) {
      const { samples: s, rowBytes } = this, b = this.band;
      for (let r = 0; r < n; r++) for (let x = r * rowBytes + s, end = (r + 1) * rowBytes; x < end; x++) b[x] = (b[x] + b[x - s]) & 255;
    }
    this.onRows(this.y, n, this.band.subarray(0, this.fill));
    this.y += n; this.left -= n; this.fill = 0;
  }
  /** Every row the unit should have had has come. */
  finish() { if (this.left > 0) refuse('corrupt', { why: 'short' }); }
}

/** The pixels of `native` rows (n of them, `width` wide, `samples` a pixel) as RGBA into `out`. */
function toRgba(native, n, info, out) {
  const { width, samples, photometric, alpha } = info, count = n * width;
  if (samples === 1) {
    const flip = photometric === 0;
    for (let i = 0, o = 0; i < count; i++, o += 4) { const v = flip ? 255 - native[i] : native[i]; out[o] = v; out[o + 1] = v; out[o + 2] = v; out[o + 3] = 255; }
  } else if (samples === 3) {
    for (let i = 0, p = 0, o = 0; i < count; i++, p += 3, o += 4) { out[o] = native[p]; out[o + 1] = native[p + 1]; out[o + 2] = native[p + 2]; out[o + 3] = 255; }
  } else {
    for (let i = 0, p = 0, o = 0; i < count; i++, p += 4, o += 4) { out[o] = native[p]; out[o + 1] = native[p + 1]; out[o + 2] = native[p + 2]; out[o + 3] = alpha ? native[p + 3] : 255; }
  }
}

/** One unit's decoded bytes (a strip's or a tile's) into `sink`: read raw in pieces, or LZW decoded. */
async function unitInto(file, info, k, expected, sink) {
  const at = info.offsets[k];
  if (info.compression === 1) {
    if (at + expected > file.size) refuse('cut');
    for (let done = 0; done < expected; done += BAND_BYTES) sink.push(await bytes(file, at + done, Math.min(BAND_BYTES, expected - done)));
  } else {
    const count = info.counts[k];
    if (!(count > 0) || at + count > file.size) refuse('cut');
    lzwDecode(await bytes(file, at, count), expected, (chunk) => sink.push(chunk));
  }
  sink.finish();
}

/**
 * Read every row of the image, a band at a time from the top: onRows(y, count, rgba) (see the top of this file). `info`: readTiffInfo's.
 * `signal`: an AbortSignal (checked between strips and tiles; the reading ends with its reason). `onProgress(rowsDone, rows)`.
 */
export async function readTiffRows(src, info, onRows, { signal, onProgress } = {}) {
  const file = asBlob(src), { width, height, samples, rowBytes } = info;
  const check = () => { if (signal?.aborted) throw signal.reason ?? new DOMException('aborted', 'AbortError'); };
  let rgba = null;
  const out = (y, n, native) => {
    if (!rgba || rgba.length < n * width * 4) rgba = new Uint8ClampedArray(Math.max(n, 1) * width * 4);
    toRgba(native, n, info, rgba);
    onRows(y, n, rgba.subarray(0, n * width * 4));
    onProgress?.(y + n, height);
  };
  if (!info.tiled) {
    const sink = new RowSink(rowBytes, samples, info.predictor, BAND_BYTES, out);
    for (let k = 0; k < info.offsets.length; k++) {
      check();
      const y0 = k * info.rowsPerStrip, rows = Math.min(info.rowsPerStrip, height - y0);
      sink.start(rows, y0);
      await unitInto(file, info, k, rows * rowBytes, sink);
    }
    return;
  }
  const { tileWidth: tw, tileLength: tl } = info, across = Math.ceil(width / tw), down = Math.ceil(height / tl), tileRow = tw * samples;
  const band = new Uint8Array(tl * rowBytes);
  let x0 = 0, copy = 0, rows = 0;
  const sink = new RowSink(tileRow, samples, info.predictor, tw * tl * samples, (y, n, got) => {
    for (let r = 0; r < n; r++) if (y + r < rows) band.set(got.subarray(r * tileRow, r * tileRow + copy), (y + r) * rowBytes + x0 * samples);
  });
  for (let tr = 0; tr < down; tr++) {
    const y0 = tr * tl;
    rows = Math.min(tl, height - y0);
    for (let tc = 0; tc < across; tc++) {
      check();
      x0 = tc * tw; copy = Math.min(tw, width - x0) * samples;
      sink.start(tl, 0);
      await unitInto(file, info, tr * across + tc, tw * tl * samples, sink);
    }
    out(y0, rows, band.subarray(0, rows * rowBytes));
  }
}

/** The whole of it, for a caller that wants the information and the rows in one call: { info }; onRows as readTiffRows. */
export async function readTiff(src, onRows, { maxPixels, signal, onProgress } = {}) {
  const info = await readTiffInfo(src, { maxPixels });
  await readTiffRows(src, info, onRows, { signal, onProgress });
  return info;
}
