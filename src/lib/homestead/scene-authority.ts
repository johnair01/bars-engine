/** Only server-authenticated owner input commands can advance this scene.
 * Client coordinates, screenshots, DOM events and claimed animation strikes are never receipts.
 */
import { randomUUID } from 'node:crypto'
import type { Prisma, PrismaClient } from '@prisma/client'
import { MAP_REVISION, ENTRY, FIELD, SOLIDS, type MapPoint } from './scene-map'
import { commitLanding } from './landing'
import { readOwnedSavedSoil } from '../between/farm-store'

type Db = Pick<PrismaClient, 'betweenPrivate' | 'betweenGarden'>
type Act = 'till' | 'plant'
type Placement = { id: string; act: Act; slot: number; barId: string; digest: string; sourceRevision: string; soilRevision: string; stance: MapPoint; contact: MapPoint; approachTick: number; startAt: number; readyAt: number; expiresAt: number }
export type ScenePlacementIntent = { session: string; event: string; act: Act; slot: number; digest: string }
type SceneState = { schema: 1; map: string; owner: string; home: string; session: string; pos: MapPoint; tick: number; moved: number; lastAt: number; event?: Placement; lastEvent?: string }
const KEY = 'homestead-scene-v1'
export const STEP_MS = 250
const STEP_METRES = 0.5
const now = () => Date.now()
const dirs = { N:[0,1], NE:[Math.SQRT1_2,Math.SQRT1_2], E:[1,0], SE:[Math.SQRT1_2,-Math.SQRT1_2], S:[0,-1], SW:[-Math.SQRT1_2,-Math.SQRT1_2], W:[-1,0], NW:[-Math.SQRT1_2,Math.SQRT1_2] } as const
type Dir = keyof typeof dirs
const where = (home: string, owner: string) => ({ gardenId_playerId_key: { gardenId:home, playerId:owner, key:KEY } })
const distance = (a:MapPoint,b:MapPoint) => Math.hypot(a.x-b.x,a.z-b.z)
export function bedPoint(slot:number): MapPoint | null {
  return Number.isSafeInteger(slot) && slot >= 0 && slot < 154
    ? { x: 4.5 + slot%14, z: 6.7 + Math.floor(slot/14)*1.3 } : null
}
const clear = (p:MapPoint,room=.35) => p.x>=.4 && p.x<=75.6 && p.z>=.4 && p.z<=71.6 && !SOLIDS.some(([x,z,w,d])=>Math.abs(p.x-x)<w/2+room && Math.abs(p.z-z)<d/2+room)
function clearPath(a:MapPoint,b:MapPoint,room=.35) {
  const n=Math.max(1,Math.ceil(distance(a,b)/.05))
  for(let i=0;i<=n;i++) if(!clear({x:a.x+(b.x-a.x)*i/n,z:a.z+(b.z-a.z)*i/n},room))return false
  return true
}
/** The 24-angle inherited working stance rule, with pinned field/solid boundaries.
 * An already-near avatar may make the short runner approach, never cross the field from afar.
 */
