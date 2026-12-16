// The map-image tool, its page (slice 1, docs/plans/georeference-a-map.md, 13.3): a local image of a map
// placed on the world map by control points clicked on both.
//
// Loaded, with the map libraries, the first time the tool is opened (src/app.js, openGeoref), and mounted
// once into #georef-root; shown and hidden after that. The pure part is src/engine/georef/author.js (the
// fit, its errors in metres, the text outputs) and src/georef/image.js (sizes, the view, names); what is
// kept is src/georef/store.js. The world map is Chora's (src/chora/map.js, createMap), and the image never leaves
// the browser.
//
// The background map is chosen as Chora's is, from the same basemaps and with the same choice kept (src/chora/
// basemaps.js, which keeps it in this browser as 'chora-basemap'): this site's own Natural Earth unless another is chosen, and another
// only once its site is allowed in Permissions (a "Needs permission" line; the reload that allowing asks for keeps
// the image and its points). Until then the world map is on Natural Earth and says so, and nothing is asked of the
// other site: every request the map makes goes through the permissions' guard (createMap's transformRequest), under
// the page's own policy. The page says in words which background map it is on, where its detail comes from and
// what is owed for it (src/georef/basemap-choice.js has the pure part).
//
// The image is decoded once, to learn its size and to make the copy shown (at most 3,840 pixels on its
// long side); positions are kept in the pixels of the image itself, measured from its top left corner.
// It is decoded and shown AS STORED: a camera's note to show a photograph turned (EXIF orientation) is not
// followed, here or on the world map, because the file's own grid is the one a GIS reads; when a JPEG, PNG or WebP carries
// such a note the page says so (orientation.js: browsers turn the picture whatever they are told, so it is turned back).
// The image and the control points are kept in the browser's private storage from the first click, so
// that a reload (which allowing a permission asks for) loses nothing. window.__georef is the tool's
// state, for the browser checks; window.__georef_map is the world map.
//
// The name route (the plan's 4.3 and 14.2; its pure part is src/engine/georef/name-route.js): a place clicked
// on the image may be found by its name in the World Historical Gazetteer in place of a click on the world
// map. It asks only through what the page gives it (`host`, from src/app.js): the page's one WHG lookup (one
// queue, whoever asks, made with permissions.fetch) and the Scope in force (the workflow's, else this tab's:
// src/scope-page.js), which is edited in the page's own Scope editor. With no Where in the Scope nothing is
// sent. The token is its one keeper's (permissions.token), shown by the shared token field, and is never read
// here but to know that there is one. This module itself makes no request.
//
// The proposals from the fit so far (the plan's 14.4; pure part src/engine/georef/propose.js): once two points or
// more are placed, the candidates of a name are listed with those nearer to where the fit puts the clicked pixel
// higher. It is a re-sort, here, of the answer the gazetteer already gave: nothing more is asked of it, and the
// answers are kept in memory only (createProposalCache), never written anywhere. Nothing is chosen for the user.
//
// The control points as a PLATO dataset, and that as Linked Places Format (src/engine/georef/dataset.js), are
// checked against PLATO's rules before anything is written (src/georef/rules.js: in a worker, started at the first such save).
//
// Slice 2 (the plan's 13.3): a third fit, the thin plate spline, which bends the image to pass through every point.
// What the world map shows is always the fit itself: for Helmert and affine MapLibre's image source at the image's
// four corners, which is exact for them; for the spline the copy shown warped here, through the same forward mesh
// as the tiles (src/engine/georef/warp.js), into a picture whose sides run east and north, given to MapLibre as a
// canvas source at that picture's corners (two triangles are then exact again). A fit that folds the image over on
// itself is said, where, in words and by a mark on the image, and no tiles are made from it. The web map tiles
// themselves are src/georef/tiles-panel.js's ("Make web map tiles"), and once written can be drawn on the world map
// in place of the image, read from the file (src/georef/tiles-view.js); the page says which of the two is shown.
import * as permissions from '../lib/permissions.js';
import { createMap } from '../chora/map.js';
import * as basemaps from '../chora/basemaps.js';
import { GEOREF_WORDS as W, SCOPE_WORDS as SW } from '../engine/words.js';
import { auxXml, vrtWithGcps, inspectJpeg, bandsOf, geotiffParts } from '../engine/georef/geotiff.js';
import { TOOL_NAME, FIT_CHOICES, isStraight, controlPoint, checkPoints, assess, fitIsOf, fmtMetres, cornersOf, scaleWarning, worldFile, projectionFile, cornerSnippet, pointsCsv, readPointsCsv, georeferenceRecord } from '../engine/georef/author.js';
import { NAME_LIMIT, SHOWN_AT_ONCE, PAUSE_MS, hasWhere, enoughTyped, nameQueries, answerOf, namedPoint, problemKind, widenOf, widenNote, discRadiusKm } from '../engine/georef/name-route.js';
import { seedFor, createProposalCache, nameScores, cacheParts, proposeOrder, shownOf, originOf, seedSummary } from '../engine/georef/propose.js';
import { controlPointDataset, datasetLpf, dropWords } from '../engine/georef/dataset.js';
import { load as rememberedContributor } from '../chora/contributor.js';
import { platoProblems } from './rules.js';
import { normaliseScope } from '../engine/krisis/scope.js';
import { WHG_REQUESTS_A_DAY } from '../engine/krisis/lookup.js';
import { tokenFieldHtml, giveToken, rememberToken, forgetToken, noteInput } from '../lib/token-field.js';
import { version as toolsVersion } from '../../package.json';
import { ACCEPT, typeOf, sizeRefusal, previewSize, sha256Hex, outputNames, licenceFromForm, fitView, zoomAt, panBy, toImage, toView, onImage, orientationWords } from './image.js';
import { decodeStored, kindOf } from './orientation.js';
import { tiffInWorker, cancelTiff } from './tiff-page.js';
import { georefStore } from './store.js';
import { licenceOffered, licenceConfirmed } from '../engine/georef/commons.js';   // an image from Wikimedia Commons: what it gave, to confirm (the form is ./commons-ui.js, loaded at mount)
import { forwardMesh, foldOver, previewPlan, drawMesh } from '../engine/georef/warp.js';
import { tilesPanel } from './tiles-panel.js';
import { geotiffPanel } from './geotiff-panel.js';
import { fallbackOf, detailZoom, showZoom, creditOf, aboveBasemap, VILLAGE_ZOOM } from './basemap-choice.js';
import { RELOADING, takeReloadFlag } from '../lib/georef-kept.js';   // sessionStorage: this load follows a reload for a permission (read by the page as it starts, or here)

const REQUESTS = 'plato-tools.georef.requests';     // sessionStorage: how many requests the name route has sent in this tab (a number, nothing else)
const LAYER = 'georef-image';   // the image (or, for a fit that bends, the image warped); the web map tiles read from their file have their own source and layer (tiles-view.js)
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const fitName = (k) => FIT_CHOICES[k].words.split(' (')[0];
const round = (v, places) => Number(v.toFixed(places));

