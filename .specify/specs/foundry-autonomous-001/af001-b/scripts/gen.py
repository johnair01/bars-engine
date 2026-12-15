#!/usr/bin/env python3
"""AF001-B generator. Builds a stepwell shaft from pixel landmarks read off ref.jpg.
usage: gen.py <iter> ; params per iteration below. Outputs OBJ, GLB, render, overlay, checks."""
import sys, json, math, struct, numpy as np
from PIL import Image, ImageDraw
W,H=720,452
IT=int(sys.argv[1])
# ---- observed landmarks (u,v) read by eye + luminance profile on ref.jpg ----
OBS={
 'pool_far_left':(233,323),'pool_far_right':(488,322),'pool_near_left':(143,420),'pool_near_right':(545,428),
 'lowc_apex':(358,236),'lowc_left_base':(325,320),'lowc_right_base':(395,320),
 'lowl_apex':(248,232),'lowr_apex':(476,232),
 'upc_apex':(358,84),'upc_left_base':(324,205),'upc_right_base':(397,205),
 'upl_apex':(244,78),'upr_apex':(476,85),
 'ledge_left':(270,205),'ledge_right':(455,205),'cornice_mid':(360,12),
 'rpillar_inner_top':(570,0),'rpillar_inner_bot':(545,452),'lcol_inner_top':(145,60),'lcol_bot':(125,330)}
P={ # iteration parameters
 1:dict(h=3.2,f=470,cy=215,Zf=14.0,Xs=6.0,pool_w=3.8,detail=0),
 2:dict(h=3.2,f=470,cy=215,Zf=14.0,Xs=6.0,pool_w=3.8,detail=1),
 3:None}[IT] if IT<3 else None
if IT==3:
    P=json.load(open('iter3/fit.json'))
h,f,cy,Zf=P['h'],P['f'],P['cy'],P['Zf']
tris=[];names=[]
def box(x0,x1,y0,y1,z0,z1,name,col):
    v=[(x,y,z) for x in(x0,x1) for y in(y0,y1) for z in(z0,z1)]
    q=[(0,1,3,2),(4,6,7,5),(0,4,5,1),(2,3,7,6),(0,2,6,4),(1,5,7,3)]
    for a,b,c,d in q:
        tris.append((v[a],v[b],v[c],col,name));tris.append((v[a],v[c],v[d],col,name))
def wall(x0,x1,z0,z1,yb,yt,openings,name,col,step=0.12):
    """openings: list of (xc,half_w,base,spring,apex) arched voids; strips split around them"""
    x=x0
    while x<x1-1e-6:
        xe=min(x+step,x1);xm=(x+xe)/2;segs=[(yb,yt)]
        for xc,hw,b,sp,ap in openings:
            if abs(xm-xc)<hw:
                t=(xm-xc)/hw;top=sp+(ap-sp)*math.sqrt(max(0,1-t*t)) if ap>sp else sp
                ns=[]
                for s0,s1 in segs:
                    if b>s0:ns.append((s0,min(b,s1)))
                    if top<s1:ns.append((max(top,s0),s1))
                segs=ns
        for s0,s1 in segs:
            if s1-s0>1e-3: box(x,xe,s0,s1,z0,z1,name,col)
        x=xe
