import fs from 'node:fs';
import { createTiffWriter } from './tiff-stream-writer.js';
const [W, H, epsg, out, mode] = [+process.argv[2], +process.argv[3], +process.argv[4], process.argv[5], process.argv[6] || 'deflate'];
const T = 256, ext = 20037508.342789244;
const geo = epsg === 3857 ? { origin: [-ext, ext], pixelSize: [2 * ext / W, 2 * ext / W] } : { origin: [-180, 85], pixelSize: [360 / W, 170 / H] };
const fd = fs.openSync(out, 'w'); let pos = 0;
const w = createTiffWriter({ width: W, height: H, tile: T, deflate: mode === 'deflate', epsg, ...geo }, u8 => { fs.writeSync(fd, u8, 0, u8.length, pos); pos += u8.length; });
const tile = new Uint8Array(T * T * 3);
for (let ty = 0; ty < w.tilesDown; ty++) for (let tx = 0; tx < w.tilesAcross; tx++) {
  for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) { const X = tx * T + x, Y = ty * T + y, i = (y * T + x) * 3;
    tile[i] = X & 255; tile[i + 1] = Y & 255; tile[i + 2] = ((X >> 8) + (Y >> 8)) * 16 & 255; }   // same pattern as gt-geotiffjs.mjs
  w.addTile(tile); }
const h = w.finish(); fs.writeSync(fd, h, 0, 8, 0); fs.closeSync(fd);
console.log('wrote', out, pos, 'bytes');
