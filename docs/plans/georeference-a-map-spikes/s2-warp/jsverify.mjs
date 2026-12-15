// JS reader read-back (pmtiles 4.3.0): every tile the worker wrote must come back with the same SHA-256
import fs from 'node:fs'; import crypto from 'node:crypto';
import { PMTiles } from 'pmtiles';
class BufSource { constructor(b) { this.b = b; } getKey() { return 'k'; } async getBytes(o, l) { return { data: this.b.buffer.slice(this.b.byteOffset + o, this.b.byteOffset + o + l) }; } }
const out = {};
for (const label of process.argv.slice(2)) {
  const r = JSON.parse(fs.readFileSync(`results/${label}.json`)).result; if (!r) continue;
  const p = new PMTiles(new BufSource(fs.readFileSync(`out/${label}.pmtiles`))); let bad = 0, n = 0, missing = 0;
  for (const [k, want] of Object.entries(r.tileSha)) { const [z, x, y] = k.split('/').map(Number); const t = await p.getZxy(z, x, y); n++;
    if (!t) missing++; else if (crypto.createHash('sha256').update(Buffer.from(t.data)).digest('hex') !== want) bad++; }
  out[label] = { n, bad, missing };
}
console.log(JSON.stringify(out));
