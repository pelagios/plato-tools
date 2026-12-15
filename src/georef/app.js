// The map-image tool, its page (slice 1, docs/plans/georeference-a-map.md, 13.3): a local image of a map
// placed on the world map by control points clicked on both.
//
// Loaded, with the map libraries, the first time the tool is opened (src/app.js, openGeoref), and mounted
// once into #georef-root; shown and hidden after that. The pure part is src/engine/georef/author.js (the
// fit, its errors in metres, the text outputs) and src/georef/image.js (sizes, the view, names); what is
// kept is src/georef/store.js. The world map is Chora's (src/chora/map.js, createMap) on this site's own
// Natural Earth basemap: nothing is asked of any other site, and the image never leaves the browser.
//
// The image is decoded once, to learn its size and to make the copy shown (at most 3,840 pixels on its
// long side); positions are kept in the pixels of the image itself, measured from its top left corner.
// The image and the control points are kept in the browser's private storage from the first click, so
// that a reload (which allowing a permission asks for) loses nothing. window.__georef is the tool's
// state, for the browser checks; window.__georef_map is the world map.
import * as permissions from '../lib/permissions.js';
import { createMap } from '../chora/map.js';
import * as basemaps from '../chora/basemaps.js';
import { GEOREF_WORDS as W } from '../engine/words.js';
import { TOOL_NAME, FIT_CHOICES, controlPoint, checkPoints, assess, fmtMetres, cornersOf, worldFile, projectionFile, cornerSnippet, pointsCsv, readPointsCsv, georeferenceRecord } from '../engine/georef/author.js';
import { version as toolsVersion } from '../../package.json';
import { ACCEPT, typeOf, sizeRefusal, previewSize, sha256Hex, outputNames, licenceFromForm, fitView, zoomAt, panBy, toImage, toView, onImage } from './image.js';
import { georefStore } from './store.js';

const RELOADING = 'plato-tools.georef.reloading';   // sessionStorage: this load follows a reload for a permission
const LAYER = 'georef-image';
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const fitName = (k) => FIT_CHOICES[k].words.split(' (')[0];
const round = (v, places) => Number(v.toFixed(places));

let root = null, state = null, store = null, mapApi = null, shown = false, styleReady = false;
let image = null;      // { file, about, url, pw, ph, own }: the image chosen, and the copy of it shown (its address, its size)
let work = { fit: 'helmert', points: [], licence: null, opacity: 0.7 };
let pending = { pixel: null, geo: null }, redo = null;   // a point half placed; the point being placed again (its index)
let view = { s: 1, tx: 0, ty: 0 }, viewFitted = false;
let fitted = null, problem = null, fitSeq = 0, taking = 0, overlayUrl = null, putBack = null, phase = 'empty', loaded = false;
const $ = (id) => root.querySelector(`#georef-${id}`);

