"""AF001-A manufacture script. Generic python/numpy/PIL only. Usage: mk.py <iter 1|2|3>"""
import sys, json, math, struct
import numpy as np
from PIL import Image, ImageDraw
IT = int(sys.argv[1]); OUT = '../out/'
W, H = 720, 452
HFOV = 70.0                      # INFERRED camera assumption (photo is ~wide)
F = (W/2)/math.tan(math.radians(HFOV/2))
CX, CY, CAMH = W/2, H/2, 2.6     # principal point; camera height above waterline (INFERRED from far-wall base row)
def wp(u, v, D):                 # back-project pixel (u,v) onto plane depth D
    return ((u-CX)*D/F, CAMH-(v-CY)*D/F)
V, Fc, M = [], [], []            # verts, tri faces, material per face
MAT = {'wall':(0.72,0.62,0.50),'dark':(0.05,0.05,0.05),'water':(0.15,0.35,0.28),'pillar':(0.30,0.24,0.20),
       'brick':(0.55,0.30,0.22),'stone':(0.62,0.56,0.46),'floor':(0.35,0.32,0.28)}
def addpoly(pts, mat):          # convex planar polygon, fan triangulation
    b = len(V); V.extend(pts)
    for i in range(1, len(pts)-1): Fc.append((b, b+i, b+i+1)); M.append(mat)
def box(x0,x1,y0,y1,z0,z1,mat):
    c=lambda x,y,z:(x,y,z)
    addpoly([c(x0,y0,z0),c(x1,y0,z0),c(x1,y1,z0),c(x0,y1,z0)],mat)   # near face (toward camera)
    addpoly([c(x0,y0,z1),c(x0,y1,z1),c(x1,y1,z1),c(x1,y0,z1)],mat)
    addpoly([c(x0,y0,z0),c(x0,y1,z0),c(x0,y1,z1),c(x0,y0,z1)],mat)
    addpoly([c(x1,y0,z0),c(x1,y0,z1),c(x1,y1,z1),c(x1,y1,z0)],mat)
    addpoly([c(x0,y1,z0),c(x1,y1,z0),c(x1,y1,z1),c(x0,y1,z1)],mat)
    addpoly([c(x0,y0,z0),c(x0,y0,z1),c(x1,y0,z1),c(x1,y0,z0)],mat)
def arch_profile(cx,w,y0,y1,pointed=True,n=8):
    r=w/2; ys=y1-r*1.1                        # spring line; apex rise ~1.1*half-width (ogive)
    right=[(cx+r*(1-t/n), ys+(y1-ys)*(1-(1-t/n)**2.2)) for t in range(0,n)]
    pts=[(cx-r,y0),(cx+r,y0)]+right+[(cx,y1)]+[(2*cx-x,y) for x,y in reversed(right)]
    return pts
def arch_prism(cx,w,y0,y1,z0,z1,mat,pointed=True):
    p=arch_profile(cx,w,y0,y1,pointed); n=len(p)
    addpoly([(x,y,z0) for x,y in p],mat)                    # front cap (visible)
    addpoly([(x,y,z1) for x,y in reversed(p)],mat)
    for i in range(n):
        a,b=p[i],p[(i+1)%n]
        addpoly([(a[0],a[1],z0),(b[0],b[1],z0),(b[0],b[1],z1),(a[0],a[1],z1)],mat)
def span(u0,u1,v0,v1,D):         # pixel rect -> world rect at depth D
    x0,y1=wp(u0,v0,D); x1,y0=wp(u1,v1,D); return x0,x1,y0,y1
# ---- observed feature table (pixel measurements read off the reference by eye; see features.json)
D=14.0                                              # INFERRED far wall depth
obs = {
 'far_wall': (205,515,10,322), 'water_line_v':322,
 'low_arch_L':(228,268,232,322),'low_arch_C':(322,398,235,322),'low_arch_R':(455,492,235,322),
 'up_arch_L':(220,268,80,198),'up_window_C':(323,398,85,198),'up_arch_R':(456,495,80,198),
 'band':(213,510,198,215),'cornice':(180,570,0,40),
 'pillar_L':(85,170,60,420),'pillar_R_near':(545,670,0,452),'pillar_L_near':(0,110,0,452)}
