import * as THREE from 'three';
import {curvedRoof,GOLD,lantern,banner,textures} from './kit.js';
export const buildings=[["arrival-gate",80,0,168,8,2,3.8,"gate"],["hearth-hall",35,5,101,9,4,3.4,"hall"],["hearth-tea",29.5,5,106,3,5,2.8,"open"],["hearth-workshop",40.5,5,106,3,5,2.8,"open"],["practice-hall",80,15,90,11,3,3.8,"open"],["scholar-library",125,15,104.5,10,4,4,"hall"],["scholar-study",130.5,15,97,3,5,3,"open"],["mountain-portal",125,10,149,7,2,4,"gate"],["summit-sanctuary",80,40,29.5,12,7,5,"hall"],["summit-west",73,40,22,3,5,3,"open"],["summit-east",87,40,22,3,5,3,"open"]];
export function architecture(scene,map,round){
const group=new THREE.Group();group.name='Heaven architectural massing';
const stone=new THREE.MeshStandardMaterial({color:0xe7d6ce}),timber=new THREE.MeshStandardMaterial({color:0x80523e}),roofmat=new THREE.MeshStandardMaterial({color:0x615a76,side:THREE.DoubleSide}),gold=GOLD();
function box(x,y,z,w,h,d,m){let a=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),m);a.position.set(x,y,z);a.castShadow=a.receiveShadow=true;group.add(a);return a}
function beam(a,b,r,m){let p=new THREE.Vector3(...a),q=new THREE.Vector3(...b),v=q.clone().sub(p);let o=new THREE.Mesh(new THREE.CylinderGeometry(r,r,v.length(),8),m);o.position.copy(p.add(q).multiplyScalar(.5));o.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),v.normalize());group.add(o)}
for(let [id,x,y,z,w,d,h,type] of buildings){
let post=type==='gate'?.65:.32;for(let dx of [-1,1])for(let dz of [-1,1]){let X=x+dx*(w/2-post/2),Z=z+dz*(d/2-post/2);box(X,y+h/2,Z,post,h,post,stone);if(round>1){box(X,y+.15,Z,post+.18,.3,post+.18,stone);box(X,y+h-.15,Z,post+.22,.3,post+.22,gold)}}
if(type==='hall')box(x,y+h/2,z+d/2-.16,w-.3,h,.32,stone);
// The gate keeps no heavy perimeter band: two slim stacked lintel courses inside the 8x2 footprint,
// a gold fillet between them and a shadow gap above the opening. Clear height under the lintel is 3.35 m,
// over the 3.2 m opening the bible asks for, and the 6.7 m gap between posts keeps the 2.7 m lane open.
if(type==='gate'){
box(x,y+3.44,z,w-1.3,.18,.62,stone);
box(x,y+3.59,z,w-1.2,.06,.52,gold);
box(x,y+3.74,z,w-1.55,.14,.5,timber);
}else{
for(let dz of [-1,1])box(x,y+h-.18,z+dz*d/2,w+.3,.36,.3,timber);
for(let dx of [-1,1])box(x+dx*w/2,y+h-.18,z,.3,.36,d,timber);}
let roof=curvedRoof(x-w/2,z-d/2,x+w/2,z+d/2,y+h,Math.min(2.1,w*.19),.55);roof.children[0].material=roofmat;if(!['hearth-tea','hearth-workshop','scholar-study'].includes(id))group.add(roof);
if(round>1){if(type!=='gate')for(let dx of [-1,1]){group.add(lantern(x+dx*(w/2-.55),y+h-.95,z-d/2,1,true));if(type!=='open')group.add(banner(x+dx*(w/2-.75),y+h-.25,z-d/2-.12,0,.65,1.9))}
if(type==='gate'){let pts=[];for(let i=0;i<=24;i++){let a=Math.PI*i/24;pts.push(new THREE.Vector3(x+Math.cos(a)*(w/2-.65),y+1.7+Math.sin(a)*1.5,z-d/2))}group.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts),32,.16,8,false),stone));
// Paired banner-and-lamp mounts on the inward jamb faces, one pair each side, hung below the lintel.
for(let dx of [-1,1]){let X=x+dx*(w/2-post);
box(X-dx*.10,y+3.24,z,.16,.12,1.15,stone);
group.add(banner(X-dx*.05,y+3.18,z,dx*Math.PI/2,.72,1.25));
group.add(lantern(X-dx*.22,y+2.52,z,1.05,true));}
// V-01 is 5 m out at 62 degrees, so its frame holds the middle 3 m of the 6.7 m opening and no jamb.
// A second pair of lamps hangs from the lintel, either side of centre, so the pair reads in that frame.
for(let dx of [-1,1])group.add(lantern(x+dx*1.15,y+2.40,z+.12,1,true));}
if(id==='summit-sanctuary'){let r=curvedRoof(x-w*.29,z-d*.28,x+w*.29,z+d*.28,y+h+1.65,1.7,.35);r.children[0].material=roofmat;group.add(r);box(x,y+h+1.35,z,w*.53,.9,d*.48,stone);}
}}
if(round>1){for(let [x,y,z,r] of [[35,5,106,3],[80,15,97,5],[125,15,98,3],[80,40,23,3]])for(let k of [.55,.85,1]){let o=new THREE.Mesh(new THREE.RingGeometry(r*k-.045,r*k+.045,64),gold);o.rotation.x=-Math.PI/2;o.position.set(x,y+.025,z);group.add(o)}

// Atlas-inspired balustrade: replace thin rails, preserve route openings.
for(let s of map.solids.filter(s=>s.kind==='ramp')){

 let along=s.axis.endsWith('x'),len=along?s.x1-s.x0:s.z1-s.z0,n=Math.max(1,Math.ceil(len/2.4));
 for(let side of [-1,1]){
 const point=(t,h)=>[along?s.x0+t*len:(side<0?s.x0+.18:s.x1-.18),s.ya+(s.yb-s.ya)*(s.axis.startsWith('-')?1-t:t)+h,along?(side<0?s.z0+.18:s.z1-.18):s.z0+t*len];
 const clear=t=>{let [x,y,z]=point(t,0);let X=x+(along?0:side*.65),Z=z+(along?side*.65:0);return !map.solids.some(q=>q!==s&&['slab','ramp'].includes(q.kind)&&X>=q.x0&&X<=q.x1&&Z>=q.z0&&Z<=q.z1&&Math.abs((q.kind==='slab'?q.top:q.ya+(q.yb-q.ya)*(q.axis.endsWith('x')?(X-q.x0)/(q.x1-q.x0):(Z-q.z0)/(q.z1-q.z0)))-y)<.65)};
 for(let i=0;i<=n;i++){let t=i/n;if(!clear(t))continue;let [x,y,z]=point(t,0);box(x,y+.46,z,.28,.92,.28,stone);box(x,y+.12,z,.36,.24,.36,stone);box(x,y+.91,z,.38,.16,.38,stone);box(x,y+1.02,z,.24,.08,.24,gold);}
 for(let i=0;i<n;i++){let u=i/n,v=(i+1)/n;if(!clear(u)||!clear(v)||!clear((u+v)/2))continue;beam(point(u,.91),point(v,.91),.095,timber);beam(point(u,1.01),point(v,1.01),.045,gold);beam(point(u,.19),point(v,.19),.075,stone);
 for(let j=1;j<=3;j++){let t=u+(v-u)*j/4,[x,y,z]=point(t,0);box(x,y+.52,z,.10,.64,.10,stone);let q=new THREE.Mesh(new THREE.OctahedronGeometry(.16),gold);q.position.set(x,y+.56,z);q.scale.y=1.35;group.add(q);}
 }
 }
}
}
// Cliff-integrated foundations and open arcade supports, below existing ground.
for(let [id,x,y,z,w,d,h,type] of buildings){
 if(y<4)continue;
 const depth=Math.min(y,5);
 box(x,y-depth/2-.05,z,w+.25,depth,d+.25,stone);
 for(let dx of [-1,1])box(x+dx*(w/2-.4),y-depth/2,z+d/2+.12,.65,depth,.65,stone);
 if(w>6){for(let i=0;i<3;i++){let X=x+(i-1)*w/3;let pts=[];for(let j=0;j<=20;j++){let t=Math.PI*j/20;pts.push(new THREE.Vector3(X+Math.cos(t)*w/7,y-depth*.65+Math.sin(t)*depth*.42,z+d/2+.18))}group.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts),24,.13,6,false),gold));}}
}
for(let s of map.solids.filter(s=>s.kind==='ramp'&&Math.min(s.ya,s.yb)>8)){
 let along=s.axis.endsWith('x'),len=along?s.x1-s.x0:s.z1-s.z0,n=Math.max(1,Math.floor(len/9));
 for(let i=0;i<=n;i++){let t=(i+.5)/(n+1),h=s.ya+(s.yb-s.ya)*(s.axis.startsWith('-')?1-t:t),x=along?s.x0+t*len:(s.x0+s.x1)/2,z=along?(s.z0+s.z1)/2:s.z0+t*len;
 let drop=Math.min(h,9);box(x,h-drop/2-.1,z,along?1.25:3.1,drop,along?3.1:1.25,stone);
 box(x,h-.45,z,along?2:3.6,.65,along?3.6:2,stone);
 }
}
for(let [x,y,z,w,d] of [[35,5,110,8,2],[125,15,94,7,2],[80,40,19,8,2]]){
 for(let i=0;i<4;i++){let X=x-w/2+i*w/3;box(X,y+1.4,z-d/2,.22,2.8,.22,timber);box(X,y+1.4,z+d/2,.22,2.8,.22,timber)}
 let r=curvedRoof(x-w/2,z-d/2,x+w/2,z+d/2,y+2.8,.85,.35);r.children[0].material=roofmat;group.add(r);
}

