const Cutting=(()=>{
'use strict';
function jointSystem(rig){
const rad=Math.PI/180, clamp=(x,a=0,b=1)=>Math.max(a,Math.min(b,x)), dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0), mul=(a,k)=>a.map(x=>x*k),add=(a,b,k=1)=>a.map((x,i)=>x+b[i]*k),sub=(a,b)=>add(a,b,-1),mix=(a,b,t)=>add(mul(a,1-t),b,t),norm=a=>mul(a,1/(Math.hypot(...a)||1)),cross=([a,b,c],[x,y,z])=>[b*z-c*y,c*x-a*z,a*y-b*x],
inv=([a,b,c,d])=>[-a,-b,-c,d],qm=([a,b,c,d],[x,y,z,w])=>[d*x+a*w+b*z-c*y,d*y+b*w+c*x-a*z,d*z+c*w+a*y-b*x,d*w-a*x-b*y-c*z],
rot=(q,v)=>{let t=mul(cross(q,v),2);return add(add(v,t,q[3]),cross(q,t))},align=(a,b)=>norm([...cross(a,b),1+dot(a,b)]),
lerpq=(a,b,t)=>norm(add(mul(a,1-t),b,dot(a,b)<0?-t:t)),
smooth=(a,b,v)=>{let x=clamp((v-a)/(b-a));return x*x*(3-2*x)};
 const elbowReference={"front":[0.0,0.029,0.99958]}
 const carpalData={"axes":[[0.5797015023632244,-0.8117729693845783,0.07050400225777961],[0.04960874029823626,0.12152688361199983,0.9913476632572337],[0.813317367971349,0.5711881150164978,-0.11072035142672466]],"len":0.1983479249416586}

const b=rig.b.map(row=>row.slice()),ids=rig.ids
 for(const w of [9,35]) b.push([w===9?'AJ.Wrist.L':'AJ.Wrist.R',w-1,...b[w].slice(2)]);
 const P=b.map(a=>a.slice(2,5)),R=b.map(a=>norm(a.slice(5))),parent=b.map(a=>a[1]),L=P.map((p,i)=>parent[i]<0?p:rot(inv(R[parent[i]]),sub(p,P[parent[i]]))),QL=R.map((q,i)=>parent[i]<0?q:qm(inv(R[parent[i]]),q));
 let p=[],q=[],r=[];

const matrices=new Float32Array(b.length*16);let labLast;let params={};
function applyStudy(opt,body){
 const axes=(i,v)=>rot(inv(r[i]),v);
 const c=axes(3,sub(p[33],p[32])),u=axes(3,sub(p[34],p[33]));
 const pro=Math.atan2(c[2],c[0])/rad+.60, elev=Math.acos(clamp(-norm(u)[1],-1,1))/rad;
 const rise=Math.asin(clamp(norm(c)[1],-1,1))/rad+20.20,han=Math.atan2(u[2],-u[1])/rad;
 const fac=smooth(2,41,han)*.52+smooth(.4,13.8,pro)*.48;
 const q1=clamp(.89*pro+.084*(han-1.6),-11,24),q2=clamp(.148*(elev-14.7)+.47*rise,-6,14),q3=-.073*(elev-14.7);
 const yaw=[0,Math.sin(-q1*rad/2),0,Math.cos(q1*rad/2)],rz=[0,0,Math.sin(q2*rad/2),Math.cos(q2*rad/2)],rx=[Math.sin(q3*rad/2),0,0,Math.cos(q3*rad/2)];
 const Q=qm(r[3],qm(yaw,qm(rz,rx))),O=sub(p[33],rot(Q,P[33])),[x,y,z,w]=Q;
 const M=[1-2*(y*y+z*z),2*(x*y+z*w),2*(x*z-y*w),0,2*(x*y-z*w),1-2*(x*x+z*z),2*(y*z+x*w),0,2*(x*z+y*w),2*(y*z-x*w),1-2*(x*x+y*y),0,...O,1];
 const mask=opt||[0,0,0];
 const S=v=>add(O,rot(Q,v));
 params.studyLight=[mask[3]||0].flat();
params.heatOn=[mask[4]||0].flat();labLast={G:p[33],apex:S([.114,1.303,-.012]),medial:S([.054,1.272,-.046]),tip:S([.072,1.20,-.049]),q1,q2,fac,mask,Q,O};
 params.studyBlend=[mask[0],mask[1],mask[2],fac*mask[2]].flat();
 params.studyScapula=[M].flat();
 // The forearm's shape centre differs from the FK elbow on this mesh. Follow the same E as arm().
 const elbow=mix(add(p[34],rot(r[33],sub(P[54],P[34]))),add(p[35],rot(r[34],sub(P[54],P[35]))),.35)
 const shaft=sub(p[35],elbow),af=norm(shaft)
 const [b,r0,h0]=carpalData.axes, a=rot(r[35],b), h=rot(r[35],h0), s=rot(r[35],r0), pm=align(a,af)
 const ext=Math.atan2(-dot(af,h),dot(af,a))/rad,bend=Math.acos(clamp(dot(af,a),-1,1))/rad
 const turn=.60*smooth(3,19,Math.abs(ext))+.40*smooth(12,30,bend)
 const mass=.08+.40*smooth(3,27,ext)+.52*smooth(9,32,ext)
 const detail=.44+.56*smooth(3,31,ext)
 const levels=[turn,mass,detail].map((x,k)=>x*(mask[k+5]||0))
 params.wristMix=[levels].flat();
 params.jointW=[p[35]].flat();
 params.foreDir=[mul(shaft,1/carpalData.len)].flat();
 params.proxAxis=[af].flat();
 params.proxRadial=[rot(pm,s)].flat();
 params.distAxis=[[...a,...s,...h]].flat();
 labLast.carpus={elbow,ext,bend,turn,mass,detail,levels,a,h,s}
 // D: two moving frames for the right extremity. Both are defined on the published AC02 joints.
 const upCentre=add(p[33],rot(r[33],sub(P[56],P[33])))
 const ua=norm(sub(elbow,upCentre))
 const along=norm(add(ua,af))
 const neutral=rot(r[33],elbowReference.front)
 // Near-straight arms have an ill-conditioned cross product; keep a consistent arm-space front.
 const elAngle=Math.acos(clamp(dot(ua,af),-1,1))/rad
 const fallback=norm(add(neutral,along,-dot(neutral,along)))
 const inward=norm(mix(fallback,norm(add(sub(af,ua),fallback,1e-7)),smooth(1,11,elAngle)))
 const lateral=norm(cross(inward,along)),anterior=norm(cross(along,lateral))
 const fE=smooth(12,86,elAngle),fW=smooth(1,34,ext)
 const gates=[mask[8]||0,mask[9]||0,mask[10]||0]
 params.landInk=[mask[11]||0].flat();
 params.landGain=[gates].flat();
 params.landElbow=[elbow].flat();
 params.landAxes=[[...along,...lateral,...anterior]].flat();
 params.landPhase=[fW,fE].flat();
 params.edgeMix=[mask[12]||0,mask[13]||0].flat();
 labLast.land={elAngle,upCentre,along,lateral,anterior,af,fE,fW,gates,proxH:rot(pm,h),proxR:rot(pm,s)}



}
 const samples=[-1,-.84,-.69,-.55,-.43,-.33,-.24,-.18,-.12,-.06,0,.06,.12,.18,.24,.32,.43,.56,.68,.77,.85,.94,1,1.14];
 function arm(j,k){
  const u=P[j+23],e=P[j+21],w=P[j+2],du=r[j],df=r[j+1],dh=r[j+2],a=norm(sub(e,u)),bb=norm(sub(w,e)),len1=Math.hypot(...sub(e,u)),len2=Math.hypot(...sub(w,e));
  const W=p[j+2],U=add(p[j+1],rot(du,sub(u,P[j+1]))),E=mix(add(p[j+1],rot(du,sub(e,P[j+1]))),add(W,rot(df,sub(e,w))),.35);
  const A=norm(sub(E,U)),B=norm(sub(W,E)),ra=qm(align(rot(du,a),A),du),rb=qm(align(rot(df,bb),B),df),rc=qm(align(rot(dh,bb),B),dh);
  const bend=smooth(0,105*rad,Math.acos(clamp(dot(A,B),-1,1))),inner=norm(sub(B,A)),normal=norm(add(B,A,-dot(B,A))),out=[Math.sign(e[0]),0,.06],outer=rot(du,norm(add(out,a,-dot(out,a))));
  const hump=(x,width)=>Math.exp(-((x/width)**2));
  samples.forEach((t,i)=>{
   const d=t*(t<=0?len1:len2),z=clamp(.5+.5*d/.026),rigid=smooth(.58,1,t);
   let pos=add(E,d<0?sub(E,U):sub(W,E),t);
   if(Math.abs(d)<.026)pos=add(pos,sub(sub(B,A),rot(lerpq(ra,rb,z),sub(bb,a))),.026*Math.min(z,1-z)**2);
   r[k+i]=lerpq(lerpq(ra,lerpq(rb,rc,smooth(.02,.88,t)),smooth(-.17,.17,t)),dh,rigid);
   pos=mix(pos,add(W,rot(dh,bb),(t-1)*len2),rigid);
   const flex=hump(t+.454,.207)*bend;
   p[k+i]=add(add(add(pos,inner,-.004*hump(t,.1)*bend),outer,.0048*hump(t+.9,.19)),normal,.0024*flex)
  })
 }
 function pose(body){
  let local=QL.slice();ids.forEach((id,j)=>local[id]=body.qs[j]);
  for(let i=0;i<141;i++){
   let a=parent[i];
   p[i]=i==1?body.pos:a<0?P[i]:add(p[a],rot(q[a],L[i]));
   q[i]=a<0?local[i]:qm(q[a],local[i]);
   r[i]=qm(q[i],inv(R[i]));
  }
  for(let i=59;i<64;i++){
   let hi=i>61,j=hi?5:4;
   r[i]=lerpq(r[j-1],r[j],[.09,.52,.94,.36,.82][i-59]);
   p[i]=add(p[j],rot(r[i],sub(P[i],P[j])));
  }
  if(body.edit)editHands(body.edit);
  arm(7,141);arm(33,165);
  for(const [w,idx] of [[9,189],[35,190]]){
   p[idx]=p[w];
   const u=norm(sub(P[w],P[w-1])),z=norm(sub(p[w],p[w-1])),k=qm(align(rot(r[w],u),z),r[w]);
   const a=Math.acos(clamp(Math.abs(dot(k,r[w])))),t=a<1.e-5?.51:Math.sin(.51*a)/(Math.sin(.51*a)+Math.sin(.49*a));
   r[idx]=lerpq(k,r[w],t)
  }
  for(let i=0;i<b.length;i++){
   const [x,y,z,w]=r[i],t=sub(p[i],rot(r[i],P[i]));
   matrices.set([1-2*(y*y+z*z),2*(x*y+z*w),2*(x*z-y*w),0,2*(x*y-z*w),1-2*(x*x+z*z),2*(y*z+x*w),0,2*(x*z+y*w),2*(y*z-x*w),1-2*(x*x+y*y),0,...t,1],i*16)
  }
}
function sample(c,t){
 const stride=221,j=clamp(t/c.sec)*(c.frames-1),k=Math.floor(j),w=j-k,a=k*stride,b=Math.min(k+1,c.frames-1)*stride,d=c.arr;
 function from(offset,num){
  const x=[];for(let i=offset;i<offset+num;i++)x.push(d[a+i]*(1-w)+d[b+i]*w);return x
 }
 const qs=[];
 for(let i=3;i<207;i+=4)qs.push(norm(from(i,4)));
 return {pos:from(0,3),qs,face:from(207,7),prop:from(214,7)}
}


function apply(a,t){
 const body=sample(a,t)
 pose(body);applyStudy([1,1,1,1,0,1,1,1,1.15,1.15,1,0,1,1],body)
 return [matrices.slice(),{...params,head:q[5],faceKey:body.face}]
}

return {P,apply,rot,norm,clamp,rad,add,sub,mul,cross,smooth,dot,lerpq};}

"use strict";
async function unpack33(encoded,rows){
 let a=typeof Uint8Array.fromBase64==='function'?Uint8Array.fromBase64(encoded):Uint8Array.from(atob(encoded),c=>c.charCodeAt(0));
 const data=await inflate(a);
 return split33(data,rows)
}
function split33(data,rows){
 const out={};let p=0;
 for (let [key,n,stride,type,lag] of rows){
  const T=type==='s'?Int16Array:type==='u'||type===1?Uint32Array:type==='b'?Int8Array:type==='v'?Uint8Array:Float32Array;
  let b=new T(n),v=new Uint8Array(b.buffer);
  for(let x=0;x<stride;x++)for(let i=x;i<v.length;i+=stride)v[i]=data[p++];
  if(lag)for(let i=lag;i<v.length;i++)v[i]+=v[i-lag];
  out[key]=b
 }
 if(p!==data.length)throw Error('数据块长度异常');
 return out
}
function oral39(z){
 if(!z.c.mouth)return [0,0];
 const [a,b]=z.c.mouth;
 const ramp=(s,e)=>{const u=Math.max(0,Math.min(1,(z.t-s)/(e-s)));return u*u*(3-2*u)};
 const g=ramp(a-.25,a-.015)*(1-ramp(b+.04,b+.31));
 const pre=ramp(a-.36,a-.16)*(1-ramp(a-.16,a+.06));
 return [.205*g+.14*pre,.81*g];
}
function engine33(D,A){
 const rig=D.rig,S=jointSystem(rig),assets=A;
 const {P,apply,rot,norm,clamp,rad,add,sub,mul,cross,smooth,dot}=S;
 const delta=new Float32Array(rig.m*7);
 const shapes={'-1_0':{n:5,pos:A['bank_-1_0pos'],nor:A['bank_-1_0nor'],ix:A.Lnative,w:A.Lmix}};
 function patch(s,x){
   if(x<-.1){
     if(s===1){
       const a=assets.oppositionIx,u=assets.opposition;
       for(let i=0;i<a.length;i++){
         const ix=a[i]*7,j=i*3;delta[ix+3]=u[j];delta[ix+4]=u[j+1];delta[ix+5]=u[j+2];delta[ix+6]=-1;
       }
     }
     return
   }
   const k=x<=1?0:Math.round(x/2),t=clamp(k===0?x:(x-2*k)/.9);
   const {n,pos,nor,ix,w}=shapes[s+'_'+k];
   const a=t*(n-1),i=Math.min(n-2,Math.floor(a)),u=a-i,v=1-u;
   const m=ix.length,m3=m*3;
   for(let b=0,j=i*m3;b<m;b++,j+=3){
     const d=ix[b]*7,h=j+m3;
     delta[d]=pos[j]*v+pos[h]*u;
     delta[d+1]=pos[j+1]*v+pos[h+1]*u;
     delta[d+2]=pos[j+2]*v+pos[h+2]*u;
     delta[d+3]=nor[j]*v+nor[h]*u;
     delta[d+4]=nor[j+1]*v+nor[h+1]*u;
     delta[d+5]=nor[j+2]*v+nor[h+2]*u;
     delta[d+6]=w[b]
   }
 }
 const angles=[0,22,45,65,84,100,135],farShift=[0,.140,.531,.4628,0,0,0],nearShift=[0,0,0,.1207,.2769,.2579,0];
 function blend(key,x){
   if(x<.0001)return;
   const ids=assets[key],d=assets[key+'_d'],w=Math.min(x,1);
   for(let i=0,k=0;i<ids.length;i++,k+=3){
     const j=ids[i]*7;
     delta[j]+=d[k]*w;delta[j+1]+=d[k+1]*w;delta[j+2]+=d[k+2]*w;
   }
 }
 function surface(info,V,hands){
   delta.fill(0);
   const q=norm(info.head),x=dot(V,rot(q,[0,.06161,.9981])),y=-dot(V,rot(q,[1,0,0]));
   const ang=Math.atan2(y,x)/rad,d=Math.abs(ang);
   for(let i=1;i<=5;i++){
     const a=angles[i],b=angles[i+(d<a?-1:1)];
     blend('View_'+(ang>0?'L':'R')+a,1-(d-a)/(b-a))
   }
   const [bl,br,brow,glance,down,talk,smile]=info.faceKey;
   blend('Talk',(talk-.12)/.88);blend('Talk_Low',1-talk/.12);
   blend('Smile',(smile-.2)/.8);blend('Smile_Low',1-smile/.2);
   blend('Blink_L',bl);blend('Blink_R',br);blend('BrowLift',brow);
   blend('Glance',glance);blend('Glance_Low',-glance);blend('ReadDown',down);
   for(const [first,n,s] of rig.eyes){
     const far=ang*s>0,u=far?farShift:nearShift;
     let j=0;while(j<5&&d>angles[j+1])j++;
     const slope=Math.sign(ang)*(u[j]+(u[j+1]-u[j])*clamp((d-angles[j])/(angles[j+1]-angles[j])));
     const raw=-glance,limited=raw*(1-(far?.19:.045)*smooth(22,67,d)*smooth(.2,1,s*raw));
     const offset=raw-limited,depth=slope*(limited-.244*s*down)+s*offset*1.066;
     for(let i=7*first;i<7*(first+n);i+=7){delta[i]-=offset*.003007;delta[i+2]+=depth*.001}
   }
   return [x,y]
 }

 const sweeps=new Map();let lastPatch=null;
 function pose(name,q,strict=false,patch44=null){
  const c=D.clips[name];
  if(!c)throw Error('缺少动作 '+name);
  const prefix=name+'@',arr=A[prefix+'arr'];
  const [m,info]=apply({arr,frames:c.n,sec:c.sec},c.sec*q);
  let frame=clamp(q)*(c.n-1),i=Math.min(c.n-2,Math.floor(frame)),f=frame-i,g=1-f;
  const fields=(a,n,j=0)=>a[i*n+j]*g+a[(i+1)*n+j]*f;
  const samples=(h,n,id=0,len=n)=>Array.from({length:len},(_,j)=>fields(h,n,j+id));
  const prop=A[prefix+((strict&&c.strict)?'original':'object')];
  const item=samples(prop,8),Q=norm(item.slice(3,7));
  const axis=[...rot(Q,[c.propScale[0],0,0]),...rot(Q,[0,c.propScale[1],0]),...rot(Q,[0,0,c.propScale[2]])];
  const transform=(k,[x,y,z])=>[0,1,2].map(h=>m[k*16+h]*x+m[k*16+4+h]*y+m[k*16+8+h]*z+m[k*16+12+h]);
  const bone=k=>transform(k,P[k]),joint=side=>{
   let h=A[prefix+'joint'+side];if(!h)return [];
   let a=samples(h,66);
   return Array.from({length:22},(_,j)=>transform(side==='R'?35:9,a.slice(3*j,3*j+3)))
  };
  const v=f*f,u=v*f;
  let indices=[i?i-1:i,i,i+1,i+2<c.n?i+2:i+1];
  let weights=[-.5*f+v-.5*u,1-2.5*v+1.5*u,.5*f+2*v-1.5*u,-.5*v+.5*u];
  if(c.gripFrame){
    const gx=Math.max(0,Math.min(493,fields(c.gripFrame,1))),ii=Math.min(492,Math.floor(gx)),ff=gx-ii,vv=ff*ff,uu=ff*vv;
    indices=[ii?ii-1:ii,ii,ii+1,Math.min(ii+2,493)];
    weights=[-.5*ff+vv-.5*uu,1-2.5*vv+1.5*uu,.5*ff+2*vv-1.5*uu,-.5*vv+.5*uu];
  }
  let accessory=null;
  if(A[prefix+'accessory']){
   const v=samples(A[prefix+'accessory'],7),w=norm(v.slice(3));
   accessory={O:v.slice(0,3),basis:[...rot(w,[1,0,0]),...rot(w,[0,1,0]),...rot(w,[0,0,1])]}
  }
  if(c.jet)accessory.squeeze=fields(A[prefix+'plunger'],1);
  let vel=[0,0,0];
  if(c.id==='straw'||c.id==='straw0'){
   const req=c.id==='straw0', vals=req?A[prefix+'accessory']:prop;
   const toe=k=>{
    let j=k*(req?7:8),v=vals.slice(j,j+3);return req?v:add(v,rot(Array.from(vals.slice(j+3,j+7)),[0,-.964,0]))
   };
   let a=Math.max(i-1,0),b=Math.min(i+2,c.n-1);vel=mul(sub(toe(b),toe(a)),(c.n-1)/(c.sec*(b-a)));
  }
  if(c.id==='rag'){
   const a=Math.max(i-2,0),b=Math.min(i+2,c.n-1),j=7;
   vel=mul(sub(prop.slice(8*b,8*b+3),prop.slice(8*a,8*a+3)),(c.n-1)/(c.sec*(b-a)));
  }
  let leaves=[];
  if(c.id==='straw'||c.id==='straw0'){
   const id=prefix+(strict?'b':'a');
   if(lastPatch!==patch44){sweeps.clear();lastPatch=patch44}
   if(!sweeps.has(id))sweeps.set(id,scatter34(c,prop,A[prefix+'accessory'],patch44?.anchors));
   leaves=sweeps.get(id)(q)
  }
  return {c,m,info,q,i,f,t:q*c.sec,accessory,vel,leaves,origin:item.slice(0,3),d:c.d,show:item[7],axis,indices,weights,transform,bone,joint,classic:[fields(arr,221,214),fields(arr,221,215)]}
 }
 const controllers={};
 function dataFor(bit){
  const h=A['hand'+bit],v=D.modes[bit],size=v.size,coeff=new Float32Array((v.pos+v.nor+3)&~3),ids=A[bit+'ids'],wt=A[bit+'w'];
  const active=new Set(v.keys);
  function shape(clip){
   const k=clip.c.refKey;coeff.fill(0);
   if(!active.has(k)){
    let q=clip.classic[bit==='R'?1:0];
    if(bit==='L'&&q>=-.1&&q<=1)patch(-1,q);
    return false
   }
   const tr=h[k+'ix'],ss=clip.indices.map(i=>tr[i]),w=clip.weights,baseline=h.posBase;
   for(let a=0;a<4;a++){
    if(Math.abs(w[a])<1e-12)continue;
    let off=0;
    for(let kind of ['pos','nor']){
     const row=ss[a]*v[kind],src=h[kind+'Score'];
     for(let j=0;j<v[kind];j++)coeff[off++]+=w[a]*src[row+j]
    }
   }
   for(let j=0,b=0;j<ids.length;j++,b+=3){
    const u=ids[j]*7;
    delta[u]=baseline[b];delta[u+1]=baseline[b+1];delta[u+2]=baseline[b+2];
    delta[u+3]=j+2.;delta[u+4]=0.;delta[u+5]=0.;delta[u+6]=wt[j];
   }
   for(let a=0;a<4;a++)if(Math.abs(w[a])>1e-12){
    let scale=w[a]*1e-6,d=h.extra,r=h.range;
    for(let b=r[ss[a]]*4,n=r[ss[a]+1]*4;b<n;b+=4){
     let o=ids[d[b]]*7;
     delta[o]+=scale*d[b+1];delta[o+1]+=scale*d[b+2];delta[o+2]+=scale*d[b+3]
    }
   }
   return true
  }
  return {active,v,shape,coeff}
 }
 for(const bit of ['R','L'])controllers[bit]=dataFor(bit);
 function feed(z,V){
  let a=surface(z.info,V,z.classic);
  controllers.L.shape(z);controllers.R.shape(z);
  return a
 }
 return {S,pose,feed,controllers,delta}
}
// Studio furniture and a turned, straight-walled celadon cup. All dimensions in metres.
function furniture33(table,high=false){
 const [cx,y,cz,w,span,t]=table,N=14;
 const a=[],quad=(p,q,r,s)=>a.push(...p,...q,...r,...p,...r,...s);
 function point(x,y,z,n,m){return [x,y,z,...n,m]}
 // The studio paints the backdrop. Only render the table and props here.
 function band(r,s) {
   for(let i=0;i<r.length;i++){let j=(i+1)%r.length;quad(r[i],s[i],s[j],r[j])}
 }
 function lid(r,c) {
    for(let i=0;i<r.length;i++)a.push(...r[i],...r[(i+1)%r.length],...c)
 }
 const board=(level,inset,up,edge,material)=>{
  const a=[],r=.044;
  for(let i=0;i<4;i++){
   let dx=(i===0||i===3?1:-1)*(.5*w-r),dz=(i<2?1:-1)*(.5*span-r);
   for(let j=0;j<=N;j++){
    let u=(i+j/N)*Math.PI*.5,X=Math.cos(u),Z=Math.sin(u);
    a.push(point(cx+dx+(r-inset)*X,level,cz+dz+(r-inset)*Z,[edge*X,up,edge*Z],material))
   }
  }
  return a
 };
 let r=board(y,.006,1,0,1);
 lid(r,point(cx,y,cz,[0,1,0],1));
 for(let [h,i,u,x]of [[.0006,.003,.91,.42],[.002,.00135,.7,.7],[.004,0,0,1],[t-.006,0,0,1],[t-.002,.0015,-.68,.73],[t,.005,-1,0]]){
   let q=board(y-h,i,u,x,1);band(r,q);r=q
 }
 lid(r,point(cx,y-t,cz,[0,-1,0],1));
 for(const ix of [-1,1])for(const iz of [-1,1]){
   let prev;
   for(const [e,R]of [[0,.014],[.008,.0142],[y-t-.025,.022],[y-t,.022]]){
     const X=cx+ix*(w/2-.069+.04*(y-e)),Z=cz+iz*(span/2-.064+.038*(y-e));
     const cur=Array.from({length:40},(_,k)=>{
       const al=k*Math.PI/20,A=Math.cos(al),B=Math.sin(al);
       return point(X+R*A,e,Z+R*B,[A,0,B],2)
     });
     if(prev)band(prev,cur);prev=cur
   }
 }
 if(high){
  // A simple round seat and footrest put the original seated reaction in context.
  function solid(x,z,profile){
    let last;
    for(let [y,w,ny,nx] of profile){
      const s=Array.from({length:76},(_,i)=>{
        const a=Math.PI*i/38,c=Math.cos(a),h=Math.sin(a);
        return point(x+w*c,y,z+w*h,[nx*c,ny,nx*h],2)
      });
      if(last)band(last,s);last=s
    }
  }
  solid(-.019,-.037,[[0,.149,0,1],[.018,.145,.46,.83],[.024,.055,1,0],[.047,.036,.6,.8],[.53,.035,0,1],[.567,.085,0,1],[.576,.16,-.79,.35],[.581,.173,-.43,.9],[.61,.173,0,1],[.616,.169,.76,.56],[.619,.15,1,0],[.619,.00001,1,0]]);
  solid(.006,-.003,[[.179,.181,-1,0],[.182,.186,-.4,.9],[.193,.186,0,1],[.196,.18,.85,.55],[.196,.00001,1,0]]);
 }
 return new Float32Array(a)
}

// Geometry in camera-independent metric space. Preserve the AC02 projector.
const vert33=`#version 300 es
precision highp float;
layout(location=0)in vec3 point;
layout(location=1)in vec3 normal;
layout(location=2)in float part;
uniform vec3 center,upV,rightV,V,O;
uniform mat3 basis;
uniform vec2 scale;
out vec3 P,local,N; flat out int M;
void main(){
 M=int(part+.5);local=point;
 P=M<3?point:O+basis*point;N=M<3?normal:basis*normal;
 vec3 a=P-center;
 gl_Position=vec4(scale*vec2(dot(a,rightV),dot(a,upV)),-dot(a,V)*.067,1.);
}`;
const frag33=`#version 300 es
precision highp float;
in vec3 P,local,N;
flat in int M;
out vec4 color;
uniform vec3 V,O,rw,lw,lf,rf,pelvis,shadow;
uniform vec4 plane;
uniform float tableDepth,opacity;
uniform vec3 touch[10],board,veg;
uniform vec4 steel;
uniform vec3 slice0,slice1,slice2,slice3,slice4,slice5,slice6,slice7,slice8;
float sat(float a){return clamp(a,0.,1.);}
float hash(vec2 a){vec3 p=fract(vec3(a.xyx)*vec3(.1031,.1030,.0973));p+=dot(p,p.yzx+33.33);return fract((p.x+p.y)*p.z);}
float noise(vec2 a){
 vec2 i=floor(a),f=fract(a);f=f*f*(3.-2.*f);
 return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);
}
float blob(vec2 d,vec2 h){vec2 u=d/h;return exp(-dot(u,u)*1.62);}
float rect(vec2 p,vec2 h,float r){vec2 u=abs(p)-h+r;return length(max(u,0.))+min(max(u.x,u.y),0.)-r;}
float grain(vec2 a){
 float g=noise(a*vec2(11.,44.));
 float z=a.y+.0046*g+.001*sin(a.x*21.);
 return .081*(noise(vec2(a.x*15.,z*186.))-.5)+.025*(noise(vec2(a.x*132.,z*956.))-.5)+.021*sin(z*682.+g*9.)*.35+.034*(g-.5);
}
float foot(vec3 p){vec2 d=P.xz-p.xz;return .126*blob(d-vec2(0.,.028),vec2(.058,.137))+.10*blob(d,vec2(.059,.071));}
float castDisc(vec3 k){return k.x>1.?0.:blob(P.xz-k.xy,vec2(k.z,.022));}
float hands(vec3 p){
 float a=0.;
 for(int i=0;i<10;i++){
  vec3 d=p-touch[i];float g=abs(d.y);
  a+=.125*blob(d.xz-vec2(.31,.25)*d.y,vec2(.016+.38*g))*exp(-24.*g);
 }
 a+=.09*blob(p.xz-rw.xz,vec2(.097,.1))*exp(-8.*abs(p.y-rw.y));
 a+=.098*blob(p.xz-lw.xz,vec2(.093,.093))*exp(-8.*abs(p.y-lw.y));
 return min(a,.31);
}
vec3 cucumber(vec3 n){
 float ang=atan(local.z,local.y),u=(local.x+O.x)*67.;
 float ridges=sin(ang*11.+.143*sin(u))+sin(ang*7.-.04*u)*.42;
 float g=noise(vec2(ang*26.,u*5.)),p=noise(local.zy*1467.+vec2(u,u*.22));
 float marks=smoothstep(.86,.966,noise(vec2(ang*7.,u*3.)));
 vec3 c=mix(vec3(.117,.342,.133),vec3(.467,.672,.217),sat(.27+.195*ridges+.156*g+.243*marks));
 return c+.031*(p-.48)+.021*sin(ang*44.+u*.15);
}
vec3 cutface(){
 vec2 q=local.zy/max(veg.z,.0001);float r=length(q);
 float t=atan(q.y,q.x)+.295+O.x*.75;
 float radial=r+.021*sin(t*9.)+.012*sin(t*16.+.965);
 float pulp=smoothstep(.0,.105,.47+.11*cos(3.*t)-radial);
 vec3 base=mix(vec3(.891,.944,.68),vec3(.664,.824,.353),smoothstep(.51,1.08,radial));
 base=mix(base,vec3(.682,.834,.446),.58*pulp);
 float seed=6.;
 for(int a=0;a<3;a++){
  float theta=t-2.0943951*float(a);vec2 v=vec2(cos(theta),sin(theta))*r;
  for(int j=0;j<2;j++){
   vec2 w=v-vec2(.253,j==0?.097:-.086);
   seed=min(seed,length(vec2(w.x/.136,(w.y+(j==0?-.2:.17)*w.x)/.052)));
  }
 }
 float fill=1.-smoothstep(.7,1.16,seed);
 base=mix(base,vec3(.993,.976,.776),fill*.93);
 base+=.02*noise(q*27.);
 return mix(base,cucumber(normalize(N)),smoothstep(.914,.955,r));
}
void main(){
 vec3 n=normalize(N),v=normalize(V);
 vec3 L=normalize(vec3(.46,.87,.37));
 float facing=dot(n,L),up=clamp(n.y,-1.,1.);
 float top=max(up,0.);
 float b=.814+.096*up+.138*max(0.,facing);
 float spec=pow(max(0.,dot(n,normalize(L+v))),38.);
 float film=hash(gl_FragCoord.xy)-.5;
 vec3 rgb=vec3(.9);
 vec3 walnut=vec3(.485,.275,.164);
 vec3 brass=vec3(.882,.669,.36);
 if(M==0){
  vec2 p=P.xz;
  float oc=.103*blob(p-pelvis.xz+vec2(.054,.0),vec2(.359,.275))+foot(lf)+foot(rf);
  vec2 d=p-plane.xy;
  oc+=.117*blob(d+vec2(.066,.053),vec2(.612,.39));
  oc+=.148*blob(abs(d)-vec2(plane.w*.5-.03,.5*tableDepth-.031),vec2(.041,.043));
  rgb=mix(vec3(.909,.897,.844),vec3(.983,.972,.944),smoothstep(.09,1.36,length(p)))-vec3(.607,.616,.66)*oc;
 }else if(M<=2){
  float a=rect(P.xz-board.xy,vec2(.2315,.154),.023);float clean=exp(-max(0.,a)*135.);
  vec3 wood=vec3(.935,.842,.702)+grain(vec2(P.x,P.z+.52*P.y))+.008*cos(34.*P.x);
  rgb=wood*(M==2?.905:1.)*b;
  if(M==1){
   float box=rect(P.xz-vec2(.279,.368),vec2(.034,.058),.009);
   rgb-=vec3(.119,.149,.153)*clean*top;
   rgb-=vec3(.13,.162,.168)*top*exp(-max(0.,box)*143.);
   rgb*=1.-hands(P)-.072*blob(P.xz-steel.xy,vec2(.07,.143))*exp(-11.*steel.w);
  }
 }else if(M==3){
  vec2 uv=P.xz-board.xy;
  float ring=rect(uv,vec2(.216,.138),.020);
  float g=grain(P.xz+P.y*.42);
  float strips=fract((P.z+.009)*22.);
  float col=.042*(hash(vec2(floor((P.z+.009)*22.),12.))-.5);
  vec3 tone=vec3(.85,.638,.401)+vec3(1.26,.99,.65)*g+col;
  tone-=.02*(1.-smoothstep(0.,.023,min(strips,1.-strips)));
  tone+=.026*exp(-abs(ring-.0019)*1154.)*top;
  tone-=.111*exp(-abs(ring)*759.)*top;
  float oc=0.;
  if(top>.5){
   float longform=rect(P.xz-vec2((veg.x-.171)*.5,.376),vec2((veg.x+.171)*.5,.016),.003);
   oc=.17*exp(-max(0.,longform)*159.);
   oc+=.081*blob(P.xz-vec2((veg.x-.171)*.5,.371),vec2(.154,.042));
   oc+=.265*min(1.,castDisc(slice0)+castDisc(slice1)+castDisc(slice2)+castDisc(slice3)+castDisc(slice4)+castDisc(slice5)+castDisc(slice6)+castDisc(slice7)+castDisc(slice8));
   float h=steel.w;
   oc+=.265*blob(P.xz-steel.xy+vec2(.18,.19)*h,vec2(.007+.34*h,.142))*exp(-h*19.);
   oc+=.055*blob(P.xz-steel.xy+vec2(.019,.014),vec2(.045,.15));
   oc+=hands(P);
  }
  rgb=tone*b*(1.-min(.46,oc));
 }else if(M==4||M==5||M==6){
  float oc=hands(P);
  vec3 wood=(M==4?walnut:vec3(.253,.148,.101))+grain(local.zy+local.xx*.7)*1.38;
  if(M==6)wood=vec3(.179,.32,.302)+.014*film;
  rgb=wood*b+spec*(M==6?.12:.08)+.023*smoothstep(.73,1.,1.-abs(dot(n,v)));
  rgb*=1.-oc-(M==4?.14*exp(-max(0.,P.y-.834)*118.):.0);
 }else if(M==7||M==8||M==9){
  vec3 ref=reflect(-v,n);
  float mottled=noise(local.yz*vec2(740.,49.));
  float window=smoothstep(.25,.55,ref.z+.27*ref.x-.32*ref.y);
  float oc=hands(P);
  if(M<9){
   float steel0=clamp(.724+.175*ref.y-.066*ref.x+.074*window+.027*(mottled-.5),.53,.988);
   float ripples=.017*cos(65.*local.z+2.9*local.y)+.048*smoothstep(.065,.155,local.z);
   vec3 cold=vec3(.925,.983,1.035);
   rgb=(steel0+ripples)*mix(cold,vec3(1.13,1.012,.873),smoothstep(.0,.86,-ref.y));
   rgb+=.068*smoothstep(.87,.96,abs(dot(ref,normalize(vec3(-.51,.071,.81)))));
   if(abs(n.x)>.68&&M==7){
     float zz=local.z-.084;float yy=local.y+.005;
     // Three tiny petals struck into the satin steel, near the spine.
     vec2 w=vec2(zz,yy)/.006;
     float a=atan(w.y,w.x);
     float stamp=abs(length(w)-(.665+.212*cos(3.*a-1.54)))-.084;
     rgb*=1.-.33*(1.-smoothstep(-.105,.056,stamp));
   }
   if(M==8)rgb=rgb*.59+vec3(.428,.428,.41);
   rgb*=1.-.19*exp(-abs(P.y-board.z)*96.);
  }else rgb=brass*b+.161*spec+vec3(.1,.076,.03)*smoothstep(.35,.95,ref.y);
  rgb*=1.-oc;
 }else if(M==10||M==11||M==12){
  float g=max(.0,P.y-board.z);
  vec3 c=(M==11)?cutface():cucumber(n);
  float shininess=pow(max(0.,dot(n,normalize(L+v))),63.);
  float oc=hands(P)+.15*exp(-g*147.);
  float near=abs(P.x-steel.x);
  oc+=.165*exp(-near*133.)*exp(-max(.0,steel.w-.035)*46.);
  rgb=c*(.784+.178*max(0.,facing)+.076*up)+vec3(.094,.11,.06)*shininess;
  rgb+=.019*pow(1.-abs(dot(n,v)),3.);
  rgb*=1.-min(.49,oc);
 }else{
  rgb=vec3(.291,.42,.347)*b;
 }
 color=vec4(rgb+film*.007,M<3?1.:opacity);
}`;

// Rounded kitchen props built at their final scale. X along vegetable, Y up, Z forward.
const ID52=[1,0,0,0,1,0,0,0,1];
function object33(type,d){
 const raw=[],TAU=2*Math.PI;
 const vertex=(p,n,m)=>[...p,...n,m];
 function tri(a,b,c){raw.push(...a,...b,...c)}
 function quad(a,b,c,d){tri(a,b,c);tri(a,c,d)}
 function band(a,b){for(let j=0;j<a.length;j++){const k=(j+1)%a.length;quad(a[j],a[k],b[k],b[j])}}
 function cap(r,c){for(let i=0;i<r.length;i++)tri(r[i],r[(i+1)%r.length],c)}
 function plank(x,z,w,h,low,top,r,mat,bev=.0028){
  const rim=(depth,u,angle)=>{
   let a=[];
   for(let i=0;i<4;i++)for(let j=0;j<=10;j++){
    const t=(i+j/10)*TAU*.25,co=Math.cos(t),si=Math.sin(t);
    const dx=(i===0||i===3?1:-1)*(w*.5-r),dz=(i<2?1:-1)*(h*.5-r);
    a.push(vertex([x+dx+(r-depth)*co,u,z+dz+(r-depth)*si],[co*Math.cos(angle),Math.sin(angle),si*Math.cos(angle)],mat))
   }
   return a
  };
  let last=rim(bev,top,Math.PI/2);
  cap(last,vertex([x,top,z],[0,1,0],mat));
  for(let i=1;i<=5;i++){
   const angle=TAU*.25*(1-i/5);
   const r0=rim(bev*(1-Math.cos(angle)),top-bev*(1-Math.sin(angle)),angle);
   band(last,r0);last=r0
  }
  for(let i=0;i<=5;i++){
   const angle=-TAU*.25*i/5;
   const r0=rim(bev*(1-Math.cos(angle)),low+bev*(1+Math.sin(angle)),angle);
   band(last,r0);last=r0
  }
  cap(last,vertex([x,low,z],[0,-1,0],mat))
 }
 function cyl(axis,o,lo,hi,r,m,facet=.0005,steps=48){
  const vector=(a,b,c)=>axis===0?[c,a,b]:axis===1?[a,c,b]:[a,b,c];
  const xyz=(a,b,c)=>vector(a,b,c).map((f,i)=>f+o[i]);
  function loop(z,r,tilt,mat){
   let q=[];
   for(let j=0;j<steps;j++){
    const a=TAU*j/steps,x=Math.cos(a),y=Math.sin(a);
    q.push(vertex(xyz(x*r,y*r,z),vector(x*Math.cos(tilt),y*Math.cos(tilt),Math.sin(tilt)),mat))
   }
   return q
  }
  const f=Math.min(facet,r*.47,(hi-lo)*.49);
  let q=loop(lo,r-f,-TAU*.25,m);
  cap(q,vertex(xyz(0,0,lo),vector(0,0,-1),m));
  for(let [u,h,k] of [[lo+.18*f,r-.39*f,-.82],[lo+f,r,0],[hi-f,r,0],[hi-.18*f,r-.39*f,.82],[hi,r-f,TAU*.25]]){
   let w=loop(u,h,k,m);band(q,w);q=w
  }
  cap(q,vertex(xyz(0,0,hi),vector(0,0,1),m));
 }
 if(type==='board52'){
  plank(-.018,.388,.463,.308,.833,.860,.022,3,.0042);
  // Two rails in walnut separated by an open channel. The actual blade clears the bottom.
  plank(.2796,.368,.068,.116,.833,.850,.009,4,.0027);
  plank(.2580,.368,.0248,.115,.847,.870,.006,4,.0022);
  plank(.3004,.368,.0264,.115,.847,.870,.006,4,.0022);
  plank(.2796,.368,.0168,.109,.8495,.85613,.003,6,.00081);
  plank(.2796,.368,.064,.113,.837,.8388,.009,9,.00064);
  for(const k of [0,1])cyl(2,[k?.300:.258,.856,0],.424,.42615,.00308,9,.00032,24)
 }else if(type==='knife'){
  cyl(2,[0,0,0],-.065,.053,.013,5,.0018);
  cyl(2,[0,0,0],-.066,-.0621,.01302,9,.0007);
  cyl(2,[0,0,0],.045,.054,.01314,9,.00042);
  cyl(2,[0,0,0],.0539,.073,.01092,7,.00087);
  for(let z of [-.045,-.009,.026])cyl(0,[0,0,z],-.01309,.01309,.00231,9,.00026,24);
  // Honed edge, gently upswept toe, and radiused upper spine.
  function strip(a,b,t,m){
   let y0=a[0],z0=a[1],y1=b[0],z1=b[1],ny=z1-z0,nz=y0-y1;
   const n=Math.hypot(ny,nz);ny/=n;nz/=n;
   let p=[t,y0,z0],q=[t,y1,z1];
   let v=v=>vertex(v,[0,ny,nz],m);
   quad(v(p),v(q),v([-t,y1,z1]),v([-t,y0,z0]))
  }
  function blade(z){
   let u=Math.max(0,(z-.181)/.047);
   let h=.0128-.005*((z-.064)/.164)**1.72;
   if(z>.218){const k=(z-.218)/.010;h-=.010*(1.-Math.sqrt(Math.max(0,1.-k*k)))}
   if(z<.068){const k=(.068-z)/.004;h-=.004*(1.-Math.sqrt(Math.max(0,1.-k*k)))}
   let a=-.064+.0104*u*u+.009*u**7;
   if(z<.067){let f=(.067-z)/.003;a+=.003*(1-Math.sqrt(Math.max(0,1-f*f)))}
   return [h,a]
  }
  const side=(sign,z)=>{
   const x=sign*.00133,[h,a]=blade(z),m=a+.0083;
   let v=(u,g)=>vertex([x,u,z],[sign,0,0],g);
   return [v(h,7),v(m,7),vertex([x,m,z],[.991*sign,-.138,0],8),vertex([.000115*sign,a,z],[.978*sign,-.207,0],8)]
  };
  for(let i=0;i<164;i++){
   const z=.064+i*.001,e=z+.001;
   for(let a of [1,-1]){
    let b=side(a,z),c=side(a,e);
    quad(b[0],b[1],c[1],c[0]);quad(b[2],b[3],c[3],c[2])
   }
   strip([blade(z)[0],z],[blade(e)[0],e],.00133,7);
   strip([blade(e)[1],e],[blade(z)[1],z],.000115,8)
  }
  for(let x of [.064,.228]){let [h,b]=blade(x);strip([h,x],[b,x],.00133,7)}
 }else if(type==='section52'){
  let [width,radius,longFlag]=d.split('/').map(Number);
  let step=80,half=width*.5;
  const ring=(x,r,theta,m)=>{
   let a=[];
   for(let j=0;j<step;j++){
    const u=j*TAU/step,co=Math.cos(u),si=Math.sin(u),q=(m===11||Math.abs(theta)>1.51?r:r-.000075*(1.-Math.sin(u*11.)));
    a.push(vertex([x,co*q,si*q],[Math.sin(theta),Math.cos(theta)*co,Math.cos(theta)*si],m))
   }
   return a
  };
  let start=-half+(longFlag?.012:.00023);
  let last=ring(start,radius,0,10),tip=ring(half-.00023,radius,0,10);
  band(last,tip);
  for(let sign of [-1,1]){
   let k=sign===1?tip:last;
   let depth=sign<0&&longFlag?.012:.00023;
   for(let i=1;i<=7;i++){
    let a=i*Math.PI/14,b=ring(sign*(half-depth*(1-Math.sin(a))),radius-depth*(1-Math.cos(a)),sign*a,10);
    band(k,b);k=b
   }
   let b=ring(sign*half,radius-depth,sign*TAU*.25,(longFlag&&sign<0)?10:11);
   cap(b,vertex([sign*half,0,0],[sign,0,0],(longFlag&&sign<0)?10:11))
  }
 }
 return new Float32Array(raw)
}

function sliced52(z,A){
 if(z.pieces)return z.pieces;
 const c=z.c,cuts=c.cuts,N=cuts.length,data=A[c.pieceKey],count=cuts.filter(t=>z.t>=t-1.e-6).length;
 const tick=Math.max(0,Math.min(z.t*240,data.length/(N*3)-1)),i=Math.min(data.length/(N*3)-2,Math.floor(tick)),f=tick-i;
 let end=count?c.places[count-1]:c.cyl[1];
 const pieces=[];
 for(let k=0;k<count;k++){
  const j=(i*N+k)*3,p=a=>data[j+a]*(1-f)+data[j+N*3+a]*f;
  const x=p(0),y=p(1),a=p(2),co=Math.cos(a),si=Math.sin(a),w=c.sizes[k]*.001;
  pieces.push({w,x,y,co,si,r:Math.abs(.5*w*co)+Math.abs(si*c.cyl[4])})
 }
 z.pieces={pieces,end,count};return z.pieces
}
function lights52(z,stage,A){
 const {pieces,end}=sliced52(z,A);
 const c=z.c,C=c.cyl;
 stage.set('board',[c.boardLayout[0],c.boardLayout[1],c.top]);stage.set('veg',[end,C[3],C[4]]);
 const steel=[0,1,2].map(k=>z.origin[k]-.064*z.axis[k+3]+.144*z.axis[k+6]);
 stage.set('steel',[steel[0],steel[2],0,Math.max(0.,steel[1]-c.top)]);
 for(let k=0;k<9;k++){
  let b=pieces[k];stage.set('slice'+k,b?[b.x,C[3],b.r+.005]:[4,0,0])
 }
}
function props52(z,stage,item,draw,A,opts){
 const {pieces,end}=sliced52(z,A),s=z.c,C=s.cyl;
 const section=(w,long=0)=>item('section52',w+'/'+C[4]+'/'+long);
 stage.set('basis',ID52);stage.set('O',[0,0,0]);draw(item('board52',0));
 stage.set('O',[(end+C[0])*.5,C[2],C[3]]);draw(section(end-C[0],1));
 for(const {x,y,w,co,si}of pieces){
  stage.set('O',[x,y,C[3]]);stage.set('basis',[co,si,0,-si,co,0,0,0,1]);draw(section(w));
 }
 stage.set('basis',z.axis);stage.set('O',z.origin);draw(item('knife',26))
}

function renderer33(canvas,D,A,engine){
 const gl=canvas.getContext('webgl2',{antialias:true,alpha:true,powerPreference:'high-performance',preserveDrawingBuffer:true});
 if(!gl)throw Error('浏览器未能开启 WebGL 2，请使用启用硬件加速的 Edge 或 Chrome。');
 const plan=D.plan;
 const {S,pose}=engine;
 const {rad,clamp,sub,add,dot,mul,cross,smooth}=S;
 function pipe(V,F){
  const p=gl.createProgram(),loc=new Map();
  for(const [type,src]of [[gl.VERTEX_SHADER,V],[gl.FRAGMENT_SHADER,F]]){
   const h=gl.createShader(type);gl.shaderSource(h,src);gl.compileShader(h);
   if(!gl.getShaderParameter(h,gl.COMPILE_STATUS))throw Error('着色器 '+gl.getShaderInfoLog(h));
   gl.attachShader(p,h);gl.deleteShader(h)
  }
  gl.linkProgram(p);if(!gl.getProgramParameter(p,gl.LINK_STATUS))throw Error('绘制程序 '+gl.getProgramInfoLog(p));
  function set(k,x){
    if(!loc.has(k))loc.set(k,gl.getUniformLocation(p,k));
    const pos=loc.get(k);if(pos==null)return;
    if(k==='lCoeff[0]'||k==='rCoeff[0]')gl.uniform4fv(pos,x);else if(k==='touch[0]')gl.uniform3fv(pos,x);
    else if(typeof x==='number')gl.uniform1f(pos,x);
    else if(x.length<=4)gl['uniform'+x.length+'fv'](pos,x);
    else if(x.length===9)gl.uniformMatrix3fv(pos,false,x);
    else if(x.length===16)gl.uniformMatrix4fv(pos,false,x)
  }
  const use=obj=>{gl.useProgram(p);if(obj)for(const k in obj)set(k,obj[k])};
  return {p,use,set}
 }


 const makeDeformer=(b,k)=>{
  let {pos,nor,size}=D.modes[b];
  let name=k+'Coeff',sampler=k+'Modes';
  return `
uniform highp sampler2D ${sampler};
uniform vec4 ${name}[${Math.ceil((pos+nor)/4)}];
void deform${b}(int j,inout vec3 pt,inout vec3 n){
 const int count=${size};
 n=texelFetch(${sampler},ivec2(j&1023,j>>10),0).xyz;
 j+=count;
 for(int i=0;i<${pos+nor};i++){
  vec3 dv=texelFetch(${sampler},ivec2(j&1023,j>>10),0).xyz*${name}[i>>2][i&3];
  j+=count;
  if(i<${pos})pt+=dv;
  else n+=dv;
 }
 n=normalize(n);
}
`};
 const vert=D.shaders['full.vert'].replace('void main(){',makeDeformer('R','r')+makeDeformer('L','l')+'\nout vec3 skinWorld;uniform highp vec3 O;uniform highp mat3 basis;uniform highp float braceOn;uniform highp float palmDesk;uniform highp float dockRod;\nvoid main(){')
 .replace('posed=mix(posed,(hM*vec4(morph,1.)).xyz,knuckle.w);',`
   vec3 pt=morph;vec3 no=knuckle.xyz;
   if(knuckle.x>1.5){
    int j=int(knuckle.x-1.5);
    if(v.x>0.)deformR(j,pt,no);else deformL(j,pt,no);
   }
   vec3 baseW=(hM*vec4(v,1.)).xyz;
   vec3 corr=(hM*vec4(pt,1.)).xyz;
   float along=dot(vec3(abs(v.x),v.yz)-vec3(.31999999,.92499983,.00799990),vec3(.60324615,-.79198289,.09411390));
   float bridge=1.-smoothstep(-.024,.002,along);
   posed=mix(posed,corr+(posed-baseW)*bridge,knuckle.w);`)
 .replace('mat3(hM)*knuckle.xyz','mat3(hM)*no')
 .replace('vec3 p=posed-center;',`if(v.x>.236){
   vec3 handlePos=transpose(basis)*(posed-O);
   float gap=length(handlePos.xy);
   if(handlePos.z>-.063&&handlePos.z<.0525&&gap>.0126&&gap<.013007){
    posed+=basis*vec3(handlePos.xy*(.013007/gap-1.),0.);
   }
  }
  if(braceOn>.5&&abs(v.x)<.164&&v.y>.76&&v.y<1.19){
   vec3 b=transpose(basis)*(posed-O);
   float dz=b.z+.14411;
   // Only the posterior face presses against the compliant waist region.
   if(abs(b.x)<.140&&b.y>-.182&&b.y<.01&&dz>-.0023&&dz<.012){
    float limit0=smoothstep(-.182,-.167,b.y)*(1.-smoothstep(-.01,.01,b.y));
    float d=dz>.0023?dz:pow(max(dz+.0023,0.),2.)/.0092;
    posed-=basis[2]*clamp(d,0.,.0033)*limit0;
   }
  }
  if(dockRod>0.&&abs(v.x)>.30&&knuckle.w>.95){
   // Stop cubic in-betweens from pulling a closing pad through the slender rod.
   // Bound to 0.8 mm of residual compression, only across the actual shaft.
   vec3 local=transpose(basis)*(posed-O);
   float d=length(local.xz);
   if(abs(local.y)<.238&&d>0.0001&&d<dockRod+.00001){
    posed+=basis*vec3(local.x,0.,local.z)*(min(.0008,dockRod+.00001-d)/d);
   }
  }
  if(palmDesk>0.&&abs(v.x)>.238&&posed.z>.18){
   // The wrist blend can put the heel of the hand under the work plane.
   // Limit the secondary compression to 0.65 mm, only inside its footprint.
   vec3 rel=transpose(basis)*(posed-O);
   bool onTextile=abs(rel.x)<.072&&abs(rel.z)<.082;
   float h=(onTextile?O.y+.0045:palmDesk)+.000027-posed.y;
   if(h>0.&&h<.001)posed.y+=min(.00065,h);
  }
  if(reaction.y>.0001&&v.z>.078&&(abs(color.w-12.)<.01||abs(color.w-1.)<.01||abs(color.w-11.)<.01)){
   // AC02 lip and surrounding perioral tissue. Limit forward pursing against the open rim.
   float u=length((v.xy-vec2(.0,1.414))*vec2(.75,1.05));
   float blend=(1.-smoothstep(.007,.0175,u))*smoothstep(.0,.79,reaction.y);
   vec3 local=transpose(basis)*(posed-O);
   float reach=local.y-.121;
   float bore=(1.-smoothstep(.006,.0095,length(local.xz)))*.00115;
   float floorY=.000055-bore+(abs(color.w-12.)<.01?.0:.00012);
   float ahead=min(.00395*blend,max(0.,reach-floorY))*(1.-smoothstep(.011,.036,reach));
   posed-=basis[1]*ahead;
  }
  skinWorld=posed;vec3 p=posed-center;`);
 const frag=D.shaders['full.frag'].replace('void main(){',`in vec3 skinWorld;uniform vec3 O;uniform mat3 basis;
 uniform float radius,itemID,occlude;
 float proximity(vec3 p){
  if(itemID>8.5)return max(length(p.xy)-.013,abs(p.z)-.058);
  if(itemID>7.5&&itemID<8.5)return max(max(abs(p.x)-.074,abs(p.z)-.085),abs(p.y)-radius);
  if(itemID<.5)return max(length(p.xz)-radius,abs(p.y)-.07);
  if(itemID<1.5){
   float a=max(length(p.xz+vec2(.084,0))-.041,abs(p.y)-.054);
   float b=length(vec3(p.x,p.y-clamp(p.y,-.032,.032),p.z))-radius;
   float c=length(vec3(p.x-clamp(p.x,-.048,.0),abs(p.y)-.032,p.z))-radius;
   return min(min(a,b),c);
  }
  if(itemID<2.5)return length(p.xz)-radius;
  if(itemID<3.5)return max(max(abs(p.z)-radius,abs(p.x+.054)-.064),abs(p.y+.041)-.089);
  if(itemID<4.5)return length(p)-radius;
  if(itemID<5.5)return max(max(abs(p.y)-radius,abs(p.x+.147)-.16),abs(p.z)-.101);
  if(itemID<6.5){
   vec3 q=abs(p+vec3(0.,.089,0.))-vec3(.148,.087,.144);
   vec2 xz=vec2(abs(p.x)-.192,p.z);
   vec2 L=vec2(.891*xz.x-.454*xz.y,.454*xz.x+.891*xz.y);
   vec3 side=abs(vec3(L.x+.0405,p.y,L.y))-vec3(.0535,radius,.073);
   return min(max(q.x,max(q.y,q.z)),max(side.x,max(side.y,side.z)));
  }
  return 1.;
 }
 void main(){`).replace('float grain=fract(',`if((s==3||s==4)&&occlude>.0){
   float sep=proximity(transpose(basis)*(skinWorld-O));
   rgb*=1.-occlude*exp(-max(.0,sep)*177.)*vec3(.18,.25,.27);
   if(itemID>8.5&&skinWorld.x<.069&&skinWorld.x>-.179){
    float skin=length(skinWorld.yz-vec2(.882,.376))-.022;
    rgb*=1.-.19*exp(-max(0.,skin)*178.);
   }
 }
 float grain=fract(`);

 const actor=pipe(vert,frag),stage=pipe(vert33,frag33);
 const mark37=()=>null;
 const vao=()=>{const v=gl.createVertexArray();gl.bindVertexArray(v);return v};
 const arr=gl.ARRAY_BUFFER,elem=gl.ELEMENT_ARRAY_BUFFER,ubo=gl.UNIFORM_BUFFER;
 const buffer=(v,target=arr,mode=gl.STATIC_DRAW)=>{const h=gl.createBuffer();gl.bindBuffer(target,h);gl.bufferData(target,v,mode);return h};
 const attr=(k,n,s,d=0)=>{gl.enableVertexAttribArray(k);gl.vertexAttribPointer(k,n,gl.FLOAT,false,4*s,4*d)};
 const mesh=r=>{
   const a=vao();buffer(r);attr(0,3,7);attr(1,3,7,3);attr(2,1,7,6);
   return {vao:a,n:r.length/7}
 };
 const draw=m=>{gl.bindVertexArray(m.vao);gl.drawArrays(gl.TRIANGLES,0,m.n)};
 const main=vao();buffer(A.src);
 for(const [slot,n,p]of [[0,3,0],[1,3,3],[2,4,6],[3,4,10],[4,4,14],[5,4,18],[6,4,22]])attr(slot,n,26,p);
 buffer(A.wrist);attr(8,1,1);
 buffer(A.lab);for(let k=0;k<6;k++)attr(9+k,4,24,4*k);
 const patch=buffer(D.rig.n*7*4,arr,gl.DYNAMIC_DRAW);
 attr(7,3,7);attr(15,4,7,3);
 const bones=buffer(191*64,ubo,gl.DYNAMIC_DRAW);
 gl.uniformBlockBinding(actor.p,gl.getUniformBlockIndex(actor.p,'Rig'),0);gl.bindBufferBase(ubo,0,bones);


 function uploadSide(bit,u,sampler){
  let h=A['hand'+bit],mode=D.modes[bit],total=(mode.nor+mode.pos+1)*mode.size;
  const rows=Math.ceil(total/1024),data=new Float32Array(rows*4096);
  let at=0;
  for(let t of ['norBase','posBasis','norBasis']){
   const values=h[t];
   for(let j=0;j<values.length;j+=3){
    data[at]=values[j];data[at+1]=values[j+1];data[at+2]=values[j+2];at+=4;
   }
   if(t!=='norBase')delete h[t]
  }
  if(at!==total*4)throw Error('手部通道长度异常');
  const texture=gl.createTexture();
  gl.activeTexture(gl.TEXTURE0+u);
  gl.bindTexture(gl.TEXTURE_2D,texture);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST);
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA32F,1024,rows,0,gl.RGBA,gl.FLOAT,data);
  gl.useProgram(actor.p);gl.uniform1i(gl.getUniformLocation(actor.p,sampler),u)
 }
 uploadSide('R',0,'rModes');uploadSide('L',1,'lModes');
 const tri=A.tris,near=[],flags=new Uint8Array(D.rig.n);
 for(let i=0;i<flags.length;i++){
  let j=A.src[26*i+18];flags[i]=+((j>=6&&j<=24)||(j>=32&&j<=50)||(j>=135&&j<=188))
 }
 for(let i=0;i<tri.length;i+=3)if(flags[tri[i]]||flags[tri[i+1]]||flags[tri[i+2]])near.push(tri[i],tri[i+1],tri[i+2]);
 const tris=buffer(tri,elem);
 const tiny=buffer(A.panel53,elem),fine=buffer(A.detail53,elem);
 let meshCache=0;
 const details={};
 for(let k of ['R','L','both']){
  const ids=[];
  for(let j=0;j<near.length;j+=3)if(k==='both'||((A.src[near[j]*26]>0)===(k==='R')))ids.push(near[j],near[j+1],near[j+2]);
  details[k]={buf:buffer(new Uint32Array(ids),elem),n:ids.length}
 }
 const floors=new Map(),models=new Map();
 function stand(table){
  let k=(table||[]).join('|');if(!floors.has(k))floors.set(k,mesh(furniture33(table||[])));
  return floors.get(k)
 }
 function item(k,d){
  let key=k+'@'+d;if(!models.has(key))models.set(key,mesh(object33(k,d)));
  return models.get(key)
 }
 gl.clearColor(0,0,0,0);gl.enable(gl.DEPTH_TEST);gl.depthFunc(gl.LEQUAL);gl.frontFace(gl.CW);
 const ids=['water','mug','wood','book','rock','tray','basket','empty','rag'];
 const sizes={
  openwater:[.039,.039,0,-.082,0],water:[.039,.039,0,-.082,0],mug:[.044,.045,-.084,-.054,0],wood:[.12,.033,0,-.964,0],
  book:[.074,.019,-.054,-.13,0],rock:[.014,.014,0,-.012,0],tray:[.142,.092,-.147,-.026,0],
  mop:[.086,.054,0,-.814,0],sweep:[.041,.104,0,-.964,0],oldrod:[.041,.104,0,-.984,0],basket:[.18,.084,0,-.18,0],rag:[.081,.095,0,-.004,0],empty:[.01,.01,0,-1,0]
 };
 function place(z,p){return z.origin.map((f,i)=>f+p[0]*z.axis[i]+p[1]*z.axis[i+3]+p[2]*z.axis[i+6])}
 function camera(cam,w,h,z,opts){
  const detail=cam.type==='detail',k=z.c.id,dual=['tray','basket'].includes(k);
  const a=cam.az*rad,b=cam.el*rad;
  const front=[Math.sin(a)*Math.cos(b),Math.sin(b),Math.cos(a)*Math.cos(b)];
  const right=[-Math.cos(a),0,Math.sin(a)],up=cross(right,front);
  let center,unit;
  if(cam.type==='floor'){
   center=[-.422,.021,.317];
   unit=Math.min(h/.835,w/.964)
  }else if(detail){
   const hand=bit=>{
    const key=bit==='R'?35:9;
    const v=z.joint(bit);
    return v.length?add(mul(v[2],.29),add(mul(v[10],.36),mul(v[6],.35))):z.transform(key,add(S.P[key],[bit==='R'?.005:-.005,-.048,.017]))
   };
   const wide=opts.focal==='both',isLeft=opts.focal==='L';
   const r=hand('R'),l=hand('L');
   center=wide?mul(add(r,l),.5):isLeft?l:r;
   if(!wide&&k!=='empty'){
    const n=isLeft?'L':'R',e=z.joint(n);if(e.length){
     let pad=mul(add(e[9],e[5]),.5);
     center=add(center,sub(pad,center),k==='rock'?.79:.51)
    }
   }
   if(k==='empty'&&!wide&&opts.mechanism)center=mul(add(center,z.bone(isLeft?8:34)),.5);
   let width=wide?(dual?.635:.77):k==='rag'?.329:k==='rock'?.165:(k==='book'||k==='mug')?.254:k==='empty'?.45:.222;
   if(wide&&z.c.rack&&opts.focus>=0)width=Math.max(.452,Math.min(.895,.191+Math.hypot(...sub(l,r))*1.21));
   if(k==='openwater'&&!isLeft&&!wide){
    const neck=place(z,[0,.121,0]);
    const higher=Math.max(0,Math.min(1,(neck[1]-1.16)/.222));
    const mid=mul(add(z.origin,neck),.5);
    center=add(mul(center,.27),mul(mid,.73));
    if(!opts.only)center=add(center,[0,.02+.022*higher,0]);
    width=opts.only?.301:.437+.049*higher
   }
   unit=Math.min(h/(width*.78),w/width)
  }else{
   const wide=opts.wide;
   center=wide?[.011,.821,.118]:[.017,1.116,.143];
   let base=wide?1.85:1.12,across=wide?.984:.951;
   if(opts.mechanism){center=[.0,.763,.154];base=1.85;across=1.14}
   if(z.c.pathHint)center=z.c.pathHint.slice();
   if(z.c.framing){base=z.c.framing[0];across=z.c.framing[1]}
   unit=Math.min(h/base,w/across)
  }
  if(cam.run){let v=cam.run(z,w,h);center=v.p;unit=Math.min(h/v.height,w/v.width)}
  const s=unit*cam.zoom;
  center=add(add(center,right,cam.x),up,cam.y);
  return {V:front,rightV:right,upV:up,center,scale:[2*s/w,2*s/h]}
 }
 let check=true,cache=null,fa;
 function panel(box,z,o){
  const {l,b,w,h,cam}=box;if(w<2||h<2)return;
  gl.scissor(l,b,w,h);gl.viewport(l,b,w,h);
  const view=camera(cam,w,h,z,o),k=z.c.id,table=z.c.table;
  const detail=cam.type==='detail';
  const familiar=sizes[k]||sizes.empty;
  const light=o.glass&&detail;
  const strength=o.hide?0:z.show;
  const straw=k==='straw'||k==='straw0';
  const uniform={...view,leafGoal:o.patch44&&!o.blind&&!o.noLeaves&&!detail?o.patch44.goal:[0,0,0],dockRod:z.c.rack?z.d*.0005:0,palmDesk:z.c.padSeat?table[1]:0,braceOn:z.c.brace?1:0,O:z.origin,basis:z.axis,radius:z.d*.0005,itemID:(straw||k==='mop'||k==='sweep'||k==='oldrod')?2:k==='knife'?9:k==='openwater'?0:ids.indexOf(k),occlude:light?0:strength};
  box.view=view;box.unit=view.scale[0]*w/2;
  const dots=[];
  for(let bit of ['R','L']){
   const j=z.joint(bit);
   for(let i of [5,9,13,17,21])dots.push(...(j[i]||[4,4,4]))
  }
  const model=item(z.c.rack?'strawRaised':k,z.d),floor=stand(table);
  const brush=k==='straw0'?add(z.accessory.O,[0,-.078,0]):place(z,[0,-.964,0]);
  brush[1]=Math.max(.00029,brush[1]-.0036);
  const slide=k==='rag'?mul(z.vel,-.0066):straw?mul(z.vel,-.0137*Math.exp(-brush[1]*44.)):[0,0,0];slide[1]=0;
  const shadow=straw&&strength>.05?add(brush,slide):(strength>.05&&k!=='empty')?(z.accessory&&!z.c.jet?add(z.accessory.O,[0,k==='mop'?-.025:k==='oldrod'?-.09835:-.078,0]):place(z,familiar.slice(2))):[10,10,10];
  const alpha=strength*(light?.248:1.);
  stage.use({...uniform,brush,slide,opacity:alpha,plane:table?[table[0],table[2],table[1],table[3]]:[0,0,0,0],tableDepth:table?table[4]:0,
   lf:z.bone(71),rf:z.bone(85),rw:z.bone(35),lw:z.bone(9),pelvis:z.bone(1),shadow,extent:familiar.slice(0,2),'touch[0]':dots});
  const cloud=mark37(z,(o.noLeaves||o.blind||strength<.05)?0:z.c.jet?(z.c.zones.length?3:0):k==='rag'?1:k==='mop'?2:0);
  function showItem(){
   if(k==='knife'){props52(z,stage,item,draw,A,o);return}
   if(z.c.rack&&!detail){
    stage.set('O',z.c.rack);stage.set('basis',[1,0,0,0,1,0,0,0,1]);draw(item('dock41',z.d))
   }
   stage.set('O',z.origin);stage.set('basis',z.axis);draw(model);
   if(z.c.jet){
    const {O,basis,squeeze}=z.accessory;
    stage.set('O',O);stage.set('basis',basis);draw(item('spray43',0));
    stage.set('O',add(O,mul(basis.slice(6),.0296-.0113*squeeze)));draw(item('trigger43',0))
   }else if(z.accessory&&!straw){stage.set('O',z.accessory.O);stage.set('basis',z.accessory.basis);draw(item(k==='mop'?'pad38':k==='oldrod'?'oldshoe':'shoe',z.d))}
  }
  if(k==='knife')lights52(z,stage,A);if(view.V[1]>=0.)draw(floor);
  if(straw&&!o.noLeaves&&!o.blind&&!detail&&strength>.01){
   const f=o.play&&o.repeat&&!o.patch44?Math.min(1.,(1.-z.q)*z.c.sec/.22,z.t/.095):1.;
   stage.set('opacity',f*f*(3.-2.*f));
   if(f<1.){gl.enable(gl.BLEND);gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);gl.depthMask(false)}
   for(let j=0;j<z.leaves.length;j++){
    const [x,v,t]=z.leaves[j],c=Math.cos(t),s=Math.sin(t);
    stage.set('O',[x,.00015*(j%7),v]);stage.set('basis',[c,0,-s,0,1,0,s,0,c]);draw(item('leaf',j%12))
   }
   if(f<1.){gl.disable(gl.BLEND);gl.depthMask(true)}
   stage.set('opacity',alpha);
  }
  if(alpha>.998)showItem();
  const isolated=detail&&!o.mechanism&&o.only;
  const part=details[o.focal]||details.both;
  const grid=o.grid;
  const pane=grid&&cam.zoom<=1.4;
  const reduced=pane&&!detail&&box.unit<635;
  const list=isolated?part.buf:reduced?tiny:pane?fine:tris;
  const amount=isolated?part.n:reduced?A.panel53.length:pane?A.detail53.length:tri.length;
  gl.bindVertexArray(main);gl.bindBuffer(elem,list);
  actor.use(uniform);
  for(let key in z.info)if(key!=='head'&&key!=='faceKey')actor.set(key,z.info[key]);
  if(cache!==z||dot(cache.look,view.V)<.999999){
   fa=engine.feed(z,view.V);
   gl.bindBuffer(ubo,bones);gl.bufferSubData(ubo,0,z.m);
   actor.set('rCoeff[0]',engine.controllers.R.coeff);
   actor.set('lCoeff[0]',engine.controllers.L.coeff);
   gl.bindBuffer(arr,patch);gl.bufferSubData(arr,0,engine.delta);
   cache=z;cache.look=view.V;
  }
  actor.set('studyLight',0);actor.set('wristOn',1);actor.set('reaction',oral39(z));actor.set('bodyMm',0);actor.set('face',fa);
  gl.drawElements(gl.TRIANGLES,amount,gl.UNSIGNED_INT,0);
  if(cloud&&alpha>.998)showFog(view,z,cloud,box.unit);
  if(alpha>.001&&alpha<=.998){
   stage.use();gl.enable(gl.BLEND);gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);gl.depthMask(false);
   showItem();gl.depthMask(true);gl.disable(gl.BLEND)
  }
 }
 return (boxes,o)=>{
  gl.disable(gl.SCISSOR_TEST);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);gl.enable(gl.SCISSOR_TEST);
  cache=null;
  for(let b of boxes)panel(b,b.z,o);
  gl.disable(gl.SCISSOR_TEST);
  if(check){let e=gl.getError();if(e)throw Error('WebGL '+e);check=false}
 }
}

