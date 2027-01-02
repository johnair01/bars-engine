"""Train a fresh temporal model using only deterministic synthetic motions."""
from pathlib import Path
import argparse, base64, json
from synthetic import generate
import torch, torch.nn as nn,torch.nn.functional as F,sys,time,os,math,numpy as np
device='cuda' if torch.cuda.is_available()else'cpu'
torch.set_num_threads(2)
torch.set_float32_matmul_precision('high')
torch.backends.cudnn.allow_tf32=True
def log(*v):print(*v,flush=True)
def tensor(x):return torch.as_tensor(x,device=device,dtype=torch.float32)
def grid(z,keys):
 # z[B,K,27], keys[B,K] are all that we have for a movement. No channel of z
 # other than the key poses is read. No source velocities, phase, label, index etc.
 b,k,_=z.shape
 frames=torch.arange(41,device=z.device)
 bins=frames[None,:].expand(b,-1)
 clip=torch.arange(b,device=z.device)[:,None]
 left=torch.sum(bins[:,:,None]>=keys[:,None,:],2).sub(1).clamp(0,k-2)
 lo=keys[clip,left];hi=keys[clip,left+1]
 u=(bins-lo)/((hi-lo).clamp(min=1))
 return clip,lo,hi,u,bins,left
class Layer(nn.Module):
 def __init__(self,c,d):
  super().__init__();self.n=nn.LayerNorm(c)
  self.d=d
  self.l=nn.Linear(c,2*c)
  self.r=nn.Linear(2*c,c)
 def forward(self,z):
  y=self.n(z)
  # The shift is dilated. A point can see the nearest two anchors and the other arm.
  v=y.shape[-1]//4
  shift=torch.cat([F.pad(y[:,self.d:,:v],(0,0,0,self.d),mode='replicate'),
                   F.pad(y[:,:-self.d,v:2*v],(0,0,self.d,0),mode='replicate'),y[:,:,2*v:]],2)
  return z+.52*self.r(F.silu(self.l(shift)))
class Network(nn.Module):
 def __init__(self,width=128):
  super().__init__()
  self.c=width
  self.first=nn.Linear(176,width)
  self.blocks=nn.Sequential(*[Layer(width,d)for d in [1,2,4,8,12,6,3,1,1]])
  self.last=nn.Sequential(nn.LayerNorm(width),nn.Linear(width,96),nn.SiLU(),nn.Linear(96,54))
  self.register_buffer('scale',torch.tensor([.295,.155,.295,.155,.105,.105,.126,.13,.083]).repeat_interleave(3))
  self.register_buffer('center',torch.tensor([-.20,.4,-.56,-.19,.05,-.39,.20,.4,-.56,.19,.05,-.39,-.29,.135,.79,.29,.135,.79,0,.18,1.12,0,.34,-.04,0,0,0.]))
  self.register_buffer('w',torch.tensor([1.,.69,1.,.69,.53,.53,.64,.70,.47]).repeat_interleave(3))
 def forward(self,z,keys,sec):
  b,k,d=z.shape
  ii,lo,hi,u,bins,left=grid(z,keys)
  l=z[ii,left];r=z[ii,left+1];delta=r-l
  base=l+delta*u[:,:,None]
  offset=z[:,:1,:];final=z[:,-1:,:]-offset
  f0=(base-self.center)/(self.scale*2)
  span=(hi-lo)/40
  tau=bins/40
  dl=(bins-lo)/40;dr=(hi-bins)/40
  common=torch.stack((u,1-u,u*(1-u)*4,dl,dr,tau,1-tau,span,dl*sec[:,None],dr*sec[:,None],
         torch.sin(u*3.14159),torch.cos(u*3.14159),torch.sin(tau*3.14159),torch.cos(tau*3.14159)),2)
  diff=delta/self.scale
  inputs=torch.cat([f0, (base-offset)/self.scale, diff, diff/(.55+span[:,:,None]*sec[:,None,None]),
        (l-self.center)/(self.scale*2),final.expand(-1,41,-1)/self.scale,common],2)
  latent=self.blocks(self.first(inputs))
  raw=self.last(latent).float()
  # Two output channels per coordinate: a phase field (integrated) and a short-range offset.
  derivative,corr=torch.chunk(raw,2,dim=-1)
  integral=torch.cumsum(.09*derivative,dim=1)
  a=integral+.19*corr
  # Small smoothing stencil and first-order extrapolation just outside the span.
  ap=torch.cat([2*a[:,:1]-a[:,1:2],a,2*a[:,-1:]-a[:,-2:-1]],1)
  a=.25*(ap[:,:-2]+2*a+ap[:,2:])
  y=base+self.scale*(a-((1-u[:,:,None])*a[ii,lo]+u[:,:,None]*a[ii,hi]))
  return y
