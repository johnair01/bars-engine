import json,sys,numpy as np
d=json.load(open(sys.argv[1])); out={}
def kab(A,B):
    A0=A-A.mean(0);B0=B-B.mean(0);U,S,Vt=np.linalg.svd(A0.T@B0);dd=np.sign(np.linalg.det(Vt.T@U.T));R=Vt.T@np.diag([1,1,dd])@U.T
    return np.linalg.norm((R@A0.T).T-B0,axis=1)
for v,r in d.items():
    out[v]={'shared_clips':r['shared'],'load':{'bytes':r['bytes'],'triangles':r['info']['triangles'],'joints':r['info']['joints'],'native_clips':[c['name'] for c in r['info']['clips']]},'clips':{}}
    for cn,c in r['clips'].items():
        F=np.array(c['collar']); rest=F[0]
        # first frame is time 0 of the clip; use per-clip frame 0 as the reference pose for the rigid fit
        rs=[float(np.sqrt((kab(rest,f)**2).mean())) for f in F]
        out[v]['clips'][cn]={'hairMaxEdgeRatio':c['hairMaxEdgeRatio'],'collarRMSmm_max':round(max(rs)*1000*1.0,2)}
json.dump(out,open(sys.argv[2],'w'),indent=1)
for v,o in out.items(): print(v,{k:(c['hairMaxEdgeRatio'],c['collarRMSmm_max']) for k,c in o['clips'].items()})
