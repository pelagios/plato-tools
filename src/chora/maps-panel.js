// The panel of the historical maps: adding, showing and removing them, and the permissions they wait on (overlays.js has the maps).
import { CHORA_TRACE } from '../engine/words.js';
import { esc } from './card.js';
import * as permissions from '../lib/permissions.js';
import { REFUSED as PERMISSION_REFUSED, NEEDS } from '../lib/permission-words.js';
import * as ov from './overlays.js';
import * as remote from './remote.js';
import * as georef from '../engine/georef/index.js';
import { mapApi, state, $, chora } from './shared.js';
import { updateTraceButtons } from './ink-tools.js';
import { traceEditing, renderTrace, intoOpen, beginSettings } from './tracing.js';

// ---- Historical maps -----------------------------------------------------------------------------
// A georeferenced map over the basemap (src/chora/overlays.js has how it gets there; src/chora/
// remote.js how each document is fetched). Each permission a map needs (iiif:<site> for its servers,
// allmaps:allmaps for Allmaps) is named in one "Needs permission" line each, all at once, before
// anything is asked; allowed in the panel, they are in the page's policy from the next load, and the
// map waiting is added after the reload (what was pasted is kept for it). Allmaps is asked only from
// the "Look for a georeference" button. A permission withdrawn takes its maps off the map at once
// (they stay kept, and come back once it is allowed again); one set to Never is done without, and
// nothing is said of it, but for a map just pasted, where the status line says why it is not shown.
const deps = { fetchJson: (u) => remote.fetchJson(u), allowed: (c, s) => permissions.allowed(c, s), state: (c, s) => permissions.state(c, s) };
export let mapNeed = null;    // {subjects, pending, maps, pasted, kept}: the permissions the map pasted and the maps kept wait on (overlays.js withNeed)
let mapOffer = null;   // {services, manifestUrl, title, text, notFound}: a map with no georeference given
let mapChoice = null;  // {choices, chosen, parsed, manifestUrl}: a georeference of several maps, one to choose
let mapStatus = '';    // what the page says of the last map added, in words (a warn: prefix is a problem)
let mapLink = null;    // an address the user may open in a new tab (one that forwards elsewhere)
export let layers = null;     // the maps' layer on the map (overlays.js createLayerManager), once the map exists
// One map at a time: what is pasted, the maps kept, and a change of permission are each done in turn.
let mapsChain = Promise.resolve();
export const inTurn = (fn) => (mapsChain = mapsChain.then(fn, fn).catch((e) => console.warn('Historical maps:', e)));
export const addMap = (pending) => inTurn(() => addMapNow(pending));
export function initMaps() {
  layers = ov.createLayerManager(mapApi.map, { onEvent: overlayEvent });
  mapApi.onStyleLoad(() => { layers.attach().then(syncOverlays, (e) => console.warn('Historical maps:', e)); });
  // For automated tests; nothing else reads it.
  window.__chora_overlays = { manager: layers, georef, get layer() { return layers.layer; } };
  renderMaps();
}
const editorShown = () => ov.editorLinkShown(permissions.state('allmaps', 'allmaps'));
const setStatus = (text, link = null) => { mapStatus = text; mapLink = link; state.mapError = text.startsWith('warn:') ? text.slice(5) : null; };

