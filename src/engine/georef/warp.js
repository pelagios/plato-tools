// The map-image tool, the warp (slice 2 of docs/plans/georeference-a-map.md, 13.3; measured in the spike, 14.9):
// the image drawn where the fit puts it, by a FORWARD mesh. The image is cut into a grid of cells, each two
// triangles; every corner of the grid is pushed through the fit's own forward transformation (pixels to Web
// Mercator, author.js fitPoints' `mercator`), and each triangle is drawn where its three corners land. That is the
// same transformation every other output of the tool uses, so the picture agrees with the numbers; the backward
// transformation of the fitting library is never used (it is not the inverse of the forward one).
//
// Pure, and with no import: the page uses it for what it shows of a thin plate spline (previewPlan, drawMesh) and for
// the fold-over check, and the worker that makes the web map tiles (src/georef/tiler.worker.js) for its tiles, so
// that what is seen and what is written are one drawing. drawTriangle takes a canvas's 2D context from its caller.
//
//   forwardMesh(f, n?)     { n, width, height, sx, sy, mx, my }: the grid's corners on the image and in Web Mercator
//   foldOver(mesh)         null, or where the fit folds the image over on itself
//   zoomChoice(mesh)       the zoom that matches the image's own detail, and the most that may be asked
//   tilePlan(mesh, z)      the 256-pixel tiles the image covers at zoom z and at every zoom below, counted
//   estimate(plan, format) roughly how large and how long
//   previewPlan(mesh, …)   the raster a bent fit is shown as on the world map: its size and its four corners
//   drawTriangle, drawMesh the drawing itself
//
// Positions: image pixels from the top left CORNER of the image; Web Mercator metres (EPSG:3857); "output pixels"
// are pixels of the whole world at a zoom, from its top left (x east, y south), 256 to a tile.

export const TILE = 256;
/** The most tiles one archive may have, all zooms together (the spike's largest run, 8,915 tiles, took 136 s). */
export const MAX_TILES = 12000;
/** The highest zoom ever offered, whatever the image. */
export const ZOOM_LIMIT = 22;
/**
 * Each triangle's clip is grown outward, as the spike grew it: scaled about its centre by 1 + GROW / (its inner radius), which moves
 * every side out by between about 0.6 and 0.85 of a pixel for the mesh's right triangles. Without it, see-through pixels appear
 * along the seams (spike: 12 in 11 tiles). The spike's own formula is kept, because it is the one that was measured.
 */
export const GROW = 0.75;
/** Cells across and down for a fit that bends (the spike: under half a pixel from 32; 64 is safe and costs nothing). A straight fit needs one cell: two triangles are exact. */
export const BENT_MESH = 64;
/** The longest side, in pixels, of the raster a bent fit is shown as on the world map. */
export const PREVIEW_MAX = 4096;
/** In the tool's folder of the browser's private storage: the archive as offered, and the tiles put away while it is made. */
export const ARCHIVE = 'tiles.pmtiles', SPOOL = 'tiles.spool';

const A = 6378137, EXT = Math.PI * A, R2D = 180 / Math.PI;
/** Web Mercator metres to [longitude, latitude]. */
export const lonLat = ([x, y]) => [(x / A) * R2D, (Math.PI / 2 - 2 * Math.atan(Math.exp(-y / A))) * R2D];
/** Metres of Web Mercator to an output pixel at zoom z. */
export const resolutionAt = (z) => (2 * EXT) / TILE / 2 ** z;

/** How many cells across and down the image is cut into for a fit: one for a straight fit, BENT_MESH for one that bends. */
export const meshSize = (f) => (f.affine ? 1 : BENT_MESH);

/**
 * The forward mesh of the fit `f` (what author.js's fitPoints or assess gave): the corners of an n by n grid over
 * the image (sx, sy, in image pixels) and where the fit puts each (mx, my, Web Mercator metres), row by row.
 */
