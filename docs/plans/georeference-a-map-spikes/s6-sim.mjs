import fs from 'node:fs';
import { GcpTransformer } from '/home/stephen/PycharmProjects/plato-tools/node_modules/@allmaps/transform/dist/index.js';
import { hav } from './lib.mjs';
const csv = fs.readFileSync('herts.csv','utf8').trim().split('\n'); const hdr = csv[0].split(',');
const rows = csv.slice(1).map(l => { const v = l.split(','); return Object.fromEntries(hdr.map((h,i)=>[h,v[i]])); }).map(r=>({name:r.name,px:+r.px,py:+r.py,t:[+r.tlon,+r.tlat]}));
const per = JSON.parse(fs.readFileSync('per.json','utf8'));
const get = (cfg,name)=>per.find(p=>p.cfg===cfg&&p.name===name);
const A=6378137, D2R=Math.PI/180;
const merc=([lo,la])=>[A*lo*D2R, A*Math.log(Math.tan(Math.PI/4+la*D2R/2))];
const unm=([x,y])=>[x/A/D2R,(Math.PI/2-2*Math.atan(Math.exp(-y/A)))/D2R];
function fit(pts,type){ const t=new GcpTransformer(pts.map(p=>({resource:[p.px,p.py],geo:merc(p.g)})),type); return px=>unm(t.transformToGeo(px)); }
let seed=1575; const rnd=()=>{seed=(seed*1664525+1013904223)%4294967296; return seed/4294967296;};
const shuffle=a=>{a=[...a]; for(let i=a.length-1;i>0;i--){const j=Math.floor(rnd()*(i+1)); [a[i],a[j]]=[a[j],a[i]];} return a;};
const med=a=>{const s=[...a].sort((x,y)=>x-y); const n=s.length; return n%2?s[(n-1)/2]:(s[n/2-1]+s[n/2])/2;};
const q=(a,p)=>{const s=[...a].sort((x,y)=>x-y); return s[Math.min(s.length-1,Math.floor(p*s.length))];};
const pool = rows.filter(r=>{const x=get('B_contained_in',r.name); return x&&x.topOK;}).map(r=>({...r, g: get('B_contained_in',r.name).result0 }));
// need WHG point: re-read raw
const raw = JSON.parse(fs.readFileSync('raw.json','utf8')).out;
const whgPt=(cfg,name)=>raw.find(r=>r.cfg===cfg&&r.name===name)?.result?.[0]?.repr_point;
const good = rows.filter(r=>{const x=get('B_contained_in',r.name); return x&&x.topOK;}).map(r=>({...r, w: whgPt('B_contained_in',r.name)}));
console.log('pool of names with correct WHG top1 (contained_in)', good.length);
const naive = rows.filter(r=>get('A_label',r.name)).map(r=>({...r, w: whgPt('A_label',r.name)}));
const rmse=(f,test)=>Math.sqrt(test.reduce((s,r)=>s+hav(f([r.px,r.py]),r.t)**2,0)/test.length);
const results={};
for (const n of [8,10,12]) for (const type of ['helmert','thinPlateSpline']) {
  const H=[],W=[],N=[],Hmax=[],Wmax=[]; const inFit=[];
  for (let k=0;k<200;k++){
    const s=shuffle(good).slice(0,n); const names=new Set(s.map(x=>x.name));
    const test=rows.filter(r=>!names.has(r.name));
    const fh=fit(s.map(x=>({px:x.px,py:x.py,g:x.t})),type), fw=fit(s.map(x=>({px:x.px,py:x.py,g:x.w})),type);
    H.push(rmse(fh,test)); W.push(rmse(fw,test));
    const sn=shuffle(naive.filter(x=>x.w)).slice(0,n); const nn=new Set(sn.map(x=>x.name));
    N.push(rmse(fit(sn.map(x=>({px:x.px,py:x.py,g:x.w})),type), rows.filter(r=>!nn.has(r.name))));
  }
  console.log(type,n,'RMSE m, held-out ~'+(rows.length-n)+' hand pts | hand GCPs median',Math.round(med(H)),'p90',Math.round(q(H,.9)),'| WHG-point GCPs (correct candidate) median',Math.round(med(W)),'p90',Math.round(q(W,.9)),'| blind top-1 from label-only (some wrong) median',Math.round(med(N)),'p90',Math.round(q(N,.9)),'max',Math.round(Math.max(...N)));
}
