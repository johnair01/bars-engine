(()=>{
'use strict'
const $=s=>document.getElementById(s),all=q=>Array.from(document.querySelectorAll(q));
const {add,sub,mul,dot,unit,cross,inv,qm,rotate,sample}=Geometry;
const AC02_FILE="";
const {rig,entries,terms,asset,model}=LIBRARY,canvas=$('gl'),floor=$('floor'),ctx=floor.getContext('2d');
let data,now,actor=null,playing=true,loop=true,angle=0,pitch=.1,zoom=1,fraction=0,rank=21,network,draws=0,then=0,busy=false;
let timer,closeUp=false,kitchenSource,chef,cooking=false,cutError=false,cutCount=0;
const kitchenCanvas=$('cutting');
const localeNames={zh:'zh-CN',ja:'ja',en:'en'};
const storage={
 get(key){try{return localStorage.getItem('ajian-motion:'+key)}catch{return null}},
 put(key,value){try{localStorage.setItem('ajian-motion:'+key,value);return true}catch{return false}},
 drop(key){try{localStorage.removeItem('ajian-motion:'+key)}catch{}}
};
const preferred=new URLSearchParams(location.search).get('lang')||storage.get('language')||'en';
let lang=['ja','zh'].includes(preferred.slice(0,2))?preferred.slice(0,2):'en';
const tr=key=>LIBRARY.locales[lang]?.[key]??key;
let accepted=storage.get('consent')===LIBRARY.agreementId,showRig=true;
let portraits=null;
const skeleton=StageArt.space(rig),dialog=$('license');
const fmt=n=>String(n).padStart(2,'0');
const buttons=new Map();
function filterMenu(){
 const q=$('filter').value.trim().toLowerCase();
 let visible=0;
 for(const entry of entries){
  const el=buttons.get(entry.id);
  const match=[fmt(entry.number),tr(entry.title),entry.title,entry.id].some(s=>s.toLowerCase().includes(q));
  el.hidden=!match;if(match)visible++
 }
 for(const title of all('#menu h3')){
  title.hidden=!entries.some(entry=>entry.solver===title.dataset.group&&!buttons.get(entry.id).hidden)
 }
 $('noResults').hidden=visible>0;
 $('counter').textContent=visible
}
function localizeUI(){
 document.documentElement.lang=localeNames[lang];
 document.title='Ajian Motion · '+tr('Selected motions');
 $('language').value=lang;$('uiLanguage').value=lang;
 for(const el of all('[data-text]'))el.textContent=tr(el.dataset.text);
 for(const el of all('[data-aria]')){
  const label=tr(el.dataset.aria);el.setAttribute('aria-label',label);el.title=label
 }
 for(const id of ['save','import']){
  $(id).setAttribute('aria-label',$(id).textContent);$(id).title=$(id).textContent
 }
 $('filter').placeholder=tr('Search motions');
 $('filter').setAttribute('aria-label',tr('Search motions'));
 for(const e of entries)buttons.get(e.id).querySelector('.motionName').textContent=tr(e.title);
 filterMenu();
 $('play').setAttribute('aria-label',tr(playing?'Pause':'Play'));
 $('play').title=tr(playing?'Pause':'Play');
 if(now)refreshLabels(now)
}

function prepareCuts(){
 if(!kitchenSource||chef||cooking||cutError)return;
 cooking=true;notify(tr('Preparing the cutting board…'),0);
 Cutting.make(kitchenCanvas,kitchenSource,LIBRARY.cuttingShaders,bytes).then(render=>{
  chef=render;kitchenSource=null;cooking=false;$('toast').hidden=true;then=0;draw()
 }).catch(err=>{cutError=true;cooking=false;notify(err.message,0);console.error(err)})
}
function notify(s,delay=4500){clearTimeout(timer);$('toast').textContent=s;$('toast').hidden=false;if(delay)timer=setTimeout(()=>$('toast').hidden=true,delay)}
function bytes(encoded){
 return Uint8Array.fromBase64?Uint8Array.fromBase64(encoded):Uint8Array.from(atob(encoded),x=>x.charCodeAt(0))
}
const gl=canvas.getContext('webgl2',{alpha:true,antialias:true,powerPreference:'high-performance',preserveDrawingBuffer:true});
const geometry=gl?Geometry.webgl(gl):null;
const button=(el,value)=>el.setAttribute('aria-pressed',value?'true':'false');
const fixed=(t)=>t.toFixed(2);
function setPlaying(b){
 if(b&&fraction>=1)fraction=0;
 playing=b;then=0;
 $('play').innerHTML='<svg viewBox="0 0 16 16"><path d="'+(b?'M3 1h4v14H3zM10 1h4v14h-4z':'M3 1L15 8 3 15Z')+'"/></svg>';
 $('play').setAttribute('aria-label',tr(b?'Pause':'Play'));
 $('play').title=tr(b?'Pause':'Play');document.body.classList.toggle('running',playing)
}
function reconstruct(entry){
 if(!entry.cards)return entry.track;
 if(!network){
  const raw=bytes(model.weights);
  if(raw.byteLength!==4*model.count)throw Error(tr('Incomplete synthetic model'));
  network=PhaseNetwork.create(PhaseNetwork.load(model.names,new Float32Array(raw.buffer,raw.byteOffset,model.count)))
 }
 const card=entry.cards[rank],n=Math.round(card.duration*60)+1;
 const result=Rebuild63.create(rig,card,network).bake(n);
 if(result.length!==207*n||!result.every(Number.isFinite))throw Error(tr('Reconstruction failed'));
 return {duration:card.duration,controller:'6.3',inputTicks:card.grid,poses:Array.from({length:n},(_,i)=>Array.from(result.subarray(i*207,(i+1)*207))),props:entry.props}
}
function assign(entry,keep=false){
 data=reconstruct(entry);now=entry;closeUp=false;cutCount=0;
 if(!keep){angle=entry.angle??32;pitch=data.kitchen?.22:.11;zoom=1;fraction=0;setPlaying(true)}
 if(!cooking)$('toast').hidden=true;
 if(actor)actor.set(data);
 document.querySelector('.modes').hidden=!entry.cards;
 for(let b of all('[data-count]'))button(b,+b.dataset.count===rank);
 for(const [id,b] of buttons)button(b,id===entry.id);
 const selected=buttons.get(entry.id);
 if(selected&&!keep)selected.scrollIntoView({block:'nearest',inline:'nearest'});
 updateView();then=0
}
function menuArt(){
 for(const e of entries){
  if(!e.track)continue;
  StageArt.stamp(buttons.get(e.id).querySelector('canvas'),e,rig,skeleton,!showRig&&portraits?.get(e.id))
 }
}
function updateView(){
 const chop=!!data.kitchen&&!showRig;
 kitchenCanvas.hidden=!chop;
 $('detail').hidden=!chop;
 $('land').hidden=$('scenery').getAttribute('aria-pressed')!=='true';
 button($('load'),!showRig);button($('rigView'),showRig);
 if(chop)prepareCuts();
 refreshLabels(now);draw()
}
function refreshLabels(entry){
 const chop=!!data.kitchen&&!showRig;
 $('character').textContent=showRig?tr('51 joints'):tr('Ajian   /   Non-commercial');
 $('detail').textContent=closeUp?tr('Overview'):tr('Hands');
 $('title').textContent=entry.solver==='local'?entry.title:tr(entry.title);
 $('clipId').textContent=entry.number?fmt(entry.number):'JSON';
 $('kind').textContent=tr(({poses:'6.3 reconstruction',gait:'Locomotion',clip:'Motion template',local:'Local JSON'})[entry.solver]);
 const speed=Math.round((data.poses.length-1)/data.duration);
 $('subtitle').textContent=fixed(data.duration)+' s  ·  '+data.poses.length+tr(' frames')+'  ·  '+speed+' fps';
 $('length').textContent=fixed(data.duration)+' s';
 $('caption').textContent=entry.cards?tr('Key poses')+'  ·  '+rank:entry.solver==='gait'?tr('Procedural gait'):entry.solver==='clip'?tr('Editable motion track'):tr('Imported motion');
 $('note').textContent=entry.cards?tr('Change how many poses guide the reconstruction. Duration stays fixed.'):tr('Orbit and zoom');
 if(chop)$('note').textContent=tr('Select Hands for a close view. Press space to pause, then use comma or period to step through the cut.');
 if(chop)$('caption').textContent=tr('Wrist-led cuts')+'   ·   '+cutCount+' / 7';
}
function viewCharacter(cfg,assets){
 const bind=cfg.rig.b.map(r=>unit(r.slice(5)));
 if(!rig.ids.every((j,i)=>cfg.rig.ids[i]===j&&cfg.rig.b[j][1]===rig.parent[j]))throw Error(tr('Unexpected rig version'));
 cfg.clips={take:{frames:2,sec:1,props:{}}};
 assets.pose_take=new Float32Array(442);
 const engine=motionLab(cfg,assets),render=renderLab(gl,cfg,assets,engine);
 return {
  set(track){
   // Express the neutral local rotations in the selected character's bind frames.
   const a=new Float32Array(221*track.poses.length);
   track.poses.forEach((row,n)=>{
    const o=221*n;a.set(row.slice(0,3),o);
    rig.ids.forEach((j,i)=>{
     const b=3+i*4,q=unit(qm(inv(bind[rig.parent[j]]),qm(row.slice(b,b+4),bind[j])));
     if(n>0&&dot(q,a.subarray(o+b-221,o+b-217))<0)q.forEach((v,k)=>q[k]=-v);
     a.set(q,o+b)
    });
    a.set(track.kitchen?track.kitchen.channels.slice(n*14,n*14+14):[0,0,0,0,0,.025,.15,-1,-1,0,0,0,0,1],o+207)
   });
   Object.assign(engine.streams.take,{frames:track.poses.length,sec:track.duration,arr:a})
  },
  native(){return engine.streams.take.arr},
  paint(view,time){const scene=engine.pose('take',time);render(scene,view);return scene}
 }
}
function draw(){
 if(!data)return;
 const W=canvas.width,H=canvas.height;
 if(!W||!H)return;
 ctx.clearRect(0,0,W,H);
 if(gl){
  gl.viewport(0,0,W,H);gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT)
 }
 if(data.kitchen&&!showRig){
  if(!chef){prepareCuts();return}
  cutCount=chef(data,actor.native(),fraction,angle,pitch,zoom,closeUp);
  $('caption').textContent=tr('Wrist-led cuts')+'   ·   '+cutCount+' / 7';
 }else{
  const row=sample(data.poses,fraction),a=angle*Math.PI/180;
  const V=[Math.sin(a)*Math.cos(pitch),Math.sin(pitch),Math.cos(a)*Math.cos(pitch)],rightV=[-Math.cos(a),0,Math.sin(a)],upV=cross(rightV,V);
  const ratio=H/Math.max(1,canvas.clientHeight),small=canvas.clientWidth<660;
  const bottom=Math.min(66*ratio,.19*H),top=Math.min((small?91:16)*ratio,.23*H);
  const pix=Math.min(W/1.8,(H-bottom-top)/1.93)*zoom;
  const center=add([row[0]*.76,.845,row[2]],upV,(top-bottom)*.48/pix);
  const view={V,rightV,upV,center,scale:[2*pix/W,2*pix/H]};
  const point=p=>{const u=sub(p,center);return [W/2+pix*dot(u,rightV),H/2-pix*dot(u,upV)]};
  const scene=showRig?skeleton(row):actor.paint(view,fraction*data.duration);
  const footprint=[row[0],0,row[2]];
  const [cx,cy]=point(footprint);
  const shadow=(v,w,h,alpha)=>{
   const [x,y]=point(v);ctx.save();ctx.translate(x,y);ctx.scale(w*pix,h*pix);
   const grad=ctx.createRadialGradient(0,0,0,0,0,1);grad.addColorStop(0,'rgba(40,69,57,'+alpha+')');grad.addColorStop(1,'rgba(40,69,57,0)');
   ctx.fillStyle=grad;ctx.fillRect(-1,-1,2,2);ctx.restore()
  };
  ctx.save();
  ctx.translate(cx,cy);
  ctx.scale(pix,Math.max(.095,Math.abs(Math.sin(pitch)))*pix);
  for(const r of [.73,.81]){
   ctx.beginPath();ctx.arc(0,0,r,0,Math.PI*2);ctx.strokeStyle=r===.73?'#55796236':'#5b856429';
   ctx.lineWidth=.0035;ctx.stroke()
  }
  ctx.restore();
  shadow(footprint,.67,.098,.18);
  for(const j of [71,85]){
   const f=showRig?scene.P[j]:scene.bone(j);shadow([f[0],0,f[2]],.21,.039,.27*Math.max(0,1-(f[1]-.078)*6))
  }
  if(showRig)StageArt.diagram(ctx,rig,scene,point,pix);
  if(geometry)geometry(view,data.props,fraction)
 }
 const percent=Math.round(fraction*10000);
 $('seek').value=percent;$('seek').style.setProperty('--progress',percent/100+'%');
 $('elapsed').textContent=fixed(fraction*data.duration);
 for(const b of all('[data-camera]'))button(b,Math.abs((angle-Number(b.dataset.camera))%360)<.5);
 draws++
}
function fitCanvas(c,s){
 const w=Math.round(c.clientWidth*s),h=Math.round(c.clientHeight*s);
 if(c.width===w&&c.height===h)return false;
 c.width=w;c.height=h;return true
}
function resize(){
 const s=Math.min(devicePixelRatio||1,2);
 const w=Math.round(canvas.clientWidth*s),h=Math.round(canvas.clientHeight*s);
 for(const c of [canvas,floor,kitchenCanvas]){
  if(w&&h&&(c.width!==w||c.height!==h)){c.width=w;c.height=h}
 }
 if(fitCanvas($('land'),s))StageArt.landscape($('land'));
 draw()
}
function frame(t){
 if(playing&&data&&(showRig||!data.kitchen||chef)&&!document.hidden&&!dialog.open&&!busy){
  const dt=then?Math.min(.12,(t-then)*.001):0;
  fraction+=dt*Number($('speed').value)/data.duration;
  if(fraction>=1){if(loop)fraction%=1;else{fraction=1;setPlaying(false)}}
  draw()
 }
 then=t;requestAnimationFrame(frame)
}

function showTerms(){
 $('terms').textContent=terms[lang].replace(/^#+ /gm,'').replaceAll('**','');
 $('terms').scrollTop=0;
 $('acceptRow').hidden=accepted;
 $('cancel').textContent=tr(accepted?'Close':'Only view skeleton');
 $('browse').textContent=tr(accepted?'Forget on this device':AC02_FILE?'Start with Ajian':'Choose .ajian file');
 $('browse').disabled=busy||(!accepted&&!$('consent').checked);
 $('hint').textContent=tr(accepted?'Already confirmed':AC02_FILE?'Remember choice':'Choose the character locally')
}
function openLicense(){
 $('consent').checked=false;$('feedback').textContent='';
 $('fullTerms').open=accepted;showTerms();dialog.showModal();dialog.scrollTop=0
}
function selectCharacter(){
 if(busy)return;
 if(!accepted){openLicense();return}
 if(actor){showRig=false;closeUp=false;menuArt();updateView();return}
 if(!gl){notify(tr('Enable WebGL 2 in a current desktop browser, then reopen this file.'),0);return}
 if(!AC02_FILE){$('actorFile').click();return}
 notify(tr('Checking the local file…'),0);
 // Allow the UI to paint before decoding the embedded, local-only file.
 requestAnimationFrame(()=>{
  try{loadCharacter(new File([bytes(AC02_FILE)],asset.name))}
  catch(err){notify(err.message)}
 })
}
$('licenseLink').onclick=openLicense;
$('load').onclick=selectCharacter;
$('rigView').onclick=()=>{
 showRig=true;closeUp=false;menuArt();updateView();
 if(!cooking)$('toast').hidden=true
};
$('language').onchange=$('uiLanguage').onchange=e=>{
 lang=e.target.value;storage.put('language',lang);localizeUI();
 if(dialog.open)showTerms();
};
$('cancel').onclick=()=>{
 if(!accepted)storage.put('skeletonOnly',LIBRARY.agreementId);
 dialog.close()
};
$('consent').onchange=()=>{$('browse').disabled=busy||!$('consent').checked};
$('browse').onclick=()=>{
 if(!dialog.open||busy)return;
 if(accepted){
  storage.drop('consent');storage.drop('skeletonOnly');
  location.reload();return
 }
 if(!$('consent').checked)return;
 accepted=true;
 storage.drop('skeletonOnly');
 const saved=storage.put('consent',LIBRARY.agreementId);
 dialog.close();selectCharacter();
 if(!saved)notify(tr('Session only'))
};
$('actorFile').onchange=e=>{const f=e.target.files[0];e.target.value='';loadCharacter(f)};
async function loadCharacter(f){
 if(!f||busy||!accepted)return;
 busy=true;$('load').disabled=true;$('rigView').disabled=true;
 try{
  notify(tr('Checking the local file…'),0);
  if(f.size!==asset.size)throw Error(tr('Select the Ajian-AC02.ajian file from this release.'));
  if(!crypto.subtle)throw Error(tr('This browser cannot verify the file. Use a recent Chrome or Edge.'));
  const raw=await f.arrayBuffer();
  const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',raw)),x=>x.toString(16).padStart(2,'0')).join('');
  if(hash!==asset.sha256)throw Error(tr('The file does not match this release.'));
  const src=JSON.parse(new TextDecoder().decode(raw)),{cfg,banks}=src,assets={};
  kitchenSource={cfg:{rig:structuredClone(cfg.rig),banks:cfg.banks},banks:{body:banks.body,face:banks.face,'bank_-1_0':banks['bank_-1_0']},kitchen:src.kitchen};
  for(const [k,parts]of Object.entries(cfg.banks))Object.assign(assets,await unbundle(banks[k],parts));
  if(!accepted)return;
  const viewer=viewCharacter(cfg,assets);
  try{portraits=StageArt.portraits(gl,entries.filter(e=>e.track),viewer,geometry,skeleton)}
  catch(error){console.warn('Using joint thumbnails',error)}
  viewer.set(data);actor=viewer;
  showRig=false;$('toast').hidden=true;then=0;fraction=0;menuArt();updateView()
 }catch(err){notify(err.message)}
 finally{busy=false;$('load').disabled=false;$('rigView').disabled=false}
}
$('import').onclick=()=>$('motionFile').click();
$('motionFile').onchange=async e=>{
 const f=e.target.files[0];e.target.value='';if(!f)return;
 try{
  if(f.size>32*1024*1024)throw Error(tr('Choose a JSON clip below 32 MB'));
  const v=JSON.parse(await f.text()),ok=(a,n)=>Array.isArray(a)&&a.length===n&&a.every(x=>Number.isFinite(x)&&Math.abs(x)<1000);
  if(!Number.isFinite(v.duration)||v.duration<=0||v.duration>120||!Array.isArray(v.poses)||v.poses.length<2||v.poses.length>7500||!v.poses.every(r=>ok(r,207))||'grid' in v)throw Error(tr('Choose an exported motion JSON with 207 values per pose.'));
  for(const row of v.poses)for(let j=3;j<207;j+=4)if(Math.abs(Math.hypot(...row.slice(j,j+4))-1)>.01)throw Error(tr('Invalid joint rotation.'));
  for(const p of Object.values(v.props||{})){
   if(!Array.isArray(p.xyz_xyzw)||p.xyz_xyzw.length<2||!p.xyz_xyzw.every(x=>ok(x,7))||!Number.isFinite(p.parameter))throw Error(tr('Invalid prop trajectory.'))
  }
  let kitchen;
  if(v.kitchen?.version===1){
   const orig=entries.find(e=>e.id==='chop-wrist').track;
   if(v.poses.length!==orig.poses.length||Math.abs(v.duration-orig.duration)>.00001||v.props?.knife?.xyz_xyzw?.length!==v.poses.length)throw Error(tr('Use a complete wrist chopping JSON file.'));
   kitchen=orig.kitchen
  }
  assign({id:'upload',angle:30,track:{duration:v.duration,poses:v.poses,props:v.props,kitchen},title:f.name.slice(0,54),solver:'local'})
 }catch(err){notify(err.message)}
};
$('save').onclick=()=>{
 // Only neutral motion leaves the viewer. Bind matrices and character data stay local.
 const out={duration:data.duration,poses:data.poses,props:data.props,kitchen:data.kitchen,inputTicks:data.inputTicks,controller:data.controller||now.solver};
 const url=URL.createObjectURL(new Blob([JSON.stringify(out)],{type:'application/json'})),a=document.createElement('a');
 a.href=url;a.download=now.id+(now.cards?'-'+rank:'')+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),30000)
};
$('play').onclick=()=>setPlaying(!playing);
$('seek').oninput=e=>{setPlaying(false);fraction=e.target.valueAsNumber/10000;draw()};
$('loop').onclick=()=>{loop=!loop;button($('loop'),loop)};
$('reset').onclick=()=>{angle=now.angle;pitch=data.kitchen?.22:.11;zoom=1;closeUp=false;$('detail').textContent=tr('Hands');draw()};
$('detail').onclick=()=>{closeUp=!closeUp;angle=closeUp?37:now.angle;pitch=closeUp?.53:.22;zoom=1;$('detail').textContent=closeUp?tr('Overview'):tr('Hands');draw()};
for(let b of all('[data-camera]'))b.onclick=()=>{angle=+b.dataset.camera;pitch=.1;draw()};
for(let b of all('[data-count]'))b.onclick=()=>{rank=+b.dataset.count;assign(now,true)};
let drag;
canvas.onpointerdown=e=>{drag=[e.clientX,e.clientY,angle,pitch];canvas.setPointerCapture(e.pointerId)};
canvas.onpointermove=e=>{if(drag){angle=drag[2]-(e.clientX-drag[0])*.43;pitch=Math.max(-.72,Math.min(.94,drag[3]+(e.clientY-drag[1])*.006));draw()}};
canvas.onlostpointercapture=()=>drag=null;
canvas.addEventListener('wheel',e=>{e.preventDefault();zoom=Math.max(.55,Math.min(2.7,zoom*Math.exp(-e.deltaY*.001)));draw()},{passive:false});
function step(delta){
 setPlaying(false);const last=data.poses.length-1;
 fraction=Math.max(0,Math.min(last,Math.round(fraction*last)+delta))/last;draw()
}
$('previous').onclick=()=>step(-1);
$('next').onclick=()=>step(1);
const toggleFocus=()=>{
 const on=document.body.classList.toggle('focus');
 button($('focus'),on);$('focus').querySelector('use').setAttribute('href',on?'#shrink':'#expand')
};
$('focus').onclick=toggleFocus;
$('scenery').onclick=()=>{
 const on=$('scenery').getAttribute('aria-pressed')!=='true';
 button($('scenery'),on);storage.put('scenery',on?'on':'off');
 $('land').hidden=!on;resize()
};
$('filter').oninput=filterMenu;
matchMedia('(max-width:850px)').addEventListener('change',e=>{
 if(e.matches){$('filter').value='';filterMenu()}
});
document.addEventListener('keydown',e=>{
 if(dialog.open||e.metaKey||e.ctrlKey||e.altKey)return;
 if(e.key==='Escape'&&document.body.classList.contains('focus'))toggleFocus();
 if(e.target.matches('input[type=search],select'))return;
 if(e.key==='/'&&$('filter').clientWidth){e.preventDefault();$('filter').focus();return}
 if(e.key===' '&&!e.target.matches('button')){e.preventDefault();setPlaying(!playing)}
 if([',','.'].includes(e.key))step(e.key===','?-1:1)
});

