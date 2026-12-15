// Streaming tiled GeoTIFF writer (classic TIFF, little-endian, RGB8, tiles in row-major order, none|deflate).
// No Node APIs: you give it write(Uint8Array) (append-only); it returns the 8-byte header to be written at offset 0 at the end.
// Memory: one tile (+ its deflate output). Limit: classic TIFF = 4 GiB file (use BigTIFF beyond that).
import { zlibSync } from 'fflate';
export function createTiffWriter({ width, height, tile = 256, deflate = true, level = 6, epsg = 3857, origin, pixelSize }, write) {
  const nx = Math.ceil(width / tile), ny = Math.ceil(height / tile), n = nx * ny;
  const offsets = new Uint32Array(n), counts = new Uint32Array(n); let pos = 8, i = 0;
  write(new Uint8Array(8)); // placeholder header
  return {
    tilesAcross: nx, tilesDown: ny,
    addTile(rgb) {                                   // rgb: tile*tile*3 bytes (edge tiles padded), tiles in row-major order
      if (i >= n) throw new Error('too many tiles');
      const out = deflate ? zlibSync(rgb, { level }) : rgb;   // TIFF Compression=8 (Adobe deflate) = zlib stream
      offsets[i] = pos; counts[i++] = out.length; write(out); pos += out.length; if (pos % 2) { write(new Uint8Array(1)); pos++; }
    },
    addCompressed(out) {                             // S2-warp change: tile already deflated by the caller (zlib stream)
      if (i >= n) throw new Error('too many tiles');
      offsets[i] = pos; counts[i++] = out.length; write(out); pos += out.length; if (pos % 2) { write(new Uint8Array(1)); pos++; }
    },
    finish() {
      if (i !== n) throw new Error(`expected ${n} tiles, got ${i}`);
      const geographic = epsg === 4326;
      const keys = geographic ? [1,1,0,3, 1024,0,1,2, 1025,0,1,1, 2048,0,1,4326] : [1,1,0,3, 1024,0,1,1, 1025,0,1,1, 3072,0,1,epsg];
      // [tag, type, count, valueBytes]; types: 3 SHORT, 4 LONG, 12 DOUBLE
      const E = [[256,4,1,[width]],[257,4,1,[height]],[258,3,3,[8,8,8]],[259,3,1,[deflate?8:1]],[262,3,1,[2]],[277,3,1,[3]],[284,3,1,[1]],
        [322,4,1,[tile]],[323,4,1,[tile]],[324,4,n,offsets],[325,4,n,counts],
        [33550,12,3,[pixelSize[0],pixelSize[1],0]],[33922,12,6,[0,0,0,origin[0],origin[1],0]],[34735,3,keys.length,keys]];
      const size = { 3: 2, 4: 4, 12: 8 }, ifdLen = 2 + 12 * E.length + 4;
      let extra = 0; for (const [, t, c] of E) if (size[t] * c > 4) extra += size[t] * c + (size[t] * c) % 2;
      const buf = new Uint8Array(ifdLen + extra), dv = new DataView(buf.buffer), ifdPos = pos;
      dv.setUint16(0, E.length, true); let ex = ifdLen;
      const put = (o, t, v) => (t === 3 ? dv.setUint16(o, v, true) : t === 4 ? dv.setUint32(o, v, true) : dv.setFloat64(o, v, true));
      E.forEach(([tag, t, c, vals], k) => { const o = 2 + 12 * k; dv.setUint16(o, tag, true); dv.setUint16(o + 2, t, true); dv.setUint32(o + 4, c, true);
        const bytes = size[t] * c; let at = o + 8; if (bytes > 4) { dv.setUint32(o + 8, ifdPos + ex, true); at = ex; ex += bytes + bytes % 2; }
        for (let j = 0; j < c; j++) put(at + j * size[t], t, vals[j]); });
      write(buf); pos += buf.length;
      const h = new Uint8Array(8); h.set([0x49, 0x49, 42, 0]); new DataView(h.buffer).setUint32(4, ifdPos, true);
      return h;   // caller writes this at offset 0
    },
  };
}
