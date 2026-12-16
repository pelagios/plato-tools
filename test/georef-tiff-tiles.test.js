// The tiled, Deflate GeoTIFF (src/engine/georef/tiff-tiles.js): the re-encoded image as it is, and the warped raster. The file is
// read back by a reader written HERE, which knows nothing of the writer: it walks the directory from the header, inflates each
// tile with node's own zlib, undoes the predictor and puts the tiles together. Every refusal asserted has a control beside it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { inflateSync } from 'node:zlib';
import { writeTiledTiff, verifyTiff, tiffBudget, checkBudget, warpedGrid, warpedBudget, largestFittingZoom, predict, zlib, zlibWorst, MAX_TIFF_BYTES, TiffRefusal } from '../src/engine/georef/tiff-tiles.js';
import { MAX_TIFF_BYTES as GEOTIFF_MAX } from '../src/engine/georef/geotiff.js';
import { TILE, EXT_METRES, forwardMesh, tilePlan, keyOf, resolutionAt, zoomChoice, geotiffFile, RUN_FILE } from '../src/engine/georef/warp.js';
import { assess } from '../src/engine/georef/author.js';
import { fromMercator } from '../src/engine/georef/index.js';

const sha = (b) => createHash('sha256').update(b).digest('hex');

// ---- An independent reader of a tiled TIFF --------------------------------------------------------------
const SIZES = { 1: 1, 2: 1, 3: 2, 4: 4, 12: 8 };
function readTiff(buf) {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  assert.equal(String.fromCharCode(buf[0], buf[1]), 'II'); assert.equal(dv.getUint16(2, true), 42);
  const at = dv.getUint32(4, true), n = dv.getUint16(at, true), tags = {};
  for (let k = 0; k < n; k++) {
    const o = at + 2 + 12 * k, tag = dv.getUint16(o, true), type = dv.getUint16(o + 2, true), count = dv.getUint32(o + 4, true), bytes = SIZES[type] * count;
    const where = bytes <= 4 ? o + 8 : dv.getUint32(o + 8, true);
    assert.ok(where + bytes <= buf.length, `tag ${tag} lies inside the file`);
    const v = [];
    for (let j = 0; j < count; j++) { const p = where + j * SIZES[type]; v.push(type === 3 ? dv.getUint16(p, true) : type === 4 ? dv.getUint32(p, true) : type === 12 ? dv.getFloat64(p, true) : buf[p]); }
    tags[tag] = type === 2 ? Buffer.from(v).toString('utf8').replace(/\0$/, '') : v;
  }
  assert.equal(dv.getUint32(at + 2 + 12 * n, true), 0, 'one directory');
  return { tags, at };
}
/** The picture a tiled file holds: { width, height, samples, rgba/rgb: Uint8Array (width*height*samples) }. Compression 8, Predictor 2, 8 bits only. */
function decode(buf) {
  const { tags } = readTiff(buf), [width] = tags[256], [height] = tags[257], samples = tags[277][0];
  assert.equal(tags[259][0], 8, 'Deflate'); assert.equal(tags[317][0], 2, 'Predictor 2'); assert.deepEqual(tags[322], [256]); assert.deepEqual(tags[323], [256]);
  assert.deepEqual(tags[258], Array(samples).fill(8)); assert.equal(tags[262][0], 2);
  const nx = Math.ceil(width / 256), ny = Math.ceil(height / 256);
  assert.equal(tags[324].length, nx * ny); assert.equal(tags[325].length, nx * ny);
  const out = new Uint8Array(width * height * samples);
  for (let ty = 0; ty < ny; ty++) for (let tx = 0; tx < nx; tx++) {
    const i = ty * nx + tx, raw = new Uint8Array(inflateSync(buf.subarray(tags[324][i], tags[324][i] + tags[325][i])));
    assert.equal(raw.length, 256 * 256 * samples, 'a whole tile');
    for (let r = 0; r < 256; r++) {                                         // undo the predictor: running sum along the row, per sample
      for (let c = samples; c < 256 * samples; c++) raw[r * 256 * samples + c] = (raw[r * 256 * samples + c] + raw[r * 256 * samples + c - samples]) & 255;
      const y = ty * 256 + r;
      if (y >= height) continue;
      for (let c = 0; c < 256; c++) { const x = tx * 256 + c; if (x >= width) break; for (let s = 0; s < samples; s++) out[(y * width + x) * samples + s] = raw[(r * 256 + c) * samples + s]; }
    }
  }
  return { width, height, samples, pixels: out, tags };
}

