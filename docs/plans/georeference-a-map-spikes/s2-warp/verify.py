# usage: verify.py label   -> results/verify-<label>.json
import sys, json, subprocess, hashlib, io, os, re
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), 'pylib'))
import numpy as np, cv2
from PIL import Image, ImageDraw
from pmtiles.reader import Reader, MmapSource
label = sys.argv[1]; R = json.load(open(f'results/{label}.json')); res = R['result']
size, fit = R['size'], os.environ.get('FITOVERRIDE', R['fit']); SUF = '-NEGCONTROL' if 'FITOVERRIDE' in os.environ else ''; z = res['z']; pm = f'out/{label}.pmtiles'; tif = f'out/{label}.tif'
GO = '/tmp/claude-1000/s/916555523436/scratchpad/spike-s45/gopm/x/pmtiles'
V = {'label': label}
fh = open(pm, 'rb'); rd = Reader(MmapSource(fh)); h = rd.header(); V['header'] = {k: h[k] for k in ('version', 'tile_type', 'internal_compression', 'tile_compression', 'min_zoom', 'max_zoom', 'addressed_tiles_count', 'tile_entries_count', 'tile_contents_count', 'leaf_directory_length', 'clustered')}
# (a) tile bytes vs what the worker wrote
bad = missing = 0
for k, want in res['tileSha'].items():
    zz, x, y = map(int, k.split('/')); b = rd.get(zz, x, y)
    if b is None: missing += 1
    elif hashlib.sha256(b).hexdigest() != want: bad += 1
V['sha_compare'] = {'tiles': len(res['tileSha']), 'mismatch': bad, 'missing': missing, 'header_addressed': h['addressed_tiles_count']}
g = subprocess.run([GO, 'verify', pm], capture_output=True, text=True); V['go_verify'] = {'rc': g.returncode, 'out': (g.stdout + g.stderr).strip()[-300:]}
# (c) geometry from the leaf tiles
E = json.loads(subprocess.run(['node', 'expected.mjs', str(size), fit, str(z)], capture_output=True, text=True, check=True).stdout)
cache = {}
def tile(x, y):
    k = (x, y)
    if k not in cache:
        b = rd.get(z, x, y); cache[k] = np.array(Image.open(io.BytesIO(b)).convert('RGBA')) if b else None
        if len(cache) > 400: cache.pop(next(iter(cache)))
    return cache[k]
