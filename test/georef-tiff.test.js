// The TIFF reader of the map-image tool (src/engine/georef/tiff-read.js) and what hangs on it. TIFFs are generated here by a small writer
// that shares no code with the reader (test/tiff-writer.js), and the pixels compared are the source pixels, byte for byte. Files made
// by libtiff (through Pillow) and by tifffile are in test/fixtures/georef/tiff/ (its README.md), so that the reader is also held to
// writers that are not this test's own. Every refusal or failure asserted has a control beside it that is read, in the same test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { readTiff, readTiffInfo, readTiffRows, lzwDecode, TiffRefusal, DEFAULT_MAX_PIXELS, BAND_BYTES } from '../src/engine/georef/tiff-read.js';
import { makeTiff, buildTiff, picture, expectedRgba, lzwEncode } from './tiff-writer.js';
import { GEOREF_WORDS as W } from '../src/engine/words.js';
import { MAX_PIXELS } from '../src/georef/image.js';
import { kindOf, decodeStored } from '../src/georef/orientation.js';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
/** The whole picture of a TIFF (bytes), as RGBA, and its info. */
async function decode(bytes, opts) {
  const blob = new Blob([bytes]), info = await readTiffInfo(blob, opts);
  const rgba = new Uint8ClampedArray(info.width * info.height * 4), seen = [];
  await readTiffRows(blob, info, (y, n, band) => { seen.push([y, n]); rgba.set(band, y * info.width * 4); });
  return { info, rgba, seen };
}
const same = (a, b) => Buffer.compare(Buffer.from(a.buffer, a.byteOffset, a.byteLength), Buffer.from(b.buffer, b.byteOffset, b.byteLength)) === 0;
const refusalOf = async (bytes, opts) => { try { await decode(bytes, opts); } catch (e) { if (e instanceof TiffRefusal) return e; throw e; } return null; };

test('the pixels come back exactly: little and big endian, uncompressed and LZW (with the predictor), strips and tiles, grey, RGB and RGBA, odd sizes', async () => {
  let n = 0;
  for (const little of [true, false]) for (const [compression, predictor] of [[1, undefined], [5, 1], [5, 2]]) for (const layout of ['one strip', 'strips of 7', 'rows one by one', 'tiles 16', 'tiles 32 by 16']) {
    for (const samples of [1, 3, 4]) for (const [w, h] of [[1, 1], [37, 45], [64, 33], [300, 19]]) {
      const pixels = picture(w, h, samples, w + h);
      const spec = { width: w, height: h, samples, pixels, compression, predictor, extraSamples: samples === 4 ? [2] : undefined,
        ...(layout === 'strips of 7' ? { rowsPerStrip: 7 } : layout === 'rows one by one' ? { rowsPerStrip: 1 } : layout === 'tiles 16' ? { tile: { width: 16, length: 16 } } : layout === 'tiles 32 by 16' ? { tile: { width: 32, length: 16 } } : {}) };
      const { info, rgba } = await decode(makeTiff(spec, { little }));
      assert.ok(same(rgba, expectedRgba(w, h, samples, pixels, { alpha: true })), JSON.stringify({ little, compression, predictor, layout, samples, w, h }));
      assert.equal(info.littleEndian, little); assert.equal(info.compression, compression); assert.equal(info.tiled, layout.startsWith('tiles'));
      n++;
    }
  }
  assert.equal(n, 2 * 3 * 5 * 3 * 4);
});

