// What a drawing made over a historical map cites: the map it is traced from, kept as the drawing is moved.
import { DataError } from '../engine/input.js';
import * as tracing from '../engine/chora/trace.js';
import { chora, state } from './shared.js';
import { renderCard } from './place-card.js';
import { removeDraft, keepDrafts } from './drawing.js';
import { renderTraced } from './naming.js';
import { layers } from './maps-panel.js';

// ---- Tracing from a historical map ---------------------------------------------------------------
// A drawing made over a historical map is traced from it (src/engine/chora/trace.js): the topmost map
// shown that holds it whole, else the topmost holding part of it (with a warning); the card lets the
// user choose another map it lies on, or the basemap. Its citations are made when it is saved. A point
// traced is, until the user says otherwise, a representative point whose position is approximate.
const traceTickets = new Map();   // draft id -> the latest tracing asked for it (an older answer is let go)
/** The notes shown on a drawing's card: what accepting it did, then what tracing it says (either may be none). */
const joinNotes = (d, note) => [d.acceptNote, note].filter(Boolean).join(' ') || null;
export function dropTrace(d, note) {
  // A shape proposed from a map's ink is still that, cited from the map or not: what was proposed is kept
  // (its notes say it, and that the map is not cited), and is cited again if it is traced from the map again.
  const assisted = d.trace?.assisted || d.assistedPending || d.assistedUncited || null;
  // `from` is the map it was proposed from (kept as it is); `cited` the map whose citation is dropped.
  if (assisted) d.assistedUncited = { ...assisted, from: assisted.from ?? d.trace?.title ?? null, cited: d.trace?.title ?? assisted.cited ?? null, citedKey: d.trace?.key ?? assisted.citedKey ?? null };
  delete d.assistedPending;
  d.trace = null; d.traceNote = joinNotes(d, note);
  if (d.role === 'LabelAnchor') d.role = '';
  // The defaults were for a point traced from a map: drawn on the basemap, it says nothing of itself.
  if (d.defaulted && d.kind !== 'feature') { d.role = ''; d.precision = ''; d.defaulted = false; }
}
export async function traceDraft(d, { only = null, reshaped = false } = {}) {
  const ticket = {}; traceTickets.set(d.id, ticket);
  const shown = layers ? layers.ordered() : [];
  const maps = shown.map((e) => ({ key: e.key, g: e.g, visible: e.visible, title: e.title }));
  const was = d.trace;
  let note = null;
  try {
    if (reshaped && was) {
      // Moved or reshaped: the maps it lies on now are offered, and it stays with its map while that map
      // holds any of it; moved off that map onto another, it is traced from the other (trace.js afterReshape).
      const all = await tracing.pickOverlay(maps, d.geojson);
      if (traceTickets.get(d.id) !== ticket || !chora.drafts.includes(d)) return;
      d.traceOptions = all.candidates.map((k) => ({ key: k, title: maps.find((m) => m.key === k)?.title || null }));
      only = tracing.afterReshape(all, was.key) || was.key;   // on none: asked of its own map, which says it moved off
    }
    const pick = await tracing.pickOverlay(only ? maps.filter((m) => m.key === only) : maps, d.geojson);
    if (traceTickets.get(d.id) !== ticket || !chora.drafts.includes(d)) return;
    if (!only) d.traceOptions = pick.candidates.map((k) => ({ key: k, title: maps.find((m) => m.key === k)?.title || null }));
    const skipped = pick.skipped.map((x) => `${maps.find((m) => m.key === x.key)?.title || 'a map'}: ${x.reason}`).join(' ');
    if (!pick.chosen) {
      if (was) note = `${reshaped ? 'Moved' : 'It lies'} off “${was.title || 'the map'}”, the map it was traced from, so it no longer cites that map${skipped ? ` (${skipped})` : ''}; ${was.assisted ? 'its notes say it was proposed from that map\'s ink, and that the map is not cited.' : 'it is saved as drawn on the background map.'}`;
      else if (skipped) note = `Not cited as traced from a historical map: ${skipped}`;
      dropTrace(d, note);
    } else {
      const e = shown.find((x) => x.key === pick.chosen.key);
      try {
        const t = await tracing.traceFor(e.g, d.geojson, { key: e.key, title: e.title, partial: pick.chosen.partial, fetchedAt: e.fetchedAt, licence: e.attribution?.licence || null });
        if (traceTickets.get(d.id) !== ticket || !chora.drafts.includes(d)) return;
        // A shape traced with assistance keeps what was proposed, traced again or not (its notes count the edits).
        const back = d.assistedUncited ? (({ cited, citedKey, ...rest }) => rest)(d.assistedUncited) : null;
        const assisted = was?.assisted || d.assistedPending || back || null;
        d.trace = assisted ? { ...t, assisted } : t;
        delete d.assistedPending; delete d.assistedUncited;
        d.traceNote = joinNotes(d, pick.chosen.partial ? `Part of it lies outside “${e.title}”, the map it is cited as traced from.` : null);
        if (!d.traceOptions?.some((o) => o.key === e.key)) d.traceOptions = [...(d.traceOptions || []), { key: e.key, title: e.title }];
        if (d.geojson.type === 'Point' && !d.role && !d.precision) Object.assign(d, tracing.TRACED_POINT_DEFAULTS, { defaulted: true });
      } catch (err) {
        if (err instanceof tracing.TraceError && !reshaped && !was) {
          // A drawing that cannot be placed back where it was drawn through the map is not kept.
          chora.drawError = state.drawError = err.message;
          removeDraft(d.id);
          return;
        }
        if (!(err instanceof tracing.TraceError || err instanceof DataError)) throw err;
        dropTrace(d, `Not cited as traced from “${e.title}”: ${err.message}`);
      }
    }
  } catch (err) {
    if (!(err instanceof DataError)) { console.warn('Chora: tracing', err); return; }
    dropTrace(d, `Not cited as traced from a historical map: ${err.message}`);
  }
  state.lastTrace = { draftId: d.id, key: d.trace?.key || null, partial: !!d.trace?.partial, note: d.traceNote || null, options: (d.traceOptions || []).map((o) => o.key), role: d.role || null, precision: d.precision || null };
  keepDrafts();
  if (chora.view) renderCard();
  if (d.kind === 'feature') renderTraced();
}