export function placementStance(pos:MapPoint,slot:number,act:Act): MapPoint|null {
  const bed=bedPoint(slot); if(!bed || distance(pos,bed)>1.5 || pos.x<FIELD.x0 || pos.x>FIELD.x1 || pos.z<FIELD.z0 || pos.z>FIELD.z1)return null
  const room=act==='plant'?.6:.45, dist=.95, angle=Math.atan2(pos.z-bed.z,pos.x-bed.x)
  let best:MapPoint|null=null
  for(let i=0;i<24;i++){const a=angle+i*2*Math.PI/24,p={x:bed.x+Math.cos(a)*dist,z:bed.z+Math.sin(a)*dist}
    if(p.x<FIELD.x0+room||p.x>FIELD.x1-room||p.z<FIELD.z0+room||p.z>FIELD.z1-room||!clear(p,room)||!clearPath(pos,p)||distance(pos,p)>1.7)continue
    if(!best||distance(pos,p)<distance(pos,best)-1e-9)best=p
  }
  return best
}
function state(raw:unknown,owner:string,home:string):SceneState|null {
  if(!raw||typeof raw!=='object'||Array.isArray(raw))return null
  const s=raw as SceneState
  return s.schema===1&&s.map===MAP_REVISION&&s.owner===owner&&s.home===home&&typeof s.session==='string'&&s.pos&&Number.isFinite(s.pos.x)&&Number.isFinite(s.pos.z)&&Number.isSafeInteger(s.tick)&&Number.isFinite(s.lastAt)&&Number.isFinite(s.moved)?s:null
}
async function load(db:Db,home:string,owner:string) {
  const row=await db.betweenPrivate.findUnique({where:where(home,owner)})
  return row ? {row,s:state(row.data,owner,home)} : null
}
async function save(db:Db,home:string,owner:string,previous: Awaited<ReturnType<typeof load>>,next:SceneState) {
  const data=next as unknown as Prisma.InputJsonValue
  return previous ? (await db.betweenPrivate.updateMany({where:{gardenId:home,playerId:owner,key:KEY,updatedAt:previous.row.updatedAt,data:{equals:previous.row.data as Prisma.InputJsonValue}},data:{data}})).count===1
    : (await db.betweenPrivate.createMany({data:[{gardenId:home,playerId:owner,key:KEY,data}],skipDuplicates:true})).count===1
}
const project=(s:SceneState) => ({session:s.session,map:s.map,pos:s.pos,tick:s.tick,pending:s.event?{event:s.event.id,slot:s.event.slot,act:s.event.act,stance:s.event.stance,readyAt:s.event.readyAt}:null})
const refuse=(error:string)=>({ok:false as const,error,status:409})
export async function enterScene(db:Db,owner:string) {
  const soil=await readOwnedSavedSoil(db,owner); if(!soil)return refuse('Your saved Homestead is not available.')
  const prev=await load(db,soil.homeId,owner),t=now()
  const next:SceneState={schema:1,map:MAP_REVISION,owner,home:soil.homeId,session:randomUUID(),pos:{...ENTRY},tick:0,moved:0,lastAt:t-STEP_MS}
  if(!await save(db,soil.homeId,owner,prev,next))return refuse('The Homestead session changed; enter again.')
  return {ok:true as const,scene:project(next)}
}
async function owned(db:Db,owner:string,session:unknown) {
  if(typeof session!=='string')return null
  const soil=await readOwnedSavedSoil(db,owner); if(!soil)return null
  const prev=await load(db,soil.homeId,owner)
  return prev?.s?.session===session ? {soil,prev,s:prev.s} : null
}
export function directionStep(pos:MapPoint,direction:Dir): MapPoint {
  const [dx,dz]=dirs[direction],dest={x:pos.x+dx*STEP_METRES,z:pos.z+dz*STEP_METRES}
  return clearPath(pos,dest)?dest:pos
}
export async function sceneState(db:Db,owner:string,session:unknown) {
  const current=await owned(db,owner,session)
  return current ? project(current.s) : null
}
export async function stepScene(db:Db,owner:string,session:unknown,direction:unknown,expectedTick?:unknown) {
  const current=await owned(db,owner,session);if(!current)return refuse('Enter your owned Homestead again.')
  const {soil,prev,s}=current,t=now()
  if(typeof direction!=='string'||!Object.hasOwn(dirs,direction))return refuse('Choose a walking direction.')
  // Older cached scene clients may omit this field. The recovery-capable
  // client always pins its observed tick; a delayed/repeated packet cannot
  // move the owner after its tick has been consumed or fenced.
  if(expectedTick!==undefined&&(!Number.isSafeInteger(expectedTick)||expectedTick!==s.tick))return refuse('The Homestead movement tick changed; reconnect here.')
  if(s.event)return refuse('Finish or cancel the current plot action before walking.')
  if(t-s.lastAt<STEP_MS)return {ok:true as const,scene:project(s)}
  const pos=directionStep(s.pos,direction as Dir)
  const next={...s,pos,tick:s.tick+1,moved:s.moved+distance(pos,s.pos),lastAt:t}
  if(!await save(db,soil.homeId,owner,prev,next))return refuse('The Homestead position changed; enter again.')
  return {ok:true as const,scene:project(next)}
}
/** Resolve exactly one uncertain walking command without replaying it.
 * If it committed, return the same owner's authoritative position. If it has
 * not, consume its expected tick with a no-motion CAS. A still-in-flight
 * step then either loses its CAS or refuses its now-stale expected tick.
 * No mana, movement distance, lastAt, plot, or placement event changes.
 */