test('rows arrive in bands from the top, each row once, and a strip longer than the band is not held whole', async () => {
  const w = 700, h = 600, pixels = picture(w, h, 3);        // one uncompressed strip of 1.26 MB
  const { seen, rgba } = await decode(makeTiff({ width: w, height: h, samples: 3, pixels }));
  assert.ok(same(rgba, expectedRgba(w, h, 3, pixels)));
  let next = 0;
  for (const [y, n] of seen) { assert.equal(y, next); next += n; }
  assert.equal(next, h, 'every row, once, in order');
  assert.ok(seen.length >= 1);
  // A strip of 12 MB, with a band of 8 MB: it comes in more than one band, and never as one slice of the file (the file is only slice()d).
  const big = makeTiff({ width: 2000, height: 2000, samples: 3 });      // 12 MB in one strip
  const slices = [];
  const blob = new Blob([big]);
  const bands = [];
  const info = await readTiffInfo(blob);
  await readTiffRows(new Proxy(blob, { get: (t, k) => (k === 'slice' ? (a, b) => { slices.push(b - a); return t.slice(a, b); } : typeof t[k] === 'function' ? t[k].bind(t) : t[k]) }), info, (y, n) => bands.push(n));
  assert.ok(bands.length > 1, 'the strip is read in bands');
  assert.ok(Math.max(...slices) <= BAND_BYTES, `no read of the file longer than a band: ${Math.max(...slices)}`);
  assert.ok(Math.max(...slices) > 1000, 'the control: the file was read through slice()');
  assert.equal(slices.reduce((a, b) => a + b, 0) >= 12e6, true, 'and all of it was read');
});

test('LZW: the TIFF specification\'s own example decodes, the encoder\'s output decodes past a full table, and the output stops where the strip does', () => {
  // TIFF 6.0, section 13: the string 7 7 7 8 8 7 7 6 6 is the codes 256 7 258 8 8 258 6 6 257 (9 bits each, most significant first). Not made by this test's encoder.
  const codes = [256, 7, 258, 8, 8, 258, 6, 6, 257];
  let acc = 0n; for (const c of codes) acc = (acc << 9n) | BigInt(c);
  const nbits = codes.length * 9, pad = (8 - (nbits % 8)) % 8, hex = (acc << BigInt(pad)).toString(16).padStart(Math.ceil(nbits / 8) * 2, '0');
  const stream = Uint8Array.from(hex.match(/../g).map((h) => parseInt(h, 16)));
  const got = [];
  lzwDecode(stream, 9, (c) => got.push(...c));
  assert.deepEqual(got, [7, 7, 7, 8, 8, 7, 7, 6, 6]);
  // The same stream asked for fewer bytes gives fewer: it stops where the strip does.
  const few = []; lzwDecode(stream, 5, (c) => few.push(...c));
  assert.deepEqual(few, [7, 7, 7, 8, 8]);
  // A long noisy run: the table fills and is cleared many times; what comes back is what went in, in chunks of any size.
  let seed = 12345; const noise = Uint8Array.from({ length: 300000 }, () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) >> 16) & 255);
  const mixed = new Uint8Array(500000); mixed.set(noise.subarray(0, 300000)); mixed.fill(9, 300000, 400000); mixed.set(noise.subarray(0, 100000), 400000);
  const out = []; let chunks = 0; lzwDecode(lzwEncode(mixed), mixed.length, (c) => { chunks++; out.push(Buffer.from(c)); });
  assert.ok(Buffer.concat(out).equals(Buffer.from(mixed)));
  assert.ok(chunks >= 1);
});

test('files made by libtiff (Pillow) and by tifffile are read to the pixel: LZW, the predictor, big endian, tiles, WhiteIsZero', async () => {
  const dir = new URL('./fixtures/georef/tiff/', import.meta.url), names = readdirSync(dir).filter((f) => f.endsWith('.tif'));
  assert.equal(names.length, 9);
  const w = 24, h = 16;
  const sample = (x, y, c) => Math.floor((x * 7 + y * 3 + c * 50) / 2) % 256;     // how the fixtures were made (README.md)
  const seen = new Set();
  for (const f of names) {
    const kind = f.includes('rgba') ? 4 : f.includes('grey') ? 1 : 3, flip = f.includes('whiteiszero');
    const { info, rgba } = await decode(readFileSync(new URL(f, dir)));
    const px = new Uint8Array(w * h * kind);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let c = 0; c < kind; c++) px[(y * w + x) * kind + c] = sample(x, y, c);
    assert.equal(info.width, w); assert.equal(info.height, h);
    assert.ok(same(rgba, expectedRgba(w, h, kind, px, { photometric: flip ? 0 : kind === 1 ? 1 : 2, alpha: true })), f);
    seen.add(`${info.littleEndian ? 'LE' : 'BE'}-${info.tiled ? 'tiles' : 'strips'}-c${info.compression}-p${info.predictor}`);
  }
  for (const k of ['LE-strips-c1-p1', 'LE-strips-c5-p1', 'LE-strips-c5-p2', 'BE-strips-c1-p1', 'BE-strips-c5-p2', 'BE-tiles-c1-p1', 'LE-tiles-c5-p2']) assert.ok(seen.has(k), `a fixture of ${k}`);
  // The control: the same data with one byte of a fixture changed does not match, so the comparison above can fail.
  const bytes = Uint8Array.from(readFileSync(new URL('pillow-rgb-raw.tif', dir))); bytes[bytes.length - 5000 > 0 ? 200 : 100] ^= 0xff;
  const px = new Uint8Array(w * h * 3); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let c = 0; c < 3; c++) px[(y * w + x) * 3 + c] = sample(x, y, c);
  const damaged = await decode(bytes).catch(() => null);
  assert.ok(!damaged || !same(damaged.rgba, expectedRgba(w, h, 3, px)), 'a changed byte is seen');
});

