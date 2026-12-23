// Chora, the map: open a dataset, find a place, see on the map and in its card everything the
// attestations say of it over time; draw a point, line or area as a new attestation; save the whole
// dataset with the drawings added, checked by the version check (Mneme) against what was opened.
// A module mounted into a page (mountChora, at the end): its DOM is in the root it is given, and every
// id it makes starts with `chora-` (the adoption panel's with `adopt-`), so that none clashes with the
// page's. The engine is the same worker as the main page's (src/engine/worker.js, its chora-* commands),
// a worker of its own. It publishes its state on window.__chora for automated tests; nothing else reads it.
// This module mounts it and joins its parts, each a module of its own beside it: shared.js, what they share; markup.js;
// engine.js; dataset.js; places.js and place-card.js; drawing.js, citing.js and ink-tools.js; tracing.js and naming.js;
// saving.js and storage.js; basemap-chooser.js; maps-panel.js; map-key.js; and problems.js, what is said when it cannot go on.
import { createMap } from './map.js';
import * as basemaps from './basemaps.js';
import * as contributors from './contributor.js';
import { draftsWritten, forgetAllDrafts } from './drafts.js';
// What Chora keeps across the page's reload for a permission (the files, the place, the view).
import { keepForReload, takeResume } from './resume.js';
// The workflow's Scope, as the page gives it (Methodos's), checked as it is read.
import { normaliseScope } from '../engine/krisis/scope.js';
import * as permissions from '../lib/permissions.js';
import { RELOAD_LOSES } from '../lib/permission-words.js';
import * as ov from './overlays.js';
// Making a map of the view to share (#37, "Make a map"): its panel and its preview (src/chora/export-ui.js).
import { createExport } from './export-ui.js';
// Adopting a location from a gazetteer match (src/chora/adopt-ui.js; the engine is src/engine/chora/adopt.js).
import { createAdopt } from './adopt-ui.js';
import * as traced from './traced.js';
import { chora, state, root, host, $, mapApi, adopt, setOnce } from './shared.js';
import { html } from './markup.js';
import { request, startWorker } from './engine.js';
import { mapMissing, inAnotherTab, fail } from './problems.js';
import { files, open, dataset, overview, lookOnly } from './dataset.js';
import { search, selectPlace } from './places.js';
import { cardClicked, cardChanged, renderCard } from './place-card.js';
import { drawToolsClicked, onFinish, showing, keepDrafts, addAdoption } from './drawing.js';
import { snapChanged, updateTraceButtons, traceWanted, inkTools, loadInk, setTraceMode } from './ink-tools.js';
import { traceClicked, traceInput, traceSubmitted, resumeSeed, renderTrace } from './tracing.js';
import { namingSubmitted, namingInput, namingKey, namingAddTo, namingCancelled, tracedClicked, tracedChanged, renderTraced, closeNaming } from './naming.js';
import { savingClicked, contributorGiven, contributorCancelled, saveClicked, contributorFor } from './saving.js';
import { save, saveFile, SAVED } from './storage.js';
import { basemapChanged, basemapClicked, basemapPasted, styleFailed, localSources, localFailed, basemapPermissionChanged, unprotected, renderBasemaps, useBasemap, currentNow } from './basemap-chooser.js';
import { mapPasted, mapStatusClicked, overlayInput, overlayChanged, overlayClicked, listenForTileErrors, initMaps, layers, permissionsChanged, mapNeed, inTurn, readmitKept, addMap } from './maps-panel.js';
import { renderKey } from './map-key.js';

// ---- Mounting ------------------------------------------------------------------------------------
let shown = true;               // whether the page shows it (show(), hide())
let typing;
/** Whether `list` is the files Chora has open (the very File objects), or the one its last save handed to the page. */
const isOpen = (list) => (list.length === files.length && list.every((f, i) => f === files[i])) || (list.length === 1 && list[0] === chora.handed);
let started = null;   // the engine's start (startWorker), which the files chosen meanwhile wait for
/**
 * The files chosen in the page's step 1 changed: Chora, shown, opens them (once its engine has started),
 * unless they are what it has open, or the file its save handed over; hidden, it opens them when it is
 * next shown (show()), so that a dataset is not read for a map no one is looking at.
 */
