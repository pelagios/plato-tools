// PLATO's rules, for checking the control points' dataset before it is written (src/georef/app.js, saveDataset).
//
// The check is done in a worker of the tool's own (rules.worker.js), started the first time a dataset is saved
// and only then: the engine comes with it, as a chunk of its own, so that no other output of the tool waits on
// it, and the page that never saves a dataset never loads it. This module asks nothing of any site; the worker
// asks this site alone, for PLATO's files beside the page.
let worker = null, seq = 0;
const waiting = new Map();
function start() {
  if (worker) return worker;
  worker = new Worker(new URL('./rules.worker.js', import.meta.url), { type: 'module' });
  worker.onmessage = ({ data }) => { const w = waiting.get(data.id); if (!w) return; waiting.delete(data.id); if (data.error !== undefined) w.no(new Error(data.error)); else w.yes(data.problems); };
  // A worker that cannot start, or dies: every check waiting fails, saying so, and the next save starts another.
  worker.onerror = (e) => { const why = new Error(e?.message || 'the checker could not start'); for (const w of waiting.values()) w.no(why); waiting.clear(); try { worker.terminate(); } catch { /* gone already */ } worker = null; };
  return worker;
}
/**
 * What stops `doc` (the control points as a PLATO document) being valid PLATO, in plain words: a promise of a
 * list (empty: it may be written), as dataset.js's datasetProblems gives it with the repository's own
 * validators. Rejects when the rules could not be loaded or the check could not be made: nothing is then written.
 */
export function platoProblems(doc) {
  return new Promise((yes, no) => {
    const id = ++seq;
    waiting.set(id, { yes, no });
    try { start().postMessage({ id, base: new URL('./', location.href).href, doc }); } catch (e) { waiting.delete(id); no(e); }
  });
}
