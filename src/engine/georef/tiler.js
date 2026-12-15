// The map-image tool: making the web map tiles (slice 2; the spike's worker, docs/plans/georeference-a-map.md 14.9,
// with its drawing, its storage and its hashing given from outside, so that the order of work can be tested without
// a browser). Used by src/georef/tiler.worker.js, which gives it canvases and a file in the browser's private storage.
//
//   makeTiles({ plan, renderLeaf, compose, encode, digest, spool, onProgress })  -> [{ z, x, y, offset, length, sha }]
//   writeArchive({ tiles, spool, out, options })                                 -> { size, addressed, contents, minZoom, maxZoom }
//   verifyArchive(source, tiles, digest, { tileType })                            -> { checked, bad: [{ z, x, y, why }] }
//
// The tiles are made depth first from the top: a tile at the plan's zoom is drawn from the image (renderLeaf), a tile
// above it from its four children (compose), so that nothing wider than two tiles is ever held. Each is encoded, its
// SHA-256 taken, and its bytes put away at once (spool.write): the archive is not held in memory. writeArchive then
// lays the archive out (pmtiles-writer.js) and copies the tiles into it in the order PMTiles asks.
//
// verifyArchive is the gate (the spike: the official `pmtiles verify` passed an archive with one byte changed inside
// a tile; only reading every tile back and comparing checksums caught it). It reads EVERY tile through the pmtiles
// library's own reader, as a web map will, and compares its SHA-256 with the one taken when it was encoded. An
// archive with any tile that differs, or missing, or that the reader cannot read, is not to be offered.
import { PMTiles } from 'pmtiles';
import { layoutPMTiles, TILE_TYPE } from './pmtiles-writer.js';
import { tileOf, keyOf } from './warp.js';

/** Thrown inside makeTiles when `cancelled()` says so. */
export class Cancelled extends Error { constructor() { super('cancelled'); this.name = 'Cancelled'; } }

/**
 * Make every tile of `plan` (warp.js, tilePlan; it must be exact and within the limit). Given:
 *   renderLeaf(x, y, triangles) -> a canvas (anything compose and encode take): the tile x, y at the plan's zoom;
 *   compose([[dx, dy, canvas], …]) -> a canvas: a tile from those of its four children that exist (dx, dy: 0 or 1);
 *   encode(canvas) -> Uint8Array (may be a promise);   digest(bytes) -> its SHA-256 in hexadecimal (may be a promise);
 *   spool.write(bytes) -> the offset it was put at;    onProgress({ done, total, leaves }) every `every` tiles;
 *   cancelled() -> true to stop (a Cancelled is thrown).
 * Returns the tiles, [{ z, x, y, offset, length, sha }], in the order made.
 */
export async function makeTiles({ plan, renderLeaf, compose, encode, digest, spool, onProgress = () => {}, cancelled = () => false, every = 10 }) {
  if (!plan?.exact || plan.over) throw new Error('The plan of tiles is not one that may be made.');
  const { z, levels, leaves } = plan, tiles = [];
  let leavesDone = 0;
  const put = async (canvas, zz, x, y) => {
    const bytes = await encode(canvas, zz, x, y);
    if (!(bytes instanceof Uint8Array) || !bytes.length) throw new Error(`The tile ${zz}/${x}/${y} could not be encoded.`);
    const sha = await digest(bytes);
    tiles.push({ z: zz, x, y, offset: spool.write(bytes), length: bytes.length, sha });
    if (tiles.length % every === 0 || tiles.length === plan.total) onProgress({ done: tiles.length, total: plan.total, leaves: leavesDone });
  };
  async function build(zz, x, y) {
    if (cancelled()) throw new Cancelled();
    if (zz === z) {
      const canvas = await renderLeaf(x, y, leaves.get(keyOf(x, y, z)));
      leavesDone++;
      await put(canvas, zz, x, y);
      return canvas;
    }
    const kids = [];
    for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) {
      if (levels[zz + 1].has(keyOf(2 * x + dx, 2 * y + dy, zz + 1))) kids.push([dx, dy, await build(zz + 1, 2 * x + dx, 2 * y + dy)]);
    }
    const canvas = await compose(kids);
    await put(canvas, zz, x, y);
    return canvas;
  }
  for (const key of levels[0]) { const [x, y] = tileOf(key, 0); await build(0, x, y); }
  if (tiles.length !== plan.total) throw new Error(`${tiles.length} tiles were made where ${plan.total} were planned.`);
  return tiles;
}

/**
 * The archive written from tiles already put away: `spool.read(offset, length)` gives a tile's bytes back,
 * `out.write(bytes)` appends to the archive. `options` are layoutPMTiles' (tileType, bounds, center, metadata).
 * Returns what layoutPMTiles gave, less its parts.
 */
export function writeArchive({ tiles, spool, out, options, cancelled = () => false }) {
  const layout = layoutPMTiles(tiles.map((t) => ({ z: t.z, x: t.x, y: t.y, length: t.length, key: t.sha })), options);
  for (const part of layout.head) if (part.length) out.write(part);
  for (const i of layout.order) {
    if (cancelled()) throw new Cancelled();
    out.write(spool.read(tiles[i].offset, tiles[i].length));
  }
  const { head, order, ...rest } = layout;
  return rest;
}

/**
 * Read every tile of an archive back and compare it with what was recorded when it was encoded. `source` is a
 * pmtiles Source ({ getKey(), getBytes(offset, length) -> { data: ArrayBuffer } }) over the archive as written;
 * `tiles` [{ z, x, y, sha }]; `digest(bytes)` gives a SHA-256 in hexadecimal. Returns { checked, bad } where `bad`
 * lists every tile that is missing, cannot be read, or whose checksum differs, and what of the archive as a whole
 * is not as it should be (z: null). Only { bad: [] } with checked === tiles.length is an archive to offer.
 */
export async function verifyArchive(source, tiles, digest, { tileType = null, onProgress = () => {}, cancelled = () => false, every = 50 } = {}) {
  const bad = [];
  let checked = 0, pm, header;
  try { pm = new PMTiles(source); header = await pm.getHeader(); } catch (e) { return { checked, bad: [{ z: null, why: `the archive cannot be read (${String(e?.message || e).slice(0, 120)})` }] }; }
  if (header.numAddressedTiles !== tiles.length) bad.push({ z: null, why: `the archive says it holds ${header.numAddressedTiles} tiles where ${tiles.length} were made` });
  if (tileType && header.tileType !== TILE_TYPE[tileType]) bad.push({ z: null, why: 'the archive does not say its tiles are of the kind they are' });
  const zs = tiles.map((t) => t.z);
  if (tiles.length && (header.minZoom !== Math.min(...zs) || header.maxZoom !== Math.max(...zs))) bad.push({ z: null, why: 'the archive’s range of zooms is not that of its tiles' });
  for (const t of tiles) {
    if (cancelled()) throw new Cancelled();
    let got = null, why = null;
    try { got = await pm.getZxy(t.z, t.x, t.y); } catch (e) { why = `could not be read (${String(e?.message || e).slice(0, 80)})`; }
    if (!why && !got?.data) why = 'is not in the archive';
    if (!why && (await digest(new Uint8Array(got.data))) !== t.sha) why = 'is not the tile that was made (its checksum differs)';
    if (why) bad.push({ z: t.z, x: t.x, y: t.y, why }); else checked++;
    if ((checked + bad.length) % every === 0) onProgress({ done: checked + bad.length, total: tiles.length });
  }
  return { checked, bad };
}
