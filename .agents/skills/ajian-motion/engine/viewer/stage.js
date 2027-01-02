// Canvas artwork and motion diagrams are built entirely from the public rig.
const StageArt=(()=>{
 const {add,sub,unit,inv,qm,rotate,sample}=Geometry;
 function circle(c,x,y,r,color){
  c.fillStyle=color;c.beginPath();c.arc(x,y,r,0,Math.PI*2);c.fill()
 }
 // A static landscape, repainted only on resize. Leave the middle free for the actor.
 function landscape(canvas,banner=false){
  const c=canvas.getContext('2d'),w=canvas.width,h=canvas.height;
  if(!w||!h)return;
  const s=Math.min(w,h*1.45),line=banner?h*1.05:h*.71;
  let seed=735;
  const random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  c.clearRect(0,0,w,h);
  const sky=c.createLinearGradient(0,0,0,h);
  sky.addColorStop(0,'#f1f5ee');sky.addColorStop(.51,'#fffaf0');sky.addColorStop(.77,'#f6f6ec');sky.addColorStop(1,'#ebece1');
  c.fillStyle=sky;c.fillRect(0,0,w,h);
  const xSun=w*(banner?.716:.795),ySun=h*(banner?.63:.335),r=(banner?.17:.061)*s;
  const sun=c.createLinearGradient(0,ySun-r,0,ySun+r);
  sun.addColorStop(0,'#ed976a');sun.addColorStop(1,'#ffd6a899');
  circle(c,xSun,ySun,r,sun);
  for(let i=0;i<35;i++){
   const x=w*random(),y=line*(.4+.58*random());
   c.fillStyle='rgba(255,255,248,'+(.14*random())+')';
   c.beginPath();c.ellipse(x,y,s*(.03+.19*random()),random()*.003*s,0,0,Math.PI*2);c.fill()
  }
  const ridge=(edge,amplitude,base,shade,detail)=>{
   const knots=Array.from({length:513},()=>random()-.5);
   const noise=u=>{let k=Math.floor(u),v=u-k;return knots[k]+(knots[k+1]-knots[k])*v*v*(3-2*v)};
   const limit=Math.min(w*.73,1.05*s),step=Math.max(1,Math.round(s/1000)),pts=[];
   c.save();if(edge){c.translate(w,0);c.scale(-1,1)}
   for(let x=0;x<=limit+step;x+=step){
    const u=x/limit,env=Math.pow(1-u*.98,1.15);
    const profile=.87+.52*noise(6*u)+.31*noise(14*u)+.13*noise(32*u)+.062*noise(97*u)+.032*noise(274*u)+.017*random();
    const y=line-h*base-s*amplitude*profile*env;
    pts.push([x,y])
   }
   const ramp=c.createLinearGradient(0,line-h*base-s*amplitude,0,line-h*base);
   ramp.addColorStop(0,shade);ramp.addColorStop(.78,shade.slice(0,7)+'37');ramp.addColorStop(1,shade.slice(0,7)+'00');
   c.beginPath();for(const p of pts)c.lineTo(...p);
   c.lineTo(limit,line);c.lineTo(0,line);c.closePath();c.fillStyle=ramp;c.fill();
   if(detail){
    c.fillStyle=shade;
    for(let i=0;i<pts.length*.52;i++){
     const [x,y]=pts[i],a=x/limit;
     if(random()>.33||a>.4)continue;
     const height=s*(.002+random()*.014)*(1-a*2);
     c.globalAlpha=(.3+random()*.4)*(1-a*2.5);
     c.beginPath();c.moveTo(x,y-height);
     for(const v of [1,-1]){
      for(let j=1;j<=4;j++){
       c.lineTo(x+v*j*height*.044,y-height+j*height*.26);
       c.lineTo(x+v*j*height*.019,y-height+j*height*.245);
      }
      c.lineTo(x,y+.09*height);c.moveTo(x,y-height)
     }
     c.fill()
    }
   }
   c.restore()
  };
  for(let d of [0,1]){
   ridge(d,d?.216:.175,.125,'#95b6aa62',false);
   ridge(d,d?.155:.18,.05,'#77a4997c',true);
   ridge(d,d?.107:.085,0,'#43837888',true)
  }
  c.save();c.lineCap='round';c.strokeStyle='#4b685eaa';
  for(const [dx,dy,sz] of [[-1.45,.16,.36],[-1.98,-.36,.225],[-2.21,.34,.15]]){
   const x=xSun+r*dx,y=ySun+dy*r,a=sz*r;
   c.beginPath();c.moveTo(x-a*.55,y-a*.23);c.quadraticCurveTo(x-a*.12,y-a*.18,x,y);
   c.quadraticCurveTo(x+a*.14,y-a*.36,x+.55*a,y-.37*a);c.lineWidth=Math.max(1,a*.092);c.stroke()
  }
  c.restore();
  const fog=c.createLinearGradient(0,0,w,0);
  if(banner){
   fog.addColorStop(0,'#f2f6ef');fog.addColorStop(.4,'#f4f6eed9');fog.addColorStop(.75,'#f4f6ee00')
  }else{
   fog.addColorStop(0,'#fffdf300');fog.addColorStop(.34,'#fffdf338');fog.addColorStop(.5,'#fffdf3af');
   fog.addColorStop(.66,'#fffdf338');fog.addColorStop(1,'#fffdf300')
  }
  c.fillStyle=fog;c.fillRect(0,0,w,h);
  if(!banner){
   c.fillStyle='#ffffff95';
   for(let j=0;j<170;j++){
    const x=random()*w,y=line+random()**1.9*h*.075;
    c.fillRect(x,y,random()*.053*s,.0018*s)
   }
  }
 }
 function space(rig){
  const {ids,parent,bind,rest}=rig,offset=rest.map((v,j)=>parent[j]<0?null:sub(v,rest[parent[j]]));
  const inverse=bind.map(inv);
  return row=>{
   const P=[null,row.slice(0,3)],R=[[0,0,0,1]];
   for(let i=0;i<ids.length;i++){
    const j=ids[i],k=parent[j],q=unit(row.slice(3+4*i,7+4*i));
    R[j]=qm(qm(R[k],bind[k]),qm(q,inverse[j]));
    if(j!==1)P[j]=add(P[k],rotate(R[k],offset[j]))
   }
   return {P,R}
  }
 }
 const limbs=[[69,70,71,72],[83,84,85,86],[7,8,9],[33,34,35]];
 function line(c,pts,paint,width){
  c.beginPath();c.strokeStyle=paint;c.lineWidth=width;c.lineCap='round';c.lineJoin='round';
  for(const p of pts)c.lineTo(p[0],p[1]);
  c.stroke()
 }
 function diagram(c,rig,state,point,pix,mini=false){
  const {P,R}=state,xy=P.map(p=>p&&point(p));
  const dark='#165447',back=mini?'#629588':'#518b80',warm='#cd7344';
  const width=Math.max(2,pix*(mini?.095:.024));
  const bone=(ids,col,s=1)=>line(c,ids.map(j=>xy[j]),col,s*width);
  const node=(j,col,rad=1)=>{
   const [x,y]=xy[j];circle(c,x,y,width*rad,col);circle(c,x,y,width*rad*.49,'#fffaf1')
  };
  const head=point(add(P[5],rotate(R[5],[0,.078,.032]))),radius=.105*pix;
  bone([69,1,83],dark,1.12);bone([1,2,3,4,5],dark,mini?1.3:1.15);
  bone([7,6,3,32,33],dark,1);
  if(!mini){
   for(const j of [1,2,3,4,5,6,32])node(j,j===1?warm:dark,j===1?1.32:.81);
   for(const j of rig.ids)if(j>=10&&j<=24||j>=36&&j<=50){
    bone([rig.parent[j],j],j<25?back:dark,.23);circle(c,...xy[j],.17*width,dark)
   }
   circle(c,...head,radius,'#53938526');
   c.strokeStyle=dark;c.lineWidth=width*.62;c.stroke();
   line(c,[head,point(add(P[5],rotate(R[5],[0,.078,.154])))],warm,width*.43)
  }else circle(c,...head,radius*1.16,dark);
  limbs.forEach((ids,i)=>{
   const col=i%2?dark:back;
   bone(ids,col,i<2?1.1:.9);
   if(!mini)for(const j of ids)node(j,j===9||j===35?warm:col,j===72||j===86?.55:.88)
  })
 }
 // Phase and viewing directions are selected for legibility at icon size.
 const thumbnails={
  run:[.085,76],walk:[.18,70],sprint:[.54,80],'06-wave':[.45,89],'04-shoes':[.54,-51],
  'tray-stop':[.64,49],'run-hello':[.49,-30],'raise-cup':[.51,64],
  'offer-left':[.62,-53],'set-case':[.63,62],forward:[.44,66],back:[.53,-60],
  left:[.5,13],right:[.51,-12],open:[.61,44],align:[.45,48],sit:[.88,65],'chop-wrist':[.49,55]
 };
 function stamp(canvas,entry,rig,evaluate,image=null){
  const c=canvas.getContext('2d'),w=canvas.width=180,h=canvas.height=144;
  const [phase,angle]=thumbnails[entry.id]||[.5,entry.angle??32];
  const a=angle*Math.PI/180,track=entry.track;
  const row=sample(track.poses,phase),state=evaluate(row);
  const project=([x,y,z])=>[-(x-row[0])*Math.cos(a)+(z-row[2])*Math.sin(a),-y];
  const pts=state.P.filter(Boolean).map(project);
  const left=Math.min(...pts.map(p=>p[0])),right=Math.max(...pts.map(p=>p[0]));
  const size=Math.min(73,142/Math.max(.1,right-left));
  const point=p=>{const [x,y]=project(p);return [w/2+(x-(left+right)/2)*size,132+y*size]};
  const bg=c.createLinearGradient(0,0,0,h);
  const warm=!!track.props&&Object.keys(track.props).length;
  bg.addColorStop(0,warm?'#fff3e3':'#f4f6ec');bg.addColorStop(1,warm?'#eedac9':'#cbe0d7');c.fillStyle=bg;c.fillRect(0,0,w,h);
  circle(c,entry.number%2?39:141,32,17,warm?'#f4ba8e':'#f5c295');
  c.fillStyle=warm?'#ceac8433':'#abcab955';c.beginPath();c.moveTo(0,79);c.quadraticCurveTo(51,48,103,94);c.lineTo(180,60);c.lineTo(180,144);c.lineTo(0,144);c.fill();
  c.fillStyle='#40725e30';c.beginPath();c.ellipse(90,133,55,4,0,0,2*Math.PI);c.fill();
  if(image){c.drawImage(image,0,0);return}
  diagram(c,rig,state,point,size,true);
  for(const p of Object.values(track.props||{})){
   if(!['cup','box','tray','case','artcase','seat','knife'].includes(p.shape))continue;
   const [x,y]=point(sample(p.xyz_xyzw,phase));
   const [sw,sh]=({tray:[29,5],cup:[9,12],box:[19,15],seat:[25,5],knife:[18,5],artcase:[23,15]})[p.shape]||[20,12];
   c.fillStyle='#bb653a';c.fillRect(x-sw/2,y-sh/2+(p.shape==='artcase'?14:0),sw,sh)
  }
 }
 // Draw all portrait tiles into the existing GPU surface once. Do not store any
 // rendered character pixels in the public bundle or in browser storage.
 function portraits(gl,entries,actor,geometry,evaluate){
  const canvas=gl.canvas,W=canvas.width,H=canvas.height,w=180,h=144,cols=5;
  const sheet=document.createElement('canvas'),portraits=new Map();
  sheet.width=cols*w;sheet.height=Math.ceil(entries.length/cols)*h;
  try{
   canvas.width=sheet.width;canvas.height=sheet.height;
   gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
   entries.forEach((entry,i)=>{
    const [phase,angle]=thumbnails[entry.id]||[.5,entry.angle??32],track=entry.track;
    const row=sample(track.poses,phase),{P}=evaluate(row);
    const a=angle*Math.PI/180,b=.095;
    const V=[Math.sin(a)*Math.cos(b),Math.sin(b),Math.cos(a)*Math.cos(b)];
    const rightV=[-Math.cos(a),0,Math.sin(a)],upV=Geometry.cross(rightV,V);
    const X=P.filter(Boolean).map(v=>Geometry.dot(sub(v,P[1]),rightV));
    const center=add([row[0],.84,row[2]],rightV,(Math.min(...X)+Math.max(...X))*.5);
    const scale=[2*76/w,2*76/h];
    const view={V,rightV,upV,center,scale};
    gl.viewport(i%cols*w,sheet.height-h*(1+Math.floor(i/cols)),w,h);
    gl.enable(gl.SCISSOR_TEST);gl.scissor(i%cols*w,sheet.height-h*(1+Math.floor(i/cols)),w,h);
    actor.set({duration:1,poses:[row,row]});actor.paint(view,0);
    geometry(view,track.props,phase)
   });
   sheet.getContext('2d').drawImage(canvas,0,0);
   entries.forEach((entry,i)=>{
    const tile=document.createElement('canvas');tile.width=w;tile.height=h;
    tile.getContext('2d').drawImage(sheet,i%cols*w,Math.floor(i/cols)*h,w,h,0,0,w,h);
    portraits.set(entry.id,tile)
   })
  }finally{
   gl.disable(gl.SCISSOR_TEST);canvas.width=W;canvas.height=H;gl.viewport(0,0,W,H)
  }
  return portraits
 }
 return {landscape,space,diagram,stamp,portraits};
})();
