// Reading a name from a box the user has drawn round it on the map image (src/georef/read-ui.js; the model runs in
// src/georef/read.worker.js). This file is the parts that need no browser: how a box becomes the picture the model is
// given, and how the model's answer becomes letters. The plan's section 15.
//
// THE MODEL (release map-reading-v1): the PP-OCRv5 Latin mobile recogniser, fine-tuned on Saxton's lettering. It reads ONE LINE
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
