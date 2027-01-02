/* Stationary pose controller, 6.2. Pure functions. No file, clock or network access.
   Inputs: rest skeleton, fitted spatial modes and time drives, evaluation time.
   The controller takes no example key, task label, playback buffer or reference pose. */
'use strict';
const Motion62=(()=>{
 const add=(a,b)=>[a[0]+b[0],a[1]+b[1],a[2]+b[2]],
 sub=(a,b)=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]],
 mul=(a,f)=>[a[0]*f,a[1]*f,a[2]*f],
 dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2],
 mag=a=>Math.hypot(...a),unit=v=>mul(v,1/Math.max(1e-12,mag(v))),
 cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]],
 cl=(v,l,h)=>Math.max(l,Math.min(h,v)),
 zero=[0,0,0],I=[0,0,0,1],conj=q=>[-q[0],-q[1],-q[2],q[3]],
 quat=q=>{const v=1/Math.hypot(...q);return [q[0]*v,q[1]*v,q[2]*v,q[3]*v]},
 qmul=(a,b)=>[...add(add(mul(b,a[3]),mul(a,b[3])),cross(a,b)),a[3]*b[3]-dot(a,b)],
 rotate=(q,x)=>{const y=mul(cross(q,x),2);return add(add(x,mul(y,q[3])),cross(q,y))},
 exp=v=>{const t=mag(v),s=t<1e-9?.5:Math.sin(t/2)/t;return [...mul(v,s),Math.cos(t/2)]},
 fromTo=(a,b)=>dot(a,b)<-.9999999?[...unit(cross(a,Math.abs(a[1])<.8?[0,1,0]:[1,0,0])),0]:quat([...cross(a,b),1+dot(a,b)]);
 function phase(clock,t){
  let x=t;
  for(let j=0;j<clock.length;j++){
   const k=Math.PI*(j+1);
   x+=clock[j]*Math.sin(k*t)/k
  }
  return cl(x,0,1)
 }
 // Cubic basis with repeated end knots. Only four neighbouring drives contribute.
 function cubic(n,x){
  const size=n-3,bin=x===1?size-1:Math.floor(x*size),u=x*size,
  basis=[1,0,0,0];
  for(let level=1;level<=3;level++){
   let carry=0;
   for(let r=0;r<level;r++){
    const lo=Math.max(0,bin+r+1-level),hi=Math.min(size,bin+r+1),w=basis[r]/(hi-lo);
    basis[r]=carry+(hi-u)*w;
    carry=(u-lo)*w
   }
   basis[level]=carry;
  }
  return [bin,basis]
 }
 function read(m,t){
  if(m.sparse)return m.controls(t);
  const x=phase(m.warp,cl(t/m.duration,0,1)),signal={};
  for(const name in m.sets){
   const s=m.sets[name],y=s.center.slice();
   if(s.gain.length){
    const [start,b]=cubic(s.gain[0].length,x);
    for(let j=0;j<s.gain.length;j++){
     const w=s.gain[j],a=b[0]*w[start]+b[1]*w[start+1]+b[2]*w[start+2]+b[3]*w[start+3],v=s.vectors[j];
     for(let p=0;p<y.length;p++)y[p]+=a*v[p]
    }
   }
   signal[name]=y
  }
  return key=>{const [name,i,n]=m.fields[key];return signal[name].slice(i,i+n)}
 }
 function bendDistance(A,B,angle){
  return Math.sqrt(Math.max(0,A*A+B*B+2*A*B*Math.cos(angle)))
 }
 function solvePair(A,B,to,hint){
  const distance=cl(mag(to),Math.abs(A-B)+1e-6,A+B-1e-7),u=unit(to);
  const proj=(A*A+distance*distance-B*B)/(2*distance);
  let ortho=sub(hint,mul(u,dot(u,hint)));
  if(mag(ortho)<1e-6)ortho=cross(u,Math.abs(u[1])<.95?[0,1,0]:[1,0,0]);
  const joint=add(mul(u,proj),mul(unit(ortho),Math.sqrt(Math.max(0,A*A-proj*proj))));
  return [unit(joint),unit(sub(mul(u,distance),joint))]
 }
 function create(rig,m){
  const ids=rig.ids,T=rig.rest,B=rig.bind,par=rig.parent;
  const offset=T.map((a,i)=>par[i]>=0?sub(a,T[par[i]]):zero);
  const length=offset.map(mag),axis=offset.map(unit);
  const foots=[69,83],limbs=[7,33];
  const neutral={};
  for(const j of [6,7,8,32,33,34,69,70,83,84])neutral[j]=unit(rotate(m.mu[j],axis[j+1]));
  function pose(t,details){
   const v=read(m,t),root=v('pelvis'),D={0:I};
   const frame=j=>qmul(exp(v('o'+j)),m.mu[j]);
   const shaft=(j,direction)=>{
    const q=neutral[j],u=unit(direction);
    D[j]=qmul(fromTo(q,u),qmul(exp(mul(q,v('r'+j)[0])),m.mu[j]));
   };
   for(let j=1;j<=5;j++)D[j]=frame(j);
   // Reconstruct a two-point support from the fitted knee bend and stance width.
   // The two hip height preferences determine the shared pelvis. Both ankle targets stay fixed.
   let hh=[],caps=[];
   function heights(){
   hh.length=0;caps.length=0;
   for(const j of foots){
    const a=m.feet[j].anchor,H=rotate(D[1],offset[j]);
    const r2=(root[0]+H[0]-a[0])**2+(root[2]+H[2]-a[2])**2;
    const A=length[j+1],C=length[j+2],d=bendDistance(A,C,v('bend'+j)[0]);
    hh.push(a[1]-H[1]+Math.sqrt(Math.max(d*d-r2,.001)));
    caps.push(a[1]-H[1]+Math.sqrt(Math.max((A+C-.000055)**2-r2,.001)));
   }
   }
   heights();
   // Near extension even one millimetre of foot error is visible in the knee.
   // Share that small vertical mismatch between the hips instead of letting one knee pop.
   const flex=.5*(Math.abs(v('bend69')[0])+Math.abs(v('bend83')[0])),
    upright=1/(1+(flex/.31)**4),
    width=Math.max(.06,rotate(D[1],sub(offset[83],offset[69]))[0]),
    roll=.034*Math.tanh((hh[1]-hh[0])/(.034*width))*upright;
   D[1]=qmul(exp([0,0,roll]),D[1]);
   heights();
   const softmin=(a,b)=>.5*(a+b-Math.hypot(a-b,.000185));
   const keep=.42*(1-.97*upright);
   const prefer=keep*root[1]+(1-keep)*.5*(hh[0]+hh[1]);
   root[1]=softmin(prefer,softmin(caps[0],caps[1]));
   for(const j of foots){
    const target=m.feet[j],to=sub(target.anchor,add(root,rotate(D[1],offset[j]))),
     pair=solvePair(length[j+1],length[j+2],to,v('guide'+j));
    shaft(j,pair[0]);shaft(j+1,pair[1]);D[j+2]=target.foot;D[j+3]=target.toe
   }
   for(const j of limbs){
    shaft(j-1,v('shoulder'+(j-1)));
    if(m.sparse){
     shaft(j,v('dir'+j));shaft(j+1,v('dir'+(j+1)));
    }else{
    const to=v('reach'+j),pole=v('guide'+j),A=length[j+1],C=length[j+2],
     d=bendDistance(A,C,cl(v('bend'+j)[0],.008,Math.PI-.02)),
     proposed=mul(unit(to),.30*mag(to)+.70*d);
    const pair=solvePair(A,C,proposed,pole);
    shaft(j,pair[0]);shaft(j+1,pair[1]);
    }
    const wrist=j+2;
    D[wrist]=qmul(D[wrist-1],frame(wrist));
    for(let f=wrist+1;f<wrist+16;f++)D[f]=qmul(D[par[f]],frame(f))
   }
   const row=new Float32Array(207);
   row.set(root,0);
   for(let i=0;i<ids.length;i++){
    const j=ids[i],k=par[j];
    // The player consumes local bind-space quaternions.
    row.set(quat(qmul(conj(B[k]),qmul(conj(D[k]),qmul(D[j],B[j])))),3+4*i)
   }
   if(details)details({D,root});
   return row
  }
  function bake(n=m.frames){
   if(n<2)throw Error('No motion interval');
   const out=new Float32Array(n*207);
   for(let j=0;j<n;j++){
    const row=pose(j*m.duration/(n-1));
    if(j>0)for(let q=3;q<207;q+=4){
     const idx=(j-1)*207+q;
     if(row[q]*out[idx]+row[q+1]*out[idx+1]+row[q+2]*out[idx+2]+row[q+3]*out[idx+3]<0)
      for(let c=q;c<q+4;c++)row[c]*=-1
    }
    out.set(row,207*j)
   }
   return out
  }
  return {pose,bake,duration:m.duration}
 }
 return {create,cubic,phase,read}
})();
if(typeof module!=='undefined'&&module.exports)module.exports=Motion62;