const html = () => `
  <p class="georef-lede">${esc(W.lede)}</p>
  <p id="georef-status" class="georef-status" role="status" aria-live="polite"></p>
  <p id="georef-error" class="warn" role="alert" hidden></p>
  <div id="georef-choose">
    <label class="drop georef-drop" id="georef-drop">
      <input type="file" id="georef-file" accept="${ACCEPT}">
      <span>${esc(W.choose[0])}<u>${esc(W.choose[1])}</u>${esc(W.choose[2])}</span>
      <small>${esc(W.chooseSmall)}</small>
    </label>
    <p class="note georef-whg-note">${esc(W.whgNote)}</p>
    <p id="georef-whg" class="georef-whg" hidden></p>
  </div>
  <div id="georef-work" hidden>
    <p class="georef-image-line"><span id="georef-image-line"></span> <button type="button" id="georef-forget">${esc(W.forget)}</button></p>
    <p id="georef-kept-warning" class="warn" hidden></p>
    <p id="georef-next" class="georef-next"><span id="georef-next-words"></span> <button type="button" id="georef-cancel" class="link" hidden>${esc(W.cancelPending)}</button></p>
    <div class="georef-panes">
      <div class="georef-pane">
        <h3 id="georef-image-h">${esc(W.imagePane)}</h3>
        <p class="georef-tools"><button type="button" id="georef-zoom-in">${esc(W.zoomIn)}</button> <button type="button" id="georef-zoom-out">${esc(W.zoomOut)}</button> <button type="button" id="georef-zoom-fit">${esc(W.zoomFit)}</button> <button type="button" id="georef-image-centre" aria-label="${esc(W.atCentreImage)}">${esc(W.atCentre)}</button></p>
        <div id="georef-image-view" class="georef-view" tabindex="0" role="group" aria-labelledby="georef-image-h" aria-describedby="georef-image-help">
          <div id="georef-stage" class="georef-stage"><img id="georef-img" alt="" draggable="false"></div>
          <div id="georef-image-marks" class="georef-marks" aria-hidden="true"></div>
          <span class="georef-cross" aria-hidden="true"></span>
        </div>
        <p id="georef-image-help" class="note">${esc(W.imageHelp)}</p>
      </div>
      <div class="georef-pane">
        <h3 id="georef-world-h">${esc(W.worldPane)}</h3>
        <p class="georef-tools"><button type="button" id="georef-map-centre" aria-label="${esc(W.atCentreWorld)}">${esc(W.atCentre)}</button> <button type="button" id="georef-map-fit" disabled>${esc(W.zoomFit)}</button>
          <label for="georef-opacity">${esc(W.opacity)}</label> <input type="range" id="georef-opacity" min="0" max="100" step="5" value="70"></p>
        <div class="georef-view georef-mapwrap" role="group" aria-labelledby="georef-world-h" aria-describedby="georef-world-help">
          <div id="georef-map"></div>
          <div id="georef-map-marks" class="georef-marks" aria-hidden="true"></div>
          <span class="georef-cross" aria-hidden="true"></span>
        </div>
        <p id="georef-world-help" class="note">${esc(W.worldHelp)}</p>
      </div>
    </div>
    <details id="georef-numbers" class="georef-numbers"><summary>${esc(W.numbers)}</summary>
      <form id="georef-numbers-form">
        <p class="note">${esc(W.numbersHelp)}</p>
        <p class="georef-fields">
          <label>${esc(W.pixelX)} <input id="georef-n-x" inputmode="decimal" size="9" autocomplete="off"></label>
          <label>${esc(W.pixelY)} <input id="georef-n-y" inputmode="decimal" size="9" autocomplete="off"></label>
          <label>${esc(W.longitude)} <input id="georef-n-lon" inputmode="decimal" size="12" autocomplete="off"></label>
          <label>${esc(W.latitude)} <input id="georef-n-lat" inputmode="decimal" size="12" autocomplete="off"></label>
          <button type="submit">${esc(W.add)}</button>
        </p>
        <p id="georef-n-error" class="warn" role="alert" hidden></p>
      </form>
    </details>
    <fieldset class="georef-fit-choice"><legend>${esc(W.fit)}</legend>
      ${Object.entries(FIT_CHOICES).map(([k, c]) => `<label><input type="radio" name="georef-fit" value="${k}"> ${esc(c.words)}</label>`).join(' ')}
    </fieldset>
    <p id="georef-fit-line" class="georef-fit-line"></p>
    <ul id="georef-flags" class="georef-flags"></ul>
    <table id="georef-points" class="georef-points">
      <caption>${esc(W.table.caption)}</caption>
      <thead><tr><th scope="col">${esc(W.table.point)}</th><th scope="col">${esc(W.table.pixel)}</th><th scope="col">${esc(W.table.geo)}</th><th scope="col">${esc(W.table.miss)}</th><th scope="col">${esc(W.table.loo)}</th><th scope="col"><span class="visually-hidden">${esc(W.table.again)}, ${esc(W.table.remove)}</span></th></tr></thead>
      <tbody></tbody>
    </table>
    <section class="georef-outputs" aria-labelledby="georef-out-h">
      <h3 id="georef-out-h">${esc(W.outputs)}</h3>
      <p class="note">${esc(W.outputsNote)} <span id="georef-need-fit">${esc(W.needFit)}</span></p>
      <p class="georef-out-buttons">
        <button type="button" data-out="csv" data-tip="${esc(W.outTip.csv)}">${esc(W.out.csv)}</button>
        <button type="button" data-out="record" data-tip="${esc(W.outTip.record)}">${esc(W.out.record)}</button>
        <button type="button" data-out="world" data-tip="${esc(W.outTip.world)}"></button>
        <button type="button" data-out="prj" data-tip="${esc(W.outTip.prj)}">${esc(W.out.prj)}</button>
        <button type="button" data-out="corners" data-tip="${esc(W.outTip.corners)}">${esc(W.out.corners)}</button>
      </p>
      <p id="georef-licence-line" class="georef-licence-line" hidden><span id="georef-licence-words"></span> <button type="button" id="georef-licence-change" class="link">${esc(W.licence.change)}</button></p>
      <form id="georef-licence-form" class="georef-licence" hidden>
        <p>${esc(W.licence.ask)}</p>
        <p><button type="button" id="georef-licence-pd" class="primary">${esc(W.licence.publicDomain)}</button></p>
        <p>${esc(W.licence.or)}</p>
        <p class="georef-fields">
          <label>${esc(W.licence.licence)} <input id="georef-licence-text" maxlength="300" size="28" autocomplete="off"></label>
          <label>${esc(W.licence.attribution)} <input id="georef-licence-credit" maxlength="300" size="28" autocomplete="off"></label>
          <button type="submit">${esc(W.licence.use)}</button> <button type="button" id="georef-licence-cancel">${esc(W.licence.cancel)}</button>
        </p>
        <p id="georef-licence-error" class="warn" role="alert" hidden></p>
      </form>
      <p class="georef-import"><label class="file-link">${esc(W.importCsv)} <input type="file" id="georef-import" accept=".csv,text/csv,text/plain"></label> <button type="button" id="georef-put-back" class="link" hidden>${esc(W.putBack)}</button></p>
      <p id="georef-import-error" class="warn" role="alert" hidden></p>
    </section>
  </div>`;