// Articulate the hall facades with timber framing and gold lintels.
for(let [id,x,y,z,w,d,h,type] of buildings.filter(b=>b[7]==='hall')){
 for(let i=0;i<=4;i++){let X=x-w/2+.35+i*(w-.7)/4;box(X,y+h/2,z+d/2+.035,.14,h-.3,.12,timber);}
 box(x,y+h*.73,z+d/2+.07,w-.3,.12,.14,gold);
 for(let i=0;i<4;i++){let X=x-w/2+.35+(i+.5)*(w-.7)/4;box(X,y+h*.52,z+d/2+.075,(w-.7)/4-.25,h*.34,.10,new THREE.MeshStandardMaterial({color:0xc59b65,emissive:0x573211,emissiveIntensity:.25}));}
}

// Monumental architectural ensembles: stepped plinths, connected wings, layered sanctuary.
function roofAt(x,y,z,w,d,r){let o=curvedRoof(x-w/2,z-d/2,x+w/2,z+d/2,y,r,.65);o.children[0].material=roofmat;group.add(o)}
function wing(x,y,z,w,d,h){box(x,y-1.5,z,w,3,d,stone);for(let i=0;i<=4;i++)for(let k of [-1,1]){let X=x-w/2+.35+i*(w-.7)/4;box(X,y+h/2,z+k*(d/2-.25),.48,h,.48,stone);box(X,y+h-.2,z+k*(d/2-.25),.65,.4,.65,gold)}box(x,y+h-.18,z,w,.36,d,timber);roofAt(x,y+h,z,w,d,1.6)}
wing(24,5,105,5,12,3.8);wing(46,5,105,5,12,3.8);
wing(114,15,100,5,12,4.2);wing(136,15,100,5,12,4.2);
wing(69,40,26,5,13,4.6);wing(91,40,26,5,13,4.6);
for(let [w,d,y] of [[17,10,39.2],[15,9,39.65]])box(80,y,30,w,.45,d,stone);
box(80,46.8,29.5,7.4,2.1,4.6,stone);roofAt(80,47.85,29.5,8,5.4,2.1);
box(80,49.8,29.5,.22,1.5,.22,gold);
for(let [x,y,z,w,d] of [[35,5,105,22,17],[125,15,100,22,17],[80,40,25,24,19],[80,15,95,22,17]]){
 box(x,y-1.1,z,w,1.8,d,stone);
 for(let k of [-1,1]){box(x+k*(w/2-.4),y-2.7,z,.8,3.2,d-1,stone);box(x,y-.18,z+k*(d/2-.15),w,.25,.3,gold)}
}
// Arched structural profiles beneath long elevated paths, with open spans.
for(let s of map.solids.filter(s=>s.kind==='ramp'&&Math.min(s.ya,s.yb)>12)){
 let along=s.axis.endsWith('x'),len=along?s.x1-s.x0:s.z1-s.z0,n=Math.max(1,Math.floor(len/10));
 for(let i=0;i<n;i++)for(let side of [-1,1]){let pts=[];for(let j=0;j<=24;j++){let t=(i+j/24)/n,h=s.ya+(s.yb-s.ya)*(s.axis.startsWith('-')?1-t:t),x=along?s.x0+t*len:(s.x0+s.x1)/2+side*1.65,z=along?(s.z0+s.z1)/2+side*1.65:s.z0+t*len;pts.push(new THREE.Vector3(x,h-5.5+4.5*Math.sin(Math.PI*j/24),z))}group.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts),32,.43,8,false),stone))}
}

