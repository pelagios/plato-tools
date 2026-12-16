// The page's way to a TIFF: the worker that reads it (src/georef/tiff.worker.js), started from a blob under the page's policy as the
// tile maker is, given the file, and asked for one bitmap. One TIFF is read at a time (src/georef/tiff-runner.js): asking for another, or
// cancelTiff() (another file chosen, "Forget this map"), ends the first and frees its memory. A TIFF that cannot be taken rejects with an
// Error whose `words` say why in plain words (GEOREF_WORDS.tiff.refuse) and whose `tiffRefused` is true when the READER refused it.
import * as permissions from '../lib/permissions.js';
import { GEOREF_WORDS as W } from '../engine/words.js';
import { MAX_PIXELS, sizeRefusal } from './image.js';
import { createTiffRunner } from './tiff-runner.js';
import workerUrl from './tiff.worker.js?worker&url';

const runner = createTiffRunner({
  create() {
    const url = permissions.blobWorkerUrl(workerUrl), worker = new Worker(url, { type: 'module' }), end = worker.terminate.bind(worker);
    worker.terminate = () => { end(); try { URL.revokeObjectURL(url); } catch { /* nothing to revoke */ } };
    return worker;
  },
  // Not the reader's doing, and so not a reason to give up the original: the worker failing, or the browser lacking room (it may have it another time).
  describe: (e) => ({ words: e.code === 'tooBig' ? sizeRefusal(e.detail.width, e.detail.height) : e.code === 'failed' ? null : W.tiff.refuse(e.code, e.detail), tiffRefused: e.code !== 'failed' && e.code !== 'memory' }),
});

/** { bitmap, orientation, width, height } of a TIFF (a Blob or File); `onProgress(rowsDone, rows)`. */
export const tiffInWorker = (blob, { onProgress } = {}) => runner.run(blob, { onProgress, maxPixels: MAX_PIXELS });
/** End the TIFF being read, if any. */
export const cancelTiff = () => runner.cancel();
