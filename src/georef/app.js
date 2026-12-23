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
import { TOOL_NAME, FIT_CHOICES, isStraight, controlPoint, checkPoints, assess, fitIsOf, fmtMetres, cornersOf, pastTheDateLine, scaleWarning, worldFile, projectionFile, cornerSnippet, pointsCsv, readPointsCsv, georeferenceRecord } from '../engine/georef/author.js';
import { NAME_LIMIT, SHOWN_AT_ONCE, PAUSE_MS, hasWhere, enoughTyped, nameQueries, answerOf, namedPoint, problemKind, widenOf, widenNote, discRadiusKm, nearQueries, nearRadiusKm, NEAR_AUTO_POINTS, NEAR_MIN_POINTS, NEAR_PAUSE_MS, sourceName } from '../engine/georef/name-route.js';
import { NEAR_SHOWN, nearAnswer, inScope, groupNear, nearMarginKm, filterNear, nearNote, createNearCache } from '../engine/georef/nearby.js';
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
import { georefStore, LOCK_WAIT, georefPrefs, georefUi, uiOf, DRAW_MODES, PREFS } from './store.js';
import { licenceOffered, licenceConfirmed } from '../engine/georef/commons.js';   // an image from Wikimedia Commons: what it gave, to confirm (the form is ./commons-ui.js, loaded at mount)
import { forwardMesh, previewPlan, drawMesh, beyondWorld } from '../engine/georef/warp.js';
import { soundFit } from '../engine/georef/omit.js';
import { readPanel } from './read-ui.js';
import { clickAction, readsByItself, searchesAtClick, opensAtClick, nearRefusal, afterFirstRead } from '../engine/georef/read-flow.js';
import { tilesPanel } from './tiles-panel.js';
import { geotiffPanel } from './geotiff-panel.js';
import { fallbackOf, detailZoom, showZoom, creditOf, aboveBasemap, VILLAGE_ZOOM } from './basemap-choice.js';
import { RELOADING, CHANNEL, takeReloadFlag } from '../lib/georef-kept.js';   // sessionStorage: this load follows a reload for a permission (read by the page as it starts, or here)
import { label, whenReleased } from '../lib/press.js';

const REQUESTS = 'plato-tools.georef.requests';
const SHOW_TABS = ['image', 'world', 'both'];   // the tabs, in their order (store.js keeps the one chosen as `show`)
     // sessionStorage: how many requests the name route has sent in this tab (a number, nothing else)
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
// Which pane is shown (the map image, the world map, or both): `choice` is the one chosen and remembered (store.js, georefPrefs; null:
// not chosen, the width decides), `wide` whether there is the width for both (50rem), `visit` the other pane shown for a moment in
// place of the one chosen ({ to, why: 'mark' | 'show', from }): to mark the point's other half, or to look at a candidate.
let prefs = null, showing = { choice: null, wide: true, visit: null }, wholeWaits = false, returned = '';
// How the page is used, kept in this browser (store.js, georefUi; not working data): the drawing mode chosen, and whether the control points'
// pane and the fit's notes were left open.
let ui = uiOf(null), uiKept = null;
function readUi() { uiKept ??= georefUi(); ui = uiKept.read(); return ui; }
function setUi(part) { uiKept ??= georefUi(); ui = uiKept.set({ ...ui, ...part }); }
/** Whether the gazetteer's tools may be used: they wait for a token (the World map tab asks for it). */
const hasToken = () => permissions.token.get() !== null;
/** The drawing mode in force: a linked box only with a token (it is for reading a name to look up), else a point. */
const drawMode = () => (ui.draw === 'box' && hasToken() ? 'box' : 'point');
// The places near a click (src/engine/georef/nearby.js): asked for a moment after a click on the image, once there is a fit.
// `phase`: 'idle' | 'ask' (the one question, before the first request) | 'waiting' | 'asking' | 'found' | 'none' | 'capped' | 'problem'.
// `everyFailed`: "Show every kind of place" could not be listed ({ kind: 'capped' | 'problem', km }), and the list is as it was; `back`: that list,
// kept while every kind is asked for. `radiusKm`: the radius asked for, and once answered how far out the answer is complete (`cut`: a list
// was cut off, so that is how far the nearest reach: nearby.js, nearAnswer).
const noNear = () => ({ phase: 'idle', why: null, pixel: null, places: [], shown: NEAR_SHOWN, plan: null, radiusKm: null, cut: false, every: false, dropped: 0, applied: null, seed: null, problem: null, everyFailed: null, back: null });
let near = noNear(), nearTimer = null, nearFlight = null, nearSeq = 0;
const nearAnswers = createNearCache();   // in memory only, by the position as sent, the radius and the filters
let view = { s: 1, tx: 0, ty: 0 }, viewFitted = false, viewAuto = true, viewBox = [0, 0];   // viewAuto: the whole image is shown as fitted, not yet moved or zoomed by hand
let fitDone = Promise.resolve();   // the fit being made now, or the last made: what a file written from the fit waits for (currentFit)
let fitted = null, problem = null, fitSeq = 0, taking = 0, overlayUrl = null, putBack = null, phase = 'empty', loaded = false;
// The fit's forward mesh (warp.js), and where it folds the image over (null: nowhere; a straight fit cannot). For a fit
// that bends, the copy shown warped for the world map: { of, canvas, corners, width, height }, of the fit whose key is `of`.
let mesh = null, fold = null, gaveUp = null, warped = null, warpSeq = 0, warping = null, tiles = null, gtiff = null, reader = null;   // warping: the key of the fit whose warped copy is being drawn now
// The background map: the one shown; why another could not be; the pasted one chosen by a click in this load (the only
// pasted one that may be used: src/chora/basemaps.js, automatic); those listed, by id; the ids of the layers the style came with.
let shownBasemap = null, basemapError = null, chosenHere = null, listedBasemaps = new Map(), basemapSeq = 0, styleLayers = [], enforced = true;
const styleSources = new Map();   // the sources of the style shown, as the map has read them: { type, maxzoom } by id
const $ = (id) => root.querySelector(`#georef-${id}`);

const F = W.frame;
/** A small "?" whose tooltip holds what would else be a paragraph on the page (src/lib/tooltip.js makes it focusable, and its tip its description). */
const help = (text, id = '') => `<span class="georef-q"${id ? ` id="${id}"` : ''} data-tip="${esc(text)}" role="note" aria-label="${esc(F.help)}">?</span>`;
/** The image's zoom buttons, as the world map's own (MapLibre's navigation control: its classes, its look, its place at the top right), with "Whole image" below them. */
const zoomCtl = () => `<div class="maplibregl-ctrl maplibregl-ctrl-group georef-zoomctl" role="group" aria-label="${esc(W.zoomIn)}, ${esc(W.zoomOut)}">
  <button type="button" id="georef-zoom-in" class="maplibregl-ctrl-zoom-in" aria-label="${esc(W.zoomIn)}" data-tip="${esc(W.zoomIn)}" data-tip-side="left"><span class="maplibregl-ctrl-icon" aria-hidden="true"></span></button>
  <button type="button" id="georef-zoom-out" class="maplibregl-ctrl-zoom-out" aria-label="${esc(W.zoomOut)}" data-tip="${esc(W.zoomOut)}" data-tip-side="left"><span class="maplibregl-ctrl-icon" aria-hidden="true"></span></button>
  <button type="button" id="georef-zoom-fit" class="georef-ctrl-fit" aria-label="${esc(F.zoomFit)}" data-tip="${esc(F.zoomFit)}" data-tip-side="left"><span class="georef-fit-icon" aria-hidden="true"></span></button>
</div>`;