export function forwardMesh(f, n = meshSize(f)) {
  const { width, height } = f, m = n + 1;
  const sx = new Float64Array(m * m), sy = new Float64Array(m * m), mx = new Float64Array(m * m), my = new Float64Array(m * m);
  for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) {
    const k = j * m + i, u = (i * width) / n, v = (j * height) / n, p = f.mercator([u, v]);
    sx[k] = u; sy[k] = v; mx[k] = p[0]; my[k] = p[1];
  }
  return { n, width, height, sx, sy, mx, my, of: f.of ?? null, fit: f.fit ?? null };
}
/** The mesh's triangles as corner numbers, three to a triangle, two triangles to a cell: [a, b, d] and [a, d, c] of a cell a b / c d. */
export function trianglesOf(n) {
  const out = new Uint32Array(n * n * 6), m = n + 1;
  let o = 0;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const a = j * m + i, b = a + 1, c = a + m, d = c + 1;
    out[o++] = a; out[o++] = b; out[o++] = d; out[o++] = a; out[o++] = d; out[o++] = c;
  }
  return out;
}
/** Where the mesh puts image pixel (u, v), in Web Mercator: the triangle it falls in, its corners weighed. What the drawing shows at that pixel. */
export function meshAt(mesh, [u, v]) {
  const { n, width, height, mx, my } = mesh, m = n + 1;
  const fx = Math.min(n, Math.max(0, (u * n) / width)), fy = Math.min(n, Math.max(0, (v * n) / height));
  const i = Math.min(n - 1, Math.floor(fx)), j = Math.min(n - 1, Math.floor(fy)), s = fx - i, t = fy - j;
  const a = j * m + i, b = a + 1, c = a + m, d = c + 1;
  // Above the diagonal a-d the triangle is [a, b, d]; below it [a, d, c].
  if (s >= t) return [mx[a] + (mx[b] - mx[a]) * s + (mx[d] - mx[b]) * t, my[a] + (my[b] - my[a]) * s + (my[d] - my[b]) * t];
  return [mx[a] + (mx[d] - mx[c]) * s + (mx[c] - mx[a]) * t, my[a] + (my[d] - my[c]) * s + (my[c] - my[a]) * t];
}

const PARTS = [['the upper left', 'the top', 'the upper right'], ['the left side', 'the middle', 'the right side'], ['the lower left', 'the bottom', 'the lower right']];
/**
 * Whether the fit folds the image over on itself: the mesh's triangles must all keep the one way round (pixel y
 * runs down and Mercator y up, so a sound map turns every triangle the same way); those that come out turned the
 * other way, or flat, are where the map is folded. null for a sound mesh; else { triangles, of, pixel: [x, y] (the
 * middle of the folded part, on the image), box: [x0, y0, x1, y1], part: 'the upper left' … (of the image, in words) }.
 * A straight fit (Helmert, affine) cannot fold: its two triangles always agree.
 */
export function foldOver(mesh) {
  const { n, sx, sy, mx, my, width, height } = mesh, tris = trianglesOf(n), count = tris.length / 3;
  const sign = new Int8Array(count);
  let pos = 0, neg = 0;
  for (let t = 0; t < count; t++) {
    const a = tris[3 * t], b = tris[3 * t + 1], c = tris[3 * t + 2];
    const area = (mx[b] - mx[a]) * (my[c] - my[a]) - (my[b] - my[a]) * (mx[c] - mx[a]);
    sign[t] = area > 0 ? 1 : area < 0 ? -1 : 0;   // a number that is not one (NaN) is neither: counted as folded
    if (sign[t] > 0) pos++; else if (sign[t] < 0) neg++;
  }
  const sound = pos >= neg ? 1 : -1;
  let bad = 0, cx = 0, cy = 0, x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let t = 0; t < count; t++) {
    if (sign[t] === sound) continue;
    bad++;
    for (let k = 0; k < 3; k++) {
      const v = tris[3 * t + k];
      cx += sx[v] / 3; cy += sy[v] / 3;
      x0 = Math.min(x0, sx[v]); x1 = Math.max(x1, sx[v]); y0 = Math.min(y0, sy[v]); y1 = Math.max(y1, sy[v]);
    }
  }
  if (!bad) return null;
  const pixel = [cx / bad, cy / bad];
  const col = Math.min(2, Math.floor((pixel[0] / width) * 3)), row = Math.min(2, Math.floor((pixel[1] / height) * 3));
  return { triangles: bad, of: count, pixel, box: [x0, y0, x1, y1], part: PARTS[row][col] };
}

