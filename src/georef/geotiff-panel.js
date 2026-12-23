// The map-image tool's "Make a GeoTIFF" panel (slice B of docs/plans/georeference-a-map.md, 14.10): a GeoTIFF written out again from
// the picture's pixels, tiled and Deflate-compressed, in one of two kinds: the image as it is (its own pixels, placed by the fit's
// affine: a straight fit only; for a PNG, a WebP or a JPEG that cannot be wrapped) or the image drawn north up where the fit puts
// it at one zoom, see-through outside the map (any fit: the way to take a thin plate spline into a GIS).
//
// It works as the web map tiles panel does (src/georef/tiles-panel.js), and for the same reasons: the work is the worker's
// (src/georef/geotiff.worker.js, started only when a file is first made, from a blob:); the fit, the mesh, the fold-over check, the
// count of tiles and the 4 GiB bound are asked here, from the pure part, BEFORE anything is drawn; the file is written in the
// tool's own folder of the browser's private storage, under a name of its own run (warp.js, geotiffFile), whose Web Lock this tab
// holds for as long as it offers the file, and is offered only once it has been opened again and read back (tiff-tiles.js,
// verifyTiff). A file is the file of one fit and one licence: a change of either withdraws it and stops a run in hand.
//
// window.__georef.geotiff is the panel's state, for the browser checks; window.__georef_maxTiles LOWERS the most tiles (as for the
// web map tiles), so that the refusals can be checked with a small image.
import * as permissions from '../lib/permissions.js';
import { MAX_TILES, MEASURED_TIFF, foldOver, zoomChoice, tilePlan, boundsOf, resolutionAt, geotiffFile, beyondWorld } from '../engine/georef/warp.js';
import { MAX_TIFF_BYTES, tiffBudget, warpedBudget, largestFittingZoom } from '../engine/georef/tiff-tiles.js';
import { tiffDescription } from '../engine/georef/geotiff.js';
import { fitIsOf } from '../engine/georef/author.js';
import { whenReleased } from '../lib/press.js';
import { FOLDER } from '../lib/georef-kept.js';
import { outputNames } from './image.js';
import workerUrl from './geotiff.worker.js?worker&url';

const lockName = (id) => `plato-tools.georef.tiles.${id}`;      // the same locks as the web map tiles': one sweep serves both (tiles-panel.js, sweepOld)
const newId = () => { const b = crypto.getRandomValues(new Uint8Array(8)); let s = ''; for (const v of b) s += v.toString(16).padStart(2, '0'); return s; };
const sha256 = async (bytes) => { let s = ''; for (const b of new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))) s += b.toString(16).padStart(2, '0'); return s; };
const gib = (n) => (n / 2 ** 30).toFixed(2);
/** What the budget allows the description of the file: a licence and a credit of 300 characters each, at up to three bytes a character, and the prose round them. */
const TEXT_BYTES = 2900;

/**
 * `c` is what the tool gives it, as for the tiles panel: $, W, esc, image(), work(), fitted(), mesh(), fold(), short(), foldWith,
 * currentFit(), meshOf(fit), askLicence(after), say(text), saveBlob(blob, name), saved(kind, name), version, state.
 */