// ---- Saying, and the state the checks read ---------------------------------------------------------
function say(text) { $('status').textContent = text; state.said = text; }
function refuse(text) { const e = $('error'); e.textContent = text; e.hidden = !text; state.error = text || null; }
function publish() {
  Object.assign(state, {
    phase: loaded ? phase : 'loading', tool: TOOL_NAME, shown,
    image: image ? { ...image.about, previewWidth: image.pw, previewHeight: image.ph } : null,
    fit: work.fit, points: work.points.map((p) => ({ ...p, pixel: [...p.pixel], geo: [...p.geo] })), licence: work.licence, opacity: work.opacity,
    pending: { pixel: pending.pixel, geo: pending.geo }, redo,
    result: fitted ? { rmsMetres: fitted.rmsMetres, maxMetres: fitted.maxMetres, worst: fitted.worst, worstByLoo: fitted.worstByLoo, metres: [...fitted.metres], loo: [...fitted.loo], flags: [...fitted.flags], corners: cornersOf(fitted) } : null,
    problem, view: { ...view },
  });
}
const keep = () => { if (image) store.keepWork(image.about.sha256, work).then((ok) => { state.workKept = ok; }); };

// ---- The image -------------------------------------------------------------------------------------
/** Take `file` as the map image: checked, decoded once, its copy for the screen made, and kept. `restored`: what the store gave back. */
async function take(file, restored = null) {
  const seq = ++taking, before = phase;
  const stop = (text) => { if (seq !== taking) return; phase = before; refuse(text); say(''); publish(); };
  refuse('');
  const type = typeOf(file);
  if (!type) { stop(W.notImage(file.name)); return; }
  phase = 'reading'; say(W.reading(file.name)); publish();
  let bitmap;
  try { bitmap = await createImageBitmap(file); } catch { stop(W.undecodable(file.name)); return; }
  const { width, height } = bitmap;
  const no = sizeRefusal(width, height);
  if (no) { bitmap.close(); stop(no); return; }
  const size = previewSize(width, height);
  let copy = file;
  if (size.scale !== 1) {
    try {
      const c = document.createElement('canvas');
      c.width = size.width; c.height = size.height;
      c.getContext('2d').drawImage(bitmap, 0, 0, size.width, size.height);
      copy = await new Promise((done) => c.toBlob(done, type === 'image/png' ? 'image/png' : 'image/jpeg', 0.92));
      c.width = c.height = 0;
    } catch { copy = null; }
  }
  bitmap.close();
  if (!copy) { stop(W.undecodable(file.name)); return; }
  let sha256;
  try { sha256 = await sha256Hex(file); } catch { stop(W.undecodable(file.name)); return; }
  if (seq !== taking) return;
  // What the store gave back is the image it described, or it is not used.
  if (restored && (restored.about.sha256 !== sha256 || restored.about.width !== width || restored.about.height !== height)) { await store.forget(); phase = 'empty'; say(''); publish(); return; }
  let kept = 'kept';
  if (!restored) kept = await store.keepImage(file, { type, sha256, width, height });
  if (seq !== taking) return;
  if (image) URL.revokeObjectURL(image.url);
  const about = restored ? restored.about : { name: file.name, size: file.size, type, sha256, width, height, chosen: new Date().toISOString() };
  image = { file, about, url: URL.createObjectURL(copy), pw: size.width, ph: size.height };
  work = restored ? restored.work : { fit: 'helmert', points: [], licence: null, opacity: 0.7 };
  pending = { pixel: null, geo: null }; redo = null; putBack = null; fitted = null; problem = null; viewFitted = false; overlayUrl = null;
  state.kept = kept; state.workKept = null;
  const warn = $('kept-warning');
  warn.hidden = kept === 'kept'; warn.textContent = kept === 'kept' ? '' : W.notKept(kept);
  phase = 'ready';
  showWork();
  say(restored ? W.back(about.name, work.points.length) : W.read(about.name));
  await refit({ show: true });
}
function showWork() {
  const has = !!image;
  $('work').hidden = !has; $('choose').classList.toggle('georef-has-image', has);
  if (!has) { publish(); return; }
  const a = image.about;
  $('image-line').textContent = W.imageLine({ ...a, shown: image.pw === a.width ? null : [image.pw, image.ph] });
  const img = $('img');
  img.width = image.pw; img.height = image.ph; img.src = image.url;
  for (const r of root.querySelectorAll('input[name="georef-fit"]')) r.checked = r.value === work.fit;
  $('opacity').value = String(Math.round(work.opacity * 100));
  root.querySelector('button[data-out="world"]').textContent = W.out.world(outputNames(a.name).worldExtension);
  ensureMap();
  if (shown) layout();
  render();
}
/** The view given its size (it has none while the tool is hidden): the whole image the first time, the world map told. */
function layout() {
  if (!image) return;
  // The view's inside (its border is not part of it): what the image is placed in, and what a click is measured from.
  const box = $('image-view');
  if (box.clientWidth && box.clientHeight && !viewFitted) { view = fitView(box.clientWidth, box.clientHeight, image.pw, image.ph); viewFitted = true; }
  mapApi?.map.resize();
  drawView();
}
function drawView() {
  $('stage').style.transform = `translate(${view.tx}px, ${view.ty}px) scale(${view.s})`;
  drawMarks();
  state.view = { ...view };
}
const kx = () => image.about.width / image.pw, ky = () => image.about.height / image.ph;
function mark(n, cls) { const m = document.createElement('span'); m.className = `georef-mark ${cls || ''}`.trim(); m.textContent = n; return m; }
function drawMarks() {
  if (!image) return;
  const on = $('image-marks'), items = work.points.map((p, i) => [p.pixel, String(i + 1), i === redo ? 'again' : fitted?.worstByLoo === i && doubted() ? 'doubt' : '']);
  if (pending.pixel) items.push([pending.pixel, '+', 'new']);
  on.replaceChildren(...items.map(([px, n, cls]) => {
    const m = mark(n, cls), [x, y] = toView(view, px[0] / kx(), px[1] / ky());
    m.style.left = `${x}px`; m.style.top = `${y}px`; return m;
  }));
  drawMapMarks();
}
function drawMapMarks() {
  const m = mapApi?.map, on = $('map-marks');
  if (!m || mapApi.none || !image) { on.replaceChildren(); return; }
  const items = work.points.map((p, i) => [p.geo, String(i + 1), i === redo ? 'again' : fitted?.worstByLoo === i && doubted() ? 'doubt' : '']);
  if (pending.geo) items.push([pending.geo, '+', 'new']);
  on.replaceChildren(...items.map(([geo, n, cls]) => {
    const el = mark(n, cls), at = m.project(geo);
    el.style.left = `${at.x}px`; el.style.top = `${at.y}px`; return el;
  }));
}
/** Whether the fit names a point to doubt (author.js, assess: its flag, not merely the largest miss). */
const doubted = () => !!fitted && fitted.flags.some((t) => /is the point to doubt/.test(t));

