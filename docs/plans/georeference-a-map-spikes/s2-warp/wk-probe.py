import sys, json, time
from playwright.sync_api import sync_playwright
js = """
async () => {
  const src = `onmessage = async () => { const out = [];
    const T = async (name, f) => { const t = performance.now(); try { const r = await f(); out.push([name, 'ok', Math.round(performance.now() - t), r]); } catch (e) { out.push([name, 'FAIL ' + e.name + ': ' + e.message.slice(0,80), Math.round(performance.now() - t)]); } };
    let kids = [];
    await T('make 4 leaf canvases + draw', async () => { for (let i = 0; i < 4; i++) { const c = new OffscreenCanvas(256,256), g = c.getContext('2d', {willReadFrequently: true}); g.fillStyle = 'rgb(200,100,50)'; g.fillRect(0,0,256,256); g.getImageData(0,0,1,1); kids.push(c); } });
    let big;
    await T('512 canvas drawImage(canvas) x4', async () => { big = new OffscreenCanvas(512,512); const bg = big.getContext('2d'); kids.forEach((k,i)=>bg.drawImage(k,(i&1)*256,(i>>1)*256)); });
    let par;
    await T('256 draw(big) smoothing high + getImageData', async () => { par = new OffscreenCanvas(256,256); const g = par.getContext('2d', {willReadFrequently: true}); g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high'; g.drawImage(big,0,0,256,256); g.getImageData(0,0,1,1); });
    await T('convertToBlob png parent', async () => (await par.convertToBlob({type:'image/png'})).size);
    await T('convertToBlob webp parent', async () => (await par.convertToBlob({type:'image/webp', quality: 0.8})).size);
    await T('convertToBlob png of 512', async () => (await big.convertToBlob({type:'image/png'})).size);
    await T('same with medium smoothing', async () => { const c = new OffscreenCanvas(256,256), g = c.getContext('2d', {willReadFrequently:true}); g.imageSmoothingQuality = 'medium'; g.drawImage(big,0,0,256,256); g.getImageData(0,0,1,1); });
    await T('same without willReadFrequently', async () => { const c = new OffscreenCanvas(256,256), g = c.getContext('2d'); g.drawImage(big,0,0,256,256); return (await c.convertToBlob({type:'image/png'})).size; });
    await T('digest', async () => { const u = new Uint8Array(70000).fill(7); const d = await crypto.subtle.digest('SHA-256', u); return d.byteLength; });
    await T('digest 1500x', async () => { const u = new Uint8Array(70000).fill(7); for (let i = 0; i < 1500; i++) await crypto.subtle.digest('SHA-256', u); });
    await T('opfs sync handle', async () => { const r = await navigator.storage.getDirectory(); const fh = await r.getFileHandle('t.bin', {create: true}); const h = await fh.createSyncAccessHandle(); h.truncate(0); h.write(new Uint8Array(10), {at: 0}); h.flush(); h.close(); return 'ok'; });
    postMessage(out); };`;
  const w = new Worker(URL.createObjectURL(new Blob([src])));
  return await new Promise(r => { w.onmessage = e => r(e.data); w.postMessage(1); });
}
"""
with sync_playwright() as p:
    b = p.webkit.launch(headless=True); pg = b.new_page(); pg.goto('http://127.0.0.1:18431/page.html')
    for r in pg.evaluate(js): print(r)
    print(b.version); b.close()
