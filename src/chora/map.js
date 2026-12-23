// Chora's map: MapLibre GL JS, with the dataset's places over a basemap, the chosen place drawn by
// the status of each attestation, and Terra Draw for drawing new ones.
//
// The guard. Every request MapLibre makes goes through transformRequest (the permissions module's),
// which refuses any address not on this site or on a site of the basemap shown whose permission is
// allowed; each refusal is counted (window.__chora.blocked) and named (blockedOrigins), for the page
// and its tests. Beneath it, the page's Content Security Policy (src/lib/csp-head.js) lets nothing
// reach a site not allowed when the page loaded, and MapLibre's worker, made from a blob:, is under it.
import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
// MapLibre's own worker, bundled by Vite with what it imports, and served from this site.
import mapWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import { TerraDraw, TerraDrawPointMode, TerraDrawLineStringMode, TerraDrawPolygonMode, TerraDrawSelectMode } from 'terra-draw';
import { TerraDrawMapLibreGLAdapter } from 'terra-draw-maplibre-gl-adapter';
import { transformRequest, blobWorkerUrl } from '../lib/permissions.js';
import { STATUS_COLOURS } from './card.js';
import { PRECISIONS, MARK_SIZE, drawMark, markImage, isPrecision, LINE_DASHES, LINE_CASING, LINE_WHITE, INK, CASING } from './vague.js';
// The shaded relief over Natural Earth (#37): its tiles through a protocol of the page's own (relief.js).
import * as relief from './relief.js';

// A worker made from a blob: takes the page's policy; one made from this site's address would not.
maplibregl.setWorkerUrl(blobWorkerUrl(mapWorkerUrl));
relief.register(maplibregl);

// Colours of the statuses: the card's (card.js), so the same in the card and on the map.
const status = (fallback) => ['match', ['get', 'status'], ...Object.entries(STATUS_COLOURS).flat(), fallback];
const EMPTY = { type: 'FeatureCollection', features: [] };
// On a narrow screen the attribution, written out, runs over the scale bar: there it is MapLibre's
// compact one, a button that shows it in full.
const NARROW = () => globalThis.matchMedia?.('(max-width: 40rem)').matches ?? false;