// ---- Placing points --------------------------------------------------------------------------------
/** A place marked on the image, at (x, y) of its view. */
function markImage(x, y) {
  if (!image) return;
  const p = toImage(view, x, y);
  if (!onImage(p, image.pw, image.ph)) return;
  pending.pixel = [round(Math.min(image.about.width, Math.max(0, p[0] * kx())), 2), round(Math.min(image.about.height, Math.max(0, p[1] * ky())), 2)];
  half();
}
/** A place marked on the world map. */
function markWorld(lng, lat) {
  if (!image) return;
  const lon = ((((lng + 180) % 360) + 360) % 360) - 180;
  pending.geo = [round(lon, 7), round(lat, 7)];
  half();
}
function half() {
  if (pending.pixel && pending.geo) { add({ pixel: pending.pixel, geo: pending.geo, origin: 'clicked' }, redo); return; }
  render();
}
/** Add a control point, or put it in place of point `at`; false, with why said in `errorEl`, when it is not one. */
function add(p, at = null, errorEl = null) {
  let made;
  try { made = controlPoint(p, image.about); } catch (e) {
    if (errorEl) { errorEl.textContent = e.message; errorEl.hidden = false; } else refuse(e.message);
    pending = { pixel: null, geo: null }; render(); return false;
  }
  refuse('');
  if (at !== null && work.points[at]) { work.points[at] = { ...work.points[at], ...made }; say(W.replaced(at + 1)); }
  else { work.points.push(made); say(W.added(work.points.length)); }
  pending = { pixel: null, geo: null }; redo = null; putBack = null;
  keep();
  refit({ show: work.points.length === FIT_CHOICES[work.fit].min });
  return true;
}
function removePoint(i) {
  work.points.splice(i, 1);
  if (redo !== null) redo = null;
  putBack = null;
  say(W.deleted(i + 1)); keep(); refit();
}

