// A small TIFF writer for the tests (not a test file itself: test/*.test.js are the ones run). It makes classic TIFFs, little or big
// endian, in strips or tiles, uncompressed or LZW (with the horizontal predictor), of 1, 3 or 4 samples of 8 bits, and with whatever
// tags a test wants to get wrong. Its LZW encoder follows libtiff's (the code widens when the table reaches 512 entries, a clear at 4094),
// and is cross-checked against files made by libtiff through Pillow (test/fixtures/georef/tiff/README.md).
// It shares nothing with src/engine/georef/tiff-read.js, so that the reader is not tested against its own mistakes.

const SIZE = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 8: 2 };

/** The pixels of a test picture: a repeatable gradient with some noise-free structure, `samples` bytes a pixel, row by row. */
export function picture(width, height, samples, seed = 1) {
  const a = new Uint8Array(width * height * samples);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) for (let s = 0; s < samples; s++) {
    a[(y * width + x) * samples + s] = (x * (3 + s) + y * (5 + seed) + ((x * y) >> 3) * (s + 1) + seed * 17) & 255;
  }
  return a;
}

/** LZW as TIFF writes it. */
export function lzwEncode(data) {
  const out = [];
  let acc = 0, nacc = 0;
  const put = (code, width) => { acc = (acc << width) | code; nacc += width; while (nacc >= 8) { out.push((acc >> (nacc - 8)) & 255); nacc -= 8; } acc &= (1 << nacc) - 1; };
  let width = 9, next = 258, dict = new Map();
  const bump = () => {
    if (next === 4094) { put(256, width); width = 9; next = 258; dict = new Map(); } else if (next > (1 << width) - 1) width++;
  };
  put(256, width);
  if (data.length) {
    let cur = data[0];
    for (let i = 1; i < data.length; i++) {
      const key = cur * 256 + data[i], hit = dict.get(key);
      if (hit !== undefined) { cur = hit; continue; }
      put(cur, width); dict.set(key, next++); bump();
      cur = data[i];
    }
    put(cur, width); next++; bump();
  }
  put(257, width);
  if (nacc) out.push((acc << (8 - nacc)) & 255);
  return Uint8Array.from(out);
}

function differenced(bytes, rowBytes, samples) {
  const out = Uint8Array.from(bytes);
  for (let r = 0; r * rowBytes < out.length; r++) for (let x = (r + 1) * rowBytes - 1; x >= r * rowBytes + samples; x--) out[x] = (bytes[x] - bytes[x - samples]) & 255;
  return out;
}

/**
 * One image's directory spec: { width, height, samples, pixels (native samples, width * height * samples bytes), compression (1 or 5), predictor (1 or 2),
 * rowsPerStrip, tile: { width, length }, photometric (default 1 for one sample, else 2), extraSamples, orientation, subfile, bits, planar, sampleFormat,
 * tags: [[tag, type, [values]]] (added, or replacing), drop: [tags left out], mutate(units) (a chance to damage the data) }.
 */
function unitsOf(s) {
  const { width, height, samples, pixels } = s, rowBytes = width * samples, compression = s.compression ?? 1;
  const encode = (bytes, rb) => (compression === 5 ? lzwEncode(s.predictor === 2 ? differenced(bytes, rb, samples) : bytes) : bytes);
  const units = [];
  if (s.tile) {
    const { width: tw, length: tl } = s.tile;
    for (let ty = 0; ty < Math.ceil(height / tl); ty++) for (let tx = 0; tx < Math.ceil(width / tw); tx++) {
      const t = new Uint8Array(tw * tl * samples);
      for (let r = 0; r < tl; r++) { const y = ty * tl + r; if (y >= height) break; for (let x = 0; x < tw; x++) { const px = tx * tw + x; if (px >= width) break; for (let c = 0; c < samples; c++) t[(r * tw + x) * samples + c] = pixels[(y * width + px) * samples + c]; } }
      units.push(encode(t, tw * samples));
    }
  } else {
    const rps = s.rowsPerStrip ?? height;
    for (let y = 0; y < height; y += rps) { const n = Math.min(rps, height - y); units.push(encode(pixels.subarray(y * rowBytes, (y + n) * rowBytes), rowBytes)); }
  }
  return units;
}