WEIGHTS=np.repeat(np.array([1.,.74,1.,.74,.88,.88,.9,1.1,1.1],dtype='f4'),3)
def select(x,depth=7):
 # x is a batch of shape (n,41,27). Expose one extra key at the maximum deviation
 # from piecewise linear prediction. Selection has access to the whole sequence.
 # The predictor subsequently sees just the chosen poses and their times.
 n=len(x);x=x*WEIGHTS
 ii=np.arange(n)[:,None];grid=np.arange(41)[None,:]
 a=np.zeros((n,41),np.int32);b=np.full((n,41),40,np.int32)
 picked=[np.zeros(n,int),np.full(n,40)]
 for k in range(2,depth):
  f=((grid-a)/np.maximum(1,b-a)).astype('f4')[:,:,None]
  error=x-(x[ii,a]*(1-f)+x[ii,b]*f)
  e=np.einsum('ntk,ntk->nt',error,error)
  q=np.where((grid-a>=2)&(b-grid>=2),e,-1.).argmax(1)
  picked.append(q)
  a=np.where((grid>=q[:,None])&(a<q[:,None]),q[:,None],a)
  b=np.where((grid<=q[:,None])&(b>q[:,None]),q[:,None],b)
 return np.column_stack(picked)
def sample(batch,ind,rank,aug,uniform=False):
 x,sec,k,tag=(q[ind]for q in batch);n=len(ind)
 if aug:
  # Spatial reflection and reversed temporal order. Mirror both shoulders and all arm coordinates.
  y=x.reshape(-1,41,9,3)
  mirror=y[:,:,[2,3,0,1,5,4,6,7,8],:]*tensor([-1,1,1])
  x=torch.where((torch.rand(n,device=x.device)<.5)[:,None,None],x,mirror.reshape(-1,41,27))
  back=torch.rand(n,device=x.device)<.35
  x=torch.where(back[:,None,None],x.flip(1),x)
  x[:,:,24:]=x[:,:,24:]-x[:,:1,24:]
  k=torch.where(back[:,None],40-k,k)
  sec=sec*(1+.032*torch.randn_like(sec)).clamp(.85,1.15)
 keys=k[:,:rank].sort(1).values
 if uniform:
  keys=torch.linspace(0,40,rank,device=x.device).round().long().expand(n,-1)
 z=x.gather(1,keys[:,:,None].expand(-1,-1,27))
 return x,sec,keys,z
def loss(net,y,x):
 S=net.w/net.scale
 # Both subtle and broad motions contribute; tiny static residuals get a finite floor.
 amp=(((x-x[:,:1])*S).square().mean((1,2))).sqrt().clamp(.22,2.)
 dist=(y-x)*S
 def rho(d):return ((d.square()+.00016).sqrt().mean((1,2))/amp).mean()
 v=dist.diff(dim=1);a=v.diff(dim=1)
 vel=(y*S).diff(dim=1);real=(x*S).diff(dim=1)
 e=lambda v: (v.square().reshape(-1,40,9,3).sum(-1)+.00015).sqrt()
 return rho(dist)+1.75*rho(v)+.50*rho(a)+.44*rho(e(vel)-e(real))+.30*rho(vel.diff(dim=1).diff(dim=1))+.32*rho(vel.diff(dim=1))