// A picture with structure in it (gradients, a ring, noise), so that a mistake in a tile edge or the predictor shows.
const W = 300, H = 170;
function picture(samples) {
  const px = new Uint8Array(W * H * samples);
  let seed = 7;
  const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const o = (y * W + x) * samples, ring = Math.abs(Math.hypot(x - 150, y - 80) - 60) < 3;
    px[o] = (x * 255 / W) | 0; px[o + 1] = (y * 255 / H) | 0; px[o + 2] = ring ? 255 : (rnd() * 255) | 0;
    if (samples === 4) px[o + 3] = x < 100 ? 255 : (x * 7 + y) & 255;
  }
  return px;
}
/** tileAt for a picture held in memory: one reused buffer, padded with zeros as the page's worker pads. */
function tileSource(px, w, h, samples) {
  const buf = new Uint8Array(256 * 256 * samples);
  return (tx, ty) => {
    buf.fill(0);
    for (let r = 0; r < 256; r++) { const y = ty * 256 + r; if (y >= h) break; for (let c = 0; c < 256; c++) { const x = tx * 256 + c; if (x >= w) break; for (let s = 0; s < samples; s++) buf[(r * 256 + c) * samples + s] = px[(y * w + x) * samples + s]; } }
    return buf;
  };
}
function sink() { const parts = []; return { write: (b) => parts.push(Buffer.from(b)), finish(res) { const b = Buffer.concat(parts); assert.equal(b.length, res.size); res.header.forEach((v, i) => { b[i] = v; }); return new Uint8Array(b); } }; }
const MATRIX = [3.2, 1.1, 0, 123456.5, 1.1, -3.2, 0, 6700000.25, 0, 0, 0, 0, 0, 0, 0, 1];

for (const samples of [3, 4]) {
  test(`the re-encoded image (${samples === 4 ? 'RGBA' : 'RGB'}) is written as tiles of Deflate with Predictor 2 and read back pixel for pixel, edge tiles included`, async () => {
    const px = picture(samples), out = sink();
    const res = await writeTiledTiff({ width: W, height: H, samples, geo: { matrix: MATRIX }, description: 'Test image: licence CC0.', tileAt: tileSource(px, W, H, samples), digest: sha, write: out.write });
    const file = out.finish(res), got = decode(file);
    assert.equal(got.width, W); assert.equal(got.height, H); assert.equal(got.samples, samples);
    assert.ok(Buffer.compare(Buffer.from(got.pixels), Buffer.from(px)) === 0, 'every pixel equals the source');
    assert.equal(res.nx, 2); assert.equal(res.ny, 1);
    assert.equal(got.tags[270], 'Test image: licence CC0.');
    assert.deepEqual(got.tags[34264], MATRIX, 'the matrix is written as given');
    assert.deepEqual(got.tags[34735], [1, 1, 0, 3, 1024, 0, 1, 1, 1025, 0, 1, 1, 3072, 0, 1, 3857], 'projected, PixelIsArea, EPSG:3857');
    assert.deepEqual(got.tags[338], samples === 4 ? [2] : undefined, 'the extra sample is unassociated alpha, only with four');
    assert.ok(!(33550 in got.tags), 'a matrix and not a tiepoint');
    // It actually compressed (the picture is structured), so "Deflate" is not only a label.
    assert.ok(file.length < 8 + W * H * samples, `${file.length} bytes for ${W * H * samples}`);
  });
}

