// Reads every tile through the pmtiles JS package from a Source over the file; compares to a regenerated expectation via callback.
import fs from 'node:fs';
import { PMTiles } from 'pmtiles';
export class BufSource { constructor(buf, key = 'k') { this.buf = buf; this.key = key; } getKey() { return this.key; }
  async getBytes(offset, length) { return { data: this.buf.buffer.slice(this.buf.byteOffset + offset, this.buf.byteOffset + offset + length) }; } }
export async function readAll(file, expected) {            // expected: Map "z/x/y" -> Uint8Array
  const p = new PMTiles(new BufSource(fs.readFileSync(file)));
  const h = await p.getHeader(); let bad = 0, n = 0;
  for (const [k, want] of expected) { const [z, x, y] = k.split('/').map(Number);
    const r = await p.getZxy(z, x, y); n++;
    if (!r || Buffer.compare(Buffer.from(r.data), Buffer.from(want)) !== 0) { bad++; if (bad < 4) console.log('MISMATCH', k, !!r); } }
  return { header: h, meta: await p.getMetadata(), n, bad };
}
