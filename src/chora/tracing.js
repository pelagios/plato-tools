// Tracing a historical map into a dataset: its panel, the map's settings, and the dataset made from the map.
import { CHORA_TRACE } from '../engine/words.js';
import { esc } from './card.js';
import * as basemaps from './basemaps.js';
import { loadDrafts, fingerprint } from './drafts.js';
import * as tracing from '../engine/chora/trace.js';
// Tracing a historical map into a new dataset: the settings kept for each map, its seed, the forms, the new places a save adds.
import * as traced from './traced.js';
import { chora, host, state, mapApi, root, $ } from './shared.js';
import { dataset, fp, open, files } from './dataset.js';
import { keepDrafts } from './drawing.js';
import { renderTraced, naming, newPlace, closeNaming } from './naming.js';
import { layers, renderMaps } from './maps-panel.js';

// ---- Tracing a historical map into a new dataset (src/chora/traced.js) --------------------------------------
// Stephen's decisions of 14 October 2026. A map shown is traced into a dataset of its own: its settings are
// asked once (the base address, needed; the dataset's title; the map's date, from its navDate; the language of
// its names; what a point, a line and an area mark, and how well), the dataset is made from the map (its seed)
// and opened, and from then on a drawing made with no place chosen is a new place: named in the form over the
// map (the name as written, the label, its kind, its language), Enter, and the next. Every feature traced is
// shown at once, and listed a page at a time. A save adds them as new places (save.js newPlaces), one
// attestation each. Outside a workflow the same; in one at its step "trace", its save does the step.
export let traceEditing = null;   // the map whose settings form is open
export const keepTracings = () => traced.saveTracing(chora.tracings);
/** A map's settings, by its key, or null. */
export const settingsOf = (key) => (key ? chora.tracings.maps[key] || null : null);
/** The map entry shown for a key (overlays' layer manager), or null. */
const mapEntry = (key) => layers?.entries.find((e) => e.key === key) || null;
/** Whether the dataset open is the one made from a map, not yet saved. */
const isSeedOpen = () => !!chora.traceKey && !!chora.tracings.seeds[chora.traceKey];
/** Whether the map `key`, its settings given, is traced into the dataset open (not one made from it): as traceSubmitted decides. */
export const intoOpen = (key) => !!dataset && !isSeedOpen() && !chora.tracings.seeds[key] && chora.traceKey !== key;
/** The base address of the dataset open (its uriSpace), or null: the only one a place traced into it is given its address under. */
export const openBase = () => traced.datasetBase(dataset?.header);
/** The workflow's step at hand, when it is one done in Chora (host.step: Methodos's), else null. */
export const workflowStep = () => { try { return host.step?.() || null; } catch { return null; } };
/** A feature traced now, with no place chosen: a new place, named next (decision 2), given the map's defaults (decision 6). */
export function newFeatureDraft(id, geojson, extra = {}) {
  const d = { id: String(id), kind: 'feature', placeId: null, placeLabel: '', names: [], types: [], mapKey: chora.traceKey, geojson, role: '', precision: '',
    ...traced.featureDefaults(settingsOf(chora.traceKey), geojson),
    basemap: basemaps.drawnOn(basemaps.byId(state.basemap)), zoom: mapApi.zoom(), drawnAt: new Date().toISOString(), ...extra };
  chora.drafts.push(d);
  keepDrafts();
  renderTraced(); renderTrace();
  return d;
}