/** The mesh's footprint in Web Mercator: [west, south, east, north] metres, over every corner of the grid. */
export function footprint(mesh) {
  let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
  for (let k = 0; k < mesh.mx.length; k++) { w = Math.min(w, mesh.mx[k]); e = Math.max(e, mesh.mx[k]); s = Math.min(s, mesh.my[k]); n = Math.max(n, mesh.my[k]); }
  return [w, s, e, n];
}
/** The footprint as [west, south, east, north] in degrees, kept inside what Web Mercator shows. */
export function boundsOf(mesh) {
  const [w, s, e, n] = footprint(mesh), a = lonLat([w, s]), b = lonLat([e, n]);
  const lat = (v) => Math.max(-85.0511287, Math.min(85.0511287, v)), lon = (v) => Math.max(-180, Math.min(180, v));
  return [lon(a[0]), lat(a[1]), lon(b[0]), lat(b[1])];
}
/** Web Mercator metres to an image pixel, over the whole image: the square root of the ground the mesh covers over the pixels it is made from. */
export function metresPerPixel(mesh) {
  const { n, mx, my, width, height } = mesh, tris = trianglesOf(n);
  let area = 0;
  for (let t = 0; t < tris.length; t += 3) {
    const a = tris[t], b = tris[t + 1], c = tris[t + 2];
    area += Math.abs((mx[b] - mx[a]) * (my[c] - my[a]) - (my[b] - my[a]) * (mx[c] - mx[a])) / 2;
  }
  return Math.sqrt(area / (width * height));
}
/**
 * The zooms that may be asked for this image: { natural, nearest, max, min, choices }. `natural` is the zoom (not
 * whole) at which one output pixel is one image pixel; `nearest` the whole zoom nearest it, the one offered first;
 * `max` the most that may be asked, the first whole zoom ABOVE natural (so the image is never drawn at more than
 * twice its own detail), and never above ZOOM_LIMIT; `choices` the whole zooms offered, the highest first.
 */
export function zoomChoice(mesh) {
  const res = metresPerPixel(mesh);
  if (!(res > 0) || !Number.isFinite(res)) return null;
  const natural = Math.log2((2 * EXT) / TILE / res), clamp = (z) => Math.max(0, Math.min(ZOOM_LIMIT, z));
  const nearest = clamp(Math.round(natural)), max = clamp(Math.floor(natural) + 1), min = Math.max(0, nearest - 5);
  const choices = [];
  for (let z = max; z >= min; z--) choices.push(z);
  return { natural, nearest, max, min, choices, metresPerPixel: res };
}

/**
 * The tiles the image covers at zoom `z`, and at every zoom below it down to 0 (each lower tile is made from the
 * four above it): { z, res, vx, vy, tris, leaves, levels, total, exact }.
 *   vx, vy   the mesh's corners in output pixels at zoom z;
 *   tris     trianglesOf(n);
 *   leaves   Map of a tile's key (keyOf(x, y, z)) to the numbers of the triangles that touch it, at zoom z;
 *   levels   levels[k]: the Set of keys of the tiles at zoom k;
 *   total    how many tiles in all.
 * A triangle is given to exactly the tiles it touches (grown by a pixel), row by row, so no empty tile is made.
 * Counted first by area: when that says more than four times `limit` the tiles are not listed, and the answer is
 * { z, res, total (about), exact: false, over: true }: enough to refuse, and to say by how much.
 */
