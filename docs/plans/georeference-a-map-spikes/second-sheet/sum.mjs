import fs from 'node:fs';
const med=a=>{const s=[...a].sort((x,y)=>x-y);return s.length?s[Math.floor((s.length-1)/2)]:null};
for (const sh of ['Pembroke','Cornwall']) { const per=JSON.parse(fs.readFileSync('per_'+sh+'.json','utf8'));
 const names=[...new Set(per.filter(p=>p.cfg==='A_label').map(p=>p.name))];
 const any=names.filter(n=>per.some(p=>p.name===n&&['A_label','B_contained_in','C_bounds','D_countries'].includes(p.cfg)&&p.rank));
 console.log(sh,'any-scope present',any.length,'/',names.length,'missing',names.filter(n=>!any.includes(n)).join('; '));
 for (const c of ['A_label','B_contained_in','C_bounds','D_countries']) { const p=per.filter(x=>x.cfg===c); const wt=p.filter(x=>!x.topOK&&x.n>0&&x.topD!=null);
  console.log(c,'wrong top1 (non-empty)',wt.length,'median km',Math.round(med(wt.map(x=>x.topD))/1000), 'wrong top1 within 100km',wt.filter(x=>x.topD<100000).length,'; top1 ok of non-empty',p.filter(x=>x.topOK).length+'/'+p.filter(x=>x.n>0).length,'; wrong top1 with correct lower',wt.filter(x=>x.rank).length,'; rank-2+ ranks',p.filter(x=>x.rank>1).map(x=>x.rank).join(',')); }
 const B=per.filter(x=>x.cfg==='B_contained_in'), C=per.filter(x=>x.cfg==='C_bounds'),D=per.filter(x=>x.cfg==='D_countries');
 console.log('B empty & D found correct:',B.filter(x=>x.n===0&&D.find(d=>d.name===x.name).rank).map(x=>x.name).join(';'),' | B empty & D no correct:',B.filter(x=>x.n===0&&!D.find(d=>d.name===x.name).rank).length);
 const lat=fs.readFileSync('timings.jsonl','utf8').trim().split('\n').map(JSON.parse).filter(x=>x.kind==='reconcile').map(x=>x.ms); console.log('reconcile ms med',med(lat),'n',lat.length);
 const gaps=per.filter(x=>x.cfg==='B_contained_in'&&x.n>1); console.log('B gap: right',med(gaps.filter(x=>x.topOK).map(x=>x.gap)),'wrong',med(gaps.filter(x=>!x.topOK).map(x=>x.gap)));
}
