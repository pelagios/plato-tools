import fs from 'node:fs';
import { USER_AGENT } from '/home/stephen/PycharmProjects/plato-tools/src/engine/gazetteer/index.js';
const env = fs.readFileSync(process.env.HOME + '/.config/plato-tools/secrets.env', 'utf8');
const TOKEN = (env.split('\n').map(l => l.match(/^\s*(?:export\s+)?WHG_TOKEN\s*=\s*(.*)$/)).find(Boolean)?.[1] ?? '').trim().replace(/^['"]|['"]$/g, '');
if (!TOKEN) throw new Error('no token configured');
export const counts = JSON.parse(fs.existsSync('counts.json') ? fs.readFileSync('counts.json', 'utf8') : '{"reconcileRequests":0,"queries":0,"extendRequests":0,"entityRequests":0}');
const save = () => fs.writeFileSync('counts.json', JSON.stringify(counts));
const sleep = ms => new Promise(r => setTimeout(r, ms));
let last = 0;
export const times = { reconcile: [], extend: [], entity: [] };
async function pace() { const w = 600 - (Date.now() - last); if (w > 0) await sleep(w); last = Date.now(); }
function scrub(s) { return String(s).split(TOKEN).join('[token]'); }
async function call(url, opts, kind) {
  await pace();
  const t0 = Date.now();
  const res = await fetch(url, opts);
  const text = await res.text();
  const ms = Date.now() - t0;
  times[kind].push(ms);
  fs.appendFileSync('timings.jsonl', JSON.stringify({ kind, ms, status: res.status }) + '\n');
  if (res.status === 401 || res.status === 403 || res.status === 429 || res.status >= 500) {
    throw new Error(`STOP status ${res.status} ${kind} retry-after=${res.headers.get('retry-after')} body=${scrub(text).slice(0, 300)}`);
  }
  return { status: res.status, json: JSON.parse(text), ms };
}
const H = { Accept: 'application/json', 'Content-Type': 'application/json', 'User-Agent': USER_AGENT, Authorization: 'Bearer ' + TOKEN };
export async function reconcile(queries) { // object q0.. -> answers
  if (Object.keys(queries).length > 25) throw new Error('batch too big');
  if (counts.queries + Object.keys(queries).length > 300) throw new Error('query budget');
  counts.reconcileRequests++; counts.queries += Object.keys(queries).length; save();
  return call('https://whgazetteer.org/reconcile', { method: 'POST', headers: H, body: JSON.stringify({ queries }) }, 'reconcile');
}
export async function extend(ids, properties) {
  if (counts.extendRequests + counts.entityRequests >= 25) throw new Error('extend budget');
  counts.extendRequests++; save();
  return call('https://whgazetteer.org/reconcile', { method: 'POST', headers: H, body: JSON.stringify({ extend: { ids, properties } }) }, 'extend');
}
export async function entity(id) { // anonymous, no token
  if (counts.extendRequests + counts.entityRequests >= 25) throw new Error('extend budget');
  counts.entityRequests++; save();
  const h = { Accept: 'application/json', 'User-Agent': USER_AGENT };
  const url = `https://whgazetteer.org/entity/${id.split(':').map(encodeURIComponent).join(':')}/api`;
  await pace(); const t0 = Date.now();
  const res = await fetch(url, { headers: h }); const text = await res.text(); const ms = Date.now() - t0;
  times.entity.push(ms); fs.appendFileSync('timings.jsonl', JSON.stringify({ kind: 'entity', ms, status: res.status }) + '\n');
  if (res.status === 429 || res.status >= 500) throw new Error('STOP entity ' + res.status);
  let json = null; try { json = JSON.parse(text); } catch {}
  return { status: res.status, json, text: json ? undefined : text.slice(0, 200), ms };
}
export const hav = ([a, b], [c, d]) => { const R = 6371008.8, r = Math.PI / 180; const x = Math.sin((d - b) * r / 2) ** 2 + Math.cos(b * r) * Math.cos(d * r) * Math.sin((c - a) * r / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(x)); };
