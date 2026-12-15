// The control points' dataset checked against PLATO's rules, in a worker of the tool's own (src/georef/rules.js
// starts it at the first such save). The validators are the repository's own (src/engine/pipeline.js, prepare():
// the ones every check and conversion uses, made as the engine's worker makes them), from the PLATO files this
// site serves beside the page (public/plato/, vendored and pinned). They are made here and not in the page
// because the schemas are compiled into functions, which the page's Content Security Policy does not allow there
// (as it should not); the engine's own worker makes them the same way. The only requests are for this site's
// files under plato/. Message in: { id, base, doc }; out: { id, problems } or { id, error }.
import { prepare, explainSchema } from '../engine/pipeline.js';
import { loadResources } from '../engine/resources.js';
import { datasetProblems } from '../engine/georef/dataset.js';

let rules = null;
self.onmessage = async ({ data }) => {
  try {
    rules ??= (async () => {
      const base = new URL('plato/', data.base);
      return prepare(await loadResources(async (f) => { const r = await fetch(new URL(f, base)); if (!r.ok) throw new Error(`${f}: ${r.status}`); return r.text(); })).validators;
    })();
    let validators;
    try { validators = await rules; } catch (e) { rules = null; throw e; }
    postMessage({ id: data.id, problems: datasetProblems(data.doc, validators, explainSchema) });
  } catch (e) { postMessage({ id: data.id, error: String(e?.message || e) }); }
};