# ---- iteration 1: blockout (slabs only) ----------------------------------------------------
x0,x1,y0,y1=span(100,640,-40,322,D)
box(x0,x1,y0,y1,D,D+1.2,'wall')                                           # far wall slab
box(-9,9,-1.5,0,0,D,'water')                                              # pool/water + floor
xl,_=wp(0,0,D); xr,_=wp(720,0,D)
box(xl,xl+0.8,0,9,0,D,'pillar'); box(xr-0.8,xr,0,9,0,D,'pillar')         # side walls (blockout)
cx0,cx1,cy0,cy1=span(180,570,0,40,D); box(cx0,cx1,cy0,cy1,D-1.0,D+1.2,'stone')  # cornice
if IT>=2:
    # ---- iteration 2: openings, band, pillars, steps ----------------------------------------
    def opening(key,w_dep=1.2,pointed=True,mat='dark'):
        u0,u1,v0,v1=obs[key]; ax0,ax1,ay0,ay1=span(u0,u1,v0,v1,D)
        arch_prism((ax0+ax1)/2,ax1-ax0,ay0,ay1,D-0.05,D+w_dep,mat,pointed)
    for k in ('low_arch_L','low_arch_C','low_arch_R','up_arch_L','up_window_C','up_arch_R'): opening(k)
    bx0,bx1,by0,by1=span(*obs['band'],D); box(bx0,bx1,by0,by1,D-0.6,D,'stone')   # balcony band
    # brick pier courses between lower arches (visible brick lining at arch sides)
    for (u0,u1) in ((210,228),(268,285),(300,322),(398,418),(437,455),(492,508)):
        px0,px1,py0,py1=span(u0,u1,238,322,D); box(px0,px1,py0,py1,D-0.1,D,'brick')
    # near pillars (inferred depths)
    for key,dep in (('pillar_L',8.0),('pillar_R_near',4.5),('pillar_L_near',4.0)):
        u0,u1,v0,v1=obs[key]; a0,a1,b0,b1=span(u0,u1,v0,v1,dep); box(a0,a1,max(b0,-1.0),b1,dep,dep+1.4,'pillar')
    # water ledge steps along both sides
    for i in range(3):
        box(-5.0-0.9*i,-4.2-0.9*i,0.0-0.0,0.0+0.25*(3-i)*0.5,3.0,D-0.5,'floor')
        box(4.2+0.9*i,5.0+0.9*i,0.0,0.25*(3-i)*0.5,3.0,D-0.5,'floor')
if IT>=3:
    # ---- iteration 3: edits driven by it2 discrepancy log (see discrepancy.md) --------------
    for key in ('low_arch_C','up_window_C'):                                       # nested inner arch in centre bays
        u0,u1,v0,v1=obs[key]; ax0,ax1,ay0,ay1=span(u0+12,u1-12,v0+14 if key=='up_window_C' else v0+10,v1-6 if key=='up_window_C' else v1,D)
        arch_prism((ax0+ax1)/2,ax1-ax0,ay0,ay1,D+0.9,D+1.15,'wall')
    # upper-tier cornice shadow lip and overhanging gallery corbel row
    gx0,gx1,gy0,gy1=span(190,560,35,60,D); box(gx0,gx1,gy0,gy1,D-1.5,D,'stone')
    # waterline trim + ledge both sides so pool edge reads
    ex0,ex1,ey0,ey1=span(150,570,318,326,D); box(ex0,ex1,ey0,ey1,D-1.4,D,'floor')
# ---------------- write OBJ ----------------
with open(f'{OUT}it{IT}.obj','w') as f:
    f.write(f'# AF001-A iteration {IT}; units metres; +y up, +z away from camera\n')
    for v in V: f.write('v %.4f %.4f %.4f\n'%v)
    for mname in MAT:
        f.write(f'g {mname}\n')
        for (a,b,c),m in zip(Fc,M):
            if m==mname: f.write(f'f {a+1} {b+1} {c+1}\n')
# ---------------- write GLB (hand-rolled) ----------------
verts=np.array(V,dtype=np.float32); 
prims=[];buf=bytearray();views=[];accs=[];mats=[]
for mi,mname in enumerate(MAT):
    idx=[t for t,m in zip(Fc,M) if m==mname]
    if not idx: continue
    ia=np.array(idx,dtype=np.uint32).flatten()
    mats.append({'name':mname,'pbrMetallicRoughness':{'baseColorFactor':list(MAT[mname])+[1.0],'metallicFactor':0,'roughnessFactor':0.9},'doubleSided':True})
    off=len(buf); buf+=ia.tobytes(); views.append({'buffer':0,'byteOffset':off,'byteLength':ia.nbytes,'target':34963})
    accs.append({'bufferView':len(views)-1,'componentType':5125,'count':len(ia),'type':'SCALAR'})
    prims.append({'attributes':{'POSITION':0},'indices':len(accs)-1,'material':len(mats)-1})