test('the control for the reader: a one-byte change to a pixel is seen by it, and the predictor is not a no-op', async () => {
  const px = picture(3), out = sink();
  const res = await writeTiledTiff({ width: W, height: H, samples: 3, geo: { matrix: MATRIX }, tileAt: tileSource(px, W, H, 3), digest: sha, write: out.write });
  const file = out.finish(res);
  const moved = Uint8Array.from(px); moved[1000] ^= 1;
  assert.notDeepEqual(Buffer.from(decode(file).pixels), Buffer.from(moved));
  const row = new Uint8Array([10, 20, 30, 13, 25, 31]); predict(row, 6, 3);
  assert.deepEqual([...row], [10, 20, 30, 3, 5, 1]);
  const flat = new Uint8Array(256 * 256 * 3).fill(9);
  assert.equal(predict(Uint8Array.from(flat), 768, 3).filter((v) => v !== 0).length, 256 * 3, 'a flat colour is zeros but for the first pixel of each row');
});

test('a tile with no pixels is one transparent tile that every empty place shares, and the warped raster carries a tiepoint and a pixel scale', async () => {
  const w = 3 * 256, h = 2 * 256, samples = 4, inside = new Set(['0,0', '1,1']);
  const px = new Uint8Array(256 * 256 * 4);
  for (let i = 0; i < px.length; i += 4) { px[i] = 200; px[i + 1] = 100; px[i + 2] = 50; px[i + 3] = 255; }
  const out = sink();
  const res = await writeTiledTiff({ width: w, height: h, samples, geo: { origin: [-1000, 5000], pixel: [2.5, 2.5] }, dataTiles: 2, digest: sha, write: out.write,
    tileAt: (tx, ty) => (inside.has(`${tx},${ty}`) ? Uint8Array.from(px) : null) });
  const file = out.finish(res), got = decode(file);
  const empties = res.tiles.filter((t, i) => ![0, 4].includes(i));
  assert.equal(new Set(empties.map((t) => t.offset)).size, 1, 'four empty places, one stored tile');
  assert.equal(new Set(res.tiles.map((t) => t.offset)).size, 3);
  for (const [x, y, want] of [[10, 10, [200, 100, 50, 255]], [300, 300, [200, 100, 50, 255]], [600, 10, [0, 0, 0, 0]], [300, 10, [0, 0, 0, 0]], [10, 300, [0, 0, 0, 0]]]) {
    assert.deepEqual([...got.pixels.subarray((y * w + x) * 4, (y * w + x) * 4 + 4)], want, `pixel ${x},${y}`);
  }
  assert.deepEqual(got.tags[33550], [2.5, 2.5, 0]); assert.deepEqual(got.tags[33922], [0, 0, 0, -1000, 5000, 0]);
  assert.ok(!(34264 in got.tags), 'a tiepoint and a scale and not a matrix');
  // The control: an empty tile with three bands has nowhere to be transparent, and is refused.
  await assert.rejects(writeTiledTiff({ width: 256, height: 256, samples: 3, geo: { matrix: MATRIX }, tileAt: () => null, digest: sha, write() {} }), /needs an alpha band/);
});

test('the 4 GiB guard: a picture whose worst case passes 4 GiB is refused in words before a tile is read; one just under is not', async () => {
  let asked = 0;
  await assert.rejects(writeTiledTiff({ width: 60000, height: 60000, samples: 3, geo: { matrix: MATRIX }, tileAt: () => { asked++; return new Uint8Array(256 * 256 * 3); }, digest: sha, write() {} }),
    (e) => e instanceof TiffRefusal && /4 GiB/.test(e.message) && /wrap silently/.test(e.message) && /up to \d+\.\d\d GiB/.test(e.message));
  assert.equal(asked, 0, 'refused before reading a tile');
  // The control, at the edge, in arithmetic: the largest grid that fits is not refused, one more tile row is.
  const per = zlibWorst(256 * 256 * 3) + 1;
  const fits = Math.floor((MAX_TIFF_BYTES - 8 - 2 - 12 * 20 - 4 - 1024 - 600) / (per + 8));
  assert.ok(tiffBudget({ gridTiles: fits, samples: 3 }) <= MAX_TIFF_BYTES && tiffBudget({ gridTiles: fits + 1, samples: 3 }) > MAX_TIFF_BYTES);
  assert.doesNotThrow(() => checkBudget(tiffBudget({ gridTiles: fits, samples: 3 }), 'x', 'y'));
  assert.throws(() => checkBudget(tiffBudget({ gridTiles: fits + 1, samples: 3 }), 'x', 'y'), TiffRefusal);
  // The same figure is geotiff.js's.
  assert.equal(MAX_TIFF_BYTES, GEOTIFF_MAX);
  // And what a deflate stream can take is not guessed: random bytes, which do not compress, stay within the bound.
  const noise = new Uint8Array(256 * 256 * 4); for (let i = 0; i < noise.length; i++) noise[i] = (Math.imul(i, 2654435761) >>> 13) & 255;
  assert.ok((await zlib(noise)).length <= zlibWorst(noise.length));
});

