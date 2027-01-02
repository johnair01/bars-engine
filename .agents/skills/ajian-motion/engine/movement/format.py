"""Portable skeleton clips. The public format is readable JSON, local XYZW and metres."""
import json
from pathlib import Path
import numpy as np
from scipy.spatial.transform import Rotation, Slerp
from . import rig as g
from .dense import skeleton, Signals, estimate, settings

ROOT=Path(__file__).resolve().parents[1]

def dump(f,data):
    Path(f).write_text(json.dumps(data,ensure_ascii=True,allow_nan=False,separators=(',',':'))+'\n','utf8')

def read(f):
    return json.loads(Path(f).read_text('utf8'))

def rows(a):
    return np.round(np.asarray(a,dtype=float),6).tolist()

def rig_info():
    return dict(**skeleton(),names=[g.labels[i] for i in g.ids])

def resample(x, grid):
    # One unit interval per clip. Fix quaternion signs before normalized interpolation.
    x=np.array(x,dtype=float,copy=True)
    if x.ndim!=2 or x.shape[1]!=207 or len(x)<2 or not np.isfinite(x).all():
        raise ValueError('Expected two or more finite 207-value rows')
    q=x[:,3:].reshape(len(x),51,4)
    if np.max(abs(np.linalg.norm(q,axis=2)-1.))>.005: raise ValueError('Check quaternion norms')
    q[1:]*=np.where((q[1:]*q[:-1]).sum(2)<0,-1.,1.).cumprod(0)[...,None]
    t=np.asarray(grid)*(len(x)-1)
    a=np.clip(t.astype(int),0,len(x)-2)
    y=x[a]+(t-a)[:,None]*(x[a+1]-x[a])
    v=y[:,3:].reshape(len(y),51,4)
    v/=np.linalg.norm(v,axis=2,keepdims=True)
    return y

def valid_time(t):
    if not .1<=float(t)<=30:raise ValueError('Duration must be 0.1 to 30 seconds')
    return float(t)

def fit_dense(track):
    sec=valid_time(track['duration'])
    x=np.array(track['poses'])
    frames=max(4,round(sec*10)+1)
    data=resample(x,np.linspace(0,1,frames))
    info={'n':frames,'seconds':sec,'observed':np.arange(frames)}
    ctrl,_=estimate(Signals(data).build(),info,settings['main'])
    return ctrl

DEFAULT_KEYS = 21
KEY_COUNTS = (7, 13, 21)

def fit_sparse(track, count=DEFAULT_KEYS):
    from .sparse import comp,normalised,optimize
    t=valid_time(track['duration'])
    if 'grid' in track:
        grid=track['grid']
        if not (3<=len(grid)<=21 and grid[0]==0 and grid[-1]==40 and
                all(type(x) is int for x in grid) and min(np.diff(grid))>=2 and len(track['poses'])==len(grid)):
            raise ValueError('Use 3-21 grid indices from 0 through 40, including both endpoints and at least two ticks apart')
        # One pose per supplied key. No hidden frames in this path.
        q=resample(track['poses'],np.linspace(0,1,len(grid)))
    else:
        if count not in KEY_COUNTS:raise ValueError('Choose 7, 13 or 21')
        x=resample(track['poses'],np.linspace(0,1,41))
        y=normalised(g,x)
        grid=optimize(y[None],count)[count][0,1].tolist()
        q=x[grid]
    return comp(dict(grid=grid,u=[i/40 for i in grid],poses=q,sec=t))

def gait(kind,speed=None,seconds=None):
    from . import coordinated_run, locomotion, sprint
    if kind not in ('run','walk','sprint'):raise ValueError(kind)
    s=float(seconds if seconds is not None else (5.4 if kind=='sprint' else 4))
    if not 1.5<=s<=9:raise ValueError('Seconds must be in [1.5, 9]')
    if kind=='run':
        v=float(speed if speed is not None else 3.42)
        if not 1.92<=v<=4.05:raise ValueError('Run speed must be 1.92 to 4.05 m/s')
        actor=coordinated_run.generate(v,s)
    elif kind=='walk':
        v=float(speed if speed is not None else 1.18)
        if not .85<=v<=1.48:raise ValueError('Walk speed must be 0.85 to 1.48 m/s')
        actor=locomotion.generate(v,False,s)
    else:
        if speed is not None:raise ValueError('Sprint uses a built-in acceleration curve')
        actor=sprint.race(dur=s)
    root,q=actor.finish()
    poses=resample(np.column_stack((root,q.reshape(len(root),-1))),np.linspace(0,1,round(s*60)+1))
    return dict(duration=s,poses=rows(poses))
