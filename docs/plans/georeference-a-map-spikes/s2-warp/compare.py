import sys, io, json, os
sys.path.insert(0,'pylib')
import numpy as np
from PIL import Image
from pmtiles.reader import Reader, MmapSource
A, B = sys.argv[1], sys.argv[2]
ra = json.load(open(f'results/{A}.json'))['result']; z = ra['z']
da = Reader(MmapSource(open(f'out/{A}.pmtiles','rb'))); db = Reader(MmapSource(open(f'out/{B}.pmtiles','rb')))
keys = [k for k in ra['tileSha'] if k.startswith(f'{z}/')]
rows = []; best = None
for k in keys:
    _, x, y = map(int, k.split('/'))
    a = np.array(Image.open(io.BytesIO(da.get(z, x, y))).convert('RGBA')).astype(float); b = np.array(Image.open(io.BytesIO(db.get(z, x, y))).convert('RGBA')).astype(float)
    if (a[..., 3] < 255).any(): continue
    La, Lb = a[..., :3].mean(2), b[..., :3].mean(2); dark = La < 90
    if dark.mean() < 0.01: continue
    mse = ((a[..., :3] - b[..., :3]) ** 2).mean(); psnr = 10 * np.log10(255 ** 2 / mse)
    rows.append((psnr, dark.sum(), (Lb < 90).sum(), np.abs(La - Lb)[dark].mean(), np.abs(a[..., :3] - b[..., :3]).max()))
    if best is None or dark.sum() > best[0]: best = (dark.sum(), x, y, a, b)
r = np.array(rows)
print(A, 'vs', B, 'opaque tiles with line-work:', len(r), 'PSNR dB median/min', round(np.median(r[:, 0]), 1), round(r[:, 0].min(), 1), '| dark px png/webp (sum)', int(r[:, 1].sum()), int(r[:, 2].sum()), '| mean |dL| on dark px median', round(np.median(r[:, 3]), 1), '| max channel diff max', int(r[:, 4].max()))
_, x, y, a, b = best; c = (96, 96, 96 + 80, 96 + 80)
def crop(t): return Image.fromarray(t[c[1]:c[3], c[0]:c[2], :3].astype(np.uint8)).resize((480, 480), Image.NEAREST)
s = Image.new('RGB', (970, 480), 'white'); s.paste(crop(a), (0, 0)); s.paste(crop(b), (490, 0)); s.save(f'samples/cmp-{A}-vs-{B}.png'); print('saved', x, y)
