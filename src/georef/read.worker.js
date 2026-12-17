// The label-reading model, run here (src/georef/read.js is its page-side). Started the first time a name is read from a box and
// only then; the model (public/reading/inference.onnx, 8 MB, the release map-reading-v1) and onnxruntime-web's WebAssembly are asked of THIS
// SITE alone and only now. The pictures it is given are boxes cut from the map image in the page; nothing is sent anywhere.
//
// A worker made from a same-origin address takes its policy from its own response, not from the page's: WebAssembly runs in it
// as SQLite's does in the engine's worker (no 'wasm-unsafe-eval' is added to any page's policy). One thread: more would need
// cross-origin isolation, which GitHub Pages cannot send.
import * as ort from 'onnxruntime-web/wasm';
import { READ_HEIGHT, READ_SYMBOLS, spell } from '../engine/georef/read-box.js';

const WASM = new URL('../../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm', import.meta.url).href;
ort.env.wasm.wasmPaths = { wasm: WASM };
ort.env.wasm.numThreads = 1; ort.env.wasm.proxy = false;

let session = null;
const send = (msg) => postMessage(msg);

async function load({ model, bytes, sha256 }) {
  send({ phase: 'loading', what: 'the reading model' });
  let res;
  try { res = await fetch(model); } catch { throw Object.assign(new Error('the model could not be fetched'), { kind: 'fetch' }); }
  // A site that has no such file (a copy built without it) answers its own page, or 404: not the model.
  if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status}`), { kind: 'missing' });
  const buf = new Uint8Array(await res.arrayBuffer());
  if (buf.length !== bytes) throw Object.assign(new Error(`${buf.length} bytes, not ${bytes}`), { kind: 'missing' });
  const sum = [...new Uint8Array(await crypto.subtle.digest('SHA-256', buf))].map((b) => b.toString(16).padStart(2, '0')).join('');
  if (sum !== sha256) throw Object.assign(new Error('the file is not the model'), { kind: 'wrong' });
  send({ phase: 'starting' });
  session = await ort.InferenceSession.create(buf, { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
}

async function read({ tensors }) {
  const out = [];
  for (const t of tensors) {
    const input = new ort.Tensor('float32', t.data, [1, 3, READ_HEIGHT, t.padded]);
    const answer = await session.run({ [session.inputNames[0]]: input });
    const y = answer[session.outputNames[0]], [, steps, symbols] = y.dims;
    if (symbols !== READ_SYMBOLS.length) throw Object.assign(new Error(`${symbols} symbols, not ${READ_SYMBOLS.length}`), { kind: 'wrong' });
    out.push(spell(y.data, steps, symbols).text);
  }
  return out;
}

onmessage = async ({ data }) => {
  const { id } = data;
  try {
    if (data.load) { if (!session) await load(data.load); send({ id, ready: true }); }
    else send({ id, lines: await read(data) });
  } catch (e) { send({ id, error: String(e?.message || e), kind: e?.kind || 'failed' }); }
};