// ---- The fit ---------------------------------------------------------------------------------------
async function refit({ show = false } = {}) {
  const seq = ++fitSeq, points = work.points.map((p) => ({ ...p }));
  let got = null, why = null;
  if (points.length) {
    const problems = checkPoints(points, work.fit);
    if (problems.length) why = problems[0];
    else try { got = await assess(points, { width: image.about.width, height: image.about.height, fit: work.fit }); } catch (e) { why = String(e?.message || e); }
  }
  if (seq !== fitSeq || !image) return;
  fitted = got; problem = why;
  render();
  drawOverlay();
  if (show && fitted) showWhole();
  state.fits = (state.fits || 0) + 1;
}
function corners() {
  if (!fitted) return null;
  const c = cornersOf(fitted);
  return c.every(([lon, lat]) => Number.isFinite(lon) && Number.isFinite(lat) && Math.abs(lat) < 85.05 && Math.abs(lon) <= 360) ? c : null;
}
/** The image drawn on the world map where the fit puts it: MapLibre's image source, its four corners the fit's, which is exact for these fits. */
function drawOverlay() {
  const m = mapApi?.map;
  if (!m || mapApi.none || !styleReady) { state.overlay = null; return; }
  const c = image ? corners() : null;
  try {
    if (!c || overlayUrl !== image.url) {
      if (m.getLayer(LAYER)) m.removeLayer(LAYER);
      if (m.getSource(LAYER)) m.removeSource(LAYER);
      overlayUrl = null;
    }
    if (!c) { state.overlay = null; return; }
    if (m.getSource(LAYER)) m.getSource(LAYER).setCoordinates(c);
    else {
      m.addSource(LAYER, { type: 'image', url: image.url, coordinates: c });
      m.addLayer({ id: LAYER, type: 'raster', source: LAYER, paint: { 'raster-opacity': work.opacity, 'raster-fade-duration': 0 } });
      overlayUrl = image.url;
    }
    m.setPaintProperty(LAYER, 'raster-opacity', work.opacity);
    state.overlay = { corners: c, opacity: work.opacity };
  } catch (e) { console.warn('The map image could not be drawn on the world map:', e?.message || e); state.overlay = null; }
}
function showWhole() {
  const c = corners();
  if (!c || !mapApi || mapApi.none) return;
  const lons = c.map((p) => p[0]), lats = c.map((p) => p[1]);
  mapApi.fit([Math.min(...lons), Math.min(...lats), Math.max(...lons), Math.max(...lats)], 17);
}
function ensureMap() {
  if (mapApi) return;
  mapApi = createMap($('map'), { state, onPlaceClick: () => {}, onNoMap: noWorldMap });
  if (mapApi.none) { noWorldMap(); return; }
  window.__georef_map = mapApi.map;
  mapApi.onStyleLoad(() => { styleReady = true; overlayUrl = null; drawOverlay(); drawMapMarks(); });
  mapApi.map.on('click', (e) => markWorld(e.lngLat.lng, e.lngLat.lat));
  mapApi.map.on('move', drawMapMarks);
  basemaps.styleFor(basemaps.builtIn().find((b) => b.local)).then((style) => mapApi.setStyle(style)).catch((e) => { state.mapError = String(e?.message || e); noWorldMap(); });
}
function noWorldMap() {
  state.noMap = true;
  const box = $('map');
  if (box && !box.querySelector('.no-map-said')) { const p = document.createElement('p'); p.className = 'no-map-said'; p.textContent = W.noMap; box.replaceChildren(p); }
  for (const id of ['map-centre', 'map-fit', 'opacity']) $(id).disabled = true;
}

