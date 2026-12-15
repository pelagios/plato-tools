import fs from 'node:fs';
import { reconcile, counts, times } from './lib.mjs';
import { pool, fit, hav, shuffle, square } from './common.mjs';
const L = pool.filter((_, i) => i % 2 === 0);
const HW = [5, 10, 20, 40];
const base = l => ({ query: l.label, type: 'Place', limit: 20 });
// predictions: k=3 Helmert, fixed seed (shuffle uses common.mjs rnd)
const plan = L.map(l => {
  const s = shuffle(pool.filter(x => x !== l)).slice(0, 3);
  const f = fit(s.map(x => ({ px: x.px, py: x.py, g: x.truth })), 'helmert'); const p = f([l.px, l.py]);
  // poisoned: displace control point 0 by growing offsets until prediction error >= 10 km
  let pp = null, off = 0;
  for (const km of [30, 45, 60, 90, 120]) { const bad = s.map((x, i) => i === 0 ? { ...x, truth: [x.truth[0] + km / (111.195 * Math.cos(x.truth[1] * Math.PI / 180)) * 0.8, x.truth[1] + km / 111.195 * 0.6] } : x);
    const q = fit(bad.map(x => ({ px: x.px, py: x.py, g: x.truth })), 'helmert')([l.px, l.py]); if (hav(q, l.t) >= 10000) { pp = q; off = km; break; } pp ??= q; off = km; }
  return { name: l.name, label: l.label, pred: p, err: hav(p, l.t), poison: pp, perr: hav(pp, l.t), poisonOffsetKm: off };
});
fs.writeFileSync('plan.json', JSON.stringify(plan));
const jobs = [];
for (const [i, l] of L.entries()) {
  for (const h of HW) jobs.push({ i, arm: 'B' + h, q: { ...base(l), bounds: square(plan[i].pred, h) } });
  for (const h of HW) jobs.push({ i, arm: 'C' + h, q: { ...base(l), lat: +plan[i].pred[1].toFixed(6), lng: +plan[i].pred[0].toFixed(6), radius: h } });
  for (const h of [10, 20]) jobs.push({ i, arm: 'PB' + h, q: { ...base(l), bounds: square(plan[i].poison, h) } });
  jobs.push({ i, arm: 'PC10', q: { ...base(l), lat: +plan[i].poison[1].toFixed(6), lng: +plan[i].poison[0].toFixed(6), radius: 10 } });
}
for (const i of [0, 3, 6, 9, 12]) { // contained_in together with bounds / radius
  jobs.push({ i, arm: 'ONB20', q: { ...base(L[i]), bounds: square(plan[i].pred, 20), contained_in: ['ukhc:HTF'] } });
  jobs.push({ i, arm: 'ONC20', q: { ...base(L[i]), lat: +plan[i].pred[1].toFixed(6), lng: +plan[i].pred[0].toFixed(6), radius: 20, contained_in: ['ukhc:HTF'] } });
}
console.log('labels', L.length, 'jobs', jobs.length, 'expected total after prefix+single', jobs.length + 40);
const out = [];
for (let i = 0; i < jobs.length; i += 25) {
  const b = jobs.slice(i, i + 25), qs = {}; b.forEach((j, k) => qs['q' + k] = j.q);
  const r = await reconcile(qs);
  b.forEach((j, k) => { const a = r.json['q' + k]; out.push({ name: L[j.i].name, arm: j.arm, error: a?.error ?? null, gateway: a?.gateway ?? null, scope: a?.scope ?? null, result: a?.result ?? null }); });
  console.log('batch', i / 25, r.status, r.ms + 'ms', JSON.stringify(counts));
  fs.writeFileSync('live.json', JSON.stringify(out));
}
// single-name timing and prefixes for 10 labels
const T = L.filter(l => l.label.replace(/[^A-Za-z]/g, '').length >= 6).slice(0, 10);
const singles = [];
for (const l of T) { const r = await reconcile({ q0: base(l) }); singles.push({ name: l.name, ms: r.ms, n: r.json.q0?.result?.length, result: r.json.q0?.result }); }
const pre = [];
for (const n of [3, 4, 5]) {
  const qs = {}; T.forEach((l, k) => qs['q' + k] = { query: l.label.slice(0, n), type: 'Place', limit: 20 });
  const r = await reconcile(qs);
  T.forEach((l, k) => { const a = r.json['q' + k]; pre.push({ name: l.name, n, prefix: l.label.slice(0, n), ms: r.ms, count: a?.result?.length ?? null, error: a?.error ?? null, names: (a?.result ?? []).slice(0, 20).map(c => c.name), repr: (a?.result ?? []).map(c => c.repr_point) }); });
}
fs.writeFileSync('live2.json', JSON.stringify({ singles, pre }));
console.log('done', JSON.stringify(counts));
