// The map-image tool's tile maker: a worker that draws the image where the fit puts it and writes it as web map
// tiles in one PMTiles file (slice 2 of docs/plans/georeference-a-map.md; the spike that measured it, 14.9). Away
// from the page, so that the page keeps answering while it works; started from a blob: that imports it
// (permissions.blobWorkerUrl), so that it is under the page's Content Security Policy. It asks no site for anything:
// the image is the one kept in this browser's private storage (or the file handed over), and what it writes goes
// into that same folder.
//
// The page does the fitting and hands over the forward mesh (src/engine/georef/warp.js, forwardMesh): the corners
// of a grid over the image and where the fit puts each. So the fitting library is not loaded here, and the tiles are
// drawn from the same numbers as everything else the tool says. The order of work is src/engine/georef/tiler.js's.
//
// In:  { cmd: 'run', mesh, z, format: 'png' | 'webp', limit, file (the image, a File), stored (true: it is also kept
//        in the folder), size, folder, name (the archive's), options: { bounds, center, metadata } }
// Out: { progress: { stage: 'decode' | 'draw' | 'write' | 'check', done?, total?, slow? } }
//      { done: { name, size, tiles, contents, minZoom, maxZoom, checked, ms, format } }
//      { error: { kind: 'no-storage' | 'no-room' | 'decode' | 'no-webp' | 'verify' | 'plan' | 'failed', message, bad? } }
// Cancelling is the page's worker.terminate(), which frees the decoded image and every canvas at once (measured);
// the page then removes what was half written.
import { TILE, GROW, MEASURED, SLOW_FACTOR, SPOOL, tilePlan, drawMesh } from '../engine/georef/warp.js';
import { makeTiles, writeArchive, verifyArchive } from '../engine/georef/tiler.js';

const fail = (kind, message, more = {}) => Object.assign(new Error(message), { kind, ...more });
const hex = (buf) => { let s = ''; for (const b of new Uint8Array(buf)) s += b.toString(16).padStart(2, '0'); return s; };
const sha256 = async (bytes) => hex(await crypto.subtle.digest('SHA-256', bytes));

/** A file in the folder, through a synchronous access handle; every write checked whole (a short write is the browser's allowance used up). */
async function open(dir, name) {
  let h;
  try { h = await (await dir.getFileHandle(name, { create: true })).createSyncAccessHandle(); } catch (e) { throw fail('no-storage', String(e?.message || e)); }
  h.truncate(0);
  let at = 0;
  return {
    write(bytes) {
      let n;
      try { n = h.write(bytes, { at }); } catch (e) { throw fail('no-room', String(e?.message || e)); }
      if (n !== bytes.byteLength) throw fail('no-room', 'a write was cut short');
      const was = at; at += n; return was;
    },
    read(offset, length) { const b = new Uint8Array(length); if (h.read(b, { at: offset }) !== length) throw fail('failed', 'a tile put away could not be read back'); return b; },
    size: () => at,
    flush() { try { h.flush(); } catch (e) { throw fail('no-room', String(e?.message || e)); } if (h.getSize() !== at) throw fail('no-room', 'the file is not as long as what was written'); },
    close() { try { h.close(); } catch { /* closed as far as it can be */ } },
  };
}

