// The map's key, drawn once as Chora is mounted.
import { STATUS_COLOURS, esc } from './card.js';
import { MARK_SIZE, keyRows, drawLineSample, drawMark } from './vague.js';
import { $ } from './shared.js';

// ---- The map's key: how well a location is known (src/chora/vague.js) ------------------------------
// Each precision twice, drawn by the functions that draw it on the map: its mark around the disc of a
// point asserted, and a line as an asserted line or area outline is drawn with its casing. Then the
// circle as the map edges it, and no mark. Closed at first, one line to open, so that it covers none of
// the map until it is wanted.
const KEY_LINE = 56;
export function renderKey() {
  const ink = STATUS_COLOURS.asserted, half = MARK_SIZE / 2;
  const circle = `<svg viewBox="0 0 ${MARK_SIZE} ${MARK_SIZE}"><circle cx="${half}" cy="${half}" r="17" fill="${ink}" fill-opacity=".1" stroke="${ink}" stroke-width="2" stroke-linecap="round" stroke-dasharray="0.1 5"/><circle cx="${half}" cy="${half}" r="3" fill="${ink}"/></svg>`;
  const syms = (r) => (r.key === 'circle' ? `<span class="key-sym">${circle}</span><span class="key-sym key-line"></span>`
    : `<span class="key-sym"><canvas data-sym="point"></canvas></span><span class="key-sym key-line"><canvas data-sym="line"></canvas></span>`);
  $('map-key-list').innerHTML = `<li class="key-head" data-key="lines"><span class="key-sym-head" aria-hidden="true"><span>point</span><span>line, area</span></span>
    <span>Around a point, its mark; a line or an area outline drawn like this</span></li>`
    + keyRows().map((r) => `<li data-key="${esc(r.key)}"><span class="key-syms" aria-hidden="true">${syms(r)}</span>
    <span><strong>${esc(r.name)}</strong>: ${esc(r.gloss)}</span></li>`).join('');
  const ratio = Math.max(1, Math.ceil(globalThis.devicePixelRatio || 1));
  for (const c of $('map-key-list').querySelectorAll('canvas')) {
    const key = c.closest('li').dataset.key, line = c.dataset.sym === 'line', w = line ? KEY_LINE : MARK_SIZE;
    c.width = w * ratio; c.height = MARK_SIZE * ratio;
    const ctx = c.getContext('2d');
    ctx.scale(ratio, ratio);
    if (line) {
      // A precision's casing and the line on it; with no precision said, the line alone.
      if (!drawLineSample(ctx, key, w, MARK_SIZE, ink)) { ctx.beginPath(); ctx.moveTo(4, half); ctx.lineTo(w - 4, half); ctx.lineWidth = 2.5; ctx.strokeStyle = ink; ctx.stroke(); }
    } else {
      ctx.beginPath(); ctx.arc(half, half, 8.25, 0, 2 * Math.PI); ctx.fillStyle = ink; ctx.fill();
      drawMark(ctx, key, MARK_SIZE);
    }
  }
}
