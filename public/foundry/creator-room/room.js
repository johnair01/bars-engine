// The creator room. Grown from live page character-creator-room-001 (2026-12-30), which stays as it was; this copy adds the head composer and keeps the character.
// Hosted by /commons/play/character-creator-room-001. Skin masks, body cards, shoes and the shared idle still come from their live folders.
import * as T from 'three';
import {HAIROPTS} from 'https://bars-engine.vercel.app/foundry/creator-room/hair-options.js';import {paintSkin,TONES} from 'https://bars-engine.vercel.app/live/character-creator-room-001/skin-tone.js';import {FEELINGS,GLYPH} from 'https://bars-engine.vercel.app/foundry/cultivation/feelings.js';let SKIN='made';import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js';import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
const assets=[["../sect-courts/foundry/characters/female_warrior_3d_model.glb", "75e6b03cac09e000a0f299ff857eb4f906566daf66c39683cce6da9e898ad8dd"], ["../sect-courts/foundry/characters/warrior_character_3d_model_v2.glb", "b23e2333acf359a7159d0f3b7eb96e9132ef0af709600a8f5246a349ef17259b"], ["../sect-courts/foundry/characters/sect-man-a.glb", "9fdfecbe174e136b68fd45ff511a2af17a925a935ab29e158b3d594d649df233"], ["../sect-courts/foundry/characters/sect-woman-b.glb", "e1874435f9cca6d564584ffc24ff8b775cb3d2df16dbd98a4893adb906a179c1"], ["../sect-courts/foundry/characters/sect-woman-c.glb", "409bd765c015022c817f7b5649551620c23dae9c5d549ef35720b0afa3633f7f"], ["../../foundry/characters/door-elder-man.glb", "a1f633b887ab91ff28313c84b2a86f2016bfa8f108f0bd311943905f7ee4745b"], ["../sect-courts/foundry/characters/door-young-woman-r2.glb", "8063c964fac74b60c96dc140e858ee5f0420c6a11acb4a9cae6bd91c5d231032"], ["bodies/door-broad-man-r3.glb", "36c80f8612fe587cca3d2ec85bc0486e10777ed19a911a2b7c56f015e5c8e1fc"],["../sect-courts/foundry/characters/village-tea.glb", "1b1ef02ec3ef30206afc5456f0e4803e42b44f43a1f227811481d4f2ee2792c8"],["../sect-courts/foundry/characters/village-joiner.glb", "dee72c9cfa10d7466bdbc49597c36b51147bf9f966550e58206a588e6e090773"],["../sect-courts/foundry/characters/village-seed.glb", "46f5f7692eb7b59b45f031873739a5ee6cfed48fc95330ce6966a63ebca0dae9"],["../sect-courts/foundry/characters/village-lamp.glb", "7753814dab7985d7a65838837312c69ce708baa44f54c07c8a74049f72eda5bf"],["../sect-courts/foundry/characters/village-gate.glb", "ee7db47aa94c95f10fe84492e04d29ce30e94a680ffa7d0ec2f87260ef1dd4c7"],["../sect-courts/foundry/characters/village-road.glb", "83c1d27c9e4ab56d5bbe6570906cab5a7f27d42cfbe989f4202e4a29795acea3"], ["../sect-courts/foundry/characters/door-lean-man.glb", "41b134f49ee9a8f7a83bdabcac9a6e29342df04c7c028dce50baa03b35a5ffeb"], ["../a2-walking-bodies-001/slender-cloth.glb", "6bc83a40dd86782220abf928fb63b0eec5ebe707a2d1142f32f72c519af6e276"], ["../a2-walking-bodies-001/athletic-cloth.glb", "3d6ef568dd64d6eba82c08629ba4d103136bd9c63afb38a2e4feb7e35e098cad"], ["../a2-walking-bodies-001/curvy-cloth.glb", "b9f695227aa4b10cd1a651a3fe7c3c48ca1c6d1f35349169c41f6a06673613e0"], ["../a2-walking-bodies-001/full-cloth.glb", "672548905016828d0377ca87f9e25a9bc67d4b45e4f660f6fd7860a4db887f12"], ["../a2-walking-bodies-001/mature-cloth.glb", "a18abbbfb0b178ab674a95b628904ba173b0e14561977537a30b5ab6b7058120"], ["../a2-walking-bodies-001/broad-cloth.glb", "49d634ab346f44c2b189854afa8c1768e796a3c8528d8090d7e151da60f281fb"]];
/* The six Training Wrap bodies (indexes 15 to 20) bring their own walk, cloth shapes and hands. With the composer they wear a head the player shapes; without it, the head they were drawn with. */
const A2={15:'slender',16:'athletic',17:'curvy',18:'full',19:'mature',20:'broad'},A2AT='https://bars-engine.vercel.app/foundry/composer/',A2LIVE='https://bars-engine.vercel.app/live/a2-walking-bodies-001/',STILL=matchMedia('(prefers-reduced-motion: reduce)').matches;let wrap=null;
/* the face each starts with, read from its drawing (kit character-studio/composer/a2) */
const A2LOOK={"15":{"t":6,"hair":12,"h":1,"tone":3,"iris":0,"eye":0,"lc":0,"lip":0.25,"jw":0.142,"jl":0.015,"jc":-0.087,"cw":0.378,"ch":-0.154,"cf":0.69,"by":0.007,"bt":0.145,"es":0.228,"eo":-0.037,"et":-0.35,"ed":-0.755,"deep":0,"warm":-0.5},"16":{"t":3,"hair":7,"h":1,"tone":3,"iris":0,"eye":0,"lc":0,"lip":0.1,"jw":-0.376,"jl":0.574,"jc":1.0,"cw":0.668,"ch":0.985,"cf":1.0,"by":-0.522,"bt":-0.4,"es":-0.436,"eo":-0.089,"et":0.279,"ed":-0.449,"deep":0.3,"warm":-0.5},"17":{"t":6,"hair":8,"h":1,"tone":3,"iris":0,"eye":0,"lc":0,"lip":0.25,"jw":0.45,"jl":0.2,"jc":-0.79,"cw":-0.131,"ch":0.941,"cf":0.509,"by":-0.069,"bt":-0.4,"es":0.25,"eo":0.34,"et":-0.036,"ed":-0.4,"deep":0.3,"warm":-0.5},"18":{"t":1,"hair":13,"h":1,"tone":4,"iris":0,"eye":1,"lc":0,"lip":0.25,"jw":0.7,"jl":-0.18,"jc":0.031,"cw":0.236,"ch":0.997,"cf":0.5,"by":-0.575,"bt":-0.3,"es":-0.2,"eo":0.0,"et":-0.3,"ed":-0.052,"deep":0.6,"warm":0.5},"19":{"t":7,"hair":12,"h":5,"tone":3,"iris":1,"eye":1,"lc":0,"lip":0.2,"jw":0.259,"jl":0.372,"jc":0.895,"cw":-0.044,"ch":0.361,"cf":0.44,"by":0.6,"bt":0.012,"es":-0.388,"eo":0.212,"et":-0.35,"ed":-0.8,"deep":0.3,"warm":-0.5},"20":{"t":5,"hair":7,"h":1,"tone":3,"iris":0,"eye":0,"lc":0,"lip":0.1,"jw":0.353,"jl":0.389,"jc":0.534,"cw":0.31,"ch":0.389,"cf":0.156,"by":0.166,"bt":-0.4,"es":0.063,"eo":-0.4,"et":-0.35,"ed":0.359,"deep":0,"warm":0}};
const $=id=>document.getElementById(id),canvas=$('c'),renderer=new T.WebGLRenderer({canvas,antialias:true});renderer.setPixelRatio(Math.min(devicePixelRatio,2));renderer.setClearColor(0x192622);const scene=new T.Scene(),camera=new T.PerspectiveCamera(36,1,.01,100),controls=new OrbitControls(camera,canvas);scene.add(new T.HemisphereLight(0xffffff,0x778888,2));const light=new T.DirectionalLight(0xffffff,2);light.position.set(2,3,4);scene.add(light);const loader=new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);let statureGroup=null;let hipMask=false;let rig=null,mixer=null,action=null,playing=false;const clock=new T.Clock();window.__PATSCENE={THREE:T,figs:{},play:()=>{if(action&&!playing)$('motion').click();return playing},bodyKey:()=>KEYS[+$('body').value],hasClip:()=>!!action};window.__ready=false;let sourceBytes,sourceHash,verified,root,meshes=[],center=new T.Vector3(),height=1,forward=new T.Vector3(0,0,1),right=new T.Vector3(1,0,0),generation=0,mask=false;
const KEYS=["female-warrior", "warrior", "sect-man-a", "sect-woman-b", "sect-woman-c", "door-elder-man", "door-young-woman", "door-broad-man", "village-tea", "village-joiner", "village-seed", "village-lamp", "village-gate", "village-road", "door-lean-man", "a2-slender", "a2-athletic", "a2-curvy", "a2-full", "a2-mature", "a2-broad"],DOOR=["tripo-female", "tripo-warrior", "sect-man-a", "sect-woman-b", "sect-woman-c", "door-elder-man", "door-young-woman", "door-broad-man", "village-tea", "village-joiner", "village-seed", "village-lamp", "village-gate", "village-road", "door-lean-man", "a2-slender", "a2-athletic", "a2-curvy", "a2-full", "a2-mature", "a2-broad"];
const BAKEIDLE={'female-warrior':'ual-tripo','warrior':'ual-tripo','sect-man-a':'ual-tripo','sect-woman-b':'ual-tripo','sect-woman-c':'ual-tripo','door-young-woman':'ual-tripo','door-broad-man':'ual-tripo','village-tea':'ual-tripo','village-joiner':'ual-tripo','village-seed':'ual-tripo','village-lamp':'ual-tripo','village-gate':'ual-tripo','village-road':'ual-tripo','door-lean-man':'ual-tripo'};// bodies with no clip of their own take the shared library idle (tickets cmxjqkebp and cmxjqkhpx, record glb-motion-check-002)
let HAIR=null;let HAIRKEY='own';/* The head composer (round 004): these bodies wear one shared head whose face and hair a player shapes. When its files cannot be reached, every body keeps the head it was made with. */
const CK={0:'female_warrior',2:'sect-man-a',3:'sect-woman-b',4:'sect-woman-c',6:'door-young-woman',7:'door-broad-man',15:'a2-slender',16:'a2-athletic',17:'a2-curvy',18:'a2-full',19:'a2-mature',20:'a2-broad'};let CM=null,CB={};
try{const m=await import('https://bars-engine.vercel.app/foundry/composer/composer.js');CB=m.BODIES;if(parent===window&&!new URLSearchParams(location.search).has('solo')){location.replace('https://bars-engine.vercel.app/commons/play/character-creator-room-001'+location.search);await new Promise(()=>{})}CM=await m.composer(T)}catch(e){console.warn('head composer not here yet',e.message)}
const shaped=i=>!!(CM&&CK[i]);let LOOK=null;const lookFor=i=>JSON.stringify(A2LOOK[i]?{...CM.fresh(A2LOOK[i].t),...A2LOOK[i]}:CM.fresh(CM.home[CK[i]]));
const bodyAsset=i=>{if(shaped(i))return['https://bars-engine.vercel.app/foundry/composer/'+CB[CK[i]].glb,CB[CK[i]].sha];const o=(HAIROPTS[i]||[]).find(h=>h[0]===HAIRKEY);return o?[o[3],o[4]]:assets[i]};
{const q=new URLSearchParams(location.search),c=q.get('char'),i=DOOR.indexOf(c)>=0?DOOR.indexOf(c):KEYS.indexOf(c);if(i>=0)$('body').value=String(i);const h=q.get('hair');if(h)HAIRKEY=h;}
let SHOE='none',shoeMesh=null;const SHOEKEYS={0:'female_warrior',1:'warrior',2:'sect-man-a',3:'sect-woman-b',4:'sect-woman-c',6:'door-young-woman-r2',7:'door-broad-man-r3',8:'village-tea',9:'village-joiner',10:'village-seed',11:'village-lamp',12:'village-gate',13:'village-road',14:'door-lean-man'},SHOES=[['none','As made','what this body came in'],['cloth-shoe','Cloth shoes','low, soft'],['leather-boot','Leather boots','ankle height']];
async function dressFeet(body,url){const g=await loader.loadAsync(url);let sh;g.scene.traverse(o=>{if(o.isSkinnedMesh)sh=o});const bs=sh.skeleton.bones.map(b=>body.skeleton.bones.find(x=>x.name===b.name));if(bs.includes(undefined))throw Error('footwear joint missing');g.scene.updateMatrixWorld(true);const geo=sh.geometry,own=new T.Skeleton(bs,sh.skeleton.bones.map(b=>b.matrixWorld.clone().invert().multiply(g.scene.matrixWorld)));const m=new T.SkinnedMesh(geo,sh.material);m.name='footwear';m.frustumCulled=false;m.bind(own,new T.Matrix4());body.parent.add(m);m.position.copy(body.position);m.quaternion.copy(body.quaternion);m.scale.copy(body.scale);return m}
async function setShoe(key){SHOE=key;if(shoeMesh){shoeMesh.parent&&shoeMesh.parent.remove(shoeMesh);shoeMesh.geometry.dispose();shoeMesh=null}const i=+$('body').value,f=SHOEKEYS[i];if(key!=='none'&&f&&meshes.length){try{shoeMesh=await dressFeet(meshes[0].o,'footwear/'+f+'__'+key+'.glb')}catch(e){SHOE='none';$('shoeNote').textContent='Shoes blocked: '+e.message}}drawShoes()}
function drawShoes(){const i=+$('body').value,ok=!!SHOEKEYS[i],box=$('shoeChoices');if(!box)return;$('shoeNote').textContent=ok?'Shoes are separate pieces that move with the feet.':'Shoes for this body are still being made.';box.innerHTML=SHOES.map(([k,l,n])=>'<button data-shoe="'+k+'" aria-pressed="'+(SHOE===k)+'"'+(ok||k==='none'?'':' disabled')+'>'+l+'<small>'+n+'</small></button>').join('');box.querySelectorAll('[data-shoe]').forEach(b=>b.onclick=()=>setShoe(b.dataset.shoe))}
const HEAD=()=>shaped(+$('body').value)?{mode:'composer',look:CM.get(),note:'one shared head, shaped by the player; draw it with /foundry/composer/composer.js'}:({mode:'own-tripo',hair:HAIRKEY,hairSha256:HAIRKEY==='own'?null:bodyAsset(+$('body').value)[1],note:'each body keeps the face it was made with; hair is its own or a drawn option made on that face'});
async function dressHead(root,token){const i=+$('body').value;if(!shaped(i)){if(CM)CM.unmount();return}CM.set(JSON.parse(LOOK||(LOOK=lookFor(i))));const o=await CM.mount(root,CK[i]);for(const m of meshes)if(m.o===o)m.original=o.material}
function drawHair(){const box=$('hairChoices');if(!box)return;const i=+$('body').value,opts=[['own','Own hair','as this body was made'],...(HAIROPTS[i]||[])];box.innerHTML=opts.map(([k,l,n])=>'<button data-hair="'+k+'" aria-pressed="'+(HAIRKEY===k)+'">'+l+'<small>'+n+'</small></button>').join('');box.querySelectorAll('[data-hair]').forEach(b=>b.onclick=async()=>{if(b.dataset.hair===HAIRKEY)return;HAIRKEY=b.dataset.hair;drawHair();await chooseBody(+$('body').value)})}drawHair();

