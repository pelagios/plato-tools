import json, glob, os
rows = []
for f in sorted(glob.glob('results/*.json')):
    if os.path.basename(f).startswith(('verify-','jsverify')) or 'cancel' in f or 'lim12' in f or 'probe' in f: continue
    r = json.load(open(f)); res = r.get('result') or {}; T = res.get('timings', {}); v = {}
    vf = f.replace('results/', 'results/verify-')
    if os.path.exists(vf): v = json.load(open(vf))
    g = (v.get('geometry_px') or {}).get('vs_fit_output_px') or {}
    ft = v.get('fit_vs_truth_px') or {}
    s = lambda k: round(T.get(k, 0) / 1000, 1) if k in T else '-'
    rows.append(f"{r['label']:44s} {r['outcome'][:12]:12s} z{res.get('z','-')} tiles {res.get('tiles','-')} (leaf {res.get('leafTiles','-')}) dec {s('decode_ms')} mesh {s('mesh_ms')} rend {s('render_ms')} pyr {s('pyramid_ms')} enc {s('encode_ms')} tifz {s('tiff_prep_ms')} pmb {s('pmtiles_build_ms')} pmw {s('pmtiles_write_ms')} tifw {s('tiff_write_ms')} tot {s('total_ms')} | peak {r.get('peak_rss_mb')}MB idle {r.get('rss_idle_mb')} | pm {round(res.get('pmtiles_bytes',0)/1e6,1)}MB tif {round(res.get('tif_bytes',0)/1e6,1)}MB | geomErr med/p90/max {g.get('median')}/{g.get('p90')}/{g.get('max')} fit-truth med {ft.get('median') if ft else None} | sha bad {(v.get('sha_compare') or {}).get('mismatch')} go rc {(v.get('go_verify') or {}).get('rc')} holes {(v.get('holes') or {}).get('transparent_px_inside')} gaps max {(r.get('gaps') or {}).get('max') if isinstance(r.get('gaps'),dict) else r.get('gaps')}")
print('\n'.join(rows))
