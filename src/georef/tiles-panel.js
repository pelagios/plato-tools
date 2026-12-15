// The map-image tool's "Make web map tiles" panel (slice 2 of docs/plans/georeference-a-map.md, 13.3): the kind of
// tile, the most detailed zoom, what it will cost said BEFORE it starts, Start and Cancel, progress in words, and
// the result: the PMTiles file to save, and the same file drawn on the world map in place of the image.
//
// The work is the worker's (src/georef/tiler.worker.js, started only when the tiles are first made, from a blob: so
// that it is under the page's policy); the fit, the mesh, the fold-over check and the count of tiles are made here,
// from the pure part (src/engine/georef/warp.js), so that what is refused is refused before anything is drawn. The
// file is written in the tool's own folder of the browser's private storage, and is offered only once every tile
// has been read back from it and found to be the tile that was drawn (src/engine/georef/tiler.js, verifyArchive).
//
// A file is the file of one fit: when the control points or the fit change, the tiles made before are no longer
// offered, and a run in hand is stopped. Nothing made is taken up again after a reload: what was left is removed.
//
// window.__georef.tiles is the panel's state, for the browser checks; window.__georef_maxTiles, a number, LOWERS
// the most tiles a file may have (never raises it), so that the refusal can be checked with a small image.
import * as permissions from '../lib/permissions.js';
import { MAX_TILES, ARCHIVE, SPOOL, forwardMesh, foldOver, zoomChoice, tilePlan, estimate, boundsOf, resolutionAt } from '../engine/georef/warp.js';
import { tilesMetadata } from '../engine/georef/author.js';
import { FOLDER } from '../lib/georef-kept.js';
import { outputNames } from './image.js';
import workerUrl from './tiler.worker.js?worker&url';

/**
 * The panel. `c` is what the tool gives it: $ (its elements by id), W (the words), esc, image(), work(), fitted(),
 * mesh(), fold(), currentFit(), askLicence(after), say(text), saveBlob(blob, name), saved(kind, name), overlay()
 * (draw the world map's overlay again), version, state (window.__georef).
 */
