/* Synthetic edition. Input coordinates, pose times and duration only. */
'use strict';
const PhaseNetwork = (()=>{
function load(info,bytes){
 const weights={};
 for(const [key,offset,n] of info)weights[key]=bytes.subarray(offset,offset+n);
 return weights
}
function create(W){
 const seq=(n,fn)=>Array.from({length:n},(_,i)=>fn(i)),c=W['first.bias'].length,
 lin=(x,tag,silu=false)=>{
  const A=W[tag+'.weight'],b=W[tag+'.bias'],r=new Float32Array(41*b.length);
  const k=A.length/b.length;
  if(k*41!==x.length)throw Error('Bad weight '+tag);
  for(let t=0;t<41;t++)for(let i=0;i<b.length;i++){
   let s=b[i],a=k*i,q=k*t;
   for(let j=0;j<k;j+=4){
    s+=A[a+j]*x[q+j]+A[a+j+1]*x[q+j+1]+A[a+j+2]*x[q+j+2]+A[a+j+3]*x[q+j+3]
   }
   r[t*b.length+i]=silu?s/(1+Math.exp(-s)):s;
  }
  return r
 };
 function normalize(x,tag,d=0){
  const mat=W[tag+'.weight'],bias=W[tag+'.bias'],y=new Float32Array(x.length);
  for(let t=0;t<41;t++){
   let m=0,s=0;
   for(let j=0;j<c;j++)m+=x[t*c+j]; m/=c;
   for(let j=0;j<c;j++)s+=(x[t*c+j]-m)**2;
   const r=1/Math.sqrt(s/c+1e-5);
   for(let j=0;j<c;j++){
    const sample=j<c/4?t-d:j<c/2?t+d:t;
    if(sample<0||sample>40)continue;
    y[sample*c+j]=(x[t*c+j]-m)*r*mat[j]+bias[j]
   }
  }
  // Padded temporal shifts replicate the closest normalized value.
  if(d>0){
   for(let t=0;t<d;t++)for(let j=c/4;j<c/2;j++)y[t*c+j]=y[d*c+j];
   for(let t=40;t>40-d;t--)for(let j=0;j<c/4;j++)y[t*c+j]=y[(40-d)*c+j]
  }
  return y
 }
 function predict(obs,keys,sec){
  const max=keys.length-1,C=W.scale,D=W.center;
  const channels=new Float32Array(176*41),glue=[];
  let j=0;
  for(let t=0;t<=40;t++){
   if(j<max-1&&t>=keys[j+1])j++;
   const l=obs[j],r=obs[j+1],a=keys[j],b=keys[j+1],f=(t-a)/(b-a),q=t/40,off=t*176;
   const dur=(b-a)/40,dl=(t-a)/40,dr=(b-t)/40;
   const base=[];
   for(let z=0;z<27;z++){
    const d=r[z]-l[z],mu=l[z]+d*f,v=d/C[z];
    base.push(mu);
    channels[off+z]=(mu-D[z])/(2*C[z]);
    channels[off+27+z]=(mu-obs[0][z])/C[z];
    channels[off+54+z]=v;
    channels[off+81+z]=v/(.55+dur*sec);
    channels[off+108+z]=(l[z]-D[z])/(2*C[z]);
    channels[off+135+z]=(obs[max][z]-obs[0][z])/C[z];
   }
   channels.set([f,1-f,4*f*(1-f),dl,dr,q,1-q,dur,dl*sec,dr*sec,Math.sin(f*3.14159),Math.cos(f*3.14159),Math.sin(q*3.14159),Math.cos(q*3.14159)],off+162);
   glue.push({a,b,f,base})
  }
  let y=lin(channels,'first');
  [1,2,4,8,12,6,3,1,1].forEach((d,i)=>{
   const name='blocks.'+i+'.',o=lin(lin(normalize(y,name+'n',d),name+'l',true),name+'r');
   for(let j=0;j<o.length;j++)y[j]+=.52*o[j]
  });
  y=lin(lin(normalize(y,'last.0'),'last.1',true),'last.3');
  const ac=new Float64Array(27);
  const raw=seq(41,t=>seq(27,z=>(ac[z]+=.09*y[54*t+z])+.19*y[54*t+27+z]));
  const corr=raw.map((v,t)=>t===0||t===40?v:v.map((x,z)=>.25*(raw[t-1][z]+2*x+raw[t+1][z])));
  return glue.map(({a,b,f,base},t)=>base.map((v,z)=>v+C[z]*(corr[t][z]-(1-f)*corr[a][z]-f*corr[b][z])))
 }
 return {predict}
}
return {load,create}
})();
if(typeof module!=='undefined'&&module.exports)module.exports=PhaseNetwork;

/* Sparse whole-body solver. Input: topology, sparse pose cards and optional shared model.
   No clip ID, motion title or trial-specific constants. All corrections vanish at the observations.
   Feet use the same dual support as the 6.2 controller. */
