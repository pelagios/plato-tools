// The map-image tool's GeoTIFF maker: a worker that writes the image as a tiled, Deflate GeoTIFF (slice B of
// docs/plans/georeference-a-map.md, 14.10), a tile at a time, straight into a file in the browser's private storage, so that what is
// held is the decoded image and one tile, never a second copy of the picture. Away from the page, started from a blob: that imports
// it (permissions.blobWorkerUrl), so that it is under the page's Content Security Policy. It asks no site for anything.
//
// Two kinds of file (src/engine/georef/tiff-tiles.js is the format):
//   'flat'    the image as it is, its own pixels as stored (decodeStored: the grid the control points are in, never turned), not
//             resampled; georeferenced by the fit's affine as a ModelTransformation. RGB, or RGBA when the image has see-through.
//   'warped'  the image drawn where the fit puts it, at ONE zoom, by the same triangles as the web map tiles (warp.js, drawMesh),
//             on the tile grid of that zoom, north up, RGBA so that outside the map is see-through; a tiepoint and a pixel scale.
//
// In:  { cmd: 'run', kind, file (the image, a File), stored, size, folder, name (this run's own file), description, limit,
//        flat: { affine: [a..f], opaque (true: no alpha to look for) },
//        warped: { mesh, z } }
// Out: { progress: { stage: 'decode' | 'scan' | 'draw' | 'check', done?, total?, slow? } }
//      { done: { name, size, width, height, samples, gridTiles, dataTiles, distinct, ifdAt, check, ms, kind, geo } }
//      { error: { kind: 'no-storage' | 'no-room' | 'decode' | 'plan' | 'too-big' | 'verify' | 'failed', message, bad? } }
// Cancelling is the page's worker.terminate(); the page then removes what was half written.
//
// The gate: the file's handle is CLOSED once it is written, and the file is opened again as any reader would (read only, from the
// folder); its header, its directory and every distinct tile are read back and held to what was written (verifyTiff).
import { TILE, GROW, SLOW_FACTOR, MEASURED_TIFF, tilePlan, keyOf, drawMesh } from '../engine/georef/warp.js';
import { decodeStored } from './orientation.js';
import { tiffToBitmap } from './tiff-bitmap.js';
import { writeTiledTiff, verifyTiff, warpedBudget, tiffBudget, checkBudget, checkFlatInput, utf8Length, TiffRefusal } from '../engine/georef/tiff-tiles.js';

const fail = (kind, message, more = {}) => Object.assign(new Error(message), { kind, ...more });
const hex = (buf) => { let s = ''; for (const b of new Uint8Array(buf)) s += b.toString(16).padStart(2, '0'); return s; };
const sha256 = async (bytes) => hex(await crypto.subtle.digest('SHA-256', bytes));

/** A file in the folder, through a synchronous access handle; every write checked whole (a short write is the browser's allowance used up). */
async function open(dir, name) {
  let h;
  try { h = await (await dir.getFileHandle(name, { create: true })).createSyncAccessHandle(); } catch (e) { throw fail('no-storage', String(e?.message || e)); }
  h.truncate(0);
  let at = 0;
  const put = (bytes, where) => {
    let n;
    try { n = h.write(bytes, { at: where }); } catch (e) { throw fail('no-room', String(e?.message || e)); }
    if (n !== bytes.byteLength) throw fail('no-room', 'a write was cut short');
  };
  return {
    write(bytes) { put(bytes, at); at += bytes.byteLength; },
    writeAt(bytes, where) { put(bytes, where); },
    size: () => at,
    flush() { try { h.flush(); } catch (e) { throw fail('no-room', String(e?.message || e)); } if (h.getSize() !== at) throw fail('no-room', 'the file is not as long as what was written'); },
    close() { try { h.close(); } catch { /* closed as far as it can be */ } },
  };
}

