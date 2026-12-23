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
// offered, and a run in hand is stopped. Nothing made is taken up again after a reload: what was left is removed
// when the tool next takes an image, and the page says that it was.
//
// Two tabs. Each run's files carry the run's own id (warp.js, runFiles), and the tab that made them holds a lock of
// that id (navigator.locks) for as long as it offers them. So one tab never writes over another's files, and what is
// swept as "left by an earlier visit" is only a file whose lock nobody holds. A map changed or forgotten in another
// tab can still take the folder away: so before the file is saved or shown it is opened again and the checksum of
// its start (header and root directory, taken when it was made) compared; a file that is not there as it was made
// is said to be gone, never offered.
//
// window.__georef.tiles is the panel's state, for the browser checks; window.__georef_maxTiles, a number, LOWERS
// the most tiles a file may have (never raises it), so that the refusal can be checked with a small image.
import * as permissions from '../lib/permissions.js';
import { MAX_TILES, RUN_FILE, LEGACY_FILES, runFiles, headChecksum, foldOver, zoomChoice, tilePlan, estimate, roomNeeded, boundsOf, resolutionAt, beyondWorld } from '../engine/georef/warp.js';
import { tilesMetadata, fitIsOf } from '../engine/georef/author.js';
import { label, whenReleased } from '../lib/press.js';
import { FOLDER } from '../lib/georef-kept.js';
import { outputNames } from './image.js';
import workerUrl from './tiler.worker.js?worker&url';

const lockName = (id) => `plato-tools.georef.tiles.${id}`;
const newId = () => { const b = crypto.getRandomValues(new Uint8Array(8)); let s = ''; for (const v of b) s += v.toString(16).padStart(2, '0'); return s; };
const sha256 = async (bytes) => { let s = ''; for (const b of new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))) s += b.toString(16).padStart(2, '0'); return s; };
/** A file an earlier visit left with no lock to ask is removed only when it is older than this (a day), in milliseconds. */
const OLD = 86400000;

/**
 * The panel. `c` is what the tool gives it: $ (its elements by id), W (the words), esc, image(), work(), fitted(),
 * mesh(), fold(), short() (the mesh's `short` with the control points near it, or null), foldWith(fold, fit),
 * currentFit(), meshOf(fit), askLicence(after), say(text), saveBlob(blob, name), saved(kind, name), overlay() (draw
 * the world map's overlay again), canShow(), version, state (window.__georef).
 */