const classify=n=>/Spine|Waist|Hip|Pelvis/.test(n)?'torso':/Clavicle/.test(n)?'shoulder':/Upperarm|Forearm|Elbow/.test(n)?'arm':/Head|Neck|Eye|Facial/.test(n)?'head':/Thigh|Calf|Knee|Foot|Toe/.test(n)?'leg':/Hand|Thumb|Index|Mid|Ring|Pinky/.test(n)?'hand':'other';
const colors={torso:0x16c6b2,shoulder:0xe8b44b,arm:0xd65353,head:0x5895ef,leg:0x74b75b,hand:0xab77db,other:0x888888};const vec=(a,i)=>new T.Vector3(a.getX(i),a.getY(i),a.getZ(i));function pose(dir){camera.position.copy(center).addScaledVector(dir,height*2.3).add(new T.Vector3(0,height*.12,0));controls.target.copy(center);controls.update()}
function compile(o){const g=o.geometry,pa=g.attributes.position,na=g.attributes.normal,si=g.attributes.skinIndex,sw=g.attributes.skinWeight,N=pa.count;const names=o.skeleton.bones.map(b=>b.name),bone=n=>{const b=o.skeleton.bones.find(b=>b.name===n);if(!b)throw Error('missing '+n);return b.getWorldPosition(new T.Vector3())};const up=bone('Spine02').sub(bone('Hip')).normalize(),lat=bone('L_Upperarm').sub(bone('R_Upperarm'));lat.addScaledVector(up,-lat.dot(up)).normalize();const dep=new T.Vector3().crossVectors(lat,up).normalize();if(lat.length()<.9||dep.length()<.9)throw Error('degenerate anatomical frame');const inv=o.matrixWorld.clone().invert(),linear=new T.Matrix3().setFromMatrix4(inv);const points=[],weights=[],local={chest:[],waist:[],hips:[],shoulders:[]},groups=[],weld=new Map(),c=new T.Vector3();let sum=0;
const hipOrigin=bone('L_Thigh').add(bone('R_Thigh')).multiplyScalar(.5),kneeOrigin=bone('L_Calf').add(bone('R_Calf')).multiplyScalar(.5),thighLength=Math.abs(hipOrigin.clone().sub(kneeOrigin).dot(up)),waistHeight=bone('Waist').sub(hipOrigin).dot(up);
if(thighLength<1e-5)throw Error('degenerate hip frame');
const hipEligible=[],oldHip=[];
for(let i=0;i<N;i++){const pt=vec(pa,i).applyMatrix4(o.matrixWorld);points.push(pt);const js=[si.getX(i),si.getY(i),si.getZ(i),si.getW(i)],ws=[sw.getX(i),sw.getY(i),sw.getZ(i),sw.getW(i)];const nm=js.map(j=>names[j]||'');groups.push(classify(nm[ws.indexOf(Math.max(...ws))]));weights.push(ws.reduce((s,w,k)=>s+(/Spine|Waist/.test(nm[k])?w:0),0));for(const [key,re] of Object.entries({chest:/^Spine0[12]$/,waist:/^Waist$/,hips:/^(Hip|Pelvis)$/,shoulders:/Clavicle/}))local[key].push(ws.reduce((s,w,k)=>s+(re.test(nm[k])?w:0),0));const z=pt.clone().sub(hipOrigin).dot(up),lower= -thighLength*.34,upper=Math.max(thighLength*.20,waistHeight+thighLength*.08),smooth=x=>{x=T.MathUtils.clamp(x,0,1);return x*x*(3-2*x)},band=smooth((z-lower)/(thighLength*.22))*smooth((upper-z)/(thighLength*.16));
const pw=local.hips[i],tw=ws.reduce((s,w,k)=>s+(/Thigh/.test(nm[k])?w:0),0),ww=ws.reduce((s,w,k)=>s+(/^Waist$/.test(nm[k])?w:0),0);oldHip.push(pw);hipEligible.push(band>0&&!['head','hand','arm','shoulder'].includes(groups[i])&&(pw+tw+ww)>.05);local.hips[i]=hipEligible[i]?band*T.MathUtils.clamp(pw+tw+ww*.35,0,1):0;
const key=pt.toArray().map(x=>Math.round(x*1e6)).join(',');if(!weld.has(key))weld.set(key,[]);weld.get(key).push(i)}
for(const ids of weld.values()){let w=ids.reduce((s,i)=>s+weights[i],0)/ids.length;if(ids.some(i=>['head','hand','arm','leg'].includes(groups[i])))w=0;for(const i of ids)weights[i]=w}for(let i=0;i<N;i++){sum+=weights[i];c.addScaledVector(points[i],weights[i])}if(sum<=0)throw Error('empty torso mask');c.divideScalar(sum);
for(const [key,arr] of Object.entries(local))for(const ids of weld.values()){let w=ids.reduce((s,i)=>s+arr[i],0)/ids.length;if(ids.some(i=>key==='hips'?!hipEligible[i]:['head','hand','arm','leg'].includes(groups[i])))w=0;for(const i of ids)arr[i]=w}
const p0=new Float32Array(N*3),n0=new Float32Array(N*3);for(let i=0;i<N;i++){vec(pa,i).toArray(p0,i*3);vec(na,i).toArray(n0,i*3)}const base=new T.BufferGeometry();base.setAttribute('position',new T.BufferAttribute(p0,3));base.setIndex(g.index.clone());base.computeVertexNormals();const bn=base.attributes.normal;const facePos=(g.morphAttributes.position||[]).slice(),faceDict={...o.morphTargetDictionary};g.morphAttributes.position=[];g.morphAttributes.normal=[];g.morphTargetsRelative=true;const report=[];
for(const [axis,amp,field,label] of [[lat,.28,weights,'TorsoWidth'],[dep,.30,weights,'TorsoDepth'],[lat,.24,local.chest,'ChestBreadth'],[lat,.24,local.waist,'WaistBreadth'],[lat,.32,local.hips,'HipBreadth'],[lat,.16,local.shoulders,'ShoulderContour']])for(const sign of [1,-1]){const delta=new Float32Array(N*3),dp=new Float32Array(p0),sums={};let affected=0,protectedDisplacement=0,peak=0,lo=Infinity,hi=-Infinity,lo2=Infinity,hi2=-Infinity;for(let i=0;i<N;i++){let t=T.MathUtils.clamp(label==='HipBreadth'?field[i]:(field[i]-.15)/.7,0,1);t=t*t*(3-2*t);const v=axis.clone().multiplyScalar(points[i].clone().sub(c).dot(axis)*amp*sign*t);const mag=v.length();sums[groups[i]]=(sums[groups[i]]||0)+mag;if(mag>1e-7)affected++;peak=Math.max(peak,mag);if(label==='HipBreadth'){if(!hipEligible[i])protectedDisplacement+=mag;if(hipEligible[i]&&field[i]>.15){const x=points[i].clone().sub(hipOrigin).dot(lat);lo=Math.min(lo,x);hi=Math.max(hi,x);lo2=Math.min(lo2,x+v.dot(lat));hi2=Math.max(hi2,x+v.dot(lat));}}else if(['head','hand','arm','leg'].includes(groups[i]))protectedDisplacement+=mag;v.applyMatrix3(linear).toArray(delta,i*3);for(let k=0;k<3;k++)dp[i*3+k]+=delta[i*3+k]}const tmp=new T.BufferGeometry();tmp.setAttribute('position',new T.BufferAttribute(dp,3));tmp.setIndex(g.index.clone());tmp.computeVertexNormals();const dn=new Float32Array(N*3);for(let i=0;i<N;i++){const original=new T.Vector3().fromArray(n0,i*3),n=vec(tmp.attributes.normal,i).sub(vec(bn,i)).add(original).normalize().sub(original);n.toArray(dn,i*3)}g.morphAttributes.position.push(new T.BufferAttribute(delta,3));g.morphAttributes.normal.push(new T.BufferAttribute(dn,3));report.push({axis:label,sign,affected,peak,hipWidthChange:label==='HipBreadth'&&hi>lo?(hi2-lo2)/(hi-lo)-1:null,displacement:Object.values(sums).reduce((a,b)=>a+b,0),regionSums:sums,torsoShare:(sums.torso||0)/(Object.values(sums).reduce((a,b)=>a+b,0)||1),protected:protectedDisplacement});tmp.dispose()}
base.dispose();for(const name of ['nose_width','chin_width','chin_projection','flame_identity_01','flame_identity_02','flame_identity_03']){const a=facePos[faceDict[name]];if(!a)continue;a.name=name;g.morphAttributes.position.push(a);g.morphAttributes.normal.push(new T.BufferAttribute(new Float32Array(N*3),3))}o.updateMorphTargets();const ca=new Float32Array(N*3);groups.forEach((k,i)=>new T.Color(colors[k]).toArray(ca,i*3));const mc=g.attributes.color;if(mc)for(let i=0;i<N;i++){ca[i*3]=mc.getX(i);ca[i*3+1]=mc.getY(i);ca[i*3+2]=mc.getZ(i)}g.setAttribute('color',new T.BufferAttribute(ca.slice(),3));const hc=new Float32Array(N*3);local.hips.forEach((w,i)=>new T.Color(0x30343b).lerp(new T.Color(0xe7b65b),w).toArray(hc,i*3));return {o,hipColors:hc,anatomyColors:ca,original:o.material,diagnostic:new T.MeshBasicMaterial({vertexColors:true,side:T.DoubleSide}),report,N,lat,dep}}
function apply(){for(const m of meshes){const values=['width','depth','chest','waist','hips','shoulders'].map(k=>+$(k).value/100);m.o.morphTargetInfluences.splice(0,12,...values.flatMap(v=>[Math.max(0,v),Math.max(0,-v)]));for(let i=0;i<Math.min(6,m.o.morphTargetInfluences.length-12);i++)m.o.morphTargetInfluences[12+i]=+ $('f'+i).value/100;m.o.geometry.attributes.color.array.set(hipMask?m.hipColors:m.anatomyColors);m.o.geometry.attributes.color.needsUpdate=true;m.o.material=(mask||hipMask)?m.diagnostic:m.original}}