/** The bytes of a TIFF of one or more images (directories) in the order given. `little`: byte order. */
export function buildTiff(specs, { little = true, header = 42 } = {}) {
  const parts = [], head = new Uint8Array(8), hv = new DataView(head.buffer);
  head[0] = head[1] = little ? 0x49 : 0x4d; hv.setUint16(2, header, little);
  parts.push(head);
  let size = 8;
  const place = (bytes) => { const at = size; parts.push(bytes); size += bytes.length; if (size & 1) { parts.push(new Uint8Array(1)); size++; } return at; };
  const packed = (type, vals) => { const b = new Uint8Array(SIZE[type] * vals.length), v = new DataView(b.buffer); vals.forEach((x, i) => { if (type === 3 || type === 8) v.setUint16(i * 2, x, little); else if (type === 4) v.setUint32(i * 4, x, little); else v.setUint8(i, x); }); return b; };
  const dirs = specs.map((s) => {
    const units = unitsOf(s);
    s.mutate?.(units);
    const offsets = units.map((u) => place(u)), counts = units.map((u) => u.length), samples = s.samples;
    const t = new Map();
    const set = (tag, type, vals) => t.set(tag, [type, vals]);
    if (s.subfile !== undefined) set(254, 4, [s.subfile]);
    set(256, s.wide ? 4 : 3, [s.width]); set(257, s.wide ? 4 : 3, [s.height]);
    set(258, 3, s.bits ?? Array(samples).fill(8));
    set(259, 3, [s.compression ?? 1]);
    set(262, 3, [s.photometric ?? (samples === 1 ? 1 : 2)]);
    if (s.tile) { set(322, 3, [s.tile.width]); set(323, 3, [s.tile.length]); set(324, 4, offsets); set(325, 4, counts); } else { set(273, 4, offsets); set(278, 4, [s.rowsPerStrip ?? s.height]); set(279, 4, counts); }
    set(277, 3, [samples]);
    if (s.orientation) set(274, 3, [s.orientation]);
    set(284, 3, [s.planar ?? 1]);
    if (s.predictor) set(317, 3, [s.predictor]);
    if (s.extraSamples) set(338, 3, s.extraSamples);
    if (s.sampleFormat) set(339, 3, Array(samples).fill(s.sampleFormat));
    for (const [tag, type, vals] of s.tags ?? []) set(tag, type, vals);
    for (const tag of s.drop ?? []) t.delete(tag);
    return [...t.entries()].sort((a, b) => a[0] - b[0]);
  });
  const at = dirs.map((entries) => {
    const body = new Uint8Array(2 + entries.length * 12 + 4), v = new DataView(body.buffer);
    v.setUint16(0, entries.length, little);
    entries.forEach(([tag, [type, vals]], i) => {
      const e = 2 + i * 12, b = packed(type, vals);
      v.setUint16(e, tag, little); v.setUint16(e + 2, type, little); v.setUint32(e + 4, vals.length, little);
      if (b.length <= 4) body.set(b, e + 8); else v.setUint32(e + 8, place(b), little);
    });
    return { body, v, place: null };
  });
  // The directories, one after the other, each pointing at the next; the header at the first.
  const where = at.map((d) => place(d.body));
  at.forEach((d, i) => d.v.setUint32(d.body.length - 4, i + 1 < at.length ? where[i + 1] : 0, little));
  hv.setUint32(4, where[0], little);
  const all = new Uint8Array(size); let o = 0;
  for (const p of parts) { all.set(p, o); o += p.length; }
  return all;
}

/** One image, as buildTiff makes it: makeTiff({ width, height, samples, ...spec }, { little }). `pixels` default to picture(). */
export function makeTiff(spec, opts) {
  const s = { pixels: picture(spec.width, spec.height, spec.samples), ...spec };
  return buildTiff([s], opts);
}

/** What the reader should give for `pixels` of `samples`: RGBA, WhiteIsZero turned round (photometric 0), alpha kept only if `alpha`. */
export function expectedRgba(width, height, samples, pixels, { photometric = samples === 1 ? 1 : 2, alpha = false } = {}) {
  const out = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    if (samples === 1) { const v = photometric === 0 ? 255 - pixels[i] : pixels[i]; out.set([v, v, v, 255], i * 4); }
    else out.set([pixels[i * samples], pixels[i * samples + 1], pixels[i * samples + 2], samples === 4 && alpha ? pixels[i * samples + 3] : 255], i * 4);
  }
  return out;
}
