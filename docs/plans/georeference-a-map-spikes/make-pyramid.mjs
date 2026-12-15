import sharp from 'sharp';
import fs from 'node:fs';
import { buildPMTiles, concat } from './pmtiles-writer.js';
const N = 2048, raw = Buffer.alloc(N * N * 3);
for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {           // map-like: sea, land blobs, graticule, noise
  const i = (y * N + x) * 3, v = Math.sin(x / 140) * Math.cos(y / 170) + Math.sin((x + y) / 90) * .5 + ((x * 7919 + y * 104729) % 17) / 60;
  const land = v > .25; let c = land ? [90 + v * 60, 140 + v * 40, 80] : [40, 90 + v * 40, 170];
  if (x % 256 < 2 || y % 256 < 2) c = [30, 30, 30];
  raw[i] = c[0]; raw[i + 1] = c[1]; raw[i + 2] = c[2];
}
const fmt = process.argv[2] || 'png', out = process.argv[3] || `pyramid-${fmt}.pmtiles`;
const tiles = [];
for (let z = 0; z <= 6; z++) { const n = 2 ** z, span = N / n;
  for (let x = 0; x < n; x++) for (let y = 0; y < n; y++) {
    let p = sharp(raw, { raw: { width: N, height: N, channels: 3 } }).extract({ left: Math.round(x * span), top: Math.round(y * span), width: Math.round(span), height: Math.round(span) }).resize(256, 256, { kernel: 'lanczos3' });
    const bytes = new Uint8Array(await (fmt === 'webp' ? p.webp({ quality: 80 }) : p.png()).toBuffer());
    tiles.push({ z, x, y, bytes });
  } }
const t0 = Date.now();
const parts = buildPMTiles(tiles, { tileType: fmt, metadata: { name: 'S4 pyramid', attribution: 'generated', description: 'spike test', version: '1' }, bounds: [-180, -85.0511287, 180, 85.0511287], center: [0, 0, 2] });
fs.writeFileSync(out, concat(parts));
fs.mkdirSync('expected-'+fmt,{recursive:true}); for (const t of tiles) fs.writeFileSync(`expected-${fmt}/${t.z}-${t.x}-${t.y}.bin`, t.bytes);
console.log(out, tiles.length, 'tiles', fs.statSync(out).size, 'bytes; build ms', Date.now() - t0);