function captureRig(ms,clips){
 const o=ms[0].o,bones=o.skeleton.bones,byName=new Map(bones.map(b=>[b.name,b]));const base=new Map(bones.map(b=>[b,b.position.clone()]));const required=['Hip','Spine02','L_Thigh','R_Thigh','L_Calf','R_Calf','L_Upperarm','R_Upperarm','L_Forearm','R_Forearm'];
 for(const n of required)if(!byName.has(n))throw Error('missing skeletal landmark '+n);
 const protector=byName.get('NeckTwist02'),head=byName.get('Head');
 if(!protector||!head||head.parent!==protector)throw Error('head protection hierarchy mismatch');
 const protectedBones=new Set();protector.traverse(b=>{if(b.isBone)protectedBones.add(b)});
 const pa=o.geometry.attributes.position,si=o.geometry.attributes.skinIndex,sw=o.geometry.attributes.skinWeight,headIndices=[];
 for(let i=0;i<pa.count;i++){const js=[si.getX(i),si.getY(i),si.getZ(i),si.getW(i)],ws=[sw.getX(i),sw.getY(i),sw.getZ(i),sw.getW(i)];let total=0;for(let k=0;k<4;k++)if(protectedBones.has(bones[js[k]]))total+=ws[k];if(total>=.999)headIndices.push(i)}
 return {o,bones,byName,base,protector,headIndices,rootScale:root.scale.clone(),floor:new T.Box3().setFromObject(root).min.y,clips};
}
const skeletalKeys=['height','legs','arms','trunk'];
function applyRig(){
 if(!rig)return;
 const {bones,base,byName,protector}=rig,values=Object.fromEntries(skeletalKeys.map(k=>[k,+$(k).value/100]));
 // Reset rest translations on every application; animation rotation remains independent.
 protector.matrixAutoUpdate=true;for(const b of bones)b.position.copy(base.get(b));
 const leg=1+values.legs*.12,arm=1+values.arms*.12,trunk=1+values.trunk*.10;
 for(const b of bones){const n=b.name;if(/^[LR]_(Calf|Foot)$/.test(n))b.position.multiplyScalar(leg);else if(/^[LR]_(Forearm|Hand)$/.test(n))b.position.multiplyScalar(arm);else if(/^(Waist|Spine01|Spine02)$/.test(n))b.position.multiplyScalar(trunk);}
 const stature=1+values.height*.15;
 root.scale.copy(rig.rootScale);
 
 statureGroup.scale.set(1,1,1);statureGroup.position.set(0,0,0);statureGroup.updateMatrixWorld(true);
 function headBounds(){const box=new T.Box3(),v=new T.Vector3();for(const i of rig.headIndices){rig.o.getVertexPosition(i,v);v.applyMatrix4(rig.o.matrixWorld);box.expandByPoint(v)}return rig.headIndices.length?box.getSize(new T.Vector3()):null}
 const measure=!playing, before=measure?headBounds():null;
 const desired=protector.matrixWorld.clone();
 const pivot=new T.Vector3().setFromMatrixPosition(desired);
 statureGroup.scale.set(1,stature,1);statureGroup.position.set(0,rig.floor*(1-stature),0);statureGroup.updateMatrixWorld(true);
 if(stature!==1){desired.setPosition(pivot.x,rig.floor+(pivot.y-rig.floor)*stature,pivot.z);protector.matrix.copy(protector.parent.matrixWorld.clone().invert().multiply(desired));protector.matrixAutoUpdate=false;protector.matrixWorldNeedsUpdate=true;statureGroup.updateMatrixWorld(true);}
 const after=measure?headBounds():null;
 const headError=before&&after?after.clone().sub(before).toArray():null;
 
 const world=n=>byName.get(n).getWorldPosition(new T.Vector3());
 $('proportions').textContent=JSON.stringify({legSegmentRatio:leg,armSegmentRatio:arm,torsoSegmentRatio:trunk,statureVerticalScale:stature,horizontalScale:1,depthScale:1,neutralFloorAnchor:rig.floor,headFullyProtectedVertices:rig.headIndices.length,headDimensionDelta:headError,thighToKnee:world('L_Thigh').distanceTo(world('L_Calf')),shoulderToElbow:world('L_Upperarm').distanceTo(world('L_Forearm')),hipToUpperSpine:world('Hip').distanceTo(world('Spine02'))},null,2);
}
for(const k of skeletalKeys)$(k).oninput=applyRig;
$('motion').onclick=()=>{if(!action){$('startup').textContent='No embedded animation in this source body';return}playing=!playing;if(playing)action.play();else{action.stop();applyRig()}$('motion').textContent=playing?'Stop animation':'Play embedded animation'};

async function load(){const token=++generation;window.__ready=false;$('startup').textContent='Loading and calibrating model…';verified=null;$('export').disabled=true;$('verify').disabled=true;$('status').textContent='Decoding and calibrating…';try{const [file,expected]=bodyAsset(+$('body').value),url=new URL(file,document.baseURI),res=await fetch(url);if(!res.ok)throw Error('HTTP '+res.status);const bytes=await res.arrayBuffer(),hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),v=>v.toString(16).padStart(2,'0')).join('');if(hash!==expected)throw Error('source hash mismatch');const gltf=await loader.parseAsync(bytes,url.href.replace(/[^/]+$/,''));if(token!==generation)return;sourceBytes=bytes;sourceHash=hash;verified=null;$('export').disabled=true;const next=gltf.scene,a2=A2[+$('body').value];/* the room is built for bodies one unit tall */if(a2){next.scale.setScalar(1/1.74);if(!shaped(+$('body').value))next.traverse(o=>{if(o.isMesh){const m=o.material;m.emissiveMap=m.map;m.emissive.set(0xffffff);m.emissiveIntensity=.42;m.color.setScalar(.62);m.roughness=1}})}next.updateMatrixWorld(true);const compiled=[];const extra=[];next.traverse(o=>{if(o.isSkinnedMesh&&!(a2&&/cloth/.test(o.name))){try{compiled.push(compile(o))}catch(e){if(/mask/.test(e.message)&&o.name!==''){extra.push(o.name)}else throw e}}});const tall=m=>{const g=m.o.geometry;g.computeBoundingBox();return g.boundingBox.max.y-g.boundingBox.min.y};compiled.sort((x,y)=>tall(y)-tall(x));if(!compiled.length)throw Error('no skinned mesh');if(!shaped(+$('body').value)&&!a2)try{await paintSkin(next,file,SKIN)}catch(e){console.error('skin paint blocked',e)}if(token!==generation)return;if(mixer)mixer.stopAllAction();playing=false;action=null;mixer=null;rig=null;if(statureGroup)scene.remove(statureGroup);root=next;meshes=compiled;statureGroup=new T.Group();statureGroup.add(root);scene.add(statureGroup);statureGroup.updateMatrixWorld(true);await dressHead(next,token);if(token!==generation)return;rig=captureRig(compiled,gltf.animations);let clips=gltf.animations,baked=false;wrap=null;if(a2){const own=shaped(+$('body').value),[W,HC,mv,bank]=await Promise.all([import(A2LIVE+'walk.js'),import('https://bars-engine.vercel.app/handcraft/handcraft.js'),fetch(own?A2AT+'bodies/a2-'+a2+'-clips.json':A2LIVE+a2+'-clips.json').then(r=>{if(!r.ok)throw Error('walk HTTP '+r.status);return r.json()}),import('https://bars-engine.vercel.app/handcraft/handcraft.js').then(h=>h.loadBank(a2,A2LIVE+'banks/'))]);if(token!==generation)return;wrap=W.rigUp(next,mv,HC,bank)}const bk=BAKEIDLE[KEYS[+$('body').value]];if(bk){try{const core=await import('https://bars-engine.vercel.app/live/sect-courts/foundry/core.js'),fig=core.stand(gltf,1.7,0),r=await core.bakeShared(fig,bk,['Idle_Loop']),idle=r.clips.find(c=>c.name==='Idle_Loop');if(idle){clips=[idle];baked=true}}catch(e){console.error('shared idle blocked',e);$('startup').textContent='Shared idle blocked: '+e.message}if(token!==generation)return}
if(clips.length){mixer=new T.AnimationMixer(root);action=mixer.clipAction(clips[0]);if(baked){playing=true;action.play()}}if(wrap){mixer=wrap.mixer;wrap.play('Walk_Loop');playing=true}$('motion').textContent=playing?'Stop animation':'Play embedded animation';const box=new T.Box3().setFromObject(root);center=box.getCenter(new T.Vector3());height=box.getSize(new T.Vector3()).y;$('verify').disabled=false;right=compiled[0].lat;forward=compiled[0].dep;pose(forward);apply();applyRig();window.__PATSCENE.figs={[KEYS[+$('body').value]]:root};window.__ready=true;$('startup').textContent='Model loaded • '+compiled[0].N+' vertices';$('status').textContent='Source SHA verified\n'+JSON.stringify(compiled.map(({N,report})=>({vertices:N,targets:report})),null,2)}catch(e){if(token===generation){$('startup').textContent='Model blocked: '+e.message;$('status').textContent='Blocked: '+e.stack}}}
$('body').onchange=load;for(const k of ['width','depth','chest','waist','hips','shoulders'])$(k).oninput=apply;$('reset').onclick=()=>{for(const k of ['width','depth','chest','waist','hips','shoulders',...skeletalKeys])$(k).value=0;apply();applyRig()};$('hipmask').onclick=()=>{hipMask=!hipMask;apply()};$('mask').onclick=()=>{hipMask=false;mask=!mask;apply()};$('front').onclick=()=>pose(forward);$('side').onclick=()=>pose(right);

