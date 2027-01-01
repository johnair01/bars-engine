// @ui-bible global-user-ui-bible-living-hand-inheritance-01-hand-semantics-bar-001
// @ui-bible ui-aesthetic-sheet003-controls-b: distinct deliberate recovery action.
// Authenticated receiver for the existing Homestead scene. No URL-save mutation represents an owner action.
import '/live/village-homestead-002/candidate/bridge-live-placement.js';
const VH = window.VH;
let state = null, api = null, chosen = null, busy = false;
const restoreBarId=new URLSearchParams(location.search).get('barId');
let ownedScene=null, walkTask=null, walkRecovery=null, placing=false, lastWalk=0;
const actionScene=(op,body={})=>request('POST','/api/homestead',{action:'scene',op,...body});
VH.driveOwnedScene=(mx,mz,p,dt)=>{
  if(!ownedScene||placing)return;
  const target=ownedScene.pos;
  // Render only the server-authoritative point. Directions are player input;
  // no page coordinate, teleport helper, clip strike or target enters the wire.
  const dx=target.x-p.x,dz=-target.z-p.z,d=Math.hypot(dx,dz),step=Math.min(d,2.0*dt);
  if(d>0){p.x+=dx/d*step;p.z+=dz/d*step;}
  if(busy||d>.08||walkTask||walkRecovery||Math.hypot(mx,mz)<.08||performance.now()-lastWalk<250)return;
  const direction=['E','NE','N','NW','W','SW','S','SE'][(Math.round(Math.atan2(-mz,mx)/(Math.PI/4))+8)%8];
  lastWalk=performance.now();
  const before=ownedScene;
  walkTask=actionScene('step',{session:before.session,direction,expectedTick:before.tick})
    .then(r=>{
      if(!validWalkScene(r.scene,before,0,1))throw new Error('The movement receipt does not match your scene.');
      ownedScene=r.scene;
    })
    .catch(()=>{
      walkRecovery=before;
      tell('Reconnecting to your current position…');
      return recoverWalk();
    })
    .finally(()=>walkTask=null);
};