const html = () => `
  <nav id="georef-start" class="georef-start" aria-labelledby="georef-start-h">
    <h3 id="georef-start-h" class="visually-hidden">${esc(F.steps.label)}</h3>
    <ol id="georef-steps" class="georef-steps">
      ${F.steps.items.map((t, i) => `<li data-step="${i + 1}"><button type="button" class="georef-step" data-step-go="${i + 1}" data-tip="${esc(F.steps.tips[i])}"><span class="georef-step-n" aria-hidden="true">${i + 1}</span> <span class="georef-step-t">${esc(t)}</span><span class="georef-step-state visually-hidden"></span></button></li>`).join('')}
    </ol>
    <p id="georef-steps-done" class="georef-steps-done" hidden><span id="georef-steps-done-words"></span></p>
    <button type="button" id="georef-steps-toggle" class="link georef-steps-toggle" aria-controls="georef-steps" aria-expanded="true">${esc(F.steps.hide)}</button>
  </nav>
  <p id="georef-status" class="georef-status" role="status" aria-live="polite"></p>
  <p id="georef-error" class="warn" role="alert" hidden></p>
  <div id="georef-kept-warning" class="warn georef-unkept" hidden><p id="georef-unkept-words" role="alert"></p>
    <p class="georef-replace-acts"><button type="button" id="georef-unkept-csv" class="primary">${esc(W.unkept.csv)}</button> <button type="button" id="georef-unkept-earlier" hidden></button> <button type="button" id="georef-unkept-go"></button></p></div>
  <div id="georef-shell" class="georef-shell">
  <div class="georef-mainpane">
    <div id="georef-tabs" class="georef-tabs" role="tablist" aria-label="${esc(F.tabs.label)}">
      ${SHOW_TABS.map((k) => `<button type="button" role="tab" id="georef-tab-${k}" data-view="${k}" aria-controls="${k === 'both' ? 'georef-panes' : `georef-pane-${k}`}" aria-selected="false" tabindex="-1">${esc(F.tabs[k])}</button>`).join('')}
    </div>
    <div class="georef-panes" id="georef-panes" data-show="image">
      <div class="georef-pane" id="georef-pane-image" role="tabpanel" aria-labelledby="georef-tab-image">
        <h3 id="georef-image-h" class="visually-hidden">${esc(W.imagePane)}</h3>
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
        <div id="georef-work" class="georef-work" hidden>
          <p class="georef-image-line"><span id="georef-image-line"></span> <button type="button" id="georef-forget" class="link">${esc(W.forget)}</button></p>
          <div id="georef-forget-ask" class="georef-replace" role="group" aria-labelledby="georef-forget-words" hidden>
            <p id="georef-forget-words" class="georef-replace-ask"></p>
            <p class="note">${esc(W.forgetAsk.note)}</p>
            <p class="georef-replace-acts"><button type="button" id="georef-forget-csv">${esc(W.forgetAsk.csv)}</button> <button type="button" id="georef-forget-keep" class="primary">${esc(W.forgetAsk.keep)}</button> <button type="button" id="georef-forget-go">${esc(W.forgetAsk.go)}</button></p>
            <p id="georef-forget-said" class="note" role="status" aria-live="polite"></p>
          </div>
          <p id="georef-turned" class="note" hidden></p>
        </div>
        <div class="georef-viewwrap" id="georef-image-wrap" hidden>
          <div id="georef-image-view" class="georef-view" tabindex="0" role="group" aria-labelledby="georef-image-h" aria-describedby="georef-image-help">
            <div id="georef-stage" class="georef-stage"><img id="georef-img" alt="" draggable="false"></div>
            <div id="georef-image-marks" class="georef-marks" aria-hidden="true"></div>
            <div id="georef-read-boxes" class="georef-readboxes" hidden></div>
            <svg id="georef-read-link" class="georef-readlink" hidden aria-hidden="true"></svg>
            <span class="georef-cross" aria-hidden="true"></span>
            <span id="georef-draw-hint" class="georef-draw-hint" role="status" aria-live="polite" hidden></span>
          </div>
          <div class="georef-viewbar georef-tools"><button type="button" id="georef-image-centre" aria-label="${esc(W.atCentreImage)}">${esc(W.atCentre)}</button> ${help(W.imageHelp, 'georef-image-help')}</div>
          <div class="georef-ctl-right">${zoomCtl()}</div>
        </div>
      </div>
      <div class="georef-pane" id="georef-pane-world" role="tabpanel" aria-labelledby="georef-tab-world" hidden>
        <h3 id="georef-world-h" class="visually-hidden">${esc(W.worldPane)}</h3>
        <div class="georef-worldbar">
          <details id="georef-token-box" class="georef-token-box">
            <summary><span id="georef-token-summary"></span></summary>
            <div id="georef-name-token" class="georef-name-token"></div>
            <p id="georef-token-permission" hidden></p>
          </details>
          <section id="georef-scope" class="georef-scope" aria-labelledby="georef-scope-h">
            <h4 id="georef-scope-h">${esc(F.scope.heading)}</h4>
            <svg id="georef-scope-shape" class="georef-scope-shape" viewBox="0 0 40 30" role="img" aria-label="${esc(F.scope.shape)}" hidden></svg>
            <span id="georef-scope-where" class="georef-scope-where"></span>
            <details id="georef-scope-types" class="georef-scope-types"><summary id="georef-scope-types-sum"></summary><ul id="georef-scope-type-list"></ul></details>
            <button type="button" id="georef-scope-define"></button>
          </section>
          <section id="georef-imagefit" class="georef-imagefit" aria-labelledby="georef-imagefit-h">
            <h4 id="georef-imagefit-h">${esc(F.imageFit.heading)}</h4>
            <fieldset class="georef-fit-choice"><legend>${esc(F.imageFit.fit)} ${help(W.fit)}</legend>
              ${Object.entries(FIT_CHOICES).map(([k, c]) => `<label data-tip="${esc(c.words)}"><input type="radio" name="georef-fit" value="${k}"> ${esc(fitName(k))}</label>`).join(' ')}
            </fieldset>
            <p class="georef-opacity"><label for="georef-opacity">${esc(F.imageFit.solid)}</label> <input type="range" id="georef-opacity" min="0" max="100" step="5" value="70"> ${help(W.opacity, 'georef-opacity-tip')}</p>
          </section>
        </div>
        <div class="georef-viewwrap">
          <div class="georef-view georef-mapwrap" role="group" aria-labelledby="georef-world-h" aria-describedby="georef-world-help">
            <div id="georef-map"></div>
            <div id="georef-map-marks" class="georef-marks" aria-hidden="true"></div>
            <span class="georef-cross" aria-hidden="true"></span>
          </div>
          <div class="georef-viewbar georef-tools"><button type="button" id="georef-map-centre" aria-label="${esc(W.atCentreWorld)}">${esc(W.atCentre)}</button> ${help(W.worldHelp, 'georef-world-help')}</div>
        </div>
        <div id="georef-basemap" class="georef-basemap">
          <details id="georef-basemaps"><summary><span id="georef-basemap-on"></span> <span class="georef-basemap-change">${esc(W.basemap.change)}</span></summary>
            <p id="georef-basemap-line" class="georef-basemap-line"></p>
            <p id="georef-basemap-credit" class="note"></p>
            <p class="note">${esc(W.basemap.chooserNote)}</p>
            <div id="georef-basemap-options"></div>
            <p class="note">${esc(W.basemap.pastedNote)}</p>
          </details>
          <p id="georef-basemap-fallback" class="warn" role="status" hidden></p>
          <div id="georef-basemap-needs"></div>
        </div>
      </div>
    </div>
  </div>
  <aside id="georef-column" class="georef-column" aria-label="${esc(F.column)}">
    <div id="georef-next" class="georef-next" tabindex="-1"><p id="georef-next-words"></p>
      <p class="georef-next-acts"><button type="button" id="georef-go-other" class="primary" hidden></button> <button type="button" id="georef-name-open" data-tip="${esc(W.name.openTip)}" hidden>${esc(W.name.open)}</button> <button type="button" id="georef-near-offer" hidden>${esc(W.name.near.offer)}</button> <button type="button" id="georef-near-go" class="georef-near-go" hidden></button> <button type="button" id="georef-finer" hidden>${esc(W.finer.offer)}</button> <button type="button" id="georef-visit-back" hidden></button> <button type="button" id="georef-cancel" class="georef-cancel" hidden>${esc(W.cancelPending)}</button></p></div>
    <div id="georef-near-ask" class="georef-replace georef-near-ask" role="group" aria-labelledby="georef-near-ask-words" hidden>
      <p id="georef-near-ask-words">${esc(W.name.near.askShort)}</p>
      <details class="georef-why"><summary>${esc(W.name.near.askWhy)}</summary><p class="note">${esc(W.name.near.ask(WHG_REQUESTS_A_DAY))}</p></details>
      <p class="georef-replace-acts"><button type="button" id="georef-near-yes">${esc(W.name.near.yes)}</button> <button type="button" id="georef-near-no">${esc(W.name.near.no)}</button></p>
    </div>
    <section id="georef-controls" class="georef-box georef-controls" aria-labelledby="georef-controls-h">
      <h3 id="georef-controls-h" class="visually-hidden">${esc(F.controls)}</h3>
      <fieldset id="georef-mode" class="georef-mode"><legend>${esc(F.mode.legend)} ${help(F.mode.tip)}</legend>
        <span class="georef-seg"><label><input type="radio" name="georef-draw" value="point"> ${esc(F.mode.point)}</label><label><input type="radio" name="georef-draw" value="box"> ${esc(F.mode.box)}</label></span>
      </fieldset>
      <p id="georef-readon" class="georef-readon"><label><input type="checkbox" id="georef-read-auto"> ${esc(F.readOn.label)}</label> ${help(F.readOn.tip, 'georef-readon-tip')}</p>
      <p id="georef-gate" class="georef-gate" hidden><span>${esc(F.gate)}</span> <button type="button" id="georef-gate-go" class="link">${esc(F.goWorld)}</button></p>
      <p class="georef-col-scope"><span id="georef-col-scope"></span> <button type="button" id="georef-col-scope-edit" class="link"></button></p>
    </section>
    <section id="georef-name" class="georef-box georef-name" aria-labelledby="georef-name-h">
      <h3 id="georef-name-h" tabindex="-1">${esc(W.name.heading)} ${help(W.name.lede, 'georef-name-lede')}</h3>
      <p id="georef-name-empty" class="note georef-name-empty"></p>
      <div id="georef-name-body" hidden>
      <div id="georef-near" class="georef-near" hidden>
        <h4 id="georef-near-h" tabindex="-1" aria-describedby="georef-near-said">${esc(W.name.near.heading)}</h4>
        <p id="georef-near-said" class="georef-name-said" role="status" aria-live="polite"></p>
        <p id="georef-near-order" class="note georef-near-order" hidden></p>
        <p id="georef-near-told" class="note" hidden></p>
        <p id="georef-near-warning" class="warn georef-near-warning" hidden>${esc(W.name.near.selfShort)}</p>
        <details id="georef-near-about" class="georef-near-about" hidden><summary>${esc(W.name.near.about)}</summary>
          <p id="georef-near-about-order" class="note">${esc(W.name.near.order)}</p>
          <p id="georef-near-note" class="note"></p>
          <p id="georef-near-on-map" class="note">${esc(W.name.near.onMap)}</p>
          <p id="georef-near-self" class="note">${esc(W.name.near.selfConfirm)}</p>
        </details>
        <ol id="georef-near-found" class="georef-name-found" aria-labelledby="georef-near-h"></ol>
        <p class="georef-near-acts"><button type="button" id="georef-near-more" hidden></button> <button type="button" id="georef-near-every" hidden>${esc(W.name.near.every)}</button></p>
      </div>
      <p class="georef-near-switch"><label><input type="checkbox" id="georef-near-on"> ${esc(W.name.near.switch)}</label> ${help(W.name.near.switchTip(WHG_REQUESTS_A_DAY), 'georef-near-on-tip')}</p>
      <p id="georef-near-hint" class="note" hidden></p>
      <p class="georef-name-scope"><span id="georef-name-scope"></span> <button type="button" id="georef-scope-edit" class="link"></button> ${help(W.name.scopeTip, 'georef-name-scope-tip')}</p>
      <p id="georef-name-permission" hidden></p>
      <p id="georef-name-tokengate" class="georef-gate" hidden><span>${esc(F.gate)}</span> <button type="button" id="georef-name-tokengate-go" class="link">${esc(F.goWorld)}</button></p>
      <p class="georef-fields">
        <label>${esc(W.name.label)} <input id="georef-name-label" maxlength="200" size="26" autocomplete="off" spellcheck="false"></label>
        <label>${esc(W.name.modern)} <input id="georef-name-modern" maxlength="200" size="26" autocomplete="off" spellcheck="false"></label>
        <button type="button" id="georef-name-close">${esc(W.name.close)}</button>
      </p>
      <div id="georef-read-slot">${reader.html()}</div>
      <p id="georef-name-refused" class="warn" role="alert" hidden></p>
      <p id="georef-name-said" class="georef-name-said" role="status" aria-live="polite"></p>
      <div id="georef-name-widen" class="georef-name-widen" hidden>
        <p id="georef-name-widen-offer" class="note"></p>
        <p><button type="button" id="georef-name-wide"></button> <button type="button" id="georef-name-disc"></button></p>
        <p id="georef-name-widen-fit" class="note"></p>
        <p id="georef-name-widen-said" class="note" role="status"></p>
      </div>
      <p id="georef-name-gate" class="warn" hidden>${esc(W.name.scaleGate)}</p>
      <p id="georef-name-warning" class="note" hidden>${esc(W.name.warningShort)} ${help(W.name.warning, 'georef-name-warning-tip')}</p>
      <p id="georef-name-take" class="georef-take" hidden><label data-tip="${esc(W.name.takePos.tip)}"><input type="checkbox" id="georef-take-pos"> ${esc(W.name.takePos.label)}</label> <label data-tip="${esc(W.name.takeName.tip)}"><input type="checkbox" id="georef-take-name"> ${esc(W.name.takeName.label)}</label></p>
      <ol id="georef-name-found" class="georef-name-found"></ol>
      <p><button type="button" id="georef-name-more" hidden></button></p>
      <p class="note georef-name-usedline"><span id="georef-name-used"></span> ${help(W.name.usedTip, 'georef-name-used-tip')}</p>
      </div>
      <div id="georef-read-kept"></div>
    </section>
    <details id="georef-points-box" class="georef-box georef-points-box">
      <summary><span id="georef-points-sum">${esc(F.points(0))}</span> <span id="georef-fit-badge" class="georef-badge" hidden></span></summary>
      <details id="georef-fit-box" class="georef-fit-box"><summary>${esc(F.fitSummary)}</summary>
        <p id="georef-fit-line" class="georef-fit-line"></p>
        <ul id="georef-flags" class="georef-flags"></ul>
      </details>
      <ol id="georef-points" class="georef-points" aria-label="${esc(W.table.caption)}"></ol>
      <p id="georef-undo" class="georef-undo" hidden><span id="georef-undo-words"></span> <button type="button" id="georef-undo-go" class="link">${esc(W.putBackOne)}</button></p>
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
      <p class="georef-import"><label class="file-link">${esc(W.importCsv)} <input type="file" id="georef-import" accept=".csv,text/csv,text/plain"></label> <button type="button" id="georef-put-back" class="link" hidden>${esc(W.putBack)}</button></p>
      <p id="georef-import-error" class="warn" role="alert" hidden></p>
      <div id="georef-import-ask" class="georef-replace" role="group" aria-labelledby="georef-import-words" hidden>
        <p id="georef-import-words" class="georef-replace-ask"></p>
        <p class="georef-replace-acts"><button type="button" id="georef-import-csv">${esc(W.importAsk.csv)}</button> <button type="button" id="georef-import-keep" class="primary">${esc(W.importAsk.keep)}</button> <button type="button" id="georef-import-go">${esc(W.importAsk.go)}</button></p>
        <p id="georef-import-said" class="note" role="status" aria-live="polite"></p>
      </div>
    </details>
    <p class="georef-out-open" id="georef-out-open">
      <button type="button" id="georef-open-out" data-dialog="georef-out-dialog" aria-haspopup="dialog">${esc(F.outputs.save)}</button>
      <button type="button" id="georef-open-tiles" data-dialog="georef-tiles-dialog" aria-haspopup="dialog">${esc(F.outputs.tiles)}</button>
      <button type="button" id="georef-open-gt" data-dialog="georef-gt-dialog" aria-haspopup="dialog">${esc(F.outputs.geotiff)}</button>
    </p>
  </aside>
  </div>
  <dialog id="georef-out-dialog" class="georef-modal" aria-labelledby="georef-out-h" aria-modal="true" data-opener="georef-open-out">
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
    </section>
    <p class="georef-modal-acts"><button type="button" class="georef-modal-close">${esc(F.outputs.close)}</button></p>
  </dialog>
  <dialog id="georef-tiles-dialog" class="georef-modal" aria-labelledby="georef-tiles-h" aria-modal="true" data-opener="georef-open-tiles">
    ${tiles.html()}
    <p class="georef-modal-acts"><button type="button" class="georef-modal-close">${esc(F.outputs.close)}</button></p>
  </dialog>
  <dialog id="georef-gt-dialog" class="georef-modal" aria-labelledby="georef-gt-h" aria-modal="true" data-opener="georef-open-gt">
    ${gtiff.html()}
    <p class="georef-modal-acts"><button type="button" class="georef-modal-close">${esc(F.outputs.close)}</button></p>
  </dialog>
  <dialog id="georef-licence-dialog" class="georef-modal georef-modal-small" aria-labelledby="georef-licence-ask" aria-modal="true">
    <form id="georef-licence-form" class="georef-licence" hidden>
      <p id="georef-licence-ask" tabindex="-1">${esc(W.licence.ask)}</p>
      <p id="georef-licence-from" class="note" hidden></p>
      <p><button type="button" id="georef-licence-pd">${esc(W.licence.publicDomain)}</button></p>
      <p>${esc(W.licence.or)}</p>
      <p class="georef-fields">
        <label>${esc(W.licence.licence)} <input id="georef-licence-text" maxlength="300" size="28" autocomplete="off"></label>
        <label>${esc(W.licence.attribution)} <input id="georef-licence-credit" maxlength="300" size="28" autocomplete="off"></label>
        <button type="submit">${esc(W.licence.use)}</button> <button type="button" id="georef-licence-cancel">${esc(W.licence.cancel)}</button>
      </p>
      <p id="georef-licence-error" class="warn" role="alert" hidden></p>
    </form>
  </dialog>`;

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
    show: { view: viewNow(), choice: showing.choice, wide: showing.wide, visit: showing.visit ? { ...showing.visit } : null },
    near: { phase: near.phase, pref: prefs?.read().nearby ?? null, visible: nearVisible(), radiusKm: near.radiusKm, marginKm: near.seed ? nearMarginKm(near.seed) : null, cut: near.cut, every: near.every, everyFailed: near.everyFailed ? { ...near.everyFailed } : null, dropped: near.dropped, applied: near.applied, shown: near.shown, cached: nearAnswers.size,
      sent: near.plan ? near.plan.queries.map((q) => ({ ...q.params, query: q.query, limit: q.limit })) : null, point: near.plan?.point ?? null,
      places: near.places.map((x) => ({ id: x.id, name: x.name, nameFrom: x.nameFrom, likely: x.likely, spellings: x.spellings.map((s) => s.name), at: x.members[0].coords, km: x.km === null ? null : Math.round(x.km * 100) / 100, sources: [...x.sources], members: x.members.map((m) => m.id) })) },
    undo: putBack?.deleted ?? null,
    problem, view: { ...view }, fold: fold ? { ...fold, pixel: [...fold.pixel], box: [...fold.box] } : null,
    // The control points left out of the fit (omit.js), from 0; how many the fit uses; why (fold, short); and why none was left out of a fit at fault (few, many, none).
    omitted: fitted?.omitted ? [...fitted.omitted] : [], used: fitted ? fitted.used ?? fitted.metres.length : null, omittedWhy: fitted?.omittedWhy ?? null, gaveUp,
    mesh: mesh ? { n: mesh.n, of: mesh.of, cells: mesh.cells, triangles: mesh.tris.length / 3, depth: mesh.depth, worst: mesh.worst, short: mesh.short ? { ...mesh.short } : null } : null,
  });
}
// `state.workKept` says that what the page holds NOW is written: false from the moment a write is asked for until the last one asked has
// ended (an earlier write ending first does not say so; it left a check reloading on 7 points of 8, plato-tools#41).
let keeping = 0;
const keep = ({ over = false } = {}) => {
  if (!image) return;
  const mine = ++keeping, img = image; state.workKept = false; writing = true; asked ||= Date.now();
  return store.keepWork(image.about.sha256, work, { over }).catch(() => 'failed').then((how) => {
    if (mine !== keeping) return;
    writing = false; asked = 0;
    if (image === img) { state.workKept = how === 'kept'; return keptAs(how, true); }
  });
};
// ---- What is not kept -------------------------------------------------------------------------------
// Whenever the map in hand is not in this browser's storage as it is on the page, that is said at the top of the tool, whatever pane is shown,
// with a button that saves the control points to disk and one that keeps the map after all (drawKept); and the page asks before it is left
// (unsaved(), which src/app.js asks). `unkept`: { why (a key of W.unkept), lost: whether something of this page's is nowhere else, other: the map
// that has this one's place }, or null. `unread`: a map kept that could not be opened, its points still there: { name (null: not known), points,
// sha, rev }. The same image chosen takes them up (take()); while another is in hand they can still be saved.
let unkept = null, unread = null, writing = false, channel = null;
let asked = 0;   // when the oldest write not yet ended was asked for
/** A write that has not ended in two seconds: the browser, or another tab, is holding it up. */
const slow = () => writing && Date.now() - asked > 2000;
let csvOf = null;   // the control points as last saved to disk: while they are these, leaving the page loses none
const pointsNow = () => JSON.stringify(work.points);
/** What the store said of the map in hand, taken up: `how` is keepWork's or check's answer; `own`: a write of this page's was refused (else another tab changed something). */
async function keptAs(how, own) {
  const img = image;
  if (!img) return;
  if (how === 'kept') { if (own && state.kept === 'kept') { unkept = null; drawKept(); } return; }
  // The image itself was never kept, and that is said already.
  if (how === 'gone' && ['short', 'failed', 'lost'].includes(unkept?.why)) return;
  const other = how === 'elsewhere' ? await store.other().catch(() => null) : null;
  if (image !== img) return;
  if (how === 'gone' || how === 'elsewhere') state.kept = how;
  unkept = { why: how === 'failed' ? 'write' : how, lost: own || how !== 'newer' || !!unkept?.lost, other };
  drawKept();
}
/** The warning as it stands now (the points may change, and working data be switched off, while the tool is open). */
function drawKept() {
  const off = !unkept && !!image && work.points.length > 0 && !permissions.keepWorkingData();
  const why = image ? unkept?.why ?? (off ? 'off' : null) : unread ? 'unread' : null, box = $('kept-warning'), line = $('unkept-words');
  // Nothing to lose here: no control points, or they are in the CSV last saved. It is still said that the map is not kept, but not as a warning.
  const quiet = why !== 'unread' && !!why && (!work.points.length || csvOf === pointsNow()), earlier = !!image && !!unread && why === 'elsewhere';
  if (quiet && why === 'off') { box.hidden = true; line.textContent = ''; state.unkept = null; return; }
  const words = !why ? '' : quiet && why !== 'newer' ? W.unkept.quiet({ name: image.about.name, why, points: work.points.length, other: unkept?.other ?? null }) : why === 'unread' ? W.unkept.unread({ name: unread.name, points: unread.points.length }) : W.unkept[why]({ name: image.about.name, other: unkept?.other ?? null });
  box.hidden = !why; box.classList.toggle('warn', !quiet); box.classList.toggle('georef-quiet', quiet);
  if (line.textContent !== words) line.textContent = words;   // (an alert is read out each time it is written)
  $('unkept-csv').hidden = quiet;
  $('unkept-earlier').hidden = !earlier; label($('unkept-earlier'), earlier ? W.unkept.earlier(unread) : '');
  $('unkept-go').hidden = !W.unkept.go[why]; label($('unkept-go'), W.unkept.go[why] ?? '');
  state.unkept = why ? { why, lost: why === 'off' || !!unkept?.lost, quiet, words } : null;
}
/** Keep the map in hand after all, as the button says: over another tab's when that is what has its place. */
async function keepHere() {
  if (!image) {
    if (!unread) return;
    // Only the points this tab was given: not a map that another tab has put there, or taken them up in, since.
    const was = unread, how = await store.forget(was.sha, { rev: was.rev }).catch(() => 'failed');
    if (image || unread !== was) return;
    if (how === 'failed') { refuse(W.unkept.notDeleted); return; }
    unread = null; refuse(''); drawKept(); say(how === 'elsewhere' ? W.unkept.deleteElsewhere : W.unkept.deleted); $('file').focus({ preventScroll: true });
    return;
  }
  const img = image, why = unkept?.why;
  if (why !== 'write' && why !== 'newer') {
    const how = await store.keepImage(img.file, img.about, { now: new Date(img.about.chosen), over: true }).catch(() => 'failed');
    if (image !== img) return;
    state.kept = how;
    if (how !== 'kept') { unkept = { why: how, lost: true, other: null }; drawKept(); return; }
  }
  unread = null;   // (the points kept from before went, as the button says)
  await keep({ over: true });
  if (image === img && !unkept) { say(W.unkept.done(img.about.name)); $('next').focus({ preventScroll: true }); }
}
/** The control points saved to disk: those in hand, or (`earlier`, or with no map in hand) those of the map that could not be opened. */
async function saveUnkept(earlier = false) {
  if (image && !earlier) { await output('csv'); return; }
  const name = unread && outputNames(unread.name ?? '').csv;
  if (name && await saveText(pointsCsv(unread.points), name, 'text/csv')) say(W.saved(name));
}
/** What leaving the page now would lose: 'points', 'tiles', 'geotiff', or null. */
function unsaved() {
  if (image && work.points.length && (unkept?.lost || writing || !permissions.keepWorkingData()) && csvOf !== pointsNow()) return 'points';
  return tiles.unsaved() ? 'tiles' : gtiff.unsaved() ? 'geotiff' : null;
}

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
  if (restored && (restored.about.sha256 !== sha256 || restored.about.width !== width || restored.about.height !== height)) { phase = 'empty'; say(''); publish(); return false; }   // (what is kept stays, and mountGeoref says so)
  // The image of the control points kept without it, chosen again: they are taken up as they were.
  const resumed = !restored && unread?.sha === sha256 ? await store.resume(file, { type, sha256, width, height, source }).catch(() => null) : null;
  let kept = resumed?.how ?? 'kept';
  if (!restored && !resumed) kept = await store.keepImage(file, { type, sha256, width, height, source });
  const other = kept === 'elsewhere' ? await store.other().catch(() => null) : null;
  if (seq !== taking) return;
  if (image) URL.revokeObjectURL(image.url);
  const about = restored ? restored.about : resumed ? resumed.about : { name: file.name, size: file.size, type, sha256, width, height, chosen: new Date().toISOString(), ...(source ? { source } : {}) };
  image = { file, about, url: URL.createObjectURL(copy), pw: size.width, ph: size.height, orientation: turned ? orientation : null, wrap: type === 'image/jpeg' ? 'checking' : null, bands: undefined };   // bands: undefined until probeFile has looked
  probeFile(image, type);
  work = restored ? restored.work : resumed ? resumed.work : { fit: 'helmert', points: [], licence: null, opacity: 0.7 };
  pending = { pixel: null, geo: null }; redo = null; putBack = null; fitted = null; problem = null; viewFitted = false; overlayUrl = null; mesh = null; fold = null; gaveUp = null; warped = null; warpSeq++; warping = null;
  clearNear(); showing.visit = null; wholeWaits = false; answerForget(false, { quiet: true });
  state.kept = kept; state.workKept = null; answerImport(false, { quiet: true });
  if (kept !== 'elsewhere') unread = null;
  csvOf = null; unkept = kept === 'kept' ? null : { why: kept, lost: true, other };
  reader?.reset();
  phase = 'ready';
  showWork();
  say(restored || resumed ? W.back(about.name, work.points.length) : W.read(about.name));
  await refit({ show: true });
  return true;
}
function showWork() {
  const has = !!image;
  $('work').hidden = !has; $('image-wrap').hidden = !has; $('choose').classList.toggle('georef-has-image', has);
  for (const id of ['out-said', 'tiles-saved', 'gt-saved']) sayBy(id, '');
  if (!has) { for (const d of root.querySelectorAll('dialog.georef-modal')) closeModal(d, false); renderEmpty(); publish(); return; }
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
  applyView();
  if (shown) layout();
  render();
}
/** The view given its size (it has none while the tool is hidden): the whole image the first time, the world map told. */
function layout() {
  if (!image) return;
  // The view's inside (its border is not part of it): what the image is placed in, and what a click is measured from.
  const box = $('image-view');
  if (box.clientWidth && box.clientHeight) {
    // Its view has another size (a pane shown or hidden, the name form beside the panes, the window): shown whole, it is fitted again; moved or zoomed by hand, it keeps its middle.
    // Here, not only where a change of size is noticed (sizeChanged): applyView() comes here first, and would else take the new size for the old one.
    const w = box.clientWidth, h = box.clientHeight;
    if (viewFitted && viewBox[0] && (w !== viewBox[0] || h !== viewBox[1])) { if (viewAuto) viewFitted = false; else view = panBy(view, (w - viewBox[0]) / 2, (h - viewBox[1]) / 2); }
    if (!viewFitted) { view = fitView(box.clientWidth, box.clientHeight, image.pw, image.ph); viewFitted = true; viewAuto = true; }
    viewBox = [box.clientWidth, box.clientHeight];
  }
  // The world map is told its size only when it has one (its pane may be hidden); a move to the whole image that waited for that is made now.
  if (mapSized()) { mapApi.map.resize(); if (wholeWaits) { wholeWaits = false; showWhole(); } }
  drawView();
}
/** Whether the world map is there and has a size: with its pane hidden it has none, and cannot be moved to fit anything. */
function mapSized() { const w = root.querySelector('.georef-mapwrap'); return !!mapApi && !mapApi.none && !!w && w.clientWidth > 0 && w.clientHeight > 0; }
/**
 * The size of the tool, of the image's view or of the world map has changed (a pane shown or hidden, the name form beside the panes, the
 * window): whether there is the width for both panes is measured again; the image, if it was shown whole and not yet moved, is shown
 * whole again, else keeps what was at its centre; the world map is told its size and the marks are drawn again.
 */
