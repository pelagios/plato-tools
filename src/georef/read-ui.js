// "Read the name from the image" (the plan's section 15): the user clicks a point, draws an adjustable box round its name on the map
// image, confirms, and only that box is read, in the page, by a small model (read.worker.js). The reading goes into the name field, where
// it is the user's to correct; it is never put over words the user has typed. When it is put in the name field the page searches for it once, with the point's place (the `searched` callback); in Linked box mode nothing is searched before that.
//
// A box is drawn in one of two ways. An adjustable rectangle (upright), or, as Recogito's linked box was drawn, by underlining. In the page's Linked box
// mode a click on the image makes the point, and then the drawing follows the pointer: a DASHED line from the point to the pointer until the start of
// the underline is clicked; a SOLID underline from there to the pointer until its end is clicked (below any letters that hang; it need not be level);
// then a semi-opaque box whose height follows the pointer until a click fixes it. Backspace or Delete undoes the last click (the height, the end, the
// start, then the point itself: `undo`, which tells the page when it is the point); Escape stops drawing and the point stays. The stage is said in a
// few words beside the pointer (#georef-draw-hint, a live region), not in a paragraph. A line links the clicked point to the box. On a touch screen,
// with no hover, each tap places, and what is drawn follows the last touch. The box's geometry is src/engine/georef/read-box.js's (lineBoxOf).
// After a reading the box and its link line STAY in view (`held`: not to be dragged, drawn paler), for as long as the point they belong to exists: a name
// kept from the list (the position still to be clicked on the world map) holds them too, and a click on the image then only moves the point. They go when
// the point is made, cancelled or undone, when the image is replaced, or when another box is drawn. The table of what each state does, and the
// pure rules (a click's, when reading is by itself), are src/engine/georef/read-flow.js's.
// The box is the user's: a rectangle on the image (in its pixels), moved by dragging it or with the arrow keys, sized by its corners or by
// Shift and the arrow keys. More than one box may be drawn, one for each line of a name; each is read as a line, and the lines are joined.
// The cut is taken from the file itself (as stored: its pixels, not the smaller copy shown), or from the copy shown when the file cannot be
// cut (a TIFF, or a picture its note turns).
import { READING_MODEL, readTensors, load } from './read.js';
import { cutOf, drawSize, tensorOf, joinLines, lineBoxOf, frameOf, levelMatrix, nearestOnBox, LINE_MIN, READ_MAX_LINES } from '../engine/georef/read-box.js';
import { label } from '../lib/press.js';