const faceKeys=[],bodyKeys=["width","depth","chest","waist","hips","shoulders","height","legs","arms","trunk"];for(const k of faceKeys)$(k).oninput=apply;
$('random').onclick=()=>{for(const k of faceKeys)$(k).value=Math.round(Math.random()*200-100);apply()};$('faceReset').onclick=()=>{for(const k of faceKeys)$(k).value=0;apply()};
function cameraMode(face){if(!rig)return;const box=new T.Box3().setFromObject(root);center=box.getCenter(new T.Vector3());height=box.getSize(new T.Vector3()).y;if(face){const hp=rig.byName.get('Head').getWorldPosition(new T.Vector3()),v=new T.Vector3();let top=hp.y;for(const i of rig.headIndices){rig.o.getVertexPosition(i,v);v.applyMatrix4(rig.o.matrixWorld);if(v.y>top)top=v.y}{const bi=+$('body').value,T0=cameraMode.top||(cameraMode.top={}),rel=Math.max(top,box.max.y)-rig.floor;if(HAIRKEY==='own')T0[bi]=rel/height;top=rig.floor+Math.max(rel,(T0[bi]||0)*height)}const chin=rig.floor+height*.82,span=Math.max(top-chin,height*.1);center.copy(hp);center.y=(top+chin)/2;camera.position.copy(center).addScaledVector(forward,span*2.6+height*.12);controls.target.copy(center);controls.update()}else pose(forward)}
document.querySelectorAll('[data-step]').forEach(e=>e.onclick=()=>{document.querySelectorAll('.stage').forEach(p=>p.hidden=p.id!==e.dataset.step);document.querySelectorAll('[data-step]').forEach(b=>b.setAttribute('aria-pressed',String(b===e)));cameraMode(e.dataset.step==='face')});document.querySelectorAll('[data-choice]').forEach(e=>e.onclick=()=>{const f=$(e.dataset.choice);f.value=e.dataset.value;f.dispatchEvent(new Event('change'))});for(const k of ['nation','archetype'])$(k).onchange=()=>document.querySelectorAll('[data-choice='+k+']').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.value===$(k).value)));
const collect=k=>Object.fromEntries(Array.from(document.querySelectorAll('[data-expression='+k+']')).map(e=>[e.dataset.field,e.value||null]));
$('save').onclick=()=>{$('recipe').value=JSON.stringify({version:6,parts:'character-studio-006e/character-parts.json',body:{index:+$('body').value,key:KEYS[+$('body').value],door:DOOR[+$('body').value],sha256:assets[+$('body').value][1]},head:HEAD(),footwear:SHOE,skin:SKIN,identity:Object.fromEntries(['name','nation','archetype'].map(k=>[k,$(k).value])),face:Object.fromEntries(faceKeys.map(k=>[k,+$(k).value])),physique:Object.fromEntries(bodyKeys.map(k=>[k,+$(k).value])),expression:{voice:collect('voice'),diction:collect('diction')}})};
$('restore').onclick=async()=>{try{const q=JSON.parse($('recipe').value);if(![3,4,5,6].includes(q.version)||![...faceKeys,...bodyKeys].every(k=>Number.isInteger((q.face[k]??q.physique[k]))&&Math.abs(q.face[k]??q.physique[k])<=100))throw Error('Invalid recipe');const index=q.version>=4?Math.min(q.body.index,assets.length-1):0;const LEGACY={7:'c36e8ec45d6ec5266012e2896e29968fe2c7bcd83e516cb3ae1aeea1e04a0e4e',2:'b6b28a7481b3dd717660b3d564ef18115b8f7900664be40b96f4b1c5feec52e4'};if(!assets[index]||(q.version===6&&assets[index][1]!==q.body.sha256&&LEGACY[index]!==q.body.sha256))throw Error('Unknown body');$('body').value=index;HAIRKEY=(q.head&&q.head.hair&&(HAIROPTS[index]||[]).some(h=>h[0]===q.head.hair))?q.head.hair:'own';await chooseBody(index);if(sourceHash!==bodyAsset(index)[1])throw Error('Body load failed');for(const k of faceKeys)$(k).value=q.face[k];for(const k of bodyKeys)$(k).value=q.physique[k];for(const k of ['name','nation','archetype']){$(k).value=q.identity[k];$(k).dispatchEvent(new Event('change'))}for(const e of document.querySelectorAll('[data-expression]'))e.value=q.expression[e.dataset.expression][e.dataset.field]||'';apply();applyRig();if(q.footwear&&q.footwear!=='none')await setShoe(q.footwear);SKIN=TONES.some(t=>t[0]===q.skin)?q.skin:'made';if(!shaped(index)&&!A2[index])await paintSkin(root,bodyAsset(index)[0],SKIN)}catch(e){$('s').textContent=e.message}};
renderer.setAnimationLoop(()=>{renderer.setSize(canvas.clientWidth,canvas.clientHeight,false);camera.aspect=canvas.clientWidth/canvas.clientHeight;camera.updateProjectionMatrix();const dt=Math.min(clock.getDelta(),.05);if(wrap)wrap.tick(STILL?0:dt);else if(playing&&mixer){mixer.update(dt);applyRig()}window.__frame&&window.__frame(dt);controls.update();renderer.render(scene,camera)});async function chooseBody(i){if(+i===5)i=7; /* body 5 is Yun's alone */ const saved=Object.fromEntries(bodyKeys.map(k=>[k,$(k).value]));document.querySelectorAll('[data-body]').forEach(b=>b.disabled=true);$('body').value=i;$('s').textContent='Loading body…';await load();for(const k of bodyKeys)$(k).value=saved[k];if($('startup').textContent.startsWith('Model loaded')){apply();applyRig();} $('bodyValues').textContent='Retained settings: '+bodyKeys.map(k=>k+' '+$(k).value).join(' · ');document.querySelectorAll('[data-body]').forEach(b=>b.disabled=false);drawHair();{const keep=SHOE;SHOE='none';shoeMesh=null;if(keep!=='none'&&SHOEKEYS[i])await setShoe(keep);else drawShoes()}$('s').textContent=$('startup').textContent;for(const k of faceKeys)$(k).disabled=!!HAIR;$('random').disabled=!!HAIR;$('faceReset').disabled=!!HAIR;document.querySelectorAll('[data-body]').forEach(b=>b.setAttribute('aria-pressed',String(+b.dataset.body===i)));}document.querySelectorAll('[data-body]').forEach(b=>b.onclick=()=>{HAIRKEY='own';chooseBody(+b.dataset.body)});$('locks').innerHTML=bodyKeys.map(k=>'<label><input type=checkbox id="lock-'+k+'"> Lock '+k+'</label>').join('');$('randomBody').onclick=()=>{for(const k of bodyKeys)if(!$('lock-'+k).checked)$(k).value=Math.round(Math.random()*120-60);apply();applyRig()};const categories=['body','physique','face','nation','archetype','voice','diction'];$('categoryLocks').innerHTML=categories.map(k=>'<label><input type=checkbox id="category-'+k+'"> Lock '+k+'</label>').join('');const locked=k=>$('category-'+k).checked;const pick=a=>a[Math.floor(Math.random()*a.length)];const roll=()=>Math.round(Math.random()*120-60);function option(e){return pick(Array.from(e.options).map(o=>o.value).filter(Boolean))}
function generateRecipe(){const index=locked('body')?+$('body').value:[...assets.keys()].filter(n=>n!==5&&!A2[n])[Math.floor(Math.random()*(assets.length-7))];return {version:6,parts:'character-studio-006e/character-parts.json',body:{index,key:KEYS[index],door:DOOR[index],sha256:assets[index][1]},head:HEAD(),identity:{name:$('name').value,nation:locked('nation')?$('nation').value:option($('nation')),archetype:locked('archetype')?$('archetype').value:option($('archetype'))},face:Object.fromEntries(faceKeys.map(k=>[k,locked('face')?+$(k).value:roll()])),physique:Object.fromEntries(bodyKeys.map(k=>[k,locked('physique')||$('lock-'+k).checked?+$(k).value:roll()])),expression:Object.fromEntries(['voice','diction'].map(k=>[k,Object.fromEntries(Array.from(document.querySelectorAll('[data-expression='+k+']')).map(e=>[e.dataset.field,locked(k)?e.value||null:option(e)]))]))}}
$('randomAll').onclick=async()=>{const b=$('randomAll');b.disabled=true;try{$('recipe').value=JSON.stringify(generateRecipe());await $('restore').onclick()}finally{b.disabled=false}};$('batchPopulation').onclick=()=>{$('population').value=JSON.stringify(Array.from({length:25},(_,i)=>{const r=generateRecipe();r.identity.name='Inhabitant '+String(i+1).padStart(2,'0');return r}),null,2)};chooseBody(+$('body').value||0);
/* ===== Creator room 001: the immersive shell over the 006E engine. =====
   @ui-bible global-user-ui-bible-living-grammar-010-mobile-author-refine-001  no scrolling, the figure stays in view, cards are things
   @ui-bible global-user-ui-bible-living-hand-inheritance-01-hand-semantics-bar-001  try on, undo, keep are separate acts
   @ui-bible global-user-ui-bible-v0-1  44px+ targets, keyboard parity, reduced motion, plain words
   Runs in the engine's module scope: it drives the same controls the 006E form used (body, hair, shoes, physique). */
