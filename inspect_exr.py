import sys,json,io,os
from pathlib import Path
import OpenEXR,Imath,numpy as np
from PIL import Image
p=Path(sys.argv[1]);mode=sys.argv[2];side=p.parent.parent/'EXR_降噪折射'/p.name
def layers(path):
 f=OpenEXR.InputFile(str(path))
 try:
  header=f.header();names={}
  for ch in header['channels']:
   layer,_,component=ch.rpartition('.');names.setdefault(layer or 'Beauty',{})[component.lower()]=ch
  return names,header
 finally:f.close()
ls,hdr=layers(p);owner={k:p for k in ls}
if side.is_file():
 extra,_=layers(side);ls.update(extra);owner.update({k:side for k in extra})
box=hdr['dataWindow'];w=box.max.x-box.min.x+1;h=box.max.y-box.min.y+1
if mode=='list':
 print(json.dumps(dict(width=w,height=h,compression=str(hdr['compression']),layers=list(ls))));sys.exit()
label=sys.argv[3];mp=ls[label];f=OpenEXR.InputFile(str(owner[label]))
def read(k):return np.frombuffer(f.channel(mp[k],Imath.PixelType(Imath.PixelType.FLOAT)),dtype=np.float32).reshape(h,w)
if label.lower().startswith('crypto'):
 r=read('r').view('uint32');cov=np.nan_to_num(read('g')).clip(0,1)
 ar=np.stack([((r>>i)&255)/255*cov for i in (0,8,16)],axis=2)
elif all(k in mp for k in ('r','g','b')):
 ar=np.stack([read(k) for k in ('r','g','b')],axis=2);ar=np.nan_to_num(ar)
 if 'normal' in label.lower():ar=ar*.5+.5 if ar.min()<0 else ar
 elif label not in ('Shadow',):ar=np.where(ar<.0031308,12.92*ar,1.055*np.maximum(ar,0)**(1/2.4)-.055)
else:ar=read(next(iter(mp)))
im=Image.fromarray((np.nan_to_num(ar).clip(0,1)*255).astype('uint8'));im.save(sys.stdout.buffer,format='PNG',compress_level=1)
