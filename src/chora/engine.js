// Chora's requests to the engine: a worker of its own, the same as the main page's (src/engine/worker.js, its chora-* commands).
import { progressText } from '../engine/words.js';
import { serialQueue } from './queue.js';
import { state, $ } from './shared.js';
import { fail } from './problems.js';
import { saveProgress } from './saving.js';

// ---- The engine ----------------------------------------------------------------------------------
// One request at a time (queue.js): each waits for the reply of its type (or an error), and progress
// on the way is shown in words. A search passed over by a later one before it is sent resolves to null.
let worker;
const enqueue = serialQueue(({ msg, replyType }) => new Promise((resolve, reject) => {
  worker.onmessage = ({ data }) => {
    if (data.type === 'progress') { state.progress = data; if (data.save) saveProgress(data); else $('phase').textContent = progressText(data); }
    else if (data.type === 'error') reject(Object.assign(new Error(data.message), { kind: data.kind }));
    else if (data.type === replyType) resolve(data);
  };
  worker.postMessage(msg);
}));
// `msg` may be a function that makes the command when it is sent, or null to send nothing (queue.js).
export const request = (msg, replyType, opts) => enqueue(() => {
  const m = typeof msg === 'function' ? msg() : msg;
  return m === null ? null : { msg: m, replyType };
}, opts);
export function startWorker() {
  worker = new Worker(new URL('../engine/worker.js', import.meta.url), { type: 'module' });
  worker.onerror = (e) => fail(`The engine stopped: ${e.message || 'unknown error'}`);
  // A SQLite pool of Chora's own, so that its working copy and the page's runs are apart.
  return request({ cmd: 'init', base: new URL('./', location.href).href, pool: 'chora' }, 'ready').then(({ version: v }) => {
    Object.assign(state, { phase: 'ready', platoCommit: v.commit });
  });
}