export function tilesPanel(c) {
  const { $, W } = c, T = W.tiles;
  let format = 'png', zoom = null;                 // the zoom chosen, or null: the one nearest the image's own detail
  let run = null;                                  // { worker, of, progress, slow }: the tiles being made
  let result = null;                               // { of, name, size, tiles, minZoom, maxZoom, checked, format, ms }: the file offered
  let view = null;                                 // { header }: the file shown on the world map in place of the image
  let said = null, problem = null, last = 'idle';  // what the status line and the alert say; the last thing that happened
  let counted = null;                              // { of, z, cap, plan }: the count of tiles, kept while nothing changes
  let ended = 0;                                   // how many times "Make the tiles" has come to an end (made, refused, failed, cancelled, withdrawn), for the checks

  const cap = () => { const v = window.__georef_maxTiles; return typeof v === 'number' && v > 0 && v < MAX_TILES ? Math.floor(v) : MAX_TILES; };
  const dir = async (create = false) => (await navigator.storage.getDirectory()).getDirectoryHandle(FOLDER, { create });
  /** Remove what a run wrote, tried a few times: a worker just stopped may hold its files a moment longer. */
  let clearing = Promise.resolve();
  const clear = () => (clearing = clearing.then(sweep, sweep));   // one at a time, and a run starts only after the last
  async function sweep() {
    for (let i = 0; i < 6; i++) {
      let left = false;
      try {
        const d = await dir();
        for (const name of [SPOOL, ARCHIVE]) { try { await d.removeEntry(name); } catch (e) { if (e?.name !== 'NotFoundError') left = true; } }
      } catch { return; }
      if (!left) return;
      await new Promise((r) => setTimeout(r, 150));
    }
  }
  const html = () => `
    <section id="georef-tiles" class="georef-tiles" aria-labelledby="georef-tiles-h">
      <h3 id="georef-tiles-h">${c.esc(T.heading)}</h3>
      <p class="note">${c.esc(T.lede)} <span id="georef-tiles-need">${c.esc(T.needFit)}</span></p>
      <p id="georef-tiles-fold" class="warn" role="alert" hidden></p>
      <fieldset class="georef-tiles-format"><legend>${c.esc(T.format)}</legend>
        <label><input type="radio" name="georef-tiles-format" value="png" checked> ${c.esc(T.png)}</label>
        <label><input type="radio" name="georef-tiles-format" value="webp"> ${c.esc(T.webp)}</label>
      </fieldset>
      <p class="georef-fields"><label for="georef-tiles-zoom">${c.esc(T.zoom)}</label> <select id="georef-tiles-zoom"></select></p>
      <p id="georef-tiles-zoom-note" class="note"></p>
      <p id="georef-tiles-estimate" class="georef-tiles-estimate"></p>
      <p><button type="button" id="georef-tiles-start" class="primary">${c.esc(T.start)}</button> <button type="button" id="georef-tiles-cancel" hidden>${c.esc(T.cancel)}</button></p>
      <p id="georef-tiles-said" class="georef-tiles-said" role="status" aria-live="polite"></p>
      <p id="georef-tiles-slow" class="warn" hidden>${c.esc(T.slow)}</p>
      <p id="georef-tiles-error" class="warn" role="alert" hidden></p>
      <div id="georef-tiles-result" hidden>
        <p id="georef-tiles-done" class="georef-tiles-done"></p>
        <p><button type="button" id="georef-tiles-save" class="primary">${c.esc(T.download)}</button> <button type="button" id="georef-tiles-see" aria-pressed="false">${c.esc(T.see)}</button></p>
        <p id="georef-tiles-showing" class="note" role="status" aria-live="polite"></p>
        <p class="note">${c.esc(T.own)}</p>
        <details><summary>${c.esc(T.howTo)}</summary>
          <p class="note">${c.esc(T.howToWords)}</p>
          <pre id="georef-tiles-code" class="georef-tiles-code"></pre>
          <p class="note">${c.esc(T.howToCredit)}</p>
        </details>
      </div>
    </section>`;

  /** The zooms that may be asked and the count of tiles at the one chosen, for the fit as it is; null with no fit. */
  function choice() {
    const f = c.fitted(), mesh = c.mesh();
    if (!f || !mesh) return null;
    const zc = zoomChoice(mesh);
    if (!zc) return null;
    const z = zc.choices.includes(zoom) ? zoom : zc.nearest, limit = cap();
    if (!counted || counted.of !== f.of || counted.z !== z || counted.cap !== limit) counted = { of: f.of, z, cap: limit, plan: tilePlan(mesh, z, { limit }) };
    return { zc, z, limit, plan: counted.plan, mesh };
  }
  function publish() {
    const ch = choice(), est = ch ? estimate(ch.plan, format, (c.image().about.width * c.image().about.height) / 1e6) : null;
    c.state.tiles = {
      phase: run ? 'running' : result ? 'done' : last, format, zoom: ch?.z ?? null, cap: cap(),
      choice: ch ? { nearest: ch.zc.nearest, max: ch.zc.max, choices: [...ch.zc.choices], natural: ch.zc.natural } : null,
      estimate: est ? { tiles: est.tiles, bytes: est.bytes, seconds: est.seconds, exact: ch.plan.exact } : null, over: !!ch?.plan.over,
      progress: run?.progress ?? null, slow: !!(run?.slow || result?.slow), result: result ? { ...result } : null, viewing: !!view,
      problem: problem ? { ...problem } : null, said, ended,
    };
  }
  function render() {
    if (!c.image()) { publish(); return; }
    const f = c.fitted(), fold = c.fold(), ch = choice(), busy = !!run;
    $('tiles-need').hidden = !!f;
    const foldLine = $('tiles-fold');
    foldLine.hidden = !fold; foldLine.textContent = fold ? W.spline.fold(fold) : '';
    for (const r of document.getElementsByName('georef-tiles-format')) { r.checked = r.value === format; r.disabled = busy; }
    const sel = $('tiles-zoom');
    if (ch) {
      const lat = Math.cos((((boundsOf(ch.mesh)[1] + boundsOf(ch.mesh)[3]) / 2) * Math.PI) / 180);
      const want = ch.zc.choices.map((z) => [String(z), T.zoomOption(z, resolutionAt(z) * lat, z === ch.zc.nearest)]);
      if (sel.options.length !== want.length || want.some(([v, t], i) => sel.options[i].value !== v || sel.options[i].textContent !== t)) sel.replaceChildren(...want.map(([v, t]) => { const o = document.createElement('option'); o.value = v; o.textContent = t; return o; }));
      sel.value = String(ch.z);
      $('tiles-zoom-note').textContent = T.zoomNote(ch.zc.max);
      const est = estimate(ch.plan, format, (c.image().about.width * c.image().about.height) / 1e6), line = $('tiles-estimate');
      line.textContent = ch.plan.over ? T.over({ tiles: ch.plan.total, cap: ch.limit, exact: ch.plan.exact }) : T.estimate({ ...est, z: ch.z, exact: ch.plan.exact });
      line.classList.toggle('warn', !!ch.plan.over);
    } else { sel.replaceChildren(); $('tiles-zoom-note').textContent = ''; $('tiles-estimate').textContent = ''; }
    sel.disabled = busy || !ch;
    $('tiles-start').disabled = busy || !ch || !!fold || !!ch.plan.over;
    $('tiles-cancel').hidden = !busy;
    const p = run?.progress;
    $('tiles-said').textContent = busy ? (!p ? T.progress.start : p.stage === 'draw' || p.stage === 'check' ? T.progress[p.stage](p.done ?? 0, p.total ?? 0) : T.progress[p.stage] || T.progress.start) : said || '';
    $('tiles-slow').hidden = !(run?.slow || (result?.slow && !busy));
    const err = $('tiles-error');
    err.hidden = !problem; err.textContent = problem?.text || '';
    const box = $('tiles-result');
    box.hidden = !result || busy;
    if (result) {
      $('tiles-done').textContent = T.done({ ...result, name: result.saveAs, seconds: result.ms / 1000 });
      $('tiles-code').textContent = T.howToCode(result.saveAs);
      const see = $('tiles-see');
      see.textContent = view ? T.seeImage : T.see; see.setAttribute('aria-pressed', String(!!view));
      see.disabled = !c.canShow();
    }
    publish();
  }

  const stop = () => { if (run) { try { run.worker.terminate(); } catch { /* gone already */ } run = null; } };
  async function unview() {
    if (!view) return;
    view = null;
    try { (await import('./tiles-view.js')).close(); } catch { /* never opened */ }
    c.overlay();
  }
  /** The tiles made before are let go (their file removed): `why` is said, when given. */
  async function drop(why = null) {
    const had = !!result || !!run;
    stop(); result = null;
    await unview();
    if (had) await clear();
    if (why && had) { said = why; last = 'stale'; ended++; }
    render();
  }

  async function start() {
    if (run || !c.image()) return;
    problem = null; said = null;
    // The image's licence is written into the file: asked once for this map, before the first file that carries it.
    if (!c.work().licence) { said = T.licenceFirst; render(); c.askLicence('tiles'); return; }
    const fit = await c.currentFit();
    if (!c.image() || run) return;
    const refuse = (kind, text) => { problem = { kind, text }; last = 'refused'; ended++; render(); };
    if (!fit) { refuse('fitGone', T.problem.fitGone); return; }
    const mesh = forwardMesh(fit), fold = foldOver(mesh);
    if (fold) { refuse('fold', W.spline.fold(c.foldWith(fold))); return; }
    const zc = zoomChoice(mesh);
    if (!zc) { refuse('fitGone', T.problem.fitGone); return; }
    const z = zc.choices.includes(zoom) ? zoom : zc.nearest, limit = cap(), plan = tilePlan(mesh, z, { limit });
    if (plan.over || !plan.exact) { refuse('over', T.over({ tiles: plan.total, cap: limit, exact: plan.exact })); return; }
    // What was made before goes first: its file is the one about to be written again.
    stop(); result = null; await unview(); await clear();
    const image = c.image(), about = image.about, work = c.work(), bounds = boundsOf(mesh), names = outputNames(about.name);
    let metadata;
    try {
      metadata = tilesMetadata(work.points, fit, { image: { name: about.name, sha256: about.sha256 }, licence: work.licence.licence, attribution: work.licence.attribution ?? null, version: c.version, format, minZoom: 0, maxZoom: z, mesh: mesh.n });
    } catch (e) { refuse('fitGone', String(e?.message || e)); return; }
    const centre = [(bounds[0] + bounds[2]) / 2, (bounds[1] + bounds[3]) / 2, Math.max(0, z - Math.min(z, Math.ceil(Math.log2(Math.max(1, Math.sqrt(plan.leaves.size)))) ))];
    let worker;
    try { worker = new Worker(permissions.blobWorkerUrl(workerUrl), { type: 'module' }); } catch (e) { refuse('failed', T.problem.failed(String(e?.message || e))); return; }
    const mine = (run = { worker, of: fit.of, progress: null, slow: false, started: performance.now() });
    last = 'running';
    const failed = async (kind, text) => {
      if (run !== mine) return;
      stop(); await clear();
      problem = { kind, text }; last = 'failed'; said = null; ended++; render();
    };
    worker.onmessage = async ({ data }) => {
      if (run !== mine) return;
      if (data.progress) { mine.progress = data.progress; if (data.progress.slow) mine.slow = true; render(); return; }
      if (data.error) {
        const e = data.error, P = T.problem;
        await failed(e.kind, e.kind === 'verify' ? P.verify(e.badCount || 1) : e.kind === 'failed' ? P.failed(e.message) : P[e.kind] || P.failed(e.message));
        return;
      }
      if (data.done) {
        stop();
        result = { ...data.done, of: mine.of, saveAs: names.tiles };
        last = 'done'; said = null; problem = null; ended++;
        // A fit that changed while the last tiles were checked: they are not this fit's.
        if (c.fitted()?.of !== result.of) { await drop(T.stale); return; }
        render();
        $('tiles-save').focus({ preventScroll: true });
        c.say(T.done({ ...result, name: result.saveAs, seconds: result.ms / 1000 }));
      }
    };
    worker.onerror = (e) => { failed('failed', T.problem.failed(String(e?.message || 'the worker could not start'))); };
    render();
    worker.postMessage({ cmd: 'run', mesh: { n: mesh.n, width: mesh.width, height: mesh.height, sx: mesh.sx, sy: mesh.sy, mx: mesh.mx, my: mesh.my }, z, format, limit,
      file: image.file, stored: c.state.kept === 'kept', size: about.size, folder: FOLDER, name: ARCHIVE, options: { bounds, center: centre, metadata } });
  }
  async function cancel() {
    if (!run) return;
    stop();
    said = T.cancelled; last = 'cancelled'; problem = null; ended++;
    render();
    $('tiles-start').focus({ preventScroll: true });
    await clear();
    publish();
  }
  /** The file as written, from the browser's private storage. */
  const file = async () => (await (await dir()).getFileHandle(ARCHIVE)).getFile();
  async function save() {
    if (!result) return;
    try {
      const f = await file();
      if (f.size !== result.size) throw new Error('the file is not the one that was checked');
      if (await c.saveBlob(new File([f], result.saveAs, { type: 'application/vnd.pmtiles' }), result.saveAs)) await c.saved('tiles', result.saveAs);
    } catch (e) { problem = { kind: 'save', text: T.problem.save(String(e?.message || e)) }; render(); }
  }
  async function see() {
    if (!result) return;
    if (view) { await unview(); $('tiles-showing').textContent = T.showingImage; render(); return; }
    try {
      const v = await import('./tiles-view.js');
      const header = await v.open(await file());
      view = { header };
      c.overlay();
      $('tiles-showing').textContent = T.showingTiles;
    } catch (e) { view = null; problem = { kind: 'failed', text: T.problem.failed(String(e?.message || e)) }; }
    render();
  }
  function listen() {
    $('tiles').addEventListener('change', (e) => {
      if (e.target.name === 'georef-tiles-format' && e.target.checked && (e.target.value === 'png' || e.target.value === 'webp')) { format = e.target.value; render(); }
      else if (e.target.id === 'georef-tiles-zoom') { const z = Number(e.target.value); zoom = Number.isInteger(z) ? z : null; render(); }
    });
    $('tiles-start').onclick = start;
    $('tiles-cancel').onclick = cancel;
    $('tiles-save').onclick = save;
    $('tiles-see').onclick = see;
  }
  return {
    html, listen, render, start,
    /** The fit landed, or could not be made: tiles of another fit are no longer offered, and a run of one is stopped. */
    async fitChanged() {
      const of = c.fitted()?.of ?? null;
      if ((result && result.of !== of) || (run && run.of !== of)) await drop(T.stale); else render();
    },
    /** The image's licence was given again: a file made before carries the old one, and is no longer offered. */
    async licenceChanged() { if (result || run) await drop(T.staleLicence); },
    /** Another image, or none: everything of the last goes, and what a run before this load left is removed. */
    async reset() { stop(); result = null; view = null; said = null; problem = null; last = 'idle'; counted = null; zoom = null; await clear(); },
    /** The tiles shown on the world map in place of the image: { header }, or null. */
    viewing: () => view,
    busy: () => !!run,
  };
}