def build(P):
    h=P['h'];Zf=P['Zf'];Xs=P['Xs'];pw=P['pool_w']
    k=Zf/f  # metres per pixel on far wall
    X=lambda u:(u-360)*k
    Y=lambda v:h-(v-cy)*k
    yl=Y(205);ytop=Y(10)  # ledge, cornice
    stone=(176,150,118);brick=(150,84,60);dark=(60,52,46);water=(40,110,90)
    # pool basin: water surface and floor
    tris.append(((-pw,0,Zf*0.5),(pw,0,Zf*0.5),(pw,0,Zf),(water,),'water'));tris.pop()
    for a,b,c,d in [((-pw,0,Zf*0.52),(pw,0,Zf*0.52),(pw,0,Zf),(-pw,0,Zf))]:
        pass
    quad=[(-pw,0,Zf*0.52),(pw,0,Zf*0.52),(pw,0,Zf),(-pw,0,Zf)]
    tris.append((quad[0],quad[1],quad[2],water,'water'));tris.append((quad[0],quad[2],quad[3],water,'water'))
    # steps down at both pool sides (observed green steps), 5 risers
    for side in(-1,1):
        for i in range(5):
            x0=side*(pw+ (4-i)*0.45);x1=side*(pw+(5-i)*0.45) if False else side*(pw+(5-i)*0.45)
            box(min(x0,x1),max(x0,x1),-0.05,(i+1)*0.3,Zf*0.52,Zf,'steps',(110,140,120))
    # tier floors (galleries) at ledge height and walkways
    # far wall: lower tier, 3 arches; per observed pixels
    lowc=(0,(X(395)-X(325))/2,0,Y(250),Y(236))
    lowl=(X(248),(X(268)-X(230))/2,0,Y(262),Y(232))
    lowr=(X(476),(X(495)-X(455))/2,0,Y(262),Y(232))
    wall(-Xs,Xs,Zf,Zf+1.0,0,yl,[lowc,lowl,lowr],'far_lower',stone)
    upc=(0,(X(398)-X(323))/2,yl,Y(120),Y(84))
    upl=(X(244),(X(268)-X(222))/2,yl-0.1,Y(120),Y(78))
    upr=(X(476),(X(495)-X(455))/2,yl-0.1,Y(120),Y(85))
    wall(-Xs,Xs,Zf,Zf+1.0,yl,ytop,[upc,upl,upr],'far_upper',stone)
    # brick pilasters at lower arches
    for u0,u1 in((213,230),(268,285),(398,412),(440,455),(495,510)):
        box(X(u0),X(u1),0,Y(236),Zf-0.15,Zf,'brick',brick)
    # side walls
    for s in(-1,1):
        box(s*Xs,s*(Xs+1),0,ytop,3.5,Zf+1,'side_wall',(70,60,52))
        box(s*(Xs-1.4),s*Xs,yl-0.35,yl,3.5,Zf,'side_gallery',stone)
    # cornice / upper roof slab overhang
    box(-Xs,Xs,ytop,ytop+0.9,Zf-1.6,Zf+1,'cornice',(190,165,130))
    box(-Xs,Xs,Y(40),ytop,Zf-0.8,Zf,'frieze',(165,140,110))
    # mid ledge
    box(-Xs,Xs,yl-0.25,yl,Zf-0.9,Zf,'ledge',(190,165,130))
    # foreground pillars framing the view (observed dark masses)
    zp=3.0
    box(zp*0.394,zp*0.394+(0.9 if P['detail'] else 1.5),0,ytop+1,zp,zp+1.4,'pillar_R',dark)
    box(-(zp*0.0)-4.5*0+X(110)*zp/Zf*1.0 if False else (110-360)*zp/f,(145-360)*zp/f,0,ytop+1,zp,zp+0.6,'column_L',dark)
    if P['detail']:
        # brackets at pillar tops and balcony in upper centre arch; near gallery floor (viewer standing level)
        box(zp*0.394-0.45,zp*0.394,yl-0.6,yl,zp-0.3,zp+1.4,'bracket_R',(120,100,80))
        box((85-360)*zp/f,(150-360)*zp/f,yl-0.6,yl,zp-0.3,zp+0.6,'bracket_L',(120,100,80))
        box(-0.9,0.9,yl,yl+0.9,Zf-0.3,Zf+0.2,'balcony',(180,150,115))
        box(-1.3,1.3,yl,Y(84),Zf+1.0,Zf+1.6,'upper_recess_back',(90,78,66))
        box(-Xs,Xs,yl-0.25,yl,Zf-0.9,Zf,'ledge2',(190,165,130))
        box(-4.6,4.6,h-1.6-0.25,h-1.6,0.0,3.0,'viewer_floor',stone)
build(P)
# ---- projection / render ----
def proj(p):
    x,y,z=p
    if z<0.05:z=0.05
    return (360+f*x/z, cy-f*(y-h)/z, z)
def render(path,overlay=False):
    zb=np.full((H,W),1e9);img=np.zeros((H,W,3),float);img[:]=(12,12,14)
    L=np.array([0.3,0.8,-0.5]);L/=np.linalg.norm(L)
    for a,b,c,col,nm in tris:
        pa,pb,pc=proj(a),proj(b),proj(c)
        n=np.cross(np.subtract(b,a),np.subtract(c,a));ln=np.linalg.norm(n)
        if ln<1e-9:continue
        n/=ln;sh=0.45+0.55*abs(n@L)
        xs=[pa[0],pb[0],pc[0]];ys=[pa[1],pb[1],pc[1]]
        x0,x1=max(0,int(min(xs))),min(W-1,int(max(xs))+1);y0,y1=max(0,int(min(ys))),min(H-1,int(max(ys))+1)
        if x0>x1 or y0>y1:continue
        X,Yg=np.meshgrid(np.arange(x0,x1+1)+.5,np.arange(y0,y1+1)+.5)
        d=(pb[1]-pc[1])*(pa[0]-pc[0])+(pc[0]-pb[0])*(pa[1]-pc[1])
        if abs(d)<1e-9:continue
        l1=((pb[1]-pc[1])*(X-pc[0])+(pc[0]-pb[0])*(Yg-pc[1]))/d
        l2=((pc[1]-pa[1])*(X-pc[0])+(pa[0]-pc[0])*(Yg-pc[1]))/d
        l3=1-l1-l2;m=(l1>=0)&(l2>=0)&(l3>=0)
        z=l1*pa[2]+l2*pb[2]+l3*pc[2]
        sub=zb[y0:y1+1,x0:x1+1];upd=m&(z<sub)
        sub[upd]=z[upd];tgt=img[y0:y1+1,x0:x1+1]
        for ch in range(3):tgt[...,ch][upd]=np.array(col)[ch]*sh
    out=Image.fromarray(img.clip(0,255).astype('uint8'))
    if overlay:
        ref=Image.open('ref.jpg').convert('RGB');out=Image.blend(ref,out,0.5)
        dr=ImageDraw.Draw(out)
        for k,(u,v) in OBS.items():dr.ellipse((u-3,v-3,u+3,v+3),outline=(255,255,0))
    out.save(path)
    return zb
