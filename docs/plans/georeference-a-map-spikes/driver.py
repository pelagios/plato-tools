import sys, json, time, threading, subprocess, psutil, os
from playwright.sync_api import sync_playwright
PORT=int(os.environ['PORT']); URL=f'http://127.0.0.1:{PORT}/page.html'
which=sys.argv[1]; mode=sys.argv[2]  # canvas | decode | encode
sizes=sys.argv[3].split(',') if len(sys.argv)>3 else ['25','50','100','150']
DIM={'25':(5000,5000),'50':(7000,7143),'100':(10000,10000),'150':(12250,12245)}
class Mem:
    def __init__(s,pid): s.p=psutil.Process(pid); s.peak=0; s.cur=0; s.stop=False; s.t=threading.Thread(target=s.run,daemon=True); s.t.start()
    def rss(s):
        try:
            tot=0
            for q in [s.p]+s.p.children(recursive=True):
                try: tot+=q.memory_info().rss
                except Exception: pass
            return tot
        except Exception: return 0
    def run(s):
        while not s.stop:
            s.cur=s.rss(); s.peak=max(s.peak,s.cur); time.sleep(0.05)
    def reset(s): s.peak=s.cur=s.rss(); return s.cur
def mb(x): return round(x/1048576)
def launch(p):
    kw={}
    b=getattr(p,which).launch(headless=True,**kw)
    return b
def pid_of(b):
    # find browser root process: child of our python whose cmdline contains the executable
    me=psutil.Process()
    cs=[c for c in me.children(recursive=False)]
    return max(cs,key=lambda c:c.create_time()).pid
out=[]
def emit(**k): print(json.dumps(k),flush=True)
with sync_playwright() as p:
    b=launch(p); print('VERSION',which,b.version,flush=True); b.close()
    def fresh():
        b=launch(p); pid=pid_of(b); pg=b.new_page(); pg.set_default_timeout(600000); pg.goto(URL); m=Mem(pid); return b,pg,m
    def jscall(pg,ctx,fn,*args): return pg.evaluate("([c,f,a])=>call(c,f,...a)",[ctx,fn,list(args)])
    if mode=='canvas':
        L=[(5000,5000),(7071,7071),(10000,10000),(12250,12245),(14000,14000),(16384,16384),(16385,16385),(20000,20000),(16384,1),(16385,1),(32767,1),(32768,1),(32767,8000)]
        for ctx,kind in [('main','offscreen'),('main','dom'),('worker','offscreen')]:
            for w,h in L:
                b,pg,m=fresh()
                try:
                    if ctx=='worker': pg.evaluate("startWorker()")
                    base=m.reset(); t=time.time()
                    r=jscall(pg,ctx,'canvasTest',w,h,kind)
                    r['peak_mb']=mb(m.peak); r['ctx']=ctx; emit(**r)
                except Exception as e: emit(ctx=ctx,kind=kind,w=w,h=h,crash=str(e)[:150])
                m.stop=True
                try: b.close()
                except Exception: pass
    elif mode=='decode':
        for sz in sizes:
          for fmt in ['jpg','png']:
            for ctx in ['main','worker']:
                name=f'img{sz}.{fmt}'
                b,pg,m=fresh(); rec=dict(img=name,ctx=ctx)
                try:
                    if ctx=='worker': pg.evaluate("startWorker()")
                    rec['load']=jscall(pg,ctx,'load',name); jscall(pg,ctx,'setDim',*DIM[sz])
                    time.sleep(0.5); rec['rss_after_load_mb']=mb(m.reset())
                    # crops first
                    r=jscall(pg,ctx,'crops',16,1024); rec['crops16']=r; rec['crop_peak_mb']=mb(m.peak)
                    time.sleep(0.5); m.reset()
                    r=jscall(pg,ctx,'whole'); rec['whole']=r; rec['whole_peak_mb']=mb(m.peak)
                    time.sleep(1); rec['rss_after_whole_close_mb']=mb(m.reset())
                    # decode once, keep, draw tiles
                    r=jscall(pg,ctx,'keepWhole'); rec['keep']=r
                    time.sleep(0.5); rec['rss_holding_bitmap_mb']=mb(m.reset())
                    if r.get('ok'):
                        rec['tiles256']=jscall(pg,ctx,'tiles',100,256); rec['tiles1024']=jscall(pg,ctx,'tiles',16,1024)
                        rec['rss_after_tiles_mb']=mb(m.reset())
                    jscall(pg,ctx,'release')
                    emit(**rec)
                except Exception as e:
                    rec['crash']=str(e)[:200]; rec['peak_mb']=mb(m.peak); emit(**rec)
                m.stop=True
                try: b.close()
                except Exception: pass
    elif mode=='encode':
        for ctx in ['main','worker']:
            b,pg,m=fresh()
            try:
                if ctx=='worker': pg.evaluate("startWorker()")
                emit(ctx=ctx,env=jscall(pg,ctx,'env'))
                for size in (256,512):
                    for typ,q in (('image/png',None),('image/webp',0.8),('image/jpeg',0.8)):
                        try: emit(ctx=ctx,**jscall(pg,ctx,'enc',size,typ,q,200))
                        except Exception as e: emit(ctx=ctx,size=size,req=typ,err=str(e)[:150])
            except Exception as e: emit(ctx=ctx,crash=str(e)[:200])
            m.stop=True; b.close()