export function tilePlan(mesh, z, { limit = MAX_TILES } = {}) {
  const res = resolutionAt(z), { n, mx, my } = mesh, count = mx.length, world = 2 ** z;
  const vx = new Float64Array(count), vy = new Float64Array(count);
  for (let k = 0; k < count; k++) { vx[k] = (mx[k] + EXT) / res; vy[k] = (EXT - my[k]) / res; }
  const tris = trianglesOf(n);
  let area = 0;
  for (let t = 0; t < tris.length; t += 3) {
    const a = tris[t], b = tris[t + 1], c = tris[t + 2];
    area += Math.abs((vx[b] - vx[a]) * (vy[c] - vy[a]) - (vy[b] - vy[a]) * (vx[c] - vx[a])) / 2;
  }
  const rough = Math.ceil(((area / (TILE * TILE)) * 4) / 3);
  if (!Number.isFinite(rough) || rough > 4 * limit) return { z, res, total: rough, exact: false, over: true };
  const leaves = new Map(), G = 1;
  for (let t = 0; t < tris.length; t += 3) {
    const X = [vx[tris[t]], vx[tris[t + 1]], vx[tris[t + 2]]], Y = [vy[tris[t]], vy[tris[t + 1]], vy[tris[t + 2]]];
    if (![...X, ...Y].every(Number.isFinite)) continue;
    const ty0 = Math.max(0, Math.floor((Math.min(...Y) - G) / TILE)), ty1 = Math.min(world - 1, Math.floor((Math.max(...Y) + G) / TILE));
    for (let ty = ty0; ty <= ty1; ty++) {
      // The triangle's reach across this row of tiles: its corners in the band, and where its edges cross the band's two sides.
      const top = ty * TILE - G, bottom = (ty + 1) * TILE + G;
      let lo = Infinity, hi = -Infinity;
      for (let k = 0; k < 3; k++) {
        const x0 = X[k], y0 = Y[k], x1 = X[(k + 1) % 3], y1 = Y[(k + 1) % 3];
        if (y0 >= top && y0 <= bottom) { lo = Math.min(lo, x0); hi = Math.max(hi, x0); }
        for (const line of [top, bottom]) {
          if ((y0 - line) * (y1 - line) < 0) { const x = x0 + ((line - y0) / (y1 - y0)) * (x1 - x0); lo = Math.min(lo, x); hi = Math.max(hi, x); }
        }
      }
      if (hi < lo) continue;
      const tx0 = Math.max(0, Math.floor((lo - G) / TILE)), tx1 = Math.min(world - 1, Math.floor((hi + G) / TILE));
      for (let tx = tx0; tx <= tx1; tx++) {
        const key = ty * world + tx, list = leaves.get(key);
        if (list) list.push(t / 3); else leaves.set(key, [t / 3]);
      }
    }
  }
  const levels = [];
  levels[z] = new Set(leaves.keys());
  for (let k = z - 1; k >= 0; k--) {
    const up = 2 ** (k + 1), here = 2 ** k, set = (levels[k] = new Set());
    for (const key of levels[k + 1]) { const x = key % up, y = (key - x) / up; set.add(Math.floor(y / 2) * here + Math.floor(x / 2)); }
  }
  const total = levels.reduce((s, l) => s + l.size, 0);
  return { z, res, vx, vy, tris, leaves, levels, total, exact: true, over: total > limit };
}
/** A tile's key in a plan, and back: its row times the tiles across at that zoom, plus its column. */
export const keyOf = (x, y, z) => y * 2 ** z + x;
export const tileOf = (key, z) => { const w = 2 ** z, x = key % w; return [x, (key - x) / w]; };

/**
 * What the spike measured of a tile, in Chromium on a desktop, of a generated sheet of noisy paper (results.md,
 * S2-warp): its size in bytes and the milliseconds it takes, by format. A clean scan gives smaller PNG tiles; the
 * figures are a rough guide and are said to be.
 */
