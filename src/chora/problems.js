// What Chora says when it cannot go on: its database held by another tab, the engine or the storage failing, no map to be had.
import { CHORA_TEXT, engineStorageLacking, NO_ENGINE_STORAGE, storageRefused, NO_STORAGE, NO_WEBGL } from '../engine/words.js';
import { esc } from './card.js';
import { $, state, root } from './shared.js';

// Chora's working database is in a pool that one tab alone can hold (src/engine/worker.js), so Chora in a
// second tab cannot start: it says so, and opens nothing (the page's own tools work as ever).
export function inAnotherTab() {
  $('phase').innerHTML = `<span class="warn">${esc(CHORA_TEXT['chora-in-another-tab'])}</span>`;
  Object.assign(state, { phase: 'in-another-tab' });
}
export function fail(message) {
  // The browser's refusal of its file storage (a Firefox private window), in the main page's words for it (words.js);
  // the page's own asking of it (storageProbe) is believed whatever the words: WebKit's for it are those of any passing fault
  // ("The operation failed for an unknown transient reason"); and a browser without the storage the engine writes through, as the page has found by then (src/app.js, engineProbe).
  const page = window.__plato?.storage, lacking = engineStorageLacking(message) || page === 'unsupported', refused = storageRefused(message) || page === 'refused';
  $('phase').innerHTML = `<span class="warn">${esc(lacking ? NO_ENGINE_STORAGE : refused ? NO_STORAGE : `Something went wrong: ${message}`)}</span>`;
  Object.assign(state, { phase: 'error', error: message });
}
// The map could not be made: this window gives the page no WebGL (turned off in the browser, or not to be had on the
// machine). Until November 2026 the map's making threw out of the mount, before the engine was started: Chora stayed
// at 'loading' for good, and a private window's refusal of the storage was never said. Now it is said in the panel and
// where the map would be, in plain words (NO_WEBGL); what only a map can do (the basemaps, the historical maps and
// tracing, drawing, "Make a map") is put away (styles.css, .chora-no-map); and the rest goes on. window.__chora.map
// is 'none', and .mapWhy the browser's reason.
export function mapMissing(why) {
  Object.assign(state, { map: 'none', mapWhy: String(why || '') });
  root.classList.add('chora-no-map');
  $('no-map').textContent = NO_WEBGL; $('no-map').hidden = false;
  const said = Object.assign(document.createElement('p'), { className: 'no-map-said', textContent: NO_WEBGL });
  said.setAttribute('aria-hidden', 'true');   // said once to a screen reader, in the panel
  $('map').replaceChildren(said);
}
