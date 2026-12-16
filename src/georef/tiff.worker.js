// The map-image tool's TIFF reader, away from the page: it decodes a TIFF (src/engine/georef/tiff-read.js) a strip at a time into one
// bitmap, so that the page keeps answering while a scan of tens of megapixels is read. Started from a blob: that imports it
// (permissions.blobWorkerUrl, as the tile maker is), so that it is under the page's Content Security Policy. It asks no site for
// anything: the file is the one handed to it.
//
// In:  { cmd: 'decode', file (a File or Blob), maxPixels }
// Out: { progress: { done, total } } (rows)   then   { done: { bitmap (transferred), orientation, width, height } }
//      or { error: { code, detail, message } }, code being a TiffRefusal's (GEOREF_WORDS.tiff.refuse), or 'failed'.
import { tiffToBitmap } from './tiff-bitmap.js';

self.onmessage = async ({ data }) => {
  if (data?.cmd !== 'decode') return;
  let last = 0;
  try {
    const r = await tiffToBitmap(data.file, { maxPixels: data.maxPixels, onProgress: (done, total) => { const t = Date.now(); if (t - last > 100 || done === total) { last = t; self.postMessage({ progress: { done, total } }); } } });
    self.postMessage({ done: { bitmap: r.bitmap, orientation: r.orientation, width: r.width, height: r.height } }, [r.bitmap]);
  } catch (e) {
    self.postMessage({ error: { code: e?.name === 'TiffRefusal' ? e.code : 'failed', detail: e?.detail ?? {}, message: String(e?.message || e) } });
  }
};
