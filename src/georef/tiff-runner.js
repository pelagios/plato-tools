// One TIFF read at a time, in a worker that can be ended: the logic of src/georef/tiff-page.js without the page, so that it is tested in Node
// with a stand-in worker (test/georef-tiff.test.js). `create()` gives a Worker (or a stand-in: postMessage, terminate, onmessage, onerror);
// `describe(error)` gives { words, tiffRefused } for an error message from the worker.
//
// Each call has its own record; asking for another TIFF, or cancel(), ends the one that is running (its worker is terminated, which frees the
// canvas it holds at once, and its promise rejects with { cancelled: true }). A call that has ended can no longer end anything: a late message
// from a worker already ended is ignored, and cannot terminate the worker of the call that came after it.
export function createTiffRunner({ create, describe }) {
  let active = null;
  const cancelled = () => Object.assign(new Error('the TIFF was no longer wanted'), { cancelled: true });
  function cancel() { if (active) active.end(cancelled()); }
  function run(blob, { onProgress, maxPixels } = {}) {
    cancel();
    return new Promise((resolve, reject) => {
      let worker;
      try { worker = create(); } catch (e) { reject(Object.assign(new Error(String(e?.message || e)), { words: null })); return; }
      let over = false;
      const me = {
        end(why) {
          if (over) return;
          over = true;
          if (active === me) active = null;
          try { worker.terminate(); } catch { /* already ended */ }
          if (why) reject(why);
        },
      };
      active = me;
      worker.onmessage = ({ data }) => {
        if (over) return;
        if (data.progress) { onProgress?.(data.progress.done, data.progress.total); return; }
        me.end();
        if (data.done) { resolve(data.done); return; }
        const e = data.error ?? { code: 'failed', message: 'the TIFF could not be read', detail: {} };
        reject(Object.assign(new Error(e.message), { code: e.code }, describe(e)));
      };
      worker.onerror = (ev) => { if (over) return; me.end(new Error(String(ev?.message || 'the worker failed'))); };
      worker.postMessage({ cmd: 'decode', file: blob, maxPixels });
    });
  }
  return { run, cancel, running: () => !!active };
}