/** The panel "Trace into a new dataset": what to do, the settings form, or the tracing under way. */
export function renderTrace() {
  if (!root) return;
  const body = $('trace-body'), step = workflowStep();
  const shown = layers ? layers.entries : [];
  const lines = [];
  if (step?.op === 'trace') lines.push(`<p class="note" id="chora-trace-step">${esc(CHORA_TRACE.workflowStep)}</p>`);
  state.traceRefused = null;
  if (traceEditing) {
    // Fixed once the dataset traced into exists (the one made from the map, or one opened): its address space and
    // title are its file's, written when it was made; changed here they would not be the file's. Traced into the
    // dataset open, its base is its own uriSpace, never Options' (refused in words when it has none).
    const started = chora.traceKey === traceEditing && !!dataset, into = intoOpen(traceEditing);
    state.traceRefused = into && !openBase() ? CHORA_TRACE.noOpenBase(dataset.header?.title || dataset.input?.name || '') : null;
    if (state.traceRefused) {
      body.innerHTML = lines.join('') + `<p class="warn" id="chora-trace-refused">${esc(state.traceRefused)}</p><p><button type="button" id="chora-tset-cancel">Cancel</button></p>`;
      publishTrace();
      return;
    }
    const was = settingsOf(traceEditing) || traced.defaultSettings(defaultsFor(traceEditing));
    const s = (started || into) && openBase() ? { ...was, base: openBase() } : was;
    body.innerHTML = lines.join('') + traced.settingsForm(s, { started, into, fileTitle: started || into ? dataset.header?.title || null : null,
      identify: step?.op === 'trace' && step.answers?.['will-identify'] === true });
    publishTrace();
    return;
  }
  if (chora.traceKey) {
    const s = settingsOf(chora.traceKey) || {};
    const features = chora.drafts.filter((d) => d.kind === 'feature');
    const named = new Set(features.filter((d) => d.placeId).map((d) => d.placeId)).size, unnamed = features.filter((d) => !d.placeId).length;
    lines.push(`<p id="chora-trace-status">${esc(CHORA_TRACE.tracing(s.mapTitle || 'a historical map', dataset?.header?.title || s.datasetTitle || '', named, unnamed))}</p>`,
      `<p class="muted">${esc(CHORA_TRACE.howTo)}</p>`,
      ...(s.rightsWords ? [`<p class="${/^Free to reuse/.test(s.rightsWords) ? 'muted' : 'note'}" id="chora-trace-rights">${esc(s.rightsWords)}</p>`] : []),
      ...(state.traceScope ? [`<p class="note" id="chora-trace-scope">${esc(state.traceScope.words)}</p>`] : []),
      ...(mapEntry(chora.traceKey) ? [] : [`<p class="warn">${esc(CHORA_TRACE.mapGone(s.mapTitle || ''))}</p>`]),
      `<p><button type="button" id="chora-trace-new" class="primary">${esc(CHORA_TRACE.newPlace)}</button> <button type="button" id="chora-trace-settings">${esc(CHORA_TRACE.changeSettings)}</button> <button type="button" id="chora-trace-stop">${esc(CHORA_TRACE.stopTracing)}</button></p>`);
  } else {
    lines.push(`<p class="muted">${esc(shown.length ? CHORA_TRACE.intro : CHORA_TRACE.noMap)}</p>`);
    // A dataset made from a map and not yet saved, with nothing open: offered again (in a workflow at its step, opened at once: resumeSeed).
    const key = chora.tracings.current, seed = key && chora.tracings.seeds[key];
    if (seed && !dataset) lines.push(`<p><button type="button" id="chora-trace-resume">${esc(CHORA_TRACE.resume(settingsOf(key)?.mapTitle || ''))}</button></p>`);
  }
  body.innerHTML = lines.join('');
  publishTrace();
}
/** What the tracing is, for automated tests (window.__chora.trace); nothing else reads it. */
export function publishTrace() {
  const features = chora.drafts.filter((d) => d.kind === 'feature');
  const s = settingsOf(chora.traceKey);
  state.trace = { key: chora.traceKey, editing: traceEditing, seed: isSeedOpen(), mapTitle: s?.mapTitle ?? null, base: s?.base ?? null, settings: s,
    features: features.length, named: new Set(features.filter((d) => d.placeId).map((d) => d.placeId)).size, unnamed: features.filter((d) => !d.placeId).length };
  state.naming = naming ? { ...naming } : null;
}
/** A map's settings before the user gives any: from the map shown (its title, manifest and rights), with Options' base address. */
function defaultsFor(key) {
  const e = mapEntry(key);
  return { key, title: e?.title || settingsOf(key)?.mapTitle || '', manifest: e?.manifest || null, rights: e?.rights || null, base: host.base?.() || '' };
}
/** "Trace into a new dataset" (or into the dataset open), for the map `key`: its settings form. */
export function beginSettings(key) {
  traceEditing = key;
  renderTrace(); renderMaps();
  $('trace').scrollIntoView({ block: 'nearest' });
  $('tset-base')?.focus();
}
export function traceClicked(e) {
  if (e.target.id === 'chora-trace-new') newPlace();
  else if (e.target.id === 'chora-trace-settings') beginSettings(chora.traceKey);
  else if (e.target.id === 'chora-trace-stop') stopTracing();
  else if (e.target.id === 'chora-trace-resume') resumeSeed({ asked: true });
  else if (e.target.id === 'chora-tset-cancel') { traceEditing = null; renderTrace(); renderMaps(); }
}
export function traceInput(e) {
  // The script is asked only where the language implies one that is not Latin (decision 3): asked again as it is typed.
  if (e.target.id === 'chora-tset-lang') $('tset-script-box').innerHTML = traced.scriptChoice('chora-tset-script', e.target.value.trim(), '');
}
/** Not traced into from now: drawings with no place chosen are let go again, as before; the drawings made stay. */
function stopTracing() {
  if (fp) { delete chora.tracings.open[fp]; keepTracings(); }
  chora.traceKey = null; closeNaming();
  renderTrace(); renderTraced(); renderMaps();
}
export async function traceSubmitted(e) {
  e.preventDefault();
  const key = traceEditing, f = $('trace-form');
  if (!key || !f) return;
  const v = (id) => $(id)?.value ?? '';
  const values = { base: v('tset-base'), datasetTitle: v('tset-title'), date: v('tset-date'), dateEach: !!$('tset-date-each')?.checked, language: v('tset-lang'), script: v('tset-script'),
    pointRole: v('tset-point-role'), pointPrecision: v('tset-point-precision'), lineRole: v('tset-line-role'), linePrecision: v('tset-line-precision'),
    areaRole: v('tset-area-role'), areaPrecision: v('tset-area-precision'), precisionKm: v('tset-km'), outline: !!$('tset-outline')?.checked };
  const was = settingsOf(key) || traced.defaultSettings(defaultsFor(key));
  // Into the dataset open, or that one traced into already: its own base, whatever the field (or Options) says.
  const into = intoOpen(key);
  if (into && !openBase()) return;   // refused in words in the panel, with no form to submit
  const r = traced.settingsFrom(values, was, { fixedBase: (into || chora.traceKey === key) && dataset ? openBase() : null });
  if (r.error) { Object.assign($('tset-error'), { hidden: false, textContent: r.error }); state.traceError = r.error; return; }
  state.traceError = null;
  chora.tracings.maps[key] = r.settings; chora.tracings.current = key; keepTracings();
  // The base address has one store: Options' (decision 8), written as if typed there.
  host.setBase?.(r.settings.base);
  traceEditing = null;
  if (chora.traceKey === key) { renderTrace(); renderTraced(); renderMaps(); return; }   // the settings changed, the tracing goes on
  // Into the dataset open (one saved from a tracing before, opened again, or any other): traced into from now, under its own base.
  if (into) {
    chora.traceKey = key; chora.tracings.open[fp] = key; keepTracings();
    $('draw-tools').hidden = false; renderTrace(); renderTraced(); renderMaps(); await outlineScope(key);
    return;
  }
  // A dataset of its own, made from the map: the one made before (with what was traced on it) if it has not been saved, else a new one.
  const kept = chora.tracings.seeds[key];
  let seed = kept;
  if (!kept || !(await loadDrafts(fingerprint([seedAsFile(kept)]))).length) seed = traced.seedFile(r.settings);
  chora.tracings.seeds[key] = seed; keepTracings();
  const file = seedAsFile(seed);
  await open([file], { traceKey: key });
  // Chosen in "Choose your data", and kept there as the user's own choice is.
  host.choose?.([file]); host.keep?.([file]);
  renderMaps();
  await outlineScope(key);
}
const seedAsFile = (seed) => new File([seed.text], seed.name, { type: 'application/json', lastModified: seed.lastModified });
/**
 * In a workflow that looks the places up, the sheet's outline made the lookup's area Scope (decision 10): set
 * when the user leaves it ticked, said in the panel and shown in the tracker's Scope line, never silently.
 */
async function outlineScope(key) {
  const step = workflowStep(), s = settingsOf(key), e = mapEntry(key);
  if (step?.op !== 'trace' || step.answers?.['will-identify'] !== true || !s?.outline || !e || !host.setScopeArea) return;
  try {
    const o = await tracing.sheetOutline(e.g);
    const ok = host.setScopeArea(o.area);
    state.traceScope = ok ? { corners: o.corners, from: o.from, words: CHORA_TRACE.scopeSet(o.corners) } : null;
  } catch (err) { state.traceScope = { corners: 0, words: CHORA_TRACE.scopeNot(err.message) }; }
  renderTrace();
}
/**
 * The dataset made from the map last traced, and not yet saved, opened again (the very file: the drawings kept under
 * its fingerprint come back with it): at a workflow's step "trace" with nothing open, at once; elsewhere when asked.
 */
export async function resumeSeed({ asked = false } = {}) {
  if (dataset || files.length || state.phase === 'in-another-tab') return;
  const key = chora.tracings.current, seed = key && chora.tracings.seeds[key];
  if ((!asked && workflowStep()?.op !== 'trace') || !seed) return;
  const file = seedAsFile(seed);
  await open([file], { traceKey: key });
  host.choose?.([file]);
}