test('what the tags say: WhiteIsZero turned round, alpha kept only where ExtraSamples says it is alpha, orientation read and not applied', async () => {
  const w = 20, h = 11, grey = picture(w, h, 1), rgba = picture(w, h, 4);
  assert.ok(same((await decode(makeTiff({ width: w, height: h, samples: 1, pixels: grey, photometric: 0 }))).rgba, expectedRgba(w, h, 1, grey, { photometric: 0 })));
  assert.ok(same((await decode(makeTiff({ width: w, height: h, samples: 1, pixels: grey, photometric: 1 }))).rgba, expectedRgba(w, h, 1, grey, { photometric: 1 })), 'the control: BlackIsZero is as stored');
  for (const e of [1, 2]) assert.ok(same((await decode(makeTiff({ width: w, height: h, samples: 4, pixels: rgba, extraSamples: [e] }))).rgba, expectedRgba(w, h, 4, rgba, { alpha: true })), `ExtraSamples ${e}: alpha kept as it is`);
  const opaque = (await decode(makeTiff({ width: w, height: h, samples: 4, pixels: rgba, extraSamples: [0] }))).rgba;
  assert.ok(same(opaque, expectedRgba(w, h, 4, rgba, { alpha: false })), 'ExtraSamples 0 (unspecified): the fourth is not alpha, and the picture is opaque');
  assert.ok(!same(opaque, expectedRgba(w, h, 4, rgba, { alpha: true })), 'the control: the two differ');
  for (let o = 1; o <= 8; o++) {
    const { info, rgba: got } = await decode(makeTiff({ width: w, height: h, samples: 3, orientation: o }));
    assert.equal(info.orientation, o); assert.ok(same(got, expectedRgba(w, h, 3, picture(w, h, 3))), `orientation ${o}: the pixels are as stored`);
  }
  assert.equal((await readTiffInfo(new Blob([makeTiff({ width: w, height: h, samples: 3 })]))).orientation, null, 'no tag: none');
  assert.equal((await readTiffInfo(new Blob([makeTiff({ width: w, height: h, samples: 3, orientation: 9 })]))).orientation, null, 'a tag that is none of the eight: none');
});