// Broad geological shoulders beneath architectural ensembles.
for(const [x,y,z,w,d,depth] of [[80,40,25,30,25,32],[80,15,95,27,23,15],[35,5,105,28,24,13],[125,15,100,28,24,20]]){
 const verts=[],idx=[],n=12;
 const rings=[[1.24,y-depth],[1.17,y-depth*.55],[1.08,y-4],[1,y-.06]];
 for(let k=0;k<rings.length;k++){let [s,h]=rings[k];for(let j=0;j<n;j++){let t=j*2*Math.PI/n, c=Math.cos(t),q=Math.sin(t),r=1/Math.max(Math.abs(c),Math.abs(q));let variation=k===3?1:1+.08*Math.sin(j*2.4+k);verts.push(x+c*r*w/2*s*variation,h+(k===0?0:k===3?0:Math.sin(j*2.1+k)*1.1),z+q*r*d/2*s*variation);}}
 for(let k=0;k<3;k++)for(let j=0;j<n;j++){let u=k*n+j,v=k*n+(j+1)%n;idx.push(u,v,u+n,v,v+n,u+n);}
 for(let j=1;j<n-1;j++)idx.push(3*n,3*n+j+1,3*n+j);
 const geo=new THREE.BufferGeometry();geo.setAttribute('position',new THREE.Float32BufferAttribute(verts,3));geo.setIndex(idx);geo.computeVertexNormals();let mesh=new THREE.Mesh(geo,new THREE.MeshStandardMaterial({color:0xb4a1b6,flatShading:true,side:THREE.DoubleSide}));mesh.receiveShadow=true;group.add(mesh);
}

