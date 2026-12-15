// A PMTiles (version 3) writer for raster tiles, small and with no Node API: Uint8Array, fflate's gzip and pmtiles'
// own zxyToTileId only (the pmtiles library reads archives and has no writer). From the spike of December 2026
// (docs/plans/georeference-a-map.md, 13.1 and 14.9: every tile of 34 archives read back the same through two readers).
//
//   layoutPMTiles(tiles, opts) -> { head, order, dataLength, … }   tiles: [{ z, x, y, length, key }]: nothing of their bytes
//   buildPMTiles(tiles, opts)  -> Uint8Array[]                      tiles: [{ z, x, y, bytes }]: the whole archive, in parts
//
// layoutPMTiles is for an archive too large to hold in memory: it gives everything before the tile data (`head`: the
// header, the root directory, the metadata, the leaf directories) and the order in which the caller must then write
// the tiles' bytes (`order`: indexes into `tiles`). Tiles with the same `key` are the same bytes and are written once.
//
// What the format asks, each of which was got wrong once:
// - tiles are numbered along a Hilbert curve (zxyToTileId) and listed in that order; "clustered" says the tile data
//   is in that order too;
// - a directory's offset column holds 0 for "directly after the entry before" and offset + 1 otherwise;
// - an entry of the root that points to a leaf directory has a run length of 0;
// - the header (127 bytes) and the gzipped root directory must fit the first 16,384 bytes, or leaves are needed.
import { gzipSync } from 'fflate';
import { zxyToTileId } from 'pmtiles';

export const TILE_TYPE = Object.freeze({ png: 2, jpeg: 3, webp: 4, avif: 5 });   // 0 unknown, 1 vector
const COMPRESSION = { none: 1, gzip: 2 };                                        // 0 unknown, 3 brotli, 4 zstd
export const HEADER_BYTES = 127;
const ROOT_BUDGET = 16384 - HEADER_BYTES;

function varint(out, n) {                                                         // a whole number up to 2^53
  while (n >= 128) { out.push((n % 128) | 128); n = Math.floor(n / 128); }
  out.push(n);
}
/** A directory's bytes, not yet compressed, from its entries [{ tileId, offset, length, runLength }] in tile-id order. */
export function serializeDirectory(entries) {
  const out = [];
  varint(out, entries.length);
  let last = 0;
  for (const e of entries) { varint(out, e.tileId - last); last = e.tileId; }
  for (const e of entries) varint(out, e.runLength);
  for (const e of entries) varint(out, e.length);
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    if (i > 0 && e.offset === entries[i - 1].offset + entries[i - 1].length) out.push(0);
    else varint(out, e.offset + 1);
  }
  return Uint8Array.from(out);
}
export function concat(parts) {
  let n = 0;
  for (const p of parts) n += p.length;
  const o = new Uint8Array(n);
  let i = 0;
  for (const p of parts) { o.set(p, i); i += p.length; }
  return o;
}

/**
 * Everything of an archive but its tiles' bytes. `tiles`: [{ z, x, y, length, key }] in any order, `key` a text that
 * is the same for two tiles exactly when their bytes are (a SHA-256, say). Options: tileType ('png' | 'webp' |
 * 'jpeg' | 'avif'), bounds [west, south, east, north] in degrees, center [longitude, latitude, zoom], metadata (an
 * object, written as JSON beside PMTiles' own keys), gzip (fflate's gzipSync unless given).
 * Returns { head: Uint8Array[] (header, root, metadata, leaves), order: number[] (indexes into `tiles`, the order
 * their bytes follow in), dataOffset, dataLength, size, addressed, entries, contents, minZoom, maxZoom }.
 */
