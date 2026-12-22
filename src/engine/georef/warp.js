// The map-image tool, the warp (slice 2 of docs/plans/georeference-a-map.md, 13.3; measured in the spike, 14.9):
// the image drawn where the fit puts it, by a FORWARD mesh. The image is cut into triangles; every corner of them is
// pushed through the fit's own forward transformation (pixels to Web Mercator, author.js fitPoints' `mercator`), and
// each triangle is drawn where its three corners land. That is the same transformation every other output of the
// tool uses, so the picture agrees with the numbers; the backward transformation of the fitting library is never
// used (it is not the inverse of the forward one).
//
// A straight fit (Helmert, affine) is two triangles, which are exact. A fit that bends is MEASURED: the image starts
// as BENT_MESH by BENT_MESH cells, and any cell where the triangles are further from the fit than a quarter of an
// image pixel on the ground (half an output pixel at the most detailed zoom ever offered), at the places looked at
// or at a control point inside it, is cut in four, again and again, down to MESH_DEPTH halvings and MESH_CELLS cells.
// A fit that still cannot be drawn that truly is said to be so (`mesh.short`), and no tiles are made of it. (A fixed
// grid was not enough: two control points close together and at odds bend the map sharply between them, and a
// 64-cell grid put control points up to 13 output pixels from the fit while the page said it passed through them.)
//
// Pure, and with no import: the page uses it for what it shows of a thin plate spline (previewPlan, drawMesh) and for
// the fold-over check, and the worker that makes the web map tiles (src/georef/tiler.worker.js) for its tiles, so
// that what is seen and what is written are one drawing. drawTriangle takes a canvas's 2D context from its caller.
//
//   forwardMesh(f, n?)     { n, width, height, sx, sy, mx, my, tris, … }: the triangles' corners on the image and in Web Mercator
//   foldOver(mesh)         null, or where the fit folds the image over on itself (the triangles turned over, and the fit's own turning near its control points)
//   beyondWorld(mesh)      null, or how much of the image the fit puts past the edge of the Web Mercator world, and on which sides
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
/** Cells across and down that a fit that bends STARTS from (the spike: under half a pixel from 32 for a gentle bend); each is cut finer where the fit asks. A straight fit needs one cell: two triangles are exact. */
export const BENT_MESH = 32;
/** How many times a cell may be cut in four, and how many cells there may be in all: beyond either the fit is said not to be drawable truly. */
export const MESH_DEPTH = 7, MESH_CELLS = 20000;
/** How far the triangles may be from the fit, as a part of an image pixel's size on the ground: a quarter, which is at most half an output pixel at the most detailed zoom offered (never more than twice the image's own detail). */
export const MESH_TOLERANCE = 0.25;
/** The longest side, in pixels, of the raster a bent fit is shown as on the world map. */
export const PREVIEW_MAX = 4096;
/**
 * In the tool's folder of the browser's private storage, the two files of one run of the tile maker, named by the
 * run's own id (so that two tabs never write, or remove, each other's): the archive as offered, and the tiles put
 * away while it is made. RUN_FILE reads such a name back: [, id, kind]. LEGACY are the names an earlier build used.
 */
export const runFiles = (id) => ({ archive: `tiles-${id}.pmtiles`, spool: `tiles-${id}.spool` });
/** The GeoTIFF of a run of the GeoTIFF maker (src/georef/geotiff-panel.js): its own file, named by its own id, swept as the others are. */
export const geotiffFile = (id) => `tiles-${id}.tif`;
export const RUN_FILE = /^tiles-([a-z0-9]{6,32})\.(pmtiles|spool|tif)$/, LEGACY_FILES = Object.freeze(['tiles.pmtiles', 'tiles.spool']);
/**
 * How much of the start of an archive its checksum is taken over: the header and the root directory (which PMTiles
 * keeps within these bytes), and whatever of the metadata follows them there. They say where every tile is and how
 * long, so an archive that has been replaced by another, or cut short, does not have the same.
 */
