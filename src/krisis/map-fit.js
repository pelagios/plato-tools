// Krisis: where the review's small map is first looking (review-map.js), worked out apart from the map itself;
// and how two suggestions that read the same are told apart by where they are.
import { distanceKm } from '../engine/krisis/lookup.js';
/** The box round [lon, lat] points, the shorter way round the world: west may be greater than east (map.js fit). */
export function boxOf(points) {
  const xs = points.map((p) => p[0]).sort((a, b) => a - b), ys = points.map((p) => p[1]);
  let gap = xs[0] + 360 - xs.at(-1), west = xs[0], east = xs.at(-1);
  for (let i = 1; i < xs.length; i++) if (xs[i] - xs[i - 1] > gap) { gap = xs[i] - xs[i - 1]; west = xs[i]; east = xs[i - 1]; }
  return [west, Math.min(...ys), east, Math.max(...ys)];
}

/**
 * Which points the map is first fitted to. With one suggestion an ocean away, the others lie on top of one another and
 * cannot be told apart: where two or more are near the place's own point (or, with none, the first suggestion), those
 * are fitted, and the rest are named ({ far }), to be said under the map.
 */
export const NEAR_DEGREES = 8;
export function fitTo(items, own) {
  const from = own || items[0]?.at, dx = (a, b) => { const d = Math.abs(a - b) % 360; return Math.min(d, 360 - d); };
  const near = items.filter((c) => dx(c.at[0], from[0]) <= NEAR_DEGREES && Math.abs(c.at[1] - from[1]) <= NEAR_DEGREES);
  const take = near.length && near.length + (own ? 1 : 0) >= 2 ? near : items;
  return { points: [...take.map((c) => c.at), ...(own ? [own] : [])], far: items.filter((c) => !take.includes(c)).map((c) => c.n) };
}

const WAYS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
/** For each point of a list, the number (from 1) of an earlier one at the same spot, whose number on the map it would lie over: within 100 m; else 0. */
export function sameSpot(points) {
  const known = (p) => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite);
  return points.map((p, i) => (known(p) ? points.findIndex((q, k) => k < i && known(q) && distanceKm(p, q) < 0.1) + 1 : 0));
}
/** For each of [{ name, at }], where it is from the first before it of the same name: { of (its number), km, way }; null where none is, or a point is lacking. */
export function namedApart(list) {
  const known = (p) => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite);
  return list.map((x, i) => {
    const j = list.findIndex((y, k) => k < i && y.name === x.name && known(y.at));
    if (j < 0 || !known(x.at)) return null;
    const [a, b] = [list[j].at, x.at], r = Math.PI / 180, dx = (((b[0] - a[0] + 540) % 360) - 180) * Math.cos(((a[1] + b[1]) / 2) * r), dy = b[1] - a[1];
    return { of: j + 1, km: distanceKm(a, b), way: WAYS[Math.round(((Math.atan2(dx, dy) / r + 360) % 360) / 45) % 8] };
  });
}