for(const [mode,text] of [['poses','Key poses'],['gait','Locomotion'],['clip','Motion tracks']]){
 if(!entries.some(e=>e.solver===mode))continue;
 const title=document.createElement('h3');title.dataset.text=text;title.dataset.group=mode;$('menu').append(title);
 for(const e of entries.filter(x=>x.solver===mode)){
  const b=document.createElement('button');
  b.innerHTML='<canvas aria-hidden="true"></canvas><span class="menuCopy"><span class="motionName"></span><span class="motionMeta"></span></span><span aria-hidden="true" class="playing"><i></i><i></i><i></i></span>';
  b.querySelector('.motionMeta').textContent=fmt(e.number)+'  ·  '+fixed(e.seconds)+' s';
  b.dataset.motion=e.id;b.onclick=()=>assign(e);buttons.set(e.id,b);$('menu').append(b);
 }
}
localizeUI();menuArt();
button($('scenery'),storage.get('scenery')!=='off');
window.studioStatus=()=>({clip:now?.id,rank:now?.cards?rank:null,poses:data?.poses.length,character:!!actor&&!showRig,kitchen:!!chef,cuts:cutCount,draws,playing,progress:fraction,error:gl?.getError()??0});
new ResizeObserver(resize).observe($('stage'));
new ResizeObserver(()=>{
 if(dialog.open&&fitCanvas($('banner'),Math.min(devicePixelRatio||1,2)))StageArt.landscape($('banner'),true)
}).observe($('banner'));
resize();
try{
 assign(entries.find(x=>x.id===location.hash.slice(1))||entries[0]);
 if(accepted&&AC02_FILE)selectCharacter();
 else if(!accepted&&storage.get('skeletonOnly')!==LIBRARY.agreementId)openLicense();
 requestAnimationFrame(frame)
}catch(err){notify(err.message,0);console.error(err)}
})();