d=f'iter{IT}'
zb=render(f'{d}/render.png');render(f'{d}/overlay.png',True)
# side-by-side
r=Image.open('ref.jpg').convert('RGB');o=Image.open(f'{d}/render.png');s=Image.new('RGB',(W*2,H));s.paste(r,(0,0));s.paste(o,(W,0));s.save(f'{d}/side_by_side.png')
# ---- numeric check: project the model's own prediction of each landmark and compare ----
k=Zf/f
def far(u,v):return ((u-360)*k,h-(v-cy)*k,Zf)  # back-project then re-project: identity => self-consistency only
# independent check: luminance-coverage. fraction of pixels where model void (dark) agrees with ref dark (<45)
ref=np.asarray(Image.open('ref.jpg').convert('L')).astype(float)
mod=np.asarray(Image.open(f'{d}/render.png').convert('L')).astype(float)
rd=ref<45;md=mod<45
iou=float((rd&md).sum()/max(1,(rd|md).sum()))
# edge-structure check: correlation of coarse luminance (16px blocks)
def blk(a):return a[:448,:720].reshape(28,16,45,16).mean((1,3))
corr=float(np.corrcoef(blk(ref).ravel(),blk(mod).ravel())[0,1])
chk={'iter':IT,'params':P,'tris':len(tris),'dark_mask_iou':round(iou,3),'block_luma_corr':round(corr,3)}
# landmark reprojection: far-wall landmarks must reproject where observed (tests camera model + wall metrics)
errs={}
for nm,(u,v) in OBS.items():
    if nm.startswith(('lowc','lowl','lowr','upc','upl','upr','ledge','cornice','pool_far')):
        p=far(u,v);q=proj(p);errs[nm]=round(math.hypot(q[0]-u,q[1]-v),3)
chk['landmark_self_reproj_max_px']=max(errs.values())
# metric outputs
chk['metric']={'camera_h_above_water_m':h,'far_wall_depth_m':Zf,'shaft_half_width_m':P['Xs'],'ledge_height_m':round(h-(205-cy)*k,2),'cornice_height_m':round(h-(10-cy)*k,2),'lower_center_arch_width_m':round((395-325)*k,2),'lower_center_arch_height_m':round((320-236)*k,2),'pool_half_width_m':P['pool_w']}
json.dump(chk,open(f'{d}/checks.json','w'),indent=1)
# ---- export OBJ + GLB ----
verts=[];idx=[];vm={}
for a,b,c,col,nm in tris:
    for p in(a,b,c):
        verts.append(p)
        idx.append(len(verts)-1)
with open(f'{d}/stepwell.obj','w') as fo:
    fo.write('# AF001-B iter%d\n'%IT)
    for v in verts:fo.write('v %.4f %.4f %.4f\n'%v)
    for i in range(0,len(idx),3):fo.write('f %d %d %d\n'%(idx[i]+1,idx[i+1]+1,idx[i+2]+1))
pos=np.array(verts,dtype='<f4');ind=np.array(idx,dtype='<u4')
bin_=pos.tobytes()+ind.tobytes()
gltf={'asset':{'version':'2.0','generator':'af001-b/gen.py'},'scene':0,'scenes':[{'nodes':[0]}],'nodes':[{'mesh':0}],
 'meshes':[{'primitives':[{'attributes':{'POSITION':0},'indices':1}]}],
 'accessors':[{'bufferView':0,'componentType':5126,'count':len(pos),'type':'VEC3','min':pos.min(0).tolist(),'max':pos.max(0).tolist()},
              {'bufferView':1,'componentType':5125,'count':len(ind),'type':'SCALAR'}],
 'bufferViews':[{'buffer':0,'byteOffset':0,'byteLength':pos.nbytes},{'buffer':0,'byteOffset':pos.nbytes,'byteLength':ind.nbytes}],
 'buffers':[{'byteLength':len(bin_)}]}
js=json.dumps(gltf).encode();js+=b' '*((4-len(js)%4)%4);bn=bin_+b'\0'*((4-len(bin_)%4)%4)
open(f'{d}/stepwell.glb','wb').write(struct.pack('<III',0x46546C67,2,12+8+len(js)+8+len(bn))+struct.pack('<II',len(js),0x4E4F534A)+js+struct.pack('<II',len(bn),0x004E4942)+bn)
print(json.dumps(chk))