test('the first full-size image is the picture: a thumbnail or overview marked as one is ignored, wherever it is; an unmarked larger one is the picture', async () => {
  const big = { width: 40, height: 30, samples: 3, pixels: picture(40, 30, 3, 1) }, thumb = { width: 10, height: 8, samples: 3, pixels: picture(10, 8, 3, 2) };
  const want = expectedRgba(40, 30, 3, big.pixels);
  for (const little of [true, false]) {
    for (const order of [[{ ...thumb, subfile: 1 }, big], [big, { ...thumb, subfile: 1 }], [{ ...thumb, subfile: 1 }, { ...thumb, subfile: 1, width: 20, height: 15, pixels: picture(20, 15, 3) }, big]]) {
      const { info, rgba } = await decode(buildTiff(order, { little }));
      assert.equal(info.width, 40); assert.ok(same(rgba, want), 'the thumbnail is not the picture');
    }
    // A thumbnail not marked as one, first: the larger image is taken (the control that the marking is what is read: without it the thumbnail is just a smaller image).
    const { info } = await decode(buildTiff([thumb, big], { little }));
    assert.equal(info.width, 40, 'the largest of those not marked');
    const only = await decode(buildTiff([{ ...thumb, subfile: 1 }], { little }));
    assert.equal(only.info.width, 10, 'a file of nothing but a marked reduced copy is read as what it is');
  }
  // A larger image marked as a mask (NewSubfileType 4), or as a reduced copy (1), is not the picture either; the control is the same image unmarked, which is.
  const larger = { width: 60, height: 40, samples: 3, pixels: picture(60, 40, 3, 3) };
  for (const mark of [4, 1]) assert.equal((await decode(buildTiff([big, { ...larger, subfile: mark }]))).info.width, 40, `marked ${mark}`);
  assert.equal((await decode(buildTiff([big, larger]))).info.width, 60, 'the control: unmarked, the larger is the picture');
  // A second directory that is damaged does not spoil the first.
  const two = Uint8Array.from(buildTiff([big, thumb])), dv = new DataView(two.buffer);
  const first = dv.getUint32(4, true), entries = dv.getUint16(first, true); dv.setUint32(first + 2 + entries * 12, two.length + 1000, true);
  assert.equal((await decode(two)).info.width, 40);
});