/** A step needs permissions: a line for each not yet allowed, or, if one is set to Never, why the map is not shown. */
function needFor(e, pending, { quiet = false } = {}) {
  const never = e.subjects.filter(([c, s]) => permissions.state(c, s) === 'never');
  // The map pasted and the maps kept wait apart, together: each replaces its own part only.
  const part = pending.readmit ? 'kept' : 'pasted';
  if (never.length) {
    mapNeed = ov.withNeed(mapNeed, { [part]: null });
    // Never: the feature does without. Only a map just asked for is told why (a map kept says nothing).
    setStatus(quiet ? '' : `warn:${never.map(([c, s]) => PERMISSION_REFUSED.never(permissions.nameOf(c, s))).join(' ')}`);
  } else {
    mapNeed = ov.withNeed(mapNeed, { [part]: part === 'kept' ? { subjects: e.subjects, maps: e.maps || 1 } : { subjects: e.subjects, pending, maps: e.maps || 1 } });
    // The maps kept (quiet) leave what is said of the last map pasted as it is.
    if (!quiet) setStatus('');
  }
  renderMaps();
}
/**
 * Add a map from what was pasted (pending: {text, lookup}), kept (pending: {kept}), or chosen from a
 * georeference of several (pending: {parsed, manifestUrl}); pending {readmit} is the maps kept, all.
 * With `collect`, the permissions a kept map needs are returned (NeedPermission), not shown.
 */
async function addMapNow(pending, { collect = false } = {}) {
  if (pending.readmit) return readmitKept();
  if (!collect) { mapNeed = ov.withNeed(mapNeed, { pasted: null }); mapChoice = null; setStatus('Reading…'); renderMaps(); }
  // Where the page's policy was not shown to be enforced, no map is shown: its tiles could go anywhere.
  if (!(await permissions.enforced())) { setStatus(`warn:${ov.REFUSED}`); renderMaps(); return null; }
  try {
    // The picker's one step (overlays.js pickMap): the offer it makes is shown as soon as it is known.
    const got = await ov.pickMap(pending, deps, { onOffer: (o) => { mapOffer = o; } });
    if (got.kind === 'gone') return null;
    if (got.kind === 'offer') { mapOffer = got.offer; setStatus(''); renderMaps(); return null; }
    mapOffer = null;
    await showMap(got.admitted, got.keptEntry);
  } catch (e) {
    if (e instanceof ov.NeedPermission) { if (collect) return e; needFor(e, pending); return null; }
    // A map kept that cannot be shown now (its server down, say) is left for the next load; what is said
    // of the map last pasted stays (this runs on every change of permission).
    if (collect) { console.warn('Chora: a map kept could not be shown', e); state.keptError = e.message; return null; }
    if (e instanceof ov.NeedChoice) {
      // Several georeferences of the map: the user chooses, the most recently changed offered first.
      mapChoice = { choices: e.choices, chosen: e.defaultIndex, manifestUrl: e.manifestUrl ?? mapOffer?.manifestUrl ?? null,
        parsed: { kind: 'annotation', annotation: e.annotation, fetchedAt: e.fetchedAt, url: e.url, manifest: e.manifest } };
      mapOffer = null; setStatus(''); renderMaps();
      return null;
    }
    // An address that forwards elsewhere: c2's words, and the address to open in a new tab.
    if (e instanceof remote.RemoteError && e.kind === 'moved') setStatus(`warn:${e.message}`, e.url);
    else setStatus(`warn:${e.message}`);
    renderMaps();
  }
  return null;
}
async function showMap(a, keptEntry = null) {
  const key = await ov.keyOf(a.g);
  if (layers.entries.some((e) => e.key === key)) { if (!keptEntry) { setStatus(`${a.title} is shown already.`); renderMaps(); } return; }
  const e = { ...a, key, opacity: keptEntry?.opacity ?? 1, visible: keptEntry?.visible ?? true, added: keptEntry?.added || new Date().toISOString() };
  await layers.add(e);
  if (e.error) { layers.remove(key); throw new Error(e.error); }
  // service: the image as its tiles are asked for (over https, no trailing slash), to know its tiles' errors by.
  state.overlays.push({ key, mapId: e.mapId, origin: a.subject[1], permission: `${a.subject[0]}:${a.subject[1]}`, service: remote.infoUrl(a.g.imageServiceId).replace(/\/info\.json$/, ''),
    annotationId: a.g.annotationId, title: a.title, transformation: ov.allmapsTransformationName(a.g), opacity: e.opacity, visible: e.visible, tilesLoaded: 0, tileErrors: 0, firstTile: false });
  ov.keep({ key, item: a.item, manifest: a.manifest, manifestUrl: a.manifestUrl, fetchedAt: a.fetchedAt, opacity: e.opacity, visible: e.visible, added: e.added }).catch((err) => console.warn('Chora: the map could not be kept', err));
  setStatus(keptEntry ? '' : `${a.title} is on the map.`);
  if (!keptEntry) fitMap(key);
  renderMaps();
}
/** The renderer's ids change when the maps are put into a new layer (a new basemap): kept up to date. */
function syncOverlays() {
  for (const o of state.overlays) { const e = layers.entries.find((x) => x.key === o.key); if (e) o.mapId = e.mapId; }
}
function fitMap(key) {
  const b = layers.bounds(key);
  if (b) mapApi.map.fitBounds(b, { padding: 32, duration: matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 700 });
}
function overlayEvent(type, e) {
  (state.overlayEvents ||= {})[type] = (state.overlayEvents[type] || 0) + 1;
  const ids = e?.mapIds || (e?.mapId ? [e.mapId] : []);
  for (const o of state.overlays) {
    if (ids.length && !ids.includes(o.mapId)) continue;
    // A map has drawn once a tile of it has loaded. The renderer's firstmaptileloaded comes only when the
    // first tile it asked for loads (render 1.0.0-beta.84, TileCache.tileFetched): when that one is refused
    // and others load, it never comes; so any tile loaded counts.
    if (type === 'maptileloaded') { o.tilesLoaded++; if (!o.firstTile) { o.firstTile = true; updateTraceButtons(); } }
    else if (type === 'firstmaptileloaded') { o.firstTile = true; updateTraceButtons(); }
    else if (type === 'allrequestedtilesloaded') o.allLoaded = (o.allLoaded || 0) + 1;
    else if (type === 'tilefetcherror' || type === 'imageinfofetcherror') { o.tileErrors++; renderMapsSoon(); updateTraceButtons(); }
  }
}
// A tile the renderer's worker could not fetch (refused by the page's policy, say, when its server
// sent the request elsewhere) is reported by the renderer only to the console, as a ResourceFetchError
// naming the tile's address (@allmaps/render 1.0.0-beta.84, CacheableWorkerImageDataTile: no event is
// dispatched). So Chora listens there, from when it is mounted, for the tiles of its own maps only, and says so in plain words.
export function listenForTileErrors() {
  const toConsole = console.error.bind(console);
  console.error = (...args) => {
    try {
      for (const a of args) {
        const m = a && a.name === 'ResourceFetchError' && /(https?:\/\/\S+)/.exec(String(a.message));
        const tile = m && m[1].replace(/[)(.,]+$/, '');
        const o = tile && state.overlays.find((x) => tile.startsWith(`${x.service}/`));
        if (o) { o.tileErrors++; renderMapsSoon(); updateTraceButtons(); }
      }
    } catch {}
    toConsole(...args);
  };
}
let rendering = null;
const renderMapsSoon = () => { rendering ??= setTimeout(() => { rendering = null; renderMaps(); }, 250); };

