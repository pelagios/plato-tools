import fs from 'node:fs';
import { reconcile, hav } from './lib.mjs';
const lists={Pembroke:['Walton','Mancloghay','Pennolye','Marberbury','Waren','Newcast','Neuerne','Stanton'],Cornwall:['Sct Iust','Breake','Sct Petheryck','Synnye','Sct Peran vehno','Sct Tissye','Garmon']};
const jobs=[];
for (const sh of Object.keys(lists)) { const rows=JSON.parse(fs.readFileSync(sh+'.json','utf8')); const poly=JSON.parse(fs.readFileSync('raw_'+sh+'.json','utf8')).poly;
 for (const n of lists[sh]) { const r=rows.find(x=>x.name===n); jobs.push({sh,r,q:{query:r.modern,type:'Place',limit:20,bounds:poly}}); } }
const qs={}; jobs.forEach((j,k)=>qs['q'+k]=j.q);
const res=await reconcile(qs);
const out=jobs.map((j,k)=>{const a=res.json['q'+k]; const cs=(a.result??[]).map((c,i)=>({i,d:c.repr_point?hav(c.repr_point,[j.r.tlon,j.r.tlat]):null,id:c.id})); const hit=cs.find(x=>x.d!=null&&x.d<=5000); return {sh:j.sh,name:j.r.name,modern:j.r.modern,n:cs.length,rank:hit?hit.i+1:null,d:hit?Math.round(hit.d):null,top1km:cs[0]?.d!=null?Math.round(cs[0].d/1000):null};});
fs.writeFileSync('modern2.json',JSON.stringify(out)); for(const o of out)console.log(JSON.stringify(o));
