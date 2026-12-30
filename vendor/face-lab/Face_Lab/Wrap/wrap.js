/* Retarget the connected quad head in model space. Output uses the base's metre coordinates. */
function HeadWrap(T,lab,bodyBinding){
 const {min,max,abs,hypot,asin,sin,cos,PI}=Math
 const clamp=(x,a,b)=>max(a,min(x,b)),mix=(x,y,t)=>x+(y-x)*t,lerp=(a,b,t)=>a.map((x,i)=>mix(x,b[i],t))
 const seq=(n,f)=>Array.from({length:n},(_,i)=>f(i)),avg=A=>seq(3,d=>A.reduce((a,b)=>a+b[d],0)/A.length)
 const delta=(a,b)=>a.map((x,i)=>x-b[i]),plus=(a,b)=>a.map((x,i)=>x+b[i])
 const dist=(a,b)=>hypot(...delta(a,b))
 const K=(...a)=>T.keys[a.join(',')],mirror=([x,y,z])=>[-x,y,z]
 const rings=T.paths.filter(([k])=>k==='jaw').map(x=>x[1]),neck=T.paths.find(x=>x[0]==='neck')[1]
 const adj=T.ref.map(()=>new Set)
 T.faces.forEach(f=>f.forEach((i,k)=>{let j=f[(k+1)%4];adj[i].add(j);adj[j].add(i)}))
 const near=adj.map(s=>[...s])
 function sample(line,t){
  let sum=0,l=[0]
  for(let i=1;i<line.length;i++)l.push(sum+=dist(line[i],line[i-1]))
  let x=sum*t,j=1;while(j<line.length-1&&l[j]<x)j++
  return lerp(line[j-1],line[j],(x-l[j-1])/max(1e-10,l[j]-l[j-1]))
 }
 // Use the same number of stations on every collar ring.
 function shapeNeck(v,map,adj){
  const steps=adj?2:1,n=12*steps
  const mid=(a,b)=>[...adj[a]].find(i=>adj[b].has(i))
  const ring=tag=>{
   const ids=seq(12,j=>map[j<=6?K(tag,j):T.pair[K(tag,12-j)]])
   return !adj?ids:ids.flatMap((i,j)=>[i,mid(i,ids[(j+1)%12])])
  }
  const Y=ring('y'),X=ring('x'),V=ring('v')
  const seam=ring('neck'),base=seam.map(i=>v[i]),top=V.map(i=>v[i])
  const join=(a,b)=>a.map((i,j)=>mid(i,b[j]))
  const rows=adj?[join(seam,Y),Y,join(Y,X),X,join(X,V)]:[Y,X]
  function section(points,u){
   const m=points.length,j=Math.floor(u),t=u-j
   const [a,b,c,d]=seq(4,k=>points[(j+k-1+m)%m])
   return b.map((x,k)=>{
    const l=(c[k]-a[k])*.5,r=(d[k]-x)*.5
    return x+t*(l+t*(3*(c[k]-x)-2*l-r+t*(2*(x-c[k])+l+r)))
   })
  }
  function surface(u,t){
   const a=section(base,u*steps),b=section(top,u*steps),angle=u*PI/6
   const c=cos(angle),s=sin(angle)
   const p=lerp(a,b,t),bend=4*t*(1-t)
   const waist=(.024+.006*c+.004*s*s)*bend
   p[0]-=s*waist
   p[2]-=c*waist
   return p
  }
  const anchors=[]
  function place(i,u,t){
   v[i]=surface(u,t)
   anchors.push([i,u,t])
  }
  for(let j=0;j<n;j++){
   const u=j/steps
   rows.forEach((row,k)=>place(row[j],u,adj?[.22,.44,.58,.72,.86][k]:.44+.56*k/rows.length))
  }
  seam.forEach((i,j)=>anchors.push([i,j/steps,0]))
  // Distribute the turn under the chin and into the nape over several
  // rows. At the side pole follow the nape branch, away from the jaw.
  if(adj){
   for(let j=0;j<n;j++){
    const k=min(j,n-j)
    const line=[...rows.slice(1).map(row=>row[j]),V[j]]
    for(let step=0;step<3;step++){
     const a=line.at(-2),b=line.at(-1)
     const next=k===6&&step===0?mid(b,map[j===6?K('g',4,4):T.pair[K('g',4,4)]]):
      [...adj[b]].find(i=>i!==a&&![...adj[i]].some(l=>l!==b&&adj[a].has(l)))
     if(next==null)break
     line.push(next)
    }
    const strength=k<6?max(.64,clamp((6-k)/3,0,1)):.58
    for(let pass=0;pass<5;pass++){
     const pts=line.map(i=>v[i])
     for(let m=1;m+1<line.length;m++){
      const a=pts[m-1],p=pts[m],b=pts[m+1],l=dist(a,p),r=dist(b,p)
      const w=[0,.09,.32,.6,.78,.50,.18][m]*strength
      v[line[m]]=lerp(p,lerp(a,b,mix(l/(l+r),.5,.16)),w)
     }
    }
   }
  }
  if(adj)return
  // Use surface derivatives on the sparse control cage.
  return norm=>{
   for(const [i,u,t] of anchors){
    const [a,b,c]=delta(surface(u+.001,t),surface(u-.001,t))
    const [x,y,z]=delta(surface(u,t+.001),surface(u,t-.001))
    const q=[b*z-c*y,c*x-a*z,a*y-b*x],len=hypot(...q)
    if(len>1e-15&&t<.7)norm.set(q.map(d=>d/len),3*i)
   }
  }
 }

 function fitLow(m){
  if(!m.objs[0].ears)m=lab.build({...m.p,ears:1},m.palette)
  const {p,a,rims,oralEdge}=m,g=m.objs[0],h=p.height
  const scale=.0825*clamp((2.49/(p.maskTop+h))**.7,.90,1.09),offset=[0,1.541+h*scale,.075]
  const world=q=>q.map((x,i)=>x*scale+offset[i]),local=q=>q.map((x,i)=>(x-offset[i])/scale)
  const V=T.ref.map(local),ref=V.map(q=>q.slice()),pin=new Set()
  const put=(i,q)=>{if(i==null||!q?.every(Number.isFinite))throw Error('Bad head landmark '+i);V[i]=q;V[T.pair[i]]=mirror(q);pin.add(i);pin.add(T.pair[i])}
  neck.forEach(i=>pin.add(i))
  const at=(...k)=>V[K(...k)],set=(q,...k)=>put(K(...k),q)
  function yt(y){if(y<0)return y/h;let t=y;for(let i=0;i<5;i++)t+=y-a.xyz(0,t)[1];return t}
  const w=y=>a.xyz(1,yt(y))[0],surf=(u,y)=>a.xyz(clamp(u,0,1),yt(y))
  const on=(x,y)=>surf(x/max(.00001,w(y)),y)
  const chart=q=>[asin(clamp(q[0]/max(.0001,w(q[1])),0,1)),q[1]]
  function along(A,B,t){let [r,y]=lerp(chart(A),chart(B),t);return surf(sin(r),y)}
  const rim=rims[1],top=rim.slice(0,43).reverse(),bottom=[...rim.slice(42),rim[0]]
  const E=seq(18,j=>{let k=(j+2)%18;return sample(k<=9?top:bottom,(k<=9?k:18-k)/9)})
  const L=p.eyeX-p.eyeW/2,R=p.eyeX+p.eyeW/2
  const high=max(...rim.map(q=>q[1])),low=min(...rim.map(q=>q[1]))
  const ix=max(.055,L*.54),ox=min(.979,R+.103),up=high+.145,down=max(low-.136,-.415*h)
  const box=[[ix+.036,up-.031],...seq(4,j=>[mix(ix,ox,.2*(j+1)),up-.025*((j-1.5)/1.5)**2]),[ox-.05,up-.074],
   [ox-.01,mix(up,down,.30)],[ox,(up+down)/2],[ox-.012,mix(up,down,.72)],[ox-.055,down+.066],
   ...seq(4,j=>[mix(ox,ix,.2*(j+1)),down+.027*((j-1.5)/1.5)**2]),[ix+.036,down+.062],
   [ix,mix(up,down,.722)],[ix-.012,(up+down)/2],[ix,mix(up,down,.278)]]
  const eyeFrame=seq(18,j=>j<=5?[2,j+2]:j<=9?[j-3,7]:j<=14?[6,16-j]:[20-j,2])
  E.forEach((q,j)=>{
   const [x,y]=box[j],b=on(min(x,w(y)*.958),y)
   set(b,...eyeFrame[j]);set(q,'eye',0,j)
   set([q[0],q[1],q[2]-.017],'eye',-1,j)
   for(let k=1;k<=2;k++)set(along(q,b,k===1?.225:.56),'eye',k,j)
  })
  const nose=a.anchors.nose[1],upper=oralEdge[38],lower=oralEdge[92],gap=upper[1]-lower[1]
  const topY=upper[1]+min(.17,(nose-upper[1])*.47),bottomY=lower[1]-.43*(lower[1]+h)
  const wide=min(.485,p.mouth/2+.21),center=(upper[1]+lower[1])/2
  for(let j=0;j<=10;j++){
   const end=j===5,hi=j<5,t=min(j,10-j)/5
   const line=seq(28,d=>oralEdge[(hi?38-d:92+d)%108])
   let q=sample(line,t)
   if(!end&&gap<.001)q=[q[0],q[1]+(hi?1:-1)*.00012,q[2]]
   const X=wide*[0,.165,.36,.608,.855,1][min(j,10-j)]
   const y=end?center:mix(hi?topY:bottomY,center,t*t*.52)
   const b=on(min(X,w(y)*.8),y)
   set(b,...(end?[10,4]:[hi?9:11,min(j,10-j)]))
   set(q,'mouth',0,j)
   for(let k=1;k<=3;k++){
    const f=(end?[0,.095,.31,.63]:[0,.105,.285,.592])[k]
    let r=lerp(q,b,f)
    if(k===1&&!end&&gap<.01){r[0]=mix(q[0],b[0],.029);r[1]=q[1]+(hi?1:-1)*min(.018,.085*(topY-bottomY))*(1-.28*t)}
    if(end&&gap<.01)r[1]=q[1]+(q[1]-line[23][1])*.6*(4-k)/3
    set(on(r[0],r[1]),'mouth',k,j)
   }
   for(let k=1;k<=3;k++){
    const c=sin(t*PI/2),v=(end?0:hi?1:-1)*cos(t*PI/2)
    const r=[max(.19,wide*.72)*c,center+(.091+.48*gap)*v,upper[2]-.32+.034*c*c]
    let point=lerp(q,r,[0,.088,.38,1][k])
    set(point,'mouth',-k,j)
   }
  }
  // Continue the contact tangent through the commissure, without welding the lips.
  const lip=(k,j)=>at('mouth',k,j)
  let q=lip(0,5),prev=avg([lip(0,4),lip(0,6)])
  if(gap<.01){
   set(lerp(q,prev,-.41),'mouth',1,5)
   for(let i of [4,6]){
    let r=lerp(lip(1,i),lip(3,i),.36)
    r[1]+=i===4?.006:-.006
    set(on(r[0],r[1]),'mouth',2,i)
   }
  }
  // Separate stations through the bridge, the tip and its return.
  const ny=[0,0,up-.035,mix(up,0,.54),0,nose*.45,nose*.785,nose,mix(nose,topY,.46)]
  for(let r=2;r<=8;r++){
   set(on(0,ny[r]),r,0)
   if(r<=6){const b=at(r,2);set(on(r===6?.052:b[0]*.48,mix(ny[r],b[1],r===6?.19:.43)),r,1)}
   else for(let j=1;j<=4;j++){
    const q=lerp(at(6,j),at(9,j),r===7?.333:.667)
    if(j===1)q[0]=r===7?.039:.048
    if(j<=2)q[1]=mix(ny[r],q[1],j===1?.13:.53)
    set(on(q[0],q[1]),r,j)
   }
  }
  // Ear perimeter starts at the front upper attachment. Preserve a single shared root.
  const ear=g.ears[1],root=T.paths.find(r=>r[0]==='root')[1]
  const layer=(k,j)=>g.v[k===0?ear.root[j]:ear.edge[j]+36*(k-6)]
  for(let i=0;i<12;i++){
   let j=[3,6,10,13,16,19,22,25,28,31,34,1][i]
   put(root[i],layer(0,(5+i*3)%36))
   for(let k=0;k<4;k++)set(k===0?lerp(layer(0,(5+i*3)%36),layer(4,j),.72):layer([3,6,9,13][k],j),'ear',k,i)
  }
  for(let i=1;i<=3;i++)set(lerp(at('ear',3,8+i),at('ear',3,6-i),.5),'ear','in',i)

  const jawY=at('side',5,9)[1],brow=at('side',1,9)[1]
  const crest=p.maskTop*.955
  const lat=[1,.98,.919,.803,.648,.451].map(v=>v*crest)
  for(let i=0;i<6;i++)set(surf([0,.255,.489,.708,.872,.951][i],lat[i]),'mask',7,['m0','m1',0,1,2,3][i])
  for(let i=0;i<5;i++){
   const p=at('side',1+i,9),y=p[1]+[.105,.075,.059,.04,.008][i],r=surf(1,y),z=max(p[2]+.107,r[2]+.045)
   let lo=.82,hi=1
   for(let j=0;j<14;j++){let mid=(lo+hi)*.5;if(surf(mid,y)[2]>z)lo=mid;else hi=mid}
   set(surf((lo+hi)/2,y),'mask',7,4+i)
  }
  // Two rails either side of the jaw crest, from chin to the lobe.
  for(let j=0;j<=7;j++){
   const t=j/7,y=-h+(h+jawY)*(.003+.786*t**1.48)
   const u=[0,.69,.77,.827,.898,.95,.982,.997][j]
   const q=surf(u,y)
   set(q,12,j)
   const z=-[.056,.077,.091,.107,.119,.127,.105,.073][j]
   let r=[q[0]*(1-.025*t),q[1]-.018-.02*t,q[2]+z]
   if(j===0)r=[0,-h,a.xyz(0,-1)[2]-.048]
   set(r,13,j)
  }
  // Fair the complete outer loop across the forehead-to-temple and lobe-to-jaw joins.
  // Use chord lengths so the sparse scalp does not pull the dense cheek upwards.
  for(let it=0;it<5;it++){
   const arc=rings.at(-1).slice(0,19).map(i=>V[i])
   for(let j=1;j<18;j++){
    const A=arc[j-1],P=arc[j],B=arc[j+1]
    const target=lerp(A,B,mix(dist(A,P)/max(.00001,dist(A,P)+dist(P,B)),.5,.44))
    const Q=lerp(P,target,j<4?.09:j<=11?.38:.135)
    if(j<11){
      const y=Q[1],z=Q[2]
      let lo=0,hi=1
      for(let k=0;k<17;k++){let x=(lo+hi)/2;if(surf(x,y)[2]>z)lo=x;else hi=x}
      const q=surf((lo+hi)/2,y)
      if(j>8)q[2]=min(z,q[2])
      put(rings.at(-1)[j],q)
    }else put(rings.at(-1)[j],Q)
   }
  }
  for(let i=0;i<14;i++){
   let l=['m0','m1',...seq(12,k=>k)][i]
   let [r,c]=i<8?[2,i]:i<12?[i-5,7]:[6,16-l]
   const A=at(r,c),B=i<11?at('mask',7,l):at(12,c),n=i<11?7:6
   for(let j=1;j<n;j++){
    let t=j/n
    let b=along(A,B,t**(1+max(0,1-i/9)*.49))
    if(i<11)set(b,'mask',j,l);else set(b,j+6,c)
   }
  }
  // Relax in an unrolled chart. Lock the rim, face border, jaw crest and silhouette.
  const UV=V.map(([x,y])=>[Math.sign(x)*asin(min(1,abs(x)/max(.001,w(clamp(y,-h+.0001,1.64))))),y])
  const anchors=UV.map(x=>x.slice()),move=[]
  for(const [name,i] of Object.entries(T.keys)){
    const [tag,row,col]=name.split(',')
    let a=0
    if(tag==='mask'&&+row<7)a=.962
    if(tag==='eye'&&+row>0)a=.79
    if(+tag>=2&&+tag<=6&&+row>=2)a=.876
    if(+tag>=7&&+tag<=11&&+row>=5)a=.948
    if(+tag>=7&&+tag<=8&&+row>=3)a=.60
    if(a)move.push([i,a])
  }
  for(let n=0;n<32;n++){
   const next=move.map(([i,f])=>{
    const xy=near[i].map(j=>UV[j]),mean=[0,1].map(d=>xy.reduce((a,q)=>a+q[d],0)/xy.length)
    return lerp(anchors[i],mean,f)
   })
   move.forEach(([i],k)=>{UV[i]=next[k];UV[T.pair[i]]=[-UV[i][0],UV[i][1]]})
  }
  const mobile=new Set(move.map(x=>x[0]))
  const patches=T.faces.filter((f,j)=>j<449&&j!==216&&['eye','face','nose'].includes(T.regions[j])&&f.some(i=>mobile.has(i))&&f.every(i=>UV[i][0]>=0))
  // Signed corner areas prevent the spokes crossing at the temple.
  for(let iter=0;iter<54;iter++){
   let err=0
   for(let f of patches)for(let k=0;k<4;k++){
    const i=f[k],j=f[(k+1)%4],l=f[(k+3)%4]
    const A=UV[i],B=UV[j],C=UV[l],x=B[0]-A[0],y=B[1]-A[1],u=C[0]-A[0],v=C[1]-A[1]
    const len=hypot(x,y)*hypot(u,v),d=max(.00145,.31*len)-x*v+y*u
    if(d<=0)continue
    const w=mobile.has(i)?1:0,s=mobile.has(j)?1:0,t=mobile.has(l)?1:0
    let a=w*((y-v)**2+(u-x)**2)+s*(u*u+v*v)+t*(x*x+y*y)
    if(!a)continue
    let r=min(.012/Math.sqrt(a),.65*d/a)
    A[0]+=r*w*(y-v);A[1]+=r*w*(u-x);B[0]+=r*s*v;B[1]-=r*s*u;C[0]-=r*t*y;C[1]+=r*t*x
    err=max(err,d)
   }
   if(err<.000001)break
  }
  for(let [i] of move)put(i,surf(sin(UV[i][0]),UV[i][1]))
  // Redistribute cheek vertices along each facial arc in physical space.
  for(let r=7;r<=11;r++){
   const L=at(r,4),R=at(r,7)
   for(let i=1;i<=2;i++){
    const q=lerp(at(r,4+i),lerp(L,R,i===1?.43:.78),.68)
    set(on(q[0],q[1]),r,4+i)
   }
  }
  // Fit a frame to the finished face. Transfer the base vault in that frame,
  // keeping the original distance from the ear plane to the occiput.
  const free=seq(V.length,i=>i).filter(i=>!pin.has(i))
  const base=(...key)=>ref[K(...key)]
  const seam=at('mask',7,'m0'),seam0=base('mask',7,'m0')
  const eye=at(4,0),eye0=base(4,0),earNow=at('side',3,9),ear0=base('side',3,9)
  const sx=clamp(.7*at('mask',7,3)[0]/base('mask',7,3)[0]+.3*earNow[0]/ear0[0],.83,1.17)
  const sy=clamp((seam[1]-eye[1])/(seam0[1]-eye0[1]),.8,1.16)
  const sz=clamp(.48*sx+.32*sy+.2*(eye[2]-earNow[2])/(eye0[2]-ear0[2]),.84,1.15)
  const smooth=t=>{t=clamp(t,0,1);return t*t*(3-2*t)}
  const socket=avg(neck.map(i=>ref[i]))
  const chin=at(12,0),chin0=base(12,0)
  const headShift=earNow[2]-ear0[2]
  const backShift=mix(eye[2]-eye0[2],headShift,.32)
  const throatShift=clamp(.26*headShift+.22*(chin[2]-chin0[2]),-.09,.09)
  const rest=ref.map(([x,y,z])=>{
   const height=smooth((y-socket[1])/(eye0[1]-socket[1]))
   const crown=smooth((y-eye0[1])/(seam0[1]-eye0[1]))
   const throat=smooth((y-socket[1])/(base('v',3)[1]-socket[1]))
   const lift=mix(earNow[1]-ear0[1],eye[1]-eye0[1],.52)
   const Y=mix(y+lift*height,eye[1]+(y-eye0[1])*mix(sy,1,.26),crown)
   const Z=mix(z+throatShift*throat,z*mix(sz,1,.38)+mix(backShift,headShift,smooth((z-ear0[2]+1.05)/1.05)),height)
   return [x*mix(1,sx,height),Y,Z]
  })
  // The first three courses above the body follow the original neck section.
  const collars=new Set()
  for(const [k,t] of [['y',.15],['x',.63],['v',1]])for(let j=0;j<=6;j++){
   const i=K(k,j)
   for(const id of [i,T.pair[i]]){
    const [x,y,z]=ref[id]
    rest[id]=[x*mix(1,sx,.24*t),y+t*(chin[1]-chin0[1])*.24,z+throatShift*t]
    collars.add(id)
   }
  }
  // Blend the upper cut of the face into the aligned base before subdivision.
  // The cut in a reference mask is not a hard edge of the skull.
  for(const i of rings.at(-1)){
   const w=smooth((V[i][1]-.38*seam[1])/(.54*seam[1]))
   const q=rest[i].slice()
   q[2]+=eye[2]-eye0[2]-headShift
   V[i]=lerp(V[i],q,.54*w)
  }
  // Diffuse only residual mismatch from the fitted rim. Absolute averaging
  // of the coarse mesh would shrink both the crown and the neck.
  const residual=V.map((q,i)=>pin.has(i)?delta(q,rest[i]):[0,0,0])
  for(let n=0;n<24;n++){
   const next=free.map(i=>avg(near[i].map(j=>residual[j])).map(x=>x*(collars.has(i)?.12:.76)))
   free.forEach((i,j)=>residual[i]=next[j])
  }
  for(const i of free)V[i]=plus(rest[i],residual[i])
  // Reparameterize the chin-to-throat strips after chin depth has changed.
  // The original first throat row can otherwise sit in front of the fitted jaw.
  for(let j=0;j<4;j++){
   const u=[0,.20,.46,.76,1],start=at(13,j),end=at('v',j)
   const weight=[1,1,.67,.25][j]
   for(let k=1;k<=3;k++){
    const i=K('g',k,j),p=V[i],q=lerp(start,end,u[k])
    q[0]=mix(p[0],q[0],.36)
    q[1]=mix(p[1],q[1],.84)
    V[i]=lerp(p,q,weight)
    V[T.pair[i]]=mirror(V[i])
   }
  }
  if(p.blink>.6){
   for(let j of [7,16]){
    const q=at('eye',0,j),b=avg([at('eye',0,j-1),at('eye',0,j+1)])
    const t=clamp((p.blink-.6)/.25,0,1)
    set(lerp(at('eye',1,j),lerp(q,b,-.52),t),'eye',1,j)
   }
  }
  const cross=([a,b,c],[d,e,f])=>[b*f-c*e,c*d-a*f,a*e-b*d],dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2]
  const mobility=V.map(()=>1)
  for(let [name,i] of Object.entries(T.keys)){
   const locked=/^(neck,|eye,0,|eye,-1,|mouth,0,|mouth,1,5$|7,0$|ear,1,)/.test(name)
   mobility[i]=mobility[T.pair[i]]=locked?0:/^(mask,7|12,|13,)/.test(name)?.25:1
  }
  // Limit local skew in the tangent plane of each quad.
  const adjust=(i,d,t)=>{
   if(!t)return
   for(let k=0;k<3;k++)if(k||T.pair[i]!==i)V[i][k]+=d[k]*t
   if(i!==T.pair[i])V[T.pair[i]]=mirror(V[i])
  }
  for(let it=0;it<26;it++){
   let count=0
   for(let n=0;n<T.faces.length/2;n++){
    const f=T.faces[n]
    const N=cross(delta(V[f[2]],V[f[0]]),delta(V[f[3]],V[f[1]])),len=hypot(...N)
    if(len<1e-12)continue
    const normal=N.map(x=>x/len)
    for(let k=0;k<4;k++){
     const i=f[k],j=f[(k+1)%4],l=f[(k+3)%4]
     const u=delta(V[j],V[i]),v=delta(V[l],V[i])
     const area=dot(cross(u,v),normal),a=dot(u,u),b=dot(v,v)
     const goal=max(.275*Math.sqrt(a*b),max(a,b)*.085)
     if(area>=goal||T.regions[n]==='lid')continue
     const J=cross(v,normal),L=cross(normal,u),I=plus(J,L).map(x=>-x)
     const denom=mobility[i]*dot(I,I)+mobility[j]*dot(J,J)+mobility[l]*dot(L,L)
     if(denom<1e-12)continue
     const s=min(.003/Math.sqrt(denom),.71*(goal-area)/denom)
     adjust(i,I,mobility[i]*s);adjust(j,J,mobility[j]*s);adjust(l,L,mobility[l]*s)
     if((goal-area)>.000001)count++
    }
   }
   if(!count)break
  }
  if(p.blink>.78)for(let j of [7,16]){
    const q=at('eye',0,j),b=avg([at('eye',0,j-1),at('eye',0,j+1)])
    set(lerp(q,b,-.42),'eye',1,j)
  }
  // Carry asymmetric traced lip samples to the other half without moving the chin.
  if(p.lipTrace){
   for(let j=0;j<=10;j++){
    let hi=j<5,t=min(j,10-j)/5
    const line=seq(28,d=>oralEdge[hi?38+d:92-d])
    const target=sample(line,t),diff=delta(target,mirror(at('mouth',0,j)))
    if(gap<.001&&j!==5)diff[1]+=(hi?1:-1)*.00012
    for(let k=-2;k<=3;k++){
     const i=T.pair[K('mouth',k,j)],e=[.62,.912,1,.905,.61,.3][k+2]
     V[i]=plus(V[i],diff.map(x=>x*e))
    }
   }
  }
  // The lid wall and opening are structural. Omit the extra crease ring.
  // Estimate available rows in units of the opening's mean edge length.
  const id=seq(V.length,i=>i),alias=id.slice()
  const collapse=(i,j)=>{alias[i]=j;alias[T.pair[i]]=T.pair[j]}
  for(let j=0;j<18;j++)collapse(K('eye',1,j),K('eye',0,j))
  const pitch=E.reduce((s,q,j)=>s+dist(q,E[(j+1)%18]),0)/18
  const clearance=min(...rings.at(-1).map(i=>dist(V[i],E[7])))/pitch
  const reduce=clearance<7.25
  // Terminate a pair of rails above and below the temple using all-quad transitions.
  if(reduce)for(let c=4;c<=8;c++){
   for(let r of [2,4])collapse(K('mask',r,c),K('mask',3,c))
  }
  const triCenters=new Set([3,9].map(c=>c===9?K(9,7):K('mask',3,c)).flatMap(i=>[i,T.pair[i]]))
  const faces=[],regions=[],pending=new Map()
  for(let n=0;n<T.faces.length;n++){
   let f=[...new Set(T.faces[n].map(i=>alias[i]))]
   if(f.length<3)continue
   if(f.length===3){
    const center=f.find(i=>triCenters.has(i))
    if(center==null)throw Error('Unexpected transition')
    if(!pending.has(center)){pending.set(center,f);continue}
    const other=pending.get(center);pending.delete(center)
    const a=f.find(i=>!other.includes(i)),b=other.find(i=>!f.includes(i)),j=f.indexOf(a)
    f=[a,f[(j+1)%3],b,f[(j+2)%3]]
   }
   faces.push(f);regions.push(T.regions[n])
  }
  if(pending.size)throw Error('Open transition')
  // Relax only the interior of the mask on its unrolled surface.
  const movable=new Set(move.map(x=>x[0]).filter(i=>alias[i]===i&&T.pair[i]!==i))
  if(p.blink>.6)for(let j=0;j<18;j++){
   movable.delete(K('eye',2,j));movable.delete(K(...eyeFrame[j]))
  }
  const quads=faces.filter((f,n)=>n<faces.length/2&&['face','eye','nose'].includes(regions[n])&&!f.includes(K(13,7))&&f.some(i=>movable.has(i))&&f.every(i=>V[i][0]>=-1e-6))
  // Project along an oblique tangent so a step around the temple also measures depth.
  const arc=([x,y,z])=>.75*(x-z)
  function surfaceAt([s,y]){
   const t=yt(y)
   let lo=0,hi=1
   for(let j=0;j<17;j++){
    const u=(lo+hi)*.5
    if(arc(a.xyz(u,t))<s)lo=u;else hi=u
   }
   return a.xyz((lo+hi)*.5,t)
  }
  const initial=V.map(q=>[arc(q),q[1]])
  const variables=[...movable].map(i=>[i,initial[i]])
  const active=faces.filter((f,n)=>n<faces.length/2&&f.some(i=>movable.has(i)))
  function quality(){
   let score=1
   for(const f of active){
    const N=cross(delta(V[f[2]],V[f[0]]),delta(V[f[3]],V[f[1]]))
    for(let k=0;k<4;k++){
     const q=V[f[k]],u=delta(V[f[(k+1)%4]],q),v=delta(V[f[(k+3)%4]],q)
     score=min(score,dot(cross(u,v),N)/max(1e-15,hypot(...N)*hypot(...u)*hypot(...v)))
    }
   }
   return score
  }
  function distribute(soft){
   const pts=initial.map(q=>q.slice())
   // A sharp canthus needs clearance along its outward bisector.
   const spokes=[]
   for(let j=0;j<18;j++){
    const A=pts[K('eye',0,(j+17)%18)],P=pts[K('eye',0,j)],B=pts[K('eye',0,(j+1)%18)]
    const dx=A[1]-B[1],dy=B[0]-A[0],len=hypot(dx,dy)||1
    const step=soft?min(.049,pitch*.55):min(.060,pitch*.72)
    for(let [i,gap] of [[K('eye',2,j),step],[K(...eyeFrame[j]),step*1.88]]){
     if(movable.has(i))spokes.push([i,P[0]+gap*dx/len,P[1]+gap*dy/len,j===7?(soft?20:52):!soft&&j>=5&&j<=9?14:3])
    }
   }
   for(let [i,x,y] of spokes)pts[i]=lerp(pts[i],[x,y],.68)
   // Minimize spring stretch with a signed area barrier on every quad corner.
   const grad=pts.map(()=>[0,0,0])
   for(let iter=0;iter<170;iter++){
    for(const [i,start] of variables){
     const g=grad[i]
     g[0]=.30*(pts[i][0]-start[0]);g[1]=.30*(pts[i][1]-start[1]);g[2]=1
    }
    for(let [i,x,y,k] of spokes){
     const g=grad[i]
     g[0]+=k*(pts[i][0]-x);g[1]+=k*(pts[i][1]-y);g[2]+=k
    }
    for(const f of quads)for(let k=0;k<4;k++){
     const i=f[k],j=f[(k+1)%4],l=f[(k+3)%4]
     const A=pts[i],B=pts[j],C=pts[l],x=B[0]-A[0],y=B[1]-A[1],u=C[0]-A[0],v=C[1]-A[1]
     const a=x*x+y*y,b=u*u+v*v,d=max(.00025,x*v-y*u)
     const pressure=(.005+.30*(a+b))/d
     const X=x-pressure*v,Y=y+pressure*u,U=u+pressure*y,W=v-pressure*x
     const I=grad[i],J=grad[j],L=grad[l]
     I[0]-=X+U;I[1]-=Y+W;J[0]+=X;J[1]+=Y;L[0]+=U;L[1]+=W
     I[2]+=2+pressure*(a+b)/d;J[2]+=1+pressure*b/d;L[2]+=1+pressure*a/d
    }
    for(const [i] of variables){
     const [x,y,m]=grad[i],t=min(.007/(hypot(x,y)+1e-10),1.05/m)
     pts[i][0]-=x*t;pts[i][1]-=y*t
    }
   }
   for(let [i] of variables)put(i,surfaceAt(pts[i]))
   if(p.blink>.78)for(let j of [7,16]){
    const q=at('eye',0,j),b=avg([at('eye',0,j-1),at('eye',0,j+1)])
    set(lerp(q,b,-.5),'eye',2,j)
   }
  }
  distribute(false)
  // Retest on the actual surface, including the transition into the cheek.
  const score=quality()
  if(score<.115){
   const first=V.slice()
   distribute(true)
   if(quality()<score)for(const [i] of variables)put(i,first[i])
  }
  const source=id.filter(i=>alias[i]===i),map=id.map(()=>-1)
  source.forEach((i,k)=>map[i]=k)
  const paths=T.paths.filter(([tag,line])=>(tag!=='eye'||map[line[0]]>=0)&&(!reduce||line!==rings[2])).map(([tag,line])=>[tag,line.map(i=>map[alias[i]])])
  // The collar sweep is a finish on each resolution. Keep the original
  // control points for subdivision so the taper is not applied twice.
  const cage=source.map(i=>V[i]),v=cage.slice()
  const neckNormals=shapeNeck(v,map)
  const positions=v.map(world)
  neck.forEach(i=>positions[i]=T.ref[i].slice())
  return {v,cage,positions,neckNormals,f:faces.map(f=>f.map(i=>map[i])),map,paths,source,regions,info:{clearance,reduce},neck,scale,offset,world,free:free.map(i=>map[i]),model:m}
 }
 // Subdivide the welded cage once. Compute each face, edge and vertex
 // stencil across the shared neck before separating the editable head.
 function subdivide(low,binding=bodyBinding){
  if(!binding&&typeof module!=='undefined')binding=require('./binding.json')
  const full=connect(low,binding),V=full.v.slice(),F=full.f
  low.cage?.forEach((p,i)=>{V[full.headIndex[i]]=p})
  const edges=new Map(),incident=V.map(()=>[]),neighbors=V.map(()=>[])
  const key=(i,j)=>min(i,j)*V.length+max(i,j)
  const edge=(i,j)=>edges.get(key(i,j))
  const centers=F.map(f=>avg(f.map(i=>V[i])))
  F.forEach((face,n)=>face.forEach((i,k)=>{
   const j=face[(k+1)%4]
   incident[i].push(n)
   if(!edge(i,j)){
    edges.set(key(i,j),{i,j,faces:[]})
    neighbors[i].push(j);neighbors[j].push(i)
   }
   edge(i,j).faces.push(n)
  }))
  const v=V.map((p,i)=>{
   const boundary=neighbors[i].filter(j=>edge(i,j).faces.length===1)
   if(boundary.length)return lerp(p,avg(boundary.map(j=>V[j])),.25)
   const n=neighbors[i].length,A=avg(incident[i].map(j=>centers[j])),B=avg(neighbors[i].map(j=>V[j]))
   return p.map((x,d)=>((n-2)*x+A[d]+B[d])/n)
  })
  const add=q=>v.push(q)-1
  const mid=(i,j)=>{
   const e=edge(i,j)
   if(e.index==null)e.index=add(e.faces.length===1?lerp(V[i],V[j],.5):avg([V[i],V[j],...e.faces.map(k=>centers[k])]))
   return e.index
  }
  const quads=F.flatMap((face,n)=>{
   const c=add(centers[n])
   return face.map((i,k)=>[i,mid(i,face[(k+1)%4]),c,mid(i,face[(k+3)%4])])
  })
  const split=(line,closed=true)=>line.flatMap((i,k)=>!closed&&k===line.length-1?[i]:[i,mid(i,line[(k+1)%line.length])])
  // Keep the head controls in their original order for feature fitting.
  const order=full.headIndex.slice(),index=new Map(order.map((i,k)=>[i,k]))
  const local=i=>{
   if(!index.has(i)){index.set(i,order.length);order.push(i)}
   return index.get(i)
  }
  const cut=quads.length-4*low.f.length
  const f=quads.slice(cut).map(face=>face.map(local))
  const head=order.map(i=>v[i]),regions=low.regions.flatMap(tag=>Array(4).fill(tag))
  const paths=full.paths.map(([tag,line])=>[tag,split(line).map(local)])
  const nosePath=split(seq(8,i=>full.map[K(i+2,0)]),false).map(local)
  const seam=paths.find(([tag])=>tag==='neck')[1]
  const faces=quads.slice(0,cut).map(face=>face.map(local))
  const torso={binding,faces,v:order.slice(head.length).map(i=>v[i])}
  return {...low,cage:null,neckNormals:null,torso,v:head,positions:head.map(low.world),neck:seam,
   f,regions,paths,nosePath,skin:null,level:1}
 }

 // Query the actual skin triangles, excluding separate eyes and the mouth cavity.
 function surfaceIndex(skin){
  const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2]
  function nearest(q,{a,b,c,u,v}){
   const A=delta(q,a),d1=dot(u,A),d2=dot(v,A)
   if(d1<=0&&d2<=0)return a
   const B=delta(q,b),d3=dot(u,B),d4=dot(v,B)
   if(d3>=0&&d4<=d3)return b
   const vc=d1*d4-d3*d2
   if(vc<=0&&d1>=0&&d3<=0)return lerp(a,b,d1/(d1-d3||1))
   const C=delta(q,c),d5=dot(u,C),d6=dot(v,C)
   if(d6>=0&&d5<=d6)return c
   const vb=d5*d2-d1*d6
   if(vb<=0&&d2>=0&&d6<=0)return lerp(a,c,d2/(d2-d6||1))
   const va=d3*d6-d5*d4
   if(va<=0&&d4>=d3&&d5>=d6)return lerp(b,c,(d4-d3)/(d4-d3+d5-d6||1))
   const t=1/(va+vb+vc||1)
   return a.map((x,k)=>x+t*(vb*u[k]+vc*v[k]))
  }
  const tris=[]
  for(const face of skin.f)for(let i=2;i<face.length;i++){
   const a=skin.v[face[0]],b=skin.v[face[i-1]],c=skin.v[face[i]]
   tris.push({ids:[face[0],face[i-1],face[i]],a,b,c,u:delta(b,a),v:delta(c,a),center:avg([a,b,c])})
  }
  function tree(list){
   const lo=[Infinity,Infinity,Infinity],hi=lo.map(x=>-x)
   for(let {a,b,c} of list)for(let k=0;k<3;k++){
    lo[k]=min(lo[k],a[k],b[k],c[k]);hi[k]=max(hi[k],a[k],b[k],c[k])
   }
   if(list.length<=10)return {lo,hi,list}
   const span=delta(hi,lo),axis=span.indexOf(max(...span)),m=list.length>>1
   list.sort((a,b)=>a.center[axis]-b.center[axis])
   return {lo,hi,left:tree(list.slice(0,m)),right:tree(list.slice(m))}
  }
  const root=tree(tris)
  return (q,withFace=false)=>{
   let best=Infinity,point,hit
   function bound({lo,hi}){
    let d=0
    for(let k=0;k<3;k++)d+=max(0,lo[k]-q[k],q[k]-hi[k])**2
    return d
   }
   function visit(n){
    if(n.list){
     for(let tri of n.list){
      const p=nearest(q,tri),d=delta(q,p),s=dot(d,d)
      if(s<best){best=s;point=p;hit=tri}
     }
     return
    }
    let a=n.left,b=n.right,x=bound(a),y=bound(b)
    if(x>y){[a,b]=[b,a];[x,y]=[y,x]}
    if(x<best)visit(a)
    if(y<best)visit(b)
   }
   visit(root)
   return withFace?[point,hit]:point
  }
 }
 function refit(mesh){
  const {v:V,f,regions,model,paths,world,map,neck}=mesh
  const project=skinIndex(model.objs[0])
  const adj=V.map(()=>new Set()),tags=V.map(()=>new Set())
  f.forEach((face,n)=>face.forEach((i,k)=>{
   const j=face[(k+1)%4]
   adj[i].add(j);adj[j].add(i);tags[i].add(regions[n])
  }))
  const guides=new Map(),line=tag=>paths.filter(x=>x[0]===tag).map(x=>x[1])
  // Match arcs independently at the corners. Never snap across a narrow opening.
  const eyes=line('eye')
  for(let side=0;side<2;side++){
   const rim=model.rims[1-side],top=rim.slice(0,43).reverse(),bottom=[...rim.slice(42),rim[0]]
   eyes[2+side].forEach((i,j)=>{
    const k=(j+4)%36,q=sample(k<=18?top:bottom,(k<=18?k:36-k)/18)
    guides.set(i,q)
    guides.set(eyes[side][j],[q[0],q[1],q[2]-.017])
   })
  }
  const lip=model.oralEdge,closed=lip[38][1]-lip[92][1]<.001
  line('mouth')[0].forEach((i,j)=>{
   const d=min(j,40-j),upper=d<=10,s=j<=20?1:-1
   const curve=seq(28,k=>lip[(upper?38-s*k:92+s*k)%108])
   const q=sample(curve,min(d,20-d)/10)
   if(closed&&d!==10)q[1]+=upper?.00012:-.00012
   guides.set(i,q)
  })
  guides.set(map[K(7,0)],model.a.xyz(0,model.a.anchors.nose[1]/model.p.height))
  const border=new Set(line('jaw').at(-1))
  const active=[],steps=V.map(()=>[0,0,0])
  for(let i=0;i<V.length;i++){
   const t=tags[i],q=V[i]
   if(guides.has(i)){steps[i]=delta(guides.get(i),q);continue}
   if(!['face','eye','nose','mouth','ear'].some(k=>t.has(k)))continue
   const r=project(q),d=dist(r,q),size=[...adj[i]].reduce((sum,j)=>sum+dist(q,V[j]),0)/adj[i].size
   const limit=border.has(i)?.22:t.has('ear')?.38:.52
   steps[i]=delta(lerp(q,r,min(1,limit*size/max(d,1e-10))),q)
   active.push(i)
  }
  // Fair the displacement, preserving the target's curvature and the feature samples.
  const D=steps.map(q=>q.slice())
  for(let pass=0;pass<3;pass++){
   const next=active.map(i=>lerp(steps[i],avg([...adj[i]].map(j=>D[j])),border.has(i)?.55:.18))
   active.forEach((i,j)=>D[i]=next[j])
  }
  const v=V.map((q,i)=>plus(q,D[i]))
  // Rebuild the short radial edges with the rim, so moving a corner back to
  // its landmark cannot overshoot the first row of supporting quads.
  const bridge=(a,b)=>{
   for(let j=0;j<a.length;j++){
    const i=a[j],k=b[j],m=[...adj[i]].find(x=>adj[x].has(k))
    if(m===undefined)throw Error('Unpaired feature rings')
    v[m]=lerp(v[i],v[k],.5)
   }
  }
  for(let s=0;s<2;s++){
   bridge(eyes[2+s],eyes[s])
   if(model.p.blink>.6)for(let j of [14,32]){
    const i=eyes[4+s][j],q=v[eyes[2+s][j]]
    v[i]=lerp(q,avg([v[eyes[2+s][j-2]],v[eyes[2+s][j+2]]]),-.53)
    for(const d of [-1,1])v[eyes[4+s][j+d]]=lerp(v[i],v[eyes[4+s][j+2*d]],.5)
   }
   bridge(eyes[2+s],eyes[4+s])
  }
  const lips=line('mouth')
  if(closed)for(let j of [10,30]){
   const i=lips[1][j],q=v[lips[0][j]]
   v[i]=lerp(q,avg([v[lips[0][j-2]],v[lips[0][j+2]]]),-.40)
  }
  bridge(lips[0],lips[1])
  // Preserve corner orientation after restoring sharp landmarks. Correct support
  // points only. Recheck all faces incident on a corrected point.
  const cross=([x,y,z],[a,b,c])=>[y*c-z*b,z*a-x*c,x*b-y*a]
  const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2]
  function normal(q,f){
   const n=cross(delta(q[f[2]],q[f[0]]),delta(q[f[3]],q[f[1]])),m=hypot(...n)||1
   return n.map(x=>x/m)
  }
  const free=v.map((_,i)=>guides.has(i)||neck.includes(i)?0:1)
  const touch=v.map(()=>[])
  f.forEach((face,n)=>face.forEach(i=>touch[i].push(n)))
  function fixCorners(local=false){
   let todo=f.map((_,i)=>i)
   for(let pass=0;pass<35&&todo.length;pass++){
    const dirty=new Set()
    for(let n of todo){
     const face=f[n],tag=regions[n]
     if(local&&tag!=='mouth')continue
     if(!['eye','face','mouth','ear','nose'].includes(tag))continue
     const N=normal(v,face)
     for(let k=0;k<4;k++){
      const i=face[k],j=face[(k+1)%4],l=face[(k+3)%4]
      const a=delta(v[j],v[i]),b=delta(v[l],v[i]),u=dot(a,a),w=dot(b,b)
      const deficit=max(.32*Math.sqrt(u*w),.14*max(u,w))-dot(cross(a,b),N)
      if(deficit<=1e-10)continue
      const J=cross(b,N),L=cross(N,a),I=plus(J,L).map(x=>-x)
      const den=free[i]*dot(I,I)+free[j]*dot(J,J)+free[l]*dot(L,L)
      if(!den)continue
      const t=min(.003/Math.sqrt(den),.78*deficit/den)
      for(const [id,g] of [[i,I],[j,J],[l,L]])if(free[id]){
       for(let d=0;d<3;d++)v[id][d]+=g[d]*t
       for(let a of touch[id])dirty.add(a)
      }
     }
    }
    todo=[...dirty]
   }
  }
  fixCorners()
  // At a regular vertex follow opposite edges, not the shortest spatial path.
  // At poles use only explicitly traced lines, never guess a branch.
  const turns=v.map(()=>new Map())
  for(const face of f)face.forEach((i,k)=>turns[i].set(face[(k+3)%4],face[(k+1)%4]))
  const rails=v.map(()=>[])
  turns.forEach((next,i)=>{
   if(next.size!==4)return
   for(let a of next.keys()){
    const b=next.get(next.get(a))
    if(a<b&&next.get(next.get(b))===a)rails[i].push([a,b])
   }
  })
  for(const [tag,line] of paths)line.forEach((i,j)=>{
   if(rails[i].length===2)return
   const a=line[(j+line.length-1)%line.length],b=line[(j+1)%line.length]
   if(!rails[i].some(pair=>pair.includes(a)&&pair.includes(b)))rails[i].push([a,b])
  })
  // Do not drag the narrow supporting spokes through an eye or lip corner.
  const fixed=new Set()
  for(let [ring,indices] of [[eyes[2],[14,32]],[eyes[3],[14,32]],[lips[0],[10,30]]]){
   for(let j of indices){
    const i=ring[j]
    fixed.add(i)
    for(let a of adj[i]){
     fixed.add(a)
     for(let b of adj[a])fixed.add(b)
    }
   }
  }
  const origin=v.map(q=>q.slice())
  const unit=n=>{const l=hypot(...n)||1;return n.map(x=>x/l)}
  const nodes=[]
  for(let i=0;i<v.length;i++){
   if(!free[i]||!rails[i].length)continue
   const t=tags[i]
   if(t.has('eye')&&model.p.blink>.6)continue
   if(t.has('eye')&&fixed.has(i))continue
   const skin=['eye','face','mouth','ear','nose'].some(k=>t.has(k))
   if(!skin&&(t.has('inside')||t.has('lid')))continue
   const n=unit(avg(touch[i].map(j=>normal(v,f[j]))))
   const size=min(...[...adj[i]].map(j=>dist(v[j],v[i])))
   nodes.push({i,n,size,skin,limit:fixed.has(i)?.12:border.has(i)?.25:t.has('neck')?.29:.45})
  }
  // Fit both local line directions in the tangent plane. Length weighting
  // allows density to change gradually between the rim and the temple.
  const work=v.map(()=>[0,0,0,0])
  function relax(nodes,origin,passes){
   for(let pass=0;pass<passes;pass++){
    for(const g of work)g.fill(0)
    for(const {i,n} of nodes)for(let [a,b] of rails[i]){
     const u=v[a],p=v[i],w=v[b],l=dist(u,p),r=dist(w,p)
     const t=mix(l/max(1e-9,l+r),.5,.24)
     const d=delta(lerp(u,w,t),p),s=dot(d,n)
     const scale=1/max(1e-9,l*r)
     for(let k=0;k<3;k++){
      const x=scale*(d[k]-.97*n[k]*s)
      work[i][k]+=x
      work[a][k]-=.58*(1-t)*x
      work[b][k]-=.58*t*x
     }
     work[i][3]+=scale;work[a][3]+=.58*(1-t)*scale;work[b][3]+=.58*t*scale
    }
    for(const {i,n,size,limit} of nodes){
     const g=work[i],s=dot(n,g),p=v[i],q=origin[i]
     const d=q.map((x,k)=>.965*(p[k]-x)+.78*(g[k]-.98*n[k]*s)/g[3])
     const step=min(1,limit*size/max(hypot(...d),1e-9))
     v[i]=q.map((x,k)=>x+step*d[k])
    }
   }
  }
  relax(nodes,origin,22)
  // Restore the skin depth after sliding. Limit snapping at the edge of the mask.
  for(const {i,n,size,skin} of nodes)if(skin&&!fixed.has(i)){
   const d=delta(project(v[i]),v[i])
   const step=clamp(dot(d,n),-.13*size,.13*size)
   v[i]=v[i].map((x,k)=>x+.74*step*n[k])
  }
  // Follow the jaw from one temple to the other, through the chin. The two
  // traced rails and the shared row between them define the direction at poles.
  const jaw=line('jaw'),outer=jaw.at(-1),inner=jaw.at(-2)
  const middle=outer.map((i,j)=>[...adj[i]].find(k=>adj[inner[j]].has(k)))
  const extend=(a,b)=>b.map((i,j)=>{
   if(i==null||turns[i].size!==4)return
   return turns[i].get(turns[i].get(a[j]))
  })
  const front=extend(middle,inner),under=extend(middle,outer)
  const band=[extend(inner,front),front,inner,middle,outer,under,extend(outer,under)]
  // Regularize changes of tangent along each rail. Diffuse curvature rather
  // than flattening the jaw by repeatedly averaging its positions.
  function fairJaw(final){
   for(let row=0;row<band.length;row++){
    const ids=band[row],n=ids.length
    const strength=[.27,.62,1,1,1,.72,.35][row]
    const P=ids.map(i=>v[i]),ref=P.slice()
    for(let pass=0;pass<36;pass++){
     const D=P.map((p,j)=>{
      if(!p||!P[j-1]||!P[j+1])return
      const a=P[j-1],b=P[j+1],l=dist(a,p),r=dist(b,p)
      return delta(lerp(a,b,l/max(1e-8,l+r)),p)
     })
     for(let j=13;j<n-12;j++){
      if(!D[j]||!D[j-1]||!D[j+1])continue
      const w=clamp((min(j,n-j)-13)/6,0,1)
      const a=P[j-1],b=P[j+1],p=P[j]
      const t=unit(delta(b,a)),gap=.5*(dist(p,b)-dist(p,a))
      P[j]=p.map((x,k)=>x+w*(.51*(D[j][k]-.446*(D[j-1][k]+D[j+1][k]))+.19*t[k]*gap+.042*(ref[j][k]-x)))
     }
    }
    const mid=n/2
    const offset=P.map((p,j)=>{
     if(final||!p||j<=13||n-j<=13||row>=5)return [0,0,0]
     const d=delta(project(p),p),s=dist(p,ref[j])
     return d.map(x=>x*clamp((abs(j-mid)-1)/5,0,1)*min(.7,.8*s/max(1e-9,hypot(...d))))
    })
    for(let j=14;j<n-13;j++)if(P[j])P[j]=plus(P[j],avg([offset[j-1],offset[j],offset[j+1]]))
    // Match the previous chin landmark without introducing a one-vertex spike.
    const shift=P[mid]?delta(final?ref[mid]:origin[ids[mid]],lerp(ref[mid],P[mid],strength)):[0,0,0]
    for(let j=14;j<n-13;j++)if(P[j]&&free[ids[j]]){
     const i=ids[j],weight=Math.exp(-((j-mid)**2)/20)
     v[i]=plus(lerp(ref[j],P[j],strength),shift.map(x=>weight*x))
    }
   }
  }
  fairJaw(false)
  // Let the support rows turn around the commissure instead of doubling back
  // along the slit. The upper and lower samples remain separate.
  if(closed)for(const j of [10,30]){
   const rim=lips[0],support=lips[1],q=v[rim[j]]
   const axis=unit(delta(q,avg([v[rim[j-1]],v[rim[j+1]]])))
   const up=unit([-axis[1],axis[0],0])
   const r=dist(q,v[rim[j-1]])
   for(const d of [-1,0,1]){
    const a=rim[j+d],b=support[j+d],m=[...adj[a]].find(x=>adj[x].has(b))
    const point=(u,t)=>q.map((x,k)=>x+r*(axis[k]*u-up[k]*d*t))
    v[m]=point(d?-.21:.35,.64)
    v[m][2]+=r*(d?.18:.37)
    v[b]=lerp(v[b],point(d?.17:.94,1.13),.65)
   }
  }
  // Lay out the mask boundary in profile. Start nearly vertical in front of
  // the ear, then turn under the mandible with a shallow tangent at the chin.
  const lanes=seq(15,()=>new Map())
  const surface=v.slice(),center=outer.length/2
  for(const side of [-1,1]){
   const at=k=>center+k*side
   const tip=surface[outer[center]],ear=surface[map[K('side',3,9)]]
   const endDepth=mix(surface[outer[at(20)]][2],ear[2],.50)
   const trace=(i,prev,length)=>{
    const list=[]
    for(let k=0;k<length;k++){
     const neighbor=turns[i]
     if(!neighbor||neighbor.size!==4)break
     const j=neighbor.get(neighbor.get(prev))
     if(j==null||!free[j]||tags[j].has('neck'))break
     list.push(j);prev=i;i=j
     if(tags[j].has('ear'))break
    }
    return list
   }
   for(let k=0;k<24;k++){
    const j=at(k),i=outer[j],p=surface[i],b=middle[j]
    const up=clamp((p[1]-tip[1])/max(.5,ear[1]-tip[1]),0,1)
    const t=1-(1-up**.67)**3.35
    const fade=clamp((24-k)/6,0,1)
    let z=mix(p[2],mix(tip[2],endDepth,t),fade*fade*(3-2*fade))
    const rear=trace(i,b,8)
    const fore=[b,...trace(b,i,5)]
    if(!rear.length)continue
    const last=surface[rear.at(-1)]
    z=max(z,mix(p[2],last[2],.56))
    const ids=[...fore.reverse(),i,...rear],row=ids.map(id=>surface[id]),m=fore.length
    let l=m
    while(l+1<row.length-1&&row[l+1][2]>z)l++
    const step=l-m+clamp((row[l][2]-z)/max(1e-6,row[l][2]-row[l+1][2]),0,1)
    for(let a=1;a<row.length-1;a++){
     lanes[6+a-m].set(side*k,ids[a])
     const w=a<m?a/m:1-(a-m)/rear.length
     const pos=a+step*w,h=Math.floor(pos)
     v[ids[a]]=lerp(row[h],row[h+1],pos-h)
    }
   }
  }
  // Smooth the displacement field across and along the strip. This also
  // handles strip terminations at the ear root and at irregular vertices.
  const patch=[]
  for(let i=0;i<v.length;i++){
   if(v[i]===surface[i]&&![...adj[i]].some(j=>surface[j]!==v[j]))continue
   if(!free[i]||tags[i].has('ear')||tags[i].has('neck'))continue
   patch.push(i)
  }
  const field=v.map((q,i)=>delta(q,surface[i]))
  for(let pass=0;pass<14;pass++){
   const next=patch.map(i=>{
    const along=rails[i].filter(([a,b])=>abs(surface[a][0]-surface[b][0])+abs(surface[a][1]-surface[b][1])>abs(surface[a][2]-surface[b][2]))
    const around=avg([...adj[i]].map(j=>field[j]))
    const target=along.length===1?lerp(around,avg(along[0].map(j=>field[j])),.83):around
    return lerp(field[i],lerp(target,delta(v[i],surface[i]),.10),.58)
   })
   patch.forEach((i,k)=>field[i]=next[k])
  }
  for(let i of patch)v[i]=plus(surface[i],field[i])
  // Redistribute the side turn across corresponding bands on both halves.
  // Treat the chin as the interior of the curve, not a left/right seam.
  for(let [level,lane] of lanes.entries()){
   const ids=seq(47,k=>lane.get(k-23)),points=ids.map(i=>v[i])
   const base=points.map((q,j)=>{
    if(!q)return
    if(abs(j-23)>19||level>6)return q
    const i=ids[j]
    if(!tags[i].has('face'))return q
    const p=project(q)
    return lerp(q,p,min(.74,.025/(dist(q,p)||1)))
   })
   const shape=base.slice()
   for(let pass=0;pass<45;pass++){
    const Q=shape.slice()
    for(let j=1;j<46;j++){
     if(!Q[j-1]||!Q[j]||!Q[j+1])continue
     const factor=mix(.967,.85,clamp(abs(j-23)/10,0,1))
     shape[j]=lerp(base[j],lerp(Q[j],lerp(Q[j-1],Q[j+1],.5),.48),factor)
    }
   }
   const q=shape[23]
   if(!q)continue
   const c=surface[ids[23]],diff=delta(c,q)
   const taper=clamp(1-abs(level-6)/7,0,1)
   for(let j=1;j<46;j++)if(shape[j]){
    const i=ids[j],smooth=Math.exp(-((j-23)**2)/58)
    const target=shape[j].map((x,d)=>x+smooth*diff[d]*(d===2?.40:1))
    v[i]=lerp(surface[i],target,taper*taper*(3-2*taper))
   }
  }
  // Recover the target skin on the cheek side of the boundary without
  // snapping the under-jaw back to the open edge of the parametric mask.
  for(const [level,lane] of lanes.entries())if(level<6){
   for(const [j,i] of lane){
    if(!tags[i].has('face')||!free[i])continue
    const q=project(v[i]),w=clamp((6-level)/3,0,1)*clamp(abs(j)/4,0,1)
    v[i]=lerp(v[i],q,w*min(.86,.026/max(1e-8,dist(q,v[i]))))
   }
  }
  // Ease the transverse rails where strips end, keeping the traced boundary.
  const nearJaw=new Set(patch.flatMap(i=>[i,...adj[i]]))
  for(const i of [...nearJaw])for(const j of adj[i])nearJaw.add(j)
  relax(nodes.filter(({i})=>nearJaw.has(i)&&!border.has(i)&&!fixed.has(i)&&
    !tags[i].has('ear')&&!tags[i].has('mouth')&&!tags[i].has('eye'))
    .map(g=>({...g,n:unit(avg(touch[g.i].map(j=>normal(v,f[j])))),limit:.48})),v.slice(),20)
  fairJaw(true)
  // After the jaw has slid, redistribute the short runs down to the throat.
  // Preserve both end rows, including the shared chin and the top of the neck.
  const runs=[]
  for(const side of [0,1]){
   const id=(...keys)=>map[side?T.pair[K(...keys)]:K(...keys)]
   const rows=seq(7,j=>[id(13,j),id('g',1,j),id('g',2,j),id('g',3,j),j<4?id('v',j):id('g',4,j)])
   const splitRow=row=>row.flatMap((i,j)=>j===row.length-1?[i]:[i,[...adj[i]].find(a=>adj[a].has(row[j+1]))])
   for(let j=side;j<12;j++){
    const a=rows[j>>1],b=rows[(j+1)>>1]
    runs.push([splitRow(j%2?a.map((i,k)=>[...adj[i]].find(p=>adj[p].has(b[k]))):a),min(1,(12-j)/5)])
   }
  }
  for(const [run,w] of runs){
   const pts=run.map(i=>v[i])
   for(let pass=0;pass<5;pass++){
    const P=pts.slice()
    for(let j=1;j<8;j++)pts[j]=lerp(P[j],lerp(P[j-1],P[j+1],.5),.49)
   }
   for(let j=1;j<8;j++)v[run[j]]=lerp(v[run[j]],sample(pts,j/8),w*.96)
  }
  // Ease the neck flare into the occiput and the underside of the jaw.
  // Keep the lower socket, ear attachment and both facial rails fixed.
  const collar=[]
  const collarStart=v.slice(),seated=new Set(neck)
  for(let i of neck)for(let j of adj[i])seated.add(j)
  for(let i=0;i<v.length;i++){
   const t=tags[i]
   if(seated.has(i)||!free[i]||t.has('ear')||t.has('face')||border.has(i))continue
   if(t.has('nape')||t.has('neck')||t.has('under')||((t.has('back')||t.has('side'))&&v[i][1]<0)){
    const w=t.has('neck')?.36:t.has('nape')?.92:t.has('under')?.80:.35
    collar.push([i,w])
   }
  }
  for(let pass=0;pass<14;pass++){
   const next=collar.map(([i,w])=>{
    const p=v[i]
    const target=rails[i].length!==2?avg([...adj[i]].map(j=>v[j])):
     avg(rails[i].map(([a,b])=>{
      const l=dist(v[a],p),r=dist(v[b],p)
      return lerp(v[a],v[b],mix(l/max(l+r,1e-8),.5,.24))
     }))
    return lerp(collarStart[i],lerp(p,target,.5),w)
   })
   collar.forEach(([i],j)=>v[i]=next[j])
  }
  // The facial pole is the front of the chin, not the rear cut of the mask.
  // Restore it after all free sliding, then fit both sides of its turning edge.
  const pole=model.a.xyz(0,-1)
  const fall=t=>{t=clamp(t,0,1);return t*t*(3-2*t)}
  const ridge=seq(121,j=>model.a.xyz(1,-1+.85*(j/120)**2))
  const distance=[0]
  for(let j=1;j<ridge.length;j++)distance.push(distance[j-1]+dist(ridge[j],ridge[j-1]))
  const beforeJaw=v.slice()
  for(const side of [-1,1]){
   const index=k=>center+side*k
   const curve=seq(19,k=>beforeJaw[inner[index(k)]])
   let length=0
   for(let k=0;k<=17;k++){
    const j=index(k),p=curve[k]
    if(k)length+=dist(p,curve[k-1])
    const shape=sample(ridge,min(1,length/distance.at(-1)))
    shape[0]*=-side
    const a=inner[j],b=middle[j],c=outer[j]
    const q=lerp(p,shape,fall((17-k)/6))
    v[a]=lerp(p,project(q),fall((18-k)/4))
    const move=delta(v[a],p)
    for(let n=0;n<2;n++){
     const i=n?c:b,r=beforeJaw[i]
     const t=n?.24:.60
     const target=plus(r,move.map(x=>x*t))
     v[i]=lerp(r,project(target),fall((18-k)/4))
    }
   }
  }
  // Return supporting cheek strips to the skin. Only the part of the
  // underside covered by the reference can be fitted to it.
  for(let [level,lane] of lanes.entries())for(const [k,i] of lane){
   if(level>=4&&level<=6||!free[i]||tags[i].has('ear')||tags[i].has('neck')||tags[i].has('nape')||tags[i].has('side'))continue
   const p=beforeJaw[i],q=project(p),diff=delta(q,p)
   const w=level<4?fall((18-abs(k))/5):fall((13-level)/5)*fall((15-abs(k))/6)*fall((.09-abs(diff[2]))/.07)
   v[i]=lerp(p,q,w)
  }
  v[inner[center]]=pole.slice()
  fairJaw(true)
  // Also fit in the reverse direction: the cut underneath the jaw has no
  // corresponding boundary on the full head. Spread its residual over the
  // containing triangle, easing the motion across the upper throat.
  const skin=model.objs[0],H=-pole[1]
  const refs=skin.v.filter(([x,y,z])=>y<-.43*H&&y<(-.775+.54*abs(x))*H&&z<-.125&&abs(x)<.88)
  const sheet=f.filter((face,k)=>['face','under','side','neck','nape'].includes(regions[k])&&face.some(i=>v[i][1]<-.36*H))
  const keep=new Set([...inner,...outer,...middle,...neck])
  const baseFit=v.slice(),strip=[]
  for(const i of new Set(sheet.flat())){
   const t=tags[i],p=v[i]
   if(!free[i]||t.has('ear')||t.has('mouth')||keep.has(i))continue
   const w=fall((-.32-p[1]/H)/.25)*fall((-.08-p[2])/.13)
   if(!w)continue
   const size=min(...[...adj[i]].map(j=>dist(p,v[j])))
   strip.push([i,w*(t.has('neck')?.74:1),size])
  }
  const weights=v.map(()=>[0,0,0,0])
  for(let pass=0;pass<5;pass++){
   const closest=surfaceIndex({v,f:sheet})
   for(const a of weights)a.fill(0)
   for(const q of refs){
    const [p,tri]=closest(q,true),d=delta(q,p)
    const {a,u,v:b,ids}=tri,r=delta(p,a)
    const A=dot(u,u),B=dot(b,b),C=dot(u,b),D=dot(u,r),E=dot(b,r)
    const den=max(1e-14,A*B-C*C),s=(D*B-C*E)/den,t=(A*E-C*D)/den
    for(let n=0;n<3;n++){
     const m=max(0,[1-s-t,s,t][n]),g=weights[ids[n]]
     for(let k=0;k<3;k++)g[k]+=m*d[k]
     g[3]+=m
    }
   }
   const update=strip.map(([i,w,size])=>{
    const g=weights[i],p=v[i],q=baseFit[i]
    const around=avg([...adj[i]].map(j=>delta(v[j],baseFit[j])))
    const change=p.map((x,k)=>.66*(x-q[k])+.34*around[k]+.8*g[k]/max(g[3],.65))
    return plus(q,change.map(x=>x*min(w,1.85*size/max(1e-9,hypot(...change)))))
   })
   strip.forEach(([i],j)=>v[i]=update[j])
  }
  fairJaw(true)
  // Remove small-scale ripples in the return into the neck while keeping the
  // two primary jaw curves and the body connection fixed.
  const fitSupport=v.slice()
  const patchUnder=collar.filter(([i])=>!keep.has(i)&&v[i][1]<-.32*H)
  for(let pass=0;pass<17;pass++){
   const edits=patchUnder.map(([i])=>{
    const p=v[i],t=tags[i]
    const m=rails[i].length===2?avg(rails[i].map(([a,b])=>{
     const l=dist(v[a],p),r=dist(v[b],p)
     return lerp(v[a],v[b],mix(l/max(l+r,1e-9),.5,.28))
    })):avg([...adj[i]].map(j=>v[j]))
    const f=t.has('neck')?.66:t.has('under')||t.has('nape')?.87:.53
    return lerp(fitSupport[i],lerp(p,m,.49),f)
   })
   patchUnder.forEach(([i],j)=>v[i]=edits[j])
  }
  // Grade the last interval on the front of the chin into its short return.
  for(let j=center-7;j<=center+7;j++){
   const w=fall(1-abs(j-center)/8)
   const a=front[j],b=inner[j],c=middle[j]
   const u=band[0][j]
   if(a==null||u==null)continue
   const start=v[u],end=v[b]
   const q=lerp(start,end,.73)
   v[a]=lerp(v[a],project(q),w)
   v[u]=lerp(start,project(lerp(start,v[a],.33)),w)
   v[c]=lerp(v[c],project(lerp(end,v[outer[j]],.50)),w*.77)
  }
  // Minimize the accumulated normal offset left by fairing, with a
  // gradual falloff at the open rear edge and a fixed chin pole.
  for(const [level,lane] of lanes.entries()){
   if(level<4||level>12)continue
   const corr=new Map()
   for(const [k,i] of lane){
    if(!free[i]||tags[i].has('neck')||tags[i].has('ear')||tags[i].has('nape'))continue
    const p=v[i],q=project(p),d=delta(q,p)
    const w=fall((17-abs(k))/5)*fall((.052-abs(d[2]))/.034)
    corr.set(k,d.map(x=>w*x))
   }
   for(const [k,i] of lane){
    if(!corr.has(k)||!k&&level<=6)continue
    const w=level>6?.84:mix(.85,.006,fall((6-abs(k))/5))
    const m=avg([corr.get(k-1)||corr.get(k),corr.get(k),corr.get(k+1)||corr.get(k)])
    v[i]=plus(v[i],m.map(x=>x*w))
   }
  }

  // Match curvature across both sides of the open face guide. For a smooth
  // arc the sag relative to the chord is approximately l*r/(2*radius).
  // Retain that normal component so smoothing cannot flatten the crown.
  const span=[]
  const initial=v.slice(),height=v[map[K('mask',7,'m0')]][1]
  const fadeCap=t=>{t=clamp(t,0,1);return t*t*(3-2*t)}
  for(let i=0;i<v.length;i++){
   const t=tags[i],p=v[i]
   if(!free[i]||t.has('ear')||t.has('eye')||t.has('nose')||p[1]<.08)continue
   const w=fadeCap((p[1]-.08)/(.52*height))
   const N=unit(avg(touch[i].map(j=>normal(v,f[j]))))
   span.push({i,w:w*(1-.056*fadeCap((-p[2]-.55)/1.32)),N})
  }
  const radius=1.16*clamp(height/1.37,.88,1.12)
  for(let it=0;it<54;it++){
   const next=span.map(({i,w,N})=>{
    const p=v[i]
    let mean
    if(rails[i].length===2){
     mean=avg(rails[i].map(([a,b])=>{
      const l=dist(v[a],p),r=dist(v[b],p)
      const mid=lerp(v[a],v[b],mix(l/max(1e-8,l+r),.5,.08))
      return plus(mid,N.map(x=>x*.5*l*r/radius))
     }))
    }else{
     const ns=[...adj[i]]
     mean=avg(ns.map(j=>plus(v[j],N.map(x=>x*.5*dist(v[j],p)**2/radius))))
    }
    return lerp(initial[i],lerp(p,mean,.55),.987*w)
   })
   span.forEach(({i},j)=>v[i]=next[j])
  }

  fixCorners()
  // Reduce the temporary separation used during subdivision once the
  // surrounding quads have settled. Preserve two independent contact rims.
  if(closed)lips[0].forEach((i,j)=>{
   const d=min(j,40-j)
   if(d!==10)v[i][1]+=(d<10?-1:1)*(.00012-.000004)
  })
  // Restore the support rows to the continuous skin after tangent-plane sliding.
  const midY=(lip[38][1]+lip[92][1])/2
  const rad=model.p.mouth/2
  for(let i=0;i<v.length;i++){
   const t=tags[i],p=v[i]
   if(!free[i]||keep.has(i)||t.has('inside')||!(t.has('mouth')||t.has('face')))continue
   const dy=abs(p[1]-midY),dx=abs(p[0]-(model.p.lipShift||0))
   const w=t.has('mouth')?(closed?1:0):fall((rad+.39-dx)/.21)*fall((.24-dy)/.14)
   if(!w)continue
   const z=model.a.rawZ(p[0],p[1])
   // The front chart ends where the cheek turns under the jaw.
   const safe=t.has('mouth')?1:fall((.036-abs(z-p[2]))/.023)*fall((p[1]/H+.91)/.12)
   v[i]=[p[0],p[1],mix(p[2],z,w*safe)]
  }
  if(closed)for(const j of [10,30]){
   const rim=lips[0],support=lips[1],q=v[rim[j]]
   const tip=[...adj[rim[j]]].find(i=>adj[i].has(support[j]))
   const dir=delta(q,avg([v[rim[j-1]],v[rim[j+1]]]))
   const end=plus(q,dir.map(x=>x*.51))
   v[tip]=end
   free[tip]=0
  }
  // Let the rows fan out in the skin chart. Keep the contact loops and
  // their two tangent extensions pinned while redistributing their neighbors.
  const spokes=[]
  const rim=lips[0]
  if(closed)for(let j=0;j<rim.length;j++){
   let k=rim[j]
   for(const ring of lips.slice(1)){
    const a=ring[j],b=[...adj[k]].find(i=>adj[i].has(a))
    if(free[b])spokes.push(b)
    if(free[a])spokes.push(a)
    k=a
   }
  }
  for(let pass=0;pass<6;pass++){
   const next=spokes.map(i=>{
    const p=v[i],near=[...adj[i]].map(k=>v[k])
    const smooth=avg(near)
    const [x,y]=lerp(p,smooth,.23)
    return [x,y,model.a.rawZ(x,y)]
   })
   spokes.forEach((i,k)=>v[i]=next[k])
  }
  // Retain the corner orientation correction in the chart and remove
  // residual depth drift only while the surrounding quads stay convex.
  fixCorners(true)
  for(const i of spokes){
   const p=v[i],z=model.a.rawZ(p[0],p[1])
   if(abs(z-p[2])<1e-8)continue
   for(const w of [1,.5,.25,0]){
    v[i]=[p[0],p[1],mix(p[2],z,w)]
    if(!w||touch[i].every(n=>{
     const face=f[n],N=normal(v,face)
     return face.every((id,j)=>{
      const u=delta(v[face[(j+1)%4]],v[id]),b=delta(v[face[(j+3)%4]],v[id])
      return dot(cross(u,b),N)>.002*hypot(...u)*hypot(...b)
     })
    }))break
   }
  }

  // Seat the neck on the shared subdivision ring. The throat turns just
  // behind the facial cut, the nape rises farther before it flares.
  {
   const start=v.slice(),socket=avg(neck.map(i=>v[i]))
   const half=(a,b)=>[...adj[a]].find(i=>adj[i].has(b))
   const split=row=>row.flatMap((i,j)=>j?[half(row[j-1],i),i]:[i])
   const join=(a,b)=>a.map((i,j)=>half(i,b[j]))
   const frontZ=v[map[K('neck',0)]][2],backZ=v[map[K('neck',6)]][2]
   const width=abs(v[map[K('neck',3)]][0])
   const endZ=refs.reduce((z,p)=>abs(p[0])<.02&&p[1]<-.76*H?min(z,p[2]):z,0)
   const reach=clamp(-endZ-.69,-.09,.13)
   const height=pole[1]-socket[1]
   const changed=new Map(),courses=[]
   for(const side of [0,1]){
    const idx=(...k)=>map[side?T.pair[K(...k)]:K(...k)]
    const row=tag=>split(seq(7,j=>idx(tag,j)))
    const Y=row('y'),X=row('x'),V=row('v')
    const grid=[Y,join(Y,X),X,join(X,V),V]
    const back=seq(4,k=>split(seq(4,j=>k===3?idx('side',6,[12,'b1','b2','B'][j]):j?idx('n',k,j):idx('g',4,k+4))))
    const rear=[V.slice(6),...back.flatMap((r,k)=>[join(k?back[k-1]:V.slice(6),r),r])]
    for(let j=0;j<=12;j++){
     const a=j*PI/12,c=cos(a),s=sin(a),sign=side?-1:1
     const n=fall((j-3)/6)
     const lift=mix(height+.088,mix(.31,.34,fall((H-.8)/.4)),n)+.057*s*s
     const r=width*(.88+.022*n)
     const A=frontZ-.012-.194*reach,B=backZ+.034-.17*reach
     const pt=mix(B,A,(1+c)/2)
     for(let k=0;k<5;k++){
      const id=grid[k][j],t=k/4,h=mix(start[Y[j]][1]-socket[1]-.012*(1-n),lift,t)
      const flare=t**3
      const z=pt+c*(.044*(1-n)+.014*n)*flare
      const u=sign*s*(r+.033*flare)
      const p=[u,socket[1]+h,z]
      v[id]=lerp(start[id],p,mix(.68,.96,fall(t*1.7)))
      changed.set(id,mix(.61,.90,n))
     }
    }
    for(let row=2;row<=4;row++){
     const g=split(seq(7,j=>row===4&&j<4?idx('v',j):idx('g',row,j)))
     for(let j=row===4?7:0;j<=12;j++){
      const id=g[j],p=start[id].slice()
      const influence=fall((j-2)/5)*fall((14-j)/5)*fall((row-1)/2.5)
      p[0]*=1-.044*influence
      p[1]+=.037*influence
      p[2]-=.028*influence
      v[id]=p
     }
    }
    const jaw=seq(3,k=>split(seq(4,j=>idx('g',3-k,j))))
    const chin=[V.slice(0,7),...jaw.flatMap((r,k)=>[join(k?jaw[k-1]:V.slice(0,7),r),r])]
    for(let j=side;j<=12-side;j++){
     const band=j<6?chin:rear
     courses.push(grid.map(r=>r[j]).concat(band.slice(1).map(r=>r[j<6?j:j-6])))
    }
    // Sweep a smooth arc from the narrow section into the occiput.
    for(let j=0;j<=6;j++){
     const a=v[rear[0][j]],b=start[rear[8][j]],n=fall(j/4)
     for(let k=1;k<8;k++){
      const id=rear[k][j],t=k/8,l=t*(.32+t*(.98-.30*t))
      const p=lerp(a,b,l)
      p[1]=mix(a[1],b[1],t)
      p[0]=mix(a[0],b[0],mix(l,t,.45))
      p[2]=mix(a[2],b[2],mix(t,l,n))
      v[id]=lerp(start[id],p,.86+.14*n)
      changed.set(id,.85)
     }
    }
   }
   for(const [i] of collar)if(!keep.has(i)&&!changed.has(i)&&!tags[i].has('ear')){
    const t=tags[i]
    if(t.has('under')||t.has('nape'))changed.set(i,t.has('nape')?.92:.88)
    else if(t.has('back')||t.has('side'))changed.set(i,.40*fall((-v[i][1]/H-.2)/.3))
   }
   for(const i of seated)if(!keep.has(i))changed.set(i,.76)
   // Limit relaxation on the first row under the locked jaw line.
   for(const [i] of changed)if(tags[i].has('under')&&!tags[i].has('neck')){
    if([...adj[i]].some(j=>keep.has(j)))changed.set(i,.33)
   }
   const rest=v.slice()
   for(let k=0;k<22;k++){
    const next=[]
    for(const [i,w] of changed){
     const p=v[i]
     let q=rails[i].length===2?avg(rails[i].map(([a,b])=>{
      const l=dist(v[a],p),r=dist(v[b],p)
      return lerp(v[a],v[b],mix(l/max(l+r,1e-9),.5,.27))
     })):avg([...adj[i]].map(j=>v[j]))
     if(tags[i].has('neck')&&!tags[i].has('nape')&&rails[i].length===2){
      const radial=[p[0],0,p[2]-socket[2]-.035],u=unit(radial)
      q=plus(q,u.map(x=>x*.006))
     }
     next.push([i,lerp(rest[i],lerp(p,q,.52),w)])
    }
    for(const [i,p] of next)v[i]=p
   }
   for(const [i] of changed){
    if(!tags[i].has('neck')||tags[i].has('under')||tags[i].has('nape'))continue
    const a=start[i],p=v[i],w=fall((p[1]-socket[1]+.015)/.19)
    v[i]=lerp(a,p,w)
   }
   // Share the turn across each meridian, keeping both end rows fixed.
   const stable=v.slice()
   for(let step=0;step<9;step++){
    for(const ids of courses){
     const pts=ids.map(i=>v[i])
     for(let j=1;j<ids.length-1;j++){
      const i=ids[j],a=pts[j-1],p=pts[j],b=pts[j+1]
      const l=dist(a,p),r=dist(b,p)
      const q=lerp(a,b,mix(l/max(l+r,1e-9),.5,.09))
      const w=tags[i].has('neck')&&tags[i].has('nape')?.89:.69
      v[i]=lerp(stable[i],lerp(p,q,.58),w)
     }
    }
   }
   // Preserve the fitted roll of the chin where it still covers the throat.
   for(const [i] of changed){
    if(!tags[i].has('under')||tags[i].has('nape'))continue
    const p=start[i]
    const w=fall((p[2]-frontZ-.034)/.20)*fall((.75-abs(p[0]))/.23)
    v[i]=lerp(v[i],p,w*.80)
   }
  }

  // Build a continuous mandibular edge, then roll inwards to the neck.
  {
   const rest=v.slice()
   const freeBand=new Map()
   // The second row is the crest. Give the following rows more freedom
   // to round into the throat. Stop before the pole below the ear.
   const ramp=[0,.021,.059,.265,.398,.472,.54,.61]
   const relax=[.45,.30,.49,.82,.965,.985,.978,.96]
   const rows=[inner,middle,outer,under]
   while(rows.length<11)rows.push(extend(rows.at(-2),rows.at(-1)))
   for(let j=center-15;j<=center+15;j++){
    const k=abs(j-center)
    const ids=rows.map(row=>row[j]),q=ids.map(i=>rest[i])
    const d=delta(rest[outer[j+1]],rest[outer[j-1]])
    const n=unit([-d[1],d[0],0])
    const depth=p=>dot(delta(p,q[2]),n)
    const strength=fall((k-1.75)/6.5)*fall((16-k)/2.55)
    const length=q[2][2]-q[6][2]
    const r=clamp(length,.145,.219)
    const edge=clamp(depth(q[0])/max(1e-8,q[0][2]-q[2][2]),0,.12)
    // Parameterize depth by height so the crest keeps curving up to
    // the lobe even where the original edge spacing changes.
    const end=rest[rows[4][center+(j<center?-15:15)]]
    const tip=rest[inner[center]]
    const t=clamp((q[4][1]-tip[1])/max(1e-6,end[1]-tip[1]),0,1)
    const start=rest[rows[4][center]]
    const arch=mix(start[2],end[2]-.092,t+.083*sin(PI*t)*(1-t)**2)
    const shift=clamp(arch-q[4][2],-.098,.047)*fall(k/4.5)*mix(1,.74,fall(k-14))
    for(let a=1;a<=8;a++){
     const i=ids[2+a],p=q[2+a]
     freeBand.set(i,mix(relax[a-1],.93,fall((k-13)/2))*fall((k-2.5)/5))
     if(a===8)continue
     const dz=q[2][2]-p[2]
     const smooth=depth(q[8])*dz/max(1e-8,q[2][2]-q[8][2])
     const inset=-r*ramp[a]-min(dz,.5*r)*edge*.48
     const h=mix(smooth,inset,strength)
     const w=fall((8-a)/2.5)*mix(.25,1,strength)
     v[i]=plus(p,n.map(x=>x*w*(h-depth(p))))
     v[i][2]+=shift*[0,.50,1,.93,.82,.67,.43,.23][a]
     // Slide along the existing tangent near the ear attachment.
     if(k>=13){
      const slope=delta(q[6],q[4])
      const dx=(v[i][2]-p[2])*fall((k-12)/3)/max(.05,q[4][2]-q[6][2])
      v[i][0]-=.82*dx*slope[0]
      v[i][1]-=.82*dx*slope[1]
     }
    }
   }
   // Advance the front of the throat into the turn, fading at the body.
   const throat=rest[map[K('v',0)]],baseY=rest[map[K('neck',0)]][1]
   for(let i=0;i<v.length;i++){
    if(keep.has(i)||tags[i].has('ear'))continue
    const [x,y,z]=rest[i]
    const w=fall(1-abs(x)/.45)*fall(1-abs(z-throat[2])/.35)*fall((y-baseY)/max(.165,throat[1]-baseY))
    if(w>0&&(tags[i].has('neck')||tags[i].has('under')))
     v[i]=plus(v[i],[0,.006*w,.034*w])
   }
   const guide=v.slice(),baseCurvature=new Map()
   for(const [i] of collar){
    if(keep.has(i)||freeBand.has(i)||tags[i].has('ear'))continue
    if(tags[i].has('under')||tags[i].has('nape')||tags[i].has('neck')||tags[i].has('side'))
     freeBand.set(i,.93*fall((abs(v[i][0])-.15)/.27)*fall((-.12-v[i][1]/H)/.31))
   }
   // Keep the neck's established curvature while fairing the return.
   const mean=(points,i)=>rails[i].length===2?avg(rails[i].map(([a,b])=>{
    const l=dist(points[a],points[i]),r=dist(points[b],points[i])
    return lerp(points[a],points[b],mix(l/max(l+r,1e-9),.5,.18))
   })):avg([...adj[i]].map(j=>points[j]))
   for(const [i,w] of freeBand){
    if(!w)continue
    const t=tags[i]
    const retain=t.has('neck')?.93:t.has('nape')?.85:t.has('side')?.22:0
    baseCurvature.set(i,delta(rest[i],mean(rest,i)).map(x=>x*retain))
   }
   for(let pass=0;pass<24;pass++){
    const next=[]
    for(const [i,curvature] of baseCurvature){
     const w=freeBand.get(i),p=v[i],q=plus(mean(v,i),curvature)
     const pos=lerp(guide[i],lerp(p,q,.67),w)
     pos[2]=mix(guide[i][2],pos[2],.55)
     next.push([i,pos])
    }
    for(const [i,p] of next)v[i]=p
   }
   // Fair the run lengthwise, carrying the crest correction into its
   // support rows so the section stays rounded through the last turn.
   for(const sign of [-1,1]){
    const strip=seq(16,k=>rows.map(row=>row[center+sign*k]))
    const initial=strip.map(ids=>v[ids[4]])
    let curve=initial.map((p,k)=>{
     const w=fall((k-2)/4),end=fall((k-12)/3)
     return plus(p,[0,-(.006+.001*end)*w,-(.008+.002*end)*w])
    })
    for(let pass=0;pass<9;pass++){
     curve=curve.map((p,k)=>{
      if(k<4||k===15)return p
      const a=curve[k-1],b=curve[k+1],l=dist(p,a),r=dist(p,b)
      return lerp(p,lerp(a,b,mix(l/max(l+r,1e-9),.5,.22)),.38)
     })
    }
    strip.forEach((ids,k)=>{
     const move=delta(curve[k],initial[k])
     for(let a=3;a<=9;a++){
      const i=ids[a],w=[.55,1,.95,.85,.62,.34,.14][a-3]
      v[i]=plus(v[i],move.map(x=>w*x))
     }
    })
   }
  }

  shapeNeck(v,map,adj)
  const torso=finishCollar(v,mesh,adj)
  return {...mesh,v,positions:v.map(world),torso,skin:null,refitted:true}
 }
 // Fair the neck through the shared ring, stopping at the shoulder and
 // before the turn into the jaw. Leave the rest of the body as subdivided.
 function finishCollar(v,mesh,adj){
  const {torso,neck:rim,map}=mesh
  const points=v.concat(torso.v)
  const ring=tag=>{
   const ids=seq(12,j=>map[j<=6?K(tag,j):T.pair[K(tag,12-j)]])
   return ids.flatMap((i,j)=>[i,[...adj[i]].find(k=>adj[ids[(j+1)%12]].has(k))])
  }
  const mid=(a,b)=>a.map((i,j)=>[...adj[i]].find(k=>adj[b[j]].has(k)))
  const Y=ring('y'),X=ring('x'),V=ring('v')
  const rows=[V,mid(X,V),X,mid(Y,X),Y,mid(rim,Y),rim]
  // Step down four quad rows by following the opposite edge of each face.
  const across=new Map(),key=(i,j)=>i*points.length+j
  for(const face of torso.faces)face.forEach((i,j)=>across.set(key(i,face[(j+1)%4]),face[(j+3)%4]))
  const dir=across.has(key(rim[0],rim[1]))?1:-1
  for(let k=0;k<4;k++){
   const last=rows.at(-1)
   rows.push(last.map((i,j)=>across.get(key(i,last[(j+dir+last.length)%last.length]))))
  }
  for(let j=0;j<rim.length;j++){
   const ids=rows.map(row=>row[j])
   let line=ids.map(i=>points[i])
   for(let pass=0;pass<15;pass++){
    line=line.map((p,k)=>{
     if(k===0||k===ids.length-1)return p
     const a=line[k-1],b=line[k+1],l=dist(a,p),r=dist(b,p)
     const w=[0,.021,.065,.15,.40,.66,.74,.64,.40,.13,0][k]
     return lerp(p,lerp(a,b,mix(l/(l+r),.5,.16)),w)
    })
   }
   ids.forEach((i,k)=>points[i]=line[k])
  }
  for(const row of rows.slice(0,7))for(const i of row)v[i]=points[i]
  return {...torso,v:points.slice(v.length)}
 }

 function fit(m){return refit(subdivide(fitLow(m)))}


 // Keep the same pigment field on either cage. Never carry eye makeup or
 // ear shadows past the open reference surface onto the skull or throat.
 const appearances=new WeakMap(),indices=new WeakMap()
 function pigment(model){
  const source=model.objs[0]
  const project=skinIndex(source)
  const plain=source.c[0]
  const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2]
  return q=>{
   const [p,t]=project(q,true),{ids,u,v}=t
   const d=delta(p,t.a),uu=dot(u,u),vv=dot(v,v),uv=dot(u,v)
   const den=uu*vv-uv*uv
   if(den<1e-24)return source.c[ids[0]]
   const x=(dot(d,u)*vv-dot(d,v)*uv)/den,y=(dot(d,v)*uu-dot(d,u)*uv)/den
   const [a,b,c]=ids.map(i=>source.c[i])
   const rgb=a.map((l,k)=>l+(b[k]-l)*x+(c[k]-l)*y)
   return lerp(rgb,plain,clamp((dist(q,p)-.04)/.18,0,1))
  }
 }
 function skinIndex(m){
  if(!indices.has(m))indices.set(m,surfaceIndex(m))
  return indices.get(m)
 }
 // Reparameterize the original cup by arc length on each half-lid.
 // Bridge the actual open boundary to a deeper row with one edge per
 // fitted segment. The two resolutions have different vertex counts.
 function eyeAttachment(r,s,loops){
  const rim=r.model.rims[s>0?1:0],count=rim.length
  const wall=loops[s>0?0:1],lid=loops[s>0?2:3],size=wall.length
  const path=[],station=[]
  for(let i=0;i<size;i++)path.push((size+size*7/18-i)%size)
  for(const half of [0,1]){
   const len=[0],start=half*count/2
   for(let i=start;i<start+count/2;i++)len.push(len.at(-1)+dist(rim[i],rim[(i+1)%count]))
   for(let i=0;i<count/2;i++)station.push((half+len[i]/len.at(-1))*size/2)
  }
  const at=(loop,j)=>r.v[loop[path[j%size]]]
  const offset=station.map((t,i)=>{
   const j=Math.floor(t)
   return delta(lerp(at(lid,j),at(lid,j+1),t-j),rim[i])
  })
  function warp(q){
   let best=Infinity,shift
   for(let i=0;i<count;i++){
    const k=(i+1)%count,a=rim[i],b=rim[k],x=b[0]-a[0],y=b[1]-a[1]
    const u=clamp(((q[0]-a[0])*x+(q[1]-a[1])*y)/max(1e-14,x*x+y*y),0,1)
    const d=(q[0]-a[0]-u*x)**2+(q[1]-a[1]-u*y)**2
    if(d<best){best=d;shift=lerp(offset[i],offset[k],u)}
   }
   const fade=Math.exp(-best/.0016)
   return plus(q,shift.map(x=>x*fade))
  }
  function cup(part){
   const cut=count*2
   const v=path.map(i=>r.v[wall[i]]).concat(part.v.slice(cut))
   const c=path.map((_,j)=>{
    let i=0
    while(i+1<count&&station[i+1]<=j)i++
    return part.c[i]
   }).concat(part.c.slice(cut))
   const f=[]
   // Corresponding cyclic orders start at the outer corner on both eyes.
   let i=0,j=0
   while(i<size||j<count){
    const a=i%size,b=size+j%count
    const next=j+1<count?station[j+1]:size
    let face
    if(j===count||i+1<next-1e-7)face=[b,a,++i%size]
    else if(i===size||i+1>next+1e-7)face=[b,a,size+(++j%count)]
    else face=[b,a,++i%size,size+(++j%count)]
    f.push(s>0?face:face.reverse())
   }
   for(const face of part.f)if(face.every(i=>i>=cut))f.push(face.map(i=>size+i-cut))
   return {v,c,f,name:part.name,group:part.group,side:s}
  }
  return {warp,cup}
 }
 function appearance(r){
  if(appearances.has(r))return appearances.get(r)
  if(r.head){
   const look=appearance(r.head),[skin,...parts]=look.objs
   const c=r.v.map(()=>skin.c[neck[0]])
   skin.c.forEach((rgb,i)=>c[r.headIndex[i]]=rgb)
   const body={group:'skin',name:'Connected_skin',v:r.v,f:r.f,c,tangents:r.neckNormals}
   const result={...look,objs:[body,...parts]}
   appearances.set(r,result)
   return result
  }
  const {model,v,f,regions}=r
  const loops=tag=>r.paths.filter(p=>p[0]===tag).map(p=>p[1])
  const eyes=loops('eye'),lips=loops('mouth')[0]
  const sockets=[eyeAttachment(r,-1,eyes),eyeAttachment(r,1,eyes)]
  const color=pigment(model),plain=model.objs[0].c[0]
  const paint=new Set(),inside=new Set(),tri=[]
  f.forEach((face,i)=>{
   const tag=regions[i]
   if(['face','nose','mouth','eye','ear','side','under','scalp','back'].includes(tag))
    for(const j of face)paint.add(j)
   if(tag==='inside')for(const j of face)inside.add(j)
   if(!['eye','face','side','nose'].includes(tag))return
   for(let k=2;k<face.length;k++){
    const [a,b,c]=[face[0],face[k-1],face[k]].map(j=>v[j])
    const u=delta(b,a),w=delta(c,a),det=u[0]*w[1]-w[0]*u[1]
    if(det>1e-10)tri.push({a,u,w,det,x0:min(a[0],b[0],c[0]),x1:max(a[0],b[0],c[0]),y0:min(a[1],b[1],c[1]),y1:max(a[1],b[1],c[1])})
   }
  })
  const colors=v.map((q,i)=>paint.has(i)&&q[2]>-1.75?color(q):inside.has(i)?[.31,.075,.108]:plain)
  for(const i of lips)colors[i]=lerp(colors[i],[.32,.065,.12],.67)
  for(let k=0;k<2;k++)eyes[k].forEach((i,j)=>colors[i]=lerp(colors[eyes[k+2][j]],[.80,.57,.56],.12))
  const skin={name:'Fitted_head',group:'skin',v,f,c:colors,tangents:r.neckNormals}
  const objs=[skin]
  function surface(x,y){
   let depth=-Infinity
   for(const t of tri){
    if(x<t.x0||x>t.x1||y<t.y0||y>t.y1)continue
    const {a,u,w,det}=t,dx=x-a[0],dy=y-a[1]
    const l=(dx*w[1]-dy*w[0])/det,m=(dy*u[0]-dx*u[1])/det
    if(l>=-1e-7&&m>=-1e-7&&l+m<=1.0000001)depth=max(depth,a[2]+l*u[2]+m*w[2])
   }
   return depth
  }
  function seat(q,warp){
   const [x,y,z]=warp(q),depth=surface(x,y)
   if(!Number.isFinite(depth))return [x,y,z]
   return [x,y,depth+q[2]-model.a.at(q[0],q[1])]
  }
  // The coarser lid can cut inside the curved reference, especially
  // during a blink. Keep the cup and optical stack behind that chord.
  function recess([x,y,z]){
   const front=surface(x,y)
   const dz=Number.isFinite(front)?min(0,front-model.a.at(x,y)):0
   return [x,y,z+dz]
  }
  for(const part of model.objs.slice(1)){
   const {group,side,name,c,f,uv,lashUpper,tangents}=part
   if(group==='lip'){
    if(model.p.mouthGap>0&&name!=='Mouth_interior')objs.push({group,side,name,c,f,v:part.v})
    continue
   }
   const eye=sockets[side>0?1:0]
   if(group==='white'){
    const cup=eye.cup(part)
    for(let j=eyes[0].length;j<cup.v.length;j++){
     const p=recess(cup.v[j])
     // During closure the first two bands span a steep return. Give
     // their chords room behind the upper lid on the coarse cage.
     if(j<eyes[0].length+2*model.rims[0].length)p[2]-=model.p.blink**2*(r.refitted?.005:.013)
     cup.v[j]=p
    }
    objs.push(cup)
   }
   else if(group==='ink')objs.push({group,side,name,c,f,lashUpper,tangents,v:part.v.map(q=>seat(q,eye.warp))})
   else objs.push({group,side,name,c,f,uv,v:part.v.map(recess)})
  }
  const result={objs,p:model.p,a:model.a,palette:model.palette}
  appearances.set(r,result)
  return result
 }

 function obj(result,extra=false){
  const lines=[result.head?'o Skin':'o Head']
  let n=1
  function part(v,f){
   for(let q of v)lines.push('v '+q.map(x=>x.toFixed(9)).join(' '))
   for(let q of f)lines.push('f '+q.map(i=>i+n).join(' '))
   n+=v.length
  }
  part(result.positions,result.f)
  if(extra)for(const g of result.model.objs.slice(1)){
   if(g.group==='lip')continue
   lines.push('o '+g.name)
   part(g.v.map(result.world),g.f)
  }
  return lines.join('\n')+'\n'
 }
 // Share the original twelve body indices. Only the viewer's local copy
 // changes coordinate space. The body in positions stays in metres.
 const connections=new WeakMap()
 function bindBody(head,mesh){
  connections.set(head,{binding:bodyBinding,mesh})
 }
 function connect(result,binding=bodyBinding){
  const cached=connections.get(result)
  if(cached?.binding===binding)return cached.mesh
  if(result.torso){
   const {torso,world,model,scale,offset,paths,neck,map,nosePath}=result
   if(torso.binding!==binding)throw Error('Incompatible body binding')
   const v=result.v.concat(torso.v),f=torso.faces.concat(result.f)
   const regions=Array(torso.faces.length).fill('body').concat(result.regions)
   const mesh={head:result,headIndex:result.v.map((_,i)=>i),positions:v.map(world),
    v,f,model,regions,paths,world,scale,offset,map,nosePath,neck}
   connections.set(result,{binding,mesh})
   return mesh
  }
  const {vertices,faces,bodyIndex}=binding,start=bodyIndex[neck.length]
  if(bodyIndex.length!==T.ref.length||bodyIndex.slice(neck.length).some((i,k)=>i!==start+k)||vertices.length!==start+T.ref.length-neck.length)throw Error('Invalid binding')
  for(let i of neck)if(dist(vertices[bodyIndex[i]],result.positions[i])>1e-12)throw Error('Neck moved')
  const {offset,scale,world,model}=result
  const positions=vertices.slice(0,start).concat(result.positions.slice(neck.length))
  const v=vertices.slice(0,start).map(p=>p.map((x,k)=>(x-offset[k])/scale)).concat(result.v.slice(neck.length))
  const headIndex=result.v.map((_,i)=>i<neck.length?bodyIndex[i]:start+i-neck.length)
  const index=i=>i<0?i:headIndex[i]
  const torso=faces.slice(0,-T.faces.length)
  const f=torso.concat(result.f.map(face=>face.map(index)))
  const paths=result.paths.map(([name,line])=>[name,line.map(index)])
  const regions=Array(torso.length).fill('body').concat(result.regions)
  function neckNormals(norm){
   // Let the welded ring average triangles on both sides of the seam.
   // Above it reuse the fitted neck's continuous surface normals.
   if(!result.neckNormals)return
   const local=new Float32Array(3*headIndex.length)
   local.set(norm.subarray(3*start),3*neck.length)
   result.neckNormals(local)
   norm.set(local.subarray(3*neck.length),3*start)
  }
  const mesh={head:result,headIndex,positions,v,f,model,regions,paths,world,scale,offset,
   map:result.map.map(index),nosePath:result.nosePath?.map(index),neck:neck.map(index),neckNormals}
  connections.set(result,{binding,mesh})
  return mesh
 }
 function body(result,binding){return obj(connect(result,binding))}
 return {fit,fitLow,subdivide,refit,appearance,obj,connect,body,bindBody,rings,neck}
}
if(typeof module!=='undefined')module.exports=HeadWrap

