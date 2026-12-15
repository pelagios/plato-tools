import sys, io, json, subprocess
sys.path.insert(0,'pylib')
import numpy as np
from PIL import Image, ImageDraw
from pmtiles.reader import Reader, MmapSource
out=[]
for fit in ('helmert','tps'):
    lab=f'chromium-25-{fit}-png-m64-png'; R=json.load(open(f'results/{lab}.json')); z=R['result']['z']
    E=json.loads(subprocess.run(['node','expected.mjs','25',fit,str(z)],capture_output=True,text=True).stdout)
    rd=Reader(MmapSource(open(f'out/{lab}.pmtiles','rb'))); c=E['checks'][10]; cx,cy=c['fit']
    r=40; x0,y0=int(cx)-r,int(cy)-r; w=np.zeros((2*r,2*r,4),np.uint8)
    for ty in range(y0//256,(y0+2*r-1)//256+1):
        for tx in range(x0//256,(x0+2*r-1)//256+1):
            b=rd.get(z,tx,ty)
            if not b: continue
            t=np.array(Image.open(io.BytesIO(b)).convert('RGBA'))
            ax,ay=max(x0,tx*256),max(y0,ty*256); bx,by=min(x0+2*r,tx*256+256),min(y0+2*r,ty*256+256)
            w[ay-y0:by-y0,ax-x0:bx-x0]=t[ay-ty*256:by-ty*256,ax-tx*256:bx-tx*256]
    im=Image.fromarray(w).convert('RGB').resize((480,480),Image.NEAREST); d=ImageDraw.Draw(im)
    X,Y=(cx-x0)*6,(cy-y0)*6; d.line([(X-20,Y),(X+20,Y)],fill=(0,200,0)); d.line([(X,Y-20),(X,Y+20)],fill=(0,200,0))
    X,Y=(c['truth'][0]-x0)*6,(c['truth'][1]-y0)*6; d.ellipse([X-5,Y-5,X+5,Y+5],outline=(255,0,255),width=2)
    out.append(im)
s=Image.new('RGB',(970,480),'white'); s.paste(out[0],(0,0)); s.paste(out[1],(490,0)); s.save('samples/helmert-vs-tps-point.png')