test('what is refused is refused in words, each with its control; nothing is guessed', async () => {
  const ok = { width: 30, height: 20, samples: 3 };
  assert.equal(await refusalOf(makeTiff(ok)), null, 'the control: a plain RGB TIFF is read');
  const cases = [
    ['JPEG', { ...ok, tags: [[259, 3, [7]]] }, 'compression', { value: 7 }, /compressed as JPEG/],
    ['Deflate', { ...ok, tags: [[259, 3, [8]]] }, 'compression', { value: 8 }, /compressed as Deflate/],
    ['PackBits', { ...ok, tags: [[259, 3, [32773]]] }, 'compression', { value: 32773 }, /compressed as PackBits/],
    ['an unknown compression', { ...ok, tags: [[259, 3, [12345]]] }, 'compression', { value: 12345 }, /code 12345/],
    ['16 bits', { ...ok, bits: [16, 16, 16] }, 'bits', { bits: 16 }, /16 bits to a colour/],
    ['1 bit', { width: 30, height: 20, samples: 1, bits: [1] }, 'bits', { bits: 1 }, /1 bit to a colour/],
    ['a palette', { width: 30, height: 20, samples: 1, photometric: 3 }, 'palette', {}, /palette/],
    ['CMYK', { width: 30, height: 20, samples: 4, photometric: 5 }, 'photometric', { value: 5 }, /CMYK/],
    ['YCbCr', { ...ok, photometric: 6 }, 'photometric', { value: 6 }, /YCbCr/],
    ['separate planes', { ...ok, planar: 2 }, 'planar', {}, /separate planes/],
    ['two samples of grey', { width: 30, height: 20, samples: 2, photometric: 1 }, 'samples', { samples: 2 }, /2 colour channels/],
    ['floating point', { ...ok, sampleFormat: 3 }, 'format', {}, /floating-point/],
    ['predictor 3', { ...ok, compression: 5, tags: [[317, 3, [3]]] }, 'predictor', { value: 3 }, /predictor \(code 3\)/],
    ['no size', { ...ok, tags: [[256, 3, [0]]] }, 'noImage', {}, /no image/],
  ];
  for (const [what, spec, code, detail, words] of cases) {
    const e = await refusalOf(makeTiff(spec));
    assert.ok(e, `${what} is refused`); assert.equal(e.code, code, what);
    for (const [k, v] of Object.entries(detail)) assert.equal(e.detail[k], v, `${what}: ${k}`);
    const said = W.tiff.refuse(e.code, e.detail);
    assert.match(said, words, what); assert.doesNotMatch(said, /undefined|NaN|\[object/, what);
  }
  // Not a TIFF at all; BigTIFF; too short; the picture over the cap.
  assert.equal((await refusalOf(new Uint8Array(100).fill(7))).code, 'notTiff');
  assert.equal((await refusalOf(new Uint8Array(3))).code, 'notTiff');
  const big = await refusalOf(buildTiff([{ ...ok, pixels: picture(30, 20, 3) }], { header: 43 }));
  assert.equal(big.code, 'bigTiff'); assert.match(W.tiff.refuse('bigTiff'), /BigTIFF.*over 4 gigabytes/);
  assert.equal(await refusalOf(makeTiff({ ...ok, width: 1000, height: 1000 }), { maxPixels: 1e6 }), null, 'the control: exactly the cap is read');
  const over = await refusalOf(makeTiff({ ...ok, width: 1001, height: 1000 }), { maxPixels: 1e6 });
  assert.equal(over.code, 'tooBig'); assert.deepEqual(over.detail, { width: 1001, height: 1000 });
  // Refused before a single byte of the picture is read: only the header and directory are.
  const slices = []; const huge = makeTiff({ ...ok, width: 1001, height: 1000 }); const hb = new Blob([huge]);
  await readTiffInfo(new Proxy(hb, { get: (t, k) => (k === 'slice' ? (a, b) => { slices.push(b - a); return t.slice(a, b); } : typeof t[k] === 'function' ? t[k].bind(t) : t[k]) }), { maxPixels: 1e6 }).catch(() => {});
  assert.ok(slices.length > 0 && Math.max(...slices) < 1000, 'a refusal for size reads only the directory');
  assert.equal(DEFAULT_MAX_PIXELS, MAX_PIXELS, 'the reader\'s default cap is the tool\'s');
  // Old-style LZW (a first byte 0 and a second with the low bit set) is refused, with a control that new-style is not.
  const old = makeTiff({ ...ok, compression: 5, mutate: (u) => { u[0] = Uint8Array.from([0, 1, 2, 3, 4, 5, 6, 7]); } });
  assert.equal((await refusalOf(old)).code, 'lzwOld');
  assert.equal(await refusalOf(makeTiff({ ...ok, compression: 5 })), null, 'the control: new-style LZW is read');
});

test('a damaged file is said to be, quickly and in words: cut short, strips that do not add up, an LZW stream that is garbage or ends too soon', async () => {
  for (const compression of [1, 5]) {
    const full = makeTiff({ width: 64, height: 40, samples: 3, compression, rowsPerStrip: 8 });
    assert.equal(await refusalOf(full), null, `the control: whole (${compression})`);
    // Cut anywhere in the picture data or after it: a refusal of one of the kinds, never a crash, never pixels.
    for (const at of [full.length - 1, Math.floor(full.length * 0.9), Math.floor(full.length * 0.5), 100, 20, 9]) {
      const e = await refusalOf(full.subarray(0, at));
      assert.ok(e, `cut at ${at} of ${full.length}`); assert.ok(['cut', 'notTiff', 'corrupt', 'unitCount'].includes(e.code), `${at}: ${e.code}`);
    }
  }
  // A strip that begins beyond the end of the file (and, as a control, the same file with the right offset).
  const lone = { width: 30, height: 10, samples: 3 };
  assert.equal(await refusalOf(makeTiff(lone)), null);
  assert.equal((await refusalOf(makeTiff({ ...lone, tags: [[273, 4, [100000]]] }))).code, 'cut');
  // The strip count does not match the picture: fewer offsets than the rows need (and, as a control, the right number).
  const rows = { width: 30, height: 40, samples: 3, rowsPerStrip: 8 };
  assert.equal(await refusalOf(makeTiff(rows)), null, 'the control: five strips for forty rows of eight');
  const fewer = await refusalOf(makeTiff({ ...rows, mutate: (u) => { u.pop(); } }));
  assert.equal(fewer.code, 'unitCount'); assert.deepEqual([fewer.detail.found, fewer.detail.expected, fewer.detail.what], [4, 5, 'strips']);
  assert.match(W.tiff.refuse('unitCount', fewer.detail), /4 of the 5 strips it should have/);
  const more = await refusalOf(makeTiff({ ...rows, mutate: (u) => { u.push(u[0]); } }));
  assert.equal(more.code, 'unitCount');
  assert.equal((await refusalOf(makeTiff({ ...rows, compression: 5, tile: { width: 16, length: 16 }, mutate: (u) => { u.pop(); } }))).detail.what, 'tiles');
  // LZW: random bytes for a stream, a stream that ends too soon, and one with a code the table does not have. Never a hang, never more than the strip's bytes out.
  const lz = { width: 50, height: 30, samples: 3, compression: 5 };
  let seed = 7; const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) >> 16) & 255;
  for (const bad of [Uint8Array.from({ length: 4000 }, rnd), lzwEncode(picture(50, 30, 3)).subarray(0, 700), Uint8Array.from([0x80, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff]), new Uint8Array(0)]) {
    const t0 = Date.now(); let out = 0;
    const blob = new Blob([makeTiff({ ...lz, mutate: (u) => { u[0] = bad; } })]);
    const info = await readTiffInfo(blob).catch((e) => e);
    if (info instanceof Error) { assert.ok(info instanceof TiffRefusal); continue; }
    const failure = await readTiffRows(blob, info, (y, n) => { out += n; }).then(() => null, (e) => e);
    assert.ok(Date.now() - t0 < 2000, 'quickly');
    assert.ok(out <= 30, 'no more rows than the picture has');
    if (failure) { assert.ok(failure instanceof TiffRefusal); assert.ok(['corrupt', 'cut'].includes(failure.code), failure.code); assert.match(W.tiff.refuse(failure.code, failure.detail), /damaged|cut short/); }
  }
  // The output is bounded by what the strip should hold even when the stream holds a great deal more.
  const long = lzwEncode(new Uint8Array(1e6).fill(5)); let got = 0;
  lzwDecode(long, 1000, (c) => { got += c.length; });
  assert.equal(got, 1000);
  assert.throws(() => lzwDecode(long.subarray(0, 10), 1e6, () => {}), (e) => e instanceof TiffRefusal && e.code === 'corrupt', 'a stream that ends before the strip does');
});

