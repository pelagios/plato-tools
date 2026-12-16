// The files that give a GIS the original map image where it is (src/engine/georef/geotiff.js): the unwarped GeoTIFF
// (the JPEG's own bytes in a TIFF), the .aux.xml sidecar and the .vrt of control points. The TIFF is read back by a
// small reader written here, which knows nothing of the writer: it walks the directory of tags from the header.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { auxXml, vrtWithGcps, inspectJpeg, bandsOf, geotiffParts, geoTransformOf, MAX_TIFF_BYTES, WKT_3857 } from '../src/engine/georef/geotiff.js';
import { fitPoints, worldFile, TOOL_NAME } from '../src/engine/georef/author.js';
import { toMercator } from '../src/engine/georef/index.js';

const jpeg = (n) => new Uint8Array(readFileSync(`test/fixtures/georef/jpeg/${n}.jpg`));
const join = (parts) => Buffer.concat(parts.map((p) => Buffer.from(p)));

// ---- An independent reader of a classic TIFF ------------------------------------------------------------
const SIZES = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 12: 8 };
function readTiff(buf) {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  assert.equal(String.fromCharCode(buf[0], buf[1]), 'II');
  assert.equal(dv.getUint16(2, true), 42);
  const at = dv.getUint32(4, true);
  const n = dv.getUint16(at, true), tags = {};
  for (let k = 0; k < n; k++) {
    const o = at + 2 + 12 * k, tag = dv.getUint16(o, true), type = dv.getUint16(o + 2, true), count = dv.getUint32(o + 4, true);
    const bytes = SIZES[type] * count, where = bytes <= 4 ? o + 8 : dv.getUint32(o + 8, true);
    assert.ok(where + bytes <= buf.length, `tag ${tag} lies inside the file`);
    const v = [];
    for (let j = 0; j < count; j++) {
      const p = where + j * SIZES[type];
      v.push(type === 3 ? dv.getUint16(p, true) : type === 4 ? dv.getUint32(p, true) : type === 12 ? dv.getFloat64(p, true) : buf[p]);
    }
    assert.ok(!(tag in tags), `tag ${tag} once`);
    tags[tag] = { type, count, v: type === 2 ? Buffer.from(v).toString('utf8').replace(/\0$/, '') : v };
    if (k > 0) assert.ok(tag > prev, 'tags in increasing order'); var prev = tag;     // eslint-disable-line no-var
  }
  assert.equal(dv.getUint32(at + 2 + 12 * n, true), 0, 'one directory only');
  return tags;
}
/** The ModelTransformation as a function of a pixel: x = row 1, y = row 2 of its 4 x 4 matrix. */
const modelAt = (m, px, py) => [m[0] * px + m[1] * py + m[3], m[4] * px + m[5] * py + m[7]];

// A fit of a few control points, 10 m a pixel and turned 20 degrees, as the page makes it.
const W = 37, H = 21;
const POINTS = [[2, 3], [30, 4], [31, 18], [3, 17], [15, 10]].map(([x, y], i) => {
  const th = (20 * Math.PI) / 180, s = 10, ex = 1000000 + s * (Math.cos(th) * x + Math.sin(th) * y), ey = 6700000 + s * (Math.sin(th) * x - Math.cos(th) * y);
  const lon = (ex / 6378137) * (180 / Math.PI), lat = (2 * Math.atan(Math.exp(ey / 6378137)) - Math.PI / 2) * (180 / Math.PI);
  return { pixel: [x, y], geo: [lon, lat], label: `P${i + 1}` };
});
const fit = await fitPoints(POINTS, { width: W, height: H, fit: 'polynomial' });
const helmert = await fitPoints(POINTS, { width: W, height: H, fit: 'helmert' });
const spline = await fitPoints(POINTS, { width: W, height: H, fit: 'thinPlateSpline' });