async function run(p) {
  const t0 = performance.now(), say = (o) => postMessage({ progress: o });
  const kind = p.kind === 'warped' ? 'warped' : 'flat';
  if (typeof p.name !== 'string') throw fail('failed', 'the run was given no file of its own');
  let dir;
  try { dir = await (await navigator.storage.getDirectory()).getDirectoryHandle(p.folder, { create: true }); } catch (e) { throw fail('no-storage', String(e?.message || e)); }
  say({ stage: 'decode' });
  let file = p.file;
  if (p.stored) { try { const kept = await (await dir.getFileHandle('image')).getFile(); if (kept.size === p.size) file = kept; } catch { /* the file handed over is used */ } }
  let bmp;
  try { bmp = (await decodeStored(file, { tiff: tiffToBitmap })).bitmap; } catch (e) { throw fail('decode', String(e?.message || e)); }
  const canvas = new OffscreenCanvas(TILE, TILE), g = canvas.getContext('2d', { willReadFrequently: true });
  const pixels = () => new Uint8Array(g.getImageData(0, 0, TILE, TILE).data.buffer);   // unassociated RGBA, as the canvas gives it

  let width, height, samples, geo, tileAt, dataTiles = null;
  if (kind === 'flat') {
    checkFlatInput(bmp, { width: p.flat.width, height: p.flat.height, affine: p.flat.affine });   // the image decoded is the one the fit was made for
    width = bmp.width; height = bmp.height;
    const [a, b, c, d, e, f] = p.flat.affine;
    geo = { matrix: [a, b, 0, c, d, e, 0, f, 0, 0, 0, 0, 0, 0, 0, 1] };
    const draw = (tx, ty) => {
      g.clearRect(0, 0, TILE, TILE);
      g.imageSmoothingEnabled = false;
      const sw = Math.min(TILE, width - tx * TILE), sh = Math.min(TILE, height - ty * TILE);
      g.drawImage(bmp, tx * TILE, ty * TILE, sw, sh, 0, 0, sw, sh);
      return { sw, sh };
    };
    const nx = Math.ceil(width / TILE), ny = Math.ceil(height / TILE);
    // The worst case first, with the larger of the two kinds of file (RGBA), before a pixel is read: 4 GiB is not guessed at.
    const refuseBig = (n) => checkBudget(tiffBudget({ gridTiles: nx * ny, samples: n, textBytes: utf8Length(p.description) + 1 }), 'This GeoTIFF', 'Use the web map tiles, or the sidecar files beside the image.');
    refuseBig(p.flat.opaque ? 3 : 4);
    // Does the picture have any see-through? A JPEG cannot. Anything else is looked at, a tile at a time (one pass over the pixels, no copy kept).
    let alpha = false;
    if (!p.flat.opaque) {
      for (let ty = 0, n = 0; ty < ny && !alpha; ty++) for (let tx = 0; tx < nx && !alpha; tx++, n++) {
        const { sw, sh } = draw(tx, ty), px = pixels();
        for (let r = 0; r < sh && !alpha; r++) for (let cc = 0; cc < sw; cc++) if (px[(r * TILE + cc) * 4 + 3] !== 255) { alpha = true; break; }
        if (n % 10 === 0) say({ stage: 'scan', done: n + 1, total: nx * ny });
      }
    }
    samples = alpha ? 4 : 3;
    const rgb = new Uint8Array(TILE * TILE * 3);
    tileAt = (tx, ty) => {
      draw(tx, ty);
      const px = pixels();
      if (samples === 4) return px;
      for (let i = 0, j = 0; i < px.length; i += 4, j += 3) { rgb[j] = px[i]; rgb[j + 1] = px[i + 1]; rgb[j + 2] = px[i + 2]; }
      return rgb;
    };
  } else {
    const { mesh, z } = p.warped;
    if (bmp.width !== mesh.width || bmp.height !== mesh.height) throw fail('decode', 'the image is not the size the fit was made for');
    const plan = tilePlan(mesh, z, { limit: p.limit });
    if (!plan.exact) throw fail('plan', `${plan.total} tiles`);
    samples = 4;
    const b = warpedBudget(plan, samples, p.limit, utf8Length(p.description) + 1);
    if (b.tooMany || b.tooWide) throw fail('plan', `${b.grid.data} tiles in a grid of ${b.grid.nx} by ${b.grid.ny}`);
    try { checkBudget(b.bytes, 'This GeoTIFF'); } catch (e) { throw fail('too-big', e.message); }
    const grid = b.grid;
    width = grid.width; height = grid.height; dataTiles = grid.data;
    geo = { origin: [grid.originX, grid.originY], pixel: [grid.res, grid.res] };
    g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'medium';
    let started = null, slow = false, made = 0;
    tileAt = (tx, ty) => {
      const x = grid.x0 + tx, y = grid.y0 + ty, list = plan.leaves.get(keyOf(x, y, z));
      if (!list) return null;
      started ??= performance.now();
      g.clearRect(0, 0, TILE, TILE);
      drawMesh(g, bmp, mesh, plan.tris, plan.vx, plan.vy, { list, ox: x * TILE, oy: y * TILE, iw: bmp.width, ih: bmp.height, cw: TILE, ch: TILE, grow: GROW });
      made++;
      if (!slow && made >= 20 && (performance.now() - started) / made > SLOW_FACTOR * MEASURED_TIFF.warped.ms) { slow = true; say({ stage: 'draw', done: made, total: dataTiles, slow: true }); }
      return pixels();
    };
  }

  const out = await open(dir, p.name);
  try {
    const nx = Math.ceil(width / TILE), ny = Math.ceil(height / TILE);
    say({ stage: 'draw', done: 0, total: nx * ny });
    const res = await writeTiledTiff({ width, height, samples, geo, description: p.description, dataTiles, tileAt, digest: sha256, write: (b) => out.write(b),
      onProgress: ({ done, total }) => say({ stage: 'draw', done, total }) });
    bmp.close();
    out.writeAt(res.header, 0);
    out.flush();
    if (out.size() !== res.size) throw fail('no-room', 'the file is not as long as it should be');
    out.close();

    say({ stage: 'check', done: 0, total: 1 });
    let kept;
    try { kept = await (await dir.getFileHandle(p.name)).getFile(); } catch (e) { throw fail('verify', `the file could not be opened again (${String(e?.message || e).slice(0, 80)})`); }
    const read = async (offset, length) => new Uint8Array(await kept.slice(offset, offset + length).arrayBuffer());
    const expect = { size: res.size, width, height, samples, geo, description: p.description, tiles: res.tiles, ifdAt: res.ifdAt, digest: sha256 };
    const { checked, bad } = await verifyTiff(read, kept.size, expect);
    if (bad.length) { try { await dir.removeEntry(p.name); } catch { /* it is not offered */ } throw fail('verify', `${bad.length}`, { bad: bad.slice(0, 5), badCount: bad.length }); }
    say({ stage: 'check', done: checked, total: checked });
    const head = new Uint8Array(await kept.slice(0, 8).arrayBuffer()), tail = new Uint8Array(await kept.slice(res.ifdAt, kept.size).arrayBuffer()), both = new Uint8Array(head.length + tail.length);
    both.set(head); both.set(tail, head.length);
    return { name: p.name, size: res.size, width, height, samples, gridTiles: nx * ny, dataTiles: dataTiles ?? nx * ny, distinct: checked, ifdAt: res.ifdAt, check: await sha256(both), ms: Math.round(performance.now() - t0), kind, geo };
  } catch (e) {
    out.close();
    try { await dir.removeEntry(p.name); } catch { /* none there, or still held: the page removes it */ }
    throw e;
  }
}

self.onmessageerror = () => postMessage({ error: { kind: 'failed', message: 'the work handed over could not be read', bad: null, badCount: null } });
self.onmessage = async ({ data }) => {
  if (data?.cmd !== 'run') return;
  try { postMessage({ done: await run(data) }); }
  catch (e) {
    const kind = e instanceof TiffRefusal ? 'too-big' : e?.kind || (e?.name === 'QuotaExceededError' ? 'no-room' : 'failed');
    postMessage({ error: { kind, message: String(e?.message || e).slice(0, 400), bad: e?.bad ?? null, badCount: e?.badCount ?? null } });
  }
};
