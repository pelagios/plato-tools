import fs from 'node:fs';
import { extend, entity, hav } from './lib.mjs';
const ids=new Map();
for (const sh of ['Pembroke','Cornwall']) { const raw=JSON.parse(fs.readFileSync('raw_'+sh+'.json','utf8')).out; let k=0;
 for (const r of raw) for (const c of r.result??[]) if (k<4 && c.has_geom && c.repr_point && hav(c.repr_point,[r.tlon,r.tlat])<=5000 && !ids.has(c.id)) {ids.set(c.id,sh+':'+r.name);k++;} }
const list=[...ids.keys()]; console.log(list.length,[...ids.values()].join('; '),list.join(' '));
const props=['whg:geometry_geojson','whg:geometry_centroid','whg:geometry_bbox'].map(id=>({id}));
const e=await extend(list,props);
console.log('status',e.status,e.ms,'ms');
for (const id of list){ const row=e.json.rows?.[id]; const g=row?.['whg:geometry_geojson']; const types=[]; for(const v of g??[]){let x=v.str??v; try{x=typeof x==='string'?JSON.parse(x):x}catch{} for(const gg of (Array.isArray(x)?x:[x])) types.push(gg?.type);} console.log(id,ids.get(id),types.join('+')||'none', Object.keys(row??{}).join(','));}
for (const id of list.slice(0,2)) { const en=await entity(id); const f=en.json; console.log('entity',id,en.status,f?.geometry?.type??f?.features?.[0]?.geometry?.type??en.text, JSON.stringify(f?.geometry?.geometries?.map(g=>g.type)??null)); }
