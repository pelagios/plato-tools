import fs from 'node:fs';
import { pool, hav, judge, med, q } from './common.mjs';
const plan=JSON.parse(fs.readFileSync('plan.json')), live=JSON.parse(fs.readFileSync('live.json')), {singles,pre}=JSON.parse(fs.readFileSync('live2.json'));
const L=pool.filter((_,i)=>i%2===0);
console.log('clean pred err m (k=3 Helmert): median',Math.round(med(plan.map(p=>p.err))),'p90',Math.round(q(plan.map(p=>p.err),.9)),'max',Math.round(Math.max(...plan.map(p=>p.err))),'; >2/5/10km:',[2,5,10].map(k=>plan.filter(p=>p.err>k*1000).length).join('/'),'of',plan.length);
console.log('poison pred err m: min',Math.round(Math.min(...plan.map(p=>p.perr))),'median',Math.round(med(plan.map(p=>p.perr))),'max',Math.round(Math.max(...plan.map(p=>p.perr))),'offsets km',[...new Set(plan.map(p=>p.poisonOffsetKm))].join(','), '<10km:',plan.filter(p=>p.perr<10000).length);
const arms=[...new Set(live.map(r=>r.arm))];
console.log('arm | n | empty | err/gateway | correct present | top1 | median cands | scope.applied');
const rows=[];
// baseline from earlier A/ON on these 17
const base=(src)=>{const js=L.map(l=>judge(l[src],l)); return ['A '+src,L.length,0,0,js.filter(j=>j.present).length,js.filter(j=>j.top1).length,med(js.map(j=>j.n)),'-'].join(' | ');};
console.log(base('A')); console.log(base('ON'));
for(const a of arms){ const rs=live.filter(r=>r.arm===a); const js=rs.map(r=>judge(r.result,L.find(l=>l.name===r.name)));
 console.log([a,rs.length,js.filter(j=>j.n===0).length,rs.filter(r=>r.error||r.gateway).length,js.filter(j=>j.present).length,js.filter(j=>j.top1).length,med(js.map(j=>j.n)),[...new Set(rs.map(r=>r.scope?.applied+'/'+r.scope?.mode))].join(' ')+' areaMed '+med(rs.map(r=>r.scope?.container_area_km2).filter(x=>x!=null))].join(' | ')); }
// does radius filter? max distance of candidates from pred
for(const a of ['C5','C10','C20','C40','PC10']){ const ds=[]; live.filter(r=>r.arm===a).forEach(r=>{const i=L.findIndex(l=>l.name===r.name); const c=a[0]==='P'?plan[i].poison:plan[i].pred; (r.result??[]).forEach(x=>x.repr_point&&ds.push(hav(x.repr_point,c)/1000));}); console.log(a,'candidate distance from centre km: max',Math.max(...ds).toFixed(1),'median',med(ds).toFixed(1),'n',ds.length); }
// pin inside box? ceiling
for(const h of [5,10,20,40]){ console.log('half-width',h,'truth candidate inside box (geometric)',L.filter((l,i)=>{const p=plan[i].pred; const d=l.truth; const dl=h/111.195, dn=h/(111.195*Math.cos(p[1]*Math.PI/180)); return Math.abs(d[0]-p[0])<=dn&&Math.abs(d[1]-p[1])<=dl;}).length,'/',L.length,'; radius (great-circle)',L.filter((l,i)=>hav(l.truth,plan[i].pred)<=h*1000).length); }
// per-label detail for B10/B20 vs ON failures
// arm D on the 17 with the k=3 predictions + poisoned
const rr=(c,pt,mode,sg)=>c.map((x,i)=>({x,i,d:x.repr_point?hav(x.repr_point,pt)/1000:Infinity})).sort((a,b)=>{const k=z=>mode==='dist'?z.d:-(z.x.score-100*(1-Math.exp(-(z.d**2)/(2*sg*sg))));return k(a)-k(b)||a.i-b.i}).map(z=>z.x);
for(const [tag,key] of [['clean','pred'],['poisoned','poison']]) for(const src of ['A','ON']){ for(const [m,sg] of [['dist'],['g',5],['g',10],['g',20]]){ const js=L.map((l,i)=>judge(rr(l[src],plan[i][key],m,sg),l)); console.log('D',tag,src,m+(sg??''),'present',js.filter(j=>j.present).length,'top1',js.filter(j=>j.top1).length,'of',L.length); } }
// A cap: correct beyond cap among the 17
console.log('17 labels: A cands count median',med(L.map(l=>l.A.length)),'; absent from A:',L.filter(l=>!judge(l.A,l).present).map(l=>l.name).join(','));
// per label arms for failure shape
for(const a of ['B10','PB10','PB20','C10','PC10']){ const rs=live.filter(r=>r.arm===a); console.log(a,'per label top1:',rs.map(r=>{const l=L.find(x=>x.name===r.name);const j=judge(r.result,l);return j.top1?'T':j.present?'p':j.n===0?'0':'x'}).join('')); }
console.log('perr km per label',plan.map(p=>(p.perr/1000).toFixed(0)).join(' '));
console.log('err km per label  ',plan.map(p=>(p.err/1000).toFixed(1)).join(' '));
// timing
console.log('single-name ms',singles.map(s=>s.ms).join(' '),'median',med(singles.map(s=>s.ms)),'cands',singles.map(s=>s.n).join(' '));
for(const n of [3,4,5]){ const ps=pre.filter(p=>p.n===n); console.log('prefix',n,'batch ms',ps[0].ms,'counts',ps.map(p=>p.count).join(' '),'errors',ps.filter(p=>p.error).length); }
for(const p of pre.filter(p=>p.n===4).slice(0,4)) console.log(p.name,'->',p.prefix,JSON.stringify(p.names.slice(0,8)));
for(const p of pre.filter(p=>p.n===5).slice(0,3)) console.log(p.name,'->',p.prefix,JSON.stringify(p.names.slice(0,8)));
// prefix: any candidate whose name starts with the prefix? any within 5km of pin
const T=singles.map(s=>s.name);
for(const n of [3,4,5]){ const ps=pre.filter(p=>p.n===n); let sw=0,tot=0,near=0,wh=0; ps.forEach(p=>{const l=L.find(x=>x.name===p.name); p.names.forEach((nm,i)=>{tot++; if(nm.toLowerCase().startsWith(p.prefix.toLowerCase()))sw++;}); if(p.repr.some(r=>r&&hav(r,l.t)<=5000))near++; if(p.count>0)wh++;}); console.log('prefix',n,'cands total',tot,'names starting with prefix',sw,'labels with a candidate within 5km of pin',near,'of',ps.length,'nonempty',wh); }
console.log('single: correct present',singles.filter(s=>judge(s.result,L.find(l=>l.name===s.name)).present).length,'top1',singles.filter(s=>judge(s.result,L.find(l=>l.name===s.name)).top1).length,'of',singles.length);
console.log(fs.readFileSync('counts.json','utf8'));
