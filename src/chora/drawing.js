// The drawings: made, shown, changed, removed, and kept in this browser until they are saved (drafts.js); and the drawing tools.
import { wrapLongitudes, checkGeoJSON, DrawError } from '../engine/chora/draw.js';
import * as basemaps from './basemaps.js';
import { saveDrafts } from './drafts.js';
import { mapApi, chora, state, adopt, $ } from './shared.js';
import { fp } from './dataset.js';
import { KIND, renderCard } from './place-card.js';
import { traceDraft } from './citing.js';
import { setTraceMode, traceWanted, traceReady, inkTools } from './ink-tools.js';
import { renderTrace, newFeatureDraft } from './tracing.js';
import { attachOrOpen, naming, closeNaming, renderTraced } from './naming.js';
import { showSaving } from './saving.js';
import { layers } from './maps-panel.js';

// ---- Drawing -------------------------------------------------------------------------------------
export let showing = false;   // true while the drawings shown are being replaced
export function onFinish(id, ctx) {
  const f = mapApi.draw?.getSnapshotFeature(id);
  if (!f) return;
  const existing = chora.drafts.find((d) => d.id === String(id));
  if (!existing && ctx?.action && ctx.action !== 'draw') return;
  // A drawing with no place chosen is let go, unless a map is being traced into a new dataset: it is a new place, named next.
  const feature = !existing && !state.placeId && !!chora.traceKey;
  if (!existing && !state.placeId && !feature) { mapApi.draw.removeFeatures([id]); return; }
  // Drawn on a copy of the world, east or west of it, its longitudes run past 180: it is brought back
  // onto the world, whole, and checked as the save will check it. One across the antimeridian cannot
  // be a PLATO geometry as drawn; it is not kept (or, moved there, goes back), and the card says why.
  const geojson = wrapLongitudes(f.geometry);
  try { checkGeoJSON(geojson); } catch (e) {
    if (!(e instanceof DrawError)) throw e;
    chora.drawError = state.drawError = `${KIND[f.geometry.type] || 'A drawing'} ${existing ? 'moved' : 'drawn'} for ${existing?.placeLabel || chora.view?.label || (feature ? 'a new place' : 'this place')} was not kept. ${e.message}`;
    setTimeout(() => { try { if (existing) mapApi.draw?.updateFeatureGeometry(id, existing.geojson); else mapApi.draw?.removeFeatures([id]); } catch {} });
    if (chora.view) renderCard();
    if (feature || existing?.kind === 'feature') renderTrace();
    return;
  }
  if (geojson !== f.geometry) setTimeout(() => { try { mapApi.draw?.updateFeatureGeometry(id, geojson); } catch {} });
  chora.drawError = state.drawError = null;
  if (existing) {   // moved or reshaped: a traced drawing is traced again from its map, or no longer cites it
    existing.geojson = geojson; keepDrafts();
    if (existing.trace) traceDraft(existing, { only: existing.trace.key, reshaped: true });
    return;
  }
  const d = feature ? newFeatureDraft(id, geojson) : newDraft(id, geojson);
  if (layers?.entries.length) traceDraft(d);
  if (feature) attachOrOpen(d.id);
}
/** A drawing made now (by hand, or accepted from a trace), for the place chosen: kept, and listed. */
export function newDraft(id, geojson, extra = {}) {
  // The basemap drawn on goes into the published notes: a built-in one by name, a pasted one not (its site may be private).
  const d = { id: String(id), placeId: state.placeId, placeLabel: chora.view?.label || '', geojson, role: '', precision: '',
    basemap: basemaps.drawnOn(basemaps.byId(state.basemap)), zoom: mapApi.zoom(), drawnAt: new Date().toISOString(), ...extra };
  // A record consulted and not copied (adopt-ui.js "Draw it yourself"): the next drawing of its place cites it.
  if (chora.consultArmed && chora.consultArmed.placeId === d.placeId) { const { placeId, ...c } = chora.consultArmed; d.consulted = c; chora.consultArmed = null; state.consultArmed = null; }
  chora.drafts.push(d);
  keepDrafts();
  renderCard();
  return d;
}

