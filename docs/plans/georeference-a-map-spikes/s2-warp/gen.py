import sys, json, math, numpy as np
from PIL import Image, ImageDraw, ImageFont
from truth import *
Image.MAX_IMAGE_PIXELS = None
name, W, H = sys.argv[1], int(sys.argv[2]), int(sys.argv[3])
rng = np.random.default_rng(20261215)
img = np.empty((H, W, 3), np.uint8)
low = rng.normal(0, 1, (H // 64 + 2, W // 64 + 2)).astype(np.float32)
import cv2
for y0 in range(0, H, 500):
    y1 = min(H, y0 + 500)
    mott = cv2.resize(low, (W + 128, H + 128), interpolation=cv2.INTER_CUBIC)[y0:y1, :W] if False else None
    n = rng.normal(0, 5, (y1 - y0, W, 1)).astype(np.float32)
    base = np.array([241, 232, 204], np.float32)
    m = cv2.resize(low, ((low.shape[1]) * 64, (low.shape[0]) * 64), interpolation=cv2.INTER_LINEAR)[y0:y1, :W, None] * 4
    img[y0:y1] = np.clip(base + n + m, 0, 255).astype(np.uint8)
im = Image.fromarray(img); del img
d = ImageDraw.Draw(im)
font = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf', 15)
GC = (150, 45, 45)
for x in range(0, W + 1, GRID): d.line([(x, 0), (x, H)], fill=GC, width=1)
for y in range(0, H + 1, GRID): d.line([(0, y), (W, y)], fill=GC, width=1)
for x in range(GRID, W, GRID):
    for y in range(GRID, H, GRID): d.text((x + 4, y + 3), f'{x},{y}', fill=GC, font=font)
# pen-and-ink: wandering coast / river lines (1-2 px black), hatching, text-like marks
sc = W / 5000
for k in range(int(40 * sc * sc) + 20):
    x, y = rng.uniform(0, W), rng.uniform(0, H); a = rng.uniform(0, 6.28); pts = [(x, y)]
    for s in range(int(rng.integers(40, 200))):
        a += rng.normal(0, 0.25); x += math.cos(a) * 6; y += math.sin(a) * 6; pts.append((x, y))
    d.line(pts, fill=(20, 20, 25), width=int(rng.choice([1, 1, 2])))
for k in range(int(300 * sc * sc) + 100):          # hatching patches
    x, y = rng.uniform(0, W - 120), rng.uniform(0, H - 120); n = int(rng.integers(6, 20)); sp = rng.choice([4, 5, 6])
    for i in range(n): d.line([(x, y + i * sp), (x + 60, y + i * sp + 20)], fill=(25, 25, 30), width=1)
for k in range(int(3000 * sc * sc) + 400):         # text-like marks: rows of short strokes
    x, y = rng.uniform(0, W - 200), rng.uniform(0, H - 20); h = int(rng.choice([8, 10, 12])); n = int(rng.integers(4, 14))
    for i in range(n):
        w = int(rng.integers(3, 8)); d.line([(x, y), (x + w, y + int(rng.integers(-h // 2, h // 2)))], fill=(15, 15, 20), width=1)
        d.line([(x + w // 2, y - h // 2), (x + w // 2, y + h // 2)], fill=(15, 15, 20), width=1); x += w + 3
cs = checks(W, H)
for (u, v) in cs: d.ellipse([u - 7, v - 7, u + 7, v + 7], fill=(0, 0, 255))
im.save(f'img/{name}.png', compress_level=1)
im.save(f'img/{name}.jpg', quality=90)
tr = {'name': name, 'W': W, 'H': H, 'grid': GRID,
      'controls': [{'u': c[0] * W, 'v': c[1] * H, 'lon': truth(c[0] * W, c[1] * H, W, H)[0], 'lat': truth(c[0] * W, c[1] * H, W, H)[1]} for c in CTRL],
      'checks': [{'u': u + 0.5, 'v': v + 0.5, 'lon': truth(u + 0.5, v + 0.5, W, H)[0], 'lat': truth(u + 0.5, v + 0.5, W, H)[1]} for (u, v) in cs]}
json.dump(tr, open(f'img/{name}.json', 'w'))
print(name, W, H, len(cs), 'checks')
