// Reading a name from a box the user has drawn round it on the map image (src/georef/read-ui.js; the model runs in
// src/georef/read.worker.js). This file is the parts that need no browser: how a box becomes the picture the model is
// given, and how the model's answer becomes letters. The plan's section 15.
//
// THE MODEL (release map-reading-v2): the PP-OCRv5 Latin mobile recogniser, fine-tuned on Saxton's lettering and on Ordnance Survey six-inch names (v1 was Saxton only). It reads ONE LINE
// of text from a picture 48 pixels high and as wide as the line is long (at least 320 wide, the rest blank), with the colours
// in blue, green, red order, each value (v / 255 - 0.5) / 0.5. Its answer is, for each step across the picture, a score for each
// of 838 symbols: nothing (0), the characters of read-chars.js, a space. Letters are those the best scores spell, with
// repeats run together and "nothing" taken out (CTC, "greedy"). A name of two lines is read as two lines and joined.
import { READ_CHARS } from './read-chars.js';

/** The height the model is given, the width a picture is made at least, and the share of the box's height added round it (the reading was measured with a tenth). */
export const READ_HEIGHT = 48, READ_MIN_WIDTH = 320, READ_MARGIN = 0.1;
/** The symbols of the model's answer, from 0. */
export const READ_SYMBOLS = ['', ...READ_CHARS, ' '];
/** The most boxes (lines) read at one time, and the largest a picture's width may be made (a very long box is read as it is, not made enormous). */
export const READ_MAX_LINES = 4, READ_MAX_WIDTH = 4096;

/**
 * Where to cut a box `b` ({ x, y, w, h } on the image, in its pixels) from an image `width` by `height` pixels: the box
 * with a margin of READ_MARGIN of its height all round, kept on the image; { x, y, w, h } in whole pixels, or null when none of it is on the image.
 */
export function cutOf(b, width, height) {
  const m = b.h * READ_MARGIN;
  const x0 = Math.max(0, Math.floor(b.x - m)), y0 = Math.max(0, Math.floor(b.y - m)), x1 = Math.min(width, Math.ceil(b.x + b.w + m)), y1 = Math.min(height, Math.ceil(b.y + b.h + m));
  return x1 - x0 >= 2 && y1 - y0 >= 2 ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : null;
}
/** The size the cut is drawn at for the model: 48 high, as wide as keeps its shape (not below 16, and not past READ_MAX_WIDTH). */
export const drawSize = (w, h) => ({ width: Math.min(READ_MAX_WIDTH, Math.max(16, Math.round((READ_HEIGHT * w) / h))), height: READ_HEIGHT });

/**
 * The model's input from a picture drawn at drawSize: `rgba`, its pixels (4 values each, rows from the top), `width` across.
 * { data: Float32Array of 3 by 48 by `padded`, the planes blue, green, red; padded }.
 */
export function tensorOf(rgba, width) {
  const padded = Math.max(READ_MIN_WIDTH, width), plane = READ_HEIGHT * padded, data = new Float32Array(3 * plane);
  for (let y = 0; y < READ_HEIGHT; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4, o = y * padded + x;
      data[o] = (rgba[i + 2] / 255 - 0.5) / 0.5; data[plane + o] = (rgba[i + 1] / 255 - 0.5) / 0.5; data[2 * plane + o] = (rgba[i] / 255 - 0.5) / 0.5;
    }
  }
  return { data, padded };
}

/** The letters the model's answer spells: `scores` is steps by symbols (row after row); { text, steps }. */
export function spell(scores, steps, symbols = READ_SYMBOLS.length) {
  let text = '', last = 0;
  for (let t = 0; t < steps; t++) {
    let best = 0, top = -Infinity;
    for (let c = 0; c < symbols; c++) { const v = scores[t * symbols + c]; if (v > top) { top = v; best = c; } }
    if (best !== 0 && best !== last) text += READ_SYMBOLS[best] ?? '';
    last = best;
  }
  return { text: text.replace(/\s+/g, ' ').trim(), steps };
}
/** The lines read, as one name: each trimmed, those with nothing left out, joined by a space. */
export const joinLines = (lines) => lines.map((l) => (l || '').trim()).filter(Boolean).join(' ');

/** How many single-letter changes (a letter added, left out or changed) turn `a` into `b`, ignoring capitals: for judging a reading against a name. */
export function editDistance(a, b) {
  a = a.toLowerCase(); b = b.toLowerCase();
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = row;
  }
  return prev[b.length];
}

