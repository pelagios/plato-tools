import fs from 'node:fs';
import { buildPMTiles, concat } from './pmtiles-writer.js';
import { readAll } from './read-back.mjs';
import { zxyToTileId } from 'pmtiles';
const tiles = [], exp = new Map(), enc = new TextEncoder();
let seed=12345; const rb=()=> (seed=(Math.imul(seed,1103515245)+12345)>>>0)>>>8; const big=new Uint8Array(1<<20).map(()=>rb()&255);
const rnd=()=>{const o=rb()%(1<<19),l=1+rb()%300;return big.slice(o,o+l)};
const mk = (z, x, y, b) => { tiles.push({ z, x, y, bytes: b }); exp.set(`${z}/${x}/${y}`, b); };
for (let z = 0; z <= 8; z++) { const n = 2 ** z; for (let x = 0; x < n; x++) for (let y = 0; y < n; y++) {
  if (z === 8 && y > 3) continue;                       // z8: first 4 rows only = 1024 tiles
  if (z === 7 && !process.env.UNIQUE) mk(z, x, y, enc.encode('same-bytes-for-all-of-z7')); // identical content -> dedup + run-length
  else mk(z, x, y, rnd(z, x, y)); } }
const parts = buildPMTiles(tiles, { tileType: 'png', metadata: { name: 'leaf test' } });
const out = process.argv[2] || 'leaf.pmtiles'; fs.writeFileSync(out, concat(parts));
console.log(out, tiles.length, 'tiles; leaf dir bytes', parts[3].length, 'root bytes', parts[1].length);
const r = await readAll(out, exp); console.log('read', r.n, 'bad', r.bad, 'entries', r.header.numTileEntries, 'contents', r.header.numTileContents, 'leafLen', r.header.leafDirectoryLength);