test('the gate reads the file again and catches a changed tile byte, a changed tag, a short file and a moved directory, and passes the file as written', async () => {
  const px = picture(4), out = sink();
  const res = await writeTiledTiff({ width: W, height: H, samples: 4, geo: { matrix: MATRIX }, description: 'Words.', tileAt: tileSource(px, W, H, 4), digest: sha, write: out.write });
  const file = out.finish(res);
  const expect = { size: file.length, width: W, height: H, samples: 4, geo: { matrix: MATRIX }, description: 'Words.', tiles: res.tiles, ifdAt: res.ifdAt, digest: sha };
  const read = (b) => (o, n) => b.slice(o, o + n);
  const ok = await verifyTiff(read(file), file.length, expect);
  assert.deepEqual(ok.bad, []); assert.equal(ok.checked, 2);
  const flip = (at) => { const b = Uint8Array.from(file); b[at] ^= 0xff; return b; };
  const inTile = res.tiles[1].offset + Math.floor(res.tiles[1].length / 2);
  assert.ok((await verifyTiff(read(flip(inTile)), file.length, expect)).bad.length === 1, 'one byte inside one tile');
  const tagAt = res.ifdAt + 2 + 12 * 0 + 8;                                    // the width tag's value
  assert.ok((await verifyTiff(read(flip(tagAt)), file.length, expect)).bad.some((t) => /tag 256/.test(t)));
  assert.ok((await verifyTiff(read(file.subarray(0, file.length - 10)), file.length - 10, expect)).bad.some((t) => /not as long/.test(t)));
  assert.ok((await verifyTiff(read(flip(0)), file.length, expect)).bad.some((t) => /does not begin as a TIFF/.test(t)));
  const wrongGeo = { ...expect, geo: { matrix: MATRIX.map((v, i) => (i === 3 ? v + 1 : v)) } };
  assert.ok((await verifyTiff(read(file), file.length, wrongGeo)).bad.some((t) => /tag 34264/.test(t)));
});

// ---- The warped raster's grid ---------------------------------------------------------------------------
const TH = (20 * Math.PI) / 180, OX = -20000, OY = 6700000;
const PW = 2000, PH = 1500, S = 10;
const truth = (x, y) => [OX + S * (Math.cos(TH) * x + Math.sin(TH) * y), OY + S * (Math.sin(TH) * x - Math.cos(TH) * y)];
const pts = [100, 500, 900, 1300, 1700].flatMap((x) => [100, 500, 900, 1300].map((y) => [x, y])).map(([x, y]) => ({ pixel: [x, y], geo: fromMercator(truth(x, y)), origin: 'entered' }));
const fit = await assess(pts, { width: PW, height: PH, fit: 'helmert' });
const mesh = forwardMesh(fit);

test('the warped raster is the rectangle of whole tiles the plan covers, with its corner and pixel size in Web Mercator metres', () => {
  const z = zoomChoice(mesh).nearest, plan = tilePlan(mesh, z, { limit: 12000 });
  const g = warpedGrid(plan);
  assert.equal(g.width, g.nx * 256); assert.equal(g.res, resolutionAt(z)); assert.equal(g.data, plan.leaves.size);
  assert.ok(g.nx * g.ny >= g.data, 'a turned sheet leaves empty corners in its rectangle');
  // Each leaf tile, placed by the grid's own corner and scale, is where keyOf says it is in the world.
  for (const key of plan.leaves.keys()) {
    const x = key % 2 ** z, y = (key - x) / 2 ** z;
    assert.ok(x >= g.x0 && x < g.x0 + g.nx && y >= g.y0 && y < g.y0 + g.ny);
    assert.equal(keyOf(x, y, z), key);
  }
  assert.equal(g.originX, -EXT_METRES + g.x0 * 256 * g.res); assert.equal(g.originY, EXT_METRES - g.y0 * 256 * g.res);
  // The corner is on the world's tile grid: a multiple of a tile's width from its edge.
  assert.ok(Math.abs((g.originX + EXT_METRES) / (256 * g.res) - g.x0) < 1e-9);
  // The whole mesh lies inside the raster.
  const right = g.originX + g.width * g.res, bottom = g.originY - g.height * g.res;
  for (let k = 0; k < mesh.mx.length; k++) assert.ok(mesh.mx[k] >= g.originX && mesh.mx[k] <= right && mesh.my[k] <= g.originY && mesh.my[k] >= bottom, 'every corner of the mesh is inside');
  // The control: a plan with nothing in it is refused.
  assert.throws(() => warpedGrid({ exact: true, leaves: new Map(), z }), /nothing to draw/);
});

