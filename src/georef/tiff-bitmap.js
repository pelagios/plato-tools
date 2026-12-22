// A TIFF's pixels as one ImageBitmap of the full size, for the map-image tool: the reader (src/engine/georef/tiff-read.js) gives the
// rows a band at a time, and each band is drawn into an OffscreenCanvas of the image's size with putImageData, so that memory is
// the canvas (4 bytes a pixel: a 100-megapixel picture is 400 MB) and one band, never a second copy of the pixels. The file is never
// read whole EXCEPT that an LZW strip is read compressed in one piece (a file written as one LZW strip is read whole: its compressed size,
// at most 1.5 times the picture's, and in practice about half of it); an uncompressed strip is read 8 MB at a time. The canvas is made only
// after the reader has checked every strip and tile against the file (readTiffInfo), so a file that cannot be read costs no memory. The canvas is handed over as a bitmap (transferToImageBitmap: moved, not copied). Run in a worker
// (src/georef/tiff.worker.js, for the page) or in the tile maker's own worker (src/georef/tiler.worker.js, which decodes the kept image
// again); it needs OffscreenCanvas and nothing of the page.
import { readTiffInfo, readTiffRows, TiffRefusal } from '../engine/georef/tiff-read.js';

/**
 * { bitmap, orientation (the file's tag, 1 to 8, or null; NOT applied), width, height } of a TIFF (a Blob or File), the pixels as stored.
 * `onProgress(rowsDone, rows)`, `signal`, `maxPixels`: as the reader's. Throws TiffRefusal for a file it will not read, and the same
 * with the code 'memory' if the browser will not make a canvas of the size.
 */
export async function tiffToBitmap(blob, { onProgress, signal, maxPixels } = {}) {
  const info = await readTiffInfo(blob, { maxPixels });
  const { width, height } = info;
  let canvas, g = null;
  // willReadFrequently: the canvas, and so the bitmap handed over, in ordinary memory, where the tile makers' own canvases are. Kept on the graphics
  // side (Chromium's default), the whole picture was read back for every triangle of a bent fit: some 13 ms each, where it is 0.012 ms (21 December 2026).
  try { canvas = new OffscreenCanvas(width, height); g = canvas.getContext('2d', { willReadFrequently: true }); } catch { g = null; }
  if (!g) throw new TiffRefusal('memory', { width, height });
  await readTiffRows(blob, info, (y, n, rgba) => { g.putImageData(new ImageData(rgba, width, n), 0, y); }, { signal, onProgress });
  const bitmap = canvas.transferToImageBitmap();
  return { bitmap, orientation: info.orientation, width, height };
}