// Adoptions are not drawings: they are not given to the drawing tool (adopt-ui.js shows them).
export function showDrafts(list) {
  showing = true;
  const t0 = performance.now();
  try { mapApi.showDrafts(list.filter((d) => d.kind !== 'adoption')); } finally { showing = false; }
  // How long the drawings took to be given to the drawing tool, and how many: for the measurements of scale (DEVELOPERS.md, Limits).
  state.lastShow = { count: list.length, ms: Math.round(performance.now() - t0) };
}
/** The drawings shown: the place chosen's, and every feature traced into the dataset, all at once. */
export const visibleDrafts = () => chora.drafts.filter((d) => d.kind !== 'adoption' && (d.kind === 'feature' || (state.placeId && d.placeId === state.placeId)));
/** An adoption, kept with the drawings until saved (one draft: its attestations go, and are removed, together). */
export function addAdoption(d) { chora.drafts.push(d); keepDrafts(); renderCard(); }
export function removeDraft(id) {
  const wasAdoption = chora.drafts.some((d) => d.id === id && d.kind === 'adoption');
  const was = chora.drafts.find((d) => d.id === id);
  chora.drafts = chora.drafts.filter((d) => d.id !== id);
  if (!wasAdoption) try { mapApi.draw?.removeFeatures([id]); } catch {}
  // A place traced goes with its first drawing: what was added to it goes too.
  if (was?.kind === 'feature' && was.placeId && !was.part) for (const p of chora.drafts.filter((d) => d.kind === 'feature' && d.part && d.placeId === was.placeId)) { chora.drafts = chora.drafts.filter((d) => d !== p); try { mapApi.draw?.removeFeatures([p.id]); } catch {} }
  if (naming?.draftId === id) closeNaming();
  keepDrafts();
  if (chora.view) renderCard();
  if (was?.kind === 'feature') { renderTraced(); renderTrace(); }
  if (wasAdoption) adopt.showAdopted();
}
export function keepDrafts() {
  // The file last written holds the drawings as they were: once they change, it is not offered.
  if (chora.offered) {
    chora.offered.remove(); chora.offered = null;
    $('save-result').insertAdjacentHTML('beforeend', '<p class="warn">The drawings have changed since that file was written, so it is no longer offered: save again to have them all.</p>');
  }
  state.pendingCount = chora.drafts.length;
  // Written in turn, asynchronously (drafts.js): draftWrites counts those not yet on disk, for tests to wait on.
  if (fp) {
    state.draftWrites = (state.draftWrites || 0) + 1;
    const t0 = performance.now(), count = chora.drafts.length;
    // How long the write of every drawing kept took, queue and all, and of how many (DEVELOPERS.md, Limits).
    saveDrafts(fp, chora.drafts).finally(() => { state.draftWrites--; state.lastDraftWrite = { count, ms: Math.round(performance.now() - t0) }; });
  }
  showSaving();
}
export function drawToolsClicked(e) {
  // A Trace button not yet usable says why in its tooltip (aria-disabled, not disabled, so that it can be focused and its tooltip read).
  const t = e.target.closest('button[data-trace]');
  if (t) { if (t.getAttribute('aria-disabled') !== 'true') setTraceMode(t.getAttribute('aria-pressed') === 'true' ? null : t.dataset.trace); return; }
  const b = e.target.closest('button[data-mode]');
  if (!b) return;
  if (traceWanted) setTraceMode(null);
  mapApi.setMode(b.dataset.mode);
  for (const x of $('draw-tools').querySelectorAll('button')) x.setAttribute('aria-pressed', String(x === b && b.dataset.mode !== 'static'));
  // Snapping to the ink is offered while drawing a line or an area by hand over a historical map.
  $('snap-ink-label').hidden = !['linestring', 'polygon'].includes(b.dataset.mode) || !traceReady();
  // Snapping is not built again while it is not offered (ink.js): back to drawing with it on, it is built for this view.
  if (!$('snap-ink-label').hidden && $('snap-ink').checked && inkTools) inkTools.setSnap(true);
}