// ---- What is shown ---------------------------------------------------------------------------------
function render() {
  if (!image) { publish(); return; }
  const n = work.points.length;
  $('next-words').textContent = redo !== null ? W.next.redo(redo + 1) : pending.pixel ? W.next.pixel : pending.geo ? W.next.geo : W.next.none;
  $('cancel').hidden = !(pending.pixel || pending.geo || redo !== null);
  // The fit, in a sentence; what stops it, or what to doubt, below.
  const line = $('fit-line');
  if (fitted) {
    const exact = n === FIT_CHOICES[work.fit].min;
    line.textContent = `${exact ? W.exact({ fit: fitName(work.fit), n }) : W.fitted({ fit: fitName(work.fit), n, rms: fmtMetres(fitted.rmsMetres), max: fmtMetres(fitted.maxMetres), worst: fitted.worst + 1 })} ${corners() ? W.shown : W.notShown}`;
  } else line.textContent = problem || W.noFit;
  line.classList.toggle('warn', !fitted && !!problem);
  $('flags').replaceChildren(...(fitted ? fitted.flags : []).map((t) => { const li = document.createElement('li'); li.textContent = t; return li; }));
  // The points.
  const cell = (text, cls) => { const td = document.createElement('td'); td.textContent = text; if (cls) td.className = cls; return td; };
  const rows = work.points.map((p, i) => {
    const tr = document.createElement('tr'), doubt = fitted?.worstByLoo === i && doubted();
    tr.dataset.point = String(i + 1);
    if (doubt) tr.dataset.doubt = '';
    if (i === redo) tr.dataset.again = '';
    const th = document.createElement('th'); th.scope = 'row'; th.textContent = String(i + 1);
    if (doubt) { const b = document.createElement('strong'); b.className = 'georef-doubt'; b.textContent = ` ${W.table.doubt}`; th.append(b); }
    const loo = fitted ? fitted.loo[i] : null;
    const act = document.createElement('td'); act.className = 'georef-acts';
    for (const [what, words] of [['again', W.table.again], ['remove', W.table.remove]]) {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'link'; b.dataset.act = what; b.textContent = words;
      b.setAttribute('aria-label', `${words}: ${W.table.point.toLowerCase()} ${i + 1}`);
      act.append(b, ' ');
    }
    tr.append(th, cell(`${p.pixel[0]}, ${p.pixel[1]}`), cell(`${p.geo[0]}, ${p.geo[1]}`), cell(fitted ? fmtMetres(fitted.metres[i]) : W.table.dash, 'num'),
      cell(loo === null || loo === undefined ? W.table.dash : fmtMetres(loo), 'num'), act);
    return tr;
  });
  if (!rows.length) { const tr = document.createElement('tr'), td = cell(W.table.none, 'muted'); td.colSpan = 6; tr.append(td); rows.push(tr); }
  $('points').tBodies[0].replaceChildren(...rows);
  // The outputs: the control points as soon as there is one; the rest need the fit.
  for (const b of root.querySelectorAll('button[data-out]')) b.disabled = b.dataset.out === 'csv' ? !n : !fitted;
  $('need-fit').hidden = !!fitted;
  $('map-fit').disabled = !corners() || !!mapApi?.none;
  $('put-back').hidden = !putBack;
  const l = work.licence;
  $('licence-line').hidden = !l || !$('licence-form').hidden;
  $('licence-words').textContent = l ? W.licence.line(l) : '';
  drawMarks();
  publish();
}