test('the GeoTIFF is the JPEG file, byte for byte, as the one strip of a TIFF whose tags say what the JPEG is', async () => {
  const src = jpeg('colour-420');
  const r = await geotiffParts(src, fit, { width: W, height: H, licence: 'Public domain', attribution: 'The Survey Office', version: '1.2.3' });
  const file = join(r.parts);
  assert.equal(file.length, r.size);
  const t = readTiff(file);
  assert.deepEqual(t[256].v, [W]); assert.deepEqual(t[257].v, [H]);
  assert.deepEqual(t[258].v, [8, 8, 8]); assert.deepEqual(t[277].v, [3]);
  assert.deepEqual(t[259].v, [7], 'JPEG');
  assert.deepEqual(t[262].v, [6], 'YCbCr');
  assert.deepEqual(t[530].v, [2, 2], 'the JPEG\'s own 4:2:0 sampling');
  assert.deepEqual(t[278].v, [H]); assert.deepEqual(t[284].v, [1]);
  // One strip; its bytes are the JPEG's, all of them; nothing follows.
  assert.equal(t[273].count, 1); assert.equal(t[279].count, 1);
  const [off] = t[273].v, [len] = t[279].v;
  assert.equal(len, src.length); assert.equal(off + len, file.length);
  assert.ok(file.subarray(off, off + len).equals(Buffer.from(src)), 'the JPEG bytes are unchanged');
  assert.equal(off % 2, 0, 'the strip starts on a word');
  // The description carries the licence and the tool's name.
  assert.ok(t[270].v.includes('Licence of the image: Public domain.') && t[270].v.includes('Credit: The Survey Office.') && t[270].v.includes(TOOL_NAME) && t[270].v.includes('1.2.3'));
  // The same Blob-less call parts: the source is passed on, not copied.
  assert.equal(r.parts[1], src);
});

test('ModelTransformation is the fit\'s affine: pixel (0, 0) is the top left CORNER and the far corner is where the fit puts it; the world file is half a pixel in', async () => {
  const r = await geotiffParts(jpeg('colour-420'), fit, { width: W, height: H });
  const t = readTiff(join(r.parts));
  assert.equal(t[34264].type, 12); assert.equal(t[34264].count, 16);
  const m = t[34264].v;
  assert.deepEqual([m[2], m[6], m[8], m[9], m[10], m[11], m[12], m[13], m[14], m[15]], [0, 0, 0, 0, 0, 0, 0, 0, 0, 1], 'a plane: no z, no perspective');
  const near = (a, b, tol = 1e-6) => assert.ok(Math.abs(a - b) <= tol, `${a} is within ${tol} of ${b}`);
  for (const [px, py] of [[0, 0], [W, H], [W, 0], [0, H], [12.5, 7.25]]) {
    const want = fit.mercator([px, py]), got = modelAt(m, px, py);
    near(got[0], want[0]); near(got[1], want[1]);
  }
  // The corner convention, against the world file's half pixel: its last two lines are the pixel's CENTRE, one half step of each axis in.
  const wf = worldFile(fit).trim().split('\n').map(Number);
  near(wf[4], modelAt(m, 0.5, 0.5)[0], 1e-6); near(wf[5], modelAt(m, 0.5, 0.5)[1], 1e-6);
  assert.ok(Math.hypot(wf[4] - m[3], wf[5] - m[7]) > 1, 'and not the corner');
  // A Helmert fit, which has the same kind of affine, is written the same way.
  const h = readTiff(join((await geotiffParts(jpeg('colour-420'), helmert, { width: W, height: H })).parts));
  near(modelAt(h[34264].v, W, H)[0], helmert.mercator([W, H])[0]);
});

test('the GeoKeyDirectory says a projected CRS, PixelIsArea, EPSG:3857', async () => {
  const t = readTiff(join((await geotiffParts(jpeg('colour-420'), fit, {})).parts));
  const k = t[34735].v, keys = {};
  assert.deepEqual(k.slice(0, 3), [1, 1, 0]); assert.equal(k[3], 3);
  for (let i = 0; i < k[3]; i++) keys[k[4 + 4 * i]] = k.slice(5 + 4 * i, 8 + 4 * i);
  assert.deepEqual(keys[1024], [0, 1, 1], 'ModelType: projected');
  assert.deepEqual(keys[1025], [0, 1, 1], 'RasterType: PixelIsArea');
  assert.deepEqual(keys[3072], [0, 1, 3857], 'the CRS is EPSG:3857');
});

test('a grey JPEG is one band of Photometric 1; the colour space is what the JPEG says, not a guess', async () => {
  const g = readTiff(join((await geotiffParts(jpeg('grey'), fit, {})).parts));
  assert.deepEqual([g[277].v[0], g[258].v, g[262].v[0], 530 in g], [1, [8], 1, false]);
  const c = await inspectJpeg(jpeg('colour-420'));
  assert.deepEqual([c.ok, c.width, c.height, c.components, c.sampling, c.ycc, c.baseline], [true, W, H, 3, [2, 2], true, true]);
  assert.equal((await inspectJpeg(jpeg('grey'))).components, 1);
});

test('a Blob (a File) is wrapped as well as bytes, and read through slices, and the result is a list of parts for a Blob', async () => {
  const src = jpeg('colour-420');
  const r = await geotiffParts(new Blob([src]), fit, { width: W, height: H });
  const bytes = join(await Promise.all(r.parts.map(async (p) => (p instanceof Blob ? new Uint8Array(await p.arrayBuffer()) : p))));
  assert.ok(bytes.equals(join((await geotiffParts(src, fit, { width: W, height: H })).parts)), 'the same file from a Blob as from bytes');
  assert.equal(new Blob(r.parts).size, r.size);
});