test('a TIFF with its bytes changed here and there is read or refused in words, never anything else, and never for long', async () => {
  const bases = [makeTiff({ width: 33, height: 21, samples: 3, rowsPerStrip: 5 }), makeTiff({ width: 33, height: 21, samples: 3, compression: 5, predictor: 2, rowsPerStrip: 5 }),
    makeTiff({ width: 33, height: 21, samples: 4, compression: 5, tile: { width: 16, length: 16 } }, { little: false })];
  let seed = 99; const next = (n) => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) >>> 4) % n;
  let read = 0, refused = 0;
  const t0 = Date.now();
  for (const base of bases) for (let k = 0; k < 400; k++) {
    const b = Uint8Array.from(base);
    // Most of the file is picture; the damage is aimed at the directory as often as at the data.
    for (let m = 0; m < 1 + next(3); m++) b[next(2) ? next(b.length) : b.length - 1 - next(Math.min(b.length, 180))] = next(256);
    try { await decode(b, { maxPixels: 1e6 }); read++; } catch (e) { assert.ok(e instanceof TiffRefusal, `${e?.name}: ${e?.message}`); assert.doesNotMatch(W.tiff.refuse(e.code, e.detail), /undefined|NaN/); refused++; }
  }
  assert.ok(read > 100 && refused > 100, `both happen: ${read} read, ${refused} refused`);
  assert.ok(Date.now() - t0 < 20000);
});

