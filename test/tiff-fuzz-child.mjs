// Run by test/georef-tiff.test.js in a child process under a kill timer (a hang must fail the test, not stop the run).
// Damages TIFFs at random and gives the reader garbage LZW; prints one JSON line of what happened.
import { readTiffInfo, readTiffRows, lzwDecode, TiffRefusal } from '../src/engine/georef/tiff-read.js';
import { makeTiff, buildTiff, picture, lzwEncode } from './tiff-writer.js';

const bases = [makeTiff({ width: 33, height: 21, samples: 3, rowsPerStrip: 5 }), makeTiff({ width: 33, height: 21, samples: 3, compression: 5, predictor: 2, rowsPerStrip: 5 }),
  makeTiff({ width: 33, height: 21, samples: 4, compression: 5, tile: { width: 16, length: 16 } }, { little: false })];
let seed = 99; const next = (n) => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) >>> 4) % n;
const out = { read: 0, refused: 0, other: 0, garbage: 0, maxOut: 0, limit: 50 * 30 * 3 };
async function decode(bytes, maxPixels) {
  const blob = new Blob([bytes]), info = await readTiffInfo(blob, { maxPixels });
  await readTiffRows(blob, info, () => {});
}
for (const base of bases) for (let k = 0; k < 400; k++) {
  const b = Uint8Array.from(base);
  for (let m = 0; m < 1 + next(3); m++) b[next(2) ? next(b.length) : b.length - 1 - next(Math.min(b.length, 180))] = next(256);
  try { await decode(b, 1e6); out.read++; } catch (e) { if (e instanceof TiffRefusal) out.refused++; else { out.other++; console.error(String(e?.stack || e)); } }
}
// LZW garbage: as strips of a TIFF (rows given no more than the picture has) and straight into the decoder (bytes out no more than asked).
const rnd = () => next(256);
const goodStream = lzwEncode(picture(50, 30, 3));
const streams = [Uint8Array.from({ length: 4000 }, rnd), goodStream.subarray(0, 700), Uint8Array.from([0x80, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff]), new Uint8Array(0), Uint8Array.from({ length: 300 }, () => 0xff)];
for (const bad of streams) {
  let rows = 0;
  try {
    const blob = new Blob([makeTiff({ width: 50, height: 30, samples: 3, compression: 5, mutate: (u) => { u[0] = bad; } })]);
    const info = await readTiffInfo(blob);
    await readTiffRows(blob, info, (y, n) => { rows += n; });
  } catch (e) { if (!(e instanceof TiffRefusal)) { out.other++; console.error(String(e?.stack || e)); } }
  if (rows <= 30) out.garbage++;
  let bytes = 0;
  try { lzwDecode(bad, out.limit, (c) => { bytes += c.length; }); } catch (e) { if (!(e instanceof TiffRefusal)) out.other++; }
  out.maxOut = Math.max(out.maxOut, bytes);
  out.garbage++;
}
// the same garbage, three sizes of expected output
for (const bad of streams.slice(0, 3)) for (const want of [10, 1000, 100000]) { let bytes = 0; try { lzwDecode(bad, want, (c) => { bytes += c.length; }); } catch (e) { if (!(e instanceof TiffRefusal)) out.other++; } if (bytes <= want) out.garbage++; }
console.log(JSON.stringify(out));
