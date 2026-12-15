import fs from 'node:fs';
import { labels,pool,rows,fit,hav,med,q,shuffle,rnd,judge } from './common.mjs';
console.log('labels',labels.length,'pool (truth cand known)',pool.length);
const out={};
const cfgs=[['helmert',2],['helmert',3],['helmert',5],['thinPlateSpline',5],['helmert',8],['thinPlateSpline',8]];
const T=200; const errsByK={};
const sigmas=[5,10,20];
const rr=(cands,pt,mode,sg)=>{ const c=cands.map((x,i)=>({x,i,d:x.repr_point?hav(x.repr_point,pt)/1000:Infinity}));
  const key=c2=> mode==='dist'?c2.d : -(c2.x.score - 100*(1-Math.exp(-(c2.d**2)/(2*sg*sg)))) ; return c.sort((a,b)=>key(a)-key(b)||a.i-b.i).map(z=>z.x); };
const lines=[];
for (const [type,k] of cfgs){
  const errs=[]; const accA={}; const arms={};
  const add=(name,l,list,src)=>{const a=arms[name+'|'+src]??={n:0,top1:0,present:0}; const j=judge(list,l); a.n++; a.top1+=j.top1; a.present+=j.present;};
  for(let t=0;t<T;t++) for(const l of pool){
    const others=pool.filter(x=>x!==l); const s=shuffle(others).slice(0,k);
    const f=fit(s.map(x=>({px:x.px,py:x.py,g:x.truth})),type); const p=f([l.px,l.py]); const e=hav(p,l.t); errs.push(e);
    if(t<50){ for(const src of ['A','ON']){ const cands=l[src]; add('baseline',l,cands,src); add('dist',l,rr(cands,p,'dist'),src); for(const sg of sigmas) add('gauss'+sg,l,rr(cands,p,'g',sg),src);} }
  }
  const ex=km=>(errs.filter(e=>e>km*1000).length/errs.length*100).toFixed(1);
  console.log(`${type} k=${k}: n=${errs.length} median ${Math.round(med(errs))} m  p90 ${Math.round(q(errs,.9))} m  >2km ${ex(2)}%  >5km ${ex(5)}%  >10km ${ex(10)}%`);
  out[type+k]=Object.fromEntries(Object.entries(arms));
  if(k===3||k===5||k===8) for(const [n,a] of Object.entries(arms)) if(n.endsWith('|A')||n.endsWith('|ON')) console.log('   ',n.padEnd(14),'top1',(a.top1/a.n*100).toFixed(1)+'%','present',(a.present/a.n*100).toFixed(1)+'%','(n='+a.n+')');
}
// A cap analysis
const capped=pool.filter(l=>l.A.length>=20); const beyond=pool.filter(l=>!judge(l.A,l).present);
console.log('pool with A at the 20 cap',capped.length,'| correct beyond cap / absent from A:',beyond.length,beyond.map(l=>l.name).join(', '));
const inON=pool.filter(l=>judge(l.ON,l).present).length; console.log('ON (contained_in) correct present',inON,'/',pool.length);
console.log('A baseline: present',pool.filter(l=>judge(l.A,l).present).length,'top1',pool.filter(l=>judge(l.A,l).top1).length,'of',pool.length);