function chosen(list) {
  list = [...(list || [])];
  if (!shown || !list.length || isOpen(list)) return;
  started.then(() => { if (shown && state.phase !== 'in-another-tab' && !isOpen(list)) open(list); });
}
/**
 * Mount Chora in `rootEl`, once in a page's life: its panel and its map are put into it, the map made,
 * and its engine started. `context` is what the page gives it:
 *   files()       the files chosen in the page's step 1, which Chora opens (and chosen(), below, when they change);
 *   choose(files) choose these in step 1 (Chora's own, after a reload for a permission);
 *   saved(file, base) take the dataset a save wrote from `base` (the files Chora had open): chosen in step 1,
 *                 and in a workflow the result of its step, if `base` went to it (a third argument, { traced }: the save
 *                 added places traced from a map, which the step "trace" needs); a promise of what to say, in words;
 *   scope()       the workflow's Scope (Methodos's, as kept), for the adoption's search, or null;
 *   lookup()      the page's WHG lookup, and onRefused(fn) what to tell when a request of it is refused
 *                 for want of permission: the adoption asks WHG through the page's one lookup.
 *   settled()     a promise, settled once the page has chosen what it chooses as it starts (Methodos's takenUp).
 * Returns { state, chosen(files), holds(files), show(), hide() }: the page tells it the files chosen in step 1, and
 * shows and hides it (the map is fitted to its room again; a drawing under way is stopped).
 */