function sizeChanged() {
  if (!shown) return;
  const width = $('panes').clientWidth || root.clientWidth;
  if (width) {
    const wide = width >= 50 * (parseFloat(getComputedStyle(document.documentElement).fontSize) || 16);
    if (wide !== showing.wide) { showing.wide = wide; applyView(); render(); }
  }
  if (!image) return;
  layout();
}

// ---- Which pane is shown ---------------------------------------------------------------------------
/** The pane chosen: both where there is the width and nothing else is chosen; below that width "Both" is not offered, and the image is shown unless the world map was chosen. */
const homeView = () => (showing.wide ? showing.choice ?? 'image' : showing.choice === 'world' ? 'world' : 'image');
/** What is shown now: the pane visited for a moment, else the one chosen. */
const viewNow = () => showing.visit?.to ?? homeView();
/** Show what is to be shown: the pane not shown is hidden; one shown again is given its size at once and on the next frame, and its marks drawn. */
function applyView() {
  if (!root) return;
  const v = viewNow(), img = $('pane-image'), world = $('pane-world'), was = [img.hidden, world.hidden];
  img.hidden = v === 'world'; world.hidden = v === 'image';
  reader?.update();
  $('panes').dataset.show = v;
  $('tab-both').hidden = !showing.wide;
  for (const t of root.querySelectorAll('#georef-tabs [role="tab"]')) { const on = t.dataset.view === v; t.setAttribute('aria-selected', String(on)); t.tabIndex = on ? 0 : -1; }
  if (v !== 'image') ensureMap();   // the world map is made the first time it is shown (or when an image is taken)
  if (state) state.show = { view: v, choice: showing.choice, wide: showing.wide, visit: showing.visit ? { ...showing.visit } : null };
  if ((was[0] !== img.hidden || was[1] !== world.hidden) && shown) { layout(); requestAnimationFrame(() => { if (shown) layout(); }); }
}
const mapFocus = () => root.querySelector('#georef-map canvas') ?? $('map-centre');
/**
 * The other pane shown for a moment, where only one is shown: to mark the other half of the point in hand ('mark': the world map is centred
 * where the fit so far puts the pixel clicked, when there is a fit, and has the focus), or to look at where the gazetteer puts a candidate
 * ('show'). It ends when the point is made, when it is cancelled (Escape, "Cancel this point"), or by "Back to the image".
 */
async function visitPane(to, why) {
  if (!image || viewNow() === 'both' || viewNow() === to) return;
  showing.visit = { to, why, from: homeView(), seeded: false };
  applyView(); render();
  const pane = $(to === 'world' ? 'pane-world' : 'pane-image');
  pane.scrollIntoView({ block: 'nearest', behavior: 'auto' });
  if (why !== 'mark') return;
  (to === 'world' ? mapFocus() : $('image-view')).focus({ preventScroll: true });
  if (to !== 'world' || !pending.pixel || !mapSized()) return;
  const pixel = pending.pixel, seed = await seedNow(pixel);
  if (!seed || showing.visit?.why !== 'mark' || pending.pixel !== pixel || !mapSized()) return;
  mapApi.map.jumpTo({ center: seed.lonLat });
  showing.visit.seeded = true; render();
}
/** The visit ended: the pane chosen is shown again. Gives the visit that was, or null. */
function endVisit() {
  const v = showing.visit;
  if (!v) return null;
  showing.visit = null; applyView();
  return v;
}
/** "Back to the image" (or to the world map): the visit ends, nothing else changes; the focus goes back to what opened it. */
function backFromVisit() {
  const v = endVisit();
  if (!v) return;
  const looked = naming.looking;
  render(); say(W.show.returned[v.from]);
  const back = v.why === 'show' && looked ? [...root.querySelectorAll('#georef-name button[data-show]')].find((x) => x.dataset.show === looked) : null;
  (back ?? $('next')).focus({ preventScroll: true });
}
/** The point in hand let go (the button, or Escape): a visit made to mark it ends with it. */
function cancelPending() {
  const had = !!(pending.pixel || pending.geo || redo !== null);
  pending = { pixel: null, geo: null }; redo = null; clearNear();
  const v = endVisit();
  render();
  if (had) say([W.cancelled, v ? W.show.returned[v.from] : ''].filter(Boolean).join(' '));
  if (had) (viewNow() === 'world' ? mapFocus() : $('image-view')).focus({ preventScroll: true });
}
function drawView() {
  $('stage').style.transform = `translate(${view.tx}px, ${view.ty}px) scale(${view.s})`;
  drawMarks();
  reader?.redraw();
  state.view = { ...view };
}
const kx = () => image.about.width / image.pw, ky = () => image.about.height / image.ph;
function mark(n, cls) { const m = document.createElement('span'); m.className = `georef-mark ${cls || ''}`.trim(); m.textContent = n; return m; }
/** Whether point `i` (from 0) is left out of the fit as it is now (omit.js): the fit must be the fit of these points. */
const isOmitted = (i) => !!fitted?.omitted?.includes(i) && fitted.metres.length === work.points.length;
/** A control point's mark: being placed again, left out of the fit (a crossed-out number on a pale square, on both maps), or the point to doubt. */
const markClass = (i) => (i === redo ? 'again' : isOmitted(i) ? 'omitted' : fitted?.doubt === i ? 'doubt' : '');
function drawMarks() {
  if (!image) return;
  const on = $('image-marks'), items = work.points.map((p, i) => [p.pixel, String(i + 1), markClass(i)]);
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
  const items = work.points.map((p, i) => [p.geo, String(i + 1), markClass(i)]);
  if (pending.geo) items.push([pending.geo, '+', 'new']);
  // The candidate being looked at ("Show it on the world map"): where the gazetteer puts it, not a point of the fit.
  const seen = naming.open && naming.looking ? candidateOf(naming.looking) : null;
  // The places near the click that are listed now (those shown, of those what is typed leaves), by the numbers of their cards, each where the record its card uses is put: square marks,
  // not the round ones of control points, and gone with the list. They are for the eye; what they are is in the list (the marks are hidden from a screen reader, as all are).
  nearInSight().forEach((place, i) => { const c = place.members[0]; if (c.coords) items.push([c.coords, String(i + 1), `near${place.members.some((m) => m.id === seen?.id) ? ' looking' : ''}`, 200 - i]); });   // (where they overlap, the first card's is on top)
  // (The record a near card uses is marked by its own number, above; another record of that card is elsewhere, so it has the "?" mark too.)
  if (seen?.coords && !(seen.near && nearInSight().some((p) => p.members[0].id === seen.id))) items.push([seen.coords, '?', 'cand']);
  on.replaceChildren(...items.map(([geo, n, cls, z]) => {
    const el = mark(n, cls), at = m.project(geo);
    if (z) el.style.zIndex = String(z);
    el.style.left = `${at.x}px`; el.style.top = `${at.y}px`; return el;
  }));
}