'use strict';
const Rebuild63=(()=>{
 const seq=(n,f)=>Array.from({length:n},(_,i)=>f(i)),cl=(x,a=0,b=1)=>Math.max(a,Math.min(b,x)),
 add=(a,b,s=1)=>a.map((v,i)=>v+s*b[i]),sub=(a,b)=>add(a,b,-1),mul=(a,s)=>a.map(v=>v*s),
 dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0),length=v=>Math.sqrt(dot(v,v)),unit=v=>mul(v,1/Math.max(1e-7,length(v))),
 mix=(a,b,s)=>add(a,sub(b,a),s),cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]],
 limit=(x,r)=>{const f=length(x)/Math.max(1e-7,r);return f<1e-6?x:mul(x,Math.tanh(f)/f)},
 spin=(v,x)=>{const a=length(v);if(a<1e-8)return x;const u=unit(v);return add(add(mul(x,Math.cos(a)),cross(u,x),Math.sin(a)),u,dot(u,x)*(1-Math.cos(a)))},
 swing=(a,b)=>{const x=unit(a),y=unit(b),n=cross(x,y);return mul(unit(n),Math.atan2(length(n),dot(x,y)))};
 function segment(grid,u){let k=0;while(k+2<grid.length&&u>=grid[k+1])k++;return k}
 // Shape-limited C1 Hermite controls. All frames share the same anatomical timeline.
 function hermite(times,y,stop=.10,limitSlope=true){
  const n=times.length;
  const h=seq(n-1,i=>times[i+1]-times[i]),sl=seq(n-1,i=>mul(sub(y[i+1],y[i]),1/h[i]));
  const tangent=seq(n,i=>{
   if(i===0||i===n-1)return mul(sl[i?i-1:0],stop);
   const a=sl[i-1],b=sl[i];
   return a.map((p,j)=>{
    const q=b[j],r=(h[i]*p+h[i-1]*q)/(h[i-1]+h[i]);
    if(!limitSlope)return r;
    const cap=2*Math.min(Math.abs(p),Math.abs(q));
    return p*q<=0?0:cl(r,-cap,cap)
   })
  });
  return t=>{
   const i=segment(times,t),f=cl((t-times[i])/h[i]),a=f*f*(3-2*f);
   return y[i].map((v,j)=>v+(y[i+1][j]-v)*a+h[i]*f*(1-f)*((1-f)*tangent[i][j]-f*tangent[i+1][j]))
  }
 }
 // Solve penalized second differences at the 41 times, with end speed regularization.
 // Eliminate fixed coordinates instead of approximating them with large weights.
 function fitter(m,x){
  const d=x.length,U=seq(d,i=>seq(d,j=>+(i===j)));
  const lambda=cl(.38*(3.4/m.duration)**2,.16,1.1);
  function term(start,v,s){v.forEach((a,i)=>v.forEach((b,j)=>U[start+i][start+j]+=a*b*s))}
  for(let i=0;i<d-2;i++){
   const a=1/(40*(x[i+1]-x[i])),b=1/(40*(x[i+2]-x[i+1]));
   term(i,[a,-(a+b),b],lambda)
  }
  term(0,[-1,1],1.15);term(d-2,[-1,1],1.15);
  const fixed=m.grid,active=seq(d,i=>i).filter(i=>!fixed.includes(i)),n=active.length;
  const L=seq(n,i=>new Float64Array(n));
  for(let i=0;i<n;i++)for(let j=0;j<=i;j++){
   let v=U[active[i]][active[j]];
   for(let k=0;k<j;k++)v-=L[i][k]*L[j][k];
   L[i][j]=i===j?Math.sqrt(v):v/L[j][j]
  }
  return y=>{
   const tmp=new Float64Array(n),out=y.map(a=>a.slice());
   for(let q=0;q<y[0].length;q++){
    for(let i=0;i<n;i++){
     const k=active[i];let v=y[k][q];
     for(const fix of fixed)v-=U[k][fix]*y[fix][q];
     for(let j=0;j<i;j++)v-=L[i][j]*tmp[j];
     tmp[i]=v/L[i][i]
    }
    for(let i=n-1;i>=0;i--){
     let v=tmp[i];
     for(let j=n-1;j>i;j--)v-=L[j][i]*out[active[j]][q];
     out[active[i]][q]=v/L[i][i]
    }
   }
   return out
  }
 }
 function schedule(m,model,strength=1){
  const {grid,times,obs,fields,basis}=m;
  const net=strength>0&&model?model.predict(obs,grid,m.duration):null;
  const toWorld=a=>a.reduce((s,v,j)=>add(s,basis[j],v),[0,0,0]);
  const x=seq(41,j=>{const k=segment(grid,j);return times[k]+(times[k+1]-times[k])*(j-grid[k])/(grid[k+1]-grid[k])});
  const solve=fitter(m,x),kept=Object.keys(fields).filter(u=>!u.startsWith('reach')&&!['bend7','bend33','guide7','guide33'].includes(u));
  const fieldsAt={};
  for(const k of kept){
   if(k.startsWith('dir')){
    // Interpolate on the sphere. Normalizing a long chord can cause a spurious burst of spin.
    const reference=unit(fields[k].reduce((v,a)=>add(v,a),[0,0,0]));
    const angular=hermite(times,fields[k].map(p=>swing(reference,p)),.13);
    fieldsAt[k]=t=>spin(angular(t),reference)
   }else fieldsAt[k]=hermite(times,fields[k],.13)
  }
  const obsAt=hermite(times,obs,.13);
  const drives=[],baseline=seq(41,t=>obsAt(x[t]));
  const desc=net||baseline;
  const idof=k=>Number(k.replace(/^\D+/,''));
  const classify=k=>{
   const j=idof(k);
   if(k==='pelvis'||j===1||j>=69)return 0;
   if(j>=2&&j<=3)return 1;
   if(j>=4&&j<=5)return 2;
   if(j>=6&&j<25)return 3;
   return 4
  };
  const group=[[24,12,15],[12,15,18],[21,18],[0,3],[6,9]];
  for(let t=0;t<41;t++){
   const key=grid.indexOf(t);
   if(key>=0){
    const row={};for(const field of kept)row[field]=fields[field][key].slice();
    drives.push(row);continue
   }
   const y=desc[t],i=segment(grid,t);
   const sl=(z,j)=>z.slice(j,j+3);
   const phase=group.map((indices,area)=>{
    const a=obs[i],b=obs[i+1],span=times[i+1]-times[i],l=(x[t]-times[i])/span;
    let num=0,den=0;
    for(const idx of indices)for(let j=idx;j<idx+3;j++){
     const w=(b[j]-a[j]);num+=w*(y[j]-a[j]);den+=w*w;
    }
    // A short spatial chord conveys very little phase information.
    let frac=cl((num+.005*l)/(den+.005),0,1);
    for(let it=0;it<9;it++){
      // Invert a monotone smoothstep: the rotations already receive their ease at the keys.
      const e=frac*frac*(3-2*frac),de=6*frac*(1-frac);
      frac=cl(frac+(cl((num+.005*l)/(den+.005))-e)/Math.max(de,.3))
    }
    const gain=net?strength*(area>=3?.84:.70)*den/(den+(area>=3?.033:.007)):0;
    return x[t]+gain*(frac-l)*span
   });
   const out={};
   for(const k of kept)out[k]=fieldsAt[k](phase[classify(k)]);
   if(net){
    const world=(p,j)=>toWorld(sl(p,j));
    // A deviation orthogonal to the chord survives, e.g., elbow-out paths, torso drift.
    for(const [arm,k,a] of [[7,0,3],[33,6,4]]){
     const e=world(y,k+3),w=world(y,k);
     const raw=[e,sub(w,e)];
     for(let j=0;j<2;j++){
      const n='dir'+(arm+j),v=unit(out[n]);
      const r=raw[j],q=length(r);
      // Blend as a geodesic correction, never rescale bones.
      const confidence=cl((q-.09)/.25);
      const z=limit(swing(v,r),1.12);
      const influence=strength*confidence*(.90-.10*j);
      out[n]=spin(mul(z,influence),v)
     }
    }
    // Common torso swing and twist inferred from both shoulder vectors in the anatomical frame.
    const ref=obsAt(phase[1]),up=v=>unit(add(world(v,12),world(v,15))),right=v=>unit(sub(world(v,15),world(v,12)));
    const A=up(ref),B=up(y),zw=swing(A,B);
    const rot=limit(add(zw,B,dot(B,cross(spin(zw,right(ref)),right(y)))),.19);
    const head=limit(swing(world(obsAt(phase[2]),21),world(y,21)),.32);
    const root=limit(sub(world(y,24),world(obsAt(phase[0]),24)),.083);
    out.pelvis=add(out.pelvis,root,.81*strength*m.arm);
    for(let j=1;j<=5;j++)out['o'+j]=add(out['o'+j],j<4?rot:head,strength*[0,.16,.48,.78,.57,.80][j]);
    for(const j of [6,32])out['shoulder'+j]=spin(mul(rot,strength*.76),out['shoulder'+j]);
   }
   drives.push(out)
  }
  let offset=0;const indexed=[];
  for(const k of kept){let size=fields[k][0].length;indexed.push([k,offset,size]);offset+=size}
  const signals=drives.map(d=>kept.flatMap(k=>d[k]));
  const fitted=solve(signals);
  const curve=hermite(x,fitted,.20,false);
  return function(t){
   const data=curve(cl(t/m.duration)),output={};
   for(const [k,i,n]of indexed)output[k]=data.slice(i,i+n);
   return k=>output[k]
  }
 }
 function create(architecture,card,model,strength=1){
  const controls=schedule(card,model,strength);
  return (typeof module!=='undefined' && module.exports ? require('./dense.js') : Motion62).create(architecture,{...card,sparse:true,controls})
 }
 return {create,schedule,hermite}
})();
if(typeof module!=='undefined'&&module.exports)module.exports=Rebuild63;

if(typeof module!=='undefined' && module.exports) module.exports={PhaseNetwork,Rebuild63};