// ---- The outputs -----------------------------------------------------------------------------------
/** Save text made in the page: to disk where the browser has a save dialogue, else as a download (as the page's saveBlob does). */
async function saveText(text, name, type) {
  const blob = new Blob([text], { type });
  if (window.showSaveFilePicker && !window.__plato_forceDownload) {
    try {
      const h = await window.showSaveFilePicker({ suggestedName: name });
      const w = await h.createWritable(); await w.write(blob); await w.close();
      return true;
    } catch (e) { if (e.name === 'AbortError') return false; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name; a.rel = 'noopener'; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  return true;
}
let afterLicence = false;
async function output(kind) {
  if (!image || (kind === 'csv' ? !work.points.length : !fitted)) return;
  const names = outputNames(image.about.name);
  let text, type = 'text/plain';
  if (kind === 'csv') { text = pointsCsv(work.points); type = 'text/csv'; }
  else if (kind === 'world') text = worldFile(fitted);
  else if (kind === 'prj') text = projectionFile();
  else if (kind === 'corners') { text = cornerSnippet(fitted); type = 'application/json'; }
  else if (kind === 'record') {
    // The image's licence, asked once for this map, before its record is first written.
    if (!work.licence) { afterLicence = true; askLicence(); return; }
    text = JSON.stringify(georeferenceRecord(work.points, fitted, { image: { name: image.about.name, sha256: image.about.sha256 }, licence: work.licence.licence, attribution: work.licence.attribution ?? null, version: toolsVersion }), null, 2) + '\n';
    type = 'application/json';
  } else return;
  if (await saveText(text, names[kind], type)) { say(W.saved(names[kind])); state.lastOutput = { kind, name: names[kind] }; }
}
function askLicence() {
  const l = work.licence;
  $('licence-text').value = l && l.licence !== W.licence.publicDomainValue ? l.licence : '';
  $('licence-credit').value = l?.attribution || '';
  $('licence-error').hidden = true;
  $('licence-form').hidden = false; $('licence-line').hidden = true;
  $('licence-pd').focus();
}
function licenceGiven(l) {
  if (l.error) { const e = $('licence-error'); e.textContent = l.error; e.hidden = false; return; }
  work.licence = l; keep();
  $('licence-form').hidden = true;
  render();
  if (afterLicence) { afterLicence = false; output('record'); }
}
async function importCsv(file) {
  const said = $('import-error');
  said.hidden = true;
  let points;
  try { points = readPointsCsv(await file.text(), image.about); } catch (e) { said.textContent = String(e?.message || e); said.hidden = false; return; }
  const had = work.points;
  work.points = points; pending = { pixel: null, geo: null }; redo = null;
  putBack = had.length ? had : null;
  say(W.imported(points.length, file.name, had.length));
  keep();
  await refit({ show: true });
}
async function forget() {
  taking++; fitSeq++;
  await store.forget();
  if (image) URL.revokeObjectURL(image.url);
  image = null; fitted = null; problem = null; pending = { pixel: null, geo: null }; redo = null; putBack = null;
  work = { fit: 'helmert', points: [], licence: null, opacity: 0.7 };
  drawOverlay();
  $('img').removeAttribute('src');
  $('licence-form').hidden = true;
  phase = 'empty'; state.kept = null; state.workKept = null;
  refuse(''); showWork(); say(W.forgotten);
  $('file').focus();
}

// ---- The page's events -----------------------------------------------------------------------------
function listen() {
  const drop = $('drop');
  const chosen = (list) => { const files = [...list]; if (!files.length) return; take(files[0]).then(() => { if (files.length > 1 && phase === 'ready' && !state.error) refuse(W.oneImage); }); };
  $('file').onchange = (e) => { chosen(e.target.files); e.target.value = ''; };
  drop.ondragover = (e) => { e.preventDefault(); drop.classList.add('over'); };
  drop.ondragleave = () => drop.classList.remove('over');
  drop.ondrop = (e) => { e.preventDefault(); drop.classList.remove('over'); chosen(e.dataTransfer.files); };
  $('forget').onclick = forget;
  $('cancel').onclick = () => { pending = { pixel: null, geo: null }; redo = null; render(); };

  // The image: a click marks, a drag moves, the wheel zooms about the pointer; and the keyboard does each.
  const box = $('image-view');
  let down = null;
  const at = (e) => { const r = box.getBoundingClientRect(); return [e.clientX - r.left - box.clientLeft, e.clientY - r.top - box.clientTop]; };
  box.addEventListener('pointerdown', (e) => { if (e.button) return; const [x, y] = at(e); down = { x, y, moved: false, id: e.pointerId }; box.setPointerCapture?.(e.pointerId); });
  box.addEventListener('pointermove', (e) => {
    if (!down || e.pointerId !== down.id) return;
    const [x, y] = at(e);
    if (!down.moved && Math.hypot(x - down.x, y - down.y) < 4) return;
    view = panBy(view, x - (down.moved ? down.lx : down.x), y - (down.moved ? down.ly : down.y));
    down.moved = true; down.lx = x; down.ly = y; box.classList.add('dragging'); drawView();
  });
  const up = (e) => {
    if (!down || e.pointerId !== down.id) return;
    const d = down; down = null; box.classList.remove('dragging');
    if (!d.moved && e.type === 'pointerup') { const [x, y] = at(e); markImage(x, y); }
  };
  box.addEventListener('pointerup', up); box.addEventListener('pointercancel', up);
  box.addEventListener('wheel', (e) => { e.preventDefault(); const [x, y] = at(e); view = zoomAt(view, Math.exp(-e.deltaY * 0.0015), x, y); drawView(); }, { passive: false });
  const centre = () => [box.clientWidth / 2, box.clientHeight / 2];
  const zoom = (f) => { view = zoomAt(view, f, ...centre()); drawView(); };
  box.addEventListener('keydown', (e) => {
    const step = e.shiftKey ? 120 : 40;
    const moves = { ArrowLeft: [step, 0], ArrowRight: [-step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] };
    if (moves[e.key]) { view = panBy(view, ...moves[e.key]); drawView(); }
    else if (e.key === '+' || e.key === '=') zoom(1.25);
    else if (e.key === '-' || e.key === '_') zoom(0.8);
    else if (e.key === 'Enter' || e.key === ' ') markImage(...centre());
    else return;
    e.preventDefault();
  });
  $('zoom-in').onclick = () => zoom(1.25);
  $('zoom-out').onclick = () => zoom(0.8);
  $('zoom-fit').onclick = () => { viewFitted = false; layout(); };
  $('image-centre').onclick = () => markImage(...centre());
  $('map-centre').onclick = () => { const c = mapApi?.map.getCenter(); if (c && !mapApi.none) markWorld(c.lng, c.lat); };
  $('map-fit').onclick = showWhole;
  $('opacity').oninput = (e) => { work.opacity = Number(e.target.value) / 100; drawOverlay(); publish(); };
  $('opacity').onchange = keep;

  $('numbers-form').onsubmit = (e) => {
    e.preventDefault();
    const said = $('n-error'), read = (id) => { const t = $(id).value.trim().replace(',', '.'); return t === '' ? NaN : Number(t); };
    const v = ['n-x', 'n-y', 'n-lon', 'n-lat'].map(read);
    if (!v.every(Number.isFinite)) { said.textContent = W.numbersBad; said.hidden = false; return; }
    said.hidden = true;
    // Kept to the figures a click is kept to: a hundredth of a pixel, and seven places of a degree (about a centimetre).
    if (add({ pixel: [round(v[0], 2), round(v[1], 2)], geo: [round(v[2], 7), round(v[3], 7)], origin: 'clicked' }, null, said)) for (const id of ['n-x', 'n-y', 'n-lon', 'n-lat']) $(id).value = '';
  };
  root.addEventListener('change', (e) => {
    if (e.target.name === 'georef-fit' && e.target.checked && Object.hasOwn(FIT_CHOICES, e.target.value)) { work.fit = e.target.value; keep(); refit(); }
  });
  $('points').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-act]');
    if (!b) return;
    const i = Number(b.closest('tr').dataset.point) - 1;
    if (b.dataset.act === 'remove') removePoint(i);
    else { redo = i; pending = { pixel: null, geo: null }; render(); $('image-view').focus(); }
  });
  root.querySelector('.georef-out-buttons').addEventListener('click', (e) => { const b = e.target.closest('button[data-out]'); if (b && !b.disabled) output(b.dataset.out); });
  $('licence-change').onclick = () => { afterLicence = false; askLicence(); };
  $('licence-pd').onclick = () => licenceGiven({ licence: W.licence.publicDomainValue });
  $('licence-form').onsubmit = (e) => { e.preventDefault(); licenceGiven(licenceFromForm($('licence-text').value, $('licence-credit').value)); };
  $('licence-cancel').onclick = () => { afterLicence = false; $('licence-form').hidden = true; render(); };
  $('import').onchange = (e) => { const f = e.target.files[0]; e.target.value = ''; if (f && image) importCsv(f); };
  $('put-back').onclick = () => { if (!putBack) return; work.points = putBack; putBack = null; keep(); refit({ show: true }); };
  window.addEventListener('resize', () => { if (shown) drawView(); });
}