// ---- Placing points --------------------------------------------------------------------------------
/** A place marked on the image, at (x, y) of its view. */
function markImage(x, y) {
  if (!image || phase === 'reading') return;            // another image is being read, as the status says, to take this one's place: a point marked now would go with it
  if (reader?.active()) { reader.click(x, y); return; }   // (a box being drawn for a reading: a click is not a point; when a box is being underlined it marks a place of it)
  const p = toImage(view, x, y);
  if (!onImage(p, image.pw, image.ph)) return;
  // A point waits and has a box held for it, or a name kept: this click only MOVES the point (read-flow.js, clickAction); the name, the box and the list stay.
  const act = clickAction({ point: !!pending.pixel && !pending.geo, held: !!reader?.held(), kept: !!pending.identity });
  pending.pixel = [round(Math.min(image.about.width, Math.max(0, p[0] * kx())), 2), round(Math.min(image.about.height, Math.max(0, p[1] * ky())), 2)];
  if (act === 'move') reader.moved();
  half();
  // The image was shown only for this click (the world map is the pane chosen), and the point still wants its position: the world map again.
  if (showing.visit?.why === 'mark' && showing.visit.to === 'image' && pending.pixel && !pending.geo) { const v = endVisit(); render(); say(W.show.returned[v.from]); mapFocus().focus({ preventScroll: true }); }
  nearAfterClick();
  // In Linked box mode the place clicked is the start of its box: the name panel opens for it (the focus stays on the image), and the next clicks draw the box.
  // In Point mode a click opens nothing, reading on or off: no box is drawn (read-flow.js, opensAtClick); the places near it were looked up above.
  if (act === 'new' && pending.pixel && !pending.geo && opensAtClick({ mode: drawMode() }) === 'linked') startLinked();
  // Another place clicked while a name's candidates are listed: they are put in order again for it (no request), whatever
  // else the form is doing: a list in the order of another pixel would say "moved up by the fit" of the wrong place.
  if (naming.open && naming.answer?.kind === 'found') showAnswer(naming.answer, { key: naming.asked }, naming.marks);
}
/** The linked box begun for the place in hand: the name panel opened for it, quietly, and the reader's drawing started. */
function startLinked() {
  if (!naming.open) openName({ quiet: true });
  if (naming.open) reader.startLinked();
}
/** A place marked on the world map. */
function markWorld(lng, lat) {
  if (!image || phase === 'reading') return;            // as markImage
  const lon = ((((lng + 180) % 360) + 360) % 360) - 180;
  pending.geo = [round(lon, 7), round(lat, 7)];
  half();
}
function half() {
  if (pending.pixel && pending.geo) {
    // A gazetteer record chosen for this point as its identity only: the position is the one marked here (name-route.js,
    // namedPoint: origin clicked; or named, when what was marked is the gazetteer's own position to the last figure).
    const id = pending.identity;
    add(id ? namedPoint(id.candidate, { pixel: pending.pixel, label: id.label, name: id.name, geo: pending.geo, note: id.note, fromRecord: id.fromRecord }) : { pixel: pending.pixel, geo: pending.geo, origin: 'clicked' }, redo);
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
  // The point is made: a pane shown for a moment to mark it (or to look at a candidate) gives way to the one chosen, and that is said.
  const visit = endVisit();
  returned = visit ? ` ${W.show.returned[visit.from]}` : '';
  if (at !== null && work.points[at]) { work.points[at] = { ...work.points[at], ...made }; say(W.replaced(at + 1) + returned); }
  else { work.points.push(made); say(W.added(work.points.length) + returned); }
  pending = { pixel: null, geo: null }; redo = null; putBack = null; clearNear();
  if (visit?.why === 'mark') (visit.from === 'world' ? mapFocus() : $('image-view')).focus({ preventScroll: true });
  keep();
  refit({ show: work.points.length === FIT_CHOICES[work.fit].min });
  return true;
}
function removePoint(i) {
  // What was there is held until the next change, so that "Put it back" undoes the one deletion (as the points a CSV file replaced are held).
  putBack = { points: work.points.map((p) => ({ ...p })), deleted: i + 1 };
  work.points.splice(i, 1);
  if (redo !== null) redo = null;
  say(W.deleted(i + 1)); keep(); refit();
}
/** The points as they were before the last deletion, or before a CSV file replaced them. */
async function putPointsBack() {
  if (!putBack) return;
  const was = putBack; putBack = null;
  work.points = was.points; pending = { pixel: null, geo: null }; redo = null; clearNear();
  if (was.deleted) say(W.putBackDone(was.deleted));
  keep();
  await refit({ show: !was.deleted });
  if (was.deleted) ($('points').querySelector(`li[data-point="${was.deleted}"] button[data-act="remove"]`) ?? $('next')).focus({ preventScroll: true });
}

// ---- The name route --------------------------------------------------------------------------------
/** The Scope in force, as the page gives it (the workflow's, else this tab's), made safe; with no page, none. */
function scopeNow() { try { return normaliseScope(host.scope?.() ?? null); } catch { return normaliseScope(null); } }
/** The map so small that a gazetteer's point cannot place it (author.js, scaleWarning): a candidate is then its point's identity only. */
const scaleGate = () => !!fitted && !!scaleWarning(cornersOf(fitted));
const whgAllowed = () => permissions.allowed('gazetteer', 'whg');
function drawToken() {
  $('name-token').innerHTML = tokenFieldHtml(permissions.token, 'georef-token', esc);
  tokenSummary();
}
function tokenSummary() {
  $('token-summary').textContent = hasToken() ? `${F.token.given} (${F.token.replace})` : F.token.needed;
  $('token-box').classList.toggle('georef-token-given', hasToken());
}
/** `auto`: opened for the places near a click, not by "Name it": nothing is said yet of a Scope (a name needs one, the places near do not), and the focus stays where it is. */
function openName({ auto = false, quiet = false } = {}) {
  if (!image || !pending.pixel || pending.geo) return;
  naming = { open: true, phase: 'idle', refused: auto || quiet || hasWhere(scopeNow()) ? null : 'scope', problem: null, answer: null, ranked: [], seed: null, shown: SHOWN_AT_ONCE, looking: null, asked: null, sent: naming.sent, widen: null, scopedEmpty: false };
  // The names of the point being placed again are offered as they were.
  const was = redo !== null ? work.points[redo] : null;
  $('name-label').value = was?.label || ''; $('name-modern').value = was?.name || '';
  render();
  if (auto || quiet) return;
  $('name').scrollIntoView({ block: 'nearest', behavior: 'auto' });
  $(hasToken() ? 'name-label' : 'name-tokengate-go').focus({ preventScroll: true });
}
function closeName() {
  if (!naming.open) return;
  clearTimeout(nameTimer); nameQueued = false;
  rankSeq++;
  stopNear();   // a request for the places near the click is given up with the form; what was found stays for this click
  naming = { ...naming, open: false, phase: 'idle', refused: null, problem: null, answer: null, ranked: [], seed: null, looking: null, asked: null, widen: null, scopedEmpty: false };
  $('name-body').hidden = true; nameEmpty();
}
/** The name panel with no place to name: always in its place in the column (so that nothing moves when one is clicked), saying what to do. */
function nameEmpty() { const e = $('name-empty'); e.hidden = naming.open; e.textContent = image ? F.nameEmpty : F.nameEmptyNoImage; }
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
  if (reader?.marking()) return;   // (a linked box is being drawn: nothing is asked until it is complete)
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
  // (With the places near the click listed, what is typed narrows that list, and a pause in the typing is no request to refuse: the list says that a name
  // needs a Scope. Enter asks for the name itself, and is told why nothing was sent.)
  if (plan.refused === 'scope' && !entered && nearVisible()) { if (naming.refused === 'scope') { naming.refused = null; renderName(); publish(); } return; }
  if (plan.refused === 'scope') { refuseName('scope'); return; }
  if (plan.refused) { return; }
  if (!whgAllowed()) { refuseName('permission'); return; }
  if (permissions.token.get() === null) { refuseName('token'); return; }
  naming.refused = null;
  stopNear();   // the name is searched for now: a request for the places near the click, still waiting or in flight, is given up
  if (!widen) naming.scopedEmpty = false;   // a new search within the Scope: whether it found nothing is for its answer to say
  const kept = answers.get(...cacheParts(plan.queries));
  if (kept) { showAnswer(kept.answer, plan, kept.marks); return; }
  // One request in flight: what is typed meanwhile is asked when it has come back, and its own answer, stale by then, is not shown.
  if (nameFlight) { nameQueued = true; return; }
  const me = (nameFlight = { key: plan.key, ctl: new AbortController() });
  Object.assign(naming, { phase: 'asking', problem: null, answer: null, looking: null, asked: plan.key, widen: plan.widen ?? null, sent: plan.queries.map((q) => ({ ...(q.params || {}), query: q.query, limit: q.limit })) });
  countRequest();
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
/** A request sent to the gazetteer from this tool, counted for the tab. */
function countRequest() {
  requests += 1;
  try { sessionStorage.setItem(REQUESTS, String(requests)); } catch { /* storage refused: counted for this page only */ }
}

// ---- The places near a click (src/engine/georef/nearby.js) -----------------------------------------
/** Whether the gazetteer can be asked at all: allowed, and with a token. */
const nearReady = () => whgAllowed() && permissions.token.get() !== null;
/** Whether what is known of the places near the click is shown in the form: for the pixel in hand, and until a name's own search has the form. */
const nearVisible = () => naming.open && near.phase !== 'idle' && near.phase !== 'ask' && !!near.pixel && near.pixel === pending.pixel && !naming.answer && naming.phase !== 'asking' && naming.phase !== 'problem';
/** The places near the click that have a card now: those found, of those what is typed leaves, as many as are shown; none while they are not in the form. */
const nearInSight = () => (root && nearVisible() && near.phase === 'found' ? filterNear(near.places, $('name-label').value, $('name-modern').value).slice(0, near.shown) : []);
/** A request still waiting or in flight is given up; what has been found stays. */
function stopNear() {
  clearTimeout(nearTimer); nearFlight?.ctl.abort(); nearFlight = null; nearSeq++;
  if (near.back && (near.phase === 'waiting' || near.phase === 'asking')) { near = { ...near.back, back: null }; return; }   // every kind was being asked for: the list it was asked from stands
  if (near.phase === 'waiting' || near.phase === 'asking') near.phase = 'idle';
}
/** Everything about the places near a click let go (the point was made or cancelled, or another click has taken its place). */
function clearNear() { stopNear(); near = noNear(); if (root) $('near-ask').hidden = true; }
/** The status line no longer says that the one question is there, once it is not (`instead`: what to say in its place). Anything else it says stands. */
function unsayAsk(instead = '') { if (root && $('status').textContent === W.name.near.askSaid) say(instead); }
/**
 * A place has just been clicked on the image and waits for its position: the places near where the fit puts it are asked for a moment
 * later (NEAR_PAUSE_MS), if the user has said they want them, the gazetteer is allowed and has a token, and there are three control
 * points or more. Asked once, the first time, whether to offer them at all; with two points only the button asks; with fewer, nothing.
 */
function nearAfterClick() {
  clearNear();
  if (!pending.pixel || pending.geo) return;   // the click completed a point: add() has drawn the page, and the fit is on its way
  // A name already kept for this point ("Keep the name, and click its position myself"): the click moves the pixel, and nothing more is looked up.
  if (pending.identity) { render(); return; }
  // Linked box mode: no search is made at the click; the one search follows the box (read-flow.js). In Point mode the reading setting has no say.
  if (!searchesAtClick({ mode: drawMode() })) { render(); return; }
  const pref = prefs.read().nearby;
  if (pref === 'no' || !nearReady() || seedPoints().length < NEAR_AUTO_POINTS) { render(); return; }
  // A name's own answer is in the form: it is put in order again for this click (markImage), and nothing more is asked.
  if (naming.open && (naming.answer || naming.phase === 'asking')) { render(); return; }
  // The one question: shown under the next-step line and said in the status line (which is read out); the focus stays where the click left it.
  if (pref === null) { near.phase = 'ask'; near.pixel = pending.pixel; render(); say(W.name.near.askSaid); return; }
  startNear();
}
/** The places near the pixel in hand, asked for after a moment; the form opens to show them, and the focus stays where it is. */
function startNear({ soon = false } = {}) {
  if (!pending.pixel || pending.geo) return;
  clearNear();
  near.phase = 'waiting'; near.pixel = pending.pixel;
  if (!naming.open) openName({ auto: true }); else render();
  showInColumn($('near'));   // (the column may have been scrolled down, to the control points: the list would come out of sight, and seem not to have come)
  if (soon) askNear(); else nearTimer = setTimeout(() => askNear(), NEAR_PAUSE_MS);
}
/**
 * `e` brought into sight within the column where the column scrolls on its own (beside the panes), with the focus left where it is. Below the panes (a
 * narrow window) the column is part of the page, and the page is not moved: the map image, where the user is clicking, stays in sight.
 */
function showInColumn(e) {
  const col = $('column');
  if (!e || !col || e.closest('[hidden]') || getComputedStyle(col).overflowY !== 'auto') return;
  const c = col.getBoundingClientRect(), r = e.getBoundingClientRect();
  if (r.top < c.top || r.top > c.bottom - 48) col.scrollTop += r.top - c.top - 6;
}
/**
 * Ask the gazetteer what it holds round where the fit puts the pixel in hand (name-route.js, nearQueries): one request, through the page's
 * one lookup; kept in memory by the position as sent and the radius. One in flight: another click, or a name searched for, gives it up.
 * A list cut off at the gazetteer's limit but in order of distance is listed as far out as it reaches (nearby.js, nearAnswer); one not in
 * order lists nothing. Never asked again at a smaller radius: one click is one request. `every`: every kind of place, within `radius`
 * (that asked for the list shown); if that cannot be listed (not in order, or not answered) that list stands, and the page says so.
 */
async function askNear({ every = false, radius = null } = {}) {
  clearTimeout(nearTimer);
  const pixel = pending.pixel, seq = ++nearSeq;
  // Nothing can be asked after all: why is kept (`near.why`) and said, in the name panel and the status line, never a silent nothing (nearWhyWords).
  const idle = (why) => { near.phase = 'idle'; near.why = why; renderName(); publish(); say(nearWhyWords(why)); };
  if (!pixel || pending.geo || !naming.open || near.pixel !== pixel) return;
  // The answer about nearby places is read from the browser's storage each time, not from this tab's memory: another tab may have said no since.
  if (!nearReady() || prefs.read().nearby !== 'yes' || nameFlight) { idle(!nearReady() ? 'needs' : nameFlight ? 'busy' : 'no'); return; }
  const seed = await seedNow(pixel);
  if (seq !== nearSeq) return;
  if (!nearReady() || prefs.read().nearby !== 'yes') { idle(!nearReady() ? 'needs' : 'no'); return; }
  const plan = seed ? nearQueries({ point: seed.lonLat, radiusKm: radius ?? nearRadiusKm(seed), scope: scopeNow(), every }) : null;
  if (!plan || plan.refused) { idle('seed'); return; }
  near.why = null;
  // Every kind of place, asked from a list that is shown: that list is kept, and stands again if every kind cannot be listed.
  const back = every && near.phase === 'found' ? { ...near, back: null, everyFailed: null } : null;
  const failed = (kind) => { near = { ...back, everyFailed: { kind, km: plan.radiusKm } }; renderName(); publish(); };
  Object.assign(near, { seed, every, plan, radiusKm: plan.radiusKm, cut: false, problem: null, everyFailed: null, back });
  let answer = nearAnswers.get(plan.key);
  if (!answer) {
    const me = (nearFlight = { ctl: new AbortController() });
    near.phase = 'asking';
    countRequest();
    renderName(); publish();
    let lists = null, err = null;
    try { lists = await host.lookup().reconcile(plan.queries, { signal: me.ctl.signal }); } catch (e) { err = me.ctl.signal.reason?.name === 'PermissionError' ? me.ctl.signal.reason : e; }
    if (nearFlight === me) nearFlight = null;
    if (seq !== nearSeq) { publish(); return; }   // given up meanwhile: its answer is not shown
    if (err && back) { failed('problem'); return; }
    if (err) { near.phase = 'problem'; near.problem = problemKind(err); near.places = []; renderName(); publish(); return; }
    answer = nearAnswer(lists, plan);
    if (answer.kind !== 'unanswered') nearAnswers.set(plan.key, answer);
  }
  if (back && answer.kind !== 'found' && answer.kind !== 'none') { failed(answer.kind === 'capped' ? 'capped' : 'problem'); return; }
  near.back = null;
  if (answer.kind === 'found' || answer.kind === 'none') { near.radiusKm = answer.radiusKm; near.cut = answer.cut; }
  if (answer.kind === 'found') {
    // The Scope's countries and drawn area are applied here, to the answer (a Scope is not needed for this, and is not sent).
    const sc = inScope(answer.records, scopeNow());
    Object.assign(near, { places: groupNear(sc.records, seed), dropped: sc.dropped, applied: sc.applied });
    near.phase = near.places.length ? 'found' : 'none';
  } else { near.places = []; near.dropped = 0; near.applied = null; near.phase = answer.kind === 'capped' ? 'capped' : answer.kind === 'none' ? 'none' : 'problem'; near.problem = answer.kind === 'unanswered' ? 'unanswered' : null; }
  near.shown = NEAR_SHOWN;
  renderName(); publish();
}
/**
 * The gazetteer has just become usable (a token given, a permission allowed) with a click already in hand: what that click would have
 * been offered is offered now. With "yes" remembered and three points or more the places near it are asked for; else the page is
 * drawn again, and the button that asks for them is there. (The token is kept for the tab only, so this is every session's first click.)
 */
function nearNowReady() {
  if (!image) return;
  const can = shown && !!pending.pixel && !pending.geo && !pending.identity && near.phase === 'idle' && nearReady() && prefs.read().nearby === 'yes'
    && seedPoints().length >= NEAR_AUTO_POINTS && !naming.answer && naming.phase !== 'asking' && !nameFlight && searchesAtClick({ mode: drawMode() });
  if (can) startNear({ soon: true }); else render();
}
/** To the list of places near the click, from the next-step line (where the form is below the maps): it is brought into view, and its heading, which says how many there are, has the focus. */
function goToNear() {
  if (!nearVisible()) return;
  $('near').scrollIntoView({ block: 'start', behavior: 'auto' });
  $('near-h').focus({ preventScroll: true });
}
/** Why "Show places near here" can ask nothing for the click in hand now (read-flow.js, nearRefusal), or null. */
const nearWhy = () => nearRefusal({ mode: drawMode(), ready: nearReady(), pref: prefs.read().nearby, points: seedPoints().length, min: NEAR_MIN_POINTS,
  busy: !!naming.answer || naming.phase === 'asking' || !!nameFlight });
/** The reason in words (W.name.near.cannot): what stops the places near the click being asked for. */
const nearWhyWords = (why) => (why ? W.name.near.cannot[why] ?? W.name.near.cannot.seed : '');
/**
 * "Show places near here", pressed: never a silent nothing. With no answer yet about nearby places, the one question; else the places near the click are asked
 * for at once, and the list is brought into view in the column (which scrolls on its own: the list may be out of sight) with the focus on its heading,
 * which is described by the line that says how many. What stops it, if anything has since the button was drawn, is said instead.
 */
function offerNear() {
  const why = pending.pixel && !pending.geo ? nearWhy() : 'gone';
  if (why) { near.why = why === 'gone' ? null : why; render(); say(nearWhyWords(why === 'gone' ? null : why) || W.name.near.cannot.gone); return; }
  if (prefs.read().nearby === null) { near.phase = 'ask'; near.pixel = pending.pixel; render(); say(W.name.near.askSaid); $('near-yes').focus({ preventScroll: true }); return; }
  startNear({ soon: true });
  if (nearVisible()) $('near-h').focus();   // (in sight: startNear brought it into the column's view, and below the panes the focus brings it into the page's)
}
/** The one question, answered: remembered in this browser (store.js); "yes" asks for the click in hand. */
function answerNear(yes) {
  prefs.set({ nearby: yes ? 'yes' : 'no' });
  $('near-ask').hidden = true;
  if (!yes) { clearNear(); render(); say(W.name.near.saidNo); $('next').focus({ preventScroll: true }); return; }
  unsayAsk();
  startNear({ soon: true });
  $('next').focus({ preventScroll: true });
}
/** A record of a place near the click, by its id, while those places are shown: marked `near`, with what its point's note will say. */
function nearMember(id) {
  if (!nearVisible() || near.phase !== 'found') return null;
  for (const place of near.places) for (const m of place.members) if (m.id === id) return { ...m, near: true };
  return null;
}
/** What the note of a point made from such a record says: found by position, where the fit put it (nearby.js, nearNote). */
const nearNoteNow = (identity = false) => nearNote({ point: near.plan?.point, radiusKm: near.radiusKm, points: near.seed?.points, identity });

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
// (A point left out of the fit, omit.js, is left out here too: what is proposed from the fit is proposed from the points the fit uses.)
const seedPoints = () => work.points.filter((_, i) => i !== redo && !isOmitted(i));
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
function candidateOf(id) { return listed().find((c) => c.id === id) || nearMember(id); }
/** The candidate chosen with the gazetteer's own position: the control point is made there. */
function useCandidate(id) {
  const c = candidateOf(id);
  if (!c?.coords || scaleGate() || !pending.pixel) return;
  // A candidate the seed had moved up the list is recorded as proposed; any other, as named (propose.js, originOf).
  // (and only when the list is in the order made for THIS pixel: an order made for another says nothing of this one.)
  // A place found near where the fit put the click was found BY the fit: recorded as proposed, and its note says how it was found.
  const p = c.near ? { ...namedPoint(c, { pixel: pending.pixel, label: $('name-label').value, name: $('name-modern').value, note: nearNoteNow(), fromRecord: ui.takeName }), origin: 'proposed' }
    : { ...namedPoint(c, { pixel: pending.pixel, label: $('name-label').value, name: $('name-modern').value, note: widenNote(naming.widen, SW.line(scopeNow())), fromRecord: ui.takeName }), origin: rankedForNow() ? originOf(c) : 'named' };
  const n = redo !== null ? redo + 1 : work.points.length + 1;
  if (add(p, redo)) {
    say((c.near ? W.name.near.added(n, c.name) : p.origin === 'proposed' ? W.name.addedProposed(n, c.name) : W.name.added(n, c.name)) + returned);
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
  pending.identity = { candidate: c, fromRecord: ui.takeName, label: $('name-label').value, name: $('name-modern').value, note: c.near ? nearNoteNow(true) : widenNote(naming.widen, SW.line(scopeNow())) };
  // The position is still to be marked: a visit made to look at a candidate ends, and the places near the click are done with.
  endVisit(); clearNear();
  closeName(); render();
  $('next').focus({ preventScroll: true });
  $('next').scrollIntoView({ block: 'nearest', behavior: 'auto' });
}
function renderName() {
  $('name-body').hidden = !naming.open; nameEmpty();
  // The places near the click have come (or could not): said in the next-step line, by a button that goes to them. Only where the form is below the maps
  // (styles.css): beside them it is in sight already.
  const came = nearVisible() && ['found', 'none', 'capped', 'problem'].includes(near.phase), go = $('near-go');
  go.hidden = !came;
  label(go, !came ? '' : near.phase === 'found' && near.places.length ? W.name.near.go(filterNear(near.places, $('name-label').value, $('name-modern').value).length || near.places.length) : W.name.near.goOther);
  // The reader's buttons are in the form; with a name kept (the form closed, the position still to be clicked) they are below it, so that the box can be drawn again.
  if (reader) { const slot = $(naming.open ? 'read-slot' : 'read-kept'), r = $('read'); if (r.parentNode !== slot) slot.append(r); }
  reader?.update();   // (before the form's early return: a box goes with the form, the point and the image)
  if (!naming.open) { drawMapMarks(); return; }   // the marks of the places that were listed go with the form
  const scope = scopeNow(), where = hasWhere(scope);
  // The gazetteer's tools wait for a token, given on the World map tab: the panel says so and where to go. The names may still be typed
  // (to be kept with the point, and a search asked without a token is refused in words, as one without a Scope is); reading a name
  // from the image and Linked box mode are what wait (read-ui.js `gated`, drawMode).
  const gated = !hasToken();
  $('name-tokengate').hidden = !gated;
  $('name-scope').textContent = where ? W.name.scopeLine(SW.line(scope)) : '';
  label($('scope-edit'), where ? W.name.scopeEdit : W.name.scopeSet);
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
    label($('name-wide'), W.name.wideButton); $('name-wide').disabled = busy;
    const km = naming.seed ? discRadiusKm(naming.seed) : null;
    label($('name-disc'), W.name.discButton(km)); $('name-disc').disabled = busy || fitPoints < 2;
    $('name-widen-fit').textContent = fitPoints < 2 ? `${W.name.discNeedsFit} ${W.name.wideNoFit}` : W.name.wideFit(fitPoints);
    $('name-widen-said').textContent = naming.widen && !busy ? (naming.widen.kind === 'disc' ? W.name.discAsked(naming.widen.radiusKm, naming.widen.point) : W.name.wideAsked) : '';
  }
  const el = (tag, text, cls) => { const e = document.createElement(tag); if (text !== undefined) e.textContent = text; if (cls) e.className = cls; return e; };
  // The buttons of one record: under the scale gate, and for a record with no position, only the identity can be kept. `first`: which is the one to press
  // ('use' | 'identity'); for a place found near the click it is never the gazetteer's position, which would confirm the fit with itself.
  // `short`: the few words of a card of the places near the click (W.name.near), whose list says above it what they do; the label read out is the whole of it either way.
  const actsOf = (c, first, short = null) => {
    const acts = el('p', undefined, 'georef-cand-acts');
    const button = (act, words, label, primary) => { const b = el('button', words); b.type = 'button'; b.dataset[act] = c.id; b.setAttribute('aria-label', label); if (primary) b.className = 'primary'; acts.append(b, ' '); };
    // The list's own cards, with "Take the position from the record" off: only the name is kept, and the position is clicked.
    const keepOnly = !short && !ui.takePos;
    const identity = () => button('identity', short?.keep ?? W.name.identity, W.name.identityLabel(c.name), first === 'identity' || gate || !c.coords || keepOnly);
    if (short) identity();   // first on such a card: the one to press
    if (c.coords && !gate && !keepOnly) button('use', short?.use ?? W.name.use, W.name.useLabel(c.name), first === 'use');
    if (!short) identity();
    if (c.coords && mapApi && !mapApi.none) button('show', short?.show ?? W.name.show, W.name.showLabel(c.name), false);
    return acts;
  };
  // The places near the click: the switch, why there are none to offer yet, and, while they have the form, the places themselves.
  const N = W.name.near, pref = prefs.read().nearby, points = seedPoints().length, nearShown = nearVisible();
  $('near-on').checked = pref === 'yes';
  const hint = nearShown ? '' : near.why && near.why !== 'mode' ? nearWhyWords(near.why) : pref === 'no' || drawMode() === 'box' ? '' : !nearReady() ? N.needs : points < NEAR_MIN_POINTS ? N.few : points < NEAR_AUTO_POINTS ? N.two : '';
  $('near-hint').textContent = hint; $('near-hint').hidden = !hint;
  $('near').hidden = !nearShown;
  let nearListed = 0;
  if (nearShown) {
    const typed = [$('name-label').value, $('name-modern').value], anyTyped = typed.some((t) => t.trim());
    const places = near.phase === 'found' ? filterNear(near.places, ...typed) : [], inSightNear = places.slice(0, near.shown), km = near.radiusKm;
    nearListed = places.length;
    const saidNear = near.phase === 'waiting' || near.phase === 'asking' ? N.waiting : near.phase === 'found' ? (places.length ? N.found(places.length, inSightNear.length, km, anyTyped) : where ? N.noneTyped : N.noneTypedNoScope)
      : near.phase === 'none' ? N.none(km, nearMarginKm(near.seed)) : near.phase === 'capped' ? N.capped(km) : ['quota', 'auth', 'permission'].includes(near.problem) ? W.name.problem[near.problem] : N.problem;
    $('near-said').textContent = saidNear;
    $('near-said').classList.toggle('warn', ['none', 'capped', 'problem'].includes(near.phase));
    const settled = near.phase === 'found' || near.phase === 'none', busy = near.phase === 'asking' || near.phase === 'waiting';
    // Said in sight, as a note and not as a refusal: every kind of place could not be listed (the list stands); and, with no Scope, that what is typed only narrows this list.
    const told = [settled && near.everyFailed ? (near.everyFailed.kind === 'capped' ? N.everyCapped(near.everyFailed.km) : N.everyProblem) : '', near.phase === 'found' && anyTyped && !where && places.length ? N.filterNoScope : ''].filter(Boolean).join(' ');
    $('near-told').textContent = told; $('near-told').hidden = !told;
    $('near-told').classList.toggle('georef-near-failed', settled && !!near.everyFailed);
    // One line of warning stays in sight over the list; the rest (the order, how it was asked for, the warning in full) is under "About this list".
    $('near-warning').hidden = !places.length;
    const notes = [near.cut && !busy ? N.cut(km) : '', settled && near.dropped ? N.outside(near.dropped, near.applied) : '',
      settled ? (near.every ? N.everyShown(km) : near.everyFailed ? '' : N.everyNote) : ''].filter(Boolean).join(' ');
    $('near-note').textContent = notes; $('near-note').hidden = !notes;
    // How the list is ordered, in one line, in sight.
    $('near-order').textContent = places.length ? N.ordered(nearMarginKm(near.seed), places.some((p) => p.likely), near.radiusKm ?? Infinity) : ''; $('near-order').hidden = !places.length;
    $('near-about-order').hidden = near.phase !== 'found'; $('near-self').hidden = !places.length; $('near-on-map').hidden = !places.length || !mapApi || mapApi.none;
    $('near-about').hidden = busy || !(notes || near.phase === 'found');
    $('near-found').replaceChildren(...inSightNear.map((place) => {
      const li = el('li'), c = place.members[0]; li.dataset.id = place.id; li.dataset.near = '';
      if (place.members.some((m) => m.id === naming.looking)) li.dataset.looking = '';
      // A card in few lines: the name (the modern one, where a modern source has the place) and how far the record the card uses is; what the historical gazetteers
      // write; its kind and sources; whose record that is, and where it is put; the buttons, which use that record and are named by its own name.
      if (place.likely) li.dataset.likely = place.likely;
      const several = place.members.length > 1, kinds = [...new Set(place.members.flatMap((m) => m.kinds))];
      const head = el('p', undefined, 'georef-cand-head'); head.append(el('strong', place.name), ' ', el('span', N.away(c.km), 'muted georef-near-away'));
      li.append(head);
      if (place.spellings.length) li.append(el('p', `${N.spelt(place.spellings)}.`, 'georef-cand-facts georef-near-spelt'));
      li.append(el('p', [W.name.kind(several ? kinds : c.kinds, several && kinds.length ? [] : c.kindCodes), N.sources(place.sources)].join(' · '), 'georef-cand-facts'));
      if (c.coords) li.append(el('p', `${several ? N.whereOf(sourceName(c.source) || W.name.source(null, '').split(' · ')[0], c.name !== place.name ? c.name : null, c.coords) : N.where(c.coords)}.`, 'georef-cand-where'));
      if (c.area) li.append(el('p', W.name.area, 'note georef-cand-area'));
      li.append(actsOf(c, 'identity', N));
      // The other records of the same place (the same name, close by), each with its own source, position and buttons.
      if (place.members.length > 1) {
        const more = el('details', undefined, 'georef-near-others'), ul = el('ul');
        more.append(el('summary', N.others(place.members.length - 1)));
        for (const m of place.members.slice(1)) {
          const item = el('li'); item.dataset.id = m.id;
          item.append(el('p', [m.name, sourceName(m.source) || W.name.source(null, '').split(' · ')[0], W.name.kind(m.kinds, m.kindCodes), N.away(m.km)].join(' · '), 'georef-cand-facts'));
          if (m.coords) item.append(el('p', `${N.where(m.coords)}.`, 'georef-cand-where'));
          item.append(actsOf(m, null, N));
          ul.append(item);
        }
        more.append(ul); li.append(more);
      }
      return li;
    }));
    const moreNear = $('near-more'), leftNear = places.length - inSightNear.length;
    moreNear.hidden = leftNear <= 0; label(moreNear, leftNear > 0 ? W.name.more(Math.min(NEAR_SHOWN, leftNear)) : '');
    $('near-every').hidden = !(settled && !near.every && !near.everyFailed);
  }
  $('name-take').hidden = !inSight.length; $('take-pos').checked = ui.takePos; $('take-name').checked = ui.takeName;
  $('name-gate').hidden = !(gate && (list.length || nearListed));
  $('name-warning').hidden = !(list.length || nearListed);
  $('name-found').replaceChildren(...inSight.map((c) => {
    const li = el('li'); li.dataset.id = c.id;
    if (c.id === naming.looking) li.dataset.looking = '';
    const head = el('p', undefined, 'georef-cand-head'); head.append(el('strong', c.name), ' ', el('span', `(${W.name.foundBy[c.foundBy]})`, 'muted'));
    // With a seed the order may not be the gazetteer's: its own best match by name is marked wherever it falls.
    if (seed && c.bestName) { li.dataset.best = ''; head.append(' ', el('span', W.name.bestName, 'georef-cand-best')); }
    if (c.pinned) { li.dataset.pinned = ''; head.append(' ', el('span', W.name.pinned, 'georef-cand-best')); }
    if (c.movedUp) li.dataset.movedUp = '';
    if (c.beyond) li.dataset.beyond = '';
    const facts = el('p', [W.name.kind(c.kinds, c.kindCodes), W.name.source(c.source, c.iri || c.id), c.description].filter(Boolean).join(' · '), 'georef-cand-facts');
    const at = el('p', c.coords ? `${W.name.where(c.coords)}.` : W.name.noWhere, 'georef-cand-where');
    li.append(head, facts, at);
    // What the fit so far says of it (propose.js, proposalWords): how far from where the point should fall; one far beyond is said, not hidden.
    if (c.words) li.append(el('p', c.words, `note georef-cand-proposal${c.beyond ? ' warn' : ''}`));
    if (c.area) li.append(el('p', W.name.area, 'note georef-cand-area'));
    li.append(actsOf(c, c.area ? 'identity' : 'use'));
    return li;
  }));
  const more = $('name-more'), left = list.length - inSight.length;
  more.hidden = left <= 0; label(more, left > 0 ? W.name.more(Math.min(SHOWN_AT_ONCE, left)) : '');
  $('name-used').textContent = W.name.usedShort(requests, WHG_REQUESTS_A_DAY);
  drawMapMarks();
}
/** The token's field, on the World map tab: given to its one keeper (permissions.token) at Enter or when the field is left; remembered or forgotten by its buttons. */
function listenToken() {
  const box = $('token-box');
  box.addEventListener('input', (e) => { if (e.target.id === 'georef-token') noteInput(e); });
  box.addEventListener('focusout', (e) => { if (e.target.id === 'georef-token' && e.target.value && !$('name-token').contains(e.relatedTarget)) { giveToken(permissions.token, e.target); whenReleased(drawToken); } });
  // The token field is in no <form>: Enter gives the token to its one keeper, for the tab, and the focus goes on to the next step (the scope, or the map image).
  box.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.isComposing || e.target.id !== 'georef-token') return;
    e.preventDefault(); giveToken(permissions.token, e.target); drawToken();
    // Given: the field folds to its one line ("WHG token: given"), and the focus goes on.
    if (hasToken()) { $('token-box').open = false; (hasWhere(scopeNow()) ? $('tab-image') : $('scope-define')).focus({ preventScroll: true }); }
  });
  box.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (b?.id === 'georef-token-remember') { rememberToken(permissions.token, $('token')); drawToken(); $('token').focus(); }
    else if (b?.id === 'georef-token-forget') { forgetToken(permissions.token, host.lookup(), $('token')); drawToken(); $('token').focus(); }
  });
  box.addEventListener('toggle', () => { if (box.open && !$('token')) drawToken(); });
}
function listenName() {
  $('name-open').onclick = openName;
  $('name-close').onclick = () => { closeName(); render(); $('image-view').focus({ preventScroll: true }); };
  $('scope-edit').onclick = () => host.editScope?.('#georef-scope-edit');
  const box = $('name');
  box.addEventListener('input', (e) => {
    // What is typed filters the places near the click at once, here; the gazetteer is asked for the name itself at the pause.
    if (e.target.id === 'georef-name-label' || e.target.id === 'georef-name-modern') { if (nearVisible()) { near.shown = NEAR_SHOWN; renderName(); publish(); } scheduleName(); }
  });
  box.addEventListener('change', (e) => {
    // What a record chosen from the list gives the point: its position, its modern name. Remembered in this browser; the list is drawn again with the buttons it now has.
    if (e.target.id === 'georef-take-pos' || e.target.id === 'georef-take-name') { setUi(e.target.id === 'georef-take-pos' ? { takePos: e.target.checked } : { takeName: e.target.checked }); renderName(); publish(); return; }
    if (e.target.id !== 'georef-near-on') return;
    // The switch: remembered in this browser. On, the places near the click in hand are asked for now (with three points or more); off, nothing more is asked.
    prefs.set({ nearby: e.target.checked ? 'yes' : 'no' });
    if (!e.target.checked) { clearNear(); render(); return; }
    if (pending.pixel && !pending.geo && !pending.identity && nearReady() && seedPoints().length >= NEAR_AUTO_POINTS && !naming.answer && naming.phase !== 'asking' && searchesAtClick({ mode: drawMode() })) startNear({ soon: true }); else render();
  });
  box.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.isComposing) return;
    if (e.target.id === 'georef-name-label' || e.target.id === 'georef-name-modern') { e.preventDefault(); scheduleName(true); }
  });
  box.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.id === 'georef-name-tokengate-go') goStep(2);
    else if (b.id === 'georef-name-wide') widenName('wide');
    else if (b.id === 'georef-name-disc') widenName('disc');
    else if (b.id === 'georef-near-more') { near.shown += NEAR_SHOWN; renderName(); publish(); $('near-found').children[near.shown - NEAR_SHOWN]?.querySelector('button')?.focus(); }
    // Every kind of place, within the radius asked for the list shown: the one request the note promised.
    else if (b.id === 'georef-near-every') { askNear({ every: true, radius: near.plan.radiusKm }); $('near-h').focus({ preventScroll: true }); }
    else if (b.id === 'georef-name-more') { naming.shown += SHOWN_AT_ONCE; renderName(); publish(); $('name-found').children[naming.shown - SHOWN_AT_ONCE]?.querySelector('button')?.focus(); }
    else if (b.dataset.use) useCandidate(b.dataset.use);
    else if (b.dataset.identity) keepIdentity(b.dataset.identity);
    else if (b.dataset.show) {
      const c = candidateOf(b.dataset.show);
      if (!c?.coords || !mapApi || mapApi.none) return;
      naming.looking = c.id;
      // Where only the image is shown, the world map takes its place until "Back to the image" (or Escape); the list stays as it is.
      const single = viewNow() === 'image';
      if (single) visitPane('world', 'show');
      mapApi.map.jumpTo({ center: c.coords, zoom: Math.max(mapApi.map.getZoom(), showZoom(state.basemapDetailZoom)) });
      render();
      if (single) { $('visit-back').focus({ preventScroll: true }); return; }
      // The list is drawn again, and the button pressed with it: the focus is put on the same button of the new list (Tab goes on from it).
      [...$('name').querySelectorAll('button[data-show]')].find((x) => x.dataset.show === c.id)?.focus({ preventScroll: true });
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
  let got = null, why = null, made = null;
  if (points.length) {
    const problems = checkPoints(points, work.fit);
    if (problems.length) why = problems[0];
    else {
      const opts = { width: image.about.width, height: image.about.height, fit: work.fit };
      // The fit, with the mesh it is drawn by. A thin plate spline that folds the map over, or bends it too sharply, is made again without the control
      // points that cause it (omit.js, soundFit): they are left out of the fit, not deleted. Between its trials the page goes on answering, and a newer
      // change of the points gives this one up. A straight fit is two triangles, which cannot fold, and is as assess() gives it.
      try {
        made = await soundFit(points, opts, { pause: () => new Promise((r) => setTimeout(r)), cancelled: () => seq !== fitSeq || !image,
          // Said once enough are out that the wait may be noticed; the sentence is replaced when the fit lands.
          progress: (out) => { if (out >= 5 && seq === fitSeq) $('fit-line').textContent = W.spline.searching(out); } });
        if (!made) return;
        got = made.fit;
      } catch (e) {
        // A refusal of the points is said. Anything else (the mesh could not be made): the fit is still made and said, with no mesh, so nothing is drawn or made from it.
        made = null;
        try { got = await assess(points, opts); console.warn('The fit could not be made into a mesh:', e?.message || e); } catch (e2) { why = String(e2?.message || e2); }
      }
    }
  }
  if (seq !== fitSeq || !image) return;
  fitted = got; problem = why;
  mesh = got && made ? made.mesh : null; gaveUp = got && made ? made.gaveUp : null;
  fold = got && made?.fold ? foldWith(made.fold, fitted) : null;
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
  const near = (fit?.pixels || []).map((p, i) => [Math.hypot(p[0] - f.pixel[0], p[1] - f.pixel[1]), (fit.keptIndex?.[i] ?? i) + 1]).sort((a, b) => a[0] - b[0]).slice(0, 3).map(([, i]) => i);
  return { ...f, near, nearest: near[0] ?? null };
}
/** The control points left out of the fit as it is now, for the words: { numbers (from 1), why, used }, or null when none is. */
const omittedNow = (fit = fitted) => (fit?.omitted?.length ? { numbers: fit.omitted.map((i) => i + 1), why: fit.omittedWhy, used: fit.used } : null);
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
  // The world map's pane is hidden, so the map has no size to fit anything into: done when it is shown again (layout).
  if (!mapSized()) { wholeWaits = true; return; }
  const lons = c.map((p) => p[0]), lats = c.map((p) => p[1]);
  mapApi.fit([Math.min(...lons), Math.min(...lats), Math.max(...lons), Math.max(...lats)], 17);
}
function ensureMap() {
  if (mapApi) return;
  mapApi = createMap($('map'), { state, onPlaceClick: () => {}, onNoMap: noWorldMap, onStyleError: (why) => basemapFailed(why, shownBasemap) });
  if (mapApi.none) { noWorldMap(); return; }
  window.__georef_map = mapApi.map;
  // "Whole image" under the map's own zoom buttons, in a group of the same look (as the image's view has it).
  const fit = document.createElement('button');
  Object.assign(fit, { type: 'button', id: 'georef-map-fit', className: 'georef-ctrl-fit', disabled: !corners() });
  fit.setAttribute('aria-label', F.zoomFit); fit.dataset.tip = F.zoomFit; fit.dataset.tipSide = 'left';
  fit.innerHTML = '<span class="georef-fit-icon" aria-hidden="true"></span>';
  fit.onclick = showWhole;
  mapApi.map.addControl({ onAdd() { const d = document.createElement('div'); d.className = 'maplibregl-ctrl maplibregl-ctrl-group'; d.append(fit); return d; }, onRemove() { fit.parentElement?.remove(); } }, 'top-right');
  mapApi.onStyleLoad((m) => {
    // The layers the background map's style came with: all but Chora's own (added before this is called) and the image's.
    styleLayers = m.getStyle().layers.map((l) => l.id).filter((id) => !id.startsWith('chora-') && id !== LAYER && id !== tiles?.viewApi()?.LAYER);
    styleReady = true; overlayUrl = null; state.overlay = null; drawOverlay(); drawMapMarks(); drawScopeLayer();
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
  render();   // the next-step line offers a finer background map only while this site's own is shown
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
/** The finer background map offered while there are no control points: the first of those built in that comes from another site and may be asked for. */
const finerChoice = () => basemaps.builtIn().find((b) => !b.local && !b.disabled && !basemaps.refused(b)) ?? null;
/**
 * "Use a finer background map": it is chosen, as in the list under the world map, and used at once if its site is already allowed. If not,
 * nothing is asked of that site: Permissions opens at its entry, where the user allows it or does not (what needs permission is unchanged).
 */
function finerBasemap() {
  const b = finerChoice();
  if (!b) return;
  wantBasemap(b);
  if (basemaps.permitted(b)) { say(W.finer.used(b.name)); render(); return; }
  say(W.finer.asked(b.name)); render();
  const need = basemaps.subjectsOf(b).find(([c, subj]) => !permissions.allowed(c, subj));
  if (need) permissions.open({ focus: permissions.keyOf(need[0], need[1]) });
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
  $('basemap-on').textContent = W.basemap.on(shown.name);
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
  for (const id of ['map-centre', 'map-fit', 'opacity']) if ($(id)) $(id).disabled = true;
  $('basemap').hidden = true;   // no world map: no background map to speak of
}

// ---- The frame: the steps to get started, the tabs, the column, the scope, the dialogs -----------------
let stepsChoice = null;   // the steps shown ('open') or hidden ('closed') by hand in this load; null: hidden once all are done
/** The column with no map in hand: what to do first, and nothing left of a map forgotten. */
function renderEmpty() {
  if (!root) return;
  $('next-words').textContent = F.nameEmptyNoImage;
  for (const id of ['go-other', 'name-open', 'near-offer', 'near-go', 'finer', 'visit-back', 'cancel', 'undo', 'put-back', 'near-ask']) $(id).hidden = true;
  $('points').replaceChildren();
  $('fit-line').textContent = ''; $('flags').replaceChildren();
  $('name-body').hidden = true; nameEmpty();
  drawKept();
  renderFrame();
}
/**
 * The five steps to get started (a prompt, not a gate: each is a button that goes to its place), each ticked when it is done, the first
 * not done marked as the current step; once all five are done they fold to one line, which opens them again.
 */
function renderSteps() {
  const done = [!!image, hasToken(), hasWhere(scopeNow()), false, ui.draw !== null];
  done[3] = done[0] && done[1] && done[2] && viewNow() !== 'world';
  const now = done.indexOf(false), all = now === -1, count = done.filter(Boolean).length;
  root.querySelectorAll('#georef-steps > li').forEach((li, i) => {
    li.toggleAttribute('data-done', done[i]); li.toggleAttribute('data-now', i === now);
    const b = li.querySelector('button');
    if (i === now) b.setAttribute('aria-current', 'step'); else b.removeAttribute('aria-current');
    li.querySelector('.georef-step-state').textContent = done[i] ? ` (${F.steps.done})` : i === now ? ` (${F.steps.now})` : '';
  });
  const open = stepsChoice === 'open' || (stepsChoice === null && !all);
  $('steps').hidden = !open; $('steps-done').hidden = open;
  $('steps-done-words').textContent = all ? F.steps.ready : F.steps.progress(count);
  const t = $('steps-toggle'); t.textContent = open ? F.steps.hide : F.steps.show; t.setAttribute('aria-expanded', String(open));
  state.steps = { done, now: all ? null : now + 1, open };
}
/** A step's button: the tab it is on, and the focus on what does it. */
function goStep(n) {
  if (n === 1 || n === 4) { chooseView('image', { quiet: true }); (image ? $('image-view') : $('file')).focus({ preventScroll: true }); return; }
  if (n === 2) { chooseView('world', { quiet: true }); $('token-box').open = true; drawToken(); $('token').focus({ preventScroll: true }); return; }
  if (n === 3) { chooseView('world', { quiet: true }); $('scope-define').focus({ preventScroll: true }); host.editScope?.('#georef-scope-define'); return; }
  const r = root.querySelector('input[name="georef-draw"]:checked:not(:disabled)') ?? root.querySelector('input[name="georef-draw"]:not(:disabled)');
  r?.focus({ preventScroll: true });
}
/** The tab chosen (or "Side by side"): remembered in this browser, as the choice of pane was; a visit to the other pane ends with it. */
function chooseView(v, { quiet = false } = {}) {
  if (!SHOW_TABS.includes(v) || (v === 'both' && !showing.wide)) return;
  showing.choice = v; showing.visit = null;
  prefs.set({ show: v });
  applyView(); render();
  // Said, so that the status line does not go on saying what an earlier step left there ("The map image is shown again", with the world map shown).
  if (!quiet) say(W.show.chosen[viewNow()]);
}
/** The scope in force, in the World map tab (where it is set: its countries or place, its area drawn as a small outline, and the kinds of place in a list that opens), in a line of the column, and as an outline on the world map. */
function renderScope() {
  const sc = scopeNow(), w = sc.where, where = hasWhere(sc), S = F.scope;
  const ring = w.mode === 'area' ? w.area?.coordinates?.[0] ?? [] : [];
  $('scope-where').textContent = !where ? S.none : w.mode === 'countries' ? S.countries(w.countries) : w.mode === 'place' ? S.place(w.place.label) : w.mode === 'area' ? S.area(Math.max(0, ring.length - 1)) : S.anywhere;
  $('scope-types-sum').textContent = S.types(sc.types.length);
  $('scope-type-list').replaceChildren(...sc.types.map((t) => Object.assign(document.createElement('li'), { textContent: t.label || t.id })));
  $('scope-types').classList.toggle('georef-scope-alltypes', !sc.types.length);
  label($('scope-define'), where ? S.change : S.define);
  $('scope').classList.toggle('georef-scope-set', where);
  // The area drawn, as a small outline (longitude shortened by the cosine of the latitude, as on a map).
  const shape = $('scope-shape');
  shape.toggleAttribute('hidden', ring.length < 4);   // (an SVG element has no `hidden` property: the attribute)
  if (ring.length >= 4) {
    const lat0 = (Math.min(...ring.map((p) => p[1])) + Math.max(...ring.map((p) => p[1]))) / 2, k = Math.cos((lat0 * Math.PI) / 180) || 1;
    const xs = ring.map((p) => p[0] * k), ys = ring.map((p) => -p[1]), x0 = Math.min(...xs), y0 = Math.min(...ys), sw = Math.max(...xs) - x0 || 1, sh = Math.max(...ys) - y0 || 1;
    const f = Math.min(36 / sw, 26 / sh), ox = (40 - sw * f) / 2, oy = (30 - sh * f) / 2;
    shape.innerHTML = `<polygon points="${ring.map((_, i) => `${(ox + (xs[i] - x0) * f).toFixed(1)},${(oy + (ys[i] - y0) * f).toFixed(1)}`).join(' ')}"></polygon>`;   // (figures only)
  } else shape.replaceChildren();
  $('col-scope').textContent = where ? F.scopeLine(SW.line(sc).replace(/^Scope: /, '')) : F.scopeNone;
  label($('col-scope-edit'), where ? W.name.scopeEdit : W.name.scopeSet);
  drawScopeLayer();
  state.scopeShown = { where, mode: w.mode, types: sc.types.length, shape: ring.length >= 4 };
}
const SCOPE_LAYER = 'georef-scope';
/** The scope's area drawn, outlined on the world map (nothing for countries or a containing place, whose outlines this page does not hold). */
function drawScopeLayer() {
  const m = mapApi?.map;
  if (!m || mapApi.none || !styleReady) return;
  const w = scopeNow().where, data = w.mode === 'area' && w.area ? { type: 'Feature', properties: {}, geometry: w.area } : { type: 'FeatureCollection', features: [] };
  try {
    if (m.getSource(SCOPE_LAYER)) m.getSource(SCOPE_LAYER).setData(data);
    else {
      m.addSource(SCOPE_LAYER, { type: 'geojson', data });
      m.addLayer({ id: `${SCOPE_LAYER}-line`, type: 'line', source: SCOPE_LAYER, paint: { 'line-color': '#6a2a8a', 'line-width': 2, 'line-dasharray': [3, 2] } });
    }
  } catch (e) { console.warn('The scope could not be drawn on the world map:', e?.message || e); }
}
/** The parts of the frame that follow the state: the steps, the scope, the token's gate and the drawing mode, the count of control points and the fit's notes, the dialogs' buttons. */
function renderFrame() {
  if (!root) return;
  renderSteps(); renderScope();
  const gated = !hasToken(), mode = drawMode();
  $('gate').hidden = !gated;
  for (const r of root.querySelectorAll('input[name="georef-draw"]')) { r.checked = r.value === mode; r.disabled = r.value === 'box' && gated; }
  $('image-view').dataset.draw = mode; $('read-auto').checked = ui.read === true;
  $('readon').hidden = mode !== 'box';   // (reading by itself applies to a linked box only: read-flow.js)
  const n = image ? work.points.length : 0, notes = image ? $('flags').children.length + (!fitted && problem ? 1 : 0) : 0;
  $('points-sum').textContent = F.points(n);
  const badge = $('fit-badge');
  badge.hidden = !notes; badge.textContent = notes ? `! ${notes}` : ''; badge.setAttribute('aria-label', notes ? F.fitBadge(notes) : '');
  for (const b of root.querySelectorAll('#georef-out-open button')) b.disabled = !image;
  markBusy();
  state.draw = { mode, chosen: ui.draw, gated, read: ui.read, takePos: ui.takePos, takeName: ui.takeName };
}
/** A dialog's button says when what it makes is being made (the dialog may be closed meanwhile). */
function markBusy() {
  for (const [id, words, phase] of [['open-tiles', F.outputs.tiles, state.tiles?.phase], ['open-gt', F.outputs.geotiff, state.geotiff?.phase]]) {
    const b = $(id), busy = phase === 'running';
    label(b, busy ? `${words.replace(/…$/, '')} (${F.outputs.running})` : words); b.toggleAttribute('aria-busy', busy); b.classList.toggle('georef-busy', busy);
  }
}
// ---- The dialogs: the outputs, the tiles, the GeoTIFF, the licence ----------------------------------------------
// Native modal dialogs (showModal: the rest of the page is inert, and the dialog is in the top layer), labelled by their headings; Tab and
// Shift+Tab are kept within the dialog (a browser would else go on to its own controls), Escape closes it, and the focus goes back to what opened it.
const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])';
const visible = (e) => !e.closest('[hidden]') && !!(e.offsetWidth || e.offsetHeight || e.getClientRects().length);
function openModal(d, back = document.activeElement) {
  if (!d.open) { d.backTo = back; d.showModal(); }
  [...d.querySelectorAll(FOCUSABLE)].find(visible)?.focus({ preventScroll: true });
  state.dialog = d.id;
}
function closeModal(d, refocus = true) {
  if (!d.open) return;
  if (!refocus) d.backTo = null;
  d.close();
}
function listenModals() {
  for (const d of root.querySelectorAll('dialog.georef-modal')) {
    d.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); return; }   // the dialog's own: its cancel closes it, and nothing behind it hears the key
      if (e.key !== 'Tab') return;
      const f = [...d.querySelectorAll(FOCUSABLE)].filter(visible), i = f.indexOf(document.activeElement);
      if (!f.length) return;
      if (e.shiftKey && i <= 0) { e.preventDefault(); f[f.length - 1].focus(); } else if (!e.shiftKey && i === f.length - 1) { e.preventDefault(); f[0].focus(); }
    });
    d.addEventListener('close', () => {
      // The licence form closed by Escape is the licence cancelled, as by its button.
      if (d.id === 'georef-licence-dialog' && !$('licence-form').hidden) { afterLicence = null; $('licence-form').hidden = true; render(); }
      const back = d.backTo; d.backTo = null;
      state.dialog = [...root.querySelectorAll('dialog.georef-modal')].filter((x) => x.open).pop()?.id ?? null;
      if (back?.isConnected && visible(back)) back.focus({ preventScroll: true });
    });
    d.addEventListener('click', (e) => { if (e.target.closest('.georef-modal-close')) closeModal(d); });
  }
  $('out-open').addEventListener('click', (e) => { const b = e.target.closest('button[data-dialog]'); if (b && !b.disabled) openModal(document.getElementById(b.dataset.dialog), b); });
  // What the tiles and the GeoTIFF say as they are made: their buttons follow it, the dialog open or not.
  if (typeof MutationObserver === 'function') { const mo = new MutationObserver(() => markBusy()); for (const id of ['tiles-said', 'gt-said']) if ($(id)) mo.observe($(id), { childList: true, characterData: true, subtree: true }); }
}