export const HEAD_SPAN = 16384;
/** The checksum of an archive's start: `read(offset, length)` gives its bytes (may be a promise), `size` its length, `digest(bytes)` a SHA-256. */
export async function headChecksum(read, size, digest) {
  return digest(new Uint8Array(await read(0, Math.min(HEAD_SPAN, size))));
}

const A = 6378137, EXT = Math.PI * A, R2D = 180 / Math.PI;
/** Half the width of the Web Mercator world in metres (the east and north limits of EPSG:3857). */
export const EXT_METRES = EXT;
/** Web Mercator metres to [longitude, latitude]. */
export const lonLat = ([x, y]) => [(x / A) * R2D, (Math.PI / 2 - 2 * Math.atan(Math.exp(-y / A))) * R2D];
/** Metres of Web Mercator to an output pixel at zoom z. */
export const resolutionAt = (z) => (2 * EXT) / TILE / 2 ** z;

/** How many cells across and down the image is cut into for a fit: one for a straight fit, BENT_MESH for one that bends. */
export const meshSize = (f) => (f.affine ? 1 : BENT_MESH);

/**
 * The way round a sound map of these control points turns a triangle: the sign (1 or -1) of the best straight map of
 * them (least squares), which a fold in one part of the image does not change. -1 for a map with north up (pixel y
 * runs down, Mercator y up); 1 for a mirrored one, which is not a fold. null when the points do not say.
 */
function soundTurn(f) {
  const px = f.pixels;
  if (!Array.isArray(px) || px.length < 3) return null;
  const m = px.map((p) => f.mercator(p)), n = px.length;
  const cx = px.reduce((a, p) => a + p[0], 0) / n, cy = px.reduce((a, p) => a + p[1], 0) / n, cu = m.reduce((a, p) => a + p[0], 0) / n, cv = m.reduce((a, p) => a + p[1], 0) / n;
  let xu = 0, yu = 0, xv = 0, yv = 0;
  for (let i = 0; i < n; i++) { const x = px[i][0] - cx, y = px[i][1] - cy, u = m[i][0] - cu, v = m[i][1] - cv; xu += x * u; yu += y * u; xv += x * v; yv += y * v; }
  const det = xu * yv - yu * xv;
  return det > 0 ? 1 : det < 0 ? -1 : null;
}
/**
 * Where the fit ITSELF turns the map over near its control points, whatever the triangles show: at each control
 * point, on a ring round it a third of the way to its nearest neighbour (eight places, the first towards that
 * neighbour) and half way to that neighbour, the fit's own turning (the sign of its Jacobian, by a small step) is
 * compared with the sound one. A fold between two close points at odds is smaller than any fixed triangle; it is here
 * that it shows. Returns the places turned over, as image pixels.
 */