export function renderMaps() {
  const shown = new Map(layers.entries.map((e) => [e.key, e]));
  if (!traceEditing) renderTrace();
  // The lines asking for permission, one for each not yet allowed (or allowed since the page loaded).
  const needBox = $('map-needs');
  needBox.replaceChildren();
  state.mapNeeds = mapNeed ? mapNeed.subjects.map(([c, s]) => `${c}:${s}`) : [];
  state.mapPasted = !!mapNeed?.pasted;
  for (const [c, s] of mapNeed?.subjects || []) {
    if (permissions.allowed(c, s)) continue;
    const p = document.createElement('p');
    needBox.appendChild(p);
    permissions.needs(p, c, s);
  }
  // What the picker says of the last map asked for (overlays.js pickerStatus): the choice, the offer, the status line.
  $('map-status').innerHTML = ov.pickerStatus({ choice: mapChoice, offer: mapOffer, status: mapStatus, link: mapLink, editor: editorShown(), prefix: 'chora' });
  $('overlay-list').innerHTML = state.overlays.map((o) => {
    const e = shown.get(o.key); if (!e) return '';
    const a = e.attribution || {};
    const licence = a.licence ? `<a href="${esc(a.licence)}" target="_blank" rel="noopener noreferrer">${esc(a.licenceLabel || a.licence)}</a>` : '';
    return `<li data-overlay="${esc(o.key)}"><p class="overlay-title">${esc(o.title)}</p>
      <p class="muted">Image from <code>${esc(o.origin)}</code> <button type="button" class="link" data-permissions="${esc(o.permission)}">${esc(NEEDS.open)}</button></p>
      ${a.credit ? `<p class="muted">${esc(a.credit)}</p>` : ''}
      ${licence ? `<p class="muted">Licence: ${licence}</p>` : ''}
      ${a.nonCommercial ? `<p class="note">${esc(ov.nonCommercialLine(a))} ${licence}</p>` : ''}
      ${(e.notes || []).map((x) => `<p class="muted">${esc(x)}</p>`).join('')}
      ${o.tileErrors ? `<p class="warn">Some parts of the map's image could not be loaded from ${esc(o.origin)}.</p>` : ''}
      <p class="overlay-controls"><label>Opacity <input type="range" min="0" max="100" step="5" value="${Math.round(o.opacity * 100)}" data-opacity></label>
      <label><input type="checkbox" data-show${o.visible ? ' checked' : ''}> Show</label>
      <button type="button" data-fit>Fit</button> <button type="button" data-remove-map>Remove</button></p>
      ${chora.traceKey === o.key ? `<p class="note" data-tracing>${esc(CHORA_TRACE.tracingThis)}</p>` : `<p><button type="button" data-trace-new>${esc(intoOpen(o.key) ? CHORA_TRACE.intoOpen : CHORA_TRACE.button)}</button></p>`}
      ${editorShown() ? `<p><a href="${esc(ov.editorUrl(e.manifestUrl, e.g.imageServiceId))}" target="_blank" rel="noopener noreferrer" data-editor>${esc(ov.EDITOR_LINK_TEXT)}</a></p>` : ''}</li>`;
  }).join('');
}
export const mapPasted = (e) => { e.preventDefault(); mapOffer = null; mapChoice = null; addMap({ text: $('map-input').value }); };
export function mapStatusClicked(e) {
  if (e.target.id === 'chora-map-choose' && mapChoice) {
    const picked = $('map-status').querySelector('input[name="georef-choice"]:checked');
    const { parsed, manifestUrl, chosen } = mapChoice; mapChoice = null;
    addMap({ parsed: { ...parsed, index: picked ? Number(picked.value) : chosen }, manifestUrl });
  } else if (e.target.id === 'chora-map-choose-no') { mapChoice = null; setStatus(''); renderMaps(); }
  else if (e.target.id === 'chora-map-lookup' && mapOffer) addMap({ text: mapOffer.text, lookup: true });
}
export function overlayInput(e) {
  const li = e.target.closest('[data-overlay]'); if (!li) return;
  const o = state.overlays.find((x) => x.key === li.dataset.overlay);
  if (e.target.matches('[data-opacity]')) { o.opacity = Number(e.target.value) / 100; layers.set(o.key, { opacity: o.opacity }); keepOverlay(o); }
}
export function overlayChanged(e) {
  const li = e.target.closest('[data-overlay]'); if (!li) return;
  const o = state.overlays.find((x) => x.key === li.dataset.overlay);
  if (e.target.matches('[data-show]')) { o.visible = e.target.checked; layers.set(o.key, { visible: o.visible }); keepOverlay(o); updateTraceButtons(); }
}
export function overlayClicked(e) {
  const li = e.target.closest('[data-overlay]'); if (!li) return;
  const key = li.dataset.overlay;
  if (e.target.matches('[data-permissions]')) permissions.open({ focus: e.target.dataset.permissions });
  if (e.target.matches('[data-fit]')) fitMap(key);
  if (e.target.matches('[data-trace-new]')) beginSettings(key);
  if (e.target.matches('[data-remove-map]')) {
    layers.remove(key);
    ov.letGo(key).then(() => { state.overlays = state.overlays.filter((x) => x.key !== key); renderMaps(); updateTraceButtons(); });
  }
}
// Noted at once and written in turn (overlays.js keepShown), so that a reload straight after the tick finds it.
function keepOverlay(o) { ov.keepShown(o.key, o).catch((err) => console.warn('Chora: the map could not be kept', err)); }
/**
 * The maps kept from last time (and any withdrawn and allowed again), admitted afresh: those whose
 * permissions may be asked now are shown; the permissions the others need are asked for together, so
 * one reload brings them all back. A map that needs a permission set to Never is done without, silently.
 */
export async function readmitKept() {
  if (mapApi.none) return;   // no map to show them on (no WebGL): they stay kept
  const shownKeys = new Set(layers.entries.map((e) => e.key));
  const subjects = []; let maps = 0;
  for (const k of await ov.kept()) {
    if (shownKeys.has(k.key)) continue;
    const need = await addMapNow({ kept: k.key }, { collect: true });
    if (!need) continue;
    if (need.subjects.some(([c, s]) => permissions.state(c, s) === 'never')) continue;
    maps++;
    for (const sj of need.subjects) if (!subjects.some((x) => x[0] === sj[0] && x[1] === sj[1])) subjects.push(sj);
  }
  if (subjects.length) needFor({ subjects, maps }, { readmit: true }, { quiet: true });
  else if (mapNeed?.kept) { mapNeed = ov.withNeed(mapNeed, { kept: null }); renderMaps(); }
}
/**
 * A permission changed, here or in another tab: a map whose permission is no longer allowed is taken
 * off the map at once (it stays kept, to come back once allowed again); a map waiting on permissions
 * that may all be asked now is added; and the maps kept are looked at again.
 */
export function permissionsChanged() {
  if (!layers) return;
  const gone = state.overlays.filter((o) => { const [c, sj] = o.permission.split(/:(.*)/s); return !permissions.allowed(c, sj); });
  for (const o of gone) layers.remove(o.key);
  if (gone.length) { state.overlays = state.overlays.filter((o) => !gone.includes(o)); state.withdrawn = (state.withdrawn || 0) + gone.length; updateTraceButtons(); }
  // Withdrawn, not refused: its line is drawn now, before the panel is (the module tells the page first),
  // so that the permission stays in the panel's list, where it was just changed. The maps kept refine it.
  const undecided = gone.map((o) => o.permission.split(/:(.*)/s).slice(0, 2)).filter(([c, sj]) => permissions.state(c, sj) === 'undecided');
  if (undecided.length && !mapNeed?.kept) mapNeed = ov.withNeed(mapNeed, { kept: { subjects: undecided.filter((x, i) => undecided.findIndex((y) => y[1] === x[1]) === i), maps: gone.length } });
  const waiting = mapNeed?.pasted;
  // A map pasted, waiting on a permission now set to Never: its line goes, and the status says why.
  if (ov.waitRefused(waiting, (c, s) => permissions.state(c, s))) { needFor(waiting, waiting.pending); inTurn(() => readmitKept()); }
  else if (waiting && waiting.subjects.every(([c, s]) => permissions.allowed(c, s))) { mapNeed = ov.withNeed(mapNeed, { pasted: null }); addMap(waiting.pending); inTurn(() => readmitKept()); }
  // Otherwise the maps kept are looked at again: what they wait on is joined to the map pasted's, never put in its place.
  else inTurn(() => readmitKept());
  renderMaps();
}