export const MEASURED = Object.freeze({ png: { bytes: 86000, ms: 6 }, webp: { bytes: 8500, ms: 9 } });
/** A browser is said to be slow at this when its first tiles take more than this many times MEASURED's time. */
export const SLOW_FACTOR = 25;
/** Roughly how large the archive will be and how long it will take: { tiles, bytes, seconds }, from the plan's count and MEASURED. */
export function estimate(plan, format = 'png', megapixels = 0) {
  const m = MEASURED[format] || MEASURED.png;
  return { tiles: plan.total, bytes: plan.total * m.bytes, seconds: (plan.total * m.ms) / 1000 + megapixels * 0.015 };
}

/**
 * The raster a fit that bends is shown as on the world map: a picture whose sides run east and north in Web
 * Mercator, covering the mesh's footprint, the image warped into it through the same mesh as the tiles. Its long
 * side is at most `max` pixels, and no more than the copy of the image shown has to give (`pw` by `ph`, the copy's
 * size). Returns { width, height, res (Web Mercator metres to one of its pixels), west, north, corners } with
 * corners as [longitude, latitude], clockwise from the top left (what MapLibre's image and canvas sources take);
 * null when the footprint is not a place Web Mercator can show.
 */
export function previewPlan(mesh, pw, ph, max = PREVIEW_MAX) {
  const [w, s, e, n] = footprint(mesh);
  if (![w, s, e, n].every(Number.isFinite) || !(e > w) || !(n > s) || Math.abs(n) > EXT || Math.abs(s) > EXT || Math.abs(w) > 2 * EXT || Math.abs(e) > 2 * EXT) return null;
  const own = metresPerPixel(mesh) * Math.max(mesh.width / pw, mesh.height / ph);
  const res = Math.max(own, Math.max(e - w, n - s) / max);
  if (!(res > 0)) return null;
  const width = Math.max(1, Math.min(max, Math.ceil((e - w) / res))), height = Math.max(1, Math.min(max, Math.ceil((n - s) / res)));
  const east = w + width * res, south = n - height * res;
  return { width, height, res, west: w, north: n, corners: [lonLat([w, n]), lonLat([east, n]), lonLat([east, south]), lonLat([w, south])] };
}

/**
 * One triangle of the image drawn where it lands: `S` its corners on the picture being drawn FROM ([x0, y0, x1, y1,
 * x2, y2], in that picture's own pixels), `D` where they land on the canvas being drawn to (in its pixels). The
 * drawing is clipped to the triangle grown outward (see GROW; so that neighbours overlap and no seam shows),
 * and only the part of the source the canvas can show is drawn. `g` is the canvas's 2D context, `cw` by `ch` its
 * size, `iw` by `ih` the source's. Returns false for a triangle with no area, which is not drawn.
 */