function turnedPlaces(f, sound) {
  const px = f.pixels, out = [];
  if (!sound || !Array.isArray(px) || px.length < 2) return out;
  const { width, height } = f;
  const turn = (x, y, e) => {
    const o = f.mercator([x, y]), a = f.mercator([x + e, y]), b = f.mercator([x, y + e]);
    const det = (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    return det > 0 ? 1 : det < 0 ? -1 : 0;
  };
  for (let i = 0; i < px.length; i++) {
    let d = Infinity, to = null;
    for (let k = 0; k < px.length; k++) { if (k === i) continue; const r = Math.hypot(px[k][0] - px[i][0], px[k][1] - px[i][1]); if (r < d) { d = r; to = px[k]; } }
    if (!(d > 0) || !Number.isFinite(d)) continue;
    const e = Math.max(0.05, Math.min(1, d / 24)), a0 = Math.atan2(to[1] - px[i][1], to[0] - px[i][0]);
    const places = [[px[i][0], px[i][1]], [(px[i][0] + to[0]) / 2, (px[i][1] + to[1]) / 2]];
    for (let k = 0; k < 8; k++) places.push([px[i][0] + (d / 3) * Math.cos(a0 + (k * Math.PI) / 4), px[i][1] + (d / 3) * Math.sin(a0 + (k * Math.PI) / 4)]);
    for (const [x, y] of places) { if (x < 0 || y < 0 || x > width || y > height) continue; if (turn(x, y, e) !== sound) out.push([x, y]); }
  }
  return out;
}

/**
 * The forward mesh of the fit `f` (what author.js's fitPoints or assess gave): the triangles' corners on the image
 * (sx, sy, in image pixels), where the fit puts each (mx, my, Web Mercator metres), and the triangles (tris: corner
 * numbers, three to a triangle, every one the same way round on the image).
 * - With `n` given: a plain grid of n by n cells, two triangles to a cell (a straight fit's is n = 1).
 * - Without: one cell for a straight fit; for a fit that bends, the measured mesh (see the top of this file):
 *   `n` is then BENT_MESH, `cells` how many cells it came to, `depth` the most any was cut, `worst` the largest
 *   distance found between triangles and fit (output pixels at the most detailed zoom that may be asked) and
 *   `short`, when the limits were met first, { error (the same), pixel: [x, y] } of the worst place: null otherwise.
 * `sound` is the way round a sound map turns a triangle and `turned` the places near control points where the fit
 * itself is turned over (both for foldOver). `limits` ({ depth, cells }) lowers MESH_DEPTH and MESH_CELLS, for the
 * tests of what is said when they are met; `limits.turned`, when given, is `turned` already worked out for this fit
 * (by an earlier mesh of it: omit.js looks at a plain grid first), so that it is not worked out twice.
 */
export function forwardMesh(f, n = null, limits = {}) {
  if (n === null && !f.affine) return measuredMesh(f, limits);
  n ??= 1;
  const { width, height } = f, m = n + 1;
  const sx = new Float64Array(m * m), sy = new Float64Array(m * m), mx = new Float64Array(m * m), my = new Float64Array(m * m);
  for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) {
    const k = j * m + i, u = (i * width) / n, v = (j * height) / n, p = f.mercator([u, v]);
    sx[k] = u; sy[k] = v; mx[k] = p[0]; my[k] = p[1];
  }
  const sound = f.affine ? null : soundTurn(f);
  return { n, width, height, sx, sy, mx, my, tris: trianglesOf(n), cells: n * n, depth: 0, worst: null, short: null, sound, turned: f.affine ? [] : limits.turned ?? turnedPlaces(f, sound), of: f.of ?? null, fit: f.fit ?? null };
}
/** The measured mesh of a fit that bends: see forwardMesh and the top of this file. */
function measuredMesh(f, limits = {}) {
  const maxDepth = Math.min(MESH_DEPTH, limits.depth ?? MESH_DEPTH), maxCells = Math.min(MESH_CELLS, limits.cells ?? MESH_CELLS);
  const { width, height } = f, n = BENT_MESH, U = 4 << MESH_DEPTH, L = n * U, row = L + 1;
  const ids = new Map(), sx = [], sy = [], mx = [], my = [];
  // The fit at a place of the lattice (L steps across and down the image), worked out once.
  const at = (i, j) => {
    const key = j * row + i;
    let k = ids.get(key);
    if (k === undefined) { const u = (i * width) / L, v = (j * height) / L, p = f.mercator([u, v]); k = sx.length; sx.push(u); sy.push(v); mx.push(p[0]); my.push(p[1]); ids.set(key, k); }
    return k;
  };
  // The image's size on the ground, from the cells it starts as: what a pixel is, and so what "too far" is.
  let area = 0;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const a = at(i * U, j * U), b = at((i + 1) * U, j * U), c = at(i * U, (j + 1) * U), d = at((i + 1) * U, (j + 1) * U);
    area += (Math.abs((mx[b] - mx[a]) * (my[d] - my[a]) - (my[b] - my[a]) * (mx[d] - mx[a])) + Math.abs((mx[d] - mx[a]) * (my[c] - my[a]) - (my[d] - my[a]) * (mx[c] - mx[a]))) / 2;
  }
  const mpp = Math.sqrt(area / (width * height));
  if (!(mpp > 0) || !Number.isFinite(mpp)) return forwardMesh(f, n, limits);
  const tol = MESH_TOLERANCE * mpp, perPixel = mpp / 2;   // perPixel: an output pixel at the most detailed zoom that may be asked is at least this
  const RING = [[0, 0], [2, 0], [4, 0], [4, 2], [4, 4], [2, 4], [0, 4], [0, 2]];   // a cell's corners and the middles of its sides, in quarters of its side, clockwise from the top left
  /** How far the cell's triangles (its centre to its corners and the middles of its sides) are from the fit: half way along each of those eight lines, and at each control point inside it. */
  const miss = (i, j, s, inside) => {
    const q = s / 4, c = at(i + 2 * q, j + 2 * q), ring = RING.map(([a, b]) => at(i + a * q, j + b * q));
    let worst = 0;
    for (let k = 0; k < 8; k++) {
      const r = ring[k], h = at(i + ((RING[k][0] + 2) / 2) * q, j + ((RING[k][1] + 2) / 2) * q);
      const e = Math.hypot(mx[h] - (mx[c] + mx[r]) / 2, my[h] - (my[c] + my[r]) / 2);
      if (!(e <= worst)) worst = e;                       // a number that is not one counts as the worst there can be
    }
    for (const p of inside) {
      const t = f.mercator(p);
      let best = Infinity;
      for (let k = 0; k < 8; k++) {
        const a = ring[k], b = ring[(k + 1) % 8];
        const den = (sx[a] - sx[c]) * (sy[b] - sy[c]) - (sx[b] - sx[c]) * (sy[a] - sy[c]);
        if (!den) continue;
        const wa = ((p[0] - sx[c]) * (sy[b] - sy[c]) - (sx[b] - sx[c]) * (p[1] - sy[c])) / den, wb = ((sx[a] - sx[c]) * (p[1] - sy[c]) - (p[0] - sx[c]) * (sy[a] - sy[c])) / den;
        if (wa < -1e-9 || wb < -1e-9 || wa + wb > 1 + 1e-9) continue;
        best = Math.hypot(mx[c] + wa * (mx[a] - mx[c]) + wb * (mx[b] - mx[c]) - t[0], my[c] + wa * (my[a] - my[c]) + wb * (my[b] - my[c]) - t[1]);
        break;
      }
      if (best !== Infinity && !(best <= worst)) worst = best;
    }
    return Number.isNaN(worst) ? Infinity : worst;
  };
  // Each control point goes to the cell it is in (one on a line between two, to both).
  const pixels = Array.isArray(f.pixels) ? f.pixels : [];
  const within = (list, i, j, s) => list.filter((p) => p[0] >= (i * width) / L && p[0] <= ((i + s) * width) / L && p[1] >= (j * height) / L && p[1] <= ((j + s) * height) / L);
  let queue = [];
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) queue.push([i * U, j * U, U, 0, within(pixels, i * U, j * U, U)]);
  const leaves = [];
  let worst = 0, worstAt = null, depth = 0;
  while (queue.length) {
    const next = [];
    for (let k = 0; k < queue.length; k++) {
      const [i, j, s, d, inside] = queue[k], e = miss(i, j, s, inside);
      // Cut in four while it is too far from the fit, and while the limits allow (the cells there are, those still to look at, and three more).
      if (e > tol && d < maxDepth && leaves.length + (queue.length - k - 1) + next.length + 4 <= maxCells) {
        const h = s / 2;
        for (const [a, b] of [[0, 0], [h, 0], [0, h], [h, h]]) next.push([i + a, j + b, h, d + 1, inside.length ? within(inside, i + a, j + b, h) : inside]);
        continue;
      }
      leaves.push(i, j, s);
      if (d > depth) depth = d;
      if (e > worst) { worst = e; worstAt = [((i + s / 2) * width) / L, ((j + s / 2) * height) / L]; }
    }
    queue = next;
  }
  // The triangles: each cell a fan from its centre round its edge, through every place of the edge that the fit was
  // worked out at, so that a cell beside smaller ones shares their corners and no gap opens between them.
  const tris = [];
  const between = (i0, j0, i1, j1, out) => {
    if (Math.abs(i1 - i0) + Math.abs(j1 - j0) < 2) return;
    const im = (i0 + i1) / 2, jm = (j0 + j1) / 2, k = ids.get(jm * row + im);
    if (k === undefined) return;
    between(i0, j0, im, jm, out); out.push(k); between(im, jm, i1, j1, out);
  };
  for (let l = 0; l < leaves.length; l += 3) {
    const i = leaves[l], j = leaves[l + 1], s = leaves[l + 2], c = at(i + s / 2, j + s / 2), ring = [];
    const corners = [[i, j], [i + s, j], [i + s, j + s], [i, j + s]];
    for (let k = 0; k < 4; k++) { const [a0, b0] = corners[k], [a1, b1] = corners[(k + 1) % 4]; ring.push(at(a0, b0)); between(a0, b0, a1, b1, ring); }
    for (let k = 0; k < ring.length; k++) tris.push(c, ring[k], ring[(k + 1) % ring.length]);
  }
  const sound = soundTurn(f), error = worst / perPixel;
  return { n, width, height, sx: Float64Array.from(sx), sy: Float64Array.from(sy), mx: Float64Array.from(mx), my: Float64Array.from(my), tris: Uint32Array.from(tris),
    cells: leaves.length / 3, depth, worst: error, short: worst > tol ? { error, pixel: worstAt } : null, sound, turned: limits.turned ?? turnedPlaces(f, sound), of: f.of ?? null, fit: f.fit ?? null };
}
/** A plain grid's triangles as corner numbers, three to a triangle, two triangles to a cell: [a, b, d] and [a, d, c] of a cell a b / c d. */
export function trianglesOf(n) {
  const out = new Uint32Array(n * n * 6), m = n + 1;
  let o = 0;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const a = j * m + i, b = a + 1, c = a + m, d = c + 1;
    out[o++] = a; out[o++] = b; out[o++] = d; out[o++] = a; out[o++] = d; out[o++] = c;
  }
  return out;
}
/** Where the mesh puts image pixel (u, v), in Web Mercator: the triangle it falls in, its corners weighed. What the drawing shows at that pixel. Every triangle is looked at: for the checks, not for drawing. */
export function meshAt(mesh, [u, v]) {
  const { sx, sy, mx, my, tris, width, height } = mesh;
  const x = Math.min(width, Math.max(0, u)), y = Math.min(height, Math.max(0, v));
  let best = null, least = -Infinity;
  for (let t = 0; t < tris.length; t += 3) {
    const a = tris[t], b = tris[t + 1], c = tris[t + 2];
    const den = (sx[b] - sx[a]) * (sy[c] - sy[a]) - (sx[c] - sx[a]) * (sy[b] - sy[a]);
    if (!den) continue;
    const wb = ((x - sx[a]) * (sy[c] - sy[a]) - (sx[c] - sx[a]) * (y - sy[a])) / den, wc = ((sx[b] - sx[a]) * (y - sy[a]) - (x - sx[a]) * (sy[b] - sy[a])) / den;
    const low = Math.min(wb, wc, 1 - wb - wc);
    if (low > least) { least = low; best = [mx[a] + wb * (mx[b] - mx[a]) + wc * (mx[c] - mx[a]), my[a] + wb * (my[b] - my[a]) + wc * (my[c] - my[a])]; if (low >= 0) break; }
  }
  return best;
}

