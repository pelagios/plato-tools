# usage: driver.py browser size fit fmt mesh [key=value ...]   (extras: src=png|jpg smooth= z= grow= cancel_after=seconds nosave=1 label=)
import sys, json, time, threading, subprocess, os, base64
from playwright.sync_api import sync_playwright
browser, size, fit, fmt, mesh = sys.argv[1:6]
ex = dict(a.split('=', 1) for a in sys.argv[6:])
src = ex.get('src', 'png'); label = ex.get('label') or f"{browser}-{size}-{fit}-{fmt}-m{mesh}-{src}" + ('-' + ex['tag'] if 'tag' in ex else '')
PORT = int(os.environ.get('PORT', '8765')); URL = f'http://127.0.0.1:{PORT}/page.html'
ME = os.getpid()
def tree_rss(roots):
    try: out = subprocess.run(['ps', '-eo', 'pid=,ppid=,rss='], capture_output=True, text=True).stdout
    except Exception: return 0
    kids, rss = {}, {}
    for l in out.splitlines():
        p = l.split()
        if len(p) == 3: pid, pp, r = map(int, p); kids.setdefault(pp, []).append(pid); rss[pid] = r
    tot, stack, seen = 0, list(roots), set()
    while stack:
        q = stack.pop()
        if q in seen: continue
        seen.add(q); tot += rss.get(q, 0); stack += kids.get(q, [])
    return tot * 1024
def children():
    out = subprocess.run(['ps', '-eo', 'pid=,ppid=,args='], capture_output=True, text=True).stdout
    return {int(l.split()[0]): l for l in out.splitlines() if l.split()[1] == str(ME)}
class Sampler(threading.Thread):
    def __init__(s, roots): super().__init__(daemon=True); s.roots = roots; s.peak = 0; s.cur = 0; s.stop = False; s.series = []; s.t0 = time.time()
    def run(s):
        while not s.stop:
            s.cur = tree_rss(s.roots); s.peak = max(s.peak, s.cur); s.series.append((round(time.time() - s.t0, 2), s.cur >> 20)); time.sleep(0.25)
R = {'label': label, 'browser': browser, 'size': size, 'fit': fit, 'fmt': fmt, 'mesh': int(mesh), 'src': src}
with sync_playwright() as p:
    before = set(children())
    bt = getattr(p, browser)
    b = bt.launch(headless=True); R['version'] = b.version
    drv = [pid for pid in children() if pid not in before or True]
    out = subprocess.run(['ps', '-eo', 'pid=,ppid='], capture_output=True, text=True).stdout
    drv = [pid for pid in children()]
    roots = [int(l.split()[0]) for l in out.splitlines() if int(l.split()[1]) in drv]   # grandchildren of this python = the browser, under playwright's node driver
    R['browser_roots'] = len(roots)
    smp = Sampler(roots); smp.start()
    pg = b.new_page(); pg.set_default_timeout(0)
    crashed = []; pg.on('crash', lambda *_: crashed.append(time.time()))
    pg.goto(URL); time.sleep(1.0); R['rss_idle_mb'] = smp.cur >> 20
    params = {'img': f'/img/s{size}.{src}', 'truth': f'/img/s{size}.json', 'fit': {'helmert': 'helmert', 'tps': 'thinPlateSpline'}[fit], 'fmt': fmt, 'mesh': int(mesh), 'out': label}
    for k in ('smooth', 'grow', 'zOffset', 'tiffLevel', 'limit'):
        if k in ex: params[k] = ex[k] if k == 'smooth' else float(ex[k])
    if 'z' in ex: params['z'] = int(ex['z'])
    R['params'] = params
    smp.peak = smp.cur; t0 = time.time(); stages = []
    try:
        pg.evaluate("(p)=>{startJob(p);return 1}", params)
        cancel_after = float(ex['cancel_after']) if 'cancel_after' in ex else None; cancelled = False
        while True:
            time.sleep(0.4)
            if crashed: R['outcome'] = 'TAB CRASH (page crash event)'; break
            try: st = pg.evaluate("state()")
            except Exception as e: R['outcome'] = 'evaluate failed: ' + str(e)[:200]; break
            pr = st['progress']; stages.append((round(time.time() - t0, 1), pr))
            if cancel_after and not cancelled and time.time() - t0 > cancel_after:
                R['cancel_at_s'] = round(time.time() - t0, 1); R['cancel_progress'] = pr; R['rss_before_cancel_mb'] = smp.cur >> 20; R['peak_before_cancel_mb'] = smp.peak >> 20
                pg.evaluate("cancel()"); cancelled = True; t1 = time.time()
                rel = []
                for i in range(16): time.sleep(0.5); rel.append(smp.cur >> 20)
                R['rss_after_cancel_mb_series_0.5s'] = rel; R['outcome'] = 'cancelled'
                break
            if st['result']:
                if 'error' in st['result']: R['outcome'] = 'ERROR: ' + st['result']['error'][:400]; R['partial'] = st['result'].get('partial')
                else: R['outcome'] = 'ok'; R['result'] = st['result']['done']
                break
            if time.time() - t0 > float(os.environ.get('RUN_TIMEOUT', '1500')): R['outcome'] = 'TIMEOUT'; break
        R['wall_s'] = round(time.time() - t0, 1); R['progress_log'] = stages[::max(1, len(stages) // 40)][-45:]
        if R['outcome'] != 'cancelled': R['peak_rss_mb'] = smp.peak >> 20
        try: R['gaps'] = pg.evaluate("gapStats()")
        except Exception as e: R['gaps'] = str(e)[:100]
        if R['outcome'] == 'ok' and 'nosave' not in ex:
            for ext in ('pmtiles', 'tif'):
                n = pg.evaluate("(n)=>fileInfo(n)", f'{label}.{ext}'); R[ext + '_size_read'] = n
                with open(f'out/{label}.{ext}', 'wb') as f:
                    off = 0
                    while off < n: f.write(base64.b64decode(pg.evaluate("([n,o,l])=>readChunk(n,o,l)", [f'{label}.{ext}', off, 6 << 20]))); off += 6 << 20
            pg.evaluate("clean()")
    except Exception as e:
        R['outcome'] = R.get('outcome') or 'DRIVER EXC: ' + str(e)[:300]
    smp.stop = True; R['rss_series'] = smp.series[::4]
    if R.get('outcome') != 'cancelled' and 'peak_rss_mb' not in R: R['peak_rss_mb'] = smp.peak >> 20
    try: b.close()
    except Exception: pass
json.dump(R, open(f'results/{label}.json', 'w'), indent=1)
r = R.get('result') or {}
print(label, R.get('outcome'), 'wall', R.get('wall_s'), 'peak', R.get('peak_rss_mb'), json.dumps(r.get('timings', {}), default=lambda x: round(x)), 'tiles', r.get('tiles'), 'pm', r.get('pmtiles_bytes'), 'tif', r.get('tif_bytes'), 'z', r.get('z'))