export function mountChora(rootEl, context = {}) {
  if (root) throw new Error('Chora is mounted once in a page.');
  setOnce({ root: rootEl, host: context });
  setOnce({ state: (window.__chora = { phase: 'loading', placeId: null, pendingCount: 0, basemap: null, mapReadyCount: 0, blocked: 0, lastSave: null, overlays: [] }) });
  // The writes of the historical maps kept not yet on disk (overlays.js), for tests to wait on, like draftWrites.
  Object.defineProperty(state, 'overlayWrites', { get: ov.writesPending, enumerable: true });
  root.innerHTML = html();
  window.__chora_save = save;

  // The panel's controls.
  $('q').oninput = () => { clearTimeout(typing); typing = setTimeout(() => { chora.query = $('q').value.trim(); search('first'); }, 200); };
  $('prev').onclick = () => search('prev');
  $('next').onclick = () => search('next');
  $('list').onclick = (e) => { const b = e.target.closest('button[data-id]'); if (b) selectPlace(b.dataset.id); };
  $('card').addEventListener('click', cardClicked);
  $('card').addEventListener('change', cardChanged);
  $('draw-tools').onclick = drawToolsClicked;
  $('snap-ink').onchange = snapChanged;
  $('saving').addEventListener('click', savingClicked);
  $('contributor-form').onsubmit = contributorGiven;
  $('c-cancel').onclick = contributorCancelled;
  $('save').onclick = saveClicked;
  $('basemap-options').addEventListener('change', basemapChanged);
  $('basemap-options').addEventListener('click', basemapClicked);
  $('basemap-options').addEventListener('submit', basemapPasted);
  $('map-form').onsubmit = mapPasted;
  $('map-status').addEventListener('click', mapStatusClicked);
  $('overlay-list').addEventListener('input', overlayInput);
  $('overlay-list').addEventListener('change', overlayChanged);
  $('overlay-list').addEventListener('click', overlayClicked);
  // Tracing a map into a new dataset: its panel and settings, the name form over the map, the list of what is traced.
  chora.tracings = traced.loadTracing();
  $('trace').addEventListener('click', traceClicked);
  $('trace').addEventListener('input', traceInput);
  $('trace').addEventListener('submit', traceSubmitted);
  $('name-panel').addEventListener('submit', namingSubmitted);
  $('name-panel').addEventListener('input', namingInput);
  $('name-panel').addEventListener('change', namingInput);
  $('name-panel').addEventListener('keydown', namingKey);
  $('name-panel').addEventListener('click', (e) => { if (e.target.id === 'chora-name-to') namingAddTo(); else if (e.target.id === 'chora-name-cancel') namingCancelled(); });
  $('traced-list').addEventListener('click', tracedClicked);
  $('traced-list').addEventListener('change', tracedChanged);
  $('traced-prev').onclick = () => { chora.tracedAt = Math.max(0, chora.tracedAt - 1); renderTraced(); };
  $('traced-next').onclick = () => { chora.tracedAt++; renderTraced(); };

  // The map, its key, its drawing and its historical maps.
  listenForTileErrors();
  setOnce({ mapApi: createMap($('map'), { state, onPlaceClick: (id) => selectPlace(id), onStyleError: styleFailed, onSourceError: (id, why) => { if (localSources.has(id)) localFailed(why); }, onNoMap: mapMissing }) });
  // No map could be made (a window without WebGL): said in the panel, and all that follows goes on with a map that
  // is not there (map.js, noMap), so that the engine below starts and the dataset, its places and the save work.
  if (mapApi.none) mapMissing(mapApi.none);
  renderKey();
  mapApi.onDraw({
    finish: onFinish,
    // A drawing deleted with the Edit tool (its Delete key) is removed from the drafts too. Clearing
    // the tool to show another place's drawings also deletes, so only the user's own deletions count.
    change: (ids, type, ctx) => {
      if (type !== 'delete' || ctx?.origin === 'api' || showing) return;
      const gone = new Set(ids.map(String));
      if (chora.drafts.some((d) => gone.has(d.id))) { chora.drafts = chora.drafts.filter((d) => !gone.has(d.id)); keepDrafts(); if (chora.view) renderCard(); }
    },
  });
  initMaps();
  updateTraceButtons();
  chora.exporter = createExport($('export'), $('export-preview'), {
    mapApi, state, request, layers, dataset: () => dataset, overview: () => overview, files: () => files, saveFile, host, askContributor: contributorFor,
  });
  setOnce({ adopt: createAdopt({ root: $('adopt'), mapApi, state, addAdoption, armConsult: (c) => { chora.consultArmed = c; state.consultArmed = c ? c.record : null; },
    adopted: (placeId) => chora.drafts.filter((d) => d.kind === 'adoption' && d.placeId === placeId),
    // The workflow's Scope (Issue #33), as Methodos keeps it; none outside a workflow.
    scope: () => { const s = host.scope?.(); return s ? normaliseScope(s) : null; },
    lookup: host.lookup, onRefused: host.onRefused }) });
  // A click on the map while tracing is the trace's (Shift-click carries a line on). Made in the moment after
  // the first press of a trace tool, before ink.js has arrived, it waits for it: the first click of a user
  // who presses "Trace line" and clicks the river is not lost on a slow connection.
  mapApi.map.on('click', async (e) => {
    if (!traceWanted) return;
    const lngLat = e.lngLat, point = [e.point.x, e.point.y], shift = !!e.originalEvent?.shiftKey;
    let tools = inkTools;
    if (!tools) try { tools = await loadInk(); } catch { return; }   // said by setTraceMode, which failed the same way
    if (traceWanted && tools.mode) tools.click(lngLat, point, shift);
  });
  // A permission changed, here or in another tab: the basemap shown, and the historical maps, answer it.
  permissions.onChange(basemapPermissionChanged);
  permissions.onChange(permissionsChanged);
  // The map and the drawing tool, for automated tests; nothing else reads them.
  window.__chora_map = mapApi.map;
  Object.defineProperty(window, '__chora_draw', { get: () => mapApi.draw, configurable: true });
  // The proof that the page's policy is enforced (state.canary; the page's Permissions panel runs it):
  // until it has come, no other site is asked; unless it holds, none ever is.
  state.canary = 'pending';
  permissions.enforced().then((ok) => {
    Object.assign(state, { canary: ok ? 'enforced' : 'not-enforced', canaryWhy: permissions.canaryState()?.why || null });
    // Not enforced: a basemap chosen from another site is not used (current() never offers it, as it is
    // in no policy), and Chora says why rather than offering a reload that would change nothing.
    const w = basemaps.wanted();
    if (!ok && w && !w.local) { unprotected(w); $('basemaps').open = true; renderBasemaps(); }
  });
  // The page's policy is written at load, so a permission allowed is in it from the next one: before
  // the page reloads for it, what Chora shows is kept (the page's files, the place, the view), and taken
  // back after, when the page comes back to #chora. Hidden, it keeps nothing, and says it would lose nothing.
  permissions.onBeforeReload(async () => {
    if (!shown) return;
    state.phase = 'reloading';
    await draftsWritten();
    await ov.keptWritten();
    const m = mapApi.map;
    // And the historical map pasted waiting on the permissions (it is added after the reload), whether maps
    // kept wait too (they are looked at again after every load), and what is typed in its box.
    await keepForReload({ files: host.files?.() || [], placeId: state.placeId, camera: { center: m.getCenter().toArray(), zoom: m.getZoom(), bearing: m.getBearing(), pitch: m.getPitch() },
      maps: { ...ov.reloadHandOver(mapNeed), typed: $('map-input').value || '' } });
  });
  // What the reload keeps not: a line or area still being drawn (finished drawings are kept), an
  // address in the paste box not yet added, a save running. Each is said in the panel first, with Cancel.
  const whileShown = (loses) => () => (shown ? loses() : null);
  permissions.onBeforeReload(() => {}, { loses: whileShown(() => {
    try { return mapApi.draw?.getSnapshot().some((f) => f.properties?.currentlyDrawing) ? RELOAD_LOSES.drawing : null; } catch { return null; }
  }) });
  permissions.onBeforeReload(() => {}, { loses: whileShown(() => ($('paste')?.value.trim() ? RELOAD_LOSES.pasted : null)) });
  permissions.onBeforeReload(() => {}, { loses: () => (state.phase === 'saving' ? RELOAD_LOSES.saving : null) });
  // A shape proposed from a map's ink and not yet accepted (RELOAD_LOSES.tracing, R2).
  permissions.onBeforeReload(() => {}, { loses: whileShown(() => (inkTools?.proposal ? RELOAD_LOSES.tracing : null)) });
  // The gazetteer's answers on screen, not yet adopted (an adoption made is kept with the drawings).
  permissions.onBeforeReload(() => {}, { loses: whileShown(() => adopt.loses()) });
  // Who was remembered, checked again (contributor.load): what is kept is written back as checked, so that an ORCID
  // that is not one, however it got into this browser's storage, is neither shown, saved nor listed in the panel.
  try { const c = contributors.load(); if (c) contributors.remember(c); else if (localStorage.getItem('chora-contributor') !== null) contributors.forget(); } catch { /* storage refused: nothing kept */ }
  useBasemap(currentNow());
  started = startWorker().then(async () => {
    // Back from a reload for a permission: the page's dataset, the place and the view as they were. What
    // the page chose as it started (a workflow taken up chooses its step's file) is shown; when it chose
    // none, the files kept are chosen in step 1 again.
    const resumed = await takeResume();
    if (resumed) {
      await host.settled?.();
      const given = host.files?.() || [];
      const list = given.length ? given : resumed.files || [];
      if (list.length) {
        await open(list);
        if (!given.length) host.choose?.(list);
        if (resumed.placeId && dataset) await selectPlace(resumed.placeId);
      }
      if (resumed.camera) mapApi.map.jumpTo(resumed.camera);
      state.resumed = { files: list.map((f) => f.name), placeId: resumed.placeId || null, maps: resumed.maps || null };
      if (resumed.maps?.typed) $('map-input').value = resumed.maps.typed;
      await inTurn(() => readmitKept());
      // The map pasted that was waiting on the permissions just allowed (the maps kept are back already).
      const pending = resumed.maps?.pending;
      if (pending) await addMap(pending);
      return;
    }
    // The user keeps no working data between visits: the drawings not saved and the file last written
    // go now. (The dataset's working copy, in Chora's SQLite pool, is cleared at every start anyway.)
    if (!permissions.keepWorkingData()) {
      await forgetAllDrafts();
      // The historical maps shown last time (chora-overlays/) are working data too, as the panel says.
      for (const d of ['chora-outputs', SAVED]) try { await (await navigator.storage.getDirectory()).removeEntry(d, { recursive: true }); } catch { /* none kept */ }
      await ov.forgetKept();
      // And the tracings' settings and the datasets made from maps (traced.js).
      traced.forgetTracing(); chora.tracings = traced.loadTracing();
      state.workingCleared = true;
    }
    inTurn(() => readmitKept());
    // The dataset chosen in the page's step 1, if there is one, shown at once; at a workflow's step "trace" with
    // none, the dataset made from the map last traced.
    const given = host.files?.() || [];
    if (given.length && !files.length) await open(given);
    else await resumeSeed();
    renderTrace();
  }).catch((e) => (e.kind === 'pool-busy' ? inAnotherTab() : fail(e.message)));
  return {
    state,
    chosen,
    // Whether Chora, shown, has these files open: a reload for a permission brings them back (the page's own
    // reload hook says nothing of them then). Not while it is starting, or its engine is in another tab.
    holds: (list) => shown && !!dataset && state.phase !== 'in-another-tab' && isOpen([...(list || [])]),
    // Shown again: the map is fitted to its room, which it could not measure while hidden, and the files
    // chosen in step 1 meanwhile are opened.
    show() {
      shown = true; mapApi.map.resize(); lookOnly(); layers?.pause(false); chosen(host.files?.() || []);
      // At a workflow's step "trace" with nothing chosen: the dataset made from the map last traced (resumeSeed).
      started?.then(() => { if (!(host.files?.() || []).length) resumeSeed(); renderTrace(); });
    },
    // Hidden: a drawing or a trace under way is stopped, so that nothing waits on a map not seen.
    hide() {
      shown = false;
      // The historical maps are not drawn into the map while it is hidden (overlays.js pause): drawn at no size, their renderer throws.
      layers?.pause(true);
      if (traceWanted) setTraceMode(null);
      closeNaming();
      mapApi.setMode('static');
      for (const x of $('draw-tools').querySelectorAll('button')) x.setAttribute('aria-pressed', 'false');
    },
  };
}
