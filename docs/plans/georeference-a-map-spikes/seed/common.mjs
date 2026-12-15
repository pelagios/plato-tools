import fs from 'node:fs';
import { GcpTransformer } from '/home/stephen/PycharmProjects/plato-tools/node_modules/@allmaps/transform/dist/index.js';
export const hav = ([a, b], [c, d]) => { const R = 6371008.8, r = Math.PI / 180; const x = Math.sin((d - b) * r / 2) ** 2 + Math.cos(b * r) * Math.cos(d * r) * Math.sin((c - a) * r / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(x)); };
const csv = fs.readFileSync('herts.csv','utf8').trim().split('\n'); const hdr = csv[0].split(',');
export const rows = csv.slice(1).map(l => { const v = l.split(','); return Object.fromEntries(hdr.map((h,i)=>[h,v[i]])); }).map(r=>({name:r.name,px:+r.px,py:+r.py,t:[+r.tlon,+r.tlat]}));
export const raw = JSON.parse(fs.readFileSync('raw.json','utf8')).out;
const clean = x => x.replace(/[\[\]]/g,'');
const A=6378137, D2R=Math.PI/180;
const merc=([lo,la])=>[A*lo*D2R, A*Math.log(Math.tan(Math.PI/4+la*D2R/2))];
const unm=([x,y])=>[x/A/D2R,(Math.PI/2-2*Math.atan(Math.exp(-y/A)))/D2R];
export function fit(pts,type){ const t=new GcpTransformer(pts.map(p=>({resource:[p.px,p.py],geo:merc(p.g)})),type); return px=>unm(t.transformToGeo(px)); }
export const TOL=5000;
// per label: label text, A (label only) candidates, A_ON (contained_in), truth candidate (WHG point of a candidate within 5km of the pin, from any earlier scope)
export const labels = rows.filter(r=>raw.some(o=>o.name===r.name&&o.cfg==='A_label')).map(r=>{
  const get=c=>raw.find(o=>o.name===r.name&&o.cfg===c)?.result??[];
  const all=['A_label','B_contained_in','C_bounds','D_countries'].flatMap(get);
  const hit=all.filter(c=>c.repr_point&&hav(c.repr_point,r.t)<=TOL).sort((a,b)=>hav(a.repr_point,r.t)-hav(b.repr_point,r.t))[0];
  return {...r,label:clean(r.name),A:get('A_label'),ON:get('B_contained_in'),truth:hit?.repr_point??null,truthId:hit?.id??null};
});
export const pool = labels.filter(l=>l.truth);
let seed=20261215; export const rnd=()=>{seed=(seed*1664525+1013904223)%4294967296; return seed/4294967296;};
export const shuffle=a=>{a=[...a]; for(let i=a.length-1;i>0;i--){const j=Math.floor(rnd()*(i+1)); [a[i],a[j]]=[a[j],a[i]];} return a;};
export const med=a=>{const s=[...a].sort((x,y)=>x-y); const n=s.length; if(!n) return null; return n%2?s[(n-1)/2]:(s[n/2-1]+s[n/2])/2;};
export const q=(a,p)=>{const s=[...a].sort((x,y)=>x-y); return s[Math.min(s.length-1,Math.floor(p*s.length))];};
export function square(c,km){const dl=km/111.195, dn=km/(111.195*Math.cos(c[1]*Math.PI/180)); const [x,y]=c; return {type:'Polygon',coordinates:[[[x-dn,y-dl],[x+dn,y-dl],[x+dn,y+dl],[x-dn,y+dl],[x-dn,y-dl]]]};}
export function judge(res,l){ const cs=res??[]; const i=cs.findIndex(c=>c.repr_point&&hav(c.repr_point,l.t)<=TOL); return {n:cs.length,present:i>=0,top1:i===0,rank:i>=0?i+1:null}; }
