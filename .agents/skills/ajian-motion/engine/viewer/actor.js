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
 // Keep the studio lighting uniform. The arm inspection pass also masks the chest.
 params.studyLight=[0];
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

/* AC02, local runtime. The same buffers and skinning conventions as the render pass. */
async function unbundle(encoded,parts){
 const packed=Uint8Array.fromBase64 ? Uint8Array.fromBase64(encoded) : (()=>{
   const b=atob(encoded),u=new Uint8Array(b.length);
   for(let j=0;j<b.length;j++)u[j]=b.charCodeAt(j);
   return u;
 })();
 const stream=new Blob([packed]).stream().pipeThrough(new DecompressionStream('deflate'));
 const bytes=new Uint8Array(await new Response(stream).arrayBuffer()),fields=Object.create(null);
 let offset=0;
 for(const [name,n,step,integer,gap] of parts){
   const u=new Uint8Array(n*4),rows=u.length/step;
   for(let col=0;col<step;col++)for(let i=col;i<u.length;i+=step)u[i]=bytes[offset++];
   if(gap>0)for(let i=gap;i<u.length;i++)u[i]+=u[i-gap];
   if(!Number.isInteger(rows)||name in fields)throw Error('Invalid segment  '+name);
   fields[name]=integer?new Uint32Array(u.buffer):new Float32Array(u.buffer);
 }
 if(offset!==bytes.length)throw Error('Incomplete asset');
 return fields;
}
function motionLab(data,assets){
 const {rig,clips,rooms}=data;
 const S=jointSystem(rig);
 const {P,apply,rot,norm,clamp,rad,add,sub,mul,cross,smooth,dot}=S;
 const streams=Object.create(null),shapes={};
 for(const [code,d] of Object.entries(clips)){
   const prop=Object.entries(d.props).map(([k,n])=>[k,n,assets[code+'_'+k]]);
   streams[code]={...d,arr:assets['pose_'+code],prop}
 }
 for(const [s,k,n] of data.bankNames){
   const name='bank_'+s+'_'+k;
   shapes[s+'_'+k]={n,pos:assets[name+'pos'],nor:assets[name+'nor'],ix:assets['i'+s],w:assets['w'+s]};
 }
 const delta=new Float32Array(rig.m*7);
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
   patch(-1,hands[0]);patch(1,hands[1]);return [x,y]
 }
 function pose(id,sec){
   const c=streams[id],t=clamp(sec,0,c.sec);
   const [m,info]=apply(c,t),a=t/c.sec*(c.frames-1),j=Math.min(c.frames-2,Math.floor(a)),u=a-j,v=1-u;
   const ps=Object.create(null);
   for(const [key,n,d]of c.prop){
     const row=[];
     for(let h=0;h<n;h++)row.push(d[j*n+h]*v+d[(j+1)*n+h]*u);
     ps[key]=row
   }
   const hands=[214,215].map(o=>c.arr[221*j+o]*v+c.arr[221*(j+1)+o]*u);
   const bone=i=>{
     const [x,y,z]=P[i],k=i*16;
     return [0,1,2].map(l=>x*m[k+l]+y*m[k+l+4]+z*m[k+l+8]+m[k+l+12]);
   };
   return {id,info,m,ps,hands,bone,room:c.room};
 }
 function camera(w,h,spec,state,scene){
   const [az,el,focus,span,minimum]=spec;
   const a=((state.az??az)+state.x)*rad,b=clamp((state.el??el)+state.y,-89.9,89.9)*rad;
   const V=[Math.sin(a)*Math.cos(b),Math.sin(b),Math.cos(a)*Math.cos(b)];
   const rightV=[-Math.cos(a),0,Math.sin(a)],upV=cross(rightV,V);
   const center=state.focus!=null ? scene.bone(state.focus) : add(focus,scene.ps._follow||[0,0,0]);
   const pix=state.zoom*(state.focus!=null ? Math.min(w,h)/state.width : Math.min(h/span,w/minimum));
   return {V,rightV,upV,center:add(add(center,rightV,state.panX),upV,state.panY),scale:[2*pix/w,2*pix/h]}
 }
 return {S,delta,pose,camera,surface,streams};
}
function renderLab(gl,data,A,engine){
 const {S,delta,pose,camera,surface}=engine;
 function pipeline(name){
   const p=gl.createProgram(),loc=new Map();
   for(const [ext,type] of [['vert',gl.VERTEX_SHADER],['frag',gl.FRAGMENT_SHADER]]){
     const sh=gl.createShader(type);
     gl.shaderSource(sh,data.shaders[name+'.'+ext]);gl.compileShader(sh);
     if(!gl.getShaderParameter(sh,gl.COMPILE_STATUS))throw Error(name+' '+gl.getShaderInfoLog(sh));
     gl.attachShader(p,sh);gl.deleteShader(sh)
   }
   gl.linkProgram(p);
   if(!gl.getProgramParameter(p,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(p));
   function uniform(key,value){
     if(!loc.has(key))loc.set(key,gl.getUniformLocation(p,key));
     const l=loc.get(key);if(l==null)return;
     const n=value.length;
     if(n<=4)gl['uniform'+n+'fv'](l,value);
     else if(n===9)gl.uniformMatrix3fv(l,false,value);
     else if(n===16)gl.uniformMatrix4fv(l,false,value);
     else throw Error('Bad uniform length  '+key);
   }
   function use(view){
     gl.useProgram(p);
     for(const k in view)uniform(k,view[k])
   }
   return {p,uniform,use}
 }
 if(gl.getParameter(gl.MAX_VERTEX_ATTRIBS)<16||gl.getParameter(gl.MAX_UNIFORM_BLOCK_SIZE)<191*64)throw Error('GPU uniform block too small');
 const actor=pipeline('full');
 const array=gl.ARRAY_BUFFER,ubo=gl.UNIFORM_BUFFER;
 const vao=()=>{const x=gl.createVertexArray();gl.bindVertexArray(x);return x};
 const buffer=(src,binding=array,kind=gl.STATIC_DRAW)=>{
   const b=gl.createBuffer();gl.bindBuffer(binding,b);gl.bufferData(binding,src,kind);return b
 };
 const attr=(i,n,step,o=0)=>{
    gl.enableVertexAttribArray(i);gl.vertexAttribPointer(i,n,gl.FLOAT,false,step*4,o*4);
 };
 const body=vao();buffer(A.src);
 for(const [i,n,pos]of [[0,3,0],[1,3,3],[2,4,6],[3,4,10],[4,4,14],[5,4,18],[6,4,22]])attr(i,n,26,pos);
 const tris=A.tris.length;
 buffer(A.tris,gl.ELEMENT_ARRAY_BUFFER);
 buffer(A.wrist);attr(8,1,1);
 buffer(A.lab);
 for(let i=0;i<6;i++)attr(i+9,4,24,i*4);
 const feed=buffer(data.rig.n*7*4,array,gl.DYNAMIC_DRAW);
 attr(7,3,7);attr(15,4,7,3);
 const bones=buffer(191*64,ubo,gl.DYNAMIC_DRAW);
 const binding=gl.getUniformBlockIndex(actor.p,'Rig');
 gl.uniformBlockBinding(actor.p,binding,0);gl.bindBufferBase(ubo,0,bones);
 gl.enable(gl.DEPTH_TEST);gl.depthFunc(gl.LEQUAL);

 const prop=data.shaders['prop.vert']?pipeline('prop'):null;
 const surfaces={};
 if(prop)for(const key in A)if(key.startsWith('item_')){
   const shape=vao();buffer(A[key]);
   attr(0,3,10);attr(1,3,10,3);attr(2,3,10,6);
   surfaces[key.slice(5)]=[shape,A[key].length/10];
 }
 function drawProps(scene,v){
   if(!prop)return;
   for(const [key,name,opacity] of [...(data.clips[scene.id].items||[])].sort((a,b)=>b[2]-a[2])){
     const [shape,n]=surfaces[name],t=scene.ps[key],q=engine.S.norm(t.slice(3));
     const m=[[1,0,0],[0,1,0],[0,0,1]].flatMap(a=>engine.S.rot(q,a));
     prop.use(v);prop.uniform('O',t.slice(0,3));prop.uniform('R',m);prop.uniform('opacity',[opacity]);
     gl.bindVertexArray(shape);
     if(opacity<1){gl.enable(gl.BLEND);gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);gl.depthMask(false)}
     gl.drawArrays(gl.TRIANGLES,0,n);
     if(opacity<1){gl.depthMask(true);gl.disable(gl.BLEND)}
   }
 }
 function drawScene(scene,v){
   const {ps,m,hands,info}=scene;gl.frontFace(gl.CW);
    gl.bindVertexArray(body);actor.use(v);gl.bindBuffer(ubo,bones);gl.bufferSubData(ubo,0,m);
   for(const key in info)if(key!=='faceKey'&&key!=='head')actor.uniform(key,info[key]);
   actor.uniform('wristOn',[1]);actor.uniform('reaction',ps._react?.slice(0,2)||[0,0]);actor.uniform('bodyMm',[0]);
   actor.uniform('face',surface(info,v.V,hands));
   gl.bindBuffer(array,feed);gl.bufferSubData(array,0,delta);
   gl.drawElements(gl.TRIANGLES,tris,gl.UNSIGNED_INT,0);drawProps(scene,v)
 }
 return drawScene;
}
