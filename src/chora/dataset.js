// The dataset open in Chora: opening it, what is said of it, and the panel at the step where the map is for looking.
import { fmtBytes, summary, choraSavedFormat } from '../engine/words.js';
import { esc } from './card.js';
import { fingerprint, loadDrafts } from './drafts.js';
import { MAP_MORE, onTheMap } from '../engine/plain-steps.js';
import { plainOn } from '../engine/plain-panels.js';
import { state, $, chora, adopt, mapApi, n, root } from './shared.js';
import { request } from './engine.js';
import { fail } from './problems.js';
import { search, listedOwn } from './places.js';
import { showDrafts, visibleDrafts } from './drawing.js';
import { keepTracings, renderTrace, workflowStep } from './tracing.js';
import { renderTraced } from './naming.js';
import { showSaving } from './saving.js';
import { storageCheck } from './storage.js';
import { layers, renderMaps } from './maps-panel.js';
import { label } from '../lib/press.js';

// ---- Opening a dataset ---------------------------------------------------------------------------
export let files = [], fp = null, dataset = null;
export let overview = null;   // the overview's points (the worker's chora-overview), which "Make a map" takes the places in view from
export async function open(list, { traceKey: carried = null } = {}) {
  if (state.phase === 'in-another-tab') return;
  files = [...list];
  if (!files.length) return;
  Object.assign(state, { phase: 'opening', placeId: null, lastSave: null, vague: { marks: 0, circles: 0 } });
  for (const id of ['places', 'card', 'saving', 'export']) $(id).hidden = true;
  chora.exporter?.reset(); overview = null;
  adopt.close();
  $('save-result').innerHTML = ''; chora.offered = chora.handed = null;
  $('dataset').hidden = false;
  $('dataset').innerHTML = `<ul>${files.map((f) => `<li><span class="name">${esc(f.name)}</span> <span class="count">${fmtBytes(f.size)}</span></li>`).join('')}</ul>`;
  $('phase').textContent = 'Reading…';
  // Whether the browser has room for it, before it is read.
  // Persistent storage (navigator.storage) is not asked for here: it is to be offered in the toolbox's Permissions window.
  await storageCheck('load', $('storage-warning'));
  try {
    dataset = await request({ cmd: 'chora-load', files }, 'chora-loaded');
  } catch (e) { return fail(e.message); }
  if (dataset.failure) { $('phase').innerHTML = `<span class="warn">${esc(dataset.failure)}</span>`; Object.assign(state, { phase: 'unrecognised', reason: dataset.failure }); dataset = null; return; }
  const h = dataset.header || {};
  const problems = dataset.report?.errors ? ` <span class="warn">${esc(summary(dataset.report, 'check').problems)} <a href="#tool=check">Check the dataset</a> to see them.</span>` : '';
  $('phase').textContent = '';
  $('dataset').innerHTML = `<p class="dataset-title">${esc(h.title || dataset.input?.name || files[0].name)}</p>`
    + `<p><span class="dataset-count"></span>${problems}</p>`;
  label($('save'), `Save as ${choraSavedFormat(dataset.input).words}`);
  fp = fingerprint(files);
  chora.drafts = await loadDrafts(fp);
  // Traced from a map (a dataset made from it, or one it was saved as): the map's key, kept by the files' fingerprint.
  if (carried) { chora.tracings.open[fp] = carried; keepTracings(); }
  chora.traceKey = chora.tracings.open[fp] ?? null; chora.tracedAt = 0;
  const ov = await request({ cmd: 'chora-overview' }, 'chora-overview');
  mapApi.setOverview(ov.geojson); overview = ov.geojson;
  mapApi.setPlace(null); mapApi.setContext(null); showDrafts(visibleDrafts()); $('map-key').hidden = true;
  if (chora.traceKey) $('draw-tools').hidden = false;
  // The maps' list too: what each map's button offers (into this dataset, or a new one) is the dataset's.
  renderTrace(); renderTraced(); if (layers) renderMaps();
  if (ov.capped || ov.geojson?.capped) $('dataset').insertAdjacentHTML('beforeend', `<p class="muted">The map shows the first ${n(ov.geojson.features.length)} places; find others by name.</p>`);
  if (dataset.bbox) mapApi.fit(dataset.bbox, 8);
  $('places').hidden = false;
  chora.query = ''; $('q').value = '';
  await search('first');
  $('export').hidden = false;
  lookOnly();
  Object.assign(state, { phase: 'loaded', places: dataset.places, pendingCount: chora.drafts.length });
  if (chora.drafts.length) $('dataset').insertAdjacentHTML('beforeend', `<p class="note">${n(chora.drafts.length)} unsaved drawing${chora.drafts.length === 1 ? ' was' : 's were'} kept from last time, and ${chora.drafts.length === 1 ? 'is' : 'are'} shown with ${chora.drafts.length === 1 ? 'its place' : 'their places'}.</p>`);
}

/**
 * At the step "See your places on a map" of a scholar-facing workflow the map is for looking: the places and which of them
 * are on it come first, the historical maps, tracing and "Make a map" are in one fold below them, and saving is shown once
 * there is something to save. Elsewhere every part is where it was.
 */
export const looking = () => plainOn() && workflowStep()?.op === 'map.view';
const FOLDED = ['maps', 'export'], foldedFrom = new Map();
const NAMES_FOR = 60;   // how many places at most have their names beside their dots
export function lookOnly() {
  if (!root) return;
  const on = looking(), more = $('more');
  for (const id of FOLDED) {
    const node = $(id);
    if (on && node.parentElement !== more) { const mark = document.createComment('look'); node.before(mark); foldedFrom.set(id, mark); more.append(node); }
    if (!on && node.parentElement === more) { foldedFrom.get(id).replaceWith(node); foldedFrom.delete(id); }
  }
  more.hidden = !on; more.querySelector('summary').textContent = MAP_MORE;
  mapApi.setNames(on && !!dataset && dataset.places <= NAMES_FOR);
  sayPlaces(); showSaving();
  if (dataset?.own && listedOwn !== null && listedOwn !== on) search('first');   // the list too leaves the regions out at that step, and only there
}
/** The dataset's places as its maker counts them: the rows of their table, without the regions made of its columns. */
const mine = () => dataset.own || dataset;
/** How many places there are, and how many are on the map; at that step, which are not. */
function sayPlaces() {
  const p = $('dataset').querySelector('.dataset-count');
  if (p && dataset) p.textContent = looking() ? onTheMap({ total: mine().places, located: mine().withGeometry, names: mine().unlocated || [] })
    : `${n(dataset.places)} place${dataset.places === 1 ? '' : 's'}, ${n(dataset.withGeometry)} with a location on record.`;
}