export function drawTriangle(g, img, S, D, iw, ih, cw, ch, grow = GROW) {
  const X0 = S[0], Y0 = S[1], X1 = S[2], Y1 = S[3], X2 = S[4], Y2 = S[5], U0 = D[0], V0 = D[1], U1 = D[2], V1 = D[3], U2 = D[4], V2 = D[5];
  const den = (X1 - X0) * (Y2 - Y0) - (X2 - X0) * (Y1 - Y0);
  const twice = Math.abs((U1 - U0) * (V2 - V0) - (U2 - U0) * (V1 - V0));
  if (!den || !twice || !Number.isFinite(den) || !Number.isFinite(twice)) return false;
  // The affine map of the source triangle onto the destination one.
  const m11 = ((U1 - U0) * (Y2 - Y0) - (U2 - U0) * (Y1 - Y0)) / den, m12 = ((U2 - U0) * (X1 - X0) - (U1 - U0) * (X2 - X0)) / den;
  const m21 = ((V1 - V0) * (Y2 - Y0) - (V2 - V0) * (Y1 - Y0)) / den, m22 = ((V2 - V0) * (X1 - X0) - (V1 - V0) * (X2 - X0)) / den;
  const e = U0 - m11 * X0 - m12 * Y0, f = V0 - m21 * X0 - m22 * Y0, det = m11 * m22 - m12 * m21;
  if (!det) return false;
  const cx = (U0 + U1 + U2) / 3, cy = (V0 + V1 + V2) / 3;
  const per = Math.hypot(U1 - U0, V1 - V0) + Math.hypot(U2 - U1, V2 - V1) + Math.hypot(U0 - U2, V0 - V2);
  const k = 1 + grow / (twice / per);                           // twice / per is the radius of the circle inside the triangle
  // The part of the source to draw: where the canvas falls on it, within the triangle's own box (each grown by two pixels).
  const back = (px, py) => [((px - e) * m22 - (py - f) * m12) / det, ((py - f) * m11 - (px - e) * m21) / det];
  const q = [back(0, 0), back(cw, 0), back(0, ch), back(cw, ch)];
  const rx0 = Math.max(0, Math.floor(Math.max(Math.min(q[0][0], q[1][0], q[2][0], q[3][0]), Math.min(X0, X1, X2)) - 2));
  const ry0 = Math.max(0, Math.floor(Math.max(Math.min(q[0][1], q[1][1], q[2][1], q[3][1]), Math.min(Y0, Y1, Y2)) - 2));
  const rx1 = Math.min(iw, Math.ceil(Math.min(Math.max(q[0][0], q[1][0], q[2][0], q[3][0]), Math.max(X0, X1, X2)) + 2));
  const ry1 = Math.min(ih, Math.ceil(Math.min(Math.max(q[0][1], q[1][1], q[2][1], q[3][1]), Math.max(Y0, Y1, Y2)) + 2));
  if (!(rx1 > rx0) || !(ry1 > ry0)) return false;
  g.save();
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.beginPath();
  g.moveTo(cx + (U0 - cx) * k, cy + (V0 - cy) * k); g.lineTo(cx + (U1 - cx) * k, cy + (V1 - cy) * k); g.lineTo(cx + (U2 - cx) * k, cy + (V2 - cy) * k);
  g.closePath(); g.clip();
  g.setTransform(m11, m21, m12, m22, e, f);
  g.drawImage(img, rx0, ry0, rx1 - rx0, ry1 - ry0, rx0, ry0, rx1 - rx0, ry1 - ry0);
  g.restore();
  return true;
}
/**
 * Some of the mesh's triangles drawn on a canvas: `list` their numbers (all of them when not given), `dx`, `dy` the
 * mesh's corners in the canvas's own pixels (Float64Arrays, as vx and vy of a plan less the canvas's corner),
 * `scale` the source picture's pixels to one of the image's (1 for the image itself; less for the smaller copy
 * shown). Returns how many were drawn.
 */
export function drawMesh(g, img, mesh, tris, dx, dy, { list = null, ox = 0, oy = 0, scaleX = 1, scaleY = 1, iw, ih, cw, ch, from = 0, to = null, grow = GROW } = {}) {
  const { sx, sy } = mesh, end = to ?? (list ? list.length : tris.length / 3);
  let drawn = 0;
  for (let i = from; i < end; i++) {
    const t = 3 * (list ? list[i] : i), a = tris[t], b = tris[t + 1], c = tris[t + 2];
    if (drawTriangle(g, img, [sx[a] * scaleX, sy[a] * scaleY, sx[b] * scaleX, sy[b] * scaleY, sx[c] * scaleX, sy[c] * scaleY],
      [dx[a] - ox, dy[a] - oy, dx[b] - ox, dy[b] - oy, dx[c] - ox, dy[c] - oy], iw, ih, cw, ch, grow)) drawn++;
  }
  return drawn;
}
