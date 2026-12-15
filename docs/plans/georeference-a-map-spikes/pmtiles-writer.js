// Minimal PMTiles v3 writer. ES module, no Node APIs: Uint8Array + fflate (gzip) only.
// buildPMTiles(tiles:[{z,x,y,bytes}], opts) -> Uint8Array[] parts (header, root, metadata, leaves, tile data...).
import { gzipSync } from 'fflate';
import { zxyToTileId } from 'pmtiles';

const TILE_TYPE = { png: 2, jpeg: 3, webp: 4, avif: 5 };      // 0 unknown, 1 mvt
const COMP = { none: 1, gzip: 2 };                            // 0 unknown, 3 brotli, 4 zstd
const ROOT_BUDGET = 16384 - 127;                              // header + root dir must fit the first 16384 bytes

function varint(out, n) {                                      // n: Number up to 2^53
  while (n >= 128) { out.push((n % 128) | 128); n = Math.floor(n / 128); }
  out.push(n);
}
export function serializeDirectory(entries) {                  // entries sorted by tileId
  const out = []; varint(out, entries.length);
  let last = 0;
  for (const e of entries) { varint(out, e.tileId - last); last = e.tileId; }
  for (const e of entries) varint(out, e.runLength);
  for (const e of entries) varint(out, e.length);
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    // 0 means "directly after the previous entry's data"; else offset + 1. (Trap: never 0 for first entry.)
    if (i > 0 && e.offset === entries[i - 1].offset + entries[i - 1].length) out.push(0);
    else varint(out, e.offset + 1);
  }
  return Uint8Array.from(out);
}
function fnv(b) { let h = 0x811c9dc5, g = 0x01000193 ^ 0; let h2 = 0xcbf29ce4;
  for (let i = 0; i < b.length; i++) { h = Math.imul(h ^ b[i], 0x01000193) >>> 0; h2 = Math.imul(h2 ^ b[i], 0x85ebca6b) >>> 0; }
  return h + ':' + h2 + ':' + b.length; }
const same = (a, b) => { if (a.length !== b.length) return false; for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false; return true; };

export function buildPMTiles(tiles, o = {}) {
  const gz = o.gzip || gzipSync;
  const tileType = TILE_TYPE[o.tileType || 'png']; if (!tileType) throw new Error('tileType');
  const list = tiles.map(t => ({ ...t, tileId: zxyToTileId(t.z, t.x, t.y) })).sort((a, b) => a.tileId - b.tileId);
  for (let i = 1; i < list.length; i++) if (list[i].tileId === list[i - 1].tileId) throw new Error('duplicate tile ' + list[i].z + '/' + list[i].x + '/' + list[i].y);
  // Tile data + entries, with dedup (identical bytes share one offset) and run-length (consecutive ids, same offset).
  const chunks = [], seen = new Map(), entries = []; let dataLen = 0, contents = 0;
  for (const t of list) {
    let off = -1; const key = fnv(t.bytes);
    for (const c of seen.get(key) || []) if (same(c.bytes, t.bytes)) { off = c.offset; break; }
    if (off < 0) { off = dataLen; chunks.push(t.bytes); dataLen += t.bytes.length; contents++;
      (seen.get(key) || seen.set(key, []).get(key)).push({ bytes: t.bytes, offset: off }); }
    const prev = entries[entries.length - 1];
    if (prev && off === prev.offset && t.tileId === prev.tileId + prev.runLength && t.bytes.length === prev.length) prev.runLength++;
    else entries.push({ tileId: t.tileId, offset: off, length: t.bytes.length, runLength: 1 });
  }
  // Directories: one root if it fits, else leaves of growing size until the root fits.
  let root = gz(serializeDirectory(entries)), leaves = new Uint8Array(0);
  if (root.length > ROOT_BUDGET) {
    let size = Math.max(4096, Math.ceil(entries.length / 3500) );
    for (;;) {
      const lp = [], rootEntries = []; let lo = 0;
      for (let i = 0; i < entries.length; i += size) {
        const g = gz(serializeDirectory(entries.slice(i, i + size)));
        rootEntries.push({ tileId: entries[i].tileId, offset: lo, length: g.length, runLength: 0 }); // runLength 0 = leaf pointer
        lp.push(g); lo += g.length;
      }
      root = gz(serializeDirectory(rootEntries));
      if (root.length <= ROOT_BUDGET) { leaves = concat(lp); break; }
      size = Math.ceil(size * 1.5);
    }
  }
  const meta = gz(new TextEncoder().encode(JSON.stringify({ name: '', attribution: '', description: '', version: '1', type: 'baselayer', ...(o.metadata || {}) })));
  const zs = list.map(t => t.z), minZ = Math.min(...zs), maxZ = Math.max(...zs);
  const [w, s, e, n] = o.bounds || [-180, -85.0511287, 180, 85.0511287];
  const [clon, clat, cz] = o.center || [(w + e) / 2, (s + n) / 2, minZ];
  const rootOff = 127, metaOff = rootOff + root.length, leafOff = metaOff + meta.length, dataOff = leafOff + leaves.length;
  const h = new Uint8Array(127), dv = new DataView(h.buffer);
  h.set(new TextEncoder().encode('PMTiles')); h[7] = 3;
  [rootOff, root.length, metaOff, meta.length, leafOff, leaves.length, dataOff, dataLen, list.length, entries.length, contents]
    .forEach((v, i) => dv.setBigUint64(8 + 8 * i, BigInt(v), true));
  h[96] = 1; h[97] = COMP.gzip; h[98] = COMP.none; h[99] = tileType; h[100] = minZ; h[101] = maxZ;   // clustered: data is in tile-id order
  [w, s, e, n].forEach((v, i) => dv.setInt32(102 + 4 * i, Math.round(v * 1e7), true));
  h[118] = cz; dv.setInt32(119, Math.round(clon * 1e7), true); dv.setInt32(123, Math.round(clat * 1e7), true);
  return [h, root, meta, leaves, ...chunks];
}
export function concat(parts) { let n = 0; for (const p of parts) n += p.length; const o = new Uint8Array(n); let i = 0; for (const p of parts) { o.set(p, i); i += p.length; } return o; }
