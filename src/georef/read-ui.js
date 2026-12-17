// "Read the name from the image" (the plan's section 15): the user clicks a point, draws an adjustable box round its name on the map
// image, confirms, and only that box is read, in the page, by a small model (read.worker.js). The reading goes into the name field, where
// it is the user's to correct; it is never put over words the user has typed, and the search for the name stays a separate step (Enter).
//
// The box is the user's: a rectangle on the image (in its pixels), moved by dragging it or with the arrow keys, sized by its corners or by
// Shift and the arrow keys. More than one box may be drawn, one for each line of a name; each is read as a line, and the lines are joined.
// The cut is taken from the file itself (as stored: its pixels, not the smaller copy shown), or from the copy shown when the file cannot be
// cut (a TIFF, or a picture its note turns).
import { READING_MODEL, readTensors, load } from './read.js';
import { cutOf, drawSize, tensorOf, joinLines, READ_MAX_LINES } from '../engine/georef/read-box.js';

export function readPanel({ $, W, esc, state, image, view, toView, toImage, scales, naming, pending, nameInputs, fillName, say, publish, imageShown }) {
  const R = W.boxRead;
  const s = state.read = { mode: 'off', boxes: [], current: 0, said: '', reading: null, offered: null, problem: null, cut: null };
  let at = null;          // the point the boxes were opened for (its pixel, as text): another point, or none, puts them away
  let seq = 0;            // the latest reading wanted; an older one that comes back is let go
  let owner = null;       // the point (its pixel as text) the message and the offer shown belong to
  const layer = () => $('read-boxes');
  const html = () => `
    <div id="georef-read" class="georef-read">
      <p><button type="button" id="georef-read-open">${esc(R.open)}</button></p>
      <p id="georef-read-hint" class="note">${esc(R.hint)}</p>
      <div id="georef-read-bar" hidden>
        <p class="note">${esc(R.help)}</p>
        <p><button type="button" id="georef-read-go" class="primary"></button> <button type="button" id="georef-read-add">${esc(R.add)}</button> <button type="button" id="georef-read-drop">${esc(R.drop)}</button> <button type="button" id="georef-read-cancel" class="link">${esc(R.cancel)}</button></p>
      </div>
      <p id="georef-read-said" class="georef-read-said" role="status" aria-live="polite"></p>
      <p><button type="button" id="georef-read-use" hidden>${esc(R.use)}</button></p>
    </div>`;

  /** What the box is on the screen: its place in the image view, from the image's own pixels. */
  const screenOf = (b) => {
    const { kx, ky } = scales(), v = view(), [x0, y0] = toView(v, b.x / kx, b.y / ky), [x1, y1] = toView(v, (b.x + b.w) / kx, (b.y + b.h) / ky);
    return { left: x0, top: y0, width: x1 - x0, height: y1 - y0 };
  };
  /** A box given as it is on the screen, kept on the image: the smallest it may be is a few pixels of the screen. */
  const fromScreen = (r) => {
    const { kx, ky } = scales(), v = view(), img = image(), [x0, y0] = toImage(v, r.left, r.top), [x1, y1] = toImage(v, r.left + r.width, r.top + r.height);
    const w = Math.max(6 / v.s * kx, (x1 - x0) * kx), h = Math.max(6 / v.s * ky, (y1 - y0) * ky);
    const x = Math.min(Math.max(0, x0 * kx), img.about.width - w), y = Math.min(Math.max(0, y0 * ky), img.about.height - h);
    return { x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10, w: Math.round(w * 10) / 10, h: Math.round(h * 10) / 10 };
  };
  const say2 = (text, warn = false) => { const e = $('read-said'); e.textContent = text || ''; e.classList.toggle('warn', !!text && warn); e.classList.toggle('note', !!text && !warn); s.said = text || ''; };

  function draw() {
    const on = s.mode !== 'off' && !!image();
    layer().hidden = !on;
    if (!on) { layer().replaceChildren(); return; }
    // The elements are kept while they are dragged (a box made again would lose the focus and the pointer); only their number and places change.
    const L = layer();
    while (L.children.length > s.boxes.length) L.lastElementChild.remove();
    while (L.children.length < s.boxes.length) {
      const el = document.createElement('div'); el.className = 'georef-readbox'; el.tabIndex = 0; el.setAttribute('role', 'group');
      for (const corner of ['nw', 'ne', 'sw', 'se']) { const h = document.createElement('span'); h.className = `georef-readgrip ${corner}`; h.dataset.grip = corner; el.append(h); }
      L.append(el);
    }
    s.boxes.forEach((b, i) => {
      const r = screenOf(b), el = L.children[i];
      el.classList.toggle('current', i === s.current); el.dataset.line = String(i + 1);
      el.setAttribute('aria-label', R.box(i + 1, s.boxes.length));
      Object.assign(el.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });
    });
  }
  function bar() {
    const b = s.mode !== 'off';
    $('read-bar').hidden = !b;
    $('read-go').textContent = R.go(s.boxes.length); $('read-go').disabled = s.mode === 'reading';
    $('read-add').disabled = s.mode === 'reading' || s.boxes.length >= READ_MAX_LINES; $('read-drop').disabled = s.mode === 'reading' || s.boxes.length < 2;
  }
  /** Shown when there is a point to name, the name form is open, and the image is in sight. A box, a message or an offer belongs to the point it was made for: when the point, the form or the image goes, they go. */
  function update() {
    const key = image() && pending().pixel ? pending().pixel.join(',') : null, form = !!naming().open;
    if (s.mode !== 'off' && (!form || !image() || key !== at)) close();
    if (owner !== null && (owner !== key || !form)) { owner = null; s.offered = null; s.reading = null; $('read-use').hidden = true; say2(''); }
    const can = form && !!key && imageShown();
    $('read').hidden = !can && s.mode === 'off' && !s.said && !s.offered;
    $('read-open').hidden = s.mode !== 'off'; $('read-open').disabled = !can;
    $('read-hint').hidden = s.mode !== 'off' || !can;
    draw(); bar();
    state.read = Object.assign(s, { boxes: s.boxes.map((b) => ({ ...b })) });
  }
  function close() {
    s.mode = 'off'; s.boxes = []; s.current = 0; at = null; seq++;
    layer().replaceChildren(); layer().hidden = true; bar();
  }
  /** Everything put away: the image is gone or another has come. */
  function reset() { close(); owner = null; s.offered = null; s.reading = null; s.problem = null; $('read-use').hidden = true; say2(''); update(); }
  function open() {
    const img = image(), p = pending().pixel;
    if (!img || !p) return;
    const { kx, ky } = scales(), v = view();
    // A box a hundred and forty by thirty pixels of the screen, with the click in its middle, on the image.
    const w = 140 / v.s * kx, h = 30 / v.s * ky;
    s.boxes = [{ x: Math.max(0, Math.min(img.about.width - w, p[0] - w / 2)), y: Math.max(0, Math.min(img.about.height - h, p[1] - h / 2)), w, h }].map((b) => ({ x: Math.round(b.x * 10) / 10, y: Math.round(b.y * 10) / 10, w: Math.round(b.w * 10) / 10, h: Math.round(b.h * 10) / 10 }));
    s.current = 0; s.mode = 'drawing'; s.problem = null; at = p.join(','); owner = at;
    $('read-use').hidden = true; s.offered = null; say2('');
    update(); publish();
    layer().querySelector('.georef-readbox')?.focus({ preventScroll: true });
  }
  function cancel(quiet = false) { if (s.mode === 'off') return false; close(); if (!quiet) say2(R.cancelled); update(); publish(); $('read-open').focus?.({ preventScroll: true }); return true; }
  function addLine() {
    if (s.boxes.length >= READ_MAX_LINES) return;
    const img = image(), last = s.boxes[s.boxes.length - 1];
    const next = { ...last, y: Math.min(img.about.height - last.h, last.y + last.h * 1.2) };
    s.boxes.push(next); s.current = s.boxes.length - 1; update(); publish(); layer().children[s.current]?.focus({ preventScroll: true });
  }
  function dropLine() {
    if (s.boxes.length < 2) return;
    s.boxes.splice(s.current, 1); s.current = Math.min(s.current, s.boxes.length - 1); update(); publish(); layer().children[s.current]?.focus({ preventScroll: true });
  }

  /** The picture of a cut for the model: from the file itself when it can be cut as stored, else from the copy shown. */
  async function pixelsOf(cut) {
    const img = image(), { width, height } = drawSize(cut.w, cut.h);
    let src = null, sx = 0, sy = 0, sw = cut.w, sh = cut.h;
    if (!img.orientation && img.about.type !== 'image/tiff') {
      try { src = await createImageBitmap(img.file, cut.x, cut.y, cut.w, cut.h, { imageOrientation: 'none', colorSpaceConversion: 'none' }); } catch { src = null; }
    }
    if (!src) {
      const el = $('img'), f = el.naturalWidth / img.about.width;
      src = el; sx = cut.x * f; sy = cut.y * f; sw = cut.w * f; sh = cut.h * f;
    }
    const c = typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(width, height) : Object.assign(document.createElement('canvas'), { width, height });
    const g = c.getContext('2d', { willReadFrequently: true });
    g.fillStyle = '#fff'; g.fillRect(0, 0, width, height); g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
    g.drawImage(src, sx, sy, sw, sh, 0, 0, width, height);
    if (src.close) src.close();
    return tensorOf(g.getImageData(0, 0, width, height).data, width);
  }
  async function go() {
    if (s.mode !== 'drawing') return;
    const my = ++seq, img = image(), mine = at;
    const cuts = s.boxes.map((b) => cutOf(b, img.about.width, img.about.height));
    s.cut = cuts.map((c) => (c ? { ...c } : null));
    s.mode = 'reading'; s.problem = null; bar(); say2(R.loading); publish();
    try {
      await load(({ phase }) => { if (my === seq) say2(phase === 'starting' ? R.starting : R.loading); });
      if (my !== seq) return;
      say2(R.reading);
      const tensors = [];
      for (const c of cuts) { if (c) tensors.push(await pixelsOf(c)); }
      if (my !== seq) return;
      const text = tensors.length ? joinLines(await readTensors(tensors)) : '';
      if (my !== seq || !image() || !naming().open || !pending().pixel || pending().pixel.join(',') !== mine) return;
      finish(text, mine);
    } catch (e) {
      if (my !== seq || !image()) return;
      const kind = e?.kind, why = String(e?.message || e).slice(0, 120);
      s.problem = kind || 'failed';
      s.mode = 'drawing'; bar();
      say2(kind === 'missing' || kind === 'wrong' || kind === 'fetch' ? R.problem[kind] : R.problem.failed(why), true); update(); publish();
    }
  }
  /** The reading is in: the name field takes it when it is empty; words the user typed are never written over, and the reading is offered. */
  function finish(text, point) {
    s.reading = text; s.mode = 'off'; s.boxes = []; at = null; owner = point; layer().replaceChildren(); layer().hidden = true;
    if (!text) { say2(R.none, true); s.offered = null; $('read-use').hidden = true; }
    else if (!nameInputs().label.trim()) { fillName(text); say2(R.done(text, true)); s.offered = null; $('read-use').hidden = true; }
    else { s.offered = text; say2(R.done(text, false)); $('read-use').hidden = false; }
    update(); publish();
    (text && !s.offered ? nameInputs().label$ : $('read-open')).focus?.({ preventScroll: true });
  }
  function useIt() {
    if (!s.offered) return;
    const text = s.offered; s.offered = null; $('read-use').hidden = true;
    fillName(text); say2(R.used(text)); update(); publish();
  }

  // The boxes on the image: dragged, resized by a corner, moved by the arrow keys. Their events do not reach the image view (which would pan, or mark a point).
  function listen() {
    $('read-open').onclick = open; $('read-go').onclick = go; $('read-add').onclick = addLine; $('read-drop').onclick = dropLine; $('read-cancel').onclick = () => cancel(); $('read-use').onclick = useIt;
    const L = layer();
    let drag = null;
    const lineOf = (e) => { const el = e.target.closest('.georef-readbox'); return el ? { el, i: Number(el.dataset.line) - 1 } : null; };
    L.addEventListener('pointerdown', (e) => {
      const hit = lineOf(e); if (!hit || e.button) return;
      e.stopPropagation(); e.preventDefault();
      if (s.mode === 'reading') return;
      s.current = hit.i;
      for (const [k, el] of [...L.children].entries()) el.classList.toggle('current', k === hit.i);
      drag = { i: hit.i, grip: e.target.dataset.grip || null, x: e.clientX, y: e.clientY, from: screenOf(s.boxes[hit.i]), id: e.pointerId };
      hit.el.setPointerCapture?.(e.pointerId); hit.el.focus({ preventScroll: true });
    });
    L.addEventListener('pointermove', (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      e.stopPropagation();
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y, f = drag.from;
      let { left, top, width, height } = f;
      if (!drag.grip) { left += dx; top += dy; }
      else {
        if (drag.grip.includes('w')) { left += dx; width -= dx; } else width += dx;
        if (drag.grip.includes('n')) { top += dy; height -= dy; } else height += dy;
        if (width < 0) { left += width; width = -width; }
        if (height < 0) { top += height; height = -height; }
      }
      s.boxes[drag.i] = fromScreen({ left, top, width, height }); draw();
    });
    const end = (e) => { if (!drag || e.pointerId !== drag.id) return; e.stopPropagation(); drag = null; update(); publish(); };
    L.addEventListener('pointerup', end); L.addEventListener('pointercancel', end);
    for (const t of ['click', 'wheel']) L.addEventListener(t, (e) => { if (lineOf(e) && t === 'click') e.stopPropagation(); }, { passive: true });
    L.addEventListener('keydown', (e) => {
      const hit = lineOf(e); if (!hit) return;
      const step = e.shiftKey ? 3 : 1, big = 4, moves = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
      if (moves[e.key]) {
        const r = screenOf(s.boxes[hit.i]), [mx, my] = moves[e.key];
        s.boxes[hit.i] = fromScreen(e.shiftKey ? { ...r, width: r.width + mx * big * step, height: r.height + my * big * step } : { ...r, left: r.left + mx * big * step, top: r.top + my * big * step });
        draw(); layer().children[hit.i]?.focus({ preventScroll: true }); publish();
      } else if (e.key === 'Enter') go();
      else return;
      e.preventDefault(); e.stopPropagation();
    });
  }
  return { html, listen, update, reset, redraw: () => { if (s.mode !== 'off') draw(); }, active: () => s.mode !== 'off', cancel };
}
export { READING_MODEL };