let root = null, state = null, store = null, mapApi = null, shown = false, styleReady = false;
let commons = null;    // the form for a map named on Wikimedia Commons (./commons-ui.js), once it has loaded
let image = null;      // { file, about, url, pw, ph, own }: the image chosen, and the copy of it shown (its address, its size)
let work = { fit: 'helmert', points: [], licence: null, opacity: 0.7 };
let pending = { pixel: null, geo: null }, redo = null;   // a point half placed (with `identity`, a gazetteer record chosen for it, its position still to click); the point being placed again (its index)
let host = {};         // what the page gives: lookup(), onRefused(fn), scope(), editScope(from), saved(kind, name)
// The name route: its form, what was asked and what came back. `answer` is answerOf()'s; `shown` how many candidates are listed.
// `widen`: the widened search (name-route.js widenOf) whose answer is shown, or null; `scopedEmpty`: the Scope's own search found nothing, so two wider ones are OFFERED (run only by a click).
let naming = { open: false, phase: 'idle', refused: null, problem: null, answer: null, ranked: [], seed: null, shown: SHOWN_AT_ONCE, looking: null, asked: null, sent: null, widen: null, scopedEmpty: false };
let nameTimer = null, nameFlight = null, nameQueued = false, requests = 0, rankSeq = 0;
// Answers kept for the session, in memory only, by the names, the Scope as sent and the limit (never the seed): a new point only re-sorts.
const answers = createProposalCache();
const outputsSaved = new Set();
let view = { s: 1, tx: 0, ty: 0 }, viewFitted = false;
let fitDone = Promise.resolve();   // the fit being made now, or the last made: what a file written from the fit waits for (currentFit)
let fitted = null, problem = null, fitSeq = 0, taking = 0, overlayUrl = null, putBack = null, phase = 'empty', loaded = false;
// The fit's forward mesh (warp.js), and where it folds the image over (null: nowhere; a straight fit cannot). For a fit
// that bends, the copy shown warped for the world map: { of, canvas, corners, width, height }, of the fit whose key is `of`.
let mesh = null, fold = null, warped = null, warpSeq = 0, warping = null, tiles = null, gtiff = null;   // warping: the key of the fit whose warped copy is being drawn now
// The background map: the one shown; why another could not be; the pasted one chosen by a click in this load (the only
// pasted one that may be used: src/chora/basemaps.js, automatic); those listed, by id; the ids of the layers the style came with.
let shownBasemap = null, basemapError = null, chosenHere = null, listedBasemaps = new Map(), basemapSeq = 0, styleLayers = [], enforced = true;
const styleSources = new Map();   // the sources of the style shown, as the map has read them: { type, maxzoom } by id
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
    <div id="georef-replace" class="georef-replace" role="group" aria-labelledby="georef-replace-ask" hidden>
      <p id="georef-replace-ask" class="georef-replace-ask"></p>
      <p class="note">${esc(W.replace.note)}</p>
      <p class="georef-replace-acts"><button type="button" id="georef-replace-csv">${esc(W.replace.csv)}</button> <button type="button" id="georef-replace-keep" class="primary">${esc(W.replace.keep)}</button> <button type="button" id="georef-replace-go">${esc(W.replace.go)}</button></p>
      <p id="georef-replace-said" class="note" role="status" aria-live="polite"></p>
    </div>
    <div id="georef-commons" class="georef-commons"></div>
    <p class="note georef-whg-note">${esc(W.whgNote)} <span class="georef-whg-needs">${esc(W.whgNeeds)}</span></p>
    <p class="georef-whg-line"><span class="georef-whg-lead">${esc(W.whgLead)}</span> <span id="georef-whg" class="georef-whg" hidden></span></p>
  </div>
  <div id="georef-work" hidden>
    <p class="georef-image-line"><span id="georef-image-line"></span> <button type="button" id="georef-forget">${esc(W.forget)}</button></p>
    <p id="georef-turned" class="note" hidden></p>
    <p id="georef-kept-warning" class="warn" hidden></p>
    <p id="georef-next" class="georef-next" tabindex="-1"><span id="georef-next-words"></span> <button type="button" id="georef-name-open" data-tip="${esc(W.name.openTip)}" hidden>${esc(W.name.open)}</button> <button type="button" id="georef-cancel" class="link" hidden>${esc(W.cancelPending)}</button></p>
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
        <div id="georef-basemap" class="georef-basemap">
          <p id="georef-basemap-line" class="georef-basemap-line"></p>
          <p id="georef-basemap-credit" class="note"></p>
          <p id="georef-basemap-fallback" class="warn" role="status" hidden></p>
          <div id="georef-basemap-needs"></div>
          <details id="georef-basemaps"><summary>${esc(W.basemap.change)}</summary>
            <p class="note">${esc(W.basemap.chooserNote)}</p>
            <div id="georef-basemap-options"></div>
            <p class="note">${esc(W.basemap.pastedNote)}</p>
          </details>
        </div>
      </div>
    </div>
    <section id="georef-name" class="georef-name" aria-labelledby="georef-name-h" hidden>
      <h3 id="georef-name-h" tabindex="-1">${esc(W.name.heading)}</h3>
      <p class="note">${esc(W.name.lede)}</p>
      <p class="georef-name-scope"><span id="georef-name-scope"></span> <button type="button" id="georef-scope-edit" class="link"></button></p>
      <p id="georef-name-permission" hidden></p>
      <div id="georef-name-token" class="georef-name-token"></div>
      <p class="georef-fields">
        <label>${esc(W.name.label)} <input id="georef-name-label" maxlength="200" size="26" autocomplete="off" spellcheck="false"></label>
        <label>${esc(W.name.modern)} <input id="georef-name-modern" maxlength="200" size="26" autocomplete="off" spellcheck="false"></label>
        <button type="button" id="georef-name-close">${esc(W.name.close)}</button>
      </p>
      <p id="georef-name-refused" class="warn" role="alert" hidden></p>
      <p id="georef-name-said" class="georef-name-said" role="status" aria-live="polite"></p>
      <div id="georef-name-widen" class="georef-name-widen" hidden>
        <p id="georef-name-widen-offer" class="note"></p>
        <p><button type="button" id="georef-name-wide"></button> <button type="button" id="georef-name-disc"></button></p>
        <p id="georef-name-widen-fit" class="note"></p>
        <p id="georef-name-widen-said" class="note" role="status"></p>
      </div>
      <p id="georef-name-gate" class="warn" hidden>${esc(W.name.scaleGate)}</p>
      <p id="georef-name-warning" class="note" hidden>${esc(W.name.warning)}</p>
      <ol id="georef-name-found" class="georef-name-found"></ol>
      <p><button type="button" id="georef-name-more" hidden></button></p>
      <p id="georef-name-used" class="note"></p>
    </section>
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
      <div class="georef-out-block" data-tip-clear="above">
      <p class="georef-out-buttons">
        <button type="button" data-out="csv" data-tip="${esc(W.outTip.csv)}">${esc(W.out.csv)}</button>
        <button type="button" data-out="record" data-tip="${esc(W.outTip.record)}">${esc(W.out.record)}</button>
        <button type="button" data-out="world" data-tip="${esc(W.outTip.world)}"></button>
        <button type="button" data-out="prj" data-tip="${esc(W.outTip.prj)}">${esc(W.out.prj)}</button>
        <button type="button" data-out="corners" data-tip="${esc(W.outTip.corners)}">${esc(W.out.corners)}</button>
        <button type="button" data-out="aux" data-tip="${esc(W.outTip.aux)}"></button>
        <button type="button" data-out="vrt" data-tip="${esc(W.outTip.vrt)}">${esc(W.out.vrt)}</button>
        <button type="button" data-out="geotiff" data-tip="${esc(W.outTip.geotiff)}">${esc(W.out.geotiff)}</button>
      </p>
      <p id="georef-out-said" class="georef-out-said" hidden></p>
      <p id="georef-not-straight" class="note" hidden>${esc(W.spline.noStraight)}</p>
      <p id="georef-gis-note" class="note" hidden></p>
      <p class="georef-dataset"><button type="button" id="georef-dataset-save" data-tip="${esc(W.dataset.saveTip)}">${esc(W.dataset.save)}</button>
        <label data-tip="${esc(W.dataset.alsoLpfTip)}"><input type="checkbox" id="georef-dataset-lpf"> ${esc(W.dataset.alsoLpf)}</label></p>
      </div>
      <p id="georef-dataset-said" class="note" role="status" aria-live="polite" hidden></p>
      <p id="georef-dataset-error" class="warn" role="alert" hidden></p>
      <p id="georef-licence-line" class="georef-licence-line" hidden><span id="georef-licence-words"></span> <button type="button" id="georef-licence-change" class="link">${esc(W.licence.change)}</button></p>
      <form id="georef-licence-form" class="georef-licence" hidden>
        <p>${esc(W.licence.ask)}</p>
        <p id="georef-licence-from" class="note" hidden></p>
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
    ${tiles.html()}
    ${gtiff.html()}
  </div>`;

// ---- Saying, and the state the checks read ---------------------------------------------------------
function say(text) { $('status').textContent = text; state.said = text; }
function refuse(text) { const e = $('error'); e.textContent = text; e.hidden = !text; state.error = text || null; }
/**
 * Said again beside the buttons pressed (`id`: the line there), which may be a screen or two below the status line at the top of the
 * tool: the same words, shown where the eye is. Not a live region: the status line (or the error line) is the one read out.
 */
function sayBy(id, text, warn = false) { const e = $(id); if (!e) return; e.textContent = text || ''; e.hidden = !text; e.classList.toggle('warn', !!text && warn); e.classList.toggle('note', !!text && !warn); }
function publish() {
  Object.assign(state, {
    phase: loaded ? phase : 'loading', tool: TOOL_NAME, shown,
    image: image ? { ...image.about, previewWidth: image.pw, previewHeight: image.ph, orientation: image.orientation } : null,
    fit: work.fit, points: work.points.map((p) => ({ ...p, pixel: [...p.pixel], geo: [...p.geo] })), licence: work.licence, opacity: work.opacity,
    pending: { pixel: pending.pixel, geo: pending.geo, identity: pending.identity ? pending.identity.candidate.iri : null }, redo,
    // The name route, for the checks: nothing of the token, and of the request only the queries as they were sent.
    name: { open: naming.open, phase: naming.phase, refused: naming.refused, problem: naming.problem, kind: naming.answer?.kind ?? null, asked: naming.asked, sent: naming.sent,
      candidates: listed().map((c) => ({ ...c })), shown: inView().length, pinned: inView().filter((c) => c.pinned).map((c) => c.id), looking: naming.looking, seed: seedSummary(naming.seed), widen: naming.widen ? { ...naming.widen } : null, offer: naming.scopedEmpty,
      requests, cached: answers.size, gate: scaleGate(), limit: NAME_LIMIT, where: hasWhere(scopeNow()) },
    result: fitted ? { rmsMetres: fitted.rmsMetres, maxMetres: fitted.maxMetres, worst: fitted.worst, worstByLoo: fitted.worstByLoo, doubt: fitted.doubt, metres: [...fitted.metres], loo: [...fitted.loo], flags: [...fitted.flags], corners: cornersOf(fitted) } : null,
    problem, view: { ...view }, fold: fold ? { ...fold, pixel: [...fold.pixel], box: [...fold.box] } : null,
    mesh: mesh ? { n: mesh.n, of: mesh.of, cells: mesh.cells, triangles: mesh.tris.length / 3, depth: mesh.depth, worst: mesh.worst, short: mesh.short ? { ...mesh.short } : null } : null,
  });
}
const keep = () => { if (image) store.keepWork(image.about.sha256, work).then((ok) => { state.workKept = ok; }); };

// ---- The image -------------------------------------------------------------------------------------
/**
 * Take `file` as the map image: checked, decoded once, its copy for the screen made, and kept. `restored`: what the store gave back.
 * `source`: where a file fetched from Wikimedia Commons came from (commons.js, sourceFor), kept with its description. True once it is taken;
 * 'refused' when the TIFF reader itself refused it (its words are said); false for any other reason it was not taken (another file was chosen
 * meanwhile, the size, a file the browser cannot read).
 */
async function take(file, restored = null, source = null) {
  const seq = ++taking, before = phase;
  cancelTiff();                                        // a TIFF still being read for an earlier choice is ended, whatever this one is
  const stop = (text) => { if (seq !== taking) return; phase = before; refuse(text); say(''); publish(); };
  refuse('');
  // The kind is told by the file's first bytes, not its name or the type it came with (a TIFF called map.png is a TIFF); the name is believed only for a file whose bytes say nothing.
  let head = null;
  try { head = new Uint8Array(await file.slice(0, 12).arrayBuffer()); } catch { head = null; }
  const type = { jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', tiff: 'image/tiff' }[kindOf(head)] ?? typeOf(file);
  if (seq !== taking) return false;
  if (!type) { stop(W.notImage(file.name)); return; }
  phase = 'reading'; say(W.reading(file.name)); publish();
  // Decoded as stored (orientation.js): a browser turns a photograph as its EXIF note asks even when told not to, and the pixels would not be the file's.
  let bitmap, orientation = null;
  // A TIFF no browser reads is read by the tool's own reader, in a worker (tiff-page.js), and comes back as pixels as stored too; its words say why when it will not be taken.
  try { ({ bitmap, orientation } = await decodeStored(file, { tiff: tiffInWorker, onProgress: (done, total) => { if (seq === taking) say(W.tiff.reading(file.name, done, total)); } })); } catch (e) { stop(e?.words || W.undecodable(file.name)); return e?.tiffRefused ? 'refused' : false; }
  // Another choice, or "Forget this map", came while it was read: the pixels are let go before anything is made of them.
  if (seq !== taking) { bitmap.close(); return false; }
  const turned = orientation !== null && orientation !== 1;
  const { width, height } = bitmap;
  const no = sizeRefusal(width, height);
  if (no) { bitmap.close(); stop(no); return; }
  const size = previewSize(width, height);
  let copy = file;
  // A file that asks to be shown turned is never shown from its own bytes (the world map's library would turn it): the copy is drawn from the pixels as stored.
  // A TIFF is shown from a copy too (no browser but Safari shows one), on white where it is see-through, as a JPEG.
  if (size.scale !== 1 || turned || type === 'image/tiff') {
    try {
      const c = document.createElement('canvas');
      c.width = size.width; c.height = size.height;
      const g = c.getContext('2d');
      if (type === 'image/tiff') { g.fillStyle = '#fff'; g.fillRect(0, 0, size.width, size.height); }
      g.drawImage(bitmap, 0, 0, size.width, size.height);
      copy = await new Promise((done) => c.toBlob(done, type === 'image/png' ? 'image/png' : 'image/jpeg', 0.92));
      c.width = c.height = 0;
    } catch { copy = null; }
  }
  bitmap.close();
  if (!copy) { stop(W.undecodable(file.name)); return; }
  let sha256;
  try { sha256 = await sha256Hex(file); } catch { stop(W.undecodable(file.name)); return; }
  if (seq !== taking) return;
  // A run in hand is stopped, and tiles made of another image let go, BEFORE the folder they are in is touched (keeping a new image
  // removes the folder; so does a kept image that is not the one described). What a run before this load left is removed here too.
  await tiles.reset(); await gtiff.reset();
  if (seq !== taking) return;
  // What the store gave back is the image it described, or it is not used.
  if (restored && (restored.about.sha256 !== sha256 || restored.about.width !== width || restored.about.height !== height)) { await store.forget(); phase = 'empty'; say(''); publish(); return; }
  let kept = 'kept';
  if (!restored) kept = await store.keepImage(file, { type, sha256, width, height, source });
  if (seq !== taking) return;
  if (image) URL.revokeObjectURL(image.url);
  const about = restored ? restored.about : { name: file.name, size: file.size, type, sha256, width, height, chosen: new Date().toISOString(), ...(source ? { source } : {}) };
  image = { file, about, url: URL.createObjectURL(copy), pw: size.width, ph: size.height, orientation: turned ? orientation : null, wrap: type === 'image/jpeg' ? 'checking' : null, bands: undefined };   // bands: undefined until probeFile has looked
  probeFile(image, type);
  work = restored ? restored.work : { fit: 'helmert', points: [], licence: null, opacity: 0.7 };
  pending = { pixel: null, geo: null }; redo = null; putBack = null; fitted = null; problem = null; viewFitted = false; overlayUrl = null; mesh = null; fold = null; warped = null; warpSeq++; warping = null;
  state.kept = kept; state.workKept = null;
  const warn = $('kept-warning');
  warn.hidden = kept === 'kept'; warn.textContent = kept === 'kept' ? '' : W.notKept(kept);
  phase = 'ready';
  showWork();
  say(restored ? W.back(about.name, work.points.length) : W.read(about.name));
  await refit({ show: true });
  return true;
}
function showWork() {
  const has = !!image;
  $('work').hidden = !has; $('choose').classList.toggle('georef-has-image', has);
  for (const id of ['out-said', 'tiles-saved', 'gt-saved']) sayBy(id, '');
  if (!has) { publish(); return; }
  const a = image.about;
  $('image-line').textContent = [W.imageLine({ ...a, shown: image.pw === a.width ? null : [image.pw, image.ph] }), a.source ? W.commons.line(a.source, a) : ''].filter(Boolean).join(' ');
  const how = orientationWords(image.orientation), turnedLine = $('turned');
  turnedLine.hidden = !how; turnedLine.textContent = how ? W.turned(how) : '';
  const img = $('img');
  img.width = image.pw; img.height = image.ph; img.src = image.url;
  for (const r of root.querySelectorAll('input[name="georef-fit"]')) r.checked = r.value === work.fit;
  $('opacity').value = String(Math.round(work.opacity * 100));
  root.querySelector('button[data-out="world"]').textContent = W.out.world(outputNames(a.name).worldExtension);
  root.querySelector('button[data-out="aux"]').textContent = W.out.aux(a.name);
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
  const on = $('image-marks'), items = work.points.map((p, i) => [p.pixel, String(i + 1), i === redo ? 'again' : fitted?.doubt === i ? 'doubt' : '']);
  if (pending.pixel) items.push([pending.pixel, '+', 'new']);
  // Where the fit folds the image over on itself (warp.js, foldOver): the middle of the folded part.
  if (fold) items.push([fold.pixel, '!', 'fold']);
  on.replaceChildren(...items.map(([px, n, cls]) => {
    const m = mark(n, cls), [x, y] = toView(view, px[0] / kx(), px[1] / ky());
    m.style.left = `${x}px`; m.style.top = `${y}px`; return m;
  }));
  drawMapMarks();
}
function drawMapMarks() {
  const m = mapApi?.map, on = $('map-marks');
  if (!m || mapApi.none || !image) { on.replaceChildren(); return; }
  const items = work.points.map((p, i) => [p.geo, String(i + 1), i === redo ? 'again' : fitted?.doubt === i ? 'doubt' : '']);
  if (pending.geo) items.push([pending.geo, '+', 'new']);
  // The candidate being looked at ("Show it on the world map"): where the gazetteer puts it, not a point of the fit.
  const seen = naming.open && naming.looking ? candidateOf(naming.looking) : null;
  if (seen?.coords) items.push([seen.coords, '?', 'cand']);
  on.replaceChildren(...items.map(([geo, n, cls]) => {
    const el = mark(n, cls), at = m.project(geo);
    el.style.left = `${at.x}px`; el.style.top = `${at.y}px`; return el;
  }));
}

// ---- Placing points --------------------------------------------------------------------------------
/** A place marked on the image, at (x, y) of its view. */
function markImage(x, y) {
  if (!image) return;
  const p = toImage(view, x, y);
  if (!onImage(p, image.pw, image.ph)) return;
  pending.pixel = [round(Math.min(image.about.width, Math.max(0, p[0] * kx())), 2), round(Math.min(image.about.height, Math.max(0, p[1] * ky())), 2)];
  half();
  // Another place clicked while a name's candidates are listed: they are put in order again for it (no request), whatever
  // else the form is doing: a list in the order of another pixel would say "moved up by the fit" of the wrong place.
  if (naming.open && naming.answer?.kind === 'found') showAnswer(naming.answer, { key: naming.asked }, naming.marks);
}
/** A place marked on the world map. */
function markWorld(lng, lat) {
  if (!image) return;
  const lon = ((((lng + 180) % 360) + 360) % 360) - 180;
  pending.geo = [round(lon, 7), round(lat, 7)];
  half();
}
function half() {
  if (pending.pixel && pending.geo) {
    // A gazetteer record chosen for this point as its identity only: the position is the one marked here (name-route.js,
    // namedPoint: origin clicked; or named, when what was marked is the gazetteer's own position to the last figure).
    const id = pending.identity;
    add(id ? namedPoint(id.candidate, { pixel: pending.pixel, label: id.label, name: id.name, geo: pending.geo, note: id.note }) : { pixel: pending.pixel, geo: pending.geo, origin: 'clicked' }, redo);
    return;
  }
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

// ---- The name route --------------------------------------------------------------------------------
/** The Scope in force, as the page gives it (the workflow's, else this tab's), made safe; with no page, none. */
function scopeNow() { try { return normaliseScope(host.scope?.() ?? null); } catch { return normaliseScope(null); } }
/** The map so small that a gazetteer's point cannot place it (author.js, scaleWarning): a candidate is then its point's identity only. */
const scaleGate = () => !!fitted && !!scaleWarning(cornersOf(fitted));
const whgAllowed = () => permissions.allowed('gazetteer', 'whg');
function drawToken() { $('name-token').innerHTML = tokenFieldHtml(permissions.token, 'georef-token', esc); }
function openName() {
  if (!image || !pending.pixel || pending.geo) return;
  naming = { open: true, phase: 'idle', refused: hasWhere(scopeNow()) ? null : 'scope', problem: null, answer: null, ranked: [], seed: null, shown: SHOWN_AT_ONCE, looking: null, asked: null, sent: naming.sent, widen: null, scopedEmpty: false };
  // The names of the point being placed again are offered as they were.
  const was = redo !== null ? work.points[redo] : null;
  $('name-label').value = was?.label || ''; $('name-modern').value = was?.name || '';
  drawToken();
  render();
  $('name').scrollIntoView({ block: 'nearest', behavior: 'auto' });
  $(permissions.token.get() === null && whgAllowed() ? 'token' : 'name-label').focus({ preventScroll: true });
}
function closeName() {
  if (!naming.open) return;
  clearTimeout(nameTimer); nameQueued = false;
  rankSeq++;
  naming = { ...naming, open: false, phase: 'idle', refused: null, problem: null, answer: null, ranked: [], seed: null, looking: null, asked: null, widen: null, scopedEmpty: false };
  $('name').hidden = true;
}
/** Nothing is sent, and why is said: no Where in the Scope, no permission, or no token. */
function refuseName(why) {
  rankSeq++;
  naming.refused = why; naming.phase = 'refused'; naming.answer = null; naming.ranked = []; naming.seed = null; naming.problem = null; naming.asked = null; naming.widen = null; naming.scopedEmpty = false;
  renderName(); publish();
}
/** Ask when the typing pauses (PAUSE_MS, three letters or more); `soon`, at once, as at Enter. Never at each letter. */
function scheduleName(soon = false) {
  clearTimeout(nameTimer);
  if (!naming.open) return;
  if (soon) { askName(true); return; }
  if (!enoughTyped($('name-label').value, $('name-modern').value)) return;
  nameTimer = setTimeout(() => askName(false), PAUSE_MS);
}
/**
 * `widen`: a widened search (widenOf), only ever from a click on its button (widenName): the Scope is then not used and
 * is not needed. The typing's pause and Enter never pass one, so a wider search is never run by itself.
 */
async function askName(entered, widen = null) {
  clearTimeout(nameTimer); rankSeq++;
  if (!naming.open || !pending.pixel) return;
  const label = $('name-label').value, name = $('name-modern').value;
  const plan = nameQueries({ label, name, scope: scopeNow(), widen });
  if (plan.refused === 'nothing') { naming.phase = 'idle'; naming.answer = null; naming.problem = null; naming.asked = null; renderName(); publish(); return; }
  // In this order: with no Where nothing is sent whatever else stands; then the permission; then the token.
  if (plan.refused === 'scope') { refuseName('scope'); return; }
  if (plan.refused) { return; }
  if (!whgAllowed()) { refuseName('permission'); return; }
  if (permissions.token.get() === null) { refuseName('token'); return; }
  naming.refused = null;
  if (!widen) naming.scopedEmpty = false;   // a new search within the Scope: whether it found nothing is for its answer to say
  const kept = answers.get(...cacheParts(plan.queries));
  if (kept) { showAnswer(kept.answer, plan, kept.marks); return; }
  // One request in flight: what is typed meanwhile is asked when it has come back, and its own answer, stale by then, is not shown.
  if (nameFlight) { nameQueued = true; return; }
  const me = (nameFlight = { key: plan.key, ctl: new AbortController() });
  Object.assign(naming, { phase: 'asking', problem: null, answer: null, looking: null, asked: plan.key, widen: plan.widen ?? null, sent: plan.queries.map((q) => ({ ...(q.params || {}), query: q.query, limit: q.limit })) });
  requests += 1;
  try { sessionStorage.setItem(REQUESTS, String(requests)); } catch { /* storage refused: counted for this page only */ }
  renderName(); publish();
  let lists = null, err = null;
  try { lists = await host.lookup().reconcile(plan.queries, { signal: me.ctl.signal }); } catch (e) { err = me.ctl.signal.reason?.name === 'PermissionError' ? me.ctl.signal.reason : e; }
  nameFlight = null;
  const answer = err ? null : answerOf(lists, plan.order), marks = err ? null : nameScores(lists);
  // Kept for the session, in memory only, when it is an answer (a failure is asked again).
  if (answer && answer.kind !== 'unanswered') answers.set(...cacheParts(plan.queries), { answer, marks });
  if (!naming.open) { publish(); return; }
  const now = nameQueries({ label: $('name-label').value, name: $('name-modern').value, scope: scopeNow(), widen });
  if (nameQueued || now.key !== plan.key) {
    // Stale: dropped. What is typed now is asked if it was asked for meanwhile; else its own pause asks.
    const again = nameQueued; nameQueued = false;
    // Only what this request was itself showing ("Asking…") is cleared. An answer shown since (one kept, for the name typed
    // now) stands as it is, with its phase: a list left on screen under 'idle' was not put in order again for another pixel.
    if (naming.phase === 'asking' && naming.asked === plan.key) { naming.phase = 'idle'; naming.asked = null; }
    renderName(); publish();
    if (again) askName(entered);
    return;
  }
  if (err) { naming.phase = 'problem'; naming.problem = problemKind(err); naming.answer = null; renderName(); publish(); return; }
  if (answer.kind === 'unanswered') { naming.phase = 'problem'; naming.problem = 'unanswered'; naming.answer = null; renderName(); publish(); return; }
  showAnswer(answer, plan, marks);
}
/** Where the fit so far puts the pixel and how sure it is (propose.js seedFor), or null: fewer than two points, or points that cannot be fitted. */
async function seedNow(pixel) {
  let seed = null;
  // The leave-one-out figure is the fit's as it stands: not used while a point of it is being placed again.
  // (and only when it was made with the fit the seed uses: propose.js works its own out otherwise.)
  try { seed = await seedFor(pixel, seedPoints(), { width: image.about.width, height: image.about.height, looRmsMetres: redo === null && fitted?.looRms ? fitted.looRms : null, looFit: fitted?.fit ?? null }); } catch { seed = null; }
  return seed && seed.lonLat.every(Number.isFinite) ? seed : null;
}
/**
 * A widened search, from its button alone (never from the typing, an Enter or a change of Scope): the same names with no Scope
 * ('wide'), or within a disc round where the fit puts the clicked pixel ('disc', two control points or more). It is the person's
 * own exception to "a name is looked up only within a Scope"; the answer is ranked and flagged as any other, and nothing is chosen.
 */
async function widenName(kind) {
  if (!naming.open || !pending.pixel || !naming.scopedEmpty || nameFlight || naming.phase === 'asking') return;
  let widen = widenOf('wide');
  if (kind === 'disc') {
    widen = widenOf('disc', await seedNow(pending.pixel));
    if (!widen) return;
  }
  askName(true, widen);
}
/** The control points the seed is made from: all of them, but the one being placed again. */
const seedPoints = () => work.points.filter((_, i) => i !== redo);
/**
 * An answer shown: its candidates in the order the fit so far suggests (propose.js), once two points or more
 * are placed; in the gazetteer's own order until then, or when those points cannot be fitted. The answer itself
 * is as the gazetteer gave it, and is what is kept: this asks nothing, and re-sorts for the pixel being named.
 */
async function showAnswer(answer, plan, marks) {
  const seq = ++rankSeq, pixel = pending.pixel, found = answer.kind === 'found' ? answer.candidates : [];
  // An answer of nothing from the Scope's own search also has its seed: it says how far a disc round the fit's guess reaches (the offer's button).
  const empty = answer.kind === 'none' || answer.kind === 'failed-closed';
  const seed = (found.length || empty) && pixel ? await seedNow(pixel) : null;
  if (seq !== rankSeq || !naming.open) return;
  const widen = plan.widen ?? null;
  Object.assign(naming, { phase: 'answered', widen, scopedEmpty: widen ? naming.scopedEmpty : empty, problem: null, answer, ranked: proposeOrder(found, marks, seed), rankedFor: pixel, seed, marks, shown: SHOWN_AT_ONCE, looking: null, asked: plan.key });
  renderName(); publish();
}
/** The candidates as they are listed: in the proposals' order when there is an answer. */
const listed = () => (naming.answer?.kind === 'found' ? naming.ranked : []);
/** Those in view: the first `naming.shown`, and any further down whose name matches as well as the best (propose.js, shownOf: the best name match is never behind "show more"). */
const inView = () => shownOf(listed(), naming.shown);
/** Whether the list is in the order made for the pixel being placed now (it is put in order again, a moment later, when another is clicked). */
const rankedForNow = () => !!naming.rankedFor && !!pending.pixel && naming.rankedFor[0] === pending.pixel[0] && naming.rankedFor[1] === pending.pixel[1];
function candidateOf(id) { return listed().find((c) => c.id === id) || null; }
/** The candidate chosen with the gazetteer's own position: the control point is made there. */
function useCandidate(id) {
  const c = candidateOf(id);
  if (!c?.coords || scaleGate() || !pending.pixel) return;
  // A candidate the seed had moved up the list is recorded as proposed; any other, as named (propose.js, originOf).
  // (and only when the list is in the order made for THIS pixel: an order made for another says nothing of this one.)
  const p = { ...namedPoint(c, { pixel: pending.pixel, label: $('name-label').value, name: $('name-modern').value, note: widenNote(naming.widen, SW.line(scopeNow())) }), origin: rankedForNow() ? originOf(c) : 'named' };
  const n = redo !== null ? redo + 1 : work.points.length + 1;
  if (add(p, redo)) {
    say(p.origin === 'proposed' ? W.name.addedProposed(n, c.name) : W.name.added(n, c.name));
    // The form closes once the point is fitted, and the button pressed goes with it: the focus goes to the line that says what to do next, as when a name is kept.
    $('next').focus({ preventScroll: true });
    $('next').scrollIntoView({ block: 'nearest', behavior: 'auto' });
  }
}
/**
 * The candidate chosen as the point's identity only: its position is the user's to give, by the next mark on the world map.
 * The world map is NOT moved to where the gazetteer puts the place, and the focus is not put on "Mark the centre": either
 * would make one press of Enter record the gazetteer's position as the user's own. The focus goes to the line that says
 * what to do next.
 */
function keepIdentity(id) {
  const c = candidateOf(id);
  if (!c || !pending.pixel) return;
  pending.identity = { candidate: c, label: $('name-label').value, name: $('name-modern').value, note: widenNote(naming.widen, SW.line(scopeNow())) };
  closeName(); render();
  $('next').focus({ preventScroll: true });
  $('next').scrollIntoView({ block: 'nearest', behavior: 'auto' });
}
function renderName() {
  const box = $('name');
  box.hidden = !naming.open;
  if (!naming.open) return;
  const scope = scopeNow(), where = hasWhere(scope);
  $('name-scope').textContent = where ? W.name.scopeLine(SW.line(scope)) : '';
  $('scope-edit').textContent = where ? W.name.scopeEdit : W.name.scopeSet;
  $('scope-edit').classList.toggle('link', where);
  // The permission's one line (the module's, which opens Permissions); nothing once it is allowed.
  const line = $('name-permission');
  if (whgAllowed()) { permissions.unneed(line); line.hidden = true; } else { try { permissions.needs(line, 'gazetteer', 'whg'); } catch { line.hidden = true; } }
  const refused = $('name-refused'), r = naming.refused;
  refused.textContent = r === 'scope' ? W.name.noScope : r === 'permission' ? W.name.noPermission : r === 'token' ? W.name.noToken : '';
  refused.hidden = !r;
  const a = naming.answer, list = listed(), inSight = inView(), pinned = inSight.filter((c) => c.pinned).length, gate = scaleGate(), seed = naming.seed;
  $('name-said').textContent = naming.phase === 'asking' ? W.name.asking : naming.phase === 'scope-changed' ? W.name.scopeChanged : naming.phase === 'problem' ? W.name.problem[naming.problem] || W.name.problem.server
    : a?.kind === 'none' ? (naming.widen ? W.name.widenNone : W.name.none) : a?.kind === 'failed-closed' ? (naming.widen ? W.name.widenFailed : W.name.failedClosed) : a?.kind === 'found' ? (seed && list.length > 1 ? W.name.foundRanked(list.length, inSight.length, seed.points, pinned) : W.name.found(list.length, inSight.length, pinned)) : '';
  $('name-said').classList.toggle('warn', naming.phase === 'problem' || a?.kind === 'none' || a?.kind === 'failed-closed');
  // The wider searches, offered when the Scope's own search found nothing: two buttons, each one click, neither run by itself.
  const offer = naming.scopedEmpty && ['answered', 'asking', 'problem'].includes(naming.phase), fitPoints = seedPoints().length, busy = naming.phase === 'asking';
  $('name-widen').hidden = !offer;
  if (offer) {
    $('name-widen-offer').textContent = W.name.widenOffer;
    $('name-wide').textContent = W.name.wideButton; $('name-wide').disabled = busy;
    const km = naming.seed ? discRadiusKm(naming.seed) : null;
    $('name-disc').textContent = W.name.discButton(km); $('name-disc').disabled = busy || fitPoints < 2;
    $('name-widen-fit').textContent = fitPoints < 2 ? `${W.name.discNeedsFit} ${W.name.wideNoFit}` : W.name.wideFit(fitPoints);
    $('name-widen-said').textContent = naming.widen && !busy ? (naming.widen.kind === 'disc' ? W.name.discAsked(naming.widen.radiusKm, naming.widen.point) : W.name.wideAsked) : '';
  }
  $('name-gate').hidden = !(gate && list.length);
  $('name-warning').hidden = !list.length;
  const el = (tag, text, cls) => { const e = document.createElement(tag); if (text !== undefined) e.textContent = text; if (cls) e.className = cls; return e; };
  $('name-found').replaceChildren(...inSight.map((c) => {
    const li = el('li'); li.dataset.id = c.id;
    if (c.id === naming.looking) li.dataset.looking = '';
    const head = el('p', undefined, 'georef-cand-head'); head.append(el('strong', c.name), ' ', el('span', `(${W.name.foundBy[c.foundBy]})`, 'muted'));
    // With a seed the order may not be the gazetteer's: its own best match by name is marked wherever it falls.
    if (seed && c.bestName) { li.dataset.best = ''; head.append(' ', el('span', W.name.bestName, 'georef-cand-best')); }
    if (c.pinned) { li.dataset.pinned = ''; head.append(' ', el('span', W.name.pinned, 'georef-cand-best')); }
    if (c.movedUp) li.dataset.movedUp = '';
    if (c.beyond) li.dataset.beyond = '';
    const facts = el('p', [W.name.kind(c.kinds), W.name.source(c.source, c.iri || c.id), c.description].filter(Boolean).join(' · '), 'georef-cand-facts');
    const at = el('p', c.coords ? `${W.name.where(c.coords)}.` : W.name.noWhere, 'georef-cand-where');
    li.append(head, facts, at);
    // What the fit so far says of it (propose.js, proposalWords): how far from where the point should fall; one far beyond is said, not hidden.
    if (c.words) li.append(el('p', c.words, `note georef-cand-proposal${c.beyond ? ' warn' : ''}`));
    if (c.area) li.append(el('p', W.name.area, 'note georef-cand-area'));
    const acts = el('p', undefined, 'georef-cand-acts');
    const button = (act, words, label, primary) => { const b = el('button', words); b.type = 'button'; b.dataset[act] = c.id; b.setAttribute('aria-label', label); if (primary) b.className = 'primary'; acts.append(b, ' '); };
    // Under the scale gate, and for a record with no position, only the identity can be kept.
    if (c.coords && !gate) button('use', W.name.use, W.name.useLabel(c.name), !c.area);
    button('identity', W.name.identity, W.name.identityLabel(c.name), gate || !c.coords || c.area);
    if (c.coords && mapApi && !mapApi.none) button('show', W.name.show, W.name.showLabel(c.name), false);
    li.append(acts);
    return li;
  }));
  const more = $('name-more'), left = list.length - inSight.length;
  more.hidden = left <= 0; more.textContent = left > 0 ? W.name.more(Math.min(SHOWN_AT_ONCE, left)) : '';
  $('name-used').textContent = W.name.used(requests, WHG_REQUESTS_A_DAY);
  drawMapMarks();
}
function listenName() {
  $('name-open').onclick = openName;
  $('name-close').onclick = () => { closeName(); render(); $('image-view').focus({ preventScroll: true }); };
  $('scope-edit').onclick = () => host.editScope?.('#georef-scope-edit');
  const box = $('name');
  box.addEventListener('input', (e) => {
    if (e.target.id === 'georef-token') { noteInput(e); return; }
    if (e.target.id === 'georef-name-label' || e.target.id === 'georef-name-modern') scheduleName();
  });
  // The token typed, and the field left: given to its one keeper, for the tab (as at Enter).
  box.addEventListener('focusout', (e) => { if (e.target.id === 'georef-token' && e.target.value && !$('name-token').contains(e.relatedTarget)) { giveToken(permissions.token, e.target); drawToken(); } });
  box.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.isComposing) return;
    // The token field is in no <form>: Enter gives the token to its one keeper, for the tab, and the focus goes on to the name.
    if (e.target.id === 'georef-token') { e.preventDefault(); giveToken(permissions.token, e.target); drawToken(); $('name-label').focus(); return; }
    if (e.target.id === 'georef-name-label' || e.target.id === 'georef-name-modern') { e.preventDefault(); scheduleName(true); }
  });
  box.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.id === 'georef-token-remember') { rememberToken(permissions.token, $('token')); drawToken(); $('token').focus(); }
    else if (b.id === 'georef-token-forget') { forgetToken(permissions.token, host.lookup(), $('token')); drawToken(); $('token').focus(); }
    else if (b.id === 'georef-name-wide') widenName('wide');
    else if (b.id === 'georef-name-disc') widenName('disc');
    else if (b.id === 'georef-name-more') { naming.shown += SHOWN_AT_ONCE; renderName(); publish(); $('name-found').children[naming.shown - SHOWN_AT_ONCE]?.querySelector('button')?.focus(); }
    else if (b.dataset.use) useCandidate(b.dataset.use);
    else if (b.dataset.identity) keepIdentity(b.dataset.identity);
    else if (b.dataset.show) {
      const c = candidateOf(b.dataset.show);
      if (!c?.coords || !mapApi || mapApi.none) return;
      naming.looking = c.id;
      mapApi.map.jumpTo({ center: c.coords, zoom: Math.max(mapApi.map.getZoom(), showZoom(state.basemapDetailZoom)) });
      renderName(); publish();
      // The list is drawn again, and the button pressed with it: the focus is put on the same button of the new list (Tab goes on from it).
      [...$('name-found').querySelectorAll('button[data-show]')].find((x) => x.dataset.show === c.id)?.focus({ preventScroll: true });
      // The world map is above this form, and may be off the screen: it is brought into view.
      root.querySelector('.georef-mapwrap').scrollIntoView({ block: 'nearest', behavior: 'auto' });
    }
  });
}

// ---- The fit ---------------------------------------------------------------------------------------
/** Fit the points as they are now. Every change of the points or of the fit asked for comes through here; `fitDone` is the latest. */
function refit(options) { const made = fitNow(options); fitDone = made.catch(() => {}); return made; }
/**
 * The fit of the control points AS THEY ARE NOW, for a file written from it: one still being made is waited for, and
 * one that is of other points (a point was placed again and the new fit has not landed, or could not be made) is not
 * used: null. A file's residuals and corners are then never those of points it does not list.
 */
async function currentFit() {
  for (let seen = null; seen !== fitDone;) { seen = fitDone; await seen; }
  return image && fitted && fitted.fit === work.fit && fitIsOf(fitted, work.points) ? fitted : null;
}
async function fitNow({ show = false } = {}) {
  const seq = ++fitSeq, points = work.points.map((p) => ({ ...p }));
  let got = null, why = null;
  if (points.length) {
    const problems = checkPoints(points, work.fit);
    if (problems.length) why = problems[0];
    else try { got = await assess(points, { width: image.about.width, height: image.about.height, fit: work.fit }); } catch (e) { why = String(e?.message || e); }
  }
  if (seq !== fitSeq || !image) return;
  fitted = got; problem = why;
  // The mesh the fit is drawn by, and whether it folds: a straight fit is two triangles, which cannot.
  mesh = null; fold = null;
  if (fitted) { try { mesh = forwardMesh(fitted); fold = isStraight(fitted.fit) ? null : foldWith(foldOver(mesh), fitted); } catch (e) { console.warn('The fit could not be made into a mesh:', e?.message || e); mesh = null; fold = null; } }
  if (!fitted || isStraight(fitted.fit)) { warped = null; warpSeq++; warping = null; }
  render();
  drawOverlay();
  tiles.fitChanged(); gtiff.fitChanged();
  if (show && fitted) showWhole();
  state.fits = (state.fits || 0) + 1;
}
/**
 * A place on the image where a fit goes wrong (a fold, or where it cannot be drawn truly: anything with `pixel`) with the
 * control points nearest it, for the words: `near`, up to three numbers counted from 1, the nearest first. They are the
 * points of the FIT (`fit.pixels`), which are those the place was found from, not the points as they may be by now.
 */
function foldWith(f, fit = fitted) {
  if (!f) return null;
  const near = (fit?.pixels || []).map((p, i) => [Math.hypot(p[0] - f.pixel[0], p[1] - f.pixel[1]), i + 1]).sort((a, b) => a[0] - b[0]).slice(0, 3).map(([, i]) => i);
  return { ...f, near, nearest: near[0] ?? null };
}
/** Where the fit cannot be drawn truly (the mesh's `short`), with the points near it and how many pieces the image was cut into; null when it can. */
const shortNow = () => (mesh?.short && fitted ? { ...foldWith(mesh.short, fitted), cells: mesh.cells } : null);
/** The mesh of `fit`: the one in hand when it is that fit's, else made now. */
const meshOf = (fit) => (mesh && fitted === fit && mesh.of === fit.of ? mesh : forwardMesh(fit));
/**
 * The copy of the image shown, warped as a fit that bends puts it, for the world map (warp.js, previewPlan): drawn
 * through the fit's forward mesh, the one the tiles are drawn by, a few hundred triangles at a time so that the page
 * goes on answering where a browser is slow at it. When it is done the overlay is drawn again.
 */
async function makeWarped(f, m) {
  const seq = ++warpSeq, mine = (warping = f.of);
  const end = (made) => { if (warping === mine) warping = null; if (seq !== warpSeq || !image) return; warped = made; if (made.canvas) state.warps = (state.warps || 0) + 1; render(); drawOverlay(); };
  try {
    const plan = previewPlan(m, image.pw, image.ph);
    if (!plan) { end({ of: f.of, canvas: null }); return; }
    const img = $('img');
    try { await img.decode(); } catch { /* drawn as far as it is read */ }
    if (seq !== warpSeq || !image) { if (warping === mine) warping = null; return; }
    const c = document.createElement('canvas');
    c.width = plan.width; c.height = plan.height;
    const g = c.getContext('2d');
    if (!g) throw new Error('no canvas of that size');
    g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'medium';
    const tris = m.tris, n = m.mx.length, dx = new Float64Array(n), dy = new Float64Array(n), total = tris.length / 3;
    for (let k = 0; k < n; k++) { dx[k] = (m.mx[k] - plan.west) / plan.res; dy[k] = (plan.north - m.my[k]) / plan.res; }
    let t = performance.now();
    for (let from = 0; from < total; from += 256) {
      drawMesh(g, img, m, tris, dx, dy, { scaleX: image.pw / image.about.width, scaleY: image.ph / image.about.height, iw: image.pw, ih: image.ph, cw: plan.width, ch: plan.height, from, to: Math.min(total, from + 256) });
      if (performance.now() - t > 12) { await new Promise((r) => setTimeout(r)); if (seq !== warpSeq || !image) { if (warping === mine) warping = null; return; } t = performance.now(); }
    }
    end({ of: f.of, canvas: c, corners: plan.corners, width: plan.width, height: plan.height });
  } catch (e) {
    // Said, not left as "being drawn": the fit line then says the bent image could not be drawn.
    console.warn('The bent image could not be drawn:', e?.message || e);
    end({ of: f.of, canvas: null, failed: true });
  }
}
function corners() {
  if (!fitted) return null;
  const c = cornersOf(fitted);
  return c.every(([lon, lat]) => Number.isFinite(lon) && Number.isFinite(lat) && Math.abs(lat) < 85.05 && Math.abs(lon) <= 360) ? c : null;
}
/**
 * What the world map shows of the image, which is always the fit itself:
 * - the web map tiles, read from the file just written, when the person asked to see them (tiles-view.js);
 * - else, for Helmert and affine, the image at its four corners (MapLibre's image source: two triangles, exact for them);
 * - else (a fit that bends) the copy shown warped through the fit's mesh into a picture whose sides run east and north,
 *   at that picture's corners (a canvas source: two triangles are exact for it). Never the four corners of a bent fit.
 * state.overlay says which: { kind: 'image' | 'warped' | 'tiles', corners, opacity, aboveBasemap }.
 */
function drawOverlay() {
  const m = mapApi?.map;
  if (!m || mapApi.none || !styleReady) { state.overlay = null; return; }
  const order = () => m.getStyle().layers.map((l) => l.id);
  const drop = () => { if (m.getLayer(LAYER)) m.removeLayer(LAYER); if (m.getSource(LAYER)) m.removeSource(LAYER); overlayUrl = null; };
  const dropTiles = () => { tiles.viewApi()?.remove(m); };   // the tiles' source and layer are tiles-view.js's alone: with it not loaded there are none
  try {
    const seen = image ? tiles.viewing() : null;
    if (seen) {
      drop();
      const TILES_LAYER = seen.api.LAYER;
      if (!m.getSource(seen.api.SOURCE) || state.overlay?.kind !== 'tiles') seen.api.add(m, seen.header, work.opacity);
      m.setPaintProperty(TILES_LAYER, 'raster-opacity', work.opacity);
      if (!aboveBasemap(order(), styleLayers, TILES_LAYER)) m.moveLayer(TILES_LAYER);
      state.overlay = { kind: 'tiles', corners: null, bounds: seen.header.bounds, zooms: [seen.header.minZoom, seen.header.maxZoom], opacity: work.opacity, aboveBasemap: aboveBasemap(order(), styleLayers, TILES_LAYER) };
      return;
    }
    dropTiles();
    const c = image ? corners() : null, bent = !!fitted && !isStraight(fitted.fit);
    if (!c) { drop(); state.overlay = null; return; }
    if (bent) {
      // The warped copy of THIS fit, or none yet: it is being drawn, and the overlay comes back here when it is.
      // (Begun once for a fit: a change of opacity, or the style loaded again, comes through here too and does not begin it again.)
      if (warped?.of !== fitted.of) { drop(); state.overlay = null; if (mesh && warping !== fitted.of) makeWarped(fitted, mesh); return; }
      if (!warped.canvas) { drop(); state.overlay = null; return; }
      const key = `warped:${warped.of}`;
      if (overlayUrl !== key) {
        drop();
        m.addSource(LAYER, { type: 'canvas', canvas: warped.canvas, coordinates: warped.corners, animate: false });
        m.addLayer({ id: LAYER, type: 'raster', source: LAYER, paint: { 'raster-opacity': work.opacity, 'raster-fade-duration': 0 } });
        overlayUrl = key;
      }
    } else {
      if (overlayUrl !== image.url) drop();
      if (m.getSource(LAYER)) m.getSource(LAYER).setCoordinates(c);
      else {
        m.addSource(LAYER, { type: 'image', url: image.url, coordinates: c });
        m.addLayer({ id: LAYER, type: 'raster', source: LAYER, paint: { 'raster-opacity': work.opacity, 'raster-fade-duration': 0 } });
        overlayUrl = image.url;
      }
    }
    m.setPaintProperty(LAYER, 'raster-opacity', work.opacity);
    // Above every layer of the background map, whatever its style calls them: put on top if it is not.
    if (!aboveBasemap(order(), styleLayers, LAYER)) m.moveLayer(LAYER);
    state.overlay = bent ? { kind: 'warped', corners: warped.corners, fitCorners: c, size: [warped.width, warped.height], opacity: work.opacity, aboveBasemap: aboveBasemap(order(), styleLayers, LAYER) }
      : { kind: 'image', corners: c, opacity: work.opacity, aboveBasemap: aboveBasemap(order(), styleLayers, LAYER) };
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
  mapApi = createMap($('map'), { state, onPlaceClick: () => {}, onNoMap: noWorldMap, onStyleError: (why) => basemapFailed(why, shownBasemap) });
  if (mapApi.none) { noWorldMap(); return; }
  window.__georef_map = mapApi.map;
  mapApi.onStyleLoad((m) => {
    // The layers the background map's style came with: all but Chora's own (added before this is called) and the image's.
    styleLayers = m.getStyle().layers.map((l) => l.id).filter((id) => !id.startsWith('chora-') && id !== LAYER && id !== tiles?.viewApi()?.LAYER);
    styleReady = true; overlayUrl = null; state.overlay = null; drawOverlay(); drawMapMarks();
  });
  mapApi.map.on('click', (e) => markWorld(e.lngLat.lng, e.lngLat.lat));
  mapApi.map.on('move', drawMapMarks);
  // How far in the style's own detail goes, as its sources say once they are read (a TileJSON's maxzoom comes with it).
  mapApi.map.on('sourcedata', (e) => {
    const id = e.sourceId;
    if (!shownBasemap || shownBasemap.local || !id || id === LAYER || id === tiles?.viewApi()?.LAYER || id.startsWith('chora-') || id.startsWith('td-')) return;
    let s = null;
    try { s = mapApi.map.getSource(id); } catch { /* the style is between two states: the next event has it */ }
    if (!s) return;
    styleSources.set(id, { type: s.type, maxzoom: s.maxzoom });
    const z = detailZoom([...styleSources.values()]);
    if (z !== (state.basemapDetailZoom ?? null)) { state.basemapDetailZoom = z; renderBasemaps(); }
  });
  // The one chosen last, if it may be used with no click in this load (its site allowed, and not a pasted one); else Natural Earth.
  useBasemap(basemaps.current());
}

// ---- The background map ----------------------------------------------------------------------------
const naturalEarth = () => basemaps.builtIn().find((b) => b.local);
const hostsOf = (b) => basemaps.originsOf(b).map((o) => { try { return new URL(o).host; } catch { return o; } }).join(', ');
/**
 * Put the world map on basemap `b`: only if every site it asks is allowed and in this load's policy (else nothing is
 * asked of it, and the map stays as it is), and only where the page's protection is shown to be enforced. The view,
 * the points and the image drawn stay: the image is put back above the new style when it has loaded.
 */
async function useBasemap(b) {
  const seq = ++basemapSeq;
  if (!mapApi || mapApi.none) return;
  if (!b.local) {
    basemapError = state.basemapError = null;
    // Where the page's policy was not shown to be enforced, no other site is asked (src/lib/csp.js), as in Chora.
    enforced = !!(await permissions.enforced());
    if (seq !== basemapSeq) return;
    if (!enforced || !basemaps.permitted(b)) b = naturalEarth();
  }
  mapApi.use(basemaps.subjectsOf(b));
  let style;
  try { style = await basemaps.styleFor(b); } catch (e) {
    if (seq !== basemapSeq) return;
    if (b.local) { state.mapError = String(e?.message || e); noWorldMap(); return; }
    basemapFailed(String(e?.message || e), b); return;
  }
  if (seq !== basemapSeq) return;
  // A pasted style says which sites it asks only once it has been read: until each is allowed the map stays as it is.
  if (b.group === 'Pasted' && b.kind === 'style') {
    const origins = [...new Set([basemaps.originOf(b), ...basemaps.styleOrigins(style, b.url)])];
    if (origins.join() !== basemaps.originsOf(b).join()) { b = { ...b, origins }; basemaps.addPasted(b); if (basemaps.sameBasemap(b, chosenHere)) chosenHere = b; }
    if (!basemaps.permitted(b)) {
      if (shownBasemap) { mapApi.use(basemaps.subjectsOf(shownBasemap)); renderBasemaps(); } else useBasemap(naturalEarth());
      return;
    }
    mapApi.use(basemaps.subjectsOf(b));
  }
  shownBasemap = b; state.basemap = b.id; state.basemapDetailZoom = null;
  styleReady = false; styleLayers = []; styleSources.clear();
  mapApi.setStyle(style);
  renderBasemaps();
}
/** A background map from another site that could not be loaded: said, and the world map goes back to this site's own (as Chora does, which also lets the choice go). */
function basemapFailed(why, b) {
  if (!b || b.local) { state.mapError = why; return; }
  basemapError = state.basemapError = W.basemap.failed(b.name, basemaps.originOf(b), why);
  basemaps.choose(naturalEarth());
  useBasemap(naturalEarth());
}
/** A background map chosen by a click here: kept as the choice, and used if it may be. */
function wantBasemap(b) {
  basemaps.choose(b);
  basemapError = state.basemapError = null;
  // Chosen by a click in this load: this pasted basemap, at this address, may now be used; a built-in one chosen ends that.
  chosenHere = basemaps.automatic(b) ? null : b;
  if (basemaps.permitted(b)) useBasemap(b); else if (shownBasemap && !shownBasemap.local) useBasemap(naturalEarth()); else renderBasemaps();
}
/** A permission changed, here or in another tab: a background map no longer allowed gives way to Natural Earth at once; one wanted that may now be used is. */
function basemapPermissionChanged() {
  if (!mapApi || mapApi.none) { renderBasemaps(); return; }
  if (shownBasemap && !shownBasemap.local && !basemaps.permitted(shownBasemap)) { useBasemap(naturalEarth()); return; }
  const w = basemaps.wanted();
  if (w && !w.disabled && w.id !== shownBasemap?.id && basemaps.permitted(w) && (basemaps.automatic(w) || basemaps.sameBasemap(w, chosenHere))) { useBasemap(basemaps.automatic(w) ? w : chosenHere); return; }
  renderBasemaps();
}
/** Which background map the world map is on, where its detail comes from and what is owed for it; why the one chosen is not the one shown; and the choice. */
function renderBasemaps() {
  if (!root) return;
  const shown = shownBasemap || naturalEarth(), want = basemaps.wanted() || shown;
  const why = fallbackOf(want, shown.id, { permitted: basemaps.permitted(want), refused: basemaps.refused(want), automatic: basemaps.automatic(want), enforced, chosenHere: basemaps.sameBasemap(want, chosenHere) });
  const z = shown.local ? null : state.basemapDetailZoom ?? null;
  $('basemap-line').textContent = [W.basemap.on(shown.name), shown.local ? W.basemap.own : W.basemap.from(hostsOf(shown)), shown.note || '', z === null ? '' : W.basemap.detail(z, z >= VILLAGE_ZOOM)].filter(Boolean).join(' ');
  $('basemap-credit').textContent = W.basemap.credit(creditOf(shown));
  const said = $('basemap-fallback');
  const text = basemapError || (why === 'disabled' ? W.basemap.fallback.disabled(want.name, want.disabled) : why ? W.basemap.fallback[why](want.name) : '');
  said.textContent = text; said.hidden = !text;
  if (why === 'click') { const b = document.createElement('button'); b.type = 'button'; b.className = 'link'; b.id = 'georef-basemap-use'; b.textContent = W.basemap.useRemembered; said.append(' ', b); }
  // One "Needs permission" line for each site the one wanted still needs (the permissions' own line, which opens the panel at it).
  const needs = $('basemap-needs');
  for (const p of [...needs.children]) permissions.unneed(p);
  needs.replaceChildren();
  if (why === 'permission') for (const [c, subj] of basemaps.subjectsOf(want)) {
    if (permissions.allowed(c, subj)) continue;
    const p = document.createElement('p');
    needs.appendChild(p);
    try { permissions.needs(p, c, subj, { added: want.group === 'Pasted' }); } catch { p.remove(); }
  }
  // The choice: every basemap on offer, by its group; one set to Never is not offered. The one wanted is the one ticked.
  const all = basemaps.all(), groups = new Map();
  listedBasemaps = new Map(all.map((b) => [b.id, b]));
  for (const b of all) { if (basemaps.refused(b)) continue; if (!groups.has(b.group)) groups.set(b.group, []); groups.get(b.group).push(b); }
  const ticked = (why && why !== 'never' ? want : shown).id;
  $('basemap-options').innerHTML = [...groups].map(([g, bs]) => `<fieldset><legend>${esc(g)}</legend>${bs.map((b) => `<label${b.disabled ? ' class="disabled"' : ''}>
    <input type="radio" name="georef-basemap" value="${esc(b.id)}"${b.id === ticked ? ' checked' : ''}${b.disabled ? ' disabled' : ''}> ${esc(b.name)}${b.disabled ? ` <small>(${esc(b.disabled)})</small>` : ''}${b.note ? ` <small class="basemap-note">${esc(b.note)}</small>` : ''}</label>`).join('')}</fieldset>`).join('');
  Object.assign(state, { basemap: shown.id, basemapWanted: want.id, basemapFallback: why, basemapWaiting: why === 'permission' ? want.id : null, basemapError });
}
function noWorldMap() {
  state.noMap = true;
  const box = $('map');
  if (box && !box.querySelector('.no-map-said')) { const p = document.createElement('p'); p.className = 'no-map-said'; p.textContent = W.noMap; box.replaceChildren(p); }
  for (const id of ['map-centre', 'map-fit', 'opacity']) $(id).disabled = true;
  $('basemap').hidden = true;   // no world map: no background map to speak of
}

// ---- What is shown ---------------------------------------------------------------------------------
function render() {
  if (!image) { publish(); return; }
  const n = work.points.length;
  // A point whose pixel is clicked and whose position is not: the world map, or its name. (With no world map, its name alone.)
  const nameable = !!pending.pixel && !pending.geo;
  if (!nameable && naming.open) closeName();
  $('next-words').textContent = pending.identity && nameable ? W.name.identityNext(pending.identity.candidate.name) : redo !== null && !nameable ? W.next.redo(redo + 1) : nameable ? W.next.pixelOrName : pending.geo ? W.next.geo : W.next.none;
  $('name-open').hidden = !nameable || naming.open;
  $('cancel').hidden = !(pending.pixel || pending.geo || redo !== null);
  renderName();
  // The fit, in a sentence; what stops it, or what to doubt, below.
  const line = $('fit-line');
  if (fitted) {
    const exact = n === FIT_CHOICES[work.fit].min, bent = !isStraight(fitted.fit);
    const how = bent ? W.spline.fitted({ fit: fitName(work.fit), n }) : exact ? W.exact({ fit: fitName(work.fit), n }) : W.fitted({ fit: fitName(work.fit), n, rms: fmtMetres(fitted.rmsMetres), max: fmtMetres(fitted.maxMetres), worst: fitted.worst + 1 });
    line.textContent = `${how} ${!corners() ? W.notShown : !bent ? W.shown : !mesh || (warped?.of === fitted.of && warped.failed) ? W.spline.notDrawn : warped?.of === fitted.of && warped.canvas ? W.spline.shown : warped?.of === fitted.of ? W.notShown : W.spline.drawing}`;
  } else line.textContent = problem || W.noFit;
  line.classList.toggle('warn', !fitted && !!problem);
  // A fold first, as a warning: it stops the tiles being made.
  const short = fold ? null : shortNow();
  $('flags').replaceChildren(...[...(fold ? [[W.spline.fold(fold), 'warn georef-fold']] : short ? [[W.spline.short(short), 'warn georef-fold']] : []), ...(fitted ? fitted.flags : []).map((t) => [t, ''])].map(([t, cls]) => { const li = document.createElement('li'); li.textContent = t; if (cls) li.className = cls; return li; }));
  // The points.
  // `label`: the column's heading, said before the figure where the table is too narrow for columns and each point is a block (styles.css).
  const cell = (text, cls, label) => { const td = document.createElement('td'); td.textContent = text; if (cls) td.className = cls; if (label) td.dataset.label = label; return td; };
  const rows = work.points.map((p, i) => {
    const tr = document.createElement('tr'), doubt = fitted?.doubt === i;   // author.js, assess: the point it names, not merely the largest miss
    tr.dataset.point = String(i + 1);
    if (doubt) tr.dataset.doubt = '';
    if (i === redo) tr.dataset.again = '';
    const th = document.createElement('th'); th.scope = 'row'; th.textContent = String(i + 1); th.dataset.label = W.table.point;
    if (doubt) { const b = document.createElement('strong'); b.className = 'georef-doubt'; b.textContent = ` ${W.table.doubt}`; th.append(b); }
    const loo = fitted ? fitted.loo[i] : null;
    const act = document.createElement('td'); act.className = 'georef-acts';
    for (const [what, words] of [['again', W.table.again], ['remove', W.table.remove]]) {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'link'; b.dataset.act = what; b.textContent = words;
      b.setAttribute('aria-label', `${words}: ${W.table.point.toLowerCase()} ${i + 1}`);
      act.append(b, ' ');
    }
    tr.append(th, cell(`${p.pixel[0]}, ${p.pixel[1]}`, '', W.table.pixel), cell(`${p.geo[0]}, ${p.geo[1]}`, '', W.table.geo), cell(fitted ? fmtMetres(fitted.metres[i]) : W.table.dash, 'num', W.table.miss),
      cell(loo === null || loo === undefined ? W.table.dash : fmtMetres(loo), 'num', W.table.loo), act);
    return tr;
  });
  if (!rows.length) { const tr = document.createElement('tr'), td = cell(W.table.none, 'muted'); td.colSpan = 6; tr.append(td); rows.push(tr); }
  // The focus is kept where it was in the table, which is drawn again whole: after "Delete" it is on the same button of the row that
  // took the deleted one's place (the last row, when the last was deleted), and with no rows left on the line that says what to do next.
  const tbody = $('points').tBodies[0], at = tbody.contains(document.activeElement) ? document.activeElement : null;
  const held = at ? { act: at.dataset.act, row: Number(at.closest('tr')?.dataset.point) - 1 } : null;
  tbody.replaceChildren(...rows);
  if (held) (n ? tbody.rows[Math.max(0, Math.min(Number.isFinite(held.row) ? held.row : 0, n - 1))].querySelector(`button[data-act="${held.act === 'again' ? 'again' : 'remove'}"]`) : $('next'))?.focus();
  // The outputs: the control points as soon as there is one; the rest need the fit.
  // A world file, its projection and four corners say a straight fit only: not offered for one that bends, and why is said.
  const bentFit = !!fitted && !isStraight(fitted.fit);
  const gis = gisState(n, !!fitted, bentFit);
  for (const b of root.querySelectorAll('button[data-out]')) b.disabled = b.dataset.out === 'csv' ? !n : !fitted || (bentFit && STRAIGHT_ONLY.includes(b.dataset.out)) || !!gis.off[b.dataset.out];
  $('not-straight').hidden = !bentFit;
  $('gis-note').textContent = gis.notes.join(' '); $('gis-note').hidden = !gis.notes.length;
  state.gis = { wrap: image?.wrap && image.wrap !== 'checking' ? image.wrap.ok : image?.wrap ?? null, bands: image?.bands ?? null, off: { ...gis.off } };
  $('dataset-save').disabled = !n;
  $('need-fit').hidden = !!fitted;
  $('map-fit').disabled = !corners() || !!mapApi?.none;
  $('put-back').hidden = !putBack;
  if (replacing?.done) drawReplace();   // the question about another image says the points as they are now
  const l = work.licence;
  $('licence-line').hidden = !l || !$('licence-form').hidden;
  $('licence-words').textContent = l ? W.licence.line(l) : '';
  drawMarks();
  publish();
  tiles.render(); gtiff.render();
}

// ---- The outputs -----------------------------------------------------------------------------------
/** Save text made in the page: to disk where the browser has a save dialogue, else as a download (as the page's saveBlob does). */
const saveText = (text, name, type) => saveBlob(new Blob([text], { type }), name);
/** Save a file made in the page (the web map tiles are one, read from the browser's private storage): as saveText does. */
async function saveBlob(blob, name) {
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
let afterLicence = null;   // the output that waits on the licence being given: 'record' | 'dataset' | 'tiles' | 'geotiff'
async function output(kind) {
  if (!image || (kind === 'csv' ? !work.points.length : !fitted)) return;
  sayBy('out-said', '');
  if (STRAIGHT_ONLY.includes(kind) && fitted && !isStraight(fitted.fit)) return;
  if (image && gisState(work.points.length, !!fitted, false).off[kind]) return;
  if (kind === 'geotiff' && !work.licence) { afterLicence = 'geotiff'; askLicence(); return; }   // the licence is written inside the file
  // The image's licence, asked once for this map, before its record is first written.
  if (kind === 'record' && !work.licence) { afterLicence = 'record'; askLicence(); return; }
  // What is written from the fit is written from the fit of the points as they are now, or not at all.
  const fit = kind === 'csv' || kind === 'prj' ? null : await currentFit();
  if (!image) return;
  if (!fit && kind !== 'csv' && kind !== 'prj') { refuse(W.fitGone); sayBy('out-said', W.fitGone, true); return; }
  const names = outputNames(image.about.name);
  if (kind === 'geotiff') { await saveGeotiff(fit, names.geotiff); return; }
  let text, type = 'text/plain';
  if (kind === 'csv') { text = pointsCsv(work.points); type = 'text/csv'; }
  else if (kind === 'world') text = worldFile(fit);
  else if (kind === 'prj') text = projectionFile();
  else if (kind === 'corners') { text = cornerSnippet(fit); type = 'application/json'; }
  else if (kind === 'aux') { try { text = auxXml(fit); refuse(''); } catch (e) { refuse(String(e?.message || e)); sayBy('out-said', String(e?.message || e), true); return; } type = 'application/xml'; }
  else if (kind === 'vrt') {
    // From the control points as they are now (the fit above is of exactly these, or nothing was written), for any fit.
    try { text = vrtWithGcps(work.points, { name: image.about.name, width: image.about.width, height: image.about.height, bands: image.bands }); refuse(''); } catch (e) { refuse(String(e?.message || e)); sayBy('out-said', String(e?.message || e), true); return; }
    type = 'application/xml';
  }
  else if (kind === 'record') {
    text = JSON.stringify(georeferenceRecord(work.points, fit, { image: { name: image.about.name, sha256: image.about.sha256, source: image.about.source ?? null }, licence: work.licence.licence, licenceUrl: work.licence.url ?? null,
      attribution: work.licence.attribution ?? null, version: toolsVersion }), null, 2) + '\n';
    type = 'application/json';
  } else return;
  if (await saveText(text, names[kind], type)) {
    say(W.saved(names[kind])); sayBy('out-said', W.saved(names[kind])); state.lastOutput = { kind, name: names[kind] }; outputsSaved.add(kind);
    // In a workflow at its step for these files, the save does the step (src/methodos/page.js, georefSaved): what it says is said here too.
    const told = await Promise.resolve(host.saved?.(kind, names[kind])).catch(() => null);
    if (told) { say(`${W.saved(names[kind])} ${told}`); sayBy('out-said', `${W.saved(names[kind])} ${told}`); }
  }
}
/** The outputs that say a straight fit only: a bent one has none of them. (The .vrt and the control points say any fit.) */
const STRAIGHT_ONLY = ['world', 'prj', 'corners', 'aux', 'geotiff'];
/**
 * What of the files for a GIS is not offered, and why, in words: { off: { vrt?, geotiff? } (the reason), notes: [text] }.
 * The kind of file and its bands are found when the image is taken (probeFile); until then the GeoTIFF waits.
 */
function gisState(n, hasFit, bent) {
  const off = {}, notes = [];
  if (!image) return { off, notes };
  const type = image.about.type, w = image.wrap;
  if (type !== 'image/jpeg') { off.geotiff = true; notes.push(W.gis.notJpeg(type === 'image/png' ? 'PNG' : 'WebP')); }
  else if (w === 'checking') { off.geotiff = true; notes.push(W.gis.checking); }
  else if (w && !w.ok) { off.geotiff = true; notes.push(W.gis.refused(w.why)); }
  if (image.bands === undefined) off.vrt = true;
  else if (image.bands === null) { off.vrt = true; notes.push(W.gis.vrtNoBands); }
  else if (hasFit && n < 3) { off.vrt = true; notes.push(W.gis.vrtFew); }
  if (hasFit && bent && !off.vrt) notes.push(W.gis.vrtNote);
  return { off, notes };
}
/** What the image's file is, for the GeoTIFF and the .vrt: whether a JPEG's bytes can be wrapped, and its colour bands. Done once, when it is taken. */
async function probeFile(img, type) {
  try {
    if (type === 'image/jpeg') { img.wrap = await inspectJpeg(img.file); img.bands = img.wrap.components ?? null; }
    else img.bands = await bandsOf(img.file, type);
  } catch (e) { img.wrap = type === 'image/jpeg' ? { ok: false, why: String(e?.message || e) } : null; img.bands = null; }
  if (image === img) render();
}
/** The GeoTIFF of the image as it is: the JPEG's own bytes (never copied: a Blob is made of the file and the head) with the fit's affine. */
async function saveGeotiff(fit, name) {
  let made;
  try {
    made = await geotiffParts(image.file, fit, { width: image.about.width, height: image.about.height, licence: work.licence.licence, attribution: work.licence.attribution ?? null, version: toolsVersion });
  } catch (e) { refuse(String(e?.message || e)); sayBy('out-said', String(e?.message || e), true); return; }
  refuse('');
  if (await saveBlob(new Blob(made.parts, { type: 'image/tiff' }), name)) {
    say(W.saved(name)); sayBy('out-said', W.saved(name)); state.lastOutput = { kind: 'geotiff', name }; outputsSaved.add('geotiff');
    const told = await Promise.resolve(host.saved?.('geotiff', name)).catch(() => null);
    if (told) { say(`${W.saved(name)} ${told}`); sayBy('out-said', `${W.saved(name)} ${told}`); }
  }
}
/**
 * The control points as a PLATO dataset (src/engine/georef/dataset.js), and, when asked, that dataset as Linked
 * Places Format. Apart from the other outputs: it needs no fit, asks the image's licence as the record does, and
 * is checked against PLATO's own rules first (src/georef/rules.js, whose worker starts here the first time). A dataset
 * that would not be valid is refused in words, and nothing is written.
 */
let datasetBusy = false;
async function saveDataset() {
  if (!image || !work.points.length || datasetBusy) return;
  if (!work.licence) { afterLicence = 'dataset'; askLicence(); return; }
  const said = $('dataset-said'), err = $('dataset-error'), names = outputNames(image.about.name), also = $('dataset-lpf').checked;
  const fail = (text) => { said.hidden = true; err.textContent = text; err.hidden = false; state.dataset = { phase: 'refused', error: text }; };
  err.hidden = true; said.textContent = W.dataset.checking; said.hidden = false; state.dataset = { phase: 'checking' };
  datasetBusy = true;
  try {
    // The fit is said of each point only when it is the fit of exactly these points as they are now (one being made is waited for).
    const fit = await currentFit();
    if (!image || !work.points.length) { said.hidden = true; state.dataset = { phase: 'idle' }; return; }
    let doc;
    try {
      doc = controlPointDataset(work.points, { image: { name: image.about.name, sha256: image.about.sha256, width: image.about.width, height: image.about.height, source: image.about.source ?? null }, licence: work.licence, fit,
        contributor: rememberedContributor(), version: toolsVersion });
    } catch (e) { fail(W.dataset.refused(String(e?.message || e))); return; }
    let problems;
    try { problems = await platoProblems(doc); } catch (e) { fail(W.dataset.noRules(String(e?.message || e))); return; }
    if (!Array.isArray(problems)) { fail(W.dataset.noRules('the check gave no answer')); return; }
    if (problems.length) { fail(W.dataset.refused(problems[0])); return; }
    const written = [];
    if (await saveText(JSON.stringify(doc, null, 2) + '\n', names.dataset, 'application/json')) written.push(names.dataset);
    let drops = [];
    if (written.length && also) {
      const lpf = datasetLpf(doc);
      drops = dropWords(lpf.drops);
      if (await saveText(JSON.stringify(lpf.collection, null, 2) + '\n', names.lpf, 'application/geo+json')) written.push(names.lpf);
    }
    if (!written.length) { said.hidden = true; state.dataset = { phase: 'idle' }; return; }
    const lost = written.length > 1 ? W.dataset.lpfDrops(drops) : '';
    said.textContent = [written.map((n) => W.saved(n)).join(' '), lost].filter(Boolean).join(' ');
    say(written.map((n) => W.saved(n)).join(' '));
    state.dataset = { phase: 'saved', files: written, places: doc.spatialEntities.length, drops };
    state.lastOutput = { kind: 'dataset', name: names.dataset }; outputsSaved.add('dataset');
    const told = await Promise.resolve(host.saved?.('dataset', names.dataset)).catch(() => null);
    if (told) say(`${W.saved(names.dataset)} ${told}`);
  } finally { datasetBusy = false; }
}
function askLicence() {
  // An image from Wikimedia Commons: what Commons gave is said, and offered in the fields, for the user to confirm or correct. Never taken unasked.
  const l = work.licence, s = image.about.source?.stated ?? null, from = l ? null : licenceOffered(image.about.source);
  $('licence-from').textContent = s ? W.commons.licence.said(s) : '';
  $('licence-from').hidden = !s;
  $('licence-text').value = l ? (l.licence !== W.licence.publicDomainValue || s ? l.licence : '') : from?.licence || '';
  $('licence-credit').value = l ? l.attribution || '' : from?.attribution || '';
  $('licence-error').hidden = true;
  $('licence-form').hidden = false; $('licence-line').hidden = true;
  $(s ? 'licence-text' : 'licence-pd').focus();   // what Commons gave is in the fields: the one-click "public domain" is not put under the Enter key
}
function licenceGiven(l) {
  if (l.error) { const e = $('licence-error'); e.textContent = l.error; e.hidden = false; return; }
  work.licence = licenceConfirmed(l, image.about.source); keep();
  tiles.licenceChanged();   // the licence is written inside the tiles' file: one made before says the old one
  gtiff.licenceChanged();   // and inside a GeoTIFF's
  $('licence-form').hidden = true;
  render();
  const waiting = afterLicence; afterLicence = null;
  if (waiting === 'dataset') saveDataset(); else if (waiting === 'tiles') tiles.start(); else if (waiting === 'geotiff-tiled') gtiff.start(); else if (waiting === 'geotiff') output('geotiff'); else if (waiting) output('record');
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
  taking++; fitSeq++; cancelTiff();
  answerReplace(false, { quiet: true });   // a question still open about another image goes with the map
  await tiles.reset(); await gtiff.reset();   // a run in hand is stopped first: its files are in the folder about to be removed
  await store.forget();
  if (image) URL.revokeObjectURL(image.url);
  image = null; fitted = null; problem = null; pending = { pixel: null, geo: null }; redo = null; putBack = null; mesh = null; fold = null; warped = null; warpSeq++; warping = null;
  work = { fit: 'helmert', points: [], licence: null, opacity: 0.7 };
  drawOverlay();
  $('img').removeAttribute('src');
  $('licence-form').hidden = true;
  phase = 'empty'; state.kept = null; state.workKept = null;
  commons?.reset();
  refuse(''); showWork(); say(W.forgotten);
  $('file').focus();
  // An image offered while the map was being forgotten was asked about (the map was still in hand): there is nothing to lose now, so it is taken.
  if (replacing) answerReplace(true, { quiet: true });
}

// ---- Another image, when this one has control points -----------------------------------------------
let replacing = null;   // the image offered in place of the one in hand, while the question is open: { file, source, done }
let restoring = Promise.resolve();   // what was kept in this browser being taken up again as the tool starts (mountGeoref): until it has ended, `image` does not yet say whether there is a map in hand
/**
 * An image offered as the map (chosen, dropped, or fetched from Wikimedia Commons). With no control points in hand it is taken at
 * once. With some, taking it would remove them (they are counted in the pixels of the image in hand), so it is asked first, in the
 * page: the points can be saved, the map kept, or replaced. A file that is not an image at all is not asked about: take() refuses
 * it in words, and the map in hand stays. Gives what take() gives; false when the map in hand was kept.
 */
async function offer(file, source = null) {
  answerReplace(false, { quiet: true });
  // A map kept in this browser is still being read back (after a reload, say): whether there are control points to lose is not known until it has been.
  await restoring;
  if (!image || !work.points.length) return take(file, null, source);
  let head = null;
  try { head = new Uint8Array(await file.slice(0, 12).arrayBuffer()); } catch { head = null; }
  if (!kindOf(head) && !typeOf(file)) return take(file, null, source);
  if (!image || !work.points.length) return take(file, null, source);
  answerReplace(false, { quiet: true });   // another was offered while this one's first bytes were read: the later one is asked about
  refuse('');
  replacing = { file, source, done: null };
  $('replace-said').textContent = '';
  $('replace').hidden = false;
  drawReplace();
  $('replace').scrollIntoView({ block: 'nearest', behavior: 'auto' });
  $('replace-keep').focus({ preventScroll: true });   // Enter keeps the map: nothing is lost by a key pressed too soon
  return new Promise((done) => { replacing.done = done; });
}
/**
 * The question as it stands now: the map in hand by its name and its control points as they are counted now (they can be added,
 * deleted or read from a file while it is open). With no control points left there is nothing to ask: the image offered is taken.
 */
function drawReplace() {
  const r = replacing;
  if (!r) return;
  if (!image || !work.points.length) { answerReplace(true, { quiet: true }); return; }
  $('replace-ask').textContent = W.replace.ask(r.file.name, image.about.name, work.points.length);
  state.replace = { name: r.file.name, was: image.about.name, points: work.points.length };
}
/** The question answered: `go` replaces the map with the image offered; otherwise the map in hand is kept as it is, and that is said. */
function answerReplace(go, { quiet = false } = {}) {
  const r = replacing;
  if (!r) return;
  replacing = null; state.replace = null;
  const was = image?.about.name;
  if (!quiet) $('file').focus({ preventScroll: true });   // before the button pressed is hidden: back where an image is chosen
  $('replace').hidden = true;
  if (go) { const took = take(r.file, null, r.source); r.done?.(took); return; }
  if (!quiet && was) say(W.replace.kept(was));
  r.done?.(false);
}

// ---- The page's events -----------------------------------------------------------------------------
function listen() {
  const drop = $('drop');
  const chosen = (list) => {
    const files = [...list];
    if (!files.length) return;
    commons?.cancel();
    offer(files[0]).then((took) => {
      if (files.length > 1 && phase === 'ready' && !state.error && took === true) refuse(W.oneImage);
      // A file refused: the focus goes back to where one is chosen (the refusal is read out as an alert), not to the top of the page.
      if (took !== true && state.error && !replacing) $('file').focus({ preventScroll: true });
    });
  };
  $('replace-csv').onclick = async () => { const before = state.lastOutput; await output('csv'); if (replacing && state.lastOutput && state.lastOutput !== before) $('replace-said').textContent = W.saved(state.lastOutput.name); };
  $('replace-keep').onclick = () => answerReplace(false);
  $('replace-go').onclick = () => answerReplace(true);
  $('file').onchange = (e) => { chosen(e.target.files); e.target.value = ''; };
  drop.ondragover = (e) => { e.preventDefault(); drop.classList.add('over'); };
  drop.ondragleave = () => drop.classList.remove('over');
  drop.ondrop = (e) => { e.preventDefault(); drop.classList.remove('over'); chosen(e.dataTransfer.files); };
  $('forget').onclick = forget;
  $('cancel').onclick = () => { pending = { pixel: null, geo: null }; redo = null; render(); };
  listenName();
  tiles.listen(); gtiff.listen();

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
  // The background map: what is chosen is what was listed, not what storage holds by then.
  $('basemap').addEventListener('change', (e) => { const b = e.target.name === 'georef-basemap' ? listedBasemaps.get(e.target.value) : null; if (b && !b.disabled) wantBasemap(b); });
  $('basemap').addEventListener('click', (e) => { if (e.target.id === 'georef-basemap-use') { const w = basemaps.wanted(); if (w && listedBasemaps.has(w.id)) wantBasemap(w); } });

  $('numbers-form').onsubmit = (e) => {
    e.preventDefault();
    const said = $('n-error'), read = (id) => { const t = $(id).value.trim().replace(',', '.'); return t === '' ? NaN : Number(t); };
    const v = ['n-x', 'n-y', 'n-lon', 'n-lat'].map(read);
    if (!v.every(Number.isFinite)) { said.textContent = W.numbersBad; said.hidden = false; return; }
    said.hidden = true;
    // Kept to the figures a click is kept to: a hundredth of a pixel, and seven places of a degree (about a centimetre).
    // Typed, not marked on the world map: recorded as entered.
    if (add({ pixel: [round(v[0], 2), round(v[1], 2)], geo: [round(v[2], 7), round(v[3], 7)], origin: 'entered' }, null, said)) for (const id of ['n-x', 'n-y', 'n-lon', 'n-lat']) $(id).value = '';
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
  $('licence-change').onclick = () => { afterLicence = null; askLicence(); };
  $('licence-pd').onclick = () => licenceGiven({ licence: W.licence.publicDomainValue });
  $('licence-form').onsubmit = (e) => { e.preventDefault(); licenceGiven(licenceFromForm($('licence-text').value, $('licence-credit').value)); };
  $('licence-cancel').onclick = () => { afterLicence = null; $('licence-form').hidden = true; render(); };
  $('dataset-save').onclick = saveDataset;
  $('import').onchange = (e) => { const f = e.target.files[0]; e.target.value = ''; if (f && image) importCsv(f); };
  $('put-back').onclick = () => { if (!putBack) return; work.points = putBack; putBack = null; keep(); refit({ show: true }); };
  window.addEventListener('resize', () => { if (shown) drawView(); });
}

/**
 * Mount the tool in `rootEl` (once in a page): { show(), hide() }. What was kept in this browser, if
 * working data is kept (or this load follows a reload for a permission), is taken up again.
 */
export function mountGeoref(rootEl, given = {}) {
  if (root) throw new Error('The tool is mounted once in a page.');
  root = rootEl; host = given || {};
  try { requests = Math.max(0, Math.floor(Number(sessionStorage.getItem(REQUESTS)) || 0)); } catch { requests = 0; }
  state = (window.__georef = { phase: 'loading', tool: TOOL_NAME, image: null, points: [], result: null, mapReadyCount: 0, overlay: null });
  store = georefStore();
  tiles = tilesPanel({ $, W, esc, state, version: toolsVersion, image: () => image, work: () => work, fitted: () => fitted, mesh: () => mesh, fold: () => fold, short: shortNow, foldWith, meshOf, currentFit,
    askLicence: (after) => { afterLicence = after; askLicence(); }, say, saveBlob, overlay: drawOverlay, others: () => gtiff?.mineNames() ?? [], canShow: () => !!mapApi && !mapApi.none && styleReady,
    saved: async (kind, name) => {
      say(W.saved(name)); sayBy('tiles-saved', W.saved(name)); state.lastOutput = { kind, name }; outputsSaved.add(kind);
      const told = await Promise.resolve(host.saved?.(kind, name)).catch(() => null);
      if (told) { say(`${W.saved(name)} ${told}`); sayBy('tiles-saved', `${W.saved(name)} ${told}`); }
    } });
  gtiff = geotiffPanel({ $, W, esc, state, version: toolsVersion, image: () => image, work: () => work, fitted: () => fitted, mesh: () => mesh, fold: () => fold, short: shortNow, foldWith, meshOf, currentFit,
    askLicence: (after) => { afterLicence = after; askLicence(); }, say, saveBlob, saved: async (kind, name) => {
      say(W.saved(name)); sayBy('gt-saved', W.saved(name)); state.lastOutput = { kind, name }; outputsSaved.add(kind);
      const told = await Promise.resolve(host.saved?.(kind, name)).catch(() => null);
      if (told) { say(`${W.saved(name)} ${told}`); sayBy('gt-saved', `${W.saved(name)} ${told}`); }
    } });
  root.innerHTML = html();
  listen();
  // A map named on Wikimedia Commons, in place of a file chosen: its form, and every request it makes, are a module of their own.
  import('./commons-ui.js').then((m) => { commons = m.mountCommons($('commons'), { state, version: toolsVersion, take: (file, source) => offer(file, source) }); publish(); })
    .catch((e) => { console.warn('The form for a map on Wikimedia Commons could not be loaded:', e?.message || e); });
  // The World Historical Gazetteer's permission, said where the image is chosen (the name route needs it), and again in the name route's form.
  try { permissions.needs($('whg'), 'gazetteer', 'whg'); } catch { /* no line: the note stands alone */ }
  // A request refused for want of permission stops the one in flight, with why (as Chora's adoption is told).
  host.onRefused?.((e) => nameFlight?.ctl.abort(e));
  permissions.token.onChange?.(() => { if (naming.open) { drawToken(); if (naming.refused === 'token' && permissions.token.get() !== null) { naming.refused = null; scheduleName(true); } renderName(); } });
  // A reload for a permission keeps the map and its points (they are kept already); a point half placed is said to be lost.
  permissions.onBeforeReload(async () => {
    if (!image) return;
    await store.settled();
    try { sessionStorage.setItem(RELOADING, '1'); } catch { /* storage refused: kept only if working data is */ }
  }, { loses: () => (shown && naming.open && naming.answer?.kind === 'found' ? W.name.reloadLoses : shown && (pending.pixel || pending.geo) ? W.reloadLoses : null) });
  permissions.onChange?.(() => { if (!permissions.keepWorkingData() && !image) store.forget(); if (naming.open) renderName(); basemapPermissionChanged(); });
  // Whether this load follows a reload for a permission: the page read the flag as it started (src/lib/georef-kept.js), and says; with no page, it is read here.
  const reloaded = typeof host.reloaded === 'boolean' ? host.reloaded : takeReloadFlag();
  const started = restoring = (async () => {
    // What the page let go as it started (working data not kept) is gone before anything is read or kept here.
    await Promise.resolve(host.forgotten).catch(() => {});
    // The user keeps no working data between visits: what was kept goes, unless this load is the reload a permission asked for.
    if (!permissions.keepWorkingData() && !reloaded) { await store.forget(); return; }
    const kept = await store.read().catch(() => null);
    if (kept && !image && phase !== 'reading') await take(kept.file, kept);
  })().catch(() => {}).then(() => { loaded = true; publish(); });
  return {
    show() { shown = true; started.then(() => { if (shown) layout(); }); layout(); publish(); },
    hide() { shown = false; publish(); },
    started,
    /** The Scope in force changed (src/scope-page.js told the page): the name route says the new one. */
    scopeChanged() {
      if (!naming.open) return;
      // Nothing is asked by a change of Scope (the editor makes one at every tick of a box): what was found within the old one goes, and Enter asks within the new.
      clearTimeout(nameTimer);
      const where = hasWhere(scopeNow());
      rankSeq++;
      Object.assign(naming, { phase: where ? 'scope-changed' : 'refused', refused: where ? null : 'scope', problem: null, answer: null, ranked: [], seed: null, looking: null, asked: null, widen: null, scopedEmpty: false });
      renderName(); publish();
    },
    /** What a workflow's step asks of the tool: the image's name, how many points, whether they are fitted, and the files saved since the page loaded. */
    summary: () => ({ image: image?.about.name ?? null, points: work.points.length, fitted: !!fitted, saved: [...outputsSaved] }),
  };
}