export function readPanel({ $, W, esc, state, image, view, toView, toImage, scales, naming, pending, nameInputs, fillName, say, publish, imageShown, mode = () => 'point', gated = () => false, kept = () => false, reads = () => false, readStarted = () => {}, searched = () => {}, imageView = () => $('image-view') }) {
  const R = W.boxRead, D = W.frame.draw;
  const s = state.read = { mode: 'off', boxes: [], current: 0, said: '', reading: null, offered: null, problem: null, cut: null, marking: null, stage: null, cursor: null, held: false };
  let cursor = null;      // where the pointer is on the image (its pixels), while a linked box is drawn: what the drawing follows
  let pointer = null;     // where it is in the view, for the hint beside it
  let warned = null;      // a click refused (too short, or below the line): said in the hint until the next click or undo
  let at = null;          // the point the boxes were opened for (its pixel, as text): another point, or none, puts them away
  let failedLoad = false; // the model could not be loaded in this tab: it is said once, and a reading is no longer started by itself
  let seq = 0;            // the latest reading wanted; an older one that comes back is let go
  let owner = null;       // the point (its pixel as text) the message and the offer shown belong to
  const layer = () => $('read-boxes');
  const tipQ = (text, id) => `<span class="georef-q" id="${id}" data-tip="${esc(text)}" role="note" aria-label="${esc(W.frame.help)}">?</span>`;
  const html = () => `
    <div id="georef-read" class="georef-read">
      <p class="georef-read-row"><span class="georef-read-lead">${esc(R.lead)}</span> <button type="button" id="georef-read-under-open">${esc(R.underOpen)}</button> <button type="button" id="georef-read-open">${esc(R.open)}</button> ${tipQ(R.hint, 'georef-read-hint')}</p>
      <div id="georef-read-bar" hidden>
        <p class="georef-read-row"><button type="button" id="georef-read-go" class="primary"></button> <button type="button" id="georef-read-add">${esc(R.add)}</button> <button type="button" id="georef-read-drop">${esc(R.drop)}</button> <button type="button" id="georef-read-under">${esc(R.under)}</button> <button type="button" id="georef-read-cancel" class="link">${esc(R.cancel)}</button> ${tipQ(R.help, 'georef-read-help')}</p>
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

  /** Where a point of the image is in the view. */
  const viewOf = (pt) => { const { kx, ky } = scales(); return toView(view(), pt[0] / kx, pt[1] / ky); };
  /** A place of the view (as the image view gives it) as a place of the image, kept on it. */
  const imageAt = (x, y) => { const { kx, ky } = scales(), img = image(), [px, py] = toImage(view(), x, y); return [Math.min(img.about.width, Math.max(0, px * kx)), Math.min(img.about.height, Math.max(0, py * ky))]; };
  /** A line box on the screen: where its bottom left corner is, how long and high it is, and the angle it is turned through. */
  const lineScreen = (b) => {
    const { kx, ky } = scales(), v = view(), P0 = viewOf(b.p0), P1 = viewOf(b.p1), k = (kx + ky) / 2;
    return { x: P0[0], y: P0[1], length: Math.hypot(P1[0] - P0[0], P1[1] - P0[1]), height: (b.h / k) * v.s, angle: Math.atan2(P1[1] - P0[1], P1[0] - P0[0]) };
  };
  const GRIPS = { box: ['nw', 'ne', 'sw', 'se'], line: ['p0', 'p1', 'top'] };
  const svg = () => $('read-link');
  const svgEl = (name, attrs) => { const e = document.createElementNS('http://www.w3.org/2000/svg', name); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v)); return e; };
  function draw() {
    const on = (s.mode !== 'off' || s.held) && !!image();
    layer().hidden = !on; svg().hidden = !on; layer().classList.toggle('held', on && s.held);
    if (!on) { layer().replaceChildren(); svg().replaceChildren(); return; }
    // The elements are kept while they are dragged (a box made again would lose the focus and the pointer); only their number and places change.
    const L = layer();
    while (L.children.length > s.boxes.length) L.lastElementChild.remove();
    while (L.children.length < s.boxes.length) { const el = document.createElement('div'); el.tabIndex = 0; el.setAttribute('role', 'group'); L.append(el); }
    s.boxes.forEach((b, i) => {
      const el = L.children[i], kind = b.kind || 'box';
      if (el.dataset.kind !== kind) {
        el.dataset.kind = kind; el.replaceChildren();
        for (const g of GRIPS[kind]) { const h = document.createElement('span'); h.className = `georef-readgrip ${g}`; h.dataset.grip = g; el.append(h); }
      }
      el.className = `georef-readbox${kind === 'line' ? ' georef-readline' : ''}${i === s.current ? ' current' : ''}`; el.dataset.line = String(i + 1);
      el.setAttribute('aria-label', (kind === 'line' ? R.lineBox : R.box)(i + 1, s.boxes.length));
      if (kind === 'line') {
        const r = lineScreen(b);
        Object.assign(el.style, { left: `${r.x}px`, top: `${r.y - r.height}px`, width: `${r.length}px`, height: `${r.height}px`, transformOrigin: '0 100%', transform: `rotate(${r.angle}rad)` });
      } else {
        const r = screenOf(b);
        Object.assign(el.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px`, transformOrigin: '', transform: '' });
      }
    });
    // The line that links the clicked point to the box (as Recogito's did), the places clicked so far for a box being underlined, and the line they make.
    const S = svg(), p = pending().pixel, cur = s.boxes[s.current], marks = [];
    S.replaceChildren();
    if (p && cur) { const a = viewOf(p), b = viewOf(nearestOnBox({ kind: cur.kind || 'box', ...cur }, p)); S.append(svgEl('line', { class: 'georef-readlink-line', x1: a[0], y1: a[1], x2: b[0], y2: b[1] })); }
    if (s.marking) {
      // What is drawn so far, and what follows the pointer: the dashed line from the point to the start of the underline (or to the pointer, before
      // it is clicked); the solid underline (to the pointer, before its end is clicked); and the box, its height at the pointer, before that is clicked.
      const pts = s.marking.pts, P = pts.map(viewOf), c = cursor ? viewOf(cursor) : null, a = p ? viewOf(p) : null;
      const line = (cls, u, v) => S.append(svgEl('line', { class: cls, x1: u[0], y1: u[1], x2: v[0], y2: v[1] }));
      if (a && (P[0] || c) && !cur) line('georef-readlink-line georef-draw-link', a, P[0] ?? c);
      if (pts.length === 1 && c) line('georef-readlink-under georef-draw-under', P[0], c);
      if (pts.length === 2) {
        const g = cursor ? lineBoxOf(pts[0], pts[1], cursor) : null;
        if (g && !g.problem) {
          const f = frameOf(g), at = (u, t) => viewOf([g.p0[0] + u * f.u[0] + t * f.v[0], g.p0[1] + u * f.u[1] + t * f.v[1]]);
          S.append(svgEl('polygon', { class: 'georef-draw-box', points: [at(0, 0), at(f.l, 0), at(f.l, g.h), at(0, g.h)].map((q) => q.join(',')).join(' ') }));
        }
        line('georef-readlink-under georef-draw-under', P[0], P[1]);
      }
      P.forEach((q) => marks.push(svgEl('circle', { class: 'georef-readlink-dot', cx: q[0], cy: q[1], r: 4 })));
      marks.forEach((m) => S.append(m));
    }
    s.stage = stageOf(); s.cursor = cursor ? [...cursor] : null;
    tip();
  }
  /** The stage of a linked box being drawn: 'start', 'end' or 'height' (the next click's), or null. */
  function stageOf() { return s.marking ? ['start', 'end', 'height'][s.marking.pts.length] ?? null : null; }
  /** The few words beside the pointer: the stage (or, in Linked box mode with no point yet, that a click makes it), and the keys. */
  function tip() {
    const el = $('draw-hint');
    if (!el) return;
    const stage = s.marking ? stageOf() : mode() === 'box' && s.mode === 'off' && !s.held && !kept() && image() && !gated() ? 'point' : null;
    if (!stage || !pointer) { el.hidden = true; return; }
    const text = `${warned ?? D[stage]}${s.marking ? ` · ${D.keys}` : ''}`;
    if (el.textContent !== text) el.textContent = text;   // (a live region: said again only when it changes)
    el.classList.toggle('warn', !!warned);
    const v = imageView(), w = v.clientWidth, h = v.clientHeight;
    el.hidden = false;
    const x = Math.min(pointer[0] + 16, Math.max(4, w - el.offsetWidth - 4)), y = pointer[1] + 18 + el.offsetHeight > h ? pointer[1] - el.offsetHeight - 12 : pointer[1] + 18;
    el.style.left = `${Math.max(4, x)}px`; el.style.top = `${Math.max(4, y)}px`;
  }
  function bar() {
    const b = s.mode !== 'off' && !kept(), busy = s.mode === 'reading';
    $('read-bar').hidden = !b;
    label($('read-go'), R.go(s.boxes.length)); $('read-go').disabled = busy || !!s.marking || !s.boxes.length;
    $('read-add').disabled = busy || !!s.marking || !s.boxes.length || s.boxes.length >= READ_MAX_LINES; $('read-drop').disabled = busy || !!s.marking || s.boxes.length < 2;
    $('read-under').disabled = busy || !!s.marking;
  }
  /** Shown when there is a point to name, the name form is open, and the image is in sight. A box, a message or an offer belongs to the point it was made for: when the point, the form or the image goes, they go. */
  function update() {
    const key = image() && pending().pixel ? pending().pixel.join(',') : null, form = !!naming().open, isKept = kept(), usable = form || isKept;
    if (s.mode !== 'off' || s.held) {
      if (!image() || !key || key !== at) close();
      else if (s.mode === 'reading' && !usable) close();
      else if (s.mode === 'drawing' && !form) {
        // The form is closed: a box being drawn or not yet read goes, unless a name has been kept for the point, which holds the box as it stands.
        if (isKept && s.boxes.length) { s.marking = null; cursor = null; warned = null; hold(); } else close();
      }
    }
    if (owner !== null && (owner !== key || !form)) { owner = null; s.offered = null; s.reading = null; $('read-use').hidden = true; say2(''); }
    const can = usable && !!key && imageShown();
    $('read').hidden = !can && s.mode === 'off' && !s.said && !s.offered;
    $('read-open').hidden = s.mode !== 'off' || isKept; $('read-open').disabled = !can || gated();
    $('read-under-open').hidden = s.mode !== 'off'; $('read-under-open').disabled = !can || gated();
    $('read-hint').hidden = s.mode !== 'off' || !can || isKept;
    const lead = $('read').querySelector('.georef-read-lead');
    lead.hidden = s.mode !== 'off'; lead.textContent = isKept ? R.leadKept : R.lead;
    draw(); bar();
    state.read = Object.assign(s, { boxes: s.boxes.map((b) => ({ ...b })) });
  }
  /** The box (or boxes) stays in view, with its link line, but is no longer drawn or dragged: it belongs to the point until the point goes. */
  function hold() { s.mode = 'off'; s.marking = null; s.held = s.boxes.length > 0; }
  /** The point has moved (a click on the image while a box is held or a name kept): the box, the message and the offer follow it, and the link line with them. */
  function moved() {
    const key = pending().pixel ? pending().pixel.join(',') : null;
    if (key && (s.held || s.mode !== 'off')) at = key;
    if (key && owner !== null) owner = key;
    update(); publish();
  }
  function close() {
    s.mode = 'off'; s.held = false; s.boxes = []; s.current = 0; s.marking = null; at = null; seq++; cursor = null; warned = null; s.stage = null; s.cursor = null;
    layer().replaceChildren(); layer().hidden = true; svg().replaceChildren(); svg().hidden = true; bar();
  }
  /** Everything put away: the image is gone or another has come. */
  function reset() { close(); owner = null; s.offered = null; s.reading = null; s.problem = null; $('read-use').hidden = true; say2(''); update(); }
  function open(how = 'box') {
    const img = image(), p = pending().pixel;
    if (!img || !p) return;
    const { kx, ky } = scales(), v = view();
    s.problem = null; at = p.join(','); owner = at; s.current = 0; s.mode = 'drawing'; s.held = false; s.marking = null; s.boxes = [];
    $('read-use').hidden = true; s.offered = null; say2('');
    if (how === 'under') startMarking();
    else {
      // A box a hundred and forty by thirty pixels of the screen, with the click in its middle, on the image.
      const w = 140 / v.s * kx, h = 30 / v.s * ky, r10 = (n) => Math.round(n * 10) / 10;
      s.boxes = [{ kind: 'box', x: r10(Math.max(0, Math.min(img.about.width - w, p[0] - w / 2))), y: r10(Math.max(0, Math.min(img.about.height - h, p[1] - h / 2))), w: r10(w), h: r10(h) }];
    }
    update(); publish();
    layer().querySelector('.georef-readbox')?.focus({ preventScroll: true });
  }
  /** Marking a box by underlining, the pointer followed (above): the start of a line under the name, its end, then the height; for the box now current (or a new one). */
  function startMarking() { s.marking = { pts: [], linked: s.mode === 'drawing' && !s.boxes.length }; warned = null; say2(''); bar(); draw(); publish(); }
  /** Linked box mode: the point has just been clicked, and its box is drawn from it (the focus stays on the image, where the clicks are). */
  function startLinked() {
    if (!image() || !pending().pixel || gated() || s.held || kept()) return;   // (a box held for the point, or a name kept for it, is not drawn over)
    if (s.mode !== 'off' && at === pending().pixel.join(',')) { if (!s.marking && !s.boxes.length) startMarking(); return; }
    open('under'); s.marking.linked = true;
  }
  const r1 = (q) => q.map((n) => Math.round(n * 10) / 10);
  /** A click on the image while a box is open: a place marked, when one is being underlined; else nothing (a click is no new point then). Returns whether it was used. */
  function click(x, y) {
    if (!s.marking || s.mode !== 'drawing' || !image()) return false;
    const pts = s.marking.pts, here = r1(imageAt(x, y));
    cursor = here; pointer = [x, y]; warned = null;
    if (pts.length === 1 && Math.hypot(here[0] - pts[0][0], here[1] - pts[0][1]) < LINE_MIN) { warned = D.short; draw(); publish(); return true; }
    if (pts.length < 2) { pts.push(here); draw(); publish(); return true; }
    const got = lineBoxOf(pts[0], pts[1], here);
    if (got.problem) { warned = got.problem === 'short' ? D.short : D.below; draw(); publish(); return true; }
    const box = { ...got, p0: r1(got.p0), p1: r1(got.p1), h: Math.round(got.h * 10) / 10, ...(s.marking.linked ? { linked: true } : {}) };
    if (s.boxes.length && s.current < s.boxes.length) s.boxes[s.current] = box; else { s.boxes.push(box); s.current = s.boxes.length - 1; }
    const linked = !!s.marking.linked;
    s.marking = null; cursor = null; say2(R.marked);
    // A name kept for the point: the box is only drawn again, and held. With reading by itself on, a linked box is read at once, and sent with the point:
    // in Linked box mode only (read-flow.js); a box underlined in Point mode waits for its Read button.
    if (kept()) { hold(); say2(''); update(); publish(); return true; }
    update(); publish();
    if (linked && mode() === 'box' && reads() && !failedLoad) { go(); return true; }
    layer().children[s.current]?.focus({ preventScroll: true });
    $('read-bar').scrollIntoView?.({ block: 'nearest' });   // ("Read this box" is in the column beside the map, which scrolls on its own)
    return true;
  }
  /** The pointer over the image (not dragging): what is being drawn follows it, and the hint beside it. */
  function hover(x, y) {
    pointer = [x, y];
    if (s.marking && image()) { cursor = imageAt(x, y); draw(); } else tip();
  }
  function leave() { pointer = null; tip(); }
  /** Whether Backspace has a click to undo: a linked box being drawn, or one just fixed and not yet read. */
  const undoable = () => (s.mode === 'drawing' && (!!s.marking || !!s.boxes[s.current]?.linked)) || (s.held && !kept() && !!naming().open && !!s.boxes[s.current]?.linked);
  /**
   * The last click undone: the height (the box goes back to following the pointer), the end of the underline, its start; and with none of those
   * left, the point itself, which is the page's to let go: 'point' is returned for that, after the drawing is put away. 'click' otherwise; null with nothing to undo.
   */
  function undo() {
    if (!undoable()) return null;
    warned = null;
    if (s.held) { s.held = false; s.mode = 'drawing'; s.offered = null; s.reading = null; $('read-use').hidden = true; }   // (a box read and held: its height is clicked again)
    if (!s.marking) {
      const b = s.boxes.splice(s.current, 1)[0];
      s.current = Math.max(0, s.boxes.length);
      s.marking = { pts: [b.p0, b.p1], linked: true };
      if (!cursor) cursor = [b.p0[0], b.p0[1]];
      say2(D.undone); update(); draw(); publish(); imageView().focus({ preventScroll: true }); return 'click';
    }
    if (s.marking.pts.length) { s.marking.pts.pop(); say2(D.undone); draw(); publish(); return 'click'; }
    if (s.boxes.length) { s.marking = null; update(); publish(); return 'click'; }   // (underlining a box already there: given up, the box stays)
    close(); update(); publish(); return 'point';
  }
  function cancel(quiet = false) {
    if (s.mode === 'off') return false;
    if (s.marking && s.boxes.length) { s.marking = null; cursor = null; warned = null; say2(''); update(); publish(); return true; }   // (a box is there: only the underlining is given up)
    const linked = !!s.marking?.linked && !s.boxes.length;
    close(); update(); publish();
    // A linked box stopped while it was being drawn: the point stays, and the focus stays on the image, where the drawing was.
    if (linked) { if (!quiet) say2(D.stopped); imageView().focus({ preventScroll: true }); return true; }
    if (!quiet) say2(R.cancelled);
    $('read-open').focus?.({ preventScroll: true }); return true; }
  function addLine() {
    if (s.boxes.length >= READ_MAX_LINES) return;
    const img = image(), last = s.boxes[s.boxes.length - 1], r10 = (n) => Math.round(n * 10) / 10;
    let next;
    if (last.kind === 'line') {
      // The next line is the same box a line below (down is at right angles to the underline, away from the text).
      const a = Math.atan2(last.p1[1] - last.p0[1], last.p1[0] - last.p0[0]), d = [-Math.sin(a) * last.h * 1.2, Math.cos(a) * last.h * 1.2];
      next = { ...last, p0: [r10(last.p0[0] + d[0]), r10(last.p0[1] + d[1])], p1: [r10(last.p1[0] + d[0]), r10(last.p1[1] + d[1])] };
    } else next = { ...last, y: Math.min(img.about.height - last.h, last.y + last.h * 1.2) };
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
  /** The picture of a line box for the model: the box and its margin, levelled (the underline along the bottom, left to right), 48 high. */
  async function lineTensor(b) {
    const img = image(), f = frameOf(b), { width, height } = drawSize(f.width, f.height), M = levelMatrix(b, f, width);
    const x0 = Math.max(0, Math.floor(f.bbox.x0)), y0 = Math.max(0, Math.floor(f.bbox.y0)), x1 = Math.min(img.about.width, Math.ceil(f.bbox.x1)), y1 = Math.min(img.about.height, Math.ceil(f.bbox.y1));
    if (x1 - x0 < 2 || y1 - y0 < 2) return null;
    let src = null, own = false;
    if (!img.orientation && img.about.type !== 'image/tiff') {
      try { src = await createImageBitmap(img.file, x0, y0, x1 - x0, y1 - y0, { imageOrientation: 'none', colorSpaceConversion: 'none' }); own = true; } catch { src = null; }
    }
    const c = typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(width, height) : Object.assign(document.createElement('canvas'), { width, height });
    const g = c.getContext('2d', { willReadFrequently: true });
    g.fillStyle = '#fff'; g.fillRect(0, 0, width, height); g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
    g.setTransform(...M);
    // (Drawn in the image's own coordinates: the part cut from the file at its own place, or the copy shown stretched to the whole image.)
    if (own) g.drawImage(src, x0, y0); else g.drawImage($('img'), 0, 0, img.about.width, img.about.height);
    if (src?.close) src.close();
    return tensorOf(g.getImageData(0, 0, width, height).data, width);
  }
  async function go() {
    if (s.mode !== 'drawing') return;
    const my = ++seq, img = image(), mine = at;
    const cuts = s.boxes.map((b) => (b.kind === 'line' ? b : cutOf(b, img.about.width, img.about.height)));
    s.cut = cuts.map((c) => (c ? JSON.parse(JSON.stringify(c)) : null));
    s.mode = 'reading'; s.problem = null; bar(); say2(R.loading); publish();
    try {
      await load(({ phase }) => { if (my === seq) say2(phase === 'starting' ? R.starting : R.loading); });
      if (my !== seq) return;
      say2(R.reading);
      const tensors = [];
      for (const c of cuts) { const t = c ? (c.kind === 'line' ? await lineTensor(c) : await pixelsOf(c)) : null; if (t) tensors.push(t); }
      if (my !== seq) return;
      const text = tensors.length ? joinLines(await readTensors(tensors)) : '';
      if (my !== seq || !image() || !naming().open || !pending().pixel || pending().pixel.join(',') !== mine) return;
      failedLoad = false; readStarted();
      finish(text, mine);
    } catch (e) {
      if (my !== seq || !image()) return;
      const kind = e?.kind, why = String(e?.message || e).slice(0, 120);
      s.problem = kind || 'failed'; failedLoad = true;   // (said once; reading is not started by itself again in this tab, though the button still tries)
      s.mode = 'drawing'; bar();
      say2(kind === 'missing' || kind === 'wrong' || kind === 'fetch' ? R.problem[kind] : R.problem.failed(why), true); update(); publish();
    }
  }
  /** The reading is in: the name field takes it when it is empty; words the user typed are never written over, and the reading is offered. */
  function finish(text, point) {
    s.reading = text; hold(); owner = point;   // the box stays, and its link line: they belong to the point
    if (!text) { say2(R.none, true); s.offered = null; $('read-use').hidden = true; }
    else if (!nameInputs().label.trim()) { fillName(text); say2(R.done(text, true)); s.offered = null; $('read-use').hidden = true; searched(); }
    else { s.offered = text; say2(R.done(text, false)); $('read-use').hidden = false; }
    update(); publish();
    (text && !s.offered ? nameInputs().label$ : $('read-open')).focus?.({ preventScroll: true });
  }
  function useIt() {
    if (!s.offered) return;
    const text = s.offered; s.offered = null; $('read-use').hidden = true;
    fillName(text); say2(R.used(text)); update(); publish(); searched();
  }

  /** A line box changed by a drag: its body moves it, an end changes its length and tilt, its top its height. Places are kept on the image. */
  function dragLine(drag, cx, cy, dx, dy) {
    const b = drag.line, r10 = (n) => Math.round(n * 10) / 10, here = imageAt(cx, cy);
    if (drag.grip === 'p0') return { ...b, p0: here.map(r10) };
    if (drag.grip === 'p1') return { ...b, p1: here.map(r10) };
    if (drag.grip === 'top') {
      const l = Math.hypot(b.p1[0] - b.p0[0], b.p1[1] - b.p0[1]) || 1, vx = (b.p1[1] - b.p0[1]) / l, vy = -(b.p1[0] - b.p0[0]) / l;
      return { ...b, h: r10(Math.max(LINE_MIN, (here[0] - b.p0[0]) * vx + (here[1] - b.p0[1]) * vy)) };
    }
    const a = imageAt(drag.x - drag.origin[0], drag.y - drag.origin[1]), d = [here[0] - a[0], here[1] - a[1]];
    return { ...b, p0: [r10(b.p0[0] + d[0]), r10(b.p0[1] + d[1])], p1: [r10(b.p1[0] + d[0]), r10(b.p1[1] + d[1])] };
  }
  // The boxes on the image: dragged, resized by a corner, moved by the arrow keys. Their events do not reach the image view (which would pan, or mark a point).
  function listen() {
    $('read-open').onclick = () => open('box'); $('read-under-open').onclick = () => open('under'); $('read-under').onclick = startMarking; $('read-go').onclick = go; $('read-add').onclick = addLine; $('read-drop').onclick = dropLine; $('read-cancel').onclick = () => cancel(); $('read-use').onclick = useIt;
    const L = layer();
    let drag = null;
    const lineOf = (e) => { const el = e.target.closest('.georef-readbox'); return el ? { el, i: Number(el.dataset.line) - 1 } : null; };
    L.addEventListener('pointerdown', (e) => {
      const hit = lineOf(e); if (!hit || e.button) return;
      e.stopPropagation(); e.preventDefault();
      if (s.mode === 'reading') return;
      s.current = hit.i;
      for (const [k, el] of [...L.children].entries()) el.classList.toggle('current', k === hit.i);
      const b0 = s.boxes[hit.i], r = $('image-view').getBoundingClientRect(), vx = $('image-view').clientLeft, vy = $('image-view').clientTop;
      drag = { i: hit.i, grip: e.target.dataset.grip || null, x: e.clientX, y: e.clientY, from: b0.kind === 'line' ? null : screenOf(b0), id: e.pointerId, line: b0.kind === 'line' ? JSON.parse(JSON.stringify(b0)) : null, origin: [r.left + vx, r.top + vy] };
      hit.el.setPointerCapture?.(e.pointerId); hit.el.focus({ preventScroll: true });
    });
    L.addEventListener('pointermove', (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      e.stopPropagation();
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (drag.line) { s.boxes[drag.i] = dragLine(drag, e.clientX - drag.origin[0], e.clientY - drag.origin[1], dx, dy); draw(); return; }
      const f = drag.from;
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
        const b = s.boxes[hit.i], [mx, my] = moves[e.key];
        if (b.kind === 'line') {
          // Five pixels of the image a press; with Shift, Up and Down change the height and Left and Right the length (the right end moves).
          const n = 5, a = Math.atan2(b.p1[1] - b.p0[1], b.p1[0] - b.p0[0]), r10 = (q) => Math.round(q * 10) / 10;
          if (!e.shiftKey) s.boxes[hit.i] = { ...b, p0: [r10(b.p0[0] + mx * n), r10(b.p0[1] + my * n)], p1: [r10(b.p1[0] + mx * n), r10(b.p1[1] + my * n)] };
          else if (my) s.boxes[hit.i] = { ...b, h: r10(Math.max(LINE_MIN, b.h - my * n)) };
          else s.boxes[hit.i] = { ...b, p1: [r10(b.p1[0] + mx * n * Math.cos(a)), r10(b.p1[1] + mx * n * Math.sin(a))] };
          draw(); layer().children[hit.i]?.focus({ preventScroll: true }); publish(); e.preventDefault(); e.stopPropagation(); return;
        }
        const r = screenOf(b);
        s.boxes[hit.i] = fromScreen(e.shiftKey ? { ...r, width: r.width + mx * big * step, height: r.height + my * big * step } : { ...r, left: r.left + mx * big * step, top: r.top + my * big * step });
        draw(); layer().children[hit.i]?.focus({ preventScroll: true }); publish();
      } else if (e.key === 'Enter') go();
      else return;
      e.preventDefault(); e.stopPropagation();
    });
  }
  return { html, listen, update, reset, click, hover, leave, undo, undoable, startLinked, moved, openBox: () => open('box'), redraw: () => { if (s.mode !== 'off' || s.held) draw(); else tip(); }, active: () => s.mode !== 'off', held: () => s.held, marking: () => !!s.marking, reads: () => reads() && !failedLoad, cancel };
}
export { READING_MODEL };
