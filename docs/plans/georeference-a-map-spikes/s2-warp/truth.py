# Truth: pixel (u,v) -> lon/lat for a sheet about 30 km across, rotated 3 degrees, with a smooth non-affine distortion.
import math
SIDE_M = 30000.0
LON0, LAT0 = -0.45, 51.75
THETA = math.radians(3.0)
AMP = 450.0          # metres of non-affine distortion (1.5% of the sheet)
def truth(u, v, W, H):
    fu, fv = u / W, v / H
    k = SIDE_M / W
    x, y = (u - W / 2) * k * 1.008, (v - H / 2) * k       # slight anisotropy
    e = x * math.cos(THETA) - y * math.sin(THETA)
    n = -(x * math.sin(THETA) + y * math.cos(THETA))
    e += AMP * math.sin(2 * math.pi * fv * 0.9 + 0.5) * (0.5 + fu)
    n += AMP * math.sin(2 * math.pi * fu * 1.1 + 1.0) * (1.5 - fv)
    lon = LON0 + e / (111320.0 * math.cos(math.radians(LAT0)))
    lat = LAT0 + n / 110574.0
    return lon, lat
CTRL = [(0.10, 0.12), (0.50, 0.08), (0.90, 0.15), (0.12, 0.50), (0.88, 0.55), (0.15, 0.90), (0.50, 0.92), (0.85, 0.88), (0.5, 0.5)]
GRID = 250   # grid line spacing in pixels at every size
def checks(W, H):
    out = []
    for i in range(7):
        for j in range(7):
            fu, fv = 0.07 + 0.143 * i, 0.07 + 0.143 * j
            u, v = round(fu * W / GRID) * GRID, round(fv * H / GRID) * GRID
            if any(math.hypot(u / W - c[0], v / H - c[1]) < 0.03 for c in CTRL): continue
            if (u, v) not in out: out.append((u, v))
    return out