export function geotiffPanel(c) {
  const { $, W } = c, G = W.geotiff;
  let kind = 'flat', zoom = null;                    // what is asked: 'flat' | 'warped', and the zoom (null: the one nearest the image's own detail)
  let run = null;                                    // { worker, url, of, kind, progress, slow, files }
  let result = null;                                 // { of, kind, name, size, ..., saveAs, files }: the file offered
  let said = null, problem = null, last = 'idle', ended = 0, left = false;
  let counted = null;                                // { of, kind, z, cap, value }: the plan, kept while nothing changes

  const cap = () => { const v = window.__georef_maxTiles; return typeof v === 'number' && v > 0 && v < MAX_TILES ? Math.floor(v) : MAX_TILES; };
  const dir = async (create = false) => (await navigator.storage.getDirectory()).getDirectoryHandle(FOLDER, { create });
  function ownFiles() {
    const id = newId();
    let release = () => {};
    if (navigator.locks?.request) { const held = new Promise((r) => { release = r; }); navigator.locks.request(lockName(id), () => held).catch(() => {}); }
    return { id, tif: geotiffFile(id), release };
  }
  let clearing = Promise.resolve(false);
  const clear = (files) => (clearing = clearing.then(() => remove(files), () => remove(files)));
  async function remove(files) {
    if (!files) return false;
    let still = true;
    for (let i = 0; i < 8 && still; i++) {
      still = false;
      try { const d = await dir(); try { await d.removeEntry(files.tif); } catch (e) { if (e?.name !== 'NotFoundError') still = true; } } catch { still = false; }
      if (still) await new Promise((r) => setTimeout(r, 150));
    }
    files.release();
    left = still;
    return still;
  }

  const html = () => `
    <section id="georef-gt" class="georef-tiles georef-gt" aria-labelledby="georef-gt-h">
      <h3 id="georef-gt-h">${c.esc(G.heading)}</h3>
      <p class="note">${c.esc(G.lede)} <span id="georef-gt-need">${c.esc(G.needFit)}</span></p>
      <p id="georef-gt-fold" class="warn" role="alert" hidden></p>
      <p id="georef-gt-omitted" class="warn" hidden></p>
      <p id="georef-gt-beyond" class="warn" hidden></p>
      <fieldset class="georef-tiles-format"><legend>${c.esc(G.kind)}</legend>
        <label><input type="radio" name="georef-gt-kind" value="flat" checked> ${c.esc(G.flat)}</label>
        <label><input type="radio" name="georef-gt-kind" value="warped"> ${c.esc(G.warped)}</label>
      </fieldset>
      <p id="georef-gt-kind-note" class="note"></p>
      <div id="georef-gt-zoombox">
        <p class="georef-fields"><label for="georef-gt-zoom">${c.esc(G.zoom)}</label> <select id="georef-gt-zoom"></select></p>
        <p id="georef-gt-zoom-note" class="note"></p>
      </div>
      <p id="georef-gt-estimate" class="georef-tiles-estimate"></p>
      <p><button type="button" id="georef-gt-start" class="primary">${c.esc(G.start)}</button> <button type="button" id="georef-gt-cancel" hidden>${c.esc(G.cancel)}</button></p>
      <p id="georef-gt-said" class="georef-tiles-said" role="status" aria-live="polite"></p>
      <p id="georef-gt-slow" class="warn" hidden>${c.esc(G.slow)}</p>
      <p id="georef-gt-error" class="warn" role="alert" hidden></p>
      <div id="georef-gt-result" hidden>
        <p id="georef-gt-done" class="georef-tiles-done"></p>
        <p id="georef-gt-where" class="note"></p>
        <p><button type="button" id="georef-gt-save" class="primary">${c.esc(G.download)}</button></p>
        <p id="georef-gt-saved" class="georef-out-said" hidden></p>
        <p class="note">${c.esc(G.own)}</p>
      </div>
    </section>`;

  const straight = () => !!c.fitted()?.affine;
  const effective = () => (kind === 'flat' && !straight() ? 'warped' : kind);
  const sizeOf = () => ({ w: c.image().about.width, h: c.image().about.height });
  const samplesOf = () => (c.image().about.type === 'image/jpeg' ? 3 : 4);       // the worst case: a picture that is not a JPEG may have see-through

  /**
   * What the page can say before anything is made, for the fit as it is, and that the start asks again: { kind, z?, zc?, mesh?, plan?, grid?,
   * estimate: { bytes, seconds, tiles, ... }, refuse: text | null }.
   */
  function choice() {
    const f = c.fitted();
    if (!f || !c.image()) return null;
    const k = effective(), limit = cap();
    if (k === 'flat') {
      const { w, h } = sizeOf(), n = Math.ceil(w / 256) * Math.ceil(h / 256), mp = (w * h) / 1e6;
      const worst = tiffBudget({ gridTiles: n, samples: samplesOf(), textBytes: TEXT_BYTES });
      return { kind: k, estimate: { kind: k, width: w, height: h, bytes: Math.round(mp * MEASURED_TIFF.flat.bytes), seconds: (mp * MEASURED_TIFF.flat.ms) / 1000, tiles: n, exact: true },
        refuse: worst > MAX_TIFF_BYTES ? G.flatTooBig({ gib: gib(worst) }) : null, need: worst };
    }
    const mesh = c.mesh();
    if (!mesh) return null;
    const zc = zoomChoice(mesh);
    if (!zc) return null;
    const z = zc.choices.includes(zoom) ? zoom : zc.nearest;
    if (!counted || counted.of !== f.of || counted.kind !== k || counted.z !== z || counted.cap !== limit) {
      const plan = tilePlan(mesh, z, { limit });
      let refuse = null, grid = null, bytes = 0;
      if (!plan.exact) refuse = G.over({ tiles: plan.total, cap: limit });
      else if (plan.leaves.size > limit) refuse = G.over({ tiles: plan.leaves.size, cap: limit });
      else {
        const b = warpedBudget(plan, 4, limit, TEXT_BYTES);
        grid = b.grid; bytes = b.bytes;
        if (b.tooMany) refuse = G.over({ tiles: plan.leaves.size, cap: limit });
        else if (b.tooWide) refuse = G.tooWide({ nx: grid.nx, ny: grid.ny, tiles: plan.leaves.size, cap: limit });
        else if (b.bytes > MAX_TIFF_BYTES) refuse = G.tooBig({ what: 'This GeoTIFF', gib: gib(b.bytes), zoom: largestFittingZoom(mesh, z - 1, 4, limit, zc.min) });
      }
      counted = { of: f.of, kind: k, z, cap: limit, value: { plan, grid, bytes, refuse } };
    }
    const { plan, grid, refuse, bytes: need } = counted.value, tiles = plan.exact ? plan.leaves.size : plan.total;
    return { kind: k, z, zc, mesh, plan, grid, refuse, need,
      estimate: { kind: k, tiles, exact: plan.exact, bytes: tiles * MEASURED_TIFF.warped.bytes, seconds: (tiles * MEASURED_TIFF.warped.ms) / 1000 + (c.image().about.width * c.image().about.height / 1e6) * 0.015, width: grid?.width, height: grid?.height } };
  }
  function publish() {
    const ch = choice();
    c.state.geotiff = {
      phase: run ? 'running' : result ? 'done' : last, kind, effective: ch?.kind ?? effective(), zoom: ch?.z ?? null, cap: cap(),
      choice: ch?.zc ? { nearest: ch.zc.nearest, max: ch.zc.max, choices: [...ch.zc.choices] } : null,
      estimate: ch ? { ...ch.estimate } : null, refusal: ch?.refuse ?? null,
      progress: run?.progress ?? null, slow: !!(run?.slow || result?.slow), result: result ? { ...result, files: undefined, file: result.files.tif } : null,
      problem: problem ? { ...problem } : null, said, ended, left, files: (run || result)?.files ? { tif: (run || result).files.tif } : null,
    };
  }
  /** What is said of the file made: what it holds, and that control points were left out of the fit it was made from, when any were. */
  const doneWords = () => `${G.done({ ...result, name: result.saveAs, seconds: result.ms / 1000 })}${result.beyond ? ` ${W.beyond.made} ${result.beyond}` : ''}${result.omitted ? ` ${W.spline.omittedMade(result.omitted)}` : ''}`;
  function render() {
    if (!c.image()) { publish(); return; }
    const f = c.fitted(), fold = c.fold(), short = fold ? null : c.short(), busy = !!run, ch = choice(), k = ch?.kind ?? effective();
    $('gt-need').hidden = !!f;
    const foldLine = $('gt-fold'), blocks = k === 'warped' && (fold || short);
    foldLine.hidden = !blocks; foldLine.textContent = blocks ? (fold ? W.spline.fold(fold) : W.spline.short(short)) : '';
    // Control points left out of the fit (omit.js): said before the file is made.
    const left = c.omitted(f), leftLine = $('gt-omitted');
    leftLine.hidden = !left; leftLine.textContent = left ? W.spline.omittedFile(left) : '';
    // Part of the image past the edge of the world: a north-up raster cannot hold it; the image as it is keeps it, placed past the edge.
    const past = f && c.mesh() ? beyondWorld(c.mesh()) : null, pastLine = $('gt-beyond');
    pastLine.hidden = !past; pastLine.textContent = past ? `${W.beyond.part(past)} ${k === 'warped' ? W.beyond.cut : W.beyond.placed}` : '';
    for (const r of document.getElementsByName('georef-gt-kind')) { r.checked = r.value === k; r.disabled = busy || (r.value === 'flat' && !!f && !straight()); }
    $('gt-kind-note').textContent = k === 'flat' ? G.flatNote : f && !straight() ? `${G.flatBent} ${G.warpedNote}` : G.warpedNote;
    $('gt-zoombox').hidden = k !== 'warped';
    const sel = $('gt-zoom');
    if (ch?.zc) {
      const lat = Math.cos((((boundsOf(ch.mesh)[1] + boundsOf(ch.mesh)[3]) / 2) * Math.PI) / 180);
      const want = ch.zc.choices.map((z) => [String(z), W.tiles.zoomOption(z, resolutionAt(z) * lat, z === ch.zc.nearest)]);
      if (sel.options.length !== want.length || want.some(([v, t], i) => sel.options[i].value !== v || sel.options[i].textContent !== t)) sel.replaceChildren(...want.map(([v, t]) => { const o = document.createElement('option'); o.value = v; o.textContent = t; return o; }));
      sel.value = String(ch.z);
      $('gt-zoom-note').textContent = G.zoomNote;
    } else { sel.replaceChildren(); $('gt-zoom-note').textContent = ''; }
    sel.disabled = busy || !ch?.zc;
    const est = $('gt-estimate');
    est.textContent = ch ? (ch.refuse || G.estimate(ch.estimate)) : ''; est.classList.toggle('warn', !!ch?.refuse);
    $('gt-start').disabled = busy || !ch || !!ch.refuse || (k === 'warped' && !!(fold || short));
    $('gt-cancel').hidden = !busy;
    const p = run?.progress;
    $('gt-said').textContent = busy ? (!p ? G.progress.start : typeof G.progress[p.stage] === 'function' ? G.progress[p.stage](p.done ?? 0, p.total ?? 0) : G.progress[p.stage] || G.progress.start) : said || '';
    $('gt-slow').hidden = !(run?.slow || (result?.slow && !busy));
    const err = $('gt-error');
    err.hidden = !problem; err.textContent = problem?.text || '';
    const box = $('gt-result');
    box.hidden = !result || busy;
    // "… was made; your browser has it" (the page says it here, by the button, when the file is saved) is of the file offered: it goes with it.
    if (!result || busy) { const was = $('gt-saved'); was.textContent = ''; was.hidden = true; }
    if (result) { $('gt-done').textContent = doneWords(); $('gt-where').textContent = G.where(result); }
    publish();
  }

  /** The files of this panel in use, so that the tiles panel's sweep of earlier visits never takes one when it cannot ask the lock. */
  const mineNames = () => [run?.files, result?.files].filter(Boolean).map((f) => f.tif);

  const stop = () => {
    if (!run) return;
    try { run.worker.terminate(); } catch { /* gone already */ }
    try { URL.revokeObjectURL(run.url); } catch { /* let go already */ }
    run = null;
  };
  async function drop(why = null) {
    const files = (run || result)?.files ?? null, had = !!result || !!run;
    stop(); result = null;
    if (files) await clear(files);
    if (why && had) { said = why; last = 'stale'; ended++; }
    render();
  }

  async function start() {
    if (run || !c.image()) return;
    problem = null; said = null;
    if (!c.work().licence) { said = G.licenceFirst; render(); c.askLicence('geotiff-tiled'); return; }
    const fit = await c.currentFit();
    if (!c.image() || run) return;
    const refuse = (kindOf, text) => { problem = { kind: kindOf, text }; last = 'refused'; ended++; render(); };
    if (!fit) { refuse('fitGone', G.problem.fitGone); return; }
    const k = kind === 'flat' && !fit.affine ? 'warped' : kind;
    let mesh = null, z = null, flat = null;
    if (k === 'warped') {
      // Asked here again, whatever the button showed: a fold, a mesh that falls short, too many tiles, or 4 GiB, starts nothing.
      try { mesh = c.meshOf(fit); } catch (e) { refuse('fitGone', String(e?.message || e)); return; }
      const fold = foldOver(mesh);
      if (fold) { refuse('fold', W.spline.fold(c.foldWith(fold, fit))); return; }
      if (mesh.short) { refuse('mesh', W.spline.short({ ...c.foldWith(mesh.short, fit), cells: mesh.cells })); return; }
      const zc = zoomChoice(mesh);
      if (!zc) { refuse('fitGone', G.problem.fitGone); return; }
      z = zc.choices.includes(zoom) ? zoom : zc.nearest;
    } else flat = { affine: fit.affine, opaque: c.image().about.type === 'image/jpeg', width: c.image().about.width, height: c.image().about.height };
    // The same question the page asked, again, now (from the fit of these points, not the last drawn).
    counted = null;
    const ch = choice();
    if (!ch) { refuse('fitGone', G.problem.fitGone); return; }
    if (ch.refuse) { refuse('over', ch.refuse); return; }
    let free = null;
    try { const e = await navigator.storage.estimate(); if (Number.isFinite(e?.quota) && Number.isFinite(e?.usage)) free = Math.max(0, e.quota - e.usage); } catch { free = null; }
    if (!c.image() || run) return;
    if (free !== null && free < ch.need) { refuse('room', G.problem.room({ need: ch.need, free })); return; }
    const before = result?.files ?? null;
    stop(); result = null; await clear(before);
    if (!c.image() || run) return;
    const image = c.image(), about = image.about, work = c.work(), names = outputNames(about.name);
    // Not the wrapped JPEG's name (-georeferenced.tif): a different file, and the page tells the two apart.
    const saveAs = names.geotiff.replace(/-georeferenced\.tif$/, k === 'flat' ? '-rewritten.tif' : '-north-up.tif');
    const past = mesh ? beyondWorld(mesh) : null, beyond = past ? `${W.beyond.part(past)} ${W.beyond.missing}` : null;
    const description = tiffDescription(k, { fit, licence: work.licence.licence, attribution: work.licence.attribution ?? null, version: c.version, z, beyond });
    let worker, url;
    try { url = permissions.blobWorkerUrl(workerUrl); worker = new Worker(url, { type: 'module' }); } catch (e) { refuse('failed', G.problem.failed(String(e?.message || e))); return; }
    const files = ownFiles();
    const mine = (run = { worker, url, of: fit.of, kind: k, progress: null, slow: false, files });
    last = 'running';
    const failed = async (kindOf, text) => {
      if (run !== mine) return;
      stop(); await clear(files);
      problem = { kind: kindOf, text }; last = 'failed'; said = null; ended++; render();
    };
    worker.onmessage = async ({ data }) => {
      if (run !== mine) return;
      if (data.progress) { mine.progress = { ...mine.progress, ...data.progress }; if (data.progress.slow) mine.slow = true; render(); return; }
      if (data.error) {
        const e = data.error, P = G.problem;
        await failed(e.kind, e.kind === 'verify' ? P.verify(e.badCount || 1) : e.kind === 'too-big' ? e.message : e.kind === 'failed' ? P.failed(e.message) : typeof P[e.kind] === 'string' ? P[e.kind] : P.failed(e.message));
        return;
      }
      if (data.done) {
        stop();
        result = { ...data.done, of: mine.of, z, saveAs, files, slow: mine.slow, omitted: c.omitted(fit), beyond, saved: false };
        last = 'done'; said = null; problem = null; ended++;
        // A fit or points that changed while the file was checked: it is not this fit's.
        const now = c.fitted();
        if (!now || now.of !== result.of || !fitIsOf(now, c.work().points)) { await drop(G.stale); return; }
        render();
        $('gt-save').focus({ preventScroll: true });
        c.say(doneWords());
      }
    };
    worker.onerror = (e) => { failed('failed', G.problem.failed(String(e?.message || 'the worker could not start'))); };
    worker.onmessageerror = () => { failed('failed', G.problem.failed('the worker’s answer could not be read')); };
    render();
    worker.postMessage({ cmd: 'run', kind: k, file: image.file, stored: c.state.kept === 'kept', size: about.size, folder: FOLDER, name: files.tif, description, limit: cap(), flat,
      warped: k === 'warped' ? { mesh: { n: mesh.n, width: mesh.width, height: mesh.height, sx: mesh.sx, sy: mesh.sy, mx: mesh.mx, my: mesh.my, tris: mesh.tris }, z } : null });
  }
  async function cancel() {
    if (!run) return;
    const { files } = run;
    stop();
    said = G.cancelled; last = 'cancelled'; problem = null;
    render();
    $('gt-start').focus({ preventScroll: true });
    const still = await clear(files);
    ended++;
    if (still && last === 'cancelled' && !run) { said = G.cancelledLeft; render(); } else publish();
  }
  /** The file as offered, or null when it is not there as it was made: opened again, its length and the checksum of its header and directory held to those of the check. */
  async function offered() {
    if (!result) return null;
    try {
      const f = await (await (await dir()).getFileHandle(result.files.tif)).getFile();
      if (f.size !== result.size) return null;
      const head = new Uint8Array(await f.slice(0, 8).arrayBuffer()), tail = new Uint8Array(await f.slice(result.ifdAt, f.size).arrayBuffer()), both = new Uint8Array(head.length + tail.length);
      both.set(head); both.set(tail, head.length);
      return (await sha256(both)) === result.check ? f : null;
    } catch { return null; }
  }
  async function save() {
    if (!result) return;
    const f = await offered();
    if (!f) { await drop(G.gone); return; }
    const mine = result;
    try {
      if (await c.saveBlob(new File([f], result.saveAs, { type: 'image/tiff' }), result.saveAs)) { mine.saved = true; publish(); await c.saved(mine.kind === 'flat' ? 'geotiff-rewritten' : 'geotiff-northup', mine.saveAs); }
    } catch (e) {
      if (!(await offered())) { await drop(G.gone); return; }
      problem = { kind: 'save', text: G.problem.save(String(e?.message || e)) }; render();
    }
  }
  function listen() {
    $('gt').addEventListener('change', (e) => {
      if (e.target.name === 'georef-gt-kind' && e.target.checked && (e.target.value === 'flat' || e.target.value === 'warped')) { kind = e.target.value; render(); }
      else if (e.target.id === 'georef-gt-zoom') { const z = Number(e.target.value); zoom = Number.isInteger(z) ? z : null; whenReleased(render); }
    });
    $('gt-start').onclick = start;
    $('gt-cancel').onclick = cancel;
    $('gt-save').onclick = save;
  }
  return {
    html, listen, render, start, mineNames,
    async fitChanged() {
      const of = c.fitted()?.of ?? null;
      if ((result && result.of !== of) || (run && run.of !== of)) await drop(G.stale); else render();
    },
    async licenceChanged() { if (result || run) await drop(G.staleLicence); },
    /** Another image, or none: a run in hand is stopped and its file goes (the earlier visits' files are swept by the tiles panel). */
    async reset() {
      const files = (run || result)?.files ?? null;
      stop(); result = null; said = null; problem = null; last = 'idle'; counted = null; zoom = null;
      await clear(files);
    },
    busy: () => !!run,
    /** What leaving the page now would lose: 'making', 'made' (a file not saved yet), or null. */
    unsaved: () => (run ? 'making' : result && !result.saved ? 'made' : null),
  };
}