// ---- What is shown ---------------------------------------------------------------------------------
function render() {
  if (!image) { renderEmpty(); publish(); return; }
  const n = work.points.length;
  // A point whose pixel is clicked and whose position is not: the world map, or its name. (With no world map, its name alone.)
  const nameable = !!pending.pixel && !pending.geo;
  if (!nameable && naming.open) closeName();
  // Where one pane is shown, the other half of a point is marked by going to the other pane for a moment: offered here, never done unasked.
  const v = viewNow(), visit = showing.visit, half = !!pending.pixel !== !!pending.geo;
  const other = !visit && half && ((v === 'image' && nameable) || (v === 'world' && !!pending.geo)) ? (v === 'image' ? 'world' : 'image') : null;
  // With no control point yet and the world map on this site's own coarse background: a finer one, in one click through to its permission.
  const finer = !n && !pending.pixel && !pending.geo && redo === null && !visit && !!mapApi && !mapApi.none && !!shownBasemap?.local && (basemaps.wanted()?.local ?? true) ? finerChoice() : null;
  $('next-words').textContent = visit?.why === 'show' ? W.show.looking(candidateOf(naming.looking)?.name ?? '')
    : visit?.why === 'mark' ? (visit.to === 'world' ? (visit.seeded ? W.show.markWorldSeed : W.show.markWorld) : W.show.markImage)
      : pending.identity && nameable ? W.name.identityNext(pending.identity.candidate.name) : redo !== null && !nameable && !pending.geo ? W.next.redo(redo + 1)
        : nameable ? (v === 'image' ? W.next.pixelSingle : W.next.pixelOrName) : pending.geo ? (v === 'world' ? W.next.geoSingle : W.next.geo) : finer ? `${W.next.none} ${W.finer.lead}` : W.next.none;
  $('go-other').hidden = !other; label($('go-other'), other === 'world' ? W.show.toWorld : other === 'image' ? W.show.toImage : '');
  $('go-other').dataset.to = other || '';
  $('visit-back').hidden = !visit; label($('visit-back'), visit ? (visit.from === 'world' ? W.show.backWorld : W.show.backImage) : '');
  $('finer').hidden = !finer;
  $('name-open').hidden = !nameable || naming.open;
  // The places near this click, by a button: with two control points (from three they are asked for at the click), and whenever they are not already in the form.
  // Not in Linked box mode: there the one search follows the box (read-flow.js, nearRefusal 'mode'), and a second list would stand beside the name's.
  $('near-offer').hidden = !(nameable && !pending.identity && near.phase === 'idle' && !nearWhy());
  $('near-ask').hidden = !(nameable && near.phase === 'ask');
  if (!nameable && near.phase !== 'idle') clearNear();

  $('cancel').hidden = !(pending.pixel || pending.geo || redo !== null);
  renderName();
  // The fit, in a sentence; what stops it, or what to doubt, below.
  const line = $('fit-line');
  if (fitted) {
    const exact = n === FIT_CHOICES[work.fit].min, bent = !isStraight(fitted.fit);
    const how = bent ? W.spline.fitted({ fit: fitName(work.fit), n: fitted.used ?? n, left: fitted.omitted?.length ?? 0 }) : exact ? W.exact({ fit: fitName(work.fit), n }) : W.fitted({ fit: fitName(work.fit), n, rms: fmtMetres(fitted.rmsMetres), max: fmtMetres(fitted.maxMetres), worst: fitted.worst + 1 });
    line.textContent = `${how} ${!corners() ? W.notShown : !bent ? W.shown : !mesh || (warped?.of === fitted.of && warped.failed) ? W.spline.notDrawn : warped?.of === fitted.of && warped.canvas ? W.spline.shown : warped?.of === fitted.of ? W.notShown : W.spline.drawing}`;
  } else line.textContent = problem || W.noFit;
  line.classList.toggle('warn', !fitted && !!problem);
  // A fold first, as a warning: it stops the tiles being made.
  const short = fold ? null : shortNow();
  // Control points left out of the fit: which, why, and what to do. Or, of a fit at fault, why none was left out.
  const left = omittedNow();
  const gave = (fold || short) && gaveUp ? [[W.spline.gaveUp[gaveUp], 'warn georef-gave-up']] : [];
  // With points left out: how the straight fits, which use every point, compare, with a button to take one.
  const straight = left && fitted.compare ? [[W.spline.straight({ compare: fitted.compare, n, used: left.used }), 'georef-straight', ['polynomial', 'helmert']]] : [];
  $('flags').replaceChildren(...[...(fold ? [[W.spline.fold(fold), 'warn georef-fold']] : short ? [[W.spline.short(short), 'warn georef-fold']] : []), ...gave, ...(beyondNow() ? [[`${W.beyond.part(beyondNow())} ${W.beyond.fit}`, 'warn georef-beyond']] : []), ...(left ? [[W.spline.omitted(left), 'warn georef-omitted']] : []), ...straight, ...(fitted ? fitted.flags : []).map((t) => [t, ''])].map(([t, cls, fits]) => {
    const li = document.createElement('li'); li.textContent = t; if (cls) li.className = cls;
    for (const fit of fits ?? []) { const b = document.createElement('button'); b.type = 'button'; b.className = 'link'; b.dataset.useFit = fit; b.textContent = W.spline.useFit(fitName(fit)); li.append(' ', b); }
    return li;
  }));
  // The points: one card each (an <ol>, in the column, which is too narrow for a table's columns). A card says, in turn, the point's number as its mark on
  // the maps has it (the same classes: doubt, omitted, again), the name as it wraps, where it is on the image and in the world, how far the fit misses it,
  // how it was found (its origin and note, smaller), and its buttons. Each part has `data-cell` (point, name, pixel, geo, miss, loo, origin, acts), which the
  // checks read; the words "the point to doubt" and "left out of the fit" are in the number's part, so that the look is never the only sign.
  const el = (tag, text, cls) => { const e = document.createElement(tag); if (text !== undefined && text !== null) e.textContent = text; if (cls) e.className = cls; return e; };
  const fact = (cell, words, value, cls = '') => { const d = el('div', undefined, `georef-pcard-fact ${cls}`.trim()); d.dataset.cell = cell; d.append(el('dt', words), el('dd', value)); return d; };
  const cards = work.points.map((p, i) => {
    const li = el('li', undefined, 'georef-pcard'), doubt = fitted?.doubt === i;   // author.js, assess: the point it names, not merely the largest miss
    li.dataset.point = String(i + 1);
    const out = isOmitted(i);
    if (doubt) li.dataset.doubt = '';
    if (out) li.dataset.omitted = '';
    if (i === redo) li.dataset.again = '';
    const head = el('p', undefined, 'georef-pcard-head'), num = el('span', undefined, 'georef-pcard-num');
    num.dataset.cell = 'point';
    const badge = mark('', markClass(i)); badge.classList.add('georef-pcard-n'); badge.append(el('span', `${W.table.point} `, 'visually-hidden'), String(i + 1));
    num.append(badge);
    if (doubt) num.append(' ', el('strong', W.table.doubt, 'georef-doubt georef-pcard-flag'));
    // In words, not by the card's look alone: the fit does not use this point.
    if (out) num.append(' ', el('strong', W.table.omitted, 'georef-omitted georef-pcard-flag'));
    const nameText = W.table.nameAs(p.name, p.label), nm = el('span', nameText || W.table.unnamed, `georef-pcard-name${nameText ? '' : ' muted'}`);
    nm.dataset.cell = 'name';
    head.append(num, ' ', nm);
    const loo = fitted ? fitted.loo[i] : null;
    const facts = el('dl', undefined, 'georef-pcard-facts');
    facts.append(fact('pixel', W.table.card.pixel, `${p.pixel[0]}, ${p.pixel[1]}`), fact('geo', W.table.card.geo, `${p.geo[0]}, ${p.geo[1]}`),
      fact('miss', W.table.card.miss, fitted ? fmtMetres(fitted.metres[i]) : W.table.dash, 'num'), fact('loo', W.table.card.loo, loo === null || loo === undefined ? W.table.dash : fmtMetres(loo), 'num'));
    li.append(head, facts);
    const how = [W.table.origins[p.origin], p.note].filter(Boolean).join(' · ');
    if (how) { const o = el('p', how, 'georef-pcard-origin'); o.dataset.cell = 'origin'; li.append(o); }
    const act = el('p', undefined, 'georef-acts'); act.dataset.cell = 'acts';
    for (const [what, words] of [['again', W.table.again], ['remove', W.table.remove]]) {
      const b = el('button', words, what === 'remove' ? 'georef-pcard-remove' : ''); b.type = 'button'; b.dataset.act = what;
      b.setAttribute('aria-label', `${words}: ${W.table.point.toLowerCase()} ${i + 1}`);
      act.append(b, ' ');
    }
    li.append(act);
    return li;
  });
  if (!cards.length) cards.push(el('li', W.table.none, 'georef-pcard-none muted'));
  // The focus is kept where it was in the list, which is drawn again whole: after "Delete" it is on the same button of the card that
  // took the deleted one's place (the last card, when the last was deleted), and with no cards left on the line that says what to do next.
  const list = $('points'), at = list.contains(document.activeElement) ? document.activeElement : null;
  const held = at ? { act: at.dataset.act, row: Number(at.closest('li')?.dataset.point) - 1 } : null;
  list.replaceChildren(...cards);
  if (held) (n ? list.children[Math.max(0, Math.min(Number.isFinite(held.row) ? held.row : 0, n - 1))].querySelector(`button[data-act="${held.act === 'again' ? 'again' : 'remove'}"]`) : $('next'))?.focus();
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
  if ($('map-fit')) $('map-fit').disabled = !corners() || !!mapApi?.none;
  $('put-back').hidden = !putBack || !!putBack.deleted;
  $('undo').hidden = !putBack?.deleted;
  $('undo-words').textContent = putBack?.deleted ? W.deleted(putBack.deleted) : '';
  if (replacing?.done) drawReplace();
  drawForget(); drawImport();   // the questions say the points as they are now
  drawKept();
  const l = work.licence;
  $('licence-line').hidden = !l || !$('licence-form').hidden;
  $('licence-words').textContent = l ? W.licence.line(l) : '';
  drawMarks();
  renderFrame();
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
  // (The control points are written whether or not they are fitted; when they are, the file says which of them the fit leaves out.)
  const fit = kind === 'prj' ? null : await currentFit();
  if (!image) return;
  if (!fit && kind !== 'csv' && kind !== 'prj') { refuse(W.fitGone); sayBy('out-said', W.fitGone, true); return; }
  const names = outputNames(image.about.name);
  if (kind === 'geotiff') { await saveGeotiff(fit, names.geotiff); return; }
  let text, type = 'text/plain';
  if (kind === 'csv') { text = pointsCsv(work.points, fit); type = 'text/csv'; }
  else if (kind === 'world') text = worldFile(fit);
  else if (kind === 'prj') text = projectionFile();
  else if (kind === 'corners') { text = cornerSnippet(fit); type = 'application/json'; }
  else if (kind === 'aux') { try { text = auxXml(fit); refuse(''); } catch (e) { refuse(String(e?.message || e)); sayBy('out-said', String(e?.message || e), true); return; } type = 'application/xml'; }
  else if (kind === 'vrt') {
    // From the control points as they are now (the fit above is of exactly these, or nothing was written), for any fit.
    try { text = vrtWithGcps(work.points, { name: image.about.name, width: image.about.width, height: image.about.height, bands: image.bands, omitted: fit.omitted ?? [] }); refuse(''); } catch (e) { refuse(String(e?.message || e)); sayBy('out-said', String(e?.message || e), true); return; }
    type = 'application/xml';
  }
  else if (kind === 'record') {
    text = JSON.stringify(georeferenceRecord(work.points, fit, { image: { name: image.about.name, sha256: image.about.sha256, source: image.about.source ?? null }, licence: work.licence.licence, licenceUrl: work.licence.url ?? null,
      attribution: work.licence.attribution ?? null, version: toolsVersion }), null, 2) + '\n';
    type = 'application/json';
  } else return;
  const points = pointsNow();
  if (await saveText(text, names[kind], type)) {
    if (kind === 'csv') { csvOf = points; drawKept(); }
    say(W.saved(names[kind])); sayBy('out-said', W.saved(names[kind])); state.lastOutput = { kind, name: names[kind] }; outputsSaved.add(kind);
    // In a workflow at its step for these files, the save does the step (src/methodos/page.js, georefSaved): what it says is said here too.
    const told = await Promise.resolve(host.saved?.(kind, names[kind])).catch(() => null);
    if (told) { say(`${W.saved(names[kind])} ${told}`); sayBy('out-said', `${W.saved(names[kind])} ${told}`); }
  }
}
/** The outputs that say a straight fit only: a bent one has none of them. (The .vrt and the control points say any fit.) */
const STRAIGHT_ONLY = ['world', 'prj', 'corners', 'aux', 'geotiff'];
/** How much of the image lies past the edge of the world map, for the fit as it is (warp.js, beyondWorld), or null. */
const beyondNow = () => (fitted && mesh ? beyondWorld(mesh) : null);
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
  if (hasFit && fitted && !bent && pastTheDateLine(cornersOf(fitted))) { off.corners = true; notes.push(W.beyond.noCorners); }
  if (hasFit && !bent && beyondNow()) notes.push(`${W.beyond.part(beyondNow())} ${W.beyond.placed}`);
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
  openModal($('licence-dialog'));
  $('licence-ask').focus();   // the question itself, not a button or a field already filled in: no licence is recorded by a key pressed too soon
}
function licenceGiven(l) {
  if (l.error) { const e = $('licence-error'); e.textContent = l.error; e.hidden = false; return; }
  work.licence = licenceConfirmed(l, image.about.source); keep();
  tiles.licenceChanged();   // the licence is written inside the tiles' file: one made before says the old one
  gtiff.licenceChanged();   // and inside a GeoTIFF's
  $('licence-form').hidden = true; closeModal($('licence-dialog'));
  render();
  const waiting = afterLicence; afterLicence = null;
  if (waiting === 'dataset') saveDataset(); else if (waiting === 'tiles') tiles.start(); else if (waiting === 'geotiff-tiled') gtiff.start(); else if (waiting === 'geotiff') output('geotiff'); else if (waiting) output('record');
}
async function importCsv(file) {
  const said = $('import-error');
  said.hidden = true;
  let points;
  try { points = readPointsCsv(await file.text(), image.about); } catch (e) { said.textContent = String(e?.message || e); said.hidden = false; return; }
  if (!work.points.length) { await takePoints(points, file.name); return; }
  importing = { points, name: file.name };
  $('import-said').textContent = ''; $('import-ask').hidden = false;
  drawImport();
  $('import-ask').scrollIntoView({ block: 'nearest', behavior: 'auto' });
  $('import-keep').focus({ preventScroll: true });   // Enter keeps the points
}
let importing = null;   // the points read from a file, while it is asked whether they are to replace those in hand: { points, name }
/** The question as it stands now; with no points left there is nothing to ask, and the file's are taken. */
function drawImport() {
  if (!importing) return;
  if (!work.points.length) { answerImport(true); return; }
  $('import-words').textContent = W.importAsk.ask(importing.name, importing.points.length, work.points.length);
  state.importAsk = { name: importing.name, points: importing.points.length, had: work.points.length };
}
function answerImport(go, { quiet = false } = {}) {
  const r = importing;
  if (!r) return;
  importing = null; state.importAsk = null;
  if (!quiet) $('import').focus({ preventScroll: true });
  $('import-ask').hidden = true;
  if (go) takePoints(r.points, r.name); else if (!quiet) say(W.importAsk.kept);
}
async function takePoints(points, name) {
  const had = work.points;
  work.points = points; pending = { pixel: null, geo: null }; redo = null;
  putBack = had.length ? { points: had } : null; clearNear(); endVisit();
  say(W.imported(points.length, name, had.length));
  keep();
  await refit({ show: true });
}
/**
 * "Forget this map" pressed. With control points in hand they would go with the map, for good, so it is asked first, in the page (as
 * another image is asked about): the points can be saved, the map kept (which has the focus), or forgotten. With none it is forgotten at once.
 */
