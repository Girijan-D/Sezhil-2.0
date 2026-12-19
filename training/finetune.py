"""Fine-tune two quantized layers of the original Sezhil MobileNetV2 off the Pi."""
import os
os.environ.update(OPENBLAS_NUM_THREADS='2',OMP_NUM_THREADS='2')
import numpy as np, tflite
from pathlib import Path
from ai_edge_litert.interpreter import Interpreter
from PIL import Image
from hashlib import sha256

# The order matches the incremental download of additional non-tomato negatives.
def extract():
    model=Interpreter(model_path='leaf.tflite',num_threads=3,experimental_preserve_all_tensors=True)
    model.allocate_tensors()
    seen=set()
    x=[];y=[];groups=[];out=[]
    for group in ('test','train','data','more'):
        for p in sorted(Path('train' if group=='more' else group).glob('*/*.jpg')):
            if group=='train' and p.parent.name=='10' and int(p.stem[:2],16)>55:continue
            key=sha256(p.read_bytes()).digest()
            if key in seen:continue
            seen.add(key)
            a=np.asarray(Image.open(p).convert('RGB'),np.float32)/127.5-1
            for v in ([a] if group=='test' else [a,a[:,::-1]]):
                model.set_tensor(0,v[None])
                model.invoke()
                x.append(model.get_tensor(175)[0])
                out.append(model.get_tensor(178)[0])
                groups.append('train' if group=='more' else group)
                y.append(int(p.parent.name))
        print(group,len(x),flush=True)
    np.savez('features.npz',x=x,y=y,g=groups,base=out)

if not Path('features.npz').exists():extract()
buf=bytearray(Path('leaf.tflite').read_bytes())
m=tflite.Model.GetRootAsModel(buf,0)
def layer(j):
    t=m.Subgraphs(0).Tensors(j)
    raw=m.Buffers(t.Buffer()).DataAsNumpy()
    if t.Quantization().ScaleLength():
        scales=t.Quantization().ScaleAsNumpy()[:,None]
        q=raw.view('i1').reshape(len(scales),-1)
        def save(w):
            scales[:]=np.maximum(abs(w).max(1,keepdims=True)/127,1e-9)
            q[:]=np.round(w/scales).clip(-127,127)
        return q*scales,save
    return raw.view('<f4').copy(),lambda b:np.copyto(raw.view('<f4'),b)

layers=[layer(j) for j in [60,59,109,24]]
params=[a for a,_ in layers]
w,b,u,c=params
assert w.shape==(128,2048) and u.shape==(11,128)
data=np.load('features.npz')
x,y,g=data['x'],data['y'],data['g']
rng=np.random.default_rng(124)
def prob(x):
    z=np.maximum(x@w.T+b,0)@u.T+c
    z=np.exp(z-z.max(1,keepdims=True))
    return z/z.sum(1,keepdims=True)
def score(y,p):
    pred=p.argmax(1)
    high=(pred<10)&(p.max(1)>=.9)
    return [int(v.sum()) for v in [(y<10),(y<10)&(pred==y),(y==10)&(pred==y),high,high&(pred==y),high&(y==10)]]
# Split by original photograph, keeping the two orientations together.
val=np.zeros(len(y),bool)
for k in ['train','data']:
    ids=np.where(g==k)[0][::2]
    chosen=rng.permutation(ids)[:len(ids)//6]
    val[chosen]=val[chosen+1]=True
def learn(train,epochs,monitor=False):
    mom=[np.zeros_like(v) for v in params]
    var=[np.zeros_like(v) for v in params]
    step=0
    for epoch in range(epochs):
        ids=rng.permutation(np.flatnonzero(train))
        for i in range(0,len(ids),64):
            batch=ids[i:i+64]
            a=x[batch]
            h=np.maximum(a@w.T+b,0)
            mask=(rng.random(h.shape)>.2).astype('f')/.8
            z=(h*mask)@u.T+c
            z=np.exp(z-z.max(1,keepdims=True))
            d=z/z.sum(1,keepdims=True)
            d[np.arange(len(batch)),y[batch]]-=1
            d*=np.where((g[batch]=='train')&(y[batch]<10),1.7,1.)[:,None]
            d/=len(batch)
            dh=(d@u)*mask*(h>0)
            step+=1
            for p,f,s,grad,lr in zip(params,mom,var,[dh.T@a,dh.sum(0),d.T@(h*mask),d.sum(0)],[.00028,.001,.001,.001]):
                f*=.9;f+=.1*grad
                s*=.999;s+=.001*grad**2
                p-=lr*(f/(1-.9**step))/(np.sqrt(s/(1-.999**step))+1e-7)
        if monitor and epoch%2==1:
            print(epoch+1,*[score(y[v],prob(x[v])) for v in [val&(g=='train'),val&(g=='data')]],flush=True)
if __name__=='__main__':
    import sys
    if len(sys.argv)==1:
        print('validation baseline',*[score(y[v],data['base'][v]) for v in [val&(g=='train'),val&(g=='data')]])
        learn((g!='test')&~val,16,True)
    else:
        learn(g!='test',int(sys.argv[1]))
        for a,save in layers: save(a)
        Path('candidate.tflite').write_bytes(buf)
        i=Interpreter(model_content=bytes(buf),num_threads=3)
        i.allocate_tensors()
        seen=set();probs=[]
        for path in sorted(Path('test').glob('*/*.jpg')):
            key=sha256(path.read_bytes()).digest()
            if key in seen:continue
            seen.add(key)
            a=np.asarray(Image.open(path).convert('RGB'),np.float32)/127.5-1
            i.set_tensor(0,a[None]);i.invoke();probs.append(i.get_tensor(178)[0])
        print('train',sum(g!='test')//2)
        print('test: tomatoes, tomato correct, others correct, high, high correct, other accepted')
        print('before',score(y[g=='test'],data['base'][g=='test']))
        print('after',score(y[g=='test'],np.array(probs)))
