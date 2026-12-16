// The page's way to a TIFF: the worker that reads it (src/georef/tiff.worker.js), started from a blob under the page's policy as the
// tile maker is, given the file, and asked for one bitmap. One TIFF is read at a time: asking for another ends the first.
// A TIFF that cannot be taken rejects with an Error whose `words` say why in plain words (GEOREF_WORDS.tiff.refuse).
import * as permissions from '../lib/permissions.js';
import { GEOREF_WORDS as W } from '../engine/words.js';
import { MAX_PIXELS, sizeRefusal } from './image.js';
import workerUrl from './tiff.worker.js?worker&url';

let active = null;

/** { bitmap, orientation, width, height } of a TIFF (a Blob or File); `onProgress(rowsDone, rows)`. */
export function tiffInWorker(blob, { onProgress } = {}) {
  active?.stop(new Error('another image was chosen'));
  return new Promise((resolve, reject) => {
    let worker, url;
    try { url = permissions.blobWorkerUrl(workerUrl); worker = new Worker(url, { type: 'module' }); } catch (e) { reject(Object.assign(new Error(String(e?.message || e)), { words: null })); return; }
    const me = {
      stop: (why) => { try { worker.terminate(); } catch { /* already ended */ } try { URL.revokeObjectURL(url); } catch { /* nothing to revoke */ } if (active === me) active = null; if (why) reject(why); },
    };
    active = me;
    worker.onmessage = ({ data }) => {
      if (data.progress) { onProgress?.(data.progress.done, data.progress.total); return; }
      me.stop();
      if (data.done) { resolve(data.done); return; }
      const e = data.error ?? { code: 'failed', message: 'the TIFF could not be read', detail: {} };
      const words = e.code === 'tooBig' ? sizeRefusal(e.detail.width, e.detail.height) : e.code === 'failed' ? null : W.tiff.refuse(e.code, e.detail);
      reject(Object.assign(new Error(e.message), { words, code: e.code }));
    };
    worker.onerror = (ev) => { me.stop(); reject(new Error(String(ev?.message || 'the worker failed'))); };
    worker.postMessage({ cmd: 'decode', file: blob, maxPixels: MAX_PIXELS });
  });
}
