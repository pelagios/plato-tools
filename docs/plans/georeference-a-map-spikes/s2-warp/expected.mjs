// node expected.mjs size fit z  -> JSON of expected output pixel positions (absolute, at zoom z) for the held-out check points
import fs from 'node:fs';
import { GcpTransformer } from '@allmaps/transform';
const [size, fitName, zs] = process.argv.slice(2); const z = +zs;
const A = 6378137, D2R = Math.PI / 180, EXT = Math.PI * A;
const toMerc = ([lon, lat]) => [A * lon * D2R, A * Math.log(Math.tan(Math.PI / 4 + 0.5 * lat * D2R))];
const T = JSON.parse(fs.readFileSync(`img/s${size}.json`));
const tr = new GcpTransformer(T.controls.map(c => ({ resource: [c.u, c.v], geo: toMerc([c.lon, c.lat]) })), fitName === 'tps' ? 'thinPlateSpline' : 'helmert');
const res = 2 * EXT / 256 / 2 ** z, px = (m) => [(m[0] + EXT) / res, (EXT - m[1]) / res];
const out = { W: T.W, H: T.H, z, res, checks: T.checks.map(c => ({ u: c.u, v: c.v, fit: px(tr.transformToGeo([c.u, c.v])), truth: px(toMerc([c.lon, c.lat])) })),
  controls: T.controls.map(c => ({ fit: px(tr.transformToGeo([c.u, c.v])), truth: px(toMerc([c.lon, c.lat])) })), outline: [] };
const N = 200; for (let i = 0; i < N; i++) out.outline.push(px(tr.transformToGeo([T.W * i / N, 0])));
for (let i = 0; i < N; i++) out.outline.push(px(tr.transformToGeo([T.W, T.H * i / N])));
for (let i = 0; i < N; i++) out.outline.push(px(tr.transformToGeo([T.W * (1 - i / N), T.H])));
for (let i = 0; i < N; i++) out.outline.push(px(tr.transformToGeo([0, T.H * (1 - i / N)])));
console.log(JSON.stringify(out));
