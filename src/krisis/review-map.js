// Krisis: the small map of a place's numbered suggestions in the review, with the place's own point where it has one.
// Loaded, with Chora's map, only when a map is first shown (as Scope's "Draw area" does), and made once: each drawing
// of the review puts the same map into its place on the page. The basemap is the one these tools serve themselves
// (Natural Earth), so nothing is asked of any other site.
import { createMap } from '../chora/map.js';
import { styleFor, builtIn } from '../chora/basemaps.js';
import { boxOf, fitTo } from './map-fit.js';

/** Make the map in `box`. Gives { show({ own, items, onPick }), map, markers }, or throws in words when the browser has no WebGL. */
export async function reviewMap(box, noWebgl) {
  const state = {}, api = createMap(box, { state, onPlaceClick: () => {} });
  if (api.none) throw new Error(noWebgl);
  let shown = null, moved = false;
  // Natural Earth has no detail closer than this: a map of blank land says nothing.
  const fit = () => { const { points } = fitTo(shown.items, shown.own); if (points.length) api.fit(boxOf(points), 7); };
  // Its box made narrower or wider (a window resized, a phone turned): fitted again, unless the reader has moved it.
  api.map.on('movestart', (e) => { if (e.originalEvent) moved = true; });
  api.map.on('resize', () => { if (shown && !moved) fit(); });
  const own = () => api.setPlace({ type: 'FeatureCollection', features: shown?.own ? [{ type: 'Feature', geometry: { type: 'Point', coordinates: shown.own }, properties: { status: 'asserted' } }] : [] });
  api.setStyle(await styleFor(builtIn().find((b) => b.local)));
  api.onStyleLoad(own);
  return {
    map: api.map, markers: api.candidateMarkers, farOf: (s) => fitTo(s.items, s.own).far,
    show(s) {
      const key = JSON.stringify([s.own, s.items]), same = shown?.key === key;
      shown = { ...s, key };
      api.map.resize();
      if (same) return;
      api.setCandidates(s.items.map((c) => ({ n: c.n, id: c.id, coords: c.at, label: c.label })), (id) => shown.onPick(id));
      own();
      moved = false; fit();
    },
  };
}