/**
 * Mount the tool in `rootEl` (once in a page): { show(), hide() }. What was kept in this browser, if
 * working data is kept (or this load follows a reload for a permission), is taken up again.
 */
export function mountGeoref(rootEl) {
  if (root) throw new Error('The tool is mounted once in a page.');
  root = rootEl;
  state = (window.__georef = { phase: 'loading', tool: TOOL_NAME, image: null, points: [], result: null, mapReadyCount: 0, overlay: null });
  store = georefStore();
  root.innerHTML = html();
  listen();
  // The World Historical Gazetteer's permission, as a note only: the name route that needs it is to come.
  try { permissions.needs($('whg'), 'gazetteer', 'whg'); } catch { /* no line: the note stands alone */ }
  // A reload for a permission keeps the map and its points (they are kept already); a point half placed is said to be lost.
  permissions.onBeforeReload(async () => {
    if (!image) return;
    await store.settled();
    try { sessionStorage.setItem(RELOADING, '1'); } catch { /* storage refused: kept only if working data is */ }
  }, { loses: () => (shown && (pending.pixel || pending.geo) ? W.reloadLoses : null) });
  permissions.onChange?.(() => { if (!permissions.keepWorkingData() && !image) store.forget(); });
  let reloaded = false;
  try { reloaded = sessionStorage.getItem(RELOADING) === '1'; sessionStorage.removeItem(RELOADING); } catch { /* storage refused */ }
  const started = (async () => {
    // The user keeps no working data between visits: what was kept goes, unless this load is the reload a permission asked for.
    if (!permissions.keepWorkingData() && !reloaded) { await store.forget(); return; }
    const kept = await store.read().catch(() => null);
    if (kept && !image && phase !== 'reading') await take(kept.file, kept);
  })().catch(() => {}).then(() => { loaded = true; publish(); });
  return {
    show() { shown = true; started.then(() => { if (shown) layout(); }); layout(); publish(); },
    hide() { shown = false; publish(); },
    started,
  };
}
