"""Offline release checks. Run with python tests/smoke.py in a clean extraction."""
from pathlib import Path
import json,os,subprocess,sys,tempfile
import numpy as np
root=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(root))
from movement.format import read,rig_info,fit_sparse,KEY_COUNTS
from movement.export import bvh
from motion import rebuild
from movement import rig

def check(output):
    x=np.asarray(output['poses'])
    assert x.ndim==2 and x.shape[1]==207 and np.isfinite(x).all()
    assert np.max(np.abs(np.linalg.norm(x[:,3:].reshape(-1,4),axis=1)-1))<1e-4
    assert output['duration']>0 and np.max(np.ptp(x,axis=0))>1e-5

def run():
    assert rig_info()==read(root/'rig.json')
    catalog=read(root/'examples/index.json')
    assert len({e['id'] for e in catalog})==len(catalog)==18
    assert [e['number'] for e in catalog]==[8,9,10,12,13,14,16,17,21,23,25,26,27,28,30,31,32,35]
    assert {x.stem for x in (root/'examples').glob('*.json')}=={'index',*(e['id'] for e in catalog)}
    assert not list((root/'recipes').glob('*.json'))
    def generate(path,*args):
        subprocess.run([sys.executable,'-B',str(root/'motion.py'),*args,'--out',str(path)],check=True,cwd=path.parent)
        clip=read(path);check(clip);return clip
    with tempfile.TemporaryDirectory() as temp:
        folder=Path(temp)
        for e in catalog:
            name=e['id']
            sample=read(root/e['path']);check(sample)
            clip=generate(folder/(name+'.json'),'--example',name)
            if e['solver']=='clip':
                assert clip['controller']=='template' and clip['poses']==sample['poses']
                if name=='chop-wrist':
                    stage=clip['kitchen']
                    assert len(stage['setup']['cuts'])==7 and len(clip['poses'])==705
                    assert stage==sample['kitchen']
                    assert all(0<t<clip['duration'] for t in stage['setup']['cuts'])
                    assert len(clip['props']['knife']['xyz_xyzw'])==705
                    assert len(stage['channels'])==14*705 and len(stage['pieces'])==1409*7*3
            else:
                assert clip['controller']==('coordinated-run' if name=='run' else name)
                assert np.allclose(clip['poses'],sample['poses'],atol=1e-4)
        # A test signal verifies reconstruction independently of the motion catalog.
        signal=np.zeros((41,207))
        signal[:,1]=.91
        signal[:,6::4]=1
        u=np.arange(41)*np.pi/40
        ix=3+4*list(rig.ids).index(34)
        signal[:,ix]=np.sin(.18*np.sin(u))
        signal[:,ix+3]=np.cos(.18*np.sin(u))
        curve=dict(duration=2,poses=signal.tolist())
        for n in KEY_COUNTS:
            anim=rebuild(curve,n);check(anim)
            assert len(anim['inputTicks'])==n
        dest=folder/'output.bvh'
        bvh(dest,anim)
        text=dest.read_text('ascii')
        assert text.count('JOINT ')==50 and text.startswith('HIERARCHY\nROOT hips')
        table=np.loadtxt(text.split('Frame Time: ')[1].splitlines()[1:])
        assert table.shape==(len(anim['poses']),156) and np.isfinite(table).all()
        sparse=dict(duration=2,grid=[0,10,20,30,40],poses=curve['poses'][::10])
        check(rebuild(sparse))
        try:fit_sparse(dict(sparse,grid=[0,5,5,6,40]))
        except ValueError:pass
        else:raise AssertionError('Invalid times accepted')
        try:fit_sparse(read(root/'examples/run.json'))
        except ValueError:pass
        else:raise AssertionError('Moving feet accepted')
    print('PASS | 18 examples | 7 cuts | 3 reconstruction budgets | BVH | custom poses | guards')

if __name__=='__main__':run()