test('the page\'s side: a TIFF is told by its first bytes, is decoded only when a reader is given, and comes back as pixels as stored with its own orientation', async () => {
  const head = (s) => Uint8Array.from([...s].map((c) => c.charCodeAt(0)).concat(new Array(12).fill(0)).slice(0, 12));
  assert.equal(kindOf(Uint8Array.from([0x49, 0x49, 42, 0, 8, 0, 0, 0, 0, 0, 0, 0])), 'tiff');
  assert.equal(kindOf(Uint8Array.from([0x4d, 0x4d, 0, 42, 0, 0, 0, 8, 0, 0, 0, 0])), 'tiff');
  assert.equal(kindOf(Uint8Array.from([0x49, 0x49, 43, 0, 8, 0, 8, 0, 0, 0, 0, 0])), 'tiff', 'BigTIFF is known as a TIFF, so that the reader can say what it is');
  assert.equal(kindOf(head('II\u0007\u0000')), null, 'the control: II with another number is not');
  const file = new Blob([makeTiff({ width: 5, height: 4, samples: 3, orientation: 6 })], { type: 'image/tiff' });
  await assert.rejects(decodeStored(file), /no TIFF reader/);
  const calls = [], bitmap = { width: 5, height: 4, stand: 'in' };
  const got = await decodeStored(file, { tiff: async (b, o) => { calls.push([b === file, typeof o.onProgress]); return { bitmap, orientation: 6 }; }, onProgress: () => {} });
  assert.deepEqual(calls, [[true, 'function']]);
  assert.equal(got.bitmap, bitmap); assert.equal(got.orientation, 6, 'the file\'s own note, not applied: the page says the file asks to be turned');
  assert.equal((await decodeStored(file, { tiff: async () => ({ bitmap, orientation: 1 }) })).orientation, null, 'orientation 1 is none');
  assert.equal((await decodeStored(file, { tiff: async () => ({ bitmap, orientation: null }) })).orientation, null);
});

test('the reader is its own: no import, nothing of a page, no new dependency; the worker and the page reach it by the paths the policy allows', () => {
  const reader = read('src/engine/georef/tiff-read.js');
  assert.doesNotMatch(reader, /^import /m); assert.doesNotMatch(reader, /\b(document|window|navigator|OffscreenCanvas|createImageBitmap)\b/);
  const bitmap = read('src/georef/tiff-bitmap.js');
  assert.match(bitmap, /import \{ readTiffInfo, readTiffRows, TiffRefusal \} from '\.\.\/engine\/georef\/tiff-read\.js'/);
  assert.match(bitmap, /transferToImageBitmap\(\)/); assert.match(bitmap, /putImageData\(new ImageData\(rgba, width, n\), 0, y\)/);
  assert.doesNotMatch(bitmap, /arrayBuffer\(\)/, 'the file is never read whole');
  assert.match(read('src/georef/tiff.worker.js'), /import \{ tiffToBitmap \} from '\.\/tiff-bitmap\.js'/);
  const page = read('src/georef/tiff-page.js');
  assert.match(page, /import workerUrl from '\.\/tiff\.worker\.js\?worker&url'/); assert.match(page, /permissions\.blobWorkerUrl\(workerUrl\)/); assert.match(page, /type: 'module'/);
  assert.doesNotMatch(page, /\bfetch\(/, 'the worker asks no site for anything');
  const deps = JSON.parse(read('package.json')).dependencies;
  assert.ok(!Object.keys(deps).some((d) => /tiff|utif|geotiff/i.test(d)), 'no TIFF library');
});

test('every reason a TIFF is refused has words, in British English and plain, ending by saying what to do', () => {
  const codes = ['notTiff', 'bigTiff', 'cut', 'noImage', 'tooBig', 'compression', 'planar', 'palette', 'photometric', 'bits', 'samples', 'format', 'predictor', 'lzwOld', 'unitCount', 'tileSize', 'memory', 'corrupt'];
  const d = { value: 7, width: 20000, height: 10000, bits: 16, samples: 2, photometric: 1, found: 1, expected: 2, what: 'strips' };
  for (const c of codes) {
    const said = W.tiff.refuse(c, d);
    assert.ok(said.length > 30, c); assert.doesNotMatch(said, /could not be read \(|undefined|NaN|\btitle=/, c);
    assert.doesNotMatch(said, /\b(color|colour)ize|\bcolor\b/i, 'British: colour');
  }
  assert.match(W.tiff.refuse('nothing-like-it'), /could not be read \(nothing-like-it\)/, 'a code with no words is said to be unread, not hidden');
  assert.match(W.tiff.reading('a.tif', 25, 100), /a\.tif: 25% of its rows/);
});
