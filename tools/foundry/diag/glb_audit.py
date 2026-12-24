import json,struct,sys,hashlib,numpy as np
p=sys.argv[1]
b=open(p,'rb').read()
print('sha256',hashlib.sha256(b).hexdigest(),'bytes',len(b))
l=struct.unpack('<I',b[12:16])[0]; j=json.loads(b[20:20+l]); off=20+l+8
bin_=b[off:]
bv=j['bufferViews'];ac=j['accessors']
def acc(i):
    a=ac[i];v=bv[a['bufferView']];n={'SCALAR':1,'VEC2':2,'VEC3':3,'VEC4':4,'MAT4':16}[a['type']]
    dt={5126:'<f4',5125:'<u4',5123:'<u2',5121:'u1',5122:'<i2'}[a['componentType']]
    o=v.get('byteOffset',0)+a.get('byteOffset',0)
    arr=np.frombuffer(bin_,dtype=dt,count=a['count']*n,offset=o).reshape(a['count'],n) if 'byteStride' not in v else None
    return arr
tri=0
for m in j['meshes']:
    for pr in m['primitives']:
        tri+=ac[pr['indices']]['count']//3
print('meshes',len(j['meshes']),'tris',tri,'skins',len(j.get('skins',[])),'joints',[len(s['joints']) for s in j['skins']])
print('materials',len(j['materials']),'textures',len(j.get('textures',[])),'images',len(j.get('images',[])))
print('anims',[(a['name'],len(a['channels'])) for a in j['animations']])
print('extensions',j.get('extensionsUsed'))
for i,n in enumerate(j['nodes']):
    if 'mesh' in n: print(i,n.get('name'),j['meshes'][n['mesh']].get('name'),'skin' in n)