export async function recoverSceneStep(db:Db,owner:string,session:unknown,expectedTick:unknown) {
  if(typeof expectedTick!=='number'||!Number.isSafeInteger(expectedTick)||expectedTick<0||expectedTick>=Number.MAX_SAFE_INTEGER)
    return refuse('Read your current Homestead movement tick.')
  for(let attempt=0;attempt<3;attempt++){
    const current=await owned(db,owner,session)
    if(!current)return {...refuse('Enter your owned Homestead again.'),code:'scene-session-missing' as const}
    const {soil,prev,s}=current
    if(s.event)return refuse('Finish or cancel the current plot action before reconnecting.')
    if(s.tick===expectedTick+1)return {ok:true as const,scene:project(s),recovery:'observed' as const}
    if(s.tick!==expectedTick)return refuse('Your Homestead movement tick no longer matches.')
    const next={...s,tick:s.tick+1}
    if(await save(db,soil.homeId,owner,prev,next))return {ok:true as const,scene:project(next),recovery:'fenced' as const}
    // A concurrent step or another recovery won. Read its committed result.
  }
  return refuse('Your Homestead position is changing; reconnect here.')
}
export async function beginScenePlacement(db:Db,owner:string,session:unknown,input:{act:Act;slot:number;barId:string;digest:string;sourceRevision:string;soilRevision:string}) {
  const current=await owned(db,owner,session);if(!current)return refuse('Enter your owned Homestead again.')
  const {soil,prev,s}=current,t=now()
  if(s.event||s.moved<=0||soil.revision.toISOString()!==input.soilRevision)return refuse('Walk to the plot and inspect its current action.')
  const contact=bedPoint(input.slot),stance=placementStance(s.pos,input.slot,input.act)
  if(!contact||!stance)return refuse('Walk into working range of this exact plot.')
  const cell=soil.farm.slots[String(input.slot)]
  if(input.act==='till'&&cell||input.act==='plant'&&(!cell||cell.state!=='tilled'||cell.plant))return refuse('This plot no longer offers that action.')
  // Server-owned motion timeline. The runner's short stance approach is collision-checked above.
  // Wind-up/drop + seed fall cannot occur before the server starts the clip. Client strike
  // callbacks merely ask the receiver to read the now-completed timeline, never attest contact.
  const startAt=t+Math.max(250,Math.ceil(distance(s.pos,stance)/1.7*1000))
  // Pinned Sect Woman B clip metadata: Farm_PlantSeed 57 frames, 2.76666665s
  // (farm-clips.sect-woman-b.json e8a8ff94…), 0.4s take/give and optional
  // 0.25s draw in move-runner.js; hoe swing 55 frames / 24fps, pull frame 38
  // (hoe-swing.sect-woman-b.json ab4a910f…). Complete the return too.
  const readyAt=startAt+(input.act==='plant'?3817:3050)
  const event:Placement={...input,id:randomUUID(),stance,contact,approachTick:s.tick,startAt,readyAt,expiresAt:readyAt+60000}
  const next={...s,event,tick:s.tick+1,lastAt:t}
  if(!await save(db,soil.homeId,owner,prev,next))return refuse('The Homestead action changed; inspect again.')
  return {ok:true as const,scene:project(next)}
}
export async function cancelScenePlacement(db:Db,owner:string,session:unknown,event:unknown) {
  const current=await owned(db,owner,session); if(!current||!current.s.event||current.s.event.id!==event)return refuse('That plot action is no longer current.')
  const {soil,prev,s}=current,{event:_removed,...next}=s
  if(!await save(db,soil.homeId,owner,prev,{...next,tick:s.tick+1,lastAt:now()}))return refuse('The Homestead action changed.')
  return {ok:true as const,scene:project(next)}
}
export async function readScenePlacement(db:Db,owner:string,session:unknown,event:unknown) {
  const current=await owned(db,owner,session),p=current?.s.event,t=now()
  if(!current||!p||p.id!==event||t<p.readyAt||t>p.expiresAt)return null
  return {barId:p.barId,intent:{session:current.s.session,event:p.id,act:p.act,slot:p.slot,digest:p.digest} satisfies ScenePlacementIntent}
}
/** Invoked inside the existing farm/source transaction. CAS consumes the exact owner-scoped event;
 * caller must abort the whole transaction if any subsequent native write or soil CAS fails.
 */