// ---- A box drawn by underlining (as Recogito's linked box was) ----------------------------------------------------------------------
// The user clicks the point, then two places on a line UNDER the name (below any letters that hang, and not necessarily level), then a
// place at the top of the tallest letters, which fixes the box's height. The box is a line box: the underline from `p0` (left) to `p1`
// (right), and `h`, how far above it the box goes, at right angles to it. All in the image's own pixels, y down.

/** The shortest underline and the least height (image pixels) a line box may have. */
export const LINE_MIN = 4;
/**
 * The line box from three clicks: the two ends of the underline (either way round) and a place above it. { kind: 'line', p0, p1, h } with p0 the
 * left end; or { problem: 'short' | 'below' } when the underline is too short or the third click is not above it (on the side the text is read from).
 */
export function lineBoxOf(a, b, c) {
  const [p0, p1] = a[0] <= b[0] ? [a, b] : [b, a], l = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
  if (l < LINE_MIN) return { problem: 'short' };
  const ux = (p1[0] - p0[0]) / l, uy = (p1[1] - p0[1]) / l, vx = uy, vy = -ux;                    // v: at right angles to the line, upward (for a level line, up the page)
  const h = (c[0] - p0[0]) * vx + (c[1] - p0[1]) * vy;
  if (h < LINE_MIN) return { problem: 'below' };
  return { kind: 'line', p0: [...p0], p1: [...p1], h };
}
/**
 * Where a line box is: its length, its unit vectors (u along the underline, v up from it), the margin (READ_MARGIN of its height, all round, as cutOf's),
 * the size of the cut with the margin, the four corners of that cut on the image and the smallest upright box that holds them.
 */
export function frameOf(b) {
  const l = Math.hypot(b.p1[0] - b.p0[0], b.p1[1] - b.p0[1]), ux = (b.p1[0] - b.p0[0]) / l, uy = (b.p1[1] - b.p0[1]) / l, vx = uy, vy = -ux, m = b.h * READ_MARGIN;
  const at = (s, t) => [b.p0[0] + s * ux + t * vx, b.p0[1] + s * uy + t * vy];
  const corners = [at(-m, -m), at(l + m, -m), at(l + m, b.h + m), at(-m, b.h + m)];
  const xs = corners.map((p) => p[0]), ys = corners.map((p) => p[1]);
  return { l, h: b.h, m, u: [ux, uy], v: [vx, vy], width: l + 2 * m, height: b.h + 2 * m, corners, bbox: { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) } };
}
/**
 * The canvas matrix [a, b, c, d, e, f] that draws the image's own pixels so that the line box (with its margin) fills a canvas `width` across
 * (`drawSize(frame.width, frame.height)`), level: the underline along the bottom, left to right. X = a x + c y + e, Y = b x + d y + f.
 */
export function levelMatrix(b, frame, width) {
  const k = width / frame.width, [ux, uy] = frame.u, [vx, vy] = frame.v;
  return [k * ux, -k * vx, k * uy, -k * vy, k * (frame.m - (b.p0[0] * ux + b.p0[1] * uy)), k * (frame.h + frame.m + (b.p0[0] * vx + b.p0[1] * vy))];
}
/** The point of a line box's outline nearest to `p`, for the line that links the clicked point to the box: [x, y] on the image. */
export function nearestOnBox(box, p) {
  const poly = box.kind === 'line'
    ? (() => { const f = frameOf({ ...box, h: box.h }); const at = (s, t) => [box.p0[0] + s * f.u[0] + t * f.v[0], box.p0[1] + s * f.u[1] + t * f.v[1]]; return [at(0, 0), at(f.l, 0), at(f.l, box.h), at(0, box.h)]; })()
    : [[box.x, box.y], [box.x + box.w, box.y], [box.x + box.w, box.y + box.h], [box.x, box.y + box.h]];
  const inside = (() => { let n = 0; for (let i = 0; i < 4; i++) { const [x1, y1] = poly[i], [x2, y2] = poly[(i + 1) % 4]; if ((y1 > p[1]) !== (y2 > p[1]) && p[0] < ((x2 - x1) * (p[1] - y1)) / (y2 - y1) + x1) n++; } return n % 2 === 1; })();
  if (inside) return [...p];
  let best = null, bd = Infinity;
  for (let i = 0; i < 4; i++) {
    const [x1, y1] = poly[i], [x2, y2] = poly[(i + 1) % 4], dx = x2 - x1, dy = y2 - y1, t = Math.max(0, Math.min(1, ((p[0] - x1) * dx + (p[1] - y1) * dy) / (dx * dx + dy * dy || 1)));
    const q = [x1 + t * dx, y1 + t * dy], d = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (d < bd) { bd = d; best = q; }
  }
  return best;
}