const PARTS = [['the upper left', 'the top', 'the upper right'], ['the left side', 'the middle', 'the right side'], ['the lower left', 'the bottom', 'the lower right']];
/**
 * Whether the fit folds the image over on itself. A sound map turns every triangle of the mesh the one way round
 * (`mesh.sound`: the way the best straight map of the control points turns them, so that a fold over MORE than half
 * of the image is still called by its name; where the points do not say, the way most triangles turn); those that
 * come out turned the other way, or flat, are folded. To them are added the places near control points where the
 * fit itself is turned over (`mesh.turned`): a fold smaller than a triangle.
 * null for a sound mesh; else { triangles, of, places (of mesh.turned), pixel: [x, y] (the middle of the folded
 * part, on the image), box: [x0, y0, x1, y1], part: 'the upper left' … (of the image, in words), share (how much of
 * the image, by its own area, the turned triangles are) and most (true when that is more than half) }. A straight fit (Helmert, affine) cannot fold: its two
 * triangles always agree; and a mirrored map is not a fold.
 */
export function foldOver(mesh) {
  const { sx, sy, mx, my, width, height, tris } = mesh, count = tris.length / 3;
  const sign = new Int8Array(count);
  let pos = 0, neg = 0;
  for (let t = 0; t < count; t++) {
    const a = tris[3 * t], b = tris[3 * t + 1], c = tris[3 * t + 2];
    const area = (mx[b] - mx[a]) * (my[c] - my[a]) - (my[b] - my[a]) * (mx[c] - mx[a]);
    sign[t] = area > 0 ? 1 : area < 0 ? -1 : 0;   // a number that is not one (NaN) is neither: counted as folded
    if (sign[t] > 0) pos++; else if (sign[t] < 0) neg++;
  }
  const sound = mesh.sound || (pos >= neg ? 1 : -1);
  let bad = 0, n = 0, cx = 0, cy = 0, x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, area = 0;
  const add = (x, y) => { cx += x; cy += y; n++; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); };
  for (let t = 0; t < count; t++) {
    if (sign[t] === sound) continue;
    bad++;
    const a = tris[3 * t], b = tris[3 * t + 1], c = tris[3 * t + 2];
    area += Math.abs((sx[b] - sx[a]) * (sy[c] - sy[a]) - (sy[b] - sy[a]) * (sx[c] - sx[a])) / 2;
    for (let k = 0; k < 3; k++) { const v = tris[3 * t + k]; add(sx[v], sy[v]); }
  }
  const turned = mesh.turned || [];
  for (const [x, y] of turned) add(x, y);
  if (!n) return null;
  const pixel = [cx / n, cy / n];
  const col = Math.min(2, Math.floor((pixel[0] / width) * 3)), row = Math.min(2, Math.floor((pixel[1] / height) * 3));
  const share = area / (width * height);
  return { triangles: bad, of: count, places: turned.length, pixel, box: [x0, y0, x1, y1], part: PARTS[row][col], share, most: share > 0.5 };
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
const beyondOf = new WeakMap();
/**
 * How much of the image lies past the edge of the Web Mercator world (180 degrees east and west, 85.05 north and south), where no tile and no
 * north-up raster can hold it: { share (of the image, by its own area), sides: some of 'west', 'east', 'south', 'north' }, or null when nothing
 * does, or less than a pixel. Worked out once for a mesh.
 */