export async function consumeScenePlacement(tx:Db,owner:string,intent:ScenePlacementIntent,expected:{home:string;barId:string;sourceRevision:string;soilRevision:string;slot:number;act:Act}) {
  const prev=await load(tx,expected.home,owner),s=prev?.s,p=s?.event,t=now()
  if(!prev||!s||!p||s.session!==intent.session||p.id!==intent.event||p.digest!==intent.digest||p.slot!==intent.slot||p.act!==intent.act||
     p.barId!==expected.barId||p.sourceRevision!==expected.sourceRevision||p.soilRevision!==expected.soilRevision||p.slot!==expected.slot||p.act!==expected.act||t<p.readyAt||t>p.expiresAt)return false
  const contact=bedPoint(p.slot),stance=placementStance(s.pos,p.slot,p.act)
  if(!contact||!stance||distance(stance,p.stance)>1e-6||distance(contact,p.contact)>1e-6||p.approachTick<1||s.tick!==p.approachTick+1)return false
  const consume=async()=>{const {event:_spent,...next}=s;return save(tx,s.home,owner,prev,{...next,pos:p.stance,lastEvent:p.id,tick:s.tick+1,lastAt:t})}
  if(p.act==='till')return consume()
  // Reuse the native landing contract. The only witness is the scene server's
  // pinned map, own approach tick, ordered clip clock, contact and exact custody revisions.
  // 'plant' is the landing contract's action marker, not a claim of campaign
  // milestone acceptance. Existing sourceRevision binds native campaign and LensGoal.
  const key={instance:s.home,bed:String(p.slot),seed:p.barId,milestone:'plant',revision:expected.soilRevision}
  const point=(q:MapPoint)=>[q.x,0,q.z] as const
  try { return await commitLanding(owner,key,{canonicalScene:MAP_REVISION,serializable:run=>run({
    current:async()=>({owner,instance:s.home,scene:MAP_REVISION,revision:expected.soilRevision,bed:{id:key.bed,owner,instance:s.home,state:'tilled',stand:point(stance),landing:point(contact),tolerance:.01},source:{id:p.barId,owner,revision:expected.sourceRevision,milestone:'plant',available:true}}),
    witnessed:async()=>({...key,actor:owner,scene:MAP_REVISION,event:'seed-landed',sourceRevision:p.sourceRevision,stand:point(p.stance),contact:point(p.contact),approachTick:p.approachTick,landingTick:p.approachTick+1,validThrough:p.approachTick+2,consumed:false}),
    tick:()=>p.approachTick+2,commit:consume,
  })}) } catch (e) {
    // consume performs one CAS and never partially writes. Failed event CAS
    // leaves the existing source and soil transaction free to return refusal.
    if (e instanceof Error && e.message==='Homestead placement changed during commit') return false
    throw e
  }
}
