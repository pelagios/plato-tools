import fs from 'node:fs';
import { hav } from './hav.mjs';
const SH=process.argv[2];
const { out } = JSON.parse(fs.readFileSync('raw_'+SH+'.json','utf8'));
const med = a => { const s=[...a].sort((x,y)=>x-y); return s.length? (s.length%2? s[(s.length-1)/2] : (s[s.length/2-1]+s[s.length/2])/2):null; };
const TOL = 5000;
const per = out.map(o => {
  const res = o.result ?? [];
  const cs = res.map((c,i)=>({ i, c, d: c.repr_point? hav(c.repr_point,[o.tlon,o.tlat]) : null }));
  const hit = cs.filter(x=>x.d!=null && x.d<=TOL);
  const best = hit.length ? hit[0] : null; // first-ranked within tol
  const top = cs[0];
  const scs = res.map(c=>c.score);
  return { ...o, n: res.length, err: o.error||o.gateway?1:0, rank: best? best.i+1 : null, d: best?.d ?? null, topOK: !!top && top.d!=null && top.d<=TOL, topD: top?.d ?? null, topScore: scs[0]??null, gap: scs.length>1? scs[0]-scs[1] : null, pt: res.filter(c=>c.repr_point).length, geom: res.filter(c=>c.has_geom).length, scopeApplied: o.scope?.applied ?? null, bestC: best?.c, wrongTopId: top?.c?.id, rowCountTop: cs.filter(x=>x.d!=null&&x.d<=1000).length };
});
fs.writeFileSync('per_'+SH+'.json', JSON.stringify(per));
const cfgs = [...new Set(per.map(p=>p.cfg))];
console.log('cfg | N | empty | errors | found<=5km | top1 ok | top1 ok of found | rank1/2-3/4-10/>10 | med cands | top-score med | gap med(top1 right) | gap med (top1 wrong) | pointshare | geomshare | scope.applied false');
for (const c of cfgs) {
  const p = per.filter(x=>x.cfg===c);
  const found = p.filter(x=>x.rank), emp = p.filter(x=>x.n===0);
  const r = k => found.filter(x=> k===1? x.rank===1 : k===2? x.rank>=2&&x.rank<=3 : k===3? x.rank>=4&&x.rank<=10 : x.rank>10).length;
  const nc = p.reduce((a,x)=>a+x.n,0);
  console.log([c, p.length, emp.length, p.reduce((a,x)=>a+x.err,0), found.length, p.filter(x=>x.topOK).length, p.filter(x=>x.topOK&&x.rank).length, [r(1),r(2),r(3),r(4)].join('/'), med(p.map(x=>x.n)), med(p.map(x=>x.topScore).filter(x=>x!=null)), med(p.filter(x=>x.topOK&&x.gap!=null).map(x=>x.gap)), med(p.filter(x=>!x.topOK&&x.n>1&&x.gap!=null).map(x=>x.gap)), (p.reduce((a,x)=>a+x.pt,0)/nc).toFixed(3), (p.reduce((a,x)=>a+x.geom,0)/nc).toFixed(3), p.filter(x=>x.scopeApplied===false).length].join(' | '));
}
for (const c of ['A_label','B_contained_in','C_bounds','D_countries','M_label','M_bounds']) {
  const f = per.filter(x=>x.cfg===c&&x.d!=null).map(x=>x.d);
  console.log(c,'dist best-within-5km: n',f.length,'median',Math.round(med(f)),'max',Math.round(Math.max(...f)),'<=1km',f.filter(d=>d<=1000).length,'<=1.6km',f.filter(d=>d<=1600).length);
}
console.log('\nper name (A top1 / B / C / D): rank in each, topD km');
const names=[...new Set(per.filter(p=>p.cfg==='A_label').map(p=>p.name))];
for (const n of names) { const g=c=>per.find(x=>x.name===n&&x.cfg===c); console.log(n.padEnd(20), ['A_label','B_contained_in','C_bounds','D_countries'].map(c=>{const x=g(c); return `${x.n}c r${x.rank??'-'} t${x.topD!=null?(x.topD/1000).toFixed(1):'-'}km`}).join(' | ')); }
console.log('\nmodern');
for (const x of per.filter(p=>p.cfg.startsWith('M_'))) console.log(x.label.padEnd(20), x.cfg, `${x.n}c r${x.rank??'-'} t${x.topD!=null?(x.topD/1000).toFixed(1):'-'}km d${x.d!=null?Math.round(x.d):'-'}`);