export function beyondWorld(mesh) {
  if (beyondOf.has(mesh)) return beyondOf.get(mesh);
  const { sx, sy, mx, my, tris, width, height } = mesh, [w, s, e, n] = footprint(mesh), slack = metresPerPixel(mesh);
  const sides = [w < -EXT - slack && 'west', e > EXT + slack && 'east', s < -EXT - slack && 'south', n > EXT + slack && 'north'].filter(Boolean);
  let out = null;
  if (sides.length) {
    const areaOf = (ps) => { let a = 0; for (let i = 0; i < ps.length; i++) { const p = ps[i], q = ps[(i + 1) % ps.length]; a += p[0] * q[1] - q[0] * p[1]; } return Math.abs(a) / 2; };
    let inside = 0;
    for (let t = 0; t < tris.length; t += 3) {
      const k = [tris[t], tris[t + 1], tris[t + 2]], own = areaOf(k.map((i) => [sx[i], sy[i]])), whole = k.map((i) => [mx[i], my[i]]), all = areaOf(whole);
      // The triangle where it lands, cut at each edge of the world in turn; what is left of it is as much of its part of the image.
      let ps = whole;
      for (const [axis, sign] of [[0, 1], [0, -1], [1, 1], [1, -1]]) {
        const kept = [], d = (p) => EXT - sign * p[axis];
        for (let i = 0; i < ps.length; i++) {
          const p = ps[i], q = ps[(i + 1) % ps.length], a = d(p), b = d(q);
          if (a >= 0) kept.push(p);
          if ((a < 0) !== (b < 0)) kept.push([p[0] + (a / (a - b)) * (q[0] - p[0]), p[1] + (a / (a - b)) * (q[1] - p[1])]);
        }
        ps = kept;
      }
      if (all > 0) inside += own * (areaOf(ps) / all);
    }
    out = { share: Math.min(1, Math.max(0, 1 - inside / (width * height))), sides };
  }
  beyondOf.set(mesh, out);
  return out;
}
/** Web Mercator metres to an image pixel, over the whole image: the square root of the ground the mesh covers over the pixels it is made from. */
export function metresPerPixel(mesh) {
  const { mx, my, width, height, tris } = mesh;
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
 *   tris     the mesh's triangles;
 *   leaves   Map of a tile's key (keyOf(x, y, z)) to the numbers of the triangles that touch it, at zoom z;
 *   levels   levels[k]: the Set of keys of the tiles at zoom k;
 *   total    how many tiles in all.
 * A triangle is given to exactly the tiles it touches (grown by a pixel), row by row, so no empty tile is made.
 * Counted first by area: when that says more than four times `limit` the tiles are not listed, and the answer is
 * { z, res, total (about), exact: false, over: true }: enough to refuse, and to say by how much.
 */
export function tilePlan(mesh, z, { limit = MAX_TILES } = {}) {
  const res = resolutionAt(z), { mx, my, tris } = mesh, count = mx.length, world = 2 ** z;
  const vx = new Float64Array(count), vy = new Float64Array(count);
  for (let k = 0; k < count; k++) { vx[k] = (mx[k] + EXT) / res; vy[k] = (EXT - my[k]) / res; }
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
/**
 * What was measured of the GeoTIFF maker (src/georef/geotiff.worker.js), in Chromium on a desktop, by the 33 megapixel scan of
 * DEVELOPERS.md: for the image as it is, per megapixel (its size, its seconds); for the warped raster, per tile of 256 by 256
 * (its size, its milliseconds). A guide, said to be.
 */
export const MEASURED_TIFF = Object.freeze({ flat: { bytes: 1520000, ms: 165 }, warped: { bytes: 105000, ms: 14 } });
/**
 * The most a tile can take, by kind, for the room the browser must have BEFORE a run (the archive is written twice over: the tiles put away,
 * then the archive made of them). PNG: an incompressible 256 by 256 RGBA tile is 262,144 bytes and a measured one of random noise 226,000 (Chromium and
 * Firefox), so 270,000 holds any. WebP at quality 0.8: random noise measured 46,000 (both), so 70,000.
 */
export const WORST_TILE = Object.freeze({ png: 270000, webp: 70000 });
/** The storage a run of the tile maker needs in the worst case: its tiles twice over (spool and archive). */
export const roomNeeded = (plan, format = 'png') => 2 * plan.total * (WORST_TILE[format] || WORST_TILE.png);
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
