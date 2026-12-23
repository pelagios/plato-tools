// The browser's storage: whether this browser gives the page any, whether the engine can use it, and whether it is enough for the files chosen.
import { fmtBytes, NO_STORAGE, NO_ENGINE_STORAGE } from '../engine/words.js';
import { storageNeed } from '../engine/storage.js';
import { $, state } from './shared.js';
import { buttons } from './run.js';
import { files, input } from './files.js';

// The browser's private file storage, which every run writes its working files to (src/engine/worker.js),
// asked for once as the page loads. Refused (Firefox in a private window: "Security error when calling
// GetDirectory") or not there at all, nothing can run: the page says so at once, in plain words, above
// step 1, and the run buttons stay off, where a visitor used to choose a file, see it recognised, and
// meet the browser's own words at every Check and Convert. fail() says the same of a run that meets the
// refusal anyway, and Chora of its own (src/chora/app.js). window.__plato.storage is 'ok' or 'refused'.
export let noStorage = false;
export async function storageProbe() {
  // No navigator.storage at all (GNOME Web and other WebKitGTK browsers, as they come): not a private window's
  // refusal, and an ordinary window would not mend it.
  if (typeof navigator.storage?.getDirectory !== 'function') return engineLacking('this browser has no navigator.storage.getDirectory');
  try { await navigator.storage.getDirectory(); } catch { noStorage = true; }
  state.storage = noStorage ? 'refused' : 'ok';
  if (!noStorage) return engineProbe();
  const w = $('storage-warning');
  w.textContent = NO_STORAGE; w.hidden = false;
  buttons(true);
}
// The storage answers the page; whether it has what the engine's worker needs of it (a synchronous access handle,
// which a page cannot ask for) is asked of a small worker (src/engine/storage-probe.js) as the page loads. Lacking
// (WebKitGTK: "Backend does not support this operation"), every Check and Convert would fail in the browser's words:
// the page says at once that this browser cannot run the tools, and the run buttons stay off, as for a refusal.
// Only the browser's plain "no" is taken for a lack (NotSupportedError; a TypeError, where the call or the storage is
// not there): a probe that does not arrive (the connection), does not answer, or meets anything else (no room, a file
// in use, a refusal the page's own asking did not meet) leaves the buttons on, and a run says what it meets (fail()).
// window.__plato.engineStorage is 'ok', 'lacking' or 'unknown'; .storage becomes 'unsupported' where it is lacking.
const LACKING = new Set(['NotSupportedError', 'TypeError']);
function engineLacking(why) {
  noStorage = true;
  Object.assign(state, { storage: 'unsupported', engineStorage: 'lacking', engineStorageWhy: why });
  const w = $('storage-warning');
  w.textContent = NO_ENGINE_STORAGE; w.hidden = false;
  buttons(true);
}
function engineProbe() {
  let probe, timer;
  const done = (answer) => {
    clearTimeout(timer); try { probe?.terminate(); } catch { /* gone */ }
    if (state.engineStorage) return;
    if (answer && answer.ok === false && LACKING.has(answer.name)) engineLacking(`${answer.name}: ${answer.message}`);
    else state.engineStorage = answer?.ok ? 'ok' : 'unknown';
  };
  try {
    probe = new Worker(new URL('../engine/storage-probe.js', import.meta.url), { type: 'module' });
    probe.onmessage = ({ data }) => done(data);
    probe.onerror = () => done(null);
    timer = setTimeout(() => done(null), 15000);
    probe.postMessage('probe');
  } catch { done(null); }
}
export async function storageCheck() {
  const w = $('storage-warning');
  if (noStorage) return;   // the refusal is said there already, and no allowance is the matter
  try {
    const { quota } = await navigator.storage.estimate();
    const need = storageNeed(input, files);   // room for the working database and the output, generously
    w.hidden = quota > need;
    if (!w.hidden) w.textContent = `This browser allows the page only ${fmtBytes(quota)} of storage, which may not be enough for this file. A private window keeps its storage in memory and allows very little; for large files, use an ordinary window.`;
  } catch { w.hidden = true; }
}