export function tilesPanel(c) {
  const { $, W } = c, T = W.tiles;
  let format = 'png', zoom = null;                 // the zoom chosen, or null: the one nearest the image's own detail
  let run = null;                                  // { worker, of, progress, slow, files }: the tiles being made
  let result = null;                               // { of, name, size, head, tiles, minZoom, maxZoom, checked, format, ms, files }: the file offered
  let view = null;                                 // { header, api }: the file shown on the world map in place of the image (api: tiles-view.js)
  let viewApi = null;                              // tiles-view.js, once it has been loaded
  let said = null, problem = null, last = 'idle';  // what the status line and the alert say; the last thing that happened
  let counted = null;                              // { of, z, cap, plan }: the count of tiles, kept while nothing changes
  let ended = 0;                                   // how many times "Make the tiles" has come to an end (made, refused, failed, cancelled, withdrawn), for the checks
  let left = false;                                // true while files of this tab's could not be removed (still held by a worker just stopped)

  const cap = () => { const v = window.__georef_maxTiles; return typeof v === 'number' && v > 0 && v < MAX_TILES ? Math.floor(v) : MAX_TILES; };
  const dir = async (create = false) => (await navigator.storage.getDirectory()).getDirectoryHandle(FOLDER, { create });
  /** The files of a run about to start, their lock held by this tab until they are let go: { id, archive, spool, release }. */
  function ownFiles() {
    const id = newId();
    let release = () => {};
    if (navigator.locks?.request) { const held = new Promise((r) => { release = r; }); navigator.locks.request(lockName(id), () => held).catch(() => {}); }
    return { id, ...runFiles(id), release };
  }
  /**
   * Remove a run's files, tried for a second or so (a worker just stopped may hold them a moment longer), and let
   * their lock go. Returns true when something of them is still there: it is then removed at the next opening
   * (sweepOld), and the page says so rather than that nothing was kept.
   */
  let clearing = Promise.resolve(false);
  const clear = (files) => (clearing = clearing.then(() => remove(files), () => remove(files)));   // one at a time, and a run starts only after the last
  async function remove(files) {
    if (!files) return false;
    let still = true;
    for (let i = 0; i < 8 && still; i++) {
      still = false;
      try {
        const d = await dir();
        for (const name of [files.spool, files.archive]) { try { await d.removeEntry(name); } catch (e) { if (e?.name !== 'NotFoundError') still = true; } }
      } catch { still = false; }                             // no folder: nothing of them is there
      if (still) await new Promise((r) => setTimeout(r, 150));
    }
    files.release();
    left = still;
    return still;
  }
  /**
   * Remove what runs before this one left in the folder and nobody offers any more: files of a run whose lock is free
   * (its tab is gone, or let it go), and the files an earlier build wrote. Never the files this tab is using, nor
   * those another open tab holds. Returns how many bytes went.
   */
  async function sweepOld() {
    let d, bytes = 0;
    try { d = await dir(); } catch { return 0; }
    const names = [];
    try { for await (const [name, h] of d.entries()) if (h.kind === 'file') names.push(name); } catch { return 0; }
    const mine = new Set([run?.files, result?.files].filter(Boolean).flatMap((f) => [f.archive, f.spool]).concat(c.others?.() ?? []));
    for (const name of names) {
      const m = RUN_FILE.exec(name), legacy = LEGACY_FILES.includes(name);
      if ((!m && !legacy) || mine.has(name)) continue;
      const go = async (onlyOld = false) => {
        try {
          const f = await (await d.getFileHandle(name)).getFile();
          if (onlyOld && Date.now() - f.lastModified < OLD) return;
          await d.removeEntry(name); bytes += f.size;
        } catch { /* held, or gone already */ }
      };
      if (legacy) await go();
      else if (navigator.locks?.request) { try { await navigator.locks.request(lockName(m[1]), { ifAvailable: true }, async (lock) => { if (lock) await go(); }); } catch { /* not asked */ } }
      else await go(true);
    }
    if (bytes) left = false;
    return bytes;
  }
  const html = () => `
    <section id="georef-tiles" class="georef-tiles" aria-labelledby="georef-tiles-h">
      <h3 id="georef-tiles-h">${c.esc(T.heading)}</h3>
      <p class="note">${c.esc(T.lede)} <span id="georef-tiles-need">${c.esc(T.needFit)}</span></p>
      <p id="georef-tiles-fold" class="warn" role="alert" hidden></p>
      <p id="georef-tiles-omitted" class="warn" hidden></p>
      <p id="georef-tiles-beyond" class="warn" hidden></p>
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
        <p id="georef-tiles-saved" class="georef-out-said" hidden></p>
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
  const megapixels = () => (c.image().about.width * c.image().about.height) / 1e6;
  function publish() {
    const ch = choice(), est = ch ? estimate(ch.plan, format, megapixels()) : null;
    c.state.tiles = {
      phase: run ? 'running' : result ? 'done' : last, format, zoom: ch?.z ?? null, cap: cap(),
      choice: ch ? { nearest: ch.zc.nearest, max: ch.zc.max, choices: [...ch.zc.choices], natural: ch.zc.natural } : null,
      estimate: est ? { tiles: est.tiles, bytes: est.bytes, seconds: est.seconds, exact: ch.plan.exact } : null, over: !!ch?.plan.over,
      progress: run?.progress ?? null, slow: !!(run?.slow || result?.slow), result: result ? { ...result, files: undefined, file: result.files.archive } : null, viewing: !!view,
      problem: problem ? { ...problem } : null, said, ended, left, files: (run || result)?.files ? { archive: (run || result).files.archive, spool: (run || result).files.spool } : null,
    };
  }
  /** What is said of the file made: what it holds, and that control points were left out of the fit it was made from, when any were. */
  const doneWords = () => `${T.done({ ...result, name: result.saveAs, seconds: result.ms / 1000 })}${result.beyond ? ` ${W.beyond.made} ${result.beyond}` : ''}${result.omitted ? ` ${W.spline.omittedMade(result.omitted)}` : ''}`;
  function render() {
    if (!c.image()) { publish(); return; }
    const f = c.fitted(), fold = c.fold(), short = fold ? null : c.short(), ch = choice(), busy = !!run;
    $('tiles-need').hidden = !!f;
    const foldLine = $('tiles-fold');
    foldLine.hidden = !fold && !short; foldLine.textContent = fold ? W.spline.fold(fold) : short ? W.spline.short(short) : '';
    // Control points left out of the fit (omit.js): said before the file is made.
    const left = c.omitted(f), leftLine = $('tiles-omitted');
    leftLine.hidden = !left; leftLine.textContent = left ? W.spline.omittedFile(left) : '';
    // Part of the image past the edge of the world: said before the file is made, and again of the file.
    const past = ch && beyondWorld(ch.mesh), pastLine = $('tiles-beyond');
    pastLine.hidden = !past; pastLine.textContent = past ? `${W.beyond.part(past)} ${W.beyond.cut}` : '';
    for (const r of document.getElementsByName('georef-tiles-format')) { r.checked = r.value === format; r.disabled = busy; }
    const sel = $('tiles-zoom');
    if (ch) {
      const lat = Math.cos((((boundsOf(ch.mesh)[1] + boundsOf(ch.mesh)[3]) / 2) * Math.PI) / 180);
      const want = ch.zc.choices.map((z) => [String(z), T.zoomOption(z, resolutionAt(z) * lat, z === ch.zc.nearest)]);
      if (sel.options.length !== want.length || want.some(([v, t], i) => sel.options[i].value !== v || sel.options[i].textContent !== t)) sel.replaceChildren(...want.map(([v, t]) => { const o = document.createElement('option'); o.value = v; o.textContent = t; return o; }));
      sel.value = String(ch.z);
      $('tiles-zoom-note').textContent = T.zoomNote(ch.zc.max);
      const est = estimate(ch.plan, format, megapixels()), line = $('tiles-estimate');
      line.textContent = ch.plan.over ? T.over({ tiles: ch.plan.total, cap: ch.limit, exact: ch.plan.exact }) : T.estimate({ ...est, z: ch.z, exact: ch.plan.exact });
      line.classList.toggle('warn', !!ch.plan.over);
    } else { sel.replaceChildren(); $('tiles-zoom-note').textContent = ''; $('tiles-estimate').textContent = ''; }
    sel.disabled = busy || !ch;
    $('tiles-start').disabled = busy || !ch || !!fold || !!short || !!ch.plan.over;
    $('tiles-cancel').hidden = !busy;
    const p = run?.progress;
    $('tiles-said').textContent = busy ? (!p ? T.progress.start : p.stage === 'draw' || p.stage === 'check' ? T.progress[p.stage](p.done ?? 0, p.total ?? 0) : T.progress[p.stage] || T.progress.start) : said || '';
    $('tiles-slow').hidden = !(run?.slow || (result?.slow && !busy));
    const err = $('tiles-error');
    err.hidden = !problem; err.textContent = problem?.text || '';
    const box = $('tiles-result');
    box.hidden = !result || busy;
    // "… was made; your browser has it" (the page says it here, by the button, when the file is saved) is of the file offered: it goes with it.
    if (!result || busy) { const was = $('tiles-saved'); was.textContent = ''; was.hidden = true; }
    if (result) {
      $('tiles-done').textContent = doneWords();
      $('tiles-code').textContent = T.howToCode(result.saveAs);
      const see = $('tiles-see');
      label(see, view ? T.seeImage : T.see); see.setAttribute('aria-pressed', String(!!view));
      see.disabled = !c.canShow();
    }
    publish();
  }

  const stop = () => {
    if (!run) return;
    try { run.worker.terminate(); } catch { /* gone already */ }
    try { URL.revokeObjectURL(run.url); } catch { /* let go already */ }
    run = null;
  };
  async function unview() {
    const was = view;
    view = null;
    try { viewApi?.close(); } catch { /* never opened */ }
    if (was) c.overlay();
  }
  /** The tiles made before are let go (their file removed): `why` is said, when given. */
  async function drop(why = null) {
    const files = (run || result)?.files ?? null, had = !!result || !!run;
    stop(); result = null;
    await unview();
    if (files) await clear(files);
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
    // Asked here again, whatever the button showed: a fit that folds, or that cannot be drawn truly, or that makes too many tiles, starts nothing.
    let mesh;
    try { mesh = c.meshOf(fit); } catch (e) { refuse('fitGone', String(e?.message || e)); return; }
    const fold = foldOver(mesh);
    if (fold) { refuse('fold', W.spline.fold(c.foldWith(fold, fit))); return; }
    if (mesh.short) { refuse('mesh', W.spline.short({ ...c.foldWith(mesh.short, fit), cells: mesh.cells })); return; }
    const zc = zoomChoice(mesh);
    if (!zc) { refuse('fitGone', T.problem.fitGone); return; }
    const z = zc.choices.includes(zoom) ? zoom : zc.nearest, limit = cap(), plan = tilePlan(mesh, z, { limit });
    if (plan.over || !plan.exact) { refuse('over', T.over({ tiles: plan.total, cap: limit, exact: plan.exact })); return; }
    // Room: the worst case, twice over (the tiles put away, then the archive made of them; warp.js, WORST_TILE). Asked of the browser first, so that a run that cannot end is not begun.
    let free = null;
    try { const e = await navigator.storage.estimate(); if (Number.isFinite(e?.quota) && Number.isFinite(e?.usage)) free = Math.max(0, e.quota - e.usage); } catch { free = null; }
    if (!c.image() || run) return;
    const need = roomNeeded(plan, format);
    if (free !== null && free < need) { refuse('room', T.problem.room({ need, free })); return; }
    // What was made before goes first.
    const before = result?.files ?? null;
    stop(); result = null; await unview(); await clear(before);
    if (!c.image() || run) return;
    const image = c.image(), about = image.about, work = c.work(), bounds = boundsOf(mesh), names = outputNames(about.name);
    const past = beyondWorld(mesh), beyond = past ? `${W.beyond.part(past)} ${W.beyond.missing}` : null;
    let metadata;
    try {
      metadata = tilesMetadata(work.points, fit, { image: { name: about.name, sha256: about.sha256 }, licence: work.licence.licence, attribution: work.licence.attribution ?? null, version: c.version, format, minZoom: 0, maxZoom: z,
        mesh: mesh.n, meshTriangles: mesh.tris.length / 3, meshWithin: mesh.worst, beyond });
    } catch (e) { refuse('fitGone', String(e?.message || e)); return; }
    const centre = [(bounds[0] + bounds[2]) / 2, (bounds[1] + bounds[3]) / 2, Math.max(0, z - Math.min(z, Math.ceil(Math.log2(Math.max(1, Math.sqrt(plan.leaves.size)))) ))];
    let worker, url;
    try { url = permissions.blobWorkerUrl(workerUrl); worker = new Worker(url, { type: 'module' }); } catch (e) { refuse('failed', T.problem.failed(String(e?.message || e))); return; }
    const files = ownFiles();
    const mine = (run = { worker, url, of: fit.of, progress: null, slow: false, started: performance.now(), files });
    last = 'running';
    const failed = async (kind, text) => {
      if (run !== mine) return;
      stop(); await clear(files);
      problem = { kind, text }; last = 'failed'; said = null; ended++; render();
    };
    worker.onmessage = async ({ data }) => {
      if (run !== mine) return;
      if (data.progress) { mine.progress = data.progress; if (data.progress.slow) mine.slow = true; render(); return; }
      if (data.error) {
        const e = data.error, P = T.problem;
        await failed(e.kind, e.kind === 'verify' ? (e.whole && !e.badCount ? P.verifyWhole : P.verify(e.badCount || 1)) : e.kind === 'failed' ? P.failed(e.message) : P[e.kind] || P.failed(e.message));
        return;
      }
      if (data.done) {
        stop();
        result = { ...data.done, of: mine.of, saveAs: names.tiles, files, omitted: c.omitted(fit), beyond, saved: false };
        last = 'done'; said = null; problem = null; ended++;
        // A fit or points that changed while the last tiles were checked: they are not this fit's.
        const now = c.fitted();
        if (!now || now.of !== result.of || !fitIsOf(now, c.work().points)) { await drop(T.stale); return; }
        render();
        $('tiles-save').focus({ preventScroll: true });
        c.say(doneWords());
      }
    };
    worker.onerror = (e) => { failed('failed', T.problem.failed(String(e?.message || 'the worker could not start'))); };
    worker.onmessageerror = () => { failed('failed', T.problem.failed('the worker’s answer could not be read')); };
    render();
    worker.postMessage({ cmd: 'run', mesh: { n: mesh.n, width: mesh.width, height: mesh.height, sx: mesh.sx, sy: mesh.sy, mx: mesh.mx, my: mesh.my, tris: mesh.tris }, z, format, limit,
      file: image.file, stored: c.state.kept === 'kept', size: about.size, folder: FOLDER, name: files.archive, spool: files.spool, options: { bounds, center: centre, metadata } });
  }
  async function cancel() {
    if (!run) return;
    const { files } = run;
    stop();
    said = T.cancelled; last = 'cancelled'; problem = null;
    render();
    $('tiles-start').focus({ preventScroll: true });
    // "Nothing was kept" is said only when it is so: what could not be removed yet is said to be left, and when it goes.
    const still = await clear(files);
    ended++;
    if (still && last === 'cancelled' && !run) { said = T.cancelledLeft; render(); } else publish();
  }
  /**
   * The file as offered, from the browser's private storage, or null when it is not there as it was made: opened
   * again, its length and the checksum of its start (header and root directory) held to those taken when it was
   * checked. Another tab may have changed or forgotten the map meanwhile.
   */
  async function offered() {
    if (!result) return null;
    try {
      const f = await (await (await dir()).getFileHandle(result.files.archive)).getFile();
      if (f.size !== result.size) return null;
      return (await headChecksum((o, l) => f.slice(o, o + l).arrayBuffer(), f.size, sha256)) === result.head ? f : null;
    } catch { return null; }
  }
  async function save() {
    if (!result) return;
    const f = await offered();
    if (!f) { await drop(T.gone); return; }
    const mine = result;
    try {
      if (await c.saveBlob(new File([f], result.saveAs, { type: 'application/vnd.pmtiles' }), result.saveAs)) { mine.saved = true; publish(); await c.saved('tiles', mine.saveAs); }
    } catch (e) {
      // "It is still here" is said only when it is.
      if (!(await offered())) { await drop(T.gone); return; }
      problem = { kind: 'save', text: T.problem.save(String(e?.message || e)) }; render();
    }
  }
  async function see() {
    if (!result) return;
    if (view) { await unview(); $('tiles-showing').textContent = T.showingImage; render(); return; }
    const f = await offered();
    if (!f) { await drop(T.gone); return; }
    try {
      viewApi ??= await import('./tiles-view.js');
      const header = await viewApi.open(f);
      if (header.tiles !== result.tiles || header.minZoom !== result.minZoom || header.maxZoom !== result.maxZoom) throw new Error('the file is not the one that was checked');
      view = { header, api: viewApi };
      c.overlay();
      $('tiles-showing').textContent = T.showingTiles;
    } catch (e) { view = null; try { viewApi?.close(); } catch { /* not opened */ } problem = { kind: 'failed', text: T.problem.failed(String(e?.message || e)) }; }
    render();
  }
  function listen() {
    $('tiles').addEventListener('change', (e) => {
      if (e.target.name === 'georef-tiles-format' && e.target.checked && (e.target.value === 'png' || e.target.value === 'webp')) { format = e.target.value; render(); }
      else if (e.target.id === 'georef-tiles-zoom') { const z = Number(e.target.value); zoom = Number.isInteger(z) ? z : null; whenReleased(render); }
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
    /**
     * Another image, or none: a run in hand is stopped and everything of the last goes (its files, and the file the
     * world map was reading); then what earlier visits left in the folder is removed, and the page says that it was.
     */
    async reset() {
      const files = (run || result)?.files ?? null;
      stop(); result = null; view = null; said = null; problem = null; last = 'idle'; counted = null; zoom = null;
      try { viewApi?.close(); } catch { /* never opened */ }
      await clear(files);
      const bytes = await sweepOld();
      if (bytes) said = T.leftover(bytes);
    },
    /** The tiles shown on the world map in place of the image: { header, api } (api: tiles-view.js, its add and remove), or null. */
    viewing: () => view,
    /** tiles-view.js when it has been loaded (so that its layer can be taken off the map), else null. */
    viewApi: () => viewApi,
    busy: () => !!run,
    /** What leaving the page now would lose: 'making', 'made' (a file not saved yet), or null. */
    unsaved: () => (run ? 'making' : result && !result.saved ? 'made' : null),
  };
}