async function run(p) {
  const t0 = performance.now(), say = (o) => postMessage({ progress: o });
  const format = p.format === 'webp' ? 'webp' : 'png', mime = `image/${format}`;
  let dir;
  try { dir = await (await navigator.storage.getDirectory()).getDirectoryHandle(p.folder, { create: true }); } catch (e) { throw fail('no-storage', String(e?.message || e)); }
  // The image: the copy kept in the folder when it is whole, else the file handed over. Decoded once, as stored (not turned).
  say({ stage: 'decode' });
  let file = p.file;
  if (p.stored) { try { const kept = await (await dir.getFileHandle('image')).getFile(); if (kept.size === p.size) file = kept; } catch { /* the file handed over is used */ } }
  let bmp;
  try { bmp = await createImageBitmap(file, { imageOrientation: 'none' }); } catch (e) { throw fail('decode', String(e?.message || e)); }
  const { mesh } = p;
  if (bmp.width !== mesh.width || bmp.height !== mesh.height) throw fail('decode', 'the image is not the size the fit was made for');
  const plan = tilePlan(mesh, p.z, { limit: p.limit });
  if (!plan.exact || plan.over) throw fail('plan', `${plan.total} tiles`);

  for (const name of [SPOOL, p.name]) { try { await dir.removeEntry(name); } catch { /* none there */ } }
  const spool = await open(dir, SPOOL);
  let out = null;
  try {
    const canvas = () => { const c = new OffscreenCanvas(TILE, TILE); return [c, c.getContext('2d', { willReadFrequently: true })]; };
    let started = null, slow = false, wrong = false;
    const renderLeaf = (x, y, list) => {
      started ??= performance.now();
      const [c, g] = canvas();
      g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'medium';
      drawMesh(g, bmp, mesh, plan.tris, plan.vx, plan.vy, { list, ox: x * TILE, oy: y * TILE, iw: bmp.width, ih: bmp.height, cw: TILE, ch: TILE, grow: GROW });
      return c;
    };
    const compose = (kids) => {
      const big = new OffscreenCanvas(TILE * 2, TILE * 2), bg = big.getContext('2d');
      for (const [dx, dy, kc] of kids) bg.drawImage(kc, dx * TILE, dy * TILE);
      const [c, g] = canvas();
      g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
      g.drawImage(big, 0, 0, TILE, TILE);
      return c;
    };
    const encode = async (c) => {
      const b = await c.convertToBlob(format === 'webp' ? { type: mime, quality: 0.8 } : { type: mime });
      // A browser with no WebP encoder answers with a PNG and says nothing: the archive would then call its tiles what they are not.
      if (b.type !== mime) { wrong = true; throw fail('no-webp', b.type); }
      return new Uint8Array(await b.arrayBuffer());
    };
    const tiles = await makeTiles({ plan, renderLeaf, compose, encode, digest: sha256, spool,
      onProgress: ({ done, total }) => {
        // Slow: the first tiles (twenty or more) taking over SLOW_FACTOR times what was measured in Chromium. Said once, and kept.
        if (!slow && done >= 20 && started !== null && (performance.now() - started) / done > SLOW_FACTOR * MEASURED[format].ms) slow = true;
        say({ stage: 'draw', done, total, slow });
      } });
    bmp.close();
    if (wrong) throw fail('no-webp', '');

    say({ stage: 'write', done: 0, total: tiles.length });
    out = await open(dir, p.name);
    const made = writeArchive({ tiles, spool, out, options: { tileType: format, ...p.options } });
    out.flush();
    if (out.size() !== made.size) throw fail('no-room', 'the archive is not as long as it should be');
    spool.close(); try { await dir.removeEntry(SPOOL); } catch { /* left: removed at the next run, or with the map */ }

    // The gate: every tile read back through the pmtiles library's own reader, its checksum compared with the one taken when it was encoded.
    say({ stage: 'check', done: 0, total: tiles.length });
    const source = { getKey: () => p.name, getBytes: async (offset, length) => { const b = out.read(offset, Math.min(length, made.size - offset)); return { data: b.buffer }; } };
    const { checked, bad } = await verifyArchive(source, tiles, sha256, { tileType: format, onProgress: ({ done, total }) => say({ stage: 'check', done, total }) });
    out.close(); out = null;
    if (bad.length || checked !== tiles.length) {
      try { await dir.removeEntry(p.name); } catch { /* could not be removed: it is not offered */ }
      throw fail('verify', `${bad.length} of ${tiles.length}`, { bad: bad.slice(0, 5), badCount: bad.length });
    }
    return { name: p.name, size: made.size, tiles: tiles.length, contents: made.contents, minZoom: made.minZoom, maxZoom: made.maxZoom, checked, ms: Math.round(performance.now() - t0), format, slow };
  } catch (e) {
    spool.close(); out?.close();
    for (const name of [SPOOL, p.name]) { try { await dir.removeEntry(name); } catch { /* none there */ } }
    throw e;
  }
}

self.onmessage = async ({ data }) => {
  if (data?.cmd !== 'run') return;
  try { postMessage({ done: await run(data) }); }
  catch (e) { postMessage({ error: { kind: e?.kind || (e?.name === 'QuotaExceededError' ? 'no-room' : 'failed'), message: String(e?.message || e).slice(0, 300), bad: e?.bad ?? null, badCount: e?.badCount ?? null } }); }
};