// Recovery reads or fences the exact uncertain tick. It never repeats the
// direction, re-enters the map, or fabricates physical movement.
function validWalkScene(scene,before,min,max){
  return scene?.session===before.session&&scene.map===before.map&&
    Number.isSafeInteger(scene.tick)&&scene.tick>=before.tick+min&&scene.tick<=before.tick+max&&
    Number.isFinite(scene.pos?.x)&&Number.isFinite(scene.pos?.z)&&scene.pending===null;
}
async function recoverWalk(){
  const before=walkRecovery;
  if(!before)return;
  for(let attempt=0;attempt<2;attempt++){
    try{
      const r=await actionScene('recover_step',{session:before.session,expectedTick:before.tick});
      if(!validWalkScene(r.scene,before,1,1)||!['observed','fenced'].includes(r.recovery))
        throw new Error('The movement recovery does not match your scene.');
      ownedScene=r.scene;walkRecovery=null;sync();tell('You reconnected at your saved position.');return;
    }catch(e){
      if(e.response?.code==='scene-session-missing'){
        ownedScene=null;walkRecovery=null;sync();tell('Your Homestead session changed. Re-enter to reconnect.');return;
      }
      // A second recovery of the same tick is safe even if the first response was lost.
    }
  }
  sync();tell('Reconnect here to continue from your saved position.');
}
function retryWalk(){
  if(walkTask||!walkRecovery)return;
  walkTask=recoverWalk().finally(()=>walkTask=null);
}
const parentOrigin = document.referrer ? new URL(document.referrer).origin : null;
const request = (method, path, body) => new Promise((resolve, reject) => {
  if (!parentOrigin || parent === window) { reject(new Error('Enter through your signed-in Homestead.')); return; }
  const requestId = crypto.randomUUID();
  const timer = setTimeout(() => { window.removeEventListener('message', receive); reject(new Error('Your account connection is not available.')); }, 12000);
  function receive(e) {
    if (e.source !== parent || e.origin !== parentOrigin || e.data?.kind !== 'homestead-account-response-v1' || e.data.requestId !== requestId) return;
    clearTimeout(timer); window.removeEventListener('message', receive);
    if (e.data.status >= 400 || !e.data.body?.ok) {const error=new Error(e.data.body?.error || 'That act is unavailable.');error.response=e.data.body;reject(error);}
    else resolve(e.data.body);
  }
  window.addEventListener('message', receive);
  parent.postMessage({ kind:'homestead-account-request-v1', requestId, method, path, body }, parentOrigin);
});
const tell = s => { const n = document.querySelector('#status'); if (n) n.textContent = s; api?.ctl.tell(s); };
const open = async () => {
  state = await request('GET','/api/homestead');
  sync();
  if (!state.soil) tell('Your saved soil is not available yet.');
};
function visual(k) {
  const p = state?.soil?.plots?.[k];
  if (!p) return state?.soil && validSlot(Number(k)) ? 'empty' : 'blocked';
  return p.state === 'tilled' ? 'tilled' : p.state === 'weeded' ? 'blocked' : p.ripe ? 'ripe' : p.days ? 'watered' : 'planted';
}
function sync() {
  if (!api) return;
  for (const a of api.slots) {
    const next = visual(a.k);
    if (a.state !== next) { a.state = next; api.paint(a); }
  }
  const box = document.querySelector('#vh-bag');
  if (box) box.replaceChildren();
  const satchel = document.createElement('button'); satchel.textContent = 'Satchel'; satchel.onclick = () => inventory();
  if (box) box.append(satchel);
  if (walkRecovery) { const reconnect=document.createElement('button');reconnect.textContent='Reconnect here';reconnect.className='ub-button';reconnect.onclick=retryWalk;box?.append(reconnect); }
  if (state?.soil&&!ownedScene) { const reenter=document.createElement('button');reenter.textContent='Re-enter Homestead';reenter.onclick=()=>location.reload();box?.append(reenter); }
  if (state?.soil) { const mana = document.createElement('span'); mana.textContent = 'Mana ' + state.soil.mana; box?.append(mana); }
}
const pane = document.createElement('dialog');
pane.style.cssText = 'max-width:min(85vw,360px);background:#f8eedc;border:1px solid #9e835f;border-radius:12px;color:#29241e;padding:18px;max-height:70vh;overflow:auto';
document.body.append(pane);
function show(title) {
  pane.replaceChildren();
  const h = document.createElement('h2'); h.textContent = title; pane.append(h);
  if (!pane.open) pane.showModal();
}
function button(label, fn) {
  const b = document.createElement('button'); b.textContent = label; b.style.cssText = 'display:block;width:100%;padding:10px;margin:6px 0'; b.onclick = fn; pane.append(b);
}
function line(s) { const p = document.createElement('p'); p.textContent = s; pane.append(p); }
async function inventory() {
  if (busy) return;
  busy = true;
  try {
    await open(); show('Your satchel');
    if (!state.bars.length) line('No BARs in your custody.');
    for(const material of state.soil?.materials||[]) line((material.kind==='biomass'?'Compostable weeds':material.kind==='fertilizer'?'Fertilizer':material.kind)+' × '+material.quantity);
    for (const bar of state.bars) button(bar.title, async () => {
      chosen = bar.id; pane.close(); tell('Approach one of your own plots to inspect available moves, or open the existing parcel.');
      try {
        const r = await request('GET','/api/homestead?barId='+chosen);
        state.soil = r.soil; sync();
        if (r.nativeFruit || sourceHarvested(r.play) || r.play.moves.some(m => m.id === 'open_parcel')) renderOffers(r.play, null, r.nativeFruit);
      } catch (e) { tell(e.message); }
    });
    button('Close', () => pane.close());
  } catch(e) { tell(e.message); } finally { busy = false; }
}
function validSlot(slot){return Number.isInteger(slot)&&slot>=0&&slot<154}
function slotOffers(play,slot,soil){
  if(slot===null)return play.moves.filter(m=>m.id==='open_parcel');
  if(!validSlot(slot)||!soil)return [];
  const plot=soil.plots?.[slot];
  return play.moves.filter(m=>{
    if(m.id==='open_parcel')return !plot?.barId;
    if(m.id==='till')return !plot&&play.plot==null;
    if(m.id.startsWith('plant:'))return plot?.state==='tilled'&&!plot.barId&&m.id==='plant:'+slot&&play.plot==null;
    return Boolean(plot?.barId&&plot.barId===play.barId&&play.plot===slot);
  });
}
function sourceHarvested(play) { return (state?.soil?.harvests || []).some(h => h.fromBarId === play.barId); }
function renderOffers(play, slot, fruit = null) {
  show('Tend your BAR');
  if (play.refused) line(play.refused);
  const plot=state?.soil?.plots?.[slot];
  if(plot?.barId===play.barId&&plot.fertilizerApplied)line('Fertilizer applied: '+plot.fertilizerApplied);
  const offers = slotOffers(play, slot, state?.soil);
  const candidates = slot===null?[]:(play.placementCandidates||[]).filter(m=>
    m.id==='till'?!state?.soil?.plots?.[slot]:m.id==='plant:'+slot&&state?.soil?.plots?.[slot]?.state==='tilled');
  for(const candidate of candidates)button(candidate.id==='till'?'Till this plot':'Plant this BAR',()=>placePhysical(play,slot,candidate.id==='till'?'till':'plant'));

  if (fruit?.receipt?.fruit?.type === 'development-fruit') line('Development Fruit · in your satchel');
  else if (fruit?.moveRecordId && !fruit.receipt) button('Receive Development Fruit', () => receiveFruit(play, fruit, slot));
  else if (sourceHarvested(play)) line('Your harvested BAR is ready to finish its campaign Show Up.');
  else if (!offers.length&&!candidates.length) line('No legal act is available here.');
  for (const m of offers) {
    button(m.line, () => {
      if (m.needs === 'none') { perform(play, String(m.n), slot); return; }
      show(m.line);
      const input = document.createElement('textarea'); input.maxLength = 4000; input.rows = 4; pane.append(input);
      button('Confirm', () => perform(play, m.n+' '+input.value, slot)); button('Back', () => renderOffers(play, slot, fruit));
    });
  }
  button('Close', () => pane.close());
}
async function perform(play, say, slot) {
  if (busy || !chosen) return;
  busy = true;
  try {
    const r = await request('POST','/api/homestead',{ action:'say',barId:chosen,digest:play.digest,say });
    state.soil = r.soil; sync();
    if (r.play.refused) tell(r.play.refused); else tell('Your BAR has been updated.');
    renderOffers(r.play,slot,r.nativeFruit);
  } catch(e) { tell(e.message); } finally { busy = false; }
}
async function placePhysical(play,slot,act){
  if(busy||!ownedScene||walkRecovery||!chosen||!validSlot(slot))return;
  busy=true;pane.close();
  let event=null,began=false;
  try{
    if(walkTask)await walkTask;
    if(walkRecovery)throw new Error('Reconnect here before tending a plot.');
    if(!ownedScene)throw new Error('Re-enter to reconnect at your entrance.');
    const a=api?.slots.find(q=>q.k===slot);
    const tool=act==='till'?window.__vhHoe:window.__clips;
    if(!a||!tool||act==='plant'&&!tool.has('plant'))throw new Error('The qualified physical clip is not available.');
    // Visual working hoe, never a new inventory grant: native till still spends its own soil mana.
    if(act==='till'&&!tool.equipped)await tool.equip(true);
    placing=true;began=true;
    const r=await actionScene('begin',{session:ownedScene.session,barId:chosen,digest:play.digest,slot,act});
    ownedScene=r.scene;const pending=ownedScene.pending;event=pending.event;
    const stance=pending.stance,dx=stance.x-api.avatar.position.x,dz=-stance.z-api.avatar.position.z;
    const place={ok:true,x:stance.x,z:stance.z,dist:Math.hypot(dx,dz),ry:Math.atan2(a.x-stance.x,stance.z-a.z)};
    tell(act==='till'?'Tilling your plot…':'Planting your BAR…');
    await new Promise((resolve,reject)=>{
      let struck=false;const strike=()=>{struck=true}; const end=why=>why||!struck?reject(new Error(why||'The physical contact did not complete.')):resolve();
      if(act==='till')tool.till(a,strike,end,place);else tool.play('plant',a,strike,end,place);
    });
    // The visual clip has actually completed, but it is not authority: wait
    // until the server clock's independently computed timeline can commit.
    const delay=Math.max(0,pending.readyAt-Date.now()+40);
    if(delay)await new Promise(resolve=>setTimeout(resolve,delay));
    const done=await actionScene('finish',{session:ownedScene.session,event});
    ownedScene=done.scene;state.soil=done.soil;sync();event=null;
    tell(act==='till'?'Your plot has been tilled.':'Your original BAR has landed in this plot.');
    renderOffers(done.play,slot,done.nativeFruit);
  }catch(e){
    // If finish refused, its response includes the current authoritative scene
    // (when the session still exists). A lost response is never retried as an act.
    if(e.response?.scene)ownedScene=e.response.scene;
    if(event&&ownedScene)try{const canceled=await actionScene('cancel',{session:ownedScene.session,event});ownedScene=canceled.scene;}
    catch{ownedScene=null;/* response may have been lost; explicit re-entry restores custody */}
    else if(began&&!event&&!e.response)ownedScene=null;
    try{await open()}catch{/* keep the refusal visible */}
    tell(e.message+(!ownedScene?' Re-enter to reconnect at your entrance.':''));
  }finally{placing=false;busy=false;}
}
async function receiveFruit(play, fruit, slot) {
  if (busy || !chosen || play.barId !== chosen || !fruit?.moveRecordId || fruit.receipt) return;
  busy = true;
  try {
    const r = await request('POST','/api/homestead',{ action:'accept_fruit',barId:chosen,digest:play.digest,moveRecordId:fruit.moveRecordId });
    state.soil = r.soil; sync(); renderOffers(r.play,slot,r.nativeFruit);
  } catch(e) { tell(e.message); } finally { busy = false; }
}
// The signed-in receiver alone decides legal material actions and their targets.
const plotMaterials = k => (state?.soil?.materialOffers || []).filter(m =>
  (m.action === 'harvest_weed' || m.action === 'fertilize') && m.slot === k && m.barId === state?.soil?.plots?.[k]?.barId);
