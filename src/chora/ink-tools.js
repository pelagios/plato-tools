// The tools that trace with assistance, from the page's side: when they are offered, pressed, and their proposals accepted.
import * as tracing from '../engine/chora/trace.js';
import { mapApi, state, $, chora } from './shared.js';
import { renderCard } from './place-card.js';
import { newDraft } from './drawing.js';
import { traceDraft } from './citing.js';
import { newFeatureDraft } from './tracing.js';
import { attachOrOpen } from './naming.js';
import { layers } from './maps-panel.js';

// ---- Tracing with assistance (src/chora/ink.js, loaded when first wanted) ------------------------------
// "Trace area" and "Trace line" propose a shape from a historical map's own pixels; they are offered once
// a map shown has drawn a tile (its image server lets this page read it), and say why not until then.
export let inkTools = null;
let inkLoading = null;
export function loadInk() {
  inkLoading ??= import('./ink.js').then((m) => (inkTools = m.createInk({ mapApi, state, overlayAt, onAccept: acceptTraced, panel: $('ink-panel') })))
    .catch((e) => { inkLoading = null; throw e; });
  return inkLoading;
}
export const traceReady = () => state.overlays.some((o) => o.visible && o.firstTile);
/** The map shown at a place (the topmost whose mask holds it, of those drawn), or null. */
async function overlayAt(lngLat) {
  if (!layers) return null;
  const drawn = layers.ordered().filter((e) => e.visible && state.overlays.find((o) => o.key === e.key)?.firstTile);
  const pick = await tracing.pickOverlay(drawn.map((e) => ({ key: e.key, g: e.g, visible: true })), { type: 'Point', coordinates: [lngLat.lng, lngLat.lat] });
  return pick.chosen ? drawn.find((e) => e.key === pick.chosen.key) || null : null;
}
export function updateTraceButtons() {
  const ready = traceReady();
  const failed = state.overlays.find((o) => o.visible && !o.firstTile && o.tileErrors);
  const why = ready ? null : failed ? `The image of “${failed.title}” could not be read from ${failed.origin}, so it cannot be traced` : 'Show a historical map to trace from it';
  for (const b of $('draw-tools').querySelectorAll('button[data-trace]')) {
    b.setAttribute('aria-disabled', String(!ready));
    b.dataset.tip = why || (b.dataset.trace === 'area' ? 'Click inside an area of the map: its outline is proposed' : 'Click on a line of the map: it is followed both ways and proposed');
  }
  state.traceReady = ready; state.traceWhy = why;
  if (!ready && traceWanted) setTraceMode(null);
  if (!ready) $('snap-ink-label').hidden = true;
}
// The trace tool pressed ('area' | 'line' | null), from the press itself. ink.js, which does the tracing, is
// loaded by the first press, and until it has arrived (a fetch: tens of milliseconds, or more on a slow
// connection) the tool is wanted but not yet able: a click on the map meanwhile waits for it (app.js) rather
// than being lost, and the tool set once it has arrived is the one wanted then, not the one pressed first.
export let traceWanted = null;
export async function setTraceMode(m) {
  traceWanted = m;
  for (const x of $('draw-tools').querySelectorAll('button')) x.setAttribute('aria-pressed', String(!!m && x.dataset.trace === m));
  $('snap-ink-label').hidden = true;
  mapApi.setMode('static');
  mapApi.setTracing(!!m);
  if (!m && !inkTools) return;
  try { const tools = await loadInk(); tools.setMode(traceWanted); } catch (e) { chora.drawError = state.drawError = `Tracing could not start (${e.message}).`; if (chora.view) renderCard(); }
}
export const snapChanged = async (e) => { try { (await loadInk()).setSnap(e.target.checked); } catch {} };
/**
 * A proposal accepted: an ordinary drawing, cited from the map it was traced from, its round trip checked.
 * Returns null when it is a drawing now, else why not in words (the proposal is then kept).
 */
function acceptTraced({ geometry, key, assisted, note }) {
  // With no place chosen, while a map is traced into a new dataset, the shape is a new place, named next (decision 2).
  const feature = !state.placeId && !!chora.traceKey;
  if (!state.placeId && !feature) return 'Choose a place first (a drawing is added to the place chosen), then press Enter again: the proposal is kept until then.';
  const [res] = mapApi.draw.addFeatures([{ type: 'Feature', geometry, properties: { mode: geometry.type === 'Polygon' ? 'polygon' : 'linestring' } }]);
  if (!res?.valid) { chora.drawError = state.drawError = `The shape could not be made a drawing (${res?.reason || 'refused'}).`; if (chora.view) renderCard(); return chora.drawError; }
  // What accepting did to it (its holes left out) is kept apart from what tracing says, so neither replaces the other.
  const extra = { assistedPending: assisted, ...(note ? { acceptNote: note, traceNote: note } : {}) };
  const d = feature ? newFeatureDraft(res.id, geometry, extra) : newDraft(res.id, geometry, extra);
  traceDraft(d, { only: key });
  if (feature) attachOrOpen(d.id);
  return null;
}
