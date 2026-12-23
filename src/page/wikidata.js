// Krisis: the panel for Wikidata items (src/krisis/wikidata-panel.js), given what it needs of the page.
import { whenReleased } from '../lib/press.js';
import { REVIEW_SAID as W } from '../engine/plain-review.js';
import { readable } from '../engine/input.js';
import * as permissions from '../lib/permissions.js';
import { permittedFetch } from '../engine/krisis/lookup.js';
import { mountWikidata } from '../krisis/wikidata-panel.js';
import { $, state, page, table, review } from './shared.js';
import { worker, buttons } from './run.js';
import { files, input } from './files.js';
import { saveBlob } from './results.js';
import { columnOptions, isTable } from './columns.js';
import { workName, reviewer, askName } from './review.js';
import { render } from './review-place.js';
import { reorder } from './review-bulk.js';
import { gatherPlaces } from './lookup.js';
import { mayLookUp, needsLine, reviewWork } from './lookup-service.js';

export let wikidata;   // the panel, once mounted (mountWikidataPanel)

// Krisis: Wikidata items for the places no gazetteer knows (Issue #36; src/krisis/wikidata-panel.js). The panel
// under the review: its searches and reads go through the permissions module (gazetteer:wikidata), on this
// thread; the dataset's records it plans from come from the worker (wikidata-collect); what it records goes
// into the work object, which "Save the review" saves and Finish writes.
export let collecting = null;
/** The review drawn again after a change of the panel's: one function, so that a press held down draws it once. */
function redraw() { reorder(); render(false); }
export function onCollected(data) {
  const c = collecting; collecting = null;
  page.busy = false; buttons(!!page.looking);
  c?.resolve(data.records ? { gazetteer: data.gazetteer || {}, records: new Map(data.records) } : null);
}
export function mountWikidataPanel() {
  wikidata = mountWikidata({
    el: $('wikidata'), state,
    work: () => reviewWork(), workName: () => workName,
    places: async () => { const g = await gatherPlaces(); return g?.places ? g : null; },
    collect: (places) => {
      if (collecting) return collecting.promise;
      if (page.busy || !readable(input)) return Promise.resolve(null);
      page.busy = true; buttons(true);
      let resolve;
      const promise = new Promise((r) => { resolve = r; });
      collecting = { promise, resolve };
      const base = $('base').value.trim() || undefined, cols = isTable(input) && table.columns ? columnOptions() : undefined;
      worker.postMessage({ cmd: 'wikidata-collect', subjects: files, places, options: { base, ...(cols ? { columns: cols } : {}) } });
      return promise;
    },
    reviewer: () => reviewer(), askName: () => askName(true, W.nameNeeded),
    fetch: (controller) => permittedFetch(permissions.fetch, (e) => controller?.abort(e)),
    needsLine: (el, svc) => needsLine(el, svc), mayAsk: (svc) => mayLookUp(svc),
    base: () => $('base').value.trim() || undefined, saveBlob: (blob, name) => saveBlob(blob, name),
    changed: () => { if (!review.work) return; review.unsaved++; review.bulkPlan = null; whenReleased(redraw); },
    rerender: () => { if (review.work) { review.bulkPlan = null; reorder(); render(false); } },
    busy: () => page.busy || !!page.looking,
  });
}