// Roof ribs follow the inherited roof surface, not a second approximate roof.
const roofs=[];group.traverse(o=>{if(o.isMesh&&o.material===roofmat&&o.geometry.attributes.position.count===441)roofs.push(o)});
for(const roof of roofs){let p=roof.geometry.attributes.position;for(let i=0;i<48;i+=3){let pts=[];for(let j=0;j<=8;j++){let k=i*9+j;pts.push(new THREE.Vector3(p.getX(k),p.getY(k)+.035,p.getZ(k)))}group.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts),12,.045,5,false),timber));let q=pts[0];box(q.x,q.y-.16,q.z,.15,.24,.15,timber);}}
}
// Distinct front-facing hall entrances, framed screens and carved lintels.
const screen=new THREE.MeshStandardMaterial({color:0xe4bd83,roughness:.8}),dark=new THREE.MeshStandardMaterial({color:0x493748});
for(let [id,x,y,z,w,d,h,type] of buildings.filter(b=>b[7]==='hall')){
 let front=z-d/2+.12;
 for(let side of [-1,1])for(let j=0;j<2;j++){let X=x+side*(w*.22+j*w*.16);box(X,y+h*.48,front,w*.13,h*.66,.12,screen);for(let k=-1;k<=1;k++)box(X+k*w*.045,y+h*.48,front-.09,.055,h*.66,.08,timber);for(let k=1;k<=4;k++)box(X,y+h*.15+k*h*.13,front-.1,w*.13,.055,.08,timber);}
 for(let side of [-1,1]){box(x+side*w*.14,y+h*.43,front,.25,h*.86,.32,timber);box(x+side*w*.14,y+h*.84,front,.42,.22,.42,gold);}
 box(x,y+h*.86,front,w*.33,.32,.38,timber);box(x,y+h*.93,front,w*.25,.18,.19,gold);
 let plaque=box(x,y+h*.75,front-.22,w*.18,.35,.1,dark);
 for(let j=-1;j<=1;j++)box(x+j*.22,y+h*.75,front-.29,.09,.21,.035,gold);
 if(id==='scholar-library'){for(let side of [-1,1])for(let j=0;j<3;j++){let X=x+side*(w*.23+j*.32);box(X,y+.75,front+.42,.22,1.5,.38,timber);for(let k=0;k<4;k++)box(X,y+.25+k*.32,front+.19,.19,.21,.09,screen);}}
}