// An address may carry a basemap's key, in its query string (CARTO's api_key) or in its path (a pasted
// one's): nothing of it but its site is written to the console.
const redact = (s) => String(s).replace(/\b[a-z][a-z0-9+.-]*:\/\/[^\s"'<>()]*/gi, (u) => { try { return `${new URL(u).origin}/…`; } catch { return '…'; } });
/** What a map error was about, in general terms, for the console: a tile, a source's data, or the style. */
const kindOf = (e) => (e?.tile ? 'a tile' : e?.sourceId ? 'a source' : 'the style or its glyphs and sprites');

/**
 * The map in `container`. `state` is window.__chora: blocked, blockedOrigins and mapReadyCount are
 * kept up to date on it. `onPlaceClick(id)` is called when a place on the map is clicked, and
 * `onStyleError(why)` when a basemap's style (not a tile of it) cannot be loaded, `onSourceError(id, why)` when the
 * data of one of a style's sources (not a tile; Natural Earth's are GeoJSON files) cannot be. `polygonValidation`, if
 * given, is Terra Draw's validation for the polygons drawn (Scope's area: src/scope-page.js); Chora gives none.
 */
/** Whether this window gives a page a WebGL context at all (MapLibre draws with one); the one made to ask is let go at once. */
export function webglWorks() {
  try {
    const c = document.createElement('canvas'), gl = c.getContext('webgl2') || c.getContext('webgl');
    if (!gl) return false;
    try { gl.getExtension('WEBGL_lose_context')?.loseContext(); } catch { /* kept until collected, then */ }
    return true;
  } catch { return false; }
}
/**
 * The map where there can be none (no WebGL): what createMap returns then, so that Chora's panel, which tells the
 * map what to show at every turn, need not ask each time whether it is there. `none` is why. Every method of it,
 * and of its `map` (MapLibre's, to the code that uses it directly), does nothing and answers undefined, but for
 * the few whose answer is read: where the view is (the world, as the map starts), that nothing is being drawn,
 * no candidate is marked, no layer or source is there. Nothing is drawn, so `draw` is null, as before a style loads.
 */
export function noMap(why) {
  const hollow = (own) => new Proxy(own, { get: (t, k) => (k in t ? t[k] : typeof k === 'symbol' || k === 'then' ? undefined : () => undefined) });
  const centre = { lng: 10, lat: 30, toArray: () => [10, 30] };
  const map = hollow({
    getCenter: () => centre, getZoom: () => 1.2, getBearing: () => 0, getPitch: () => 0,
    getBounds: () => ({ getWest: () => -180, getSouth: () => -85, getEast: () => 180, getNorth: () => 85, toArray: () => [[-180, -85], [180, 85]] }),
    isStyleLoaded: () => false, loaded: () => false, isMoving: () => false, hasImage: () => false,
    on: () => map, once: () => map, off: () => map,
  });
  return hollow({ none: why || 'no WebGL', map, draw: null, relief: false, zoom: () => 1.2, candidateMarkers: () => [] });
}

export function createMap(container, { state, onPlaceClick, onStyleError, onSourceError, onNoMap, polygonValidation = null }) {
  let subjects = [];   // the permissions of the basemap shown, [category, subject] pairs
  state.blocked = 0; state.blockedOrigins = [];
  const guard = transformRequest(() => subjects, { onBlocked: (origin) => {
    state.blocked++;
    if (!state.blockedOrigins.includes(origin)) state.blockedOrigins.push(origin);
  } });
  // A window without WebGL (it is turned off, or the machine gives the browser none) cannot have the map: MapLibre's
  // constructor throws ("Failed to initialize WebGL"), which thrown out of Chora's mount left Chora at 'loading' for
  // good, its engine never started. Asked first, the constructor's error caught, and the browser's own event for a
  // context it would not make listened for (it says why, and may come where the first two did not): any of them, and
  // what is returned is a map that is not there (noMap), with which the rest of Chora works.
  let failed = webglWorks() ? null : 'this window gives the page no WebGL context', map = null;
  const refused = (e) => { failed ||= e.statusMessage || 'the browser would not make a WebGL context'; if (map) onNoMap?.(failed); };
  container.addEventListener('webglcontextcreationfailed', refused, true);
  if (!failed) try {
    map = new maplibregl.Map({
      container, style: { version: 8, sources: {}, layers: [{ id: 'blank', type: 'background', paint: { 'background-color': '#dde3ea' } }] },
      center: [10, 30], zoom: 1.2, attributionControl: { compact: NARROW() }, maplibreLogo: false,
      transformRequest: guard,
    });
  } catch (e) { failed ||= String(e?.message || e); map = null; }
  if (!map) { container.replaceChildren(); return noMap(failed); }
  map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
  map.addControl(new maplibregl.ScaleControl(), 'bottom-left');
  // MapLibre opens the compact attribution at first: closed here, it is one button beside the scale.
  if (NARROW()) map.once('idle', () => { const a = container.querySelector('.maplibregl-ctrl-attrib'); a?.classList.remove('maplibregl-compact-show'); a?.removeAttribute('open'); });
  map.on('idle', () => { state.mapReadyCount = (state.mapReadyCount || 0) + 1; });
  // A style being loaded that fails (it is not there, or not a style) never fires style.load: the map
  // is left with nothing on it, and nothing to draw on. An error with no source or tile is the style's.
  let styleLoading = false;
  // A raster basemap (basemaps.js styleFor: one source, 'basemap') loads as a style whatever its site
  // does, so a site that answers none of its tiles (it is down, or the browser refuses its certificate)
  // would leave a blank map and say nothing. Once the map is idle with none of the tiles asked since the
  // style was set loaded, and at least one failed (a refused one is not a failure), that is the style's
  // failure, said in the same words. Counted again at each setStyle; one tile failing among others loaded is not.
  let tiles = null;   // {loaded, failed, why} for the style set last, until it is known to have tiles
  map.on('sourcedata', (e) => { if (tiles && e.sourceId === 'basemap' && e.tile && e.dataType === 'source') tiles.loaded++; });
  map.on('idle', () => {
    if (!tiles || styleLoading) return;
    if (tiles.loaded) { tiles = null; return; }
    if (tiles.failed) { const why = tiles.why; tiles = null; onStyleError?.(`none of its tiles could be loaded: ${why}`); }
  });
  map.on('error', (e) => {
    const why = redact(e?.error?.message || e?.error || 'unknown error');
    if (styleLoading && !e?.sourceId && !e?.tile) { styleLoading = false; onStyleError?.(why); }
    if (tiles && e?.sourceId === 'basemap' && e?.tile && !/Refused a request to /.test(why)) { tiles.failed++; tiles.why ||= why; }
    // A source's data (not a tile of it) that did not arrive: the page knows whether the source is its basemap's.
    if (e?.sourceId && !e.tile && !/Refused a request to /.test(why)) onSourceError?.(e.sourceId, why);
    // MapLibre emits 'idle' only from a frame it draws, and none is asked for once the last tile has failed (on a slow
    // machine, with all of a basemap's tiles failing, the map is loaded, nothing is dirty, and it waits for a pan): one is
    // asked for, so that the idle above comes and the fallback to Natural Earth is not left waiting for it.
    if (e?.tile) map.triggerRepaint();
    // A refused request surfaces as an error event; it has been counted, and is not a fault.
    if (!/Refused a request to /.test(why)) console.warn(`Map, ${kindOf(e)}:`, why);
  });

  // What Chora draws, kept here so that it can be put back when the basemap (the style) changes.
  const data = { overview: EMPTY, place: EMPTY, vague: EMPTY, context: EMPTY, preview: EMPTY };
  let markers = [];   // a gazetteer's candidates, numbered (src/chora/adopt-ui.js): HTML markers, which need no glyphs from any style
  let draw = null, drawHandlers = {}, drawnKeep = [];
  // Snapping a vertex drawn by hand (src/chora/ink.js's "Snap to ink"): Terra Draw asks for it on every move.
  let snapHook = null, tracing = false;
  const snapping = { toCustom: (event, context) => (snapHook ? snapHook(event, context) : undefined) };

  function addOwnLayers() {
    map.addSource('chora-overview', { type: 'geojson', data: data.overview, cluster: true, clusterRadius: 36, clusterMaxZoom: 11 });
    map.addSource('chora-context', { type: 'geojson', data: data.context });
    map.addSource('chora-place', { type: 'geojson', data: data.place });
    map.addSource('chora-vague', { type: 'geojson', data: data.vague });
    // The marks of precision (vague.js), as images: a style's own sprite is not needed, and a new
    // style (a basemap changed) has none of them, so they are added each time.
    for (const p of PRECISIONS) if (!map.hasImage(markImage(p))) map.addImage(markImage(p), markPixels(p), { pixelRatio: MARK_RATIO });
    map.addSource('chora-preview', { type: 'geojson', data: data.preview });
    const add = (l) => map.addLayer(l);
    add({ id: 'chora-overview-clusters', type: 'circle', source: 'chora-overview', filter: ['has', 'point_count'],
      paint: { 'circle-color': '#1f45b8', 'circle-opacity': 0.35, 'circle-stroke-color': '#1f45b8', 'circle-stroke-width': 1,
        'circle-radius': ['step', ['get', 'point_count'], 7, 10, 10, 100, 14, 1000, 19] } });
    add({ id: 'chora-overview-points', type: 'circle', source: 'chora-overview', filter: ['!', ['has', 'point_count']],
      paint: { 'circle-color': '#1f45b8', 'circle-radius': 4, 'circle-stroke-color': '#ffffff', 'circle-stroke-width': 1 } });
    // Context for a place with no location of its own: the places it is related to, and the box of its country.
    add({ id: 'chora-context-area', type: 'line', source: 'chora-context', filter: ['match', ['geometry-type'], ['Polygon', 'MultiPolygon'], true, false],
      paint: { 'line-color': '#b7791f', 'line-width': 2, 'line-dasharray': [3, 2] } });
    add({ id: 'chora-context-points', type: 'circle', source: 'chora-context', filter: ['==', ['geometry-type'], 'Point'],
      paint: { 'circle-color': '#f3c969', 'circle-radius': 6, 'circle-stroke-color': '#8a6d1f', 'circle-stroke-width': 1.5 } });
    // The chosen place: each geometry in the colour of its attestation's status; asserted ones solid,
    // the others dashed, and a denied one (where the place is NOT) faint.
    const faint = ['case', ['==', ['get', 'status'], 'denied'], 0.35, 1];
    // How far the true position may be (precisionKm): a circle on the ground (circleAround in geo.js),
    // under the place's own geometries, faintly filled in its status's colour and edged with dots, which
    // no status's line uses.
    add({ id: 'chora-vague-circle', type: 'fill', source: 'chora-vague', filter: ['==', ['geometry-type'], 'Polygon'],
      paint: { 'fill-color': status('#2757dd'), 'fill-opacity': ['case', ['==', ['get', 'status'], 'denied'], 0.04, 0.1] } });
    add({ id: 'chora-vague-circle-edge', type: 'line', source: 'chora-vague', filter: ['==', ['geometry-type'], 'Polygon'],
      layout: { 'line-cap': 'round' }, paint: { 'line-color': status('#2757dd'), 'line-width': 2, 'line-dasharray': [0.1, 2.5], 'line-opacity': faint } });
    add({ id: 'chora-place-fill', type: 'fill', source: 'chora-place', filter: ['match', ['geometry-type'], ['Polygon', 'MultiPolygon'], true, false],
      paint: { 'fill-color': status('#2757dd'), 'fill-opacity': ['case', ['==', ['get', 'status'], 'asserted'], 0.18, 0.08] } });
    // How well a line or an area's outline is known (spatialPrecision): an ink casing under its own
    // line, on unbroken white, of the precision's pattern (vague.js, LINE_DASHES). One layer each, so
    // that the status keeps its own line's dashes. Lines and areas only: a point has its mark.
    const outline = ['!', ['match', ['geometry-type'], ['Point', 'MultiPoint'], true, false]];
    add({ id: 'chora-vague-casing-white', type: 'line', source: 'chora-place', filter: ['all', outline, ['in', ['get', 'precision'], ['literal', PRECISIONS]]],
      paint: { 'line-color': CASING, 'line-width': LINE_WHITE, 'line-opacity': faint } });
    for (const p of PRECISIONS) {
      const dots = LINE_DASHES[p]?.includes(0.01);
      add({ id: `chora-vague-casing-${p}`, type: 'line', source: 'chora-place', filter: ['all', outline, ['==', ['get', 'precision'], p]],
        layout: { 'line-cap': dots ? 'round' : 'butt' },
        paint: { 'line-color': INK, 'line-width': LINE_CASING, 'line-opacity': faint, ...(LINE_DASHES[p] ? { 'line-dasharray': LINE_DASHES[p] } : {}) } });
    }
    add({ id: 'chora-place-line', type: 'line', source: 'chora-place', filter: ['all', ['!', ['match', ['geometry-type'], ['Point', 'MultiPoint'], true, false]], ['==', ['get', 'status'], 'asserted']],
      paint: { 'line-color': status('#2757dd'), 'line-width': 2.5 } });
    add({ id: 'chora-place-line-dashed', type: 'line', source: 'chora-place', filter: ['all', ['!', ['match', ['geometry-type'], ['Point', 'MultiPoint'], true, false]], ['!=', ['get', 'status'], 'asserted']],
      paint: { 'line-color': status('#2757dd'), 'line-width': 2.5, 'line-dasharray': [2, 2], 'line-opacity': faint } });
    add({ id: 'chora-place-points', type: 'circle', source: 'chora-place', filter: ['match', ['geometry-type'], ['Point', 'MultiPoint'], true, false],
      paint: { 'circle-color': ['case', ['==', ['get', 'status'], 'asserted'], status('#2757dd'), '#ffffff'], 'circle-radius': 7,
        'circle-stroke-color': status('#2757dd'), 'circle-stroke-width': 2.5, 'circle-opacity': faint, 'circle-stroke-opacity': faint } });
    // How well each location is known (spatialPrecision): a mark around its point, by its shape alone.
    add({ id: 'chora-vague-marks', type: 'symbol', source: 'chora-vague', filter: ['==', ['geometry-type'], 'Point'],
      layout: { 'icon-image': ['concat', 'chora-precision-', ['get', 'precision']], 'icon-allow-overlap': true, 'icon-ignore-placement': true },
      paint: { 'icon-opacity': faint } });
    // Adopting from a gazetteer: the area a place's candidates are ranked by (kind 'reference'), and the
    // record previewed (kind 'record'), dashed and in their own colour: neither is the place's yet.
    add({ id: 'chora-preview-fill', type: 'fill', source: 'chora-preview', filter: ['all', ['==', ['get', 'kind'], 'record'], ['match', ['geometry-type'], ['Polygon', 'MultiPolygon'], true, false]],
      paint: { 'fill-color': '#0f8b6c', 'fill-opacity': 0.12 } });
    add({ id: 'chora-preview-line', type: 'line', source: 'chora-preview', filter: ['!', ['match', ['geometry-type'], ['Point', 'MultiPoint'], true, false]],
      paint: { 'line-color': ['match', ['get', 'kind'], 'reference', '#8a6d1f', '#0f8b6c'], 'line-width': 2, 'line-dasharray': [2, 2] } });
    add({ id: 'chora-preview-points', type: 'circle', source: 'chora-preview', filter: ['match', ['geometry-type'], ['Point', 'MultiPoint'], true, false],
      paint: { 'circle-color': '#ffffff', 'circle-radius': 7, 'circle-stroke-color': '#0f8b6c', 'circle-stroke-width': 2.5 } });
  }

  const pointer = (on) => () => { map.getCanvas().style.cursor = on && !drawing() ? 'pointer' : ''; };
  for (const id of ['chora-overview-points', 'chora-overview-clusters']) { map.on('mouseenter', id, pointer(true)); map.on('mouseleave', id, pointer(false)); }
  const popup = new maplibregl.Popup({ closeButton: false, closeOnClick: false, offset: 8 });
  map.on('mousemove', 'chora-overview-points', (e) => { if (!drawing()) popup.setLngLat(e.lngLat).setText(e.features[0].properties.label || '').addTo(map); });
  map.on('mouseleave', 'chora-overview-points', () => popup.remove());
  map.on('click', 'chora-overview-points', (e) => { if (!drawing()) onPlaceClick(e.features[0].properties.id); });
  map.on('click', 'chora-overview-clusters', async (e) => {
    if (drawing()) return;
    const f = e.features[0];
    const zoom = await map.getSource('chora-overview').getClusterExpansionZoom(f.properties.cluster_id);
    map.easeTo({ center: f.geometry.coordinates, zoom });
  });

  let naming = false, nameMarkers = [], namesFor = '';
  const clearNames = () => { for (const m of nameMarkers) m.remove(); nameMarkers = []; namesFor = ''; };
  function drawNames() {
    if (!naming || !map.getLayer('chora-overview-points')) return;
    const seen = new Set(), placed = [], out = [];
    for (const f of map.queryRenderedFeatures({ layers: ['chora-overview-points'] })) {
      const { id, label } = f.properties, coords = f.geometry.coordinates;
      if (!label || seen.has(id)) continue;
      seen.add(id);
      const p = map.project(coords), box = { x: p.x + 6, y: p.y - 9, w: label.length * 7 + 6, h: 18 };
      if (placed.some((b) => box.x < b.x + b.w && b.x < box.x + box.w && box.y < b.y + b.h && b.y < box.y + box.h)) continue;
      placed.push(box); out.push({ label, coords });
    }
    const now = JSON.stringify(out);
    if (now === namesFor) return;   // as they are already: a marker added would ask for another frame, and another idle
    clearNames(); namesFor = now;
    nameMarkers = out.map(({ label, coords }) => {
      const el = document.createElement('span');
      el.className = 'place-name'; el.textContent = label; el.setAttribute('aria-hidden', 'true');   // (the list beside the map has them for a reader)
      return new maplibregl.Marker({ element: el, anchor: 'left', offset: [7, 0] }).setLngLat(coords).addTo(map);
    });
  }
  map.on('idle', drawNames);

  // Drawing. Terra Draw keeps its own layers; they go when the style changes, so the drawings are
  // taken out first and put back after.
  function startDraw() {
    draw = new TerraDraw({
      adapter: new TerraDrawMapLibreGLAdapter({ map }),
      modes: [new TerraDrawPointMode(), new TerraDrawLineStringMode({ snapping }), new TerraDrawPolygonMode({ snapping, ...(polygonValidation ? { validation: polygonValidation } : {}) }),
        new TerraDrawSelectMode({ flags: Object.fromEntries(['point', 'linestring', 'polygon'].map((m) => [m, { feature: { draggable: true, coordinates: m === 'point' ? undefined : { midpoints: true, draggable: true, deletable: true } } }])) })],
    });
    draw.start();
    for (const [ev, fn] of Object.entries(drawHandlers)) draw.on(ev, fn);
    if (drawnKeep.length) draw.addFeatures(drawnKeep);
    drawnKeep = [];
  }
  // Drawing, or tracing (a click on the map is then the trace's, not a place's).
  const drawing = () => tracing || (draw && !['static', 'select'].includes(draw.getMode()));

  let styleVersion = 0;
  const styleHooks = [];
  let reliefOn = false;   // the shaded relief wanted on this style (the page says when: Natural Earth only)
  map.on('style.load', () => {
    styleLoading = false;
    addOwnLayers();
    if (reliefOn) relief.add(map);
    // The historical maps' layer goes in here, below Chora's own layers and above the basemap.
    for (const fn of styleHooks) { try { fn(map); } catch (e) { console.warn('Map:', e); } }
    startDraw();
    styleVersion++;
  });

  return {
    map,
    /** The permissions the basemap shown needs ([category, subject] pairs): their sites, once allowed, and this site's, are let through. */
    use(list) { subjects = [...list]; },
    /** Change the basemap: `style` is a style object or address. What Chora draws is kept. */
    setStyle(style) {
      if (draw) {
        // Stopping clears Terra Draw's store; that is not the user deleting anything, so nobody is told.
        drawnKeep = draw.getSnapshot();
        for (const [ev, fn] of Object.entries(drawHandlers)) draw.off(ev, fn);
        try { draw.stop(); } catch {}
        draw = null;
      }
      styleLoading = true; tiles = { loaded: 0, failed: 0, why: '' };
      map.setStyle(style, { diff: false });
    },
    get styleVersion() { return styleVersion; },
    /** The shaded relief on the map, or off (relief.js): kept across a change of style, put back on the next. */
    setRelief(on) {
      reliefOn = !!on;
      if (!map.getLayer('chora-overview-clusters')) return;   // no style yet: style.load adds it
      if (reliefOn) relief.add(map); else relief.remove(map);
    },
    get relief() { return reliefOn; },
    /** Call fn(map) whenever a style has loaded, after Chora's own layers are added (and now, if one has). */
    onStyleLoad(fn) { styleHooks.push(fn); if (map.isStyleLoaded() && map.getLayer('chora-overview-clusters')) fn(map); },
    setOverview(fc) { data.overview = fc || EMPTY; map.getSource('chora-overview')?.setData(data.overview); },
    /** The chosen place's geometries (placeFeatures), and what is drawn of how well they are known (vagueFeatures in vague.js). */
    setPlace(fc, vague = null) {
      data.place = fc || EMPTY; map.getSource('chora-place')?.setData(data.place);
      data.vague = vague || EMPTY; map.getSource('chora-vague')?.setData(data.vague);
    },
    setContext(fc) { data.context = fc || EMPTY; map.getSource('chora-context')?.setData(data.context); },
    /** The reference area and the record previewed, when adopting (features with properties.kind 'reference' | 'record'). */
    setPreview(fc) { data.preview = fc || EMPTY; map.getSource('chora-preview')?.setData(data.preview); },
    /**
     * A gazetteer's candidates as numbered markers: [{ n, id, coords: [lon, lat], label }], each a button
     * (its number the list's), which calls onPick(id). Those given are shown, all others removed.
     */
    setCandidates(list, onPick) {
      for (const m of markers) m.remove();
      markers = (list || []).filter((c) => Array.isArray(c.coords)).map((c) => {
        const el = document.createElement('button');
        el.type = 'button'; el.className = 'cand-marker'; el.textContent = String(c.n); el.dataset.cand = c.id;
        el.setAttribute('aria-label', c.label); el.dataset.tip = c.label;
        el.addEventListener('click', (e) => { e.stopPropagation(); onPick?.(c.id); });
        return new maplibregl.Marker({ element: el }).setLngLat(c.coords).addTo(map);
      });
    },
    /**
     * The places' names beside their dots, or none: for a few places looked at, not a dataset (src/chora/dataset.js, lookOnly). HTML
     * markers, as no style is asked for glyphs. A place held in a cluster has none until the map is nearer, nor has one
     * whose name would lie over another's.
     */
    setNames(on) {
      naming = !!on;
      if (naming) drawNames(); else clearNames();
    },
    names: () => nameMarkers.map((m) => m.getElement().textContent),
    /** The candidates' markers on the map now, for tests: [{ id, n, lngLat }]. */
    candidateMarkers: () => markers.map((m) => ({ id: m.getElement().dataset.cand, n: Number(m.getElement().textContent), lngLat: m.getLngLat().toArray() })),
    fit(bbox, maxZoom = 9) {
      if (!bbox) return;
      // A box across the antimeridian (Russia, Fiji) has its west east of its east.
      const [w, s, e0, n] = bbox, e = e0 < w ? e0 + 360 : e0;
      const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
      map.fitBounds([[w, s], [e, n]], { padding: 48, maxZoom, duration: reduce ? 0 : 700 });
    },
    // Drawing, for app.js and drawing.js.
    onDraw(handlers) { drawHandlers = handlers; if (draw) for (const [ev, fn] of Object.entries(handlers)) draw.on(ev, fn); },
    get draw() { return draw; },
    /** The function Terra Draw asks for a snapped position (src/chora/ink.js), or null for none. */
    setSnap(fn) { snapHook = fn; },
    /** While tracing, clicks on the map are the trace's: places are not opened, and the cursor is a cross. */
    setTracing(on) {
      tracing = !!on;
      container.classList.toggle('drawing', tracing || (draw && !['static', 'select'].includes(draw.getMode())));
      // Shift-click carries a traced line on: MapLibre's Shift-drag zoom to a box is off meanwhile.
      if (tracing) map.boxZoom.disable(); else map.boxZoom.enable();
    },
    setMode(mode) { if (draw) draw.setMode(mode); container.classList.toggle('drawing', tracing || !['static', 'select'].includes(mode)); },
    /** Show these drafts (and only these) as editable drawings. */
    showDrafts(drafts) {
      const features = drafts.map((d) => ({ type: 'Feature', id: d.id, geometry: d.geojson, properties: { mode: MODE_OF[d.geojson.type] } }));
      if (!draw) { drawnKeep = features; return; }
      if (draw.getMode() === 'select') draw.setMode('static');
      draw.clear();
      if (features.length) draw.addFeatures(features);
    },
    zoom: () => map.getZoom(),
  };
}
const MODE_OF = { Point: 'point', LineString: 'linestring', Polygon: 'polygon' };

// A mark of precision as the pixels of an image, drawn at twice its size so that it is sharp on a
// finer screen; MapLibre scales it by MARK_RATIO.
const MARK_RATIO = 2;
function markPixels(p) {
  const c = document.createElement('canvas'), px = MARK_SIZE * MARK_RATIO;
  c.width = c.height = px;
  const ctx = c.getContext('2d');
  ctx.scale(MARK_RATIO, MARK_RATIO); drawMark(ctx, p, MARK_SIZE);
  const img = ctx.getImageData(0, 0, px, px);
  return { width: px, height: px, data: new Uint8Array(img.data.buffer) };
}

/** A FeatureCollection of a place view's geometries, for the map; each carries its status, role and precision (a value PLATO defines, else ''). */
export function placeFeatures(view) {
  return { type: 'FeatureCollection', features: (view?.geometries || []).map((g, i) => ({ type: 'Feature', id: i, geometry: g.geojson, properties: { status: g.status, role: g.role || '', precision: isPrecision(g.precision) ? g.precision : '' } })) };
}
/**
 * What to show around a place with no location of its own: the places it is related to, and the
 * outlines of its countries (`countries`: Natural Earth features of those countries, from this site),
 * or, for a country Natural Earth does not outline, its box.
 */
export function contextFeatures(view, countries = [], ccodeBoxes = []) {
  const features = [];
  if (view?.geometries?.length) return { type: 'FeatureCollection', features };
  for (const r of view?.relations || []) if (r.related?.geometry) features.push({ type: 'Feature', geometry: { type: 'Point', coordinates: r.related.geometry }, properties: { label: r.related.label || '' } });
  if (view?.fallback?.kind === 'ccodes') {
    const outlined = new Set();
    for (const f of countries) { features.push({ type: 'Feature', geometry: f.geometry, properties: { label: f.properties.iso } }); outlined.add(f.properties.iso); }
    for (const [code, [w, s, e0, n]] of ccodeBoxes) if (!outlined.has(code)) {
      const e = e0 < w ? e0 + 360 : e0;
      features.push({ type: 'Feature', geometry: { type: 'Polygon', coordinates: [[[w, s], [e, s], [e, n], [w, n], [w, s]]] }, properties: { label: code } });
    }
  }
  return { type: 'FeatureCollection', features };
}
