import sys, os, json, io, subprocess
sys.path.insert(0,'pylib')
import numpy as np, cv2
from PIL import Image, ImageDraw
from pmtiles.reader import Reader, MmapSource
label=sys.argv[1]; R=json.load(open(f'results/{label}.json'))['result']; z=R['z']
E=json.loads(subprocess.run(['node','expected.mjs',str(R['W'] if False else json.load(open(f'results/{label}.json'))['size']),json.load(open(f'results/{label}.json'))['fit'],str(z)],capture_output=True,text=True).stdout)
rd=Reader(MmapSource(open(f'out/{label}.pmtiles','rb'))); poly=[tuple(p) for p in E['outline']]
for k in R['tileSha']:
    if not k.startswith(f'{z}/'): continue
    _,x,y=map(int,k.split('/')); t=np.array(Image.open(io.BytesIO(rd.get(z,x,y))).convert('RGBA'))
    m=Image.new('L',(768,768),0); ImageDraw.Draw(m).polygon([(px-(x-1)*256,py-(y-1)*256) for px,py in poly],fill=255)
    m=(cv2.erode(np.array(m),np.ones((9,9),np.uint8))>0)[256:512,256:512]; bad=(t[...,3]<250)&m
    if bad.any():
        ys,xs=np.nonzero(bad); print(k,'n',bad.sum(),'at tile px',list(zip(xs[:6],ys[:6])),'alpha',t[ys[:6],xs[:6],3])
