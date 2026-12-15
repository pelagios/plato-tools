// shared by the page (script tag) and by a dedicated worker (importScripts)
var S = {};
var T = {
  env() {
    return {ua: navigator.userAgent, offscreen: typeof OffscreenCanvas, cib: typeof createImageBitmap,
            isWorker: typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope};
  },
  async canvasTest(w, h, kind) {
    const r = {w, h, mp: +(w*h/1e6).toFixed(1), kind};
    let c, g;
    try {
      if (kind === 'offscreen') c = new OffscreenCanvas(w, h);
      else { c = document.createElement('canvas'); c.width = w; c.height = h; }
      g = c.getContext('2d');
      if (!g) { r.err = 'getContext null'; return r; }
      g.fillStyle = 'rgb(255,0,0)'; g.fillRect(w-1, h-1, 1, 1);
      const px = g.getImageData(w-1, h-1, 1, 1).data;
      r.corner = px[0] === 255 && px[3] === 255 ? 'ok' : 'WRONG ' + Array.from(px).join(',');
      if (r.corner !== 'ok') { r.err = 'readback wrong'; }
    } catch (e) { r.err = String(e).slice(0, 120); return r; }
    try {
      const t = performance.now();
      const d = g.getImageData(0, 0, w, h);
      r.full_ms = Math.round(performance.now() - t); r.full = d.data.length === w*h*4 ? 'ok' : 'bad length';
    } catch (e) { r.full = 'ERR ' + String(e).slice(0, 100); }
    try { c.width = 0; } catch (e) {}
    return r;
  },
  async load(name) {
    const t = performance.now();
    const rsp = await fetch('/' + name);
    S.blob = await rsp.blob(); S.name = name;
    return {size: S.blob.size, type: S.blob.type, ms: Math.round(performance.now() - t)};
  },
  async whole() {
    const t = performance.now();
    try {
      const b = await createImageBitmap(S.blob);
      const ms = Math.round(performance.now() - t);
      const r = {ok: true, ms, w: b.width, h: b.height};
      if (S.keep) S.bmp = b; else b.close();
      return r;
    } catch (e) { return {ok: false, err: String(e).slice(0, 150), ms: Math.round(performance.now() - t)}; }
  },
  async crops(n, size) {
    const ms = [];
    // first dimensions come from a header-only probe is not available; caller passes real w,h via S.dim
    const [W, H] = S.dim;
    try {
      for (let i = 0; i < n; i++) {
        const sx = (i * 1531 + 17) % (W - size), sy = (i * 2503 + 29) % (H - size);
        const t = performance.now();
        const b = await createImageBitmap(S.blob, sx, sy, size, size);
        ms.push(Math.round(performance.now() - t));
        if (b.width !== size) throw new Error('bad crop ' + b.width);
        b.close();
      }
    } catch (e) { return {ok: false, err: String(e).slice(0, 150), ms}; }
    return {ok: true, ms};
  },
  setDim(w, h) { S.dim = [w, h]; return true; },
  async keepWhole() {
    const t = performance.now();
    try { S.bmp = await createImageBitmap(S.blob); return {ok: true, ms: Math.round(performance.now() - t)}; }
    catch (e) { return {ok: false, err: String(e).slice(0, 150)}; }
  },
  async tiles(n, size) {
    const [W, H] = S.dim; const ms = [];
    const c = new OffscreenCanvas(size, size), g = c.getContext('2d');
    for (let i = 0; i < n; i++) {
      const sx = (i * 1531 + 17) % (W - size), sy = (i * 2503 + 29) % (H - size);
      const t = performance.now();
      g.drawImage(S.bmp, sx, sy, size, size, 0, 0, size, size);
      g.getImageData(0, 0, 1, 1); // force the draw to complete
      ms.push(+(performance.now() - t).toFixed(1));
    }
    return {ok: true, ms};
  },
  release() { if (S.bmp) { S.bmp.close(); S.bmp = null; } S.blob = null; return true; },
  async enc(size, type, q, n) {
    // tiles cut from the scan-like image
    if (!S.scan) { const r = await fetch('/scan.png'); S.scan = await createImageBitmap(await r.blob()); }
    const c = new OffscreenCanvas(size, size), g = c.getContext('2d');
    const sizes = [], types = new Set(); const t0 = performance.now();
    for (let i = 0; i < n; i++) {
      const sx = (i * 197 + 5) % (S.scan.width - size), sy = (i * 331 + 11) % (S.scan.height - size);
      g.drawImage(S.scan, sx, sy, size, size, 0, 0, size, size);
      const b = await c.convertToBlob(q == null ? {type} : {type, quality: q});
      types.add(b.type); sizes.push(b.size);
    }
    const ms = performance.now() - t0;
    sizes.sort((a, b) => a - b);
    return {size, req: type, got: Array.from(types).join('|'), n, total_ms: Math.round(ms), ms_per_tile: +(ms/n).toFixed(2),
            mean_bytes: Math.round(sizes.reduce((a, b) => a + b, 0)/n), median_bytes: sizes[n >> 1]};
  },
};
if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope) {
  onmessage = async e => {
    try { postMessage({id: e.data.id, v: await T[e.data.fn](...e.data.args)}); }
    catch (err) { postMessage({id: e.data.id, err: String(err)}); }
  };
}
