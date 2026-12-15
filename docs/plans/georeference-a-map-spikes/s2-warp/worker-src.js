// Slice-2 warp spike worker: decode once, forward mesh, tile render, PMTiles + tiled GeoTIFF into OPFS.
import { GcpTransformer } from '@allmaps/transform';
import { zlibSync } from 'fflate';
import { buildPMTiles } from './pmtiles-writer.js';
import { createTiffWriter } from './tiff-stream-writer.js';

const A = 6378137, D2R = Math.PI / 180, EXT = Math.PI * A, TILE = 256;
const toMerc = ([lon, lat]) => [A * lon * D2R, A * Math.log(Math.tan(Math.PI / 4 + 0.5 * lat * D2R))];
const fromMerc = ([x, y]) => [x / A / D2R, (Math.PI / 2 - 2 * Math.atan(Math.exp(-y / A))) / D2R];
const now = () => performance.now();
let GT = {}, STAGE = '';
const prog = (o) => { STAGE = o.stage; postMessage({ progress: o }); };

async function run(P) {
  const T = GT = {}, R = { params: P };
  const t00 = now();
  // ---- fetch + decode (once) ----
  let t = now();
  const blob = await (await fetch(P.img)).blob(); T.fetch_ms = now() - t; R.src_bytes = blob.size;
  const truth = await (await fetch(P.truth)).json();
  prog({ stage: 'decode' });
  t = now(); const bmp = await createImageBitmap(blob); T.decode_ms = now() - t;
  const W = bmp.width, H = bmp.height; R.W = W; R.H = H; R.mp = +(W * H / 1e6).toFixed(1);
  if (W !== truth.W || H !== truth.H) throw new Error('size mismatch ' + W + 'x' + H);
  // ---- fit + mesh ----
  t = now(); prog({ stage: 'mesh' });
  const gcps = truth.controls.map(c => ({ resource: [c.u, c.v], geo: toMerc([c.lon, c.lat]) }));
  const tr = new GcpTransformer(gcps, P.fit);
  const fwd = (p) => tr.transformToGeo(p);
  const c0 = fwd([W / 2, H / 2]), ex = fwd([W / 2 + 1, H / 2]), ey = fwd([W / 2, H / 2 + 1]);
  const det = (ex[0] - c0[0]) * (ey[1] - c0[1]) - (ex[1] - c0[1]) * (ey[0] - c0[0]);
  const srcRes = Math.sqrt(Math.abs(det));                       // Mercator metres per source pixel
  const zf = Math.log2((2 * EXT / TILE) / srcRes);
  const z = P.z ?? Math.round(zf) + (P.zOffset || 0);
  const res = 2 * EXT / TILE / 2 ** z;                           // Mercator metres per output pixel
  R.z = z; R.srcRes = srcRes; R.outRes = res; R.zFloat = zf;
  const N = P.mesh;
  const vx = new Float64Array((N + 1) * (N + 1)), vy = new Float64Array(vx.length), sx = new Float64Array(vx.length), sy = new Float64Array(vx.length);
  for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) {
    const k = j * (N + 1) + i, u = i * W / N, v = j * H / N, m = fwd([u, v]);
    sx[k] = u; sy[k] = v; vx[k] = (m[0] + EXT) / res; vy[k] = (EXT - m[1]) / res;
  }
  const tris = [];                                                // [k0,k1,k2]
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const a = j * (N + 1) + i, b = a + 1, c = a + N + 1, d = c + 1;
    tris.push([a, b, d], [a, d, c]);
  }
  // fold-over check: orientation (signed area) must have one sign for every triangle
  let pos = 0, neg = 0;
  for (const [a, b, c] of tris) { const ar = (vx[b] - vx[a]) * (vy[c] - vy[a]) - (vy[b] - vy[a]) * (vx[c] - vx[a]); if (ar > 0) pos++; else if (ar < 0) neg++; }
  R.foldovers = Math.min(pos, neg); R.tris = tris.length;
  // bin triangles into leaf tiles
  const bins = new Map();
  for (const tri of tris) {
    let x0 = 1e18, y0 = 1e18, x1 = -1e18, y1 = -1e18;
    for (const k of tri) { x0 = Math.min(x0, vx[k]); x1 = Math.max(x1, vx[k]); y0 = Math.min(y0, vy[k]); y1 = Math.max(y1, vy[k]); }
    const tx0 = Math.floor((x0 - 1) / TILE), tx1 = Math.floor((x1 + 1) / TILE), ty0 = Math.floor((y0 - 1) / TILE), ty1 = Math.floor((y1 + 1) / TILE);
    for (let ty = ty0; ty <= ty1; ty++) for (let tx = tx0; tx <= tx1; tx++) { const key = tx + ',' + ty; (bins.get(key) || bins.set(key, []).get(key)).push(tri); }
  }
  if (P.limit) { const keep = [...bins.keys()].sort((a, b) => { const [ax, ay] = a.split(',').map(Number), [bx, by] = b.split(',').map(Number); return Math.hypot(ax - 8171, ay - 5429) - Math.hypot(bx - 8171, by - 5429) }).slice(0, P.limit); for (const k of [...bins.keys()]) if (!keep.includes(k)) bins.delete(k); }
  let TX0 = 1e9, TX1 = -1e9, TY0 = 1e9, TY1 = -1e9;
  for (const key of bins.keys()) { const [x, y] = key.split(',').map(Number); TX0 = Math.min(TX0, x); TX1 = Math.max(TX1, x); TY0 = Math.min(TY0, y); TY1 = Math.max(TY1, y); }
  const nx = TX1 - TX0 + 1, ny = TY1 - TY0 + 1; R.leafTiles = bins.size; R.gridTiles = nx * ny; R.tileRange = [TX0, TY0, TX1, TY1];
  // existing tiles per level
  const levels = []; levels[z] = new Set(bins.keys());
  for (let k = z - 1; k >= 0; k--) { levels[k] = new Set(); for (const key of levels[k + 1]) { const [x, y] = key.split(',').map(Number); levels[k].add((x >> 1) + ',' + (y >> 1)); } }
  R.totalTiles = levels.reduce((s, l) => s + l.size, 0);
  T.mesh_ms = now() - t;

  // ---- render + encode ----
  const fmt = P.fmt, mime = fmt === 'webp' ? 'image/webp' : 'image/png';
  const smooth = P.smooth || 'medium';
  const tiles = [];                                  // PMTiles tiles
  const tiffTiles = new Array(nx * ny).fill(null);   // deflated RGB tiles, row-major
  const white = zlibSync(new Uint8Array(TILE * TILE * 3).fill(255), { level: 6 });
  let renderMs = 0, pyrMs = 0, encMs = 0, tiffMs = 0, done = 0, encBytes = 0, wrongType = 0, tileMsMax = 0;
  const mk = () => { const c = new OffscreenCanvas(TILE, TILE); return [c, c.getContext('2d', { willReadFrequently: true })]; };
  async function encode(canvas, zz, xx, yy) {
    const t1 = now();
    const b = await canvas.convertToBlob(fmt === 'webp' ? { type: mime, quality: 0.8 } : { type: mime });
    if (b.type !== mime) wrongType++;
    const bytes = new Uint8Array(await b.arrayBuffer());
    encMs += now() - t1; encBytes += bytes.length;
    tiles.push({ z: zz, x: xx, y: yy, bytes });
  }
  function renderLeaf(x, y) {
    const [c, g] = mk(); const ox = x * TILE, oy = y * TILE;
    g.imageSmoothingEnabled = true; g.imageSmoothingQuality = smooth;
    for (const [a, b, d] of bins.get(x + ',' + y)) {
      // source triangle -> destination triangle (tile-local), affine
      const X = [sx[a], sx[b], sx[d]], Y = [sy[a], sy[b], sy[d]], U = [vx[a] - ox, vx[b] - ox, vx[d] - ox], V = [vy[a] - oy, vy[b] - oy, vy[d] - oy];
      const den = (X[1] - X[0]) * (Y[2] - Y[0]) - (X[2] - X[0]) * (Y[1] - Y[0]);
      const m11 = ((U[1] - U[0]) * (Y[2] - Y[0]) - (U[2] - U[0]) * (Y[1] - Y[0])) / den, m12 = ((U[2] - U[0]) * (X[1] - X[0]) - (U[1] - U[0]) * (X[2] - X[0])) / den;
      const m21 = ((V[1] - V[0]) * (Y[2] - Y[0]) - (V[2] - V[0]) * (Y[1] - Y[0])) / den, m22 = ((V[2] - V[0]) * (X[1] - X[0]) - (V[1] - V[0]) * (X[2] - X[0])) / den;
      const e = U[0] - m11 * X[0] - m12 * Y[0], f = V[0] - m21 * X[0] - m22 * Y[0];
      // clip triangle grown outward by ~0.75 px (overlap hides anti-aliased seams)
      const cx = (U[0] + U[1] + U[2]) / 3, cy = (V[0] + V[1] + V[2]) / 3;
      const area = Math.abs((U[1] - U[0]) * (V[2] - V[0]) - (U[2] - U[0]) * (V[1] - V[0])) / 2;
      const per = Math.hypot(U[1] - U[0], V[1] - V[0]) + Math.hypot(U[2] - U[1], V[2] - V[1]) + Math.hypot(U[0] - U[2], V[0] - V[2]);
      const k = 1 + (P.grow ?? 0.75) / (2 * area / per);
      // source rect = triangle-clip bbox mapped back, within the tile window
      const inv = (px, py) => [((px - e) * m22 - (py - f) * m12) / (m11 * m22 - m12 * m21), ((py - f) * m11 - (px - e) * m21) / (m11 * m22 - m12 * m21)];
      const corners = [inv(0, 0), inv(TILE, 0), inv(0, TILE), inv(TILE, TILE)];
      let rx0 = Math.min(...corners.map(q => q[0]), ...X), rx1 = Math.max(...corners.map(q => q[0]), ...X);
      let ry0 = Math.min(...corners.map(q => q[1]), ...Y), ry1 = Math.max(...corners.map(q => q[1]), ...Y);
      // intersect with the triangle's own bbox (grown 2 px)
      const bx0 = Math.min(...X) - 2, bx1 = Math.max(...X) + 2, by0 = Math.min(...Y) - 2, by1 = Math.max(...Y) + 2;
      rx0 = Math.max(0, Math.floor(Math.max(rx0 - 2, bx0))); ry0 = Math.max(0, Math.floor(Math.max(ry0 - 2, by0)));
      rx1 = Math.min(W, Math.ceil(Math.min(rx1 + 2, bx1))); ry1 = Math.min(H, Math.ceil(Math.min(ry1 + 2, by1)));
      if (rx1 <= rx0 || ry1 <= ry0) continue;
      g.save();
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.beginPath();
      g.moveTo(cx + (U[0] - cx) * k, cy + (V[0] - cy) * k); g.lineTo(cx + (U[1] - cx) * k, cy + (V[1] - cy) * k); g.lineTo(cx + (U[2] - cx) * k, cy + (V[2] - cy) * k);
      g.closePath(); g.clip();
      g.setTransform(m11, m21, m12, m22, e, f);
      g.drawImage(bmp, rx0, ry0, rx1 - rx0, ry1 - ry0, rx0, ry0, rx1 - rx0, ry1 - ry0);
      g.restore();
    }
    const img = g.getImageData(0, 0, TILE, TILE);   // forces the queued draws to run
    return [c, img];
  }
  async function build(zz, x, y) {
    if (zz === z) {
      let t1 = now(); const [c, img] = renderLeaf(x, y); const dt = now() - t1; renderMs += dt; tileMsMax = Math.max(tileMsMax, dt);
      t1 = now();
      const rgb = new Uint8Array(TILE * TILE * 3), d = img.data;
      for (let i = 0, o = 0; i < d.length; i += 4, o += 3) { const a = d[i + 3], ia = 255 - a; rgb[o] = (d[i] * a + 255 * ia + 127) / 255 | 0; rgb[o + 1] = (d[i + 1] * a + 255 * ia + 127) / 255 | 0; rgb[o + 2] = (d[i + 2] * a + 255 * ia + 127) / 255 | 0; }
      tiffTiles[(y - TY0) * nx + (x - TX0)] = zlibSync(rgb, { level: P.tiffLevel ?? 6 });
      tiffMs += now() - t1;
      await encode(c, zz, x, y);
      T.render_ms = renderMs; T.encode_ms = encMs; T.tiff_prep_ms = tiffMs; T.leaves_done = done + 1;
      if (++done % 25 === 0) prog({ stage: 'render', done, total: bins.size });
      return c;
    }
    const kids = [];
    for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) { const key = (2 * x + dx) + ',' + (2 * y + dy); if (levels[zz + 1].has(key)) kids.push([dx, dy, await build(zz + 1, 2 * x + dx, 2 * y + dy)]); }
    const t1 = now();
    const big = new OffscreenCanvas(TILE * 2, TILE * 2), bg = big.getContext('2d');
    for (const [dx, dy, kc] of kids) bg.drawImage(kc, dx * TILE, dy * TILE);
    const [c, g] = mk(); g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high'; g.drawImage(big, 0, 0, TILE, TILE);
    g.getImageData(0, 0, 1, 1);
    pyrMs += now() - t1;
    await encode(c, zz, x, y);
    return c;
  }
  const t1r = now(); prog({ stage: 'render', done: 0, total: bins.size });
  await build(0, 0, 0);
  T.render_total_ms = now() - t1r;
  T.render_ms = renderMs; T.pyramid_ms = pyrMs; T.encode_ms = encMs; T.tiff_prep_ms = tiffMs;
  R.tiles = tiles.length; R.tileBytes = encBytes; R.wrongType = wrongType; R.maxLeafMs = tileMsMax;
  R.meanTileBytes = Math.round(encBytes / tiles.length);
  STAGE = 'sha256';
  { const hex = (b) => Array.from(new Uint8Array(b), x => x.toString(16).padStart(2, '0')).join(''); R.tileSha = {};
    for (const q of tiles) R.tileSha[q.z + '/' + q.x + '/' + q.y] = hex(await crypto.subtle.digest('SHA-256', q.bytes)); }
  STAGE = 'bmp.close'; bmp.close();

  // ---- write ----
  let root = null; try { root = await navigator.storage.getDirectory(); await (await root.getFileHandle('probe.tmp', { create: true })).createSyncAccessHandle().then(h => { h.close(); }); R.sink = 'opfs'; } catch (e) { root = null; R.sink = 'memory (OPFS unavailable: ' + e.name + ': ' + String(e.message).slice(0, 60) + ')'; }
  async function sink(name) {
    if (!root) {   // in-memory fallback: chunks kept, header patched at close, the Blob is posted to the page
      const chunks = []; let at = 0, patch = null;
      return { write(u8) { chunks.push(u8.slice()); at += u8.length; }, at: () => at, patch(u8, pos) { patch = u8.slice(); }, close() { if (patch) chunks[0] = (() => { const c = chunks[0].slice(); c.set(patch, 0); return c; })(); postMessage({ file: name, blob: new Blob(chunks) }); } };
    }
    const fh = await root.getFileHandle(name, { create: true });
    const h = await fh.createSyncAccessHandle(); h.truncate(0);
    let at = 0;
    return { write(u8) { let o = 0; while (o < u8.length) { const n = h.write(u8.subarray(o), { at: at + o }); if (!n) throw new Error('short write'); o += n; } at += u8.length; }, at: () => at, patch(u8, pos) { h.write(u8, { at: pos }); }, close() { h.flush(); h.close(); } };
  }
  const base = P.out;
  t = now(); prog({ stage: 'write' });
  const [w0, s0, e0, n0] = (() => { const x0 = TX0 * TILE * res - EXT, x1 = (TX1 + 1) * TILE * res - EXT, y1 = EXT - TY0 * TILE * res, y0 = EXT - (TY1 + 1) * TILE * res; const a = fromMerc([x0, y0]), b = fromMerc([x1, y1]); return [a[0], a[1], b[0], b[1]]; })();
  const parts = buildPMTiles(tiles, { tileType: fmt, bounds: [w0, s0, e0, n0], center: [(w0 + e0) / 2, (s0 + n0) / 2, z],
    metadata: { name: 'S2-warp ' + P.fit, attribution: 'generated test image', description: JSON.stringify({ fit: P.fit, mesh: N, z, tileRange: R.tileRange }), version: '1' } });
  T.pmtiles_build_ms = now() - t; t = now();
  STAGE = 'write:opfs-open-pmtiles'; const sp = await sink(base + '.pmtiles'); STAGE = 'write:pmtiles'; for (const p of parts) sp.write(p); R.pmtiles_bytes = sp.at(); sp.close();
  T.pmtiles_write_ms = now() - t; t = now();
  STAGE = 'write:opfs-open-tif'; const st = await sink(base + '.tif'); STAGE = 'write:tif';
  const tw = createTiffWriter({ width: nx * TILE, height: ny * TILE, tile: TILE, deflate: true, epsg: 3857, origin: [TX0 * TILE * res - EXT, EXT - TY0 * TILE * res], pixelSize: [res, res] }, (u8) => st.write(u8));
  for (let i = 0; i < tiffTiles.length; i++) tw.addCompressed(tiffTiles[i] || white);
  const hdr = tw.finish(); st.patch(hdr, 0); R.tif_bytes = st.at(); R.tif_dims = [nx * TILE, ny * TILE]; st.close();
  T.tiff_write_ms = now() - t;
  T.total_ms = now() - t00; R.timings = T;
  return R;
}
onmessage = async (e) => {
  if (e.data.cmd === 'run') { try { postMessage({ done: await run(e.data.params) }); } catch (err) { postMessage({ error: String(err && err.stack || err) + ' @stage=' + STAGE + ' name=' + (err && err.name), partial: GT }); } }
};