def validate(net,valid,maxrows=2000):
 net.eval()
 out={}
 with torch.no_grad():
  for rank in (3,5,7):
   stats=[]
   for ind in torch.arange(0,len(valid[1]),max(1,len(valid[1])//maxrows),device=device)[:maxrows].split(224):
    x,sec,k,z=sample(valid,ind,rank,False)
    y=net(z,k,sec)
    i,lo,hi,u,fr,left=grid(z,k)
    linear=z[i,left]+(z[i,left+1]-z[i,left])*u[:,:,None]
    for q in [y,linear]:
     assert torch.isfinite(q).all()
    d=lambda v:v.reshape(len(x),41,9,3)[:,:,[0,2]].norm(dim=-1).mean((1,2))
    v=lambda a:(a-x).reshape(len(x),41,9,3)[:,:,[0,2]].diff(dim=1).norm(dim=-1).mean((1,2))
    stats.append(torch.stack([d(y-x),d(linear-x),v(y),v(linear),d(y-x)<d(linear-x)],1))
   out[rank]=torch.cat(stats).mean(0).cpu().numpy().round(6).tolist()
 return out

def dataset(n, seed):
 x, sec = generate(n, seed)
 return tensor(x), tensor(sec), torch.as_tensor(select(x), device=device, dtype=torch.long), tensor(sec)

def train(path, steps=2400, seed=6413, width=128, count=96):
 torch.manual_seed(seed)
 rng=np.random.default_rng(seed)
 train=dataset(12288,seed)
 valid=dataset(768,seed+1)
 model=Network(width).to(device)
 opt=torch.optim.AdamW(model.parameters(),lr=.00165,weight_decay=.016,fused=device=='cuda')
 sch=torch.optim.lr_scheduler.OneCycleLR(opt,max_lr=.00165,total_steps=steps,pct_start=.09,div_factor=5.,final_div_factor=16.)
 n=len(train[0])

 path.mkdir(exist_ok=True,parents=True)
 best=1e9
 log('Training',seed,'on',device,n,'records, weights',sum(v.numel()for v in model.parameters()))
 start=time.perf_counter()
 for step in range(steps):
  model.train(); opt.zero_grad(set_to_none=True)
  if step%(n//count)==0:
   order=torch.randperm(n,device=device)[:(n//count)*count].view(-1,count)
  ind=order[step%len(order)]
  rank=int(rng.choice((3,5,7),p=(.40,.34,.26)))
  x,sec,k,z=sample(train,ind,rank,True,uniform=rng.random()<.12)
  y=model(z,k,sec)
  l=loss(model,y,x); l.backward()
  torch.nn.utils.clip_grad_norm_(model.parameters(),.7)
  opt.step(); sch.step()
  t=step+1
  if t in (1,60,200,steps)or t%400==0:
   s=validate(model,valid,240 if t<=60 else 2200)
   time_s=time.perf_counter()-start
   score=float(np.mean([u[0]/u[1]+.52*u[2]/u[3]for u in s.values()]))
   log(t,'loss %.4f'%l.item(),'validation',[(r,round(v[0]/v[1],3),round(v[4],3))for r,v in s.items()],round(time_s,1))

   if score<best:
    best=score
    winner={k:v.detach().cpu().clone() for k,v in model.state_dict().items()}
    epoch=t
 model.load_state_dict(winner)
 fields=[]; parts=[]; length=0
 for name,v in winner.items():
  a=v.numpy().astype('<f4').ravel()
  if not np.isfinite(a).all():raise ValueError('nonfinite model')
  fields.append([name,length,len(a)])
  length+=len(a)
  parts.append(a.tobytes())
 pack=dict(names=fields,weights=base64.b64encode(b''.join(parts)).decode('ascii'),count=length)
 (path/'synthetic.json').write_text(json.dumps(pack,separators=(',',':'))+'\n','utf8')
 results=dict(generator='synthetic.py',width=width,steps=steps,batch=count,seed=seed,checkpoint=epoch,
              train=n,validation=768,test=1024,parameters=sum(v.numel()for v in model.parameters()),
              columns=['wrist_error','linear_error','velocity_error','linear_velocity_error','fraction_won'],
              units='arm lengths, per tick for velocities', synthetic_test=validate(model,dataset(1024,seed+2)))
 (path/'metrics.json').write_text(json.dumps(results,indent=2)+'\n','utf8')
 log(results)

if __name__=='__main__':
 parser=argparse.ArgumentParser(description=__doc__)
 parser.add_argument('destination',type=Path)
 parser.add_argument('--steps',type=int,default=2400)
 args=parser.parse_args()
 if args.steps<10:parser.error('Use at least 10 steps')
 train(args.destination,args.steps)