// Load the hand-basis data from the licensed AC02 file only when the kitchen opens.
async function inflate(bytes){
 return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer())
}
async function make(canvas,source,shaders,unbase64){
 const {cfg,banks,kitchen:k}=source;
 if(!k)throw Error('The original AC02 file with wrist calibration is needed.');
 const A={};
 const rig=structuredClone(cfg.rig);
 const D={rig,shaders,modes:k.modes,clips:{}};
 const [raw,delta]=await Promise.all([banks.body,k.delta].map(text=>inflate(unbase64(text))));
 const n=delta.length/5,indices=new Uint32Array(delta.buffer,0,n);
 for(let i=0;i<n;i++)raw[indices[i]]^=delta[4*n+i];
 Object.assign(A,split33(raw,cfg.banks.body));
 for(const name of ['face','bank_-1_0'])Object.assign(A,await unpack33(banks[name],cfg.banks[name]));
 for(const [name,rows] of Object.entries(k.formats)){
  const fields=await unpack33(k.banks[name],rows);
  if(name.startsWith('hand'))A[name]=fields;else Object.assign(A,fields)
 }
 Object.assign(A,await unpack33(k.base,k.tracks));
 const grip={};
 for(const side of ['L','R'])grip[side]=new Float32Array((await inflate(unbase64(k['joint'+side]))).buffer);
 const E=engine33(D,A),render=renderer33(canvas,D,A,E);
 let active=null;
 const opts={focus:1,focal:'both',grid:false,glass:false,play:false,hide:false};
 return function paint(track,native,phase,az,el,zoom,close){
  if(active!==track){
   const {setup:c,pieces}=track.kitchen;
   D.clips.wrist53=c;
   A['wrist53@arr']=native;
   A[c.pieceKey]=new Float32Array(pieces);
   const tool=new Float32Array(c.n*8);
   track.props.knife.xyz_xyzw.forEach((q,i)=>{tool.set(q,8*i);tool[8*i+7]=1});
   A['wrist53@object']=tool;
   for(const side of ['L','R']){
    const frames=new Float32Array(66*c.n),src=grip[side];
    c.gripFrame.forEach((u,i)=>{
     const j=Math.min(492,u|0),f=u-j;
     for(let h=0;h<66;h++)frames[i*66+h]=src[j*66+h]*(1-f)+src[(j+1)*66+h]*f;
    });
    A['wrist53@joint'+side]=frames;
   }
   active=track;
  }
  const z=E.pose('wrist53',phase,false);
  const cam={type:'body',az,el:el*180/Math.PI,x:0,y:0,zoom,run:()=>close?
    {p:[.041,.916,.317],height:.54,width:.72}:
    {p:[0,1.095,.22],height:1.32,width:1.07}};
  render([{l:0,b:0,w:canvas.width,h:canvas.height,cam,z}],opts);
  return sliced52(z,A).count
 }
}
return {make};
})();