const heapMaterials = () => (state?.soil?.materialOffers || []).filter(m =>
  m.action === 'deposit_compost' || m.action === 'collect_compost');
function renderMaterials(title, offers, back, other) {
  show(title);
  if (title === 'Compost heap') for (const batch of state?.soil?.compost || []) line('Compost: ' + batch.biomass + ' biomass · ' + batch.maturity);
  if (!offers.length) line('No material act is available here.');
  for (const offer of offers) {
    button(offer.line, () => {
      if (offer.needs === 'text') {
        show(offer.line);
        const input = document.createElement('textarea'); input.maxLength = 280; input.rows = 3; pane.append(input);
        button('Confirm', () => performMaterial(offer, input.value, back));
        button('Back', back);
      } else if (offer.needs === 'none') performMaterial(offer, undefined, back);
    });
  }
  if (other) other();
  button('Close', back);
}
async function performMaterial(offer, lineText, back) {
  if (busy || !state?.soil?.materialDigest) return;
  busy = true;
  try {
    const r = await request('POST','/api/homestead',{
      action:'material', digest:state.soil.materialDigest, offerId:offer.id,
      ...(lineText !== undefined ? {line:lineText} : {})
    });
    state.soil = r.soil; sync(); pane.close();
    const receipt = r.materialReceipt;
    const messages = {harvest:'Weed material collected',deposit:'Material deposited in the heap',collect:'Fertilizer collected',apply:'Fertilizer applied to this BAR'};
    tell(messages[receipt?.stage] || 'Material custody updated.');
  } catch (e) {
    try { await open(); } catch { /* The saved state is still authoritative. */ }
    tell(e.message); pane.close();
  } finally { busy = false; }
}
async function approachHeap() {
  if (busy) return;
  busy = true;
  try {
    await open();
    renderMaterials('Compost heap', heapMaterials(), () => pane.close());
  } catch(e) { tell(e.message); } finally { busy = false; }
}
function renderMaterialPlot(play,k) {
  const offers=plotMaterials(k);
  const back=()=>pane.close();
  renderMaterials('Tend this plot',offers,back,()=>{
    const count=state?.soil?.plots?.[k]?.fertilizerApplied||0;
    if(count)line('Fertilizer applied: '+count);
    button('Tend BAR',()=>renderOffers(play,k));
  });
}
const ready = VH.homeReady;
VH.homeReady = async (a) => {
  api = a;
  // Base scene initializes the geometry and passed motion rigs; all durable plot actions are replaced below.
  await ready(a);
  try {
    await open();
    // Navigation context may suggest a source, never confer custody. Resolve
    // only the same exact BAR from the current authenticated owned list.
    const restored=restoreBarId&&state.bars.find(b=>b.id===restoreBarId);
    if(restored)chosen=restored.id;
    if(state.soil){const r=await actionScene('enter');ownedScene=r.scene;sync();}
    if(state.soil)tell(restored?'Your BAR is selected: '+restored.title+'. Walk to one of your saved plots.':'Open your satchel, then approach one of your saved plots.');
  }
  catch (e) { sync(); tell(e.message); }
};
VH.plots = () => Object.fromEntries(Object.keys(state?.soil?.plots || {}).map(k => [k,visual(k)]));
VH.plot = k => { const p=state?.soil?.plots?.[k]; return p ? {s:visual(k),days:p.days} : null; };
VH.tick = () => {};
VH.label = a => !state?.soil || !validSlot(a.k) ? '' : !state.soil.plots[a.k] ? 'Inspect soil' : state.soil.plots[a.k]?.state === 'tilled' ? 'Plant a BAR' : plotMaterials(a.k).length ? 'Tend this plot' : state.soil.plots[a.k]?.fertilizerApplied ? 'Tend fertilized BAR' : state.soil.plots[a.k]?.barId ? 'Tend BAR' : '';
VH.busy = () => busy;
VH.spotLabel = to => to === 'compost' && !busy && state?.soil ? 'Compost heap' : '';
VH.woodNear = () => null;
VH.chopTree = () => {};
VH.go = to => { if(to==='compost'){void approachHeap();return true;}return true;};
VH.act = async (a) => {
  if (busy || !state?.soil || !ownedScene || walkRecovery) return;
  const p = state.soil.plots[a.k];
  if (!validSlot(a.k) || (p && !['tilled','planted','weeded'].includes(p.state))) { tell('This plot is not available in your saved soil.'); return; }
  if (p?.barId) chosen = p.barId;
  if (!chosen) { await inventory(); return; }
  busy = true;
  try {
    if(walkTask)await walkTask;
    if(walkRecovery)throw new Error('Reconnect here before tending a plot.');
    if(!ownedScene)throw new Error('Re-enter to reconnect at your entrance.');
    const r = await request('GET','/api/homestead?barId='+chosen);
    state.soil = r.soil; sync(); if(plotMaterials(a.k).length)renderMaterialPlot(r.play,a.k);else renderOffers(r.play,a.k,r.nativeFruit);
  } catch(e) { tell(e.message); } finally { busy = false; }
};