test('what is not a baseline 8-bit JPEG with one or three channels is refused in words, and each refusal is for its own reason', async () => {
  const no = async (src, re) => assert.rejects(geotiffParts(src, fit, {}), (e) => e.name === 'DataError' && re.test(e.message), String(re));
  await no(jpeg('progressive'), /progressive JPEG/);
  await no(jpeg('cmyk'), /four colour channels \(CMYK\)/);
  await no(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0]), /does not begin as a JPEG/);
  await no(new Uint8Array([0xff, 0xd8]), /too short/);
  // Hand-made frame headers: arithmetic coding, 12 bits, two channels, a size that is not the tool's.
  const frame = (marker, precision = 8, channels = 3) => Uint8Array.from([0xff, 0xd8, 0xff, marker, 0, 8 + 3 * channels, precision, 0, 4, 0, 4, channels, ...Array.from({ length: channels }, (_, i) => [i + 1, 0x11, 0]).flat(), 0xff, 0xda, 0, 2]);
  await no(frame(0xc9), /arithmetic/);
  await no(frame(0xc3), /not a baseline JPEG/);
  await no(frame(0xc1, 12), /12 bits/);
  await no(frame(0xc0, 8, 2), /2 colour channels/);
  // Controls: the same hand-made frames that are acceptable are taken, so the refusals above are for their reasons.
  assert.equal((await inspectJpeg(frame(0xc0))).ok, true);
  assert.equal((await inspectJpeg(frame(0xc1))).ok, true);
  assert.equal((await inspectJpeg(frame(0xc0, 8, 1))).components, 1);
  await assert.rejects(geotiffParts(jpeg('colour-420'), fit, { width: W + 1, height: H }), /says it is 37 by 21 pixels/);
  // A spline has no single affine: no GeoTIFF, and no sidecar.
  await assert.rejects(geotiffParts(jpeg('colour-420'), spline, {}), /thin plate spline has no single transform/);
  assert.equal(spline.affine, null);
});

test('Adobe\'s marker with transform 0 says the three channels are RGB, not YCbCr; a JFIF marker says YCbCr', async () => {
  const sof = [0xff, 0xc0, 0, 17, 8, 0, 4, 0, 4, 3, 1, 0x11, 0, 2, 0x11, 0, 3, 0x11, 0], adobe = (t) => [0xff, 0xee, 0, 14, 0x41, 0x64, 0x6f, 0x62, 0x65, 0, 100, 0, 0, 0, 0, t].slice(0, 16);
  const mk = (...segments) => Uint8Array.from([0xff, 0xd8, ...segments.flat(), ...sof, 0xff, 0xda, 0, 2]);
  assert.equal((await inspectJpeg(mk(adobe(0)))).ycc, false);
  assert.equal((await inspectJpeg(mk(adobe(1)))).ycc, true);
  assert.equal((await inspectJpeg(mk([]))).ycc, true);
  const t = readTiff(join((await geotiffParts(mk(adobe(0)), fit, {})).parts));
  assert.equal(t[262].v[0], 2, 'Photometric RGB');
});

test('the 4 GiB guard: a file that would not fit 32-bit offsets is refused, one just inside is not, and nothing is read for it', async () => {
  const fake = (size) => ({ size, arrayBuffer() {}, slice() { throw new Error('read'); } });
  await assert.rejects(geotiffParts(fake(MAX_TIFF_BYTES), fit, {}), /holds at most 4 GiB/);
  await assert.rejects(geotiffParts(fake(2 ** 32), fit, {}), /holds at most 4 GiB/);
  // Just inside: the size is not what refuses it (it is then read, and the fake cannot be read).
  await assert.rejects(geotiffParts(fake(MAX_TIFF_BYTES - 5000), fit, {}), /^Error: read$/);
  // The limit is on the whole file, head and strip: a file that is 4 GiB less a few bytes, with a head that needs more, is refused too.
  await assert.rejects(geotiffParts(fake(MAX_TIFF_BYTES - 100), fit, {}), /holds at most 4 GiB/);
});