export function layoutPMTiles(tiles, o = {}) {
  const gz = o.gzip || gzipSync;
  const tileType = TILE_TYPE[o.tileType || 'png'];
  if (!tileType) throw new Error(`Not a kind of tile a PMTiles archive is written with here: ${o.tileType}`);
  if (!tiles.length) throw new Error('An archive needs at least one tile.');
  const list = tiles.map((t, index) => ({ index, z: t.z, x: t.x, y: t.y, length: t.length, key: t.key, tileId: zxyToTileId(t.z, t.x, t.y) })).sort((a, b) => a.tileId - b.tileId);
  for (let i = 1; i < list.length; i++) if (list[i].tileId === list[i - 1].tileId) throw new Error(`The tile ${list[i].z}/${list[i].x}/${list[i].y} was given twice.`);
  // The tile data and its entries: the same bytes are written once, and tiles in a row with the same bytes are one entry (a run).
  const seen = new Map(), entries = [], order = [];
  let dataLength = 0;
  for (const t of list) {
    if (!Number.isSafeInteger(t.length) || t.length <= 0) throw new Error(`The tile ${t.z}/${t.x}/${t.y} has no bytes.`);
    const k = `${t.length}:${t.key}`;
    let offset = seen.get(k);
    if (offset === undefined) { offset = dataLength; seen.set(k, offset); order.push(t.index); dataLength += t.length; }
    const prev = entries[entries.length - 1];
    if (prev && offset === prev.offset && t.tileId === prev.tileId + prev.runLength && t.length === prev.length) prev.runLength++;
    else entries.push({ tileId: t.tileId, offset, length: t.length, runLength: 1 });
  }
  // Directories: the root alone if it fits, else leaves, larger each try until the root that lists them fits.
  let root = gz(serializeDirectory(entries)), leaves = new Uint8Array(0);
  if (root.length > ROOT_BUDGET) {
    let size = Math.max(4096, Math.ceil(entries.length / 3500));
    for (;;) {
      const parts = [], rootEntries = [];
      let at = 0;
      for (let i = 0; i < entries.length; i += size) {
        const g = gz(serializeDirectory(entries.slice(i, i + size)));
        rootEntries.push({ tileId: entries[i].tileId, offset: at, length: g.length, runLength: 0 });
        parts.push(g); at += g.length;
      }
      root = gz(serializeDirectory(rootEntries));
      if (root.length <= ROOT_BUDGET) { leaves = concat(parts); break; }
      size = Math.ceil(size * 1.5);
    }
  }
  const zs = list.map((t) => t.z), minZoom = Math.min(...zs), maxZoom = Math.max(...zs);
  const meta = gz(new TextEncoder().encode(JSON.stringify({ name: '', attribution: '', description: '', version: '1', type: 'overlay', ...(o.metadata || {}) })));
  const [w, s, e, n] = o.bounds || [-180, -85.0511287, 180, 85.0511287];
  const [clon, clat, cz] = o.center || [(w + e) / 2, (s + n) / 2, minZoom];
  const rootOffset = HEADER_BYTES, metaOffset = rootOffset + root.length, leafOffset = metaOffset + meta.length, dataOffset = leafOffset + leaves.length;
  const h = new Uint8Array(HEADER_BYTES), dv = new DataView(h.buffer);
  h.set(new TextEncoder().encode('PMTiles')); h[7] = 3;
  [rootOffset, root.length, metaOffset, meta.length, leafOffset, leaves.length, dataOffset, dataLength, list.length, entries.length, order.length]
    .forEach((v, i) => dv.setBigUint64(8 + 8 * i, BigInt(v), true));
  h[96] = 1; h[97] = COMPRESSION.gzip; h[98] = COMPRESSION.none; h[99] = tileType; h[100] = minZoom; h[101] = maxZoom;
  [w, s, e, n].forEach((v, i) => dv.setInt32(102 + 4 * i, Math.round(v * 1e7), true));
  h[118] = Math.max(minZoom, Math.min(maxZoom, Math.round(cz)));
  dv.setInt32(119, Math.round(clon * 1e7), true); dv.setInt32(123, Math.round(clat * 1e7), true);
  return { head: [h, root, meta, leaves], order, dataOffset, dataLength, size: dataOffset + dataLength, addressed: list.length, entries: entries.length, contents: order.length, minZoom, maxZoom };
}

// Tiles held in memory: the same bytes are found by a quick sum, and then compared byte for byte.
function sum(b) {
  let h = 0x811c9dc5, h2 = 0xcbf29ce4;
  for (let i = 0; i < b.length; i++) { h = Math.imul(h ^ b[i], 0x01000193) >>> 0; h2 = Math.imul(h2 ^ b[i], 0x85ebca6b) >>> 0; }
  return `${h}:${h2}`;
}
const same = (a, b) => { if (a.length !== b.length) return false; for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false; return true; };
/** A whole archive from tiles held in memory, [{ z, x, y, bytes }]: its parts in order (concat() makes them one). Options as layoutPMTiles. */
export function buildPMTiles(tiles, o = {}) {
  const groups = new Map();
  const keyed = tiles.map((t) => {
    const s = sum(t.bytes), g = groups.get(s) || groups.set(s, []).get(s);
    let i = g.findIndex((b) => same(b, t.bytes));
    if (i < 0) { i = g.length; g.push(t.bytes); }
    return { z: t.z, x: t.x, y: t.y, length: t.bytes.length, key: `${s}:${i}` };
  });
  const layout = layoutPMTiles(keyed, o);
  return [...layout.head, ...layout.order.map((i) => tiles[i].bytes)];
}
