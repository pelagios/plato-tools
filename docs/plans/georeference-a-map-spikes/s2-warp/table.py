import json, glob, os
out = []
for f in sorted(glob.glob('results/*.json')):
    b = os.path.basename(f)
    if b.startswith(('verify-', 'jsverify')) or 'lim12' in b or 'probe' in b: continue
    r = json.load(open(f)); res = r.get('result') or {}; T = res.get('timings', {})
    vf = f'results/verify-{r["label"]}.json'; v = json.load(open(vf)) if os.path.exists(vf) else {}
    g = (v.get('geometry_px') or {}).get('vs_fit_output_px') or {}
    rec = {'label': r['label'], 'browser': r['browser'], 'browser_version': r.get('version'), 'size_mp': r['size'], 'fit': r['fit'], 'tile_fmt': r['fmt'], 'mesh': r['mesh'], 'source': r['src'], 'params_extra': {k: v2 for k, v2 in r['params'].items() if k in ('smooth', 'grow', 'z', 'zOffset', 'tiffLevel', 'limit')},
           'outcome': r['outcome'][:300], 'wall_s': r.get('wall_s'), 'peak_rss_mb': r.get('peak_rss_mb'), 'idle_rss_mb': r.get('rss_idle_mb'), 'rss_cancel': {k: r[k] for k in r if 'cancel' in k},
           'z': res.get('z'), 'tiles': res.get('tiles'), 'leaf_tiles': res.get('leafTiles'), 'foldovers': res.get('foldovers'), 'triangles': res.get('tris'),
           'timings_ms': {k: round(x) for k, x in T.items()}, 'pmtiles_bytes': res.get('pmtiles_bytes'), 'tif_bytes': res.get('tif_bytes'), 'tif_dims': res.get('tif_dims'), 'sink': res.get('sink'),
           'frame_gaps_ms': r.get('gaps'), 'geometry_vs_fit_px': g, 'fit_vs_truth_px': v.get('fit_vs_truth_px'), 'holes': v.get('holes'), 'sha_compare': v.get('sha_compare'), 'go_verify_rc': (v.get('go_verify') or {}).get('rc'),
           'tiff_vs_pmtiles_leaf_max_abs_diff': [c.get('max_abs_diff') for c in v.get('tiff_vs_pmtiles_leaf', []) if 'max_abs_diff' in c]}
    out.append(rec)
json.dump(out, open('results-summary.json', 'w'), indent=1)
print(len(out), os.path.getsize('results-summary.json'))
for o in out:
    if not o['tiles'] or o['params_extra'] or o['source'] != 'png' or o['mesh'] != 64 or o['browser'] != 'chromium': continue
    t = o['timings_ms']; s = lambda k: f"{t.get(k,0)/1000:.1f}"
    print(f"{o['size_mp']:>3} {o['fit']:7s} {o['tile_fmt']:4s} z{o['z']} t{o['tiles']:>5} dec {s('decode_ms')} draw {s('render_ms')} pyr {s('pyramid_ms')} enc {s('encode_ms')} tiffz {s('tiff_prep_ms')} pm {(t['pmtiles_build_ms']+t['pmtiles_write_ms'])/1000:.1f} tifw {s('tiff_write_ms')} tot {s('total_ms')} wall {o['wall_s']} peak {o['peak_rss_mb']} pmMB {o['pmtiles_bytes']/1e6:.1f} tifMB {o['tif_bytes']/1e6:.1f} geom {o['geometry_vs_fit_px']['median']}/{o['geometry_vs_fit_px']['p90']}/{o['geometry_vs_fit_px']['max']}")