test('the .aux.xml is GDAL\'s PAM: the CRS is EPSG:3857 and the geotransform is the fit\'s affine, [c, a, b, f, d, e], pixel measured from the corner', () => {
  const x = auxXml(fit);
  const gt = /<GeoTransform>([^<]+)<\/GeoTransform>/.exec(x)[1].split(',').map(Number);
  assert.deepEqual(gt, geoTransformOf(fit.affine));
  const [a, b, c, d, e, f] = fit.affine;
  assert.deepEqual(gt, [c, a, b, f, d, e]);
  assert.ok(x.startsWith('<PAMDataset>') && x.trimEnd().endsWith('</PAMDataset>'));
  const srs = /<SRS[^>]*>([^<]+)<\/SRS>/.exec(x)[1].replace(/&quot;/g, '"');
  assert.equal(srs, WKT_3857); assert.ok(srs.endsWith('AUTHORITY["EPSG","3857"]]'));
  assert.throws(() => auxXml(spline), /thin plate spline has no single transform/);   // and a straight fit is not refused, above
});

test('the .vrt lists every control point as a GCP with its pixel, line and EPSG:3857 position, for any fit (the spline included: it needs only the points), and names the image', () => {
  {   // the points alone are used, so that the spline (which has no affine) gets the same file as a straight fit
    const v = vrtWithGcps(POINTS, { name: 'my map.jpg', width: W, height: H, bands: 3 });
    assert.match(v, /<VRTDataset rasterXSize="37" rasterYSize="21">/);
    assert.match(v, /<GCPList Projection="EPSG:3857">/);
    const gcps = [...v.matchAll(/<GCP Id="(\d+)" Info="([^"]*)" Pixel="([^"]+)" Line="([^"]+)" X="([^"]+)" Y="([^"]+)"\/>/g)];
    assert.equal(gcps.length, POINTS.length);
    gcps.forEach((g, i) => {
      const [x, y] = toMercator(POINTS[i].geo);
      assert.equal(g[2], POINTS[i].label);
      assert.equal(Number(g[3]), POINTS[i].pixel[0]); assert.equal(Number(g[4]), POINTS[i].pixel[1]);
      assert.ok(Math.abs(Number(g[5]) - x) < 1e-6 && Math.abs(Number(g[6]) - y) < 1e-6, `GCP ${i + 1} is the point's position in metres`);
    });
    assert.equal([...v.matchAll(/<VRTRasterBand /g)].length, 3);
    assert.match(v, /<SourceFilename relativeToVRT="1">my map\.jpg<\/SourceFilename>/);
    assert.match(v, /gdalwarp -tps/); assert.match(v, /warps from it on demand|GDAL warps from it on demand/); assert.match(v, /approximates the one in the tool/);
  }
  assert.match(vrtWithGcps(POINTS, { name: 'a.png', width: 3, height: 3, bands: 1 }), /<ColorInterp>Gray<\/ColorInterp>/);
  assert.match(vrtWithGcps(POINTS, { name: 'a.png', width: 3, height: 3, bands: 4 }), /<ColorInterp>Alpha<\/ColorInterp>/);
  assert.match(vrtWithGcps([{ pixel: [1, 2], geo: [0, 0], label: 'A "b" <c>' }, ...POINTS.slice(0, 2)], { name: 'a&b.jpg', width: 3, height: 3, bands: 3 }), /Info="A &quot;b&quot; &lt;c&gt;"[\s\S]*a&amp;b\.jpg/, 'text is escaped');
  assert.throws(() => vrtWithGcps(POINTS.slice(0, 2), { name: 'a.jpg', width: 3, height: 3, bands: 3 }), /at least three control points/);
  assert.throws(() => vrtWithGcps(POINTS, { name: 'a.jpg', width: 3, height: 3, bands: 5 }), /number of colour bands/);
});

test('the number of bands GDAL will see: from the JPEG\'s frame header or the PNG\'s header, and not known for a palette, 16-bit, CMYK or WebP file', async () => {
  const png = (colour, depth) => { const b = new Uint8Array(33); b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 4, 0, 0, 0, 4, depth, colour]); return b; };
  assert.equal(await bandsOf(jpeg('colour-420'), 'image/jpeg'), 3);
  assert.equal(await bandsOf(jpeg('grey'), 'image/jpeg'), 1);
  assert.equal(await bandsOf(jpeg('progressive'), 'image/jpeg'), 3, 'a progressive JPEG is refused for the GeoTIFF but its bands are known for the .vrt');
  assert.equal(await bandsOf(jpeg('cmyk'), 'image/jpeg'), null);
  assert.equal(await bandsOf(png(2, 8), 'image/png'), 3); assert.equal(await bandsOf(png(6, 8), 'image/png'), 4);
  assert.equal(await bandsOf(png(0, 8), 'image/png'), 1); assert.equal(await bandsOf(png(4, 8), 'image/png'), 2);
  assert.equal(await bandsOf(png(3, 8), 'image/png'), null); assert.equal(await bandsOf(png(2, 16), 'image/png'), null);
  assert.equal(await bandsOf(new Uint8Array(40), 'image/png'), null);
  assert.equal(await bandsOf(new Uint8Array(40), 'image/webp'), null);
});