const CR=(()=>{
const BODIES=[[15,'Training Wrap, slender','tripo-female'],[16,'Training Wrap, athletic','tripo-female'],[17,'Training Wrap, curvy','tripo-female'],[18,'Training Wrap, full','tripo-female'],[19,'Training Wrap, mature','tripo-female'],[20,'Training Wrap, broad','tripo-female'],[2,'Sect cultivator, man','sect-man-a'],[4,'Sect cultivator, pale hair','sect-woman-c'],[3,'Sect cultivator, headband','sect-woman-b'],[0,'Warrior, woman','tripo-female'],[1,'Warrior, topknot','tripo-warrior'],[14,'Lean man, topknot','door-lean-man'],[6,'Young woman, dark curls','door-young-woman'],[7,'Broad man, shaved head','door-broad-man'],[8,'Tea keeper, woman','village-tea'],[9,'Joiner, bearded man','village-joiner'],[10,'Seed keeper, young woman','village-seed'],[11,'Lamp keeper, elder man','village-lamp'],[12,'Gate keeper, woman','village-gate'],[13,'Road walker, man','village-road']];
const STANCES=[['made','As made',{}],['slight','Slighter',{width:-60,chest:-50,shoulders:-45,waist:-40,hips:-30}],['sturdy','Sturdy',{width:60,chest:55,shoulders:55,waist:40,hips:40}],['long','Tall and long',{height:60,legs:80,arms:60,trunk:60,width:-15}]];
const STEPS=[
 {id:'body',frame:'far',title:'Choose a body',line:'Stand before the mirror. Which body feels like yours?'},
 {id:'build',frame:'far',title:'Choose a build',line:'How do you carry yourself?'},
 {id:'skin',frame:'bust',title:'Choose your skin',line:'Pick the skin that looks like yours. It covers your face, neck and hands.'},
 {id:'shape',frame:'face',title:'Shape your face',line:'Start from a face, then pull it into your own.',only:b=>shaped(b)},
 {id:'face',frame:'face',title:'Choose your hair',line:'Your face stays as it was made. Pick how your hair falls.'},
 {id:'feet',frame:'feet',title:'Choose footwear',line:'Shoes go on over what this body came in.'},
 {id:'came',frame:'far',title:'Why did you come here?',line:'What are you feeling as you arrive? Pick every one that fits.'},
 {id:'why',frame:'far',title:'What do you hope to leave with?',line:'How do you want to feel on the way out? Pick every one that fits.'}];
/* Both answers use the feelings of emotional alchemy, from the one list the cultivation cards use. */
const FEEL={came:'dissatisfied',why:'satisfied'},feel={came:[],why:[]};
const picked=id=>feel[id].map(k=>FEELINGS.find(f=>f.state===FEEL[id]&&f.id===k));
const ZONE_STEP={head:'face',torso:'build',feet:'feet'};
const q=new URLSearchParams(location.search);
const reduce=matchMedia('(prefers-reduced-motion: reduce)').matches;
const ui=id=>document.getElementById(id);
let glideStart=0,glideFrom=null,stepI=0,committed={body:+(q.get('body')||2),hair:'own',stance:'made',shoe:'none',skin:'made'},pending={...committed},busy=false,goal=null,glide=0,halo=null,haloT=0,ready=false;
const cur=()=>STEPS[stepI],open=(b=pending.body)=>STEPS.filter(s=>!s.only||s.only(b));
let D=null;const lookNow=()=>shaped(+$('body').value)?JSON.stringify(CM.get()):null;
const HEX=k=>{const t=TONES.find(x=>x[0]===k);return t?[1,3,5].map(i=>parseInt(t[1].slice(i,i+2),16)):null};
const walker=k=>'https://bars-engine.vercel.app/live/patreon-guide/sprites/tall/'+k+'.png';
const thumbBase='https://bars-engine.vercel.app/live/character-creator-room-001/thumbs/';
const shortHair=l=>l.replace(/, new head$/,'').replace(/ \(.*\)$/,'');

/* ---------- the room ---------- */
const room=new T.Group();scene.add(room);
function tex(w,h,draw){const c=document.createElement('canvas');c.width=w;c.height=h;draw(c.getContext('2d'),w,h);const t=new T.CanvasTexture(c);t.colorSpace=T.SRGBColorSpace;t.anisotropy=4;return t}
function rnd(s){let x=s;return()=>(x=(x*16807)%2147483647)/2147483647}
function buildRoom(){
 for(const o of [...scene.children])if(o.isLight)scene.remove(o);
 scene.background=new T.Color(0x1d1410);scene.fog=new T.Fog(0x1d1410,3.2,7.5);
 renderer.toneMapping=T.ACESFilmicToneMapping;renderer.toneMappingExposure=.92;
 scene.add(new T.HemisphereLight(0xffe2b8,0x3b2a22,.85));
 const key=new T.DirectionalLight(0xfff0dc,1.25);key.position.set(1.4,2.4,3.2);key.name='key';room.add(key);room.add(key.target);
 const rim=new T.DirectionalLight(0xffc27a,.8);rim.position.set(-2.4,1.6,-2);room.add(rim);
 const R=rnd(7);
 const wood=tex(512,512,(g,w,h)=>{g.fillStyle='#6b4a30';g.fillRect(0,0,w,h);for(let i=0;i<8;i++){const y=i*h/8;g.fillStyle='hsl(28 '+(32+R()*10)+'% '+(26+R()*10)+'%)';g.fillRect(0,y,w,h/8-2);g.fillStyle='#2a1a10';g.fillRect(0,y+h/8-2,w,2);for(let j=0;j<40;j++){g.fillStyle='rgba(40,22,10,'+R()*.18+')';g.fillRect(R()*w,y+R()*h/8,20+R()*80,1)}}});
 wood.wrapS=wood.wrapT=T.RepeatWrapping;wood.repeat.set(3,3);
 const floor=new T.Mesh(new T.PlaneGeometry(8,8),new T.MeshStandardMaterial({map:wood,roughness:.8}));floor.rotation.x=-Math.PI/2;room.add(floor);
 const rugT=tex(512,512,(g,w,h)=>{g.clearRect(0,0,w,h);const c=w/2;const ring=(r,col)=>{g.fillStyle=col;g.beginPath();g.arc(c,c,r,0,7);g.fill()};ring(250,'#2c1b14');ring(240,'#7b2f26');ring(212,'#c9a05a');ring(206,'#5a2420');ring(150,'#c9a05a');ring(145,'#3d2a22');g.strokeStyle='rgba(201,160,90,.7)';g.lineWidth=2;for(let i=0;i<16;i++){const a=i*Math.PI/8;g.beginPath();g.moveTo(c+Math.cos(a)*40,c+Math.sin(a)*40);g.lineTo(c+Math.cos(a)*140,c+Math.sin(a)*140);g.stroke()}g.beginPath();g.arc(c,c,34,0,7);g.stroke()});
 const rug=new T.Mesh(new T.CircleGeometry(.62,64),new T.MeshStandardMaterial({map:rugT,transparent:true,roughness:1}));rug.rotation.x=-Math.PI/2;rug.position.y=.004;room.add(rug);
 const wallT=tex(512,512,(g,w,h)=>{const gr=g.createLinearGradient(0,0,0,h);gr.addColorStop(0,'#4a3626');gr.addColorStop(1,'#6a4d36');g.fillStyle=gr;g.fillRect(0,0,w,h);for(let i=0;i<500;i++){g.fillStyle='rgba(255,226,180,'+R()*.04+')';g.fillRect(R()*w,R()*h,2+R()*30,1)}g.fillStyle='#2b1c12';for(const x of [0,170,340,500])g.fillRect(x,0,12,h);g.fillRect(0,h-40,w,40)});
 wallT.wrapS=wallT.wrapT=T.RepeatWrapping;wallT.repeat.set(3,1.2);
 const wall=new T.Mesh(new T.PlaneGeometry(8,3.2),new T.MeshStandardMaterial({map:wallT,roughness:.95}));wall.position.set(0,1.6,-2.1);room.add(wall);
 const winT=tex(512,640,(g,w,h)=>{const gr=g.createLinearGradient(0,0,0,h);gr.addColorStop(0,'#ffd9a0');gr.addColorStop(.55,'#f2a65c');gr.addColorStop(1,'#a85d3a');g.fillStyle=gr;g.fillRect(0,0,w,h);g.fillStyle='rgba(60,40,70,.5)';g.beginPath();g.moveTo(0,h*.8);g.lineTo(w*.25,h*.55);g.lineTo(w*.5,h*.75);g.lineTo(w*.8,h*.45);g.lineTo(w,h*.7);g.lineTo(w,h);g.lineTo(0,h);g.fill();g.fillStyle='#2b1a10';const n=6;for(let i=0;i<=n;i++){g.fillRect(i*w/n-5,0,10,h)}for(let j=0;j<=8;j++)g.fillRect(0,j*h/8-5,w,10);g.fillRect(0,0,w,18);g.fillRect(0,h-18,w,18);g.fillRect(0,0,18,h);g.fillRect(w-18,0,18,h)});
 const win=new T.Mesh(new T.PlaneGeometry(1.5,1.9),new T.MeshBasicMaterial({map:winT}));win.position.set(-.55,1.45,-2.08);room.add(win);
 const winLight=new T.PointLight(0xffb36a,1.2,5.5,1.6);winLight.position.set(-.4,1.5,-1.5);room.add(winLight);
 const banT=tex(256,512,(g,w,h)=>{g.fillStyle='#3a2a52';g.fillRect(0,0,w,h);g.strokeStyle='#c9a05a';g.lineWidth=6;g.strokeRect(10,10,w-20,h-20);g.lineWidth=4;g.beginPath();g.arc(w/2,h*.38,60,0,7);g.stroke();g.beginPath();g.moveTo(w/2-40,h*.38+30);g.bezierCurveTo(w/2-70,h*.38-40,w/2+60,h*.38-60,w/2+30,h*.38+10);g.stroke();g.fillStyle='#c9a05a';g.fillRect(0,0,w,14);g.beginPath();g.moveTo(10,h-10);g.lineTo(w/2,h-70);g.lineTo(w-10,h-10);g.fill()});
 const ban=new T.Mesh(new T.PlaneGeometry(.55,1.2),new T.MeshStandardMaterial({map:banT,roughness:1,side:T.DoubleSide}));ban.position.set(-1.65,1.75,-2.05);room.add(ban);
 const rod=new T.Mesh(new T.CylinderGeometry(.015,.015,.7,8),new T.MeshStandardMaterial({color:0xb8914a,metalness:.6,roughness:.4}));rod.rotation.z=Math.PI/2;rod.position.set(-1.65,2.37,-2.03);room.add(rod);
 /* the mirror: brass frame, dark glass with the four builds drawn in it */
 const mirT=tex(256,512,(g,w,h)=>{const gr=g.createLinearGradient(0,0,w,h);gr.addColorStop(0,'#2c3a42');gr.addColorStop(.5,'#46565c');gr.addColorStop(1,'#222c34');g.fillStyle=gr;g.fillRect(0,0,w,h);g.fillStyle='rgba(235,220,190,.55)';const fig=(cx,cy,s,wd)=>{g.beginPath();g.arc(cx,cy-s*.42,s*.07,0,7);g.fill();g.beginPath();g.roundRect(cx-s*wd,cy-s*.32,s*wd*2,s*.36,s*.05);g.fill();g.fillRect(cx-s*wd*.6,cy+s*.02,s*wd*.5,s*.36);g.fillRect(cx+s*wd*.1,cy+s*.02,s*wd*.5,s*.36)};fig(w/2,70,100,.1);fig(w/2,190,100,.13);fig(w/2,310,100,.2);fig(w/2,430,100,.16)});
 const mir=new T.Group();mir.position.set(1.55,1.1,-2.0);room.add(mir);
 const glass=new T.Mesh(new T.PlaneGeometry(.62,1.5),new T.MeshStandardMaterial({map:mirT,roughness:.25,metalness:.2}));mir.add(glass);
 const brass=new T.MeshStandardMaterial({color:0xb8914a,metalness:.7,roughness:.35});
 for(const [x,y,w,h] of [[-.34,0,.07,1.64],[.34,0,.07,1.64],[0,.79,.75,.07],[0,-.79,.75,.07]]){const b=new T.Mesh(new T.BoxGeometry(w,h,.06),brass);b.position.set(x,y,.02);mir.add(b)}
 const arch=new T.Mesh(new T.TorusGeometry(.17,.035,8,24,Math.PI),brass);arch.position.set(0,.82,.02);mir.add(arch);
 /* lantern on a cord, a low table, a pot */
 const lan=new T.Group();lan.position.set(.55,2.05,-1.6);room.add(lan);
 const cord=new T.Mesh(new T.CylinderGeometry(.004,.004,.9,6),new T.MeshBasicMaterial({color:0x2b1c12}));cord.position.y=.45;lan.add(cord);
 const paper=new T.Mesh(new T.CylinderGeometry(.11,.11,.26,16,1,true),new T.MeshBasicMaterial({color:0xffc27a,side:T.DoubleSide}));lan.add(paper);
 for(const y of [.13,-.13]){const cap=new T.Mesh(new T.CylinderGeometry(.12,.12,.03,16),new T.MeshStandardMaterial({color:0x2b1c12}));cap.position.y=y;lan.add(cap)}
 const lanLight=new T.PointLight(0xffa84f,1.4,4.8,1.7);lanLight.position.set(0,0,.1);lan.add(lanLight);
 const tab=new T.Group();tab.position.set(-1.25,0,-1.5);room.add(tab);
 const top=new T.Mesh(new T.BoxGeometry(.8,.05,.45),new T.MeshStandardMaterial({color:0x5a3b25,roughness:.8}));top.position.y=.46;tab.add(top);
 for(const [x,z] of [[-.34,-.17],[.34,-.17],[-.34,.17],[.34,.17]]){const l=new T.Mesh(new T.BoxGeometry(.05,.46,.05),new T.MeshStandardMaterial({color:0x3d2918}));l.position.set(x,.23,z);tab.add(l)}
 const book=(x,z,c,r)=>{const b=new T.Mesh(new T.BoxGeometry(.2,.04,.14),new T.MeshStandardMaterial({color:c,roughness:.9}));b.position.set(x,.5+(r||0),z);b.rotation.y=(x+z)*.7;tab.add(b)};book(-.18,0,0x7b2f26);book(-.18,0,0x2f4a3c,.04);book(.05,.05,0x3a2a52);
 const scroll=new T.Mesh(new T.CylinderGeometry(.025,.025,.26,10),new T.MeshStandardMaterial({color:0xe4d3ae}));scroll.rotation.z=Math.PI/2;scroll.position.set(.22,.52,-.05);tab.add(scroll);
 const pot=new T.Mesh(new T.CylinderGeometry(.1,.07,.16,14),new T.MeshStandardMaterial({color:0x7a4a2b,roughness:.9}));pot.position.set(1.3,.08,-1.4);room.add(pot);
 for(let i=0;i<14;i++){const l=new T.Mesh(new T.ConeGeometry(.04,.34+R()*.2,5),new T.MeshStandardMaterial({color:0x2f6a3c,roughness:.8}));const a=R()*6.28,t=.15+R()*.35;l.position.set(1.3+Math.cos(a)*.05,.28,-1.4+Math.sin(a)*.05);l.rotation.set(Math.sin(a)*t,0,-Math.cos(a)*t);room.add(l)}
 /* halo: where the pick lands, a soft light on the figure */
 const ht=tex(128,128,(g,w,h)=>{const gr=g.createRadialGradient(64,64,4,64,64,62);gr.addColorStop(0,'rgba(255,226,150,.95)');gr.addColorStop(.5,'rgba(230,180,90,.35)');gr.addColorStop(1,'rgba(230,180,90,0)');g.fillStyle=gr;g.fillRect(0,0,w,h)});
 halo=new T.Sprite(new T.SpriteMaterial({map:ht,transparent:true,depthTest:false,blending:T.AdditiveBlending,opacity:0}));halo.renderOrder=9;scene.add(halo);
}
function placeRoom(){if(!root)return;const box=new T.Box3().setFromObject(root);const c=box.getCenter(new T.Vector3());room.position.set(c.x,box.min.y,c.z);room.rotation.y=Math.atan2(forward.x,forward.z);const k=room.children.find(o=>o.name==='key');if(k)k.target.position.set(0,1,0)}

/* ---------- camera framings ---------- */
function goalFor(kind){
 const pp=camera.position.clone(),tt=controls.target.clone();
 const box=new T.Box3().setFromObject(root);center=box.getCenter(new T.Vector3());height=box.getSize(new T.Vector3()).y;
 let g;
 if(kind==='face'&&shaped(+$('body').value)&&CM.mounted()){const m=CM.middle();g={tgt:m.p,pos:m.p.clone().addScaledVector(forward,m.unit*365*m.wide)}}else if(kind==='face'){cameraMode(true);g={pos:camera.position.clone(),tgt:controls.target.clone()}}
 else if(kind==='bust'){cameraMode(true);const d=new T.Vector3(0,height*.12,0);g={pos:camera.position.clone().sub(d),tgt:controls.target.clone().sub(d)};g.pos=g.tgt.clone().add(g.pos.clone().sub(g.tgt).multiplyScalar(1.5))}
 else if(kind==='feet'){const t=new T.Vector3(center.x,box.min.y+height*.1,center.z);g={tgt:t,pos:t.clone().addScaledVector(forward,height*1.05).add(new T.Vector3(0,height*.24,0))}}
 else{cameraMode(false);g={pos:camera.position.clone(),tgt:controls.target.clone()}}
 camera.position.copy(pp);controls.target.copy(tt);controls.update();
 const H=canvas.clientHeight,vis=Math.max(120,H-ui('tray').getBoundingClientRect().height-ui('guide').getBoundingClientRect().bottom);
 const k=Math.max(1,(kind==='far'?.8:kind==='feet'?1.05:1.25)*H/vis);g.pos=g.tgt.clone().add(g.pos.clone().sub(g.tgt).multiplyScalar(k));return g}
function frameTo(kind,snap){if(!root)return;goal=goalFor(kind);if(snap||reduce){camera.position.copy(goal.pos);controls.target.copy(goal.tgt);goal=null;glide=0}else{glide=1;glideStart=performance.now();glideFrom={pos:camera.position.clone(),tgt:controls.target.clone()}};controls.autoRotate=(kind==='far'&&!!FEEL[cur().id]&&!reduce);controls.autoRotateSpeed=1.2}
function pulse(anchor){if(!halo||!anchor)return;halo.position.copy(anchor);halo.scale.setScalar(height*.5);haloT=1.2}
function anchors(){if(!rig)return null;const get=n=>{const b=rig.byName.get(n);return b?b.getWorldPosition(new T.Vector3()):null};const head=get('Head'),sp=get('Spine02'),lf=get('L_Foot'),rf=get('R_Foot');if(!head||!sp)return null;const feet=lf&&rf?lf.clone().add(rf).multiplyScalar(.5):sp.clone().setY(room.position.y+height*.04);head.y+=height*.03;return{head,torso:sp,feet}}
const MARKS={head:['Change face and hair','Face'],torso:['Change build','Build'],feet:['Change footwear','Feet']};

// Fingers: the shared Idle_Loop closes the hands hard. On bodies whose finger skin tears at that bend, ease the fingers back toward the bind pose.
const RELAX_BY={7:.4,8:.2,9:.4};let relaxFor=null,relaxList=[];
function relaxFingers(){const RELAX=RELAX_BY[+$('body').value];if(!root||RELAX===undefined)return;
 if(relaxFor!==root){relaxFor=root;relaxList=[];let sk=null;root.traverse(o=>{if(o.isSkinnedMesh&&!sk)sk=o});if(!sk)return;const bs=sk.skeleton.bones,bi=sk.skeleton.boneInverses,W=bs.map((b,i)=>bi[i].clone().invert());
  bs.forEach((b,i)=>{if(!/^[LR]_(Thumb|Index|Mid|Ring|Pinky)\d$/.test(b.name))return;const pi=bs.indexOf(b.parent);const L=pi>=0?W[pi].clone().invert().multiply(W[i]):W[i].clone();const q=new T.Quaternion();L.decompose(new T.Vector3(),q,new T.Vector3());relaxList.push([b,q])})}
 for(const [b,q] of relaxList)b.quaternion.slerp(q,1-RELAX)}
// Legs: the shared Idle_Loop is a fighter's stance, one foot turned out sideways. In the mirror each body stands on the legs it was made
// with; the breathing above the hips stays.
let legsFor=null,legs=null;
function plantLegs(){if(wrap||!playing||!root||!rig)return;
 if(legsFor!==root){legsFor=root;legs=[];const sk=rig.o.skeleton,bs=sk.bones,W=bs.map((b,i)=>sk.boneInverses[i].clone().invert());
  bs.forEach((b,i)=>{if(!/^(Hip|Pelvis|[LR]_(Thigh|Calf|Foot|Toe).*)$/.test(b.name))return;const pi=bs.indexOf(b.parent),q=new T.Quaternion();(pi>=0?W[pi].clone().invert().multiply(W[i]):W[i].clone()).decompose(new T.Vector3(),q,new T.Vector3());if(pi>=0)legs.push([b,q])})}
 for(const [b,q] of legs)b.quaternion.copy(q)}
/* the shared idle looks down like a fighter; before the mirror a player looks at themself */
let neckFor=null,neck=null;const lq=new T.Quaternion(),lw=new T.Quaternion(),lr=new T.Quaternion();
function lookUp(){if(wrap||!playing||!root||!rig||!shaped(+$('body').value))return;if(neckFor!==root){neckFor=root;neck=[];const sk=rig.o.skeleton;for(const [n,w] of [['NeckTwist01',.4],['NeckTwist02',.6],['Head',.88]]){const i=sk.bones.findIndex(b=>b.name===n);if(i<0)continue;const q=new T.Quaternion();sk.boneInverses[i].clone().invert().decompose(new T.Vector3(),q,new T.Vector3());neck.push([sk.bones[i],q,w])}}rig.o.getWorldQuaternion(lr);for(const [b,q,w] of neck){b.parent.updateWorldMatrix(true,false);b.parent.getWorldQuaternion(lw);b.quaternion.slerp(lq.copy(lw).invert().multiply(lr).multiply(q),w)}}
function frame(dt){
 plantLegs();relaxFingers();lookUp();if(CM&&CM.mounted()){CM.tick()}
 const W=canvas.clientWidth,H=canvas.clientHeight,tray=ui('tray').getBoundingClientRect().height,gd=ui('guide').getBoundingClientRect().bottom;
 camera.setViewOffset(W,H,0,(tray-gd)/2,W,H);
 if(goal){const t=Math.min(1,(performance.now()-glideStart)/900),e=t*t*(3-2*t);camera.position.lerpVectors(glideFrom.pos,goal.pos,e);controls.target.lerpVectors(glideFrom.tgt,goal.tgt,e);if(t>=1)goal=null}
 if(haloT>0){haloT=Math.max(0,haloT-dt);const a=Math.min(1,haloT/1.2);halo.material.opacity=.15+.75*Math.sin(Math.min(1,a*1.4)*Math.PI*.5)*a}else if(halo)halo.material.opacity=0;
 const a=anchors();if(a){for(const [z,v] of Object.entries(a)){const el=ui('mark-'+z);if(!el)continue;const p=v.clone().project(camera);const x=(p.x*.5+.5)*W,y=(-p.y*.5+.5)*H;const on=p.z<1&&x>24&&x<W-24&&y>gd+24&&y<H-tray-12;el.style.opacity=on?'1':'0';el.style.pointerEvents=on?'auto':'none';el.style.transform='translate('+(Math.min(W-30,x+(z==='head'&&cur().frame==='face'?100:88))-24)+'px,'+(y-24-(z==='head'?(cur().frame==='face'?90:10):0))+'px)'}}
}
{const f0=frame;frame=dt=>{f0(dt);if(D&&CM&&CM.mounted())D.frame()}}
window.__frame=frame;

/* ---------- state: try on, undo, keep ---------- */
function snapshot(){return{body:+$('body').value,hair:HAIRKEY,stance:pending.stance,shoe:SHOE,skin:SKIN,look:lookNow()}}
const STANCEKEYS=()=>bodyKeys;
function setStance(id){const s=STANCES.find(x=>x[0]===id)||STANCES[0];for(const k of bodyKeys)$(k).value=s[2][k]||0;apply();applyRig();pending.stance=s[0]}
async function applyState(st,anchorKey){
 busy=true;paint();
 try{
  const curBody=+$('body').value;
  const tone=st.skin||'made',retone=tone!==SKIN;SKIN=tone;
  if(shaped(st.body)){const sk=HEX(tone);if(st.body!==curBody){const k=st.look&&touched?JSON.parse(st.look):JSON.parse(lookFor(st.body));if(sk)k.sk=sk;else delete k.sk;LOOK=JSON.stringify(k)}else{const k=JSON.parse(st.look||lookNow());if(retone){if(sk)k.sk=sk;else delete k.sk}CM.set(k)}}
  if(st.body!==curBody||st.hair!==HAIRKEY){const cp=camera.position.clone(),ct=controls.target.clone();HAIRKEY=st.body!==curBody?'own':st.hair;await chooseBody(st.body);placeRoom();camera.position.copy(cp);controls.target.copy(ct);controls.update()}
  else if(retone&&!shaped(curBody)&&!A2[curBody])await paintSkin(root,bodyAsset(curBody)[0],SKIN);
  if(st.stance!==pending.stance||st.body!==curBody)setStance(st.stance);
  if(st.shoe!==SHOE&&SHOEKEYS[+$('body').value])await setShoe(st.shoe);
  pending={body:+$('body').value,hair:HAIRKEY,stance:st.stance,shoe:SHOE,skin:SKIN,look:lookNow()};
  if(st.body!==curBody)frameTo(cur().frame,false);
  const a=anchors();if(a&&anchorKey)pulse(a[anchorKey]);
 }catch(e){ui('line').textContent='Loading failed: '+e.message}
 busy=false;paint();
}
let touched=false,chain=Promise.resolve();
const run=(st,anchor)=>chain=chain.then(()=>applyState(st,anchor));

/* ---------- cards ---------- */
function cardsFor(id){
 const b=pending.body;
 if(id==='body')return BODIES.map(([i,l,k])=>({id:i,label:l,img:A2[i]?'https://bars-engine.vercel.app/foundry/creator-room/thumbs/body-'+i+'.jpg':thumbBase+'body-'+i+'.jpg',fallback:walker(k),sel:pending.body===i,pick:()=>run({...pending,body:i,hair:'own'},'torso')}));
 if(A2[b]&&id==='build')return STANCES.slice(0,1).map(([k,l])=>({id:k,label:l,svg:k,sel:true,pick:()=>{}}));
 if(A2[b]&&id==='skin'&&!shaped(b))return[{id:'made',label:'As made',svg:'made',sel:true,pick:()=>{}}];
 if(id==='build')return STANCES.map(([k,l])=>({id:k,label:l,svg:k,sel:pending.stance===k,pick:()=>run({...pending,stance:k},'torso')}));
 if(id==='skin')return[['made'],...TONES].map(([k,c])=>({id:k,label:k==='made'?'As made':'Tone '+k,tone:c,svg:c?'':'made',sel:pending.skin===k,pick:()=>run({...pending,skin:k},'head')}));
 if(FEEL[id])return FEELINGS.filter(f=>f.state===FEEL[id]).map(f=>({id:f.id,label:f.label,el:f.element,sel:feel[id].includes(f.id),pick:()=>{const a=feel[id],i=a.indexOf(f.id);i<0?a.push(f.id):a.splice(i,1);paint()}}));
 if(id==='face'){const opts=[['own','Own hair'],...(HAIROPTS[b]||[]).map(h=>[h[0],shortHair(h[1])])];return opts.map(([k,l])=>({id:k,label:l,img:thumbBase+'face-'+b+'-'+k+'.jpg',fallback:thumbBase+'body-'+b+'.jpg',sel:pending.hair===k,pick:()=>run({...pending,hair:k},'head')}))}
 if(id==='feet'){const ok=!!SHOEKEYS[b];return SHOES.map(([k,l,n])=>({id:k,label:l,sub:n,svg:'shoe-'+k,sel:pending.shoe===k,off:!ok&&k!=='none',pick:()=>run({...pending,shoe:k},'feet')}))}
 return[]}
const SVG={made:'<circle cx="32" cy="12" r="7"/><rect x="21" y="21" width="22" height="30" rx="5"/><rect x="23" y="50" width="7" height="30" rx="3"/><rect x="34" y="50" width="7" height="30" rx="3"/>',
 slight:'<circle cx="32" cy="12" r="7"/><rect x="25" y="21" width="14" height="30" rx="5"/><rect x="26" y="50" width="5" height="30" rx="2"/><rect x="33" y="50" width="5" height="30" rx="2"/>',
 sturdy:'<circle cx="32" cy="14" r="8"/><rect x="14" y="23" width="36" height="30" rx="7"/><rect x="18" y="52" width="11" height="28" rx="4"/><rect x="35" y="52" width="11" height="28" rx="4"/>',
 long:'<circle cx="32" cy="8" r="6"/><rect x="24" y="16" width="16" height="30" rx="5"/><rect x="25" y="45" width="6" height="42" rx="2"/><rect x="33" y="45" width="6" height="42" rx="2"/>',
 'shoe-none':'<path d="M10 62c8 0 14-6 20-6h18c6 0 8 4 8 8v4H10z" fill="none" stroke="currentColor" stroke-width="3" stroke-dasharray="5 5"/>',
 'shoe-cloth-shoe':'<path d="M8 60c8 0 14-8 22-8h14c8 0 12 4 12 10v6H8z"/>',
 'shoe-leather-boot':'<path d="M18 22h16v28c6 2 16 4 22 10v8H12V50z"/>'};
function paint(){
 const st=cur();ui('stepTitle').textContent=st.title;ui('line').textContent=busy?'Trying that on…':st.id==='face'&&shaped(pending.body)?'Every style fits every face.':st.line;
 {const o=open();ui('count').textContent=(o.indexOf(st)+1)+' of '+o.length}
 ui('steps').innerHTML=open().map((s,n)=>[s,STEPS.indexOf(s),n]).map(([s,i,n])=>'<button class="cc-dot" data-i="'+i+'" aria-label="Step '+(n+1)+': '+s.title+'"'+(i===stepI?' aria-current="step"':'')+'><span>'+(n+1)+'</span></button>').join('');
 ui('steps').querySelectorAll('.cc-dot').forEach(b=>b.onclick=()=>go(+b.dataset.i));
 const why=st.id==='why',fl=FEEL[st.id];ui('doneCard').hidden=true;ui('whyForm').hidden=!why;ui('cards').hidden=false;const dk=D&&shaped(pending.body)&&(st.id==='shape'?'shape':st.id==='face'?'hair':null);if(D){if(!dk)D.hide();else if(D.step!==dk)D.show(dk)}ui('dock').hidden=!dk;const keepX=paint.at===stepI?ui('cards').scrollLeft:null;paint.at=stepI;ui('cards').setAttribute('aria-multiselectable',String(!!fl));ui('cards').setAttribute('aria-label',st.title);
 if(dk)ui('cards').hidden=true;else{const cs=cardsFor(st.id);ui('cards').innerHTML=cs.map((c,i)=>'<button class="ub-hand-card'+(c.el?' cc-feel el-'+c.el:'')+'" role="option" aria-selected="'+c.sel+'" data-i="'+i+'"'+(c.off?' disabled':'')+'><span class="ub-hand-pic"'+(c.tone?' style="background:'+c.tone+'"':'')+'>'+(c.tone?'':c.el?'<b aria-hidden="true">'+GLYPH[c.el]+'</b>':c.svg?'<svg viewBox="0 0 64 90" fill="currentColor" aria-hidden="true">'+(SVG[c.svg]||'')+'</svg>':'<img src="'+c.img+'" alt="" loading="lazy" onerror="if(this.dataset.f){this.style.visibility=\'hidden\'}else{this.dataset.f=1;this.src=\''+(c.fallback||'')+'\'}">')+'</span><span class="ub-hand-name">'+c.label+'</span>'+(c.sub?'<span class="ub-hand-sub">'+c.sub+'</span>':'')+'</button>').join('');
  ui('cards').querySelectorAll('.ub-hand-card').forEach(b=>b.onclick=()=>{if(!busy)cs[+b.dataset.i].pick()});
  const sel=ui('cards').querySelector('[aria-selected=true]');if(fl&&keepX!==null)ui('cards').scrollLeft=keepX;else if(!sel)ui('cards').scrollLeft=0;else if(sel.scrollIntoView)sel.scrollIntoView({inline:'center',block:'nearest',behavior:reduce?'auto':'smooth'})}
 const dirty=JSON.stringify(pending)!==JSON.stringify(committed);
 ui('undo').textContent=fl?'Clear':'Undo';ui('undo').disabled=busy||(fl?!feel[st.id].length:!dirty);ui('keep').disabled=busy;
 ui('keep').textContent=stepI===STEPS.length-1?'Walk out the door':fl?(feel[st.id].length?'Keep '+(feel[st.id].length>1?'these':'this'):'Skip this'):(dirty?'Keep this':'Keep as is');
 ui('bar').hidden=why;ui('walkBar').hidden=!why;
 for(const z of Object.keys(ZONE_STEP))ui('mark-'+z).setAttribute('aria-pressed',String(ZONE_STEP[z]===st.id));{const m=ui('mark-head'),f=shaped(pending.body);m.querySelector('span').textContent=f?'Face':'Hair';m.setAttribute('aria-label',f?'Change face and hair':'Change hair');m.hidden=!!dk}
}
function paintBar(){const dirty=JSON.stringify(pending)!==JSON.stringify(committed);ui('undo').disabled=busy||!dirty;ui('keep').textContent=dirty?'Keep this':'Keep as is'}
async function go(i,fromMark){
 if(busy)return;
 if(JSON.stringify(pending)!==JSON.stringify(committed)){await run({...committed})}
 i=Math.max(0,Math.min(STEPS.length-1,i));if(STEPS[i].only&&!STEPS[i].only(pending.body))i+=i<stepI?-1:1;stepI=i;paint();frameTo(cur().frame,false);
 if(fromMark){const a=anchors();if(a)pulse(a[fromMark])}
 requestAnimationFrame(()=>{});
}
ui('keep').onclick=async()=>{if(busy)return;committed={...pending};if(stepI<STEPS.length-1)await go(stepI+1);else paint()};
ui('undo').onclick=async()=>{if(busy)return;if(FEEL[cur().id]){feel[cur().id]=[];paint();return}await run({...committed});paint();if(D)D.refresh()};
for(const z of Object.keys(ZONE_STEP))ui('mark-'+z).onclick=()=>{const i=STEPS.findIndex(s=>s.id===(z==='head'&&shaped(pending.body)?'shape':ZONE_STEP[z]));go(i,z)};

/* tap the figure itself */
{let down=null;const ray=new T.Raycaster(),v=new T.Vector2();
 canvas.addEventListener('pointerdown',e=>{down={x:e.clientX,y:e.clientY,t:performance.now()}});
 canvas.addEventListener('pointerup',e=>{if(!down||!root)return;const m=Math.hypot(e.clientX-down.x,e.clientY-down.y),dt=performance.now()-down.t;down=null;if(m>8||dt>500)return;
  const r=canvas.getBoundingClientRect();v.set((e.clientX-r.left)/r.width*2-1,-((e.clientY-r.top)/r.height)*2+1);ray.setFromCamera(v,camera);
  const hit=ray.intersectObject(root,true)[0];if(!hit)return;const box=new T.Box3().setFromObject(root),f=(hit.point.y-box.min.y)/(box.max.y-box.min.y);
  const z=f>.8?'head':f>.12?'torso':'feet';ui('mark-'+z).click()})}

/* the last step: say why you came, then walk out */
function intent(){return{name:ui('inName').value.trim(),why:picked('came').map(f=>f.label).join(', '),hope:picked('why').map(f=>f.label).join(', '),came:picked('came').map(f=>({id:f.id,element:f.element,state:f.state})),leave:picked('why').map(f=>({id:f.id,element:f.element,state:f.state}))}}
ui('back').onclick=()=>go(stepI-1);
/* The account sits with the page that holds this one (/commons/play): ask it to keep the character, and to bring it back. Contract: docs/COMMONS_SAVES_BRIDGE.md */
const waits={};addEventListener('message',e=>{const d=e.data;if(!d||e.source!==parent||d.channel!=='bars-host'||!waits[d.id])return;waits[d.id](d);delete waits[d.id]});
const host=m=>parent===window?Promise.resolve({ok:false}):new Promise(res=>{const id=String(Date.now())+Math.random().toString(36).slice(2);waits[id]=res;parent.postMessage({channel:'bars-exhibit',v:1,id,...m},'*');setTimeout(()=>{if(waits[id]){delete waits[id];res({ok:false})}},8000)});
async function wearSaved(r){
 const b=r&&r.body&&assets[r.body.index]&&BODIES.some(x=>x[0]===r.body.index)?r.body.index:null;if(b===null)return false;
 if(shaped(b)&&r.head&&r.head.mode==='composer'){LOOK=JSON.stringify(r.head.look);touched=true}
 const own=!shaped(b)&&r.head&&(HAIROPTS[b]||[]).some(h=>h[0]===r.head.hair)?r.head.hair:'own';
 await run({body:b,hair:'own',stance:STANCES.some(x=>x[0]===r.stance)?r.stance:'made',shoe:SHOES.some(x=>x[0]===r.footwear)?r.footwear:'none',skin:TONES.some(t=>t[0]===r.skin)?r.skin:'made',look:LOOK});
 if(own!=='own')await run({...pending,hair:own});
 if(shaped(b)&&r.head&&r.head.mode==='composer'){CM.set(r.head.look);pending.look=lookNow()}
 committed={...pending};if(r.identity&&r.identity.name)ui('inName').value=r.identity.name;
 for(const [k,f] of [['came','came'],['why','leave']]){const a=r.intent&&r.intent[f];if(Array.isArray(a))feel[k]=a.map(x=>x&&x.id).filter(id=>FEELINGS.some(z=>z.state===FEEL[k]&&z.id===id))}
 paint();frameTo(cur().frame,false);return true}
window.__wearSaved=wearSaved;
ui('crwalk').onclick=()=>{
 const it=intent();$('name').value=it.name;$('save').click();
 const r=JSON.parse($('recipe').value||'{}');r.version=6;r.creator='character-creator-room-001';r.intent={why:it.why,hope:it.hope,came:it.came,leave:it.leave};r.stance=committed.stance;
 try{localStorage.setItem('calrunia.character.recipe',JSON.stringify(r))}catch(_){}
 const msg={t:'door',name:it.name||'Walker',body:r.body&&r.body.door,recipe:r};
 window.__recipe=r;dispatchEvent(new CustomEvent('calrunia:character-ready',{detail:r}));
 if(parent!==window)parent.postMessage(msg,'*');
 host({do:'character',recipe:r}).then(a=>{const w=!a.ok?'':a.result&&a.result.guest?' Kept on this device until you sign in.':' Saved to your account.';if(w)ui('line').textContent+=w});
 ui('doneCard').hidden=false;ui('whyForm').hidden=true;ui('cards').hidden=true;ui('walkBar').hidden=true;ui('line').textContent=(it.name?it.name+', y':'Y')+'our character is ready.';
 const ret=q.get('return')||'https://bars-engine.vercel.app/live/commons-shared-foundation-001/index.html';
 const mesh=new URL((shaped(+$('body').value)?assets[+$('body').value]:bodyAsset(+$('body').value))[0],document.baseURI).pathname;
 const u=new URL(ret,'https://bars-engine.vercel.app/');u.searchParams.set('char',r.body&&r.body.door);u.searchParams.set('mesh',mesh);if(it.name)u.searchParams.set('name',it.name);
 const ph=Object.entries(r.physique||{}).filter(([k,v])=>v).map(([k,v])=>k+'.'+v).join('~');if(ph)u.searchParams.set('phys',ph);
 if(SHOE!=='none'&&SHOEKEYS[+$('body').value])u.searchParams.set('shoe',SHOEKEYS[+$('body').value]+'__'+SHOE);
 if(SKIN!=='made')u.searchParams.set('skin',SKIN);
 ui('toCommons').href=u.href;window.__commonsUrl=u.href;
};

/* ---------- boot ---------- */
buildRoom();
controls.enablePan=false;controls.enableZoom=false;controls.minPolarAngle=1.15;controls.maxPolarAngle=1.7;controls.enableDamping=false;
(async()=>{
 const ch=q.get('char'),start=ch?Math.max(0,KEYS.indexOf(ch)):committed.body;committed.body=pending.body=start;
 ui('line').textContent='Lighting the lanterns…';
 HAIRKEY='own';await chooseBody(start);placeRoom();
 pending={body:+$('body').value,hair:HAIRKEY,stance:'made',shoe:SHOE,skin:SKIN,look:lookNow()};committed={...pending};
 ready=true;paint();frameTo('far',true);window.__crReady=true;
 if(CM){const {dock}=await import('https://bars-engine.vercel.app/foundry/composer/dock.js'),v3=new T.Vector3();
  D=dock({c:CM,el:ui('dock'),stage:document.body,changed:()=>{touched=true;LOOK=pending.look=lookNow();paintBar()},project:p=>{const e=camera.position.clone().sub(p),W=canvas.clientWidth,H=canvas.clientHeight;v3.copy(p).project(camera);if(e.normalize().dot(p.out)<.1)return null;return[(v3.x*.5+.5)*W,(-v3.y*.5+.5)*H]}});paint()}
 {const a=await host({do:'character-read'}),c=a.ok&&a.result&&a.result.character;if(c&&!ch){ui('line').textContent='Bringing your character back…';await wearSaved(c)}}
 const s=q.get('step');if(s){const i=STEPS.findIndex(x=>x.id===s);if(i>=0)go(i)}
})();
addEventListener('resize',()=>{if(root&&!goal)frameTo(cur().frame,true)});
function orbit(a){const t=controls.target,v=camera.position.clone().sub(t);v.applyAxisAngle(new T.Vector3(0,1,0),a);camera.position.copy(t).add(v);controls.update()}
return{cc:()=>({camera,controls,root,height,forward}),orbit,go,run,paint,frameTo,goalFor,state:()=>({stepI,pending,committed,busy}),STEPS,BODIES,frame};
})();
window.__CR=CR;window.__wrap=()=>wrap;
window.__morph=()=>meshes.map(m=>({n:m.o.name,mi:Array.from(m.o.morphTargetInfluences||[]).slice(0,12).map(v=>+v.toFixed(2)),cnt:(m.o.morphTargetInfluences||[]).length}));
window.__hairKeys=i=>['own',...(HAIROPTS[i]||[]).map(h=>h[0])];
window.__dbg=()=>{const b=new T.Box3().setFromObject(root);return{cam:camera.position.toArray().map(v=>+v.toFixed(2)),tgt:controls.target.toArray().map(v=>+v.toFixed(2)),height,fwd:forward.toArray(),box:[b.min.toArray(),b.max.toArray()].map(a=>a.map(v=>+v.toFixed(2))),minD:controls.minDistance,maxD:controls.maxDistance,view:camera.view,aspect:camera.aspect,fov:camera.fov,zoom:camera.zoom,near:camera.near}};