test('the zoom that would fit 4 GiB is named: the nearest zoom of this sheet fits and is returned; a bound made small enough sends it lower, and a cap on tiles refuses', () => {
  const z = zoomChoice(mesh).nearest;
  assert.equal(largestFittingZoom(mesh, z, 4, 12000), z);
  const plan = tilePlan(mesh, z, { limit: 12000 }), b = warpedBudget(plan, 4, 12000);
  assert.equal(b.tooMany, false); assert.ok(b.bytes < MAX_TIFF_BYTES);
  assert.equal(warpedBudget(plan, 4, plan.leaves.size - 1).tooMany, true, 'one tile over the cap');
  assert.equal(warpedBudget(plan, 4, plan.leaves.size).tooMany, false, 'at the cap');
  // A tiny cap of tiles walks the zoom down (each lower zoom has about a quarter the tiles) until the sheet is under it.
  const small = largestFittingZoom(mesh, z, 4, 20);
  assert.ok(small < z && small >= 0, `zoom ${small} under zoom ${z}`);
  assert.ok(tilePlan(mesh, small, { limit: 20 }).leaves.size <= 20);
  // A fake size: a world-sized sheet at a high zoom is over 4 GiB, and the guard says the zoom that fits.
  const fake = { exact: true, z: 14, res: resolutionAt(14), leaves: new Map(Array.from({ length: 20000 }, (_, i) => [keyOf(i % 140, Math.floor(i / 140), 14), [0]])) };
  const hb = warpedBudget(fake, 4, 1e9);
  assert.ok(hb.bytes > MAX_TIFF_BYTES, `${hb.bytes} is over`);
  assert.throws(() => checkBudget(hb.bytes, 'This GeoTIFF', 'Choose zoom 12.'), /4 GiB.*Choose zoom 12/);
});

test('a GeoTIFF of the maker has a name of its own that the sweep of earlier visits knows', () => {
  const id = '0123abcd0123abcd';
  assert.equal(geotiffFile(id), `tiles-${id}.tif`);
  assert.deepEqual(RUN_FILE.exec(geotiffFile(id)).slice(1), [id, 'tif']);
  assert.equal(RUN_FILE.test('tiles-0123abcd0123abcd.png'), false, 'the control: another extension is not swept');
});

test('the description written into a GeoTIFF says what it is, how it was placed, the licence and the credit; a licence-less one does not invent them', async () => {
  const { tiffDescription } = await import('../src/engine/georef/geotiff.js');
  const { TOOL_NAME } = await import('../src/engine/georef/author.js');
  const flat = tiffDescription('flat', { fit: { fit: 'helmert' }, licence: 'CC0', attribution: 'A. Surveyor', version: '1.0' });
  assert.match(flat, /not resampled/); assert.match(flat, /Helmert/); assert.ok(flat.includes(`made with ${TOOL_NAME} 1.0.`)); assert.match(flat, /Licence of the image: CC0\./); assert.match(flat, /Credit: A\. Surveyor\./);
  const warped = tiffDescription('warped', { fit: { fit: 'thinPlateSpline' }, licence: null, attribution: null, version: null, z: 14 });
  assert.match(warped, /north up/); assert.match(warped, /thin plate spline/); assert.match(warped, /zoom 14/); assert.doesNotMatch(warped, /Licence|Credit/);
});
