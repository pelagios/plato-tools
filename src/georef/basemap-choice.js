// The background map of the map-image tool's world map: the pure part of its choice (src/georef/app.js has the
// rest). The basemaps themselves, the permission each needs and the choice kept in this browser are Chora's
// (src/chora/basemaps.js; localStorage 'chora-basemap', shared with Chora: one background map chosen for the
// site's maps). Nothing here reads storage, the page or any site: each function is given what it speaks of.

/**
 * Why the basemap wanted (the one chosen last) is not the one shown, or null when it is, or when Natural Earth is
 * the one wanted: 'disabled' (not set up on this site: CARTO with no key), 'never' (its permission is set to
 * Never), 'permission' (not yet allowed, or allowed and waiting for the reload), 'unprotected' (the page's
 * protection was not shown to be enforced, so no other site is asked), 'click' (a pasted one: used only once
 * chosen by a click in this load). `facts`: { permitted, refused, automatic, enforced, chosenHere }, each a boolean
 * about `wanted`, as src/chora/basemaps.js and the permissions give them.
 */
export function fallbackOf(wanted, shownId, { permitted = false, refused = false, automatic = false, enforced = true, chosenHere = false } = {}) {
  if (!wanted || wanted.local || wanted.id === shownId) return null;
  if (wanted.disabled) return 'disabled';
  if (refused) return 'never';
  if (!permitted) return 'permission';
  if (!enforced) return 'unprotected';
  if (!automatic && !chosenHere) return 'click';
  return null;   // it may be used: it is being loaded, or it failed (which is said in its own words)
}

/**
 * How far in a style's own detail goes: the greatest `maxzoom` among its vector and raster sources, as the map
 * has them once loaded ([{ type, maxzoom }]: a source read from a TileJSON has its maxzoom from that). Null when
 * none says: a style of GeoJSON files (Natural Earth, whose maxzoom is only how finely the browser cuts it up).
 */
export function detailZoom(sources) {
  const zs = (sources || []).filter((s) => s && (s.type === 'vector' || s.type === 'raster') && Number.isFinite(s.maxzoom)).map((s) => s.maxzoom);
  return zs.length ? Math.max(...zs) : null;
}
/** The zoom at which a village and its neighbours are told apart on a map of today. */
export const VILLAGE_ZOOM = 12;
/** The zoom a place shown on the world map is brought to at least: village scale where the style's own detail reaches it, else a district. */
export const showZoom = (detail) => (Number.isFinite(detail) && detail >= VILLAGE_ZOOM ? VILLAGE_ZOOM : 10);

/**
 * What is owed for what a basemap draws, from its entry (src/chora/basemaps.js, `export`, read on each provider's
 * own site): { credit, licence (an address), data: { credit, licence } | null (its data's, where that is apart
 * from its look: OpenStreetMap's), terms (why no free licence applies: CARTO's), known }. `known` false: a pasted
 * one, whose licence this tool cannot know.
 */
export function creditOf(b) {
  const e = b?.export || {}, l = e.licence || null, d = e.data || null;
  return { credit: l?.credit || null, licence: l?.iri || null, data: d ? { credit: d.credit || null, licence: d.iri || null } : null, terms: e.refused || null, known: !!l || !!e.refused };
}

/**
 * Whether layer `own` is above every layer of the basemap's style: `order` the map's layer ids, bottom first, and
 * `styleIds` the ids the basemap's style came with. False when `own` is not there at all.
 */
export function aboveBasemap(order, styleIds, own) {
  const at = order.indexOf(own);
  return at >= 0 && styleIds.every((id) => order.indexOf(id) < at);
}
