import fs from 'node:fs';
import { reconcile } from './lib.mjs';
const [sheet, county] = process.argv.slice(2);
const rows = JSON.parse(fs.readFileSync(sheet + '.json', 'utf8'));
const sel = rows.filter((_, i) => i % 2 === 0).slice(0, 30);
const lons = rows.map(r=>r.tlon), lats = rows.map(r=>r.tlat), pad = 0.1;
const [w,e,s,n] = [Math.min(...lons)-pad, Math.max(...lons)+pad, Math.min(...lats)-pad, Math.max(...lats)+pad];
const poly = { type:'Polygon', coordinates:[[[w,s],[e,s],[e,n],[w,n],[w,s]]] };
const clean = x => x.replace(/[\[\]]/g,'');
const jobs = [];
for (const r of sel) {
  const label = clean(r.name);
  const base = { query: label, type:'Place', limit: 20 };
  jobs.push({ r, label, cfg:'A_label', q: base });
  jobs.push({ r, label, cfg:'B_contained_in', q: { ...base, contained_in:[county] } });
  jobs.push({ r, label, cfg:'C_bounds', q: { ...base, bounds: poly } });
  jobs.push({ r, label, cfg:'D_countries', q: { ...base, countries:['GB'] } });
}
const modernSet = sel.filter(r => r.modern && r.modern !== r.name && !/church|^\(/i.test(r.modern)).slice(0,10);
for (const r of modernSet) {
  const base = { query: r.modern, type:'Place', limit: 20 };
  jobs.push({ r, label:r.modern, cfg:'M_label', q: base });
  jobs.push({ r, label:r.modern, cfg:'M_bounds', q: { ...base, bounds: poly } });
}
console.log(sheet,'jobs', jobs.length, 'modern', modernSet.length);
const out = [];
for (let i=0;i<jobs.length;i+=25) {
  const batch = jobs.slice(i,i+25); const qs = {};
  batch.forEach((j,k)=>qs['q'+k]=j.q);
  const res = await reconcile(qs);
  batch.forEach((j,k)=>{ const a = res.json['q'+k]; out.push({ name:j.r.name, label:j.label, cfg:j.cfg, tlon:j.r.tlon, tlat:j.r.tlat, px:j.r.px, py:j.r.py, error:a?.error??null, gateway:a?.gateway??null, scope:a?.scope??null, result:a?.result??null }); });
  console.log('batch', i/25, res.status, res.ms+'ms');
}
fs.writeFileSync('raw_'+sheet+'.json', JSON.stringify({ poly, out }));