let forgetAsked = false;
function askForget() {
  if (!image) return;
  if (!work.points.length) { forget(); return; }
  forgetAsked = true;
  $('forget-said').textContent = '';
  $('forget-ask').hidden = false;
  drawForget();
  $('forget-ask').scrollIntoView({ block: 'nearest', behavior: 'auto' });
  $('forget-keep').focus({ preventScroll: true });   // Enter keeps the map
}
/** The question as it stands now (the points may change while it is open); with no map or no points left there is nothing to ask. */
function drawForget() {
  if (!forgetAsked) return;
  if (!image || !work.points.length) { answerForget(false, { quiet: true }); return; }
  $('forget-words').textContent = W.forgetAsk.ask(image.about.name, work.points.length);
  state.forgetAsk = { name: image.about.name, points: work.points.length };
}
function answerForget(go, { quiet = false } = {}) {
  if (!forgetAsked) return;
  forgetAsked = false; state.forgetAsk = null;
  const name = image?.about.name;
  if (!quiet && !go) $('forget').focus({ preventScroll: true });
  $('forget-ask').hidden = true;
  if (go) { forget(); return; }
  if (!quiet && name) say(W.forgetAsk.kept(name));
}
async function forget() {
  taking++; fitSeq++; cancelTiff(); reader?.reset();
  answerForget(false, { quiet: true });
  answerReplace(false, { quiet: true });   // a question still open about another image goes with the map
  await tiles.reset(); await gtiff.reset();   // a run in hand is stopped first: its files are in the folder about to be removed
  // The browser would not let it go: it is still kept, so it stays on the page too, and that is said.
  if (await store.forget(image?.about.sha256 ?? null).catch(() => 'failed') === 'failed') {
    refuse(W.notForgotten); say(''); publish(); $('forget').focus({ preventScroll: true });
    if (image) keptAs(await store.check(image.about.sha256).catch(() => 'failed'), false);
    return;
  }
  unkept = null; csvOf = null; answerImport(false, { quiet: true });
  if (image) URL.revokeObjectURL(image.url);
  image = null; fitted = null; problem = null; pending = { pixel: null, geo: null }; redo = null; putBack = null; mesh = null; fold = null; gaveUp = null; warped = null; warpSeq++; warping = null;
  work = { fit: 'helmert', points: [], licence: null, opacity: 0.7 };
  clearNear(); closeName(); showing.visit = null; wholeWaits = false; applyView();
  drawOverlay();
  $('img').removeAttribute('src');
  $('licence-form').hidden = true; closeModal($('licence-dialog'), false);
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
  $('forget').onclick = askForget;
  $('forget-csv').onclick = async () => { const before = state.lastOutput; await output('csv'); if (forgetAsked && state.lastOutput && state.lastOutput !== before) $('forget-said').textContent = W.saved(state.lastOutput.name); };
  $('forget-keep').onclick = () => answerForget(false);
  $('forget-go').onclick = () => answerForget(true);
  $('cancel').onclick = cancelPending;
  $('unkept-csv').onclick = () => saveUnkept(); $('unkept-earlier').onclick = () => saveUnkept(true); $('unkept-go').onclick = keepHere;
  $('import-csv').onclick = async () => { const before = state.lastOutput; await output('csv'); if (importing && state.lastOutput && state.lastOutput !== before) $('import-said').textContent = W.saved(state.lastOutput.name); };
  $('import-keep').onclick = () => answerImport(false);
  $('import-go').onclick = () => answerImport(true);
  // Which pane is shown: the tabs (WAI-ARIA tabs: the arrow keys, Home and End move between them, and choose), remembered in this browser.
  $('tabs').addEventListener('click', (e) => { const t = e.target.closest('[role="tab"]'); if (t) chooseView(t.dataset.view); });
  $('tabs').addEventListener('keydown', (e) => {
    const tabs = [...root.querySelectorAll('#georef-tabs [role="tab"]')].filter((t) => !t.hidden), i = tabs.indexOf(e.target), n = tabs.length;
    if (i < 0) return;
    const to = { ArrowRight: tabs[(i + 1) % n], ArrowLeft: tabs[(i + n - 1) % n], Home: tabs[0], End: tabs[n - 1] }[e.key];
    if (!to) return;
    e.preventDefault(); chooseView(to.dataset.view); to.focus();
  });
  // The steps to get started, and the gate's buttons: each goes to the place of its step.
  $('start').addEventListener('click', (e) => { const b = e.target.closest('[data-step-go]'); if (b) goStep(Number(b.dataset.stepGo)); });
  $('steps-toggle').onclick = () => { stepsChoice = $('steps').hidden ? 'open' : 'closed'; renderSteps(); };
  $('gate-go').onclick = () => goStep(2);
  $('scope-define').onclick = () => host.editScope?.('#georef-scope-define');
  $('col-scope-edit').onclick = () => host.editScope?.('#georef-col-scope-edit');
  // The drawing mode: remembered in this browser. A place already clicked, with no position yet, is given its linked box at once.
  $('mode').addEventListener('change', (e) => {
    if (e.target.name !== 'georef-draw' || !DRAW_MODES.includes(e.target.value)) return;
    setUi({ draw: e.target.value });
    if (drawMode() === 'box' && pending.pixel && !pending.geo && !reader.active()) startLinked();
    else if (drawMode() === 'point' && reader.marking()) reader.cancel(true);
    render();
  });
  // Reading by itself: remembered in this browser. It is set on by the first reading asked for (readStarted below), and switched off or on here.
  $('read-auto').addEventListener('change', (e) => { setUi({ read: e.target.checked }); render(); });
  // The control points' pane and the fit's notes are folded until opened, and stay as they were left.
  $('points-box').addEventListener('toggle', () => setUi({ points: $('points-box').open }));
  $('fit-box').addEventListener('toggle', () => setUi({ fit: $('fit-box').open }));
  $('go-other').onclick = () => { const to = $('go-other').dataset.to; if (to === 'world' || to === 'image') visitPane(to, 'mark'); };
  $('visit-back').onclick = backFromVisit;
  $('finer').onclick = finerBasemap;
  $('near-offer').onclick = offerNear;
  $('near-go').onclick = goToNear;
  $('near-yes').onclick = () => answerNear(true);
  $('near-no').onclick = () => answerNear(false);
  $('undo-go').onclick = putPointsBack;
  // Escape: back from a pane visited for a moment (a point being marked there is cancelled with it), else the name form is closed, else the point half placed is cancelled.
  root.addEventListener('keydown', (e) => {
    // Backspace or Delete, while a linked box is being drawn: the last click undone (the height, the end, the start, and then the place itself).
    if ((e.key === 'Backspace' || e.key === 'Delete') && !e.defaultPrevented && image && reader?.undoable() && !e.target.closest('input, textarea, select, [contenteditable]')) {
      e.preventDefault();
      if (reader.undo() === 'point') cancelPending();
      return;
    }
    if (e.key !== 'Escape' || e.defaultPrevented || e.isComposing || !image) return;
    if (reader?.active()) reader.cancel();
    else if (forgetAsked) answerForget(false);
    else if (importing) answerImport(false);
    // A question open about another image, or the licence form: Escape answers that (the map is kept; the form closes), and nothing else.
    else if (replacing?.done) answerReplace(false);
    else if (!$('licence-form').hidden) $('licence-cancel').click();
    else if (showing.visit) { if (showing.visit.why === 'mark') cancelPending(); else backFromVisit(); }
    else if (naming.open) { closeName(); render(); $('image-view').focus({ preventScroll: true }); }
    else if (near.phase === 'ask') { clearNear(); render(); unsayAsk(W.name.near.askClosed); $('next').focus({ preventScroll: true }); }
    else if (pending.pixel || pending.geo || redo !== null) cancelPending();
    else return;
    e.preventDefault();
  });
  listenName(); listenToken(); listenModals();
  tiles.listen(); gtiff.listen(); reader.listen();

  // The image: a click marks, a drag moves, the wheel zooms about the pointer; and the keyboard does each.
  const box = $('image-view');
  let down = null;
  const at = (e) => { const r = box.getBoundingClientRect(); return [e.clientX - r.left - box.clientLeft, e.clientY - r.top - box.clientTop]; };
  box.addEventListener('pointerdown', (e) => {
    if (e.button) return;
    const [x, y] = at(e); down = { x, y, moved: false, id: e.pointerId }; box.setPointerCapture?.(e.pointerId);
    if (e.pointerType !== 'mouse') reader.hover(x, y);   // (a finger or a pen has no hover: what is drawn follows where it touches)
  });
  box.addEventListener('pointermove', (e) => {
    // Not dragging: the linked box being drawn follows the pointer (its dashed line, its underline, its height), with the stage said beside it.
    if (!down) { reader.hover(...at(e)); return; }
    if (e.pointerId !== down.id) return;
    const [x, y] = at(e);
    if (!down.moved && Math.hypot(x - down.x, y - down.y) < 4) return;
    view = panBy(view, x - (down.moved ? down.lx : down.x), y - (down.moved ? down.ly : down.y)); viewAuto = false;
    down.moved = true; down.lx = x; down.ly = y; box.classList.add('dragging'); drawView();
  });
  const up = (e) => {
    if (!down || e.pointerId !== down.id) return;
    const d = down; down = null; box.classList.remove('dragging');
    if (!d.moved && e.type === 'pointerup') { const [x, y] = at(e); markImage(x, y); }
  };
  box.addEventListener('pointerup', up); box.addEventListener('pointercancel', up);
  box.addEventListener('pointerleave', () => { if (!down) reader.leave(); });
  box.addEventListener('wheel', (e) => { e.preventDefault(); const [x, y] = at(e); view = zoomAt(view, Math.exp(-e.deltaY * 0.0015), x, y); viewAuto = false; drawView(); }, { passive: false });
  const centre = () => [box.clientWidth / 2, box.clientHeight / 2];
  const zoom = (f) => { view = zoomAt(view, f, ...centre()); viewAuto = false; drawView(); };
  box.addEventListener('keydown', (e) => {
    const step = e.shiftKey ? 120 : 40;
    const moves = { ArrowLeft: [step, 0], ArrowRight: [-step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] };
    if (moves[e.key]) { view = panBy(view, ...moves[e.key]); viewAuto = false; drawView(); if (reader.marking()) reader.hover(...centre()); }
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
  // "Use Affine", "Use Helmert", offered under the points a thin plate spline leaves out: the same as choosing it above.
  $('flags').addEventListener('click', (e) => {
    const fit = e.target.closest('button[data-use-fit]')?.dataset.useFit;
    if (!fit) return;
    work.fit = fit; keep(); refit();
    for (const r of root.querySelectorAll('input[name="georef-fit"]')) { r.checked = r.value === fit; if (r.checked) r.focus(); }
  });
  $('points').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-act]');
    if (!b) return;
    const i = Number(b.closest('li[data-point]').dataset.point) - 1;
    if (b.dataset.act === 'remove') removePoint(i);
    else {
      redo = i; pending = { pixel: null, geo: null }; clearNear(); endVisit();
      // With only the world map shown, the image (where the point is placed again first) is shown for that click; else it has the focus where it is.
      if (viewNow() === 'world') visitPane('image', 'mark'); else { render(); $('image-view').focus(); }
    }
  });
  root.querySelector('.georef-out-buttons').addEventListener('click', (e) => { const b = e.target.closest('button[data-out]'); if (b && !b.disabled) output(b.dataset.out); });
  $('licence-change').onclick = () => { afterLicence = null; askLicence(); };
  $('licence-pd').onclick = () => licenceGiven({ licence: W.licence.publicDomainValue });
  $('licence-form').onsubmit = (e) => { e.preventDefault(); licenceGiven(licenceFromForm($('licence-text').value, $('licence-credit').value)); };
  $('licence-cancel').onclick = () => { afterLicence = null; $('licence-form').hidden = true; closeModal($('licence-dialog')); render(); };
  $('dataset-save').onclick = saveDataset;
  $('import').onchange = (e) => { const f = e.target.files[0]; e.target.value = ''; if (f && image) importCsv(f); };
  $('put-back').onclick = putPointsBack;
  // The remembered answer about nearby places changed in another tab: a request waiting or in flight here is given up unless it is still "yes".
  window.addEventListener('storage', (e) => {
    if (e.key !== PREFS && e.key !== null) return;
    const pref = prefs.read().nearby;
    if (pref !== 'yes' && (near.phase !== 'idle' && near.phase !== 'ask')) clearNear();
    if (pref !== null && near.phase === 'ask') { clearNear(); unsayAsk(); }
    if (image) render();
  });
  window.addEventListener('resize', () => { if (shown) drawView(); });
  // A pane shown or hidden, the name form beside the panes, the window: the image's view and the world map are told their sizes.
  if (typeof ResizeObserver === 'function') { const ro = new ResizeObserver(() => sizeChanged()); for (const e of [root, $('image-view'), root.querySelector('.georef-mapwrap')]) ro.observe(e); }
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
  // The other tabs of this browser share the one folder: each is told when it is changed, and looks whether its map is still there.
  try { channel = new BroadcastChannel(CHANNEL); } catch { channel = null; }
  store = georefStore({ told: () => channel?.postMessage('changed') });
  if (channel) channel.onmessage = async () => { const img = image; if (!img) return; const how = await store.check(img.about.sha256).catch(() => null); if (how && image === img && !writing) keptAs(how, false); };
  prefs = georefPrefs();
  showing.choice = prefs.read().show;
  readUi();
  tiles = tilesPanel({ $, W, esc, state, version: toolsVersion, image: () => image, work: () => work, fitted: () => fitted, mesh: () => mesh, fold: () => fold, short: shortNow, omitted: omittedNow, foldWith, meshOf, currentFit,
    askLicence: (after) => { afterLicence = after; askLicence(); }, say, saveBlob, overlay: drawOverlay, others: () => gtiff?.mineNames() ?? [], canShow: () => !!mapApi && !mapApi.none && styleReady,
    saved: async (kind, name) => {
      say(W.saved(name)); sayBy('tiles-saved', W.saved(name)); state.lastOutput = { kind, name }; outputsSaved.add(kind);
      const told = await Promise.resolve(host.saved?.(kind, name)).catch(() => null);
      if (told) { say(`${W.saved(name)} ${told}`); sayBy('tiles-saved', `${W.saved(name)} ${told}`); }
    } });
  reader = readPanel({ $, W, esc, state, image: () => image, view: () => view, toView, toImage, scales: () => ({ kx: kx(), ky: ky() }), naming: () => naming, pending: () => pending,
    nameInputs: () => ({ label: $('name-label').value, label$: $('name-label') }), say, publish, imageShown: () => viewNow() !== 'world',
    mode: () => drawMode(), gated: () => !hasToken(), imageView: () => $('image-view'), kept: () => !!pending.identity,
    reads: () => readsByItself({ setting: ui.read, gated: !hasToken(), image: !!image }),
    // The first reading asked for turns reading by itself on (a switch put off stays off); the page then searches once for what was read, from the point's place.
    readStarted: () => { if (ui.read === null) { setUi({ read: afterFirstRead(ui.read) }); renderFrame(); } },
    searched: () => { scheduleName(true); showInColumn($('name-said')); },
    // The reading is put in the name field as if typed, but the search for it is not asked: reading and searching are two steps (Enter searches).
    fillName: (text) => { const f = $('name-label'); f.value = text; if (nearVisible()) near.shown = NEAR_SHOWN; renderName(); publish(); f.focus({ preventScroll: true }); f.select(); } });
  gtiff = geotiffPanel({ $, W, esc, state, version: toolsVersion, image: () => image, work: () => work, fitted: () => fitted, mesh: () => mesh, fold: () => fold, short: shortNow, omitted: omittedNow, foldWith, meshOf, currentFit,
    askLicence: (after) => { afterLicence = after; askLicence(); }, say, saveBlob, saved: async (kind, name) => {
      say(W.saved(name)); sayBy('gt-saved', W.saved(name)); state.lastOutput = { kind, name }; outputsSaved.add(kind);
      const told = await Promise.resolve(host.saved?.(kind, name)).catch(() => null);
      if (told) { say(`${W.saved(name)} ${told}`); sayBy('gt-saved', `${W.saved(name)} ${told}`); }
    } });
  root.innerHTML = html();
  $('points-box').open = ui.points; $('fit-box').open = ui.fit;
  drawToken();
  $('token-box').open = !hasToken();
  // The gazetteer's permission, said beside the token too (the name route needs both).
  try { permissions.needs($('token-permission'), 'gazetteer', 'whg'); } catch { /* the line in the name panel stands alone */ }
  applyView();
  listen();
  renderEmpty();
  // A map named on Wikimedia Commons, in place of a file chosen: its form, and every request it makes, are a module of their own.
  import('./commons-ui.js').then((m) => { commons = m.mountCommons($('commons'), { state, version: toolsVersion, take: (file, source) => offer(file, source) }); publish(); })
    .catch((e) => { console.warn('The form for a map on Wikimedia Commons could not be loaded:', e?.message || e); });
  // The World Historical Gazetteer's permission, said where the image is chosen (the name route needs it), and again in the name route's form.
  try { permissions.needs($('whg'), 'gazetteer', 'whg'); } catch { /* no line: the note stands alone */ }
  // A request refused for want of permission stops the one in flight, with why (as Chora's adoption is told).
  host.onRefused?.((e) => { nameFlight?.ctl.abort(e); nearFlight?.ctl.abort(e); });
  permissions.token.onChange?.(() => whenReleased(tokenChanged));
  function tokenChanged() {
    // The token's field and its summary; the gate the token lifts (or puts back), and the steps.
    if (document.activeElement?.id !== 'georef-token') drawToken(); else tokenSummary();
    renderFrame();
    if (naming.open) { renderName(); if (naming.refused === 'token' && permissions.token.get() !== null) { naming.refused = null; scheduleName(true); } }
    // A token given after the click (it is kept for the tab only, so in every session): the places near that click are asked for now, or the button that asks is shown.
    nearNowReady();
  }
  // A reload for a permission keeps the map and its points (they are kept already); a point half placed is said to be lost.
  permissions.onBeforeReload(async () => {
    if (!image) return;
    // A write that hangs (the store gives up on another tab's lock after LOCK_WAIT) does not hold the reload for ever.
    await Promise.race([store.settled(), new Promise((r) => { setTimeout(r, LOCK_WAIT + 1000); })]);
    try { sessionStorage.setItem(RELOADING, '1'); } catch { /* storage refused: kept only if working data is */ }
  }, { loses: () => (shown && naming.open && naming.answer?.kind === 'found' ? W.name.reloadLoses : shown && (pending.pixel || pending.geo) ? W.reloadLoses : null) });
  permissions.onBeforeReload(() => {}, { loses: () => (image && work.points.length && (unkept?.lost || slow()) && csvOf !== pointsNow() ? W.unkept.loses(work.points.length) : null) });
  permissions.onBeforeReload(() => {}, { loses: () => (tiles.unsaved() ? W.fileLoses('tiles', tiles.unsaved()) : null) });
  permissions.onBeforeReload(() => {}, { loses: () => (gtiff.unsaved() ? W.fileLoses('geotiff', gtiff.unsaved()) : null) });
  permissions.onChange?.(() => { if (!permissions.keepWorkingData() && !image) { unread = null; store.forget(); } drawKept(); nearNowReady(); basemapPermissionChanged(); });
  // Whether this load follows a reload for a permission: the page read the flag as it started (src/lib/georef-kept.js), and says; with no page, it is read here.
  const reloaded = typeof host.reloaded === 'boolean' ? host.reloaded : takeReloadFlag();
  const started = restoring = (async () => {
    // What the page let go as it started (working data not kept) is gone before anything is read or kept here.
    await Promise.resolve(host.forgotten).catch(() => {});
    // The user keeps no working data between visits: what was kept goes, unless this load is the reload a permission asked for.
    if (!permissions.keepWorkingData() && !reloaded) { await store.forget(); return; }
    const kept = await store.read().catch(() => { refuse(W.unkept.notRead); return null; });
    if (!kept || image || phase === 'reading' || (kept.file && await take(kept.file, kept) === true) || image) return;
    // What was kept could not be taken up again (its image is not read now, or at another size): its control points are not thrown away for that. They
    // stay where they are, and are offered to be saved; an image chosen now does not take their place unasked (store.js, keepImage).
    store.leave(); refuse('');
    if (kept.work.points.length) unread = { name: kept.about?.name ?? null, points: kept.work.points, sha: kept.sha, rev: kept.rev };
    else { await store.forget(kept.sha, { rev: kept.rev }); say(W.unkept.unreadNone(kept.about.name)); }
    drawKept();
  })().catch(() => {}).then(() => { loaded = true; publish(); });
  return {
    show() { shown = true; started.then(() => { if (shown) sizeChanged(); }); sizeChanged(); publish(); },
    hide() { shown = false; for (const d of root.querySelectorAll('dialog.georef-modal')) closeModal(d, false); publish(); },
    started,
    /** What leaving the page now would lose (src/app.js asks before it is left), or null. */
    unsaved,
    /** The Scope in force changed (src/scope-page.js told the page): the name route says the new one. */
    scopeChanged() {
      renderFrame();
      if (!naming.open) return;
      // Nothing is asked by a change of Scope (the editor makes one at every tick of a box): what was found within the old one goes, and Enter asks within the new.
      clearTimeout(nameTimer);
      const where = hasWhere(scopeNow());
      rankSeq++;
      Object.assign(naming, { phase: where ? 'scope-changed' : 'refused', refused: where ? null : 'scope', problem: null, answer: null, ranked: [], seed: null, looking: null, asked: null, widen: null, scopedEmpty: false });
      renderName(); publish();
    },
    /** What a workflow's step asks of the tool: the image's name, how many points, whether they are fitted, and the files saved since the page loaded. */
    summary: () => ({ image: image?.about.name ?? null, points: work.points.length, fitted: !!fitted, saved: [...outputsSaved], kept: !!image && state.kept === 'kept' }),
  };
}