def window(cx, cy, r):
    x0, y0 = int(cx) - r, int(cy) - r; out = np.zeros((2 * r, 2 * r, 4), np.uint8)
    for ty in range(y0 // 256, (y0 + 2 * r - 1) // 256 + 1):
        for tx in range(x0 // 256, (x0 + 2 * r - 1) // 256 + 1):
            t = tile(tx, ty)
            if t is None: continue
            ax, ay = max(x0, tx * 256), max(y0, ty * 256); bx, by = min(x0 + 2 * r, tx * 256 + 256), min(y0 + 2 * r, ty * 256 + 256)
            out[ay - y0:by - y0, ax - x0:bx - x0] = t[ay - ty * 256:by - ty * 256, ax - tx * 256:bx - tx * 256]
    return out, x0, y0
ef, et, found, lost = [], [], 0, []
for c in E['checks']:
    w, x0, y0 = window(c['fit'][0], c['fit'][1], 24)
    m = (w[..., 2] > 150) & (w[..., 0] < 110) & (w[..., 1] < 110) & (w[..., 3] > 128)
    if m.sum() < 40: lost.append([c['u'], c['v'], int(m.sum())]); continue
    ys, xs = np.nonzero(m); cxm, cym = xs.mean() + 0.5 + x0, ys.mean() + 0.5 + y0
    ef.append(float(np.hypot(cxm - c['fit'][0], cym - c['fit'][1]))); et.append(float(np.hypot(cxm - c['truth'][0], cym - c['truth'][1])))
q = lambda a: {'n': len(a), 'median': round(float(np.median(a)), 2), 'p90': round(float(np.percentile(a, 90)), 2), 'max': round(float(max(a)), 2)} if a else None
V['geometry_px'] = {'check_points': len(E['checks']), 'found': len(ef), 'not_found': lost, 'vs_fit_output_px': q(ef), 'vs_truth_output_px': q(et), 'out_res_m': E['res']}
# fit-vs-truth for reference at the same points (no warp involved)
V['fit_vs_truth_px'] = q([float(np.hypot(c['fit'][0] - c['truth'][0], c['fit'][1] - c['truth'][1])) for c in E['checks']])
# holes / seams: transparent pixels inside the footprint shrunk by ~4 px
poly = [tuple(p) for p in E['outline']]; keys = [k for k in res['tileSha'] if k.startswith(f'{z}/')]
holes = tiles_hit = worst = inside_px = 0; worst_k = None
for k in keys:
    _, x, y = map(int, k.split('/')); t = tile(x, y)
    m = Image.new('L', (768, 768), 0); ImageDraw.Draw(m).polygon([(px - (x - 1) * 256, py - (y - 1) * 256) for px, py in poly], fill=255)
    m = (cv2.erode(np.array(m), np.ones((9, 9), np.uint8)) > 0)[256:512, 256:512]; n = int(((t[..., 3] < 250) & m).sum()); inside_px += int(m.sum())
    if n: holes += n; tiles_hit += 1
    if n > worst: worst, worst_k = n, k
V['holes'] = {'leaf_tiles': len(keys), 'footprint_px_checked': inside_px, 'transparent_px_inside': holes, 'tiles_affected': tiles_hit, 'worst_tile': worst_k, 'worst_px': worst}
# (b) GeoTIFF
gi = subprocess.run(['gdalinfo', tif], capture_output=True, text=True).stdout
keep = [l.strip() for l in gi.splitlines() if re.search(r'Size is|Origin|Pixel Size|Block=|COMPRESSION|EPSG",3857|Driver|PROJCRS|Upper Left|Lower Right|INTERLEAVE', l)]
V['gdalinfo'] = keep[:14]
tx0, ty0, tx1, ty1 = res['tileRange']; nx = tx1 - tx0 + 1; sample = [(tx0, ty0), (tx1, ty1), ((tx0 + tx1) // 2, (ty0 + ty1) // 2), (tx0 + 3, ty0 + 5), (tx1 - 2, ty0 + 2), (tx0 + 1, ty1 - 1)]
cmp = []
for (x, y) in sample:
    if f'{z}/{x}/{y}' not in res['tileSha']: cmp.append({'tile': [x, y], 'in_archive': False}); continue
    subprocess.run(['gdal_translate', '-q', '-of', 'PNG', '-srcwin', str((x - tx0) * 256), str((y - ty0) * 256), '256', '256', tif, '/tmp/claude-1000/s/916555523436/scratchpad/spike-s2w/_w.png'], check=True)
    a = np.array(Image.open('_w.png').convert('RGB')).astype(int); t = tile(x, y).astype(int); al = t[..., 3:4]
    comp = (t[..., :3] * al + 255 * (255 - al) + 127) // 255
    cmp.append({'tile': [x, y], 'max_abs_diff': int(np.abs(a - comp).max()), 'mean_abs_diff': round(float(np.abs(a - comp).mean()), 3)})
V['tiff_vs_pmtiles_leaf'] = cmp
os.makedirs('samples', exist_ok=True)
json.dump(V, open(f'results/verify-{label}{SUF}.json', 'w'), indent=1, default=str); print(json.dumps({k: V[k] for k in ('sha_compare', 'go_verify', 'geometry_px', 'fit_vs_truth_px', 'holes', 'tiff_vs_pmtiles_leaf')}, indent=None, default=str))
print('\n'.join(V['gdalinfo']))
