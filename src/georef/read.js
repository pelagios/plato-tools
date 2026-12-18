// The page's side of the label-reading worker (read.worker.js): started the first time a name is read from a box, and only then.
// A worker that cannot start, or dies, fails what waits on it; the next reading starts another.
export const READING_MODEL = { path: 'reading/inference.onnx', bytes: 8041927, sha256: '7443403f8ef56d55d0822b12682032bf49d905755609cda6a6cb552d06f2fb70' };
let worker = null, seq = 0, loaded = null, onPhase = null;
const waiting = new Map();
function start() {
  if (worker) return worker;
  worker = new Worker(new URL('./read.worker.js', import.meta.url), { type: 'module' });
  worker.onmessage = ({ data }) => {
    if (data.phase) { onPhase?.(data); return; }
    const w = waiting.get(data.id); if (!w) return; waiting.delete(data.id);
    if (data.error !== undefined) w.no(Object.assign(new Error(data.error), { kind: data.kind })); else w.yes(data);
  };
  worker.onerror = (e) => {
    const why = Object.assign(new Error(e?.message || 'the reader could not start'), { kind: 'failed' });
    for (const w of waiting.values()) w.no(why); waiting.clear(); loaded = null;
    try { worker.terminate(); } catch { /* gone already */ } worker = null;
  };
  return worker;
}
const ask = (message, transfer = []) => new Promise((yes, no) => { const id = ++seq; waiting.set(id, { yes, no }); try { start().postMessage({ id, ...message }, transfer); } catch (e) { waiting.delete(id); no(e); } });
/** The model loaded in the worker (once); `phase({ phase, what })` is told how it goes. Rejects with `kind`: 'missing' (this site has none), 'wrong', 'fetch', 'failed'. */
export function load(phase = null) {
  onPhase = phase;
  if (!loaded) {
    const model = new URL(READING_MODEL.path, new URL('./', location.href)).href;
    loaded = ask({ load: { model, bytes: READING_MODEL.bytes, sha256: READING_MODEL.sha256 } }).catch((e) => { loaded = null; throw e; });
  }
  return loaded;
}
/** The lines read from `tensors` ({ data, padded }, from read-box.js tensorOf): a list of texts, one each. */
export async function readTensors(tensors) {
  await load();
  return (await ask({ tensors }, tensors.map((t) => t.data.buffer))).lines;
}
/** The worker let go (when the page is left, or in tests). */
export function stop() { try { worker?.terminate(); } catch { /* gone */ } worker = null; loaded = null; for (const w of waiting.values()) w.no(new Error('stopped')); waiting.clear(); }