off=len(buf); buf+=verts.tobytes(); views.append({'buffer':0,'byteOffset':off,'byteLength':verts.nbytes,'target':34962})
accs.insert(0,{'bufferView':len(views)-1,'componentType':5126,'count':len(verts),'type':'VEC3','min':verts.min(0).tolist(),'max':verts.max(0).tolist()})
for p in prims: p['indices']+=1
# accessor 0 is POSITION; indices accessors shift by 1; fix bufferView indices unaffected
gl={'asset':{'version':'2.0','generator':'AF001-A mk.py'},'scene':0,'scenes':[{'nodes':[0]}],'nodes':[{'mesh':0}],
    'meshes':[{'primitives':prims}],'materials':mats,'accessors':accs,'bufferViews':views,'buffers':[{'byteLength':len(buf)}]}
js=json.dumps(gl).encode(); js+=b' '*((4-len(js)%4)%4); buf+=b'\0'*((4-len(buf)%4)%4); gl['buffers'][0]['byteLength']=len(buf)
js=json.dumps(gl).encode(); js+=b' '*((4-len(js)%4)%4)
with open(f'{OUT}it{IT}.glb','wb') as f:
    f.write(struct.pack('<III',0x46546C67,2,12+8+len(js)+8+len(buf))); f.write(struct.pack('<II',len(js),0x4E4F534A)); f.write(js)
    f.write(struct.pack('<II',len(buf),0x004E4942)); f.write(buf)
# ---------------- render (painter's algorithm, pinhole camera) ----------------
P=np.array(V); cam=np.array([0,CAMH,0])
def proj(p): 
    x,y,z=p[0],p[1]-CAMH,p[2]; z=max(z,0.05); return (CX+F*x/z, CY-F*y/z)
order=sorted(range(len(Fc)),key=lambda i:-np.mean([V[j][2] for j in Fc[i]]))
img=Image.new('RGB',(W,H),(10,10,10)); d=ImageDraw.Draw(img)
for i in order:
    a,b,c=[np.array(V[j]) for j in Fc[i]]; n=np.cross(b-a,c-a); ln=np.linalg.norm(n)
    if ln<1e-9: continue
    n/=ln; sh=0.55+0.45*abs(n@np.array([0.3,0.5,-0.8])/np.linalg.norm([0.3,0.5,-0.8]))
    col=tuple(int(255*k*sh) for k in MAT[M[i]]); d.polygon([proj(a),proj(b),proj(c)],fill=col)
img.save(f'{OUT}it{IT}_render.png')
# ---------------- numeric check: projected opening bboxes vs observed table ----------------
side=Image.new('RGB',(W*2,H)); side.paste(Image.open('../ref/Adalaj_step_well.jpg').convert('RGB'),(0,0)); side.paste(img,(W,0)); side.save(f'{OUT}it{IT}_side_by_side.png')
a=np.asarray(img.convert('L'),dtype=float); r=np.asarray(Image.open('../ref/Adalaj_step_well.jpg').convert('L'),dtype=float)
def edges(x): gx=np.abs(np.diff(x,axis=1))[:-1]; gy=np.abs(np.diff(x,axis=0))[:,:-1]; return (gx+gy)>35
def dil(m,k=4):
    o=m.copy()
    for dy in range(-k,k+1):
        for dx in range(-k,k+1): o|=np.roll(np.roll(m,dy,0),dx,1)
    return o
ea,er=edges(a),edges(r)
prec=(ea&dil(er)).sum()/max(ea.sum(),1); rec=(er&dil(ea)).sum()/max(er.sum(),1)
def iou(u0,u1,v0,v1):
    sl=(slice(v0,v1),slice(u0,u1)); ma=a[sl]<45; mr=r[sl]<45; return (ma&mr).sum()/max((ma|mr).sum(),1)
res={'iter':IT,'tris':len(Fc),'verts':len(V),'edge_precision_4px':round(float(prec),3),'edge_recall_4px':round(float(rec),3)}
for k in ('low_arch_L','low_arch_C','low_arch_R','up_arch_L','up_window_C','up_arch_R'):
    u0,u1,v0,v1=obs[k]; res['dark_iou_'+k]=round(float(iou(u0,u1,v0,v1)),3)
res['whole_frame_mean_abs_lum_diff']=round(float(np.abs(a-r).mean()),1)
json.dump(res,open(f'{OUT}it{IT}_metrics.json','w'),indent=1); print(json.dumps(res))