// Open stone voussoir arches beneath the deck, with vertical abutments.
for(const s of map.solids.filter(s=>s.kind==='ramp'&&Math.min(s.ya,s.yb)>=10)){
 const along=s.axis.endsWith('x'),L=along?s.x1-s.x0:s.z1-s.z0;if(L<12)continue;
 const n=Math.ceil(L/10),span=L/n;
 const h=t=>s.ya+(s.yb-s.ya)*(s.axis.startsWith('-')?1-t:t);
 const coord=(u,v,y)=>along?[s.x0+u,y,(s.z0+s.z1)/2+v]:[(s.x0+s.x1)/2+v,y,s.z0+u];
 for(let i=0;i<n;i++){
 const mid=(i+.5)*span, spring=Math.min(h(i/n),h((i+1)/n))-4.8,r=span*.43;
 for(let j=0;j<13;j++){let a=j*Math.PI/13,b=(j+1)*Math.PI/13,verts=[];for(let v of [-1.65,1.65])for(let [ang,rr] of [[a,r],[b,r],[b,r+.55],[a,r+.55]])verts.push(...coord(mid+Math.cos(ang)*rr,v,spring+Math.sin(ang)*3.5+(rr-r)));
 let geo=new THREE.BufferGeometry();geo.setAttribute('position',new THREE.Float32BufferAttribute(verts,3));geo.setIndex([0,2,1,0,3,2,4,5,6,4,6,7,0,1,5,0,5,4,1,2,6,1,6,5,2,3,7,2,7,6,3,0,4,3,4,7]);geo.computeVertexNormals();group.add(new THREE.Mesh(geo,stone));}
 for(let u of [i*span,(i+1)*span]){let [x,y,z]=coord(u,0,spring-3);box(x,y,z,along?.85:3.3,6,along?3.3:.85,stone);}
 }
}
scene.add(group);return group;
}