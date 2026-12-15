import fs from 'node:fs';
const lev=(a,b)=>{a=a.toLowerCase();b=b.toLowerCase();const d=Array.from({length:a.length+1},(_,i)=>[i,...Array(b.length).fill(0)]);for(let j=0;j<=b.length;j++)d[0][j]=j;for(let i=1;i<=a.length;i++)for(let j=1;j<=b.length;j++)d[i][j]=Math.min(d[i-1][j]+1,d[i][j-1]+1,d[i-1][j-1]+(a[i-1]===b[j-1]?0:1));return d[a.length][b.length];};
for (const sh of ['Pembroke','Cornwall']) {
  const per=JSON.parse(fs.readFileSync('per_'+sh+'.json','utf8')); const rows=JSON.parse(fs.readFileSync(sh+'.json','utf8')); const mod=Object.fromEntries(rows.map(r=>[r.name,r.modern]));
  const names=[...new Set(per.filter(p=>p.cfg==='A_label').map(p=>p.name))];
  const get=(c,n)=>per.find(p=>p.cfg===c&&p.name===n);
  console.log('==',sh);
  const stat={ok:[],emptyB:[],wrong:[]};
  for (const n of names) {
    const B=get('B_contained_in',n), C=get('C_bounds',n), A=get('A_label',n), D=get('D_countries',n);
    const m=mod[n]||''; const l=m?lev(n.replace(/[\[\]]/g,''),m)/Math.max(n.length,m.length):null;
    const tag=[A,B,C,D].map(x=>x.topOK?'T':x.rank?'r':(x.n===0?'0':'-')).join('');
    console.log(n.padEnd(20), (m||'').padEnd(22), 'nlev', l==null?'-':l.toFixed(2), 'A/B/C/D', tag);
  }
}
