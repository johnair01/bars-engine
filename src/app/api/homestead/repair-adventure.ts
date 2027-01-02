/** Projection of existing owned quest nesting and the existing Twine runner. No new quest, graph or reward ledger. */
import { createHash } from 'node:crypto'
import { z } from 'zod'
import { db } from '@/lib/db'
import { getOrCreateRun } from '@/actions/twine'
import { readOwnedSavedSoil } from '@/lib/between/farm-store'
import { settle, materialSatchelOf, compostHeapOf } from '@/lib/between/farm'
import { quoteNesting } from '@/lib/quest-grammar/nesting-quote'
import { readNativeRound } from '@/lib/cultivation/chat/native-bar'
import { playReadStored } from '@/lib/cultivation/chat/store'
import { materialSoilFor } from './material'
const Checkpoint = z.object({ owner:z.string(), source:z.string(), child:z.string(), story:z.string(), home:z.string(), slot:z.number().int(), plantedAt:z.string(), recurrence:z.string(), parentDigest:z.string(), entryDigest:z.string(), returned:z.boolean() }).strict()
type Checkpoint = z.infer<typeof Checkpoint>
const hash=(x:unknown)=>createHash('sha256').update(JSON.stringify(x)).digest('hex')
const parse=(s:string)=>{try { const x=JSON.parse(s);return x&&typeof x==='object'&&!Array.isArray(x)?x:{} } catch { return {} }}
const returnPath=(source:string)=>'/board/homestead?barId='+encodeURIComponent(source)
const childPath=(c:Checkpoint,runId:string)=>'/adventures/'+encodeURIComponent(c.story)+'/play?'+new URLSearchParams({questId:c.child,runId,returnTo:returnPath(c.source)})

/** Only a native owned parent/child relation, exact source association, assignment and published story can offer entry. */
export async function repairAdventureFor(owner:string,source:string) {
 const parent=await db.customBar.findFirst({where:{id:source,creatorId:owner,archivedAt:null,mergedIntoId:null},select:{campaignRef:true}})
 if(!parent)return null
 const saved=await readOwnedSavedSoil(db,owner)
 const native=await readNativeRound(db,owner,'bar-native-'+source,1)
 const binding=native?.payload.sourcePlot
 if(!saved||!binding||binding.homeId!==saved.homeId||native?.id!==source||native.payload.sourceSeedId!==source)return null
 const now=new Date(), farm=settle(saved.farm,now.toISOString().slice(0,10)), plot=farm.slots[String(binding.slot)]
 if(plot?.plant?.barId!==source||plot.plant.plantedAt!==binding.plantedAt)return null
 const children=await db.customBar.findMany({where:{parentId:source,sourceBarId:source,creatorId:owner,claimedById:owner,visibility:'private',moveType:'cleanUp',campaignRef:parent.campaignRef,archivedAt:null,mergedIntoId:null,twineStory:{isPublished:true}},select:{id:true,title:true,moveType:true,status:true,twineStoryId:true},orderBy:{id:'asc'},take:21})
 const play=await playReadStored(db,owner,'bar-native-'+source), soil=await materialSoilFor(db,owner,now)
 if(!soil)return null
 const eligible=[]
 for(const child of children){
  if(!child.twineStoryId||!quoteNesting(child.moveType).known)continue
  const assignment=await db.playerQuest.findUnique({where:{playerId_questId:{playerId:owner,questId:child.id}}})
  if(!assignment)continue
  const run=await db.twineRun.findUnique({where:{storyId_playerId_questId:{storyId:child.twineStoryId,playerId:owner,questId:child.id}}})
  const held=run?Checkpoint.safeParse(parse(run.cyoaState).repairReturn):null
  if(run&&held?.success){
   const c=held.data
   if(c.owner!==owner||c.source!==source||c.child!==child.id||c.story!==child.twineStoryId||c.home!==saved.homeId||c.slot!==binding.slot||c.plantedAt!==binding.plantedAt)continue
   const inputs=parse(assignment.inputs??'{}')
   const cleared=plot.state==='planted'&&[...materialSatchelOf(farm).map(m=>m.source),...compostHeapOf(farm).map(b=>b.source),...(plot.plant.fertilizer??[]).map(f=>f.material.source)].some(s=>s.recurrence===c.recurrence)
   const complete=!!run.completedAt&&assignment.status==='completed'&&inputs.completedViaTwine===true&&inputs.runId===run.id
   if(c.returned)continue
   const mode=cleared&&complete?'return':'resume'
   const digest=hash([c,run.id,run.cyoaState,run.completedAt,play.digest,soil.materialDigest,mode])
   eligible.push({mode,childId:child.id,title:child.title,runId:run.id,digest,path:childPath(c,run.id),checkpoint:c,runState:run.cyoaState,cleared,complete} as const)
   continue
  }
  if(run||assignment.status!=='assigned'||child.status!=='active'||plot.state!=='weeded'||!plot.plant.untendedSince||!soil.materialOffers.some(o=>o.action==='harvest_weed'&&o.barId===source&&o.slot===binding.slot))continue
  const recurrence=encodeURIComponent(JSON.stringify([binding.slot,source,binding.plantedAt,plot.plant.untendedSince]))
  const digest=hash([owner,source,child.id,child.twineStoryId,recurrence,play.digest,soil.materialDigest])
  const checkpoint:Checkpoint={owner,source,child:child.id,story:child.twineStoryId,home:saved.homeId,slot:binding.slot,plantedAt:binding.plantedAt,recurrence,parentDigest:play.digest,entryDigest:digest,returned:false}
  eligible.push({mode:'enter',childId:child.id,title:child.title,digest,checkpoint} as const)
 }
 if(children.length>20||eligible.length>1)return {mode:'blocked',reason:'ambiguous_or_incomplete_search'} as const
 if(eligible.length===1)return eligible[0]
 return plot.state==='weeded'?{mode:'blocked',reason:'incomplete_search'} as const:null
}
export function repairAdventureView(o:Awaited<ReturnType<typeof repairAdventureFor>>) {
 if(!o||o.mode==='blocked')return o
 return {mode:o.mode,childId:o.childId,title:o.title,digest:o.digest,...(o.mode==='enter'?{}:{path:o.path,runId:o.runId,cleared:o.cleared,complete:o.complete})}
}
export async function repairAdventurePick(owner:string,source:string,digest:string,action:'enter_repair'|'resume_repair'|'return_repair') {
 const o=await repairAdventureFor(owner,source)
 if(!o||o.mode==='blocked'||o.digest!==digest)return {ok:false,status:409,error:'The repair offer changed. Inspect the plot again.'} as const
 if(action==='enter_repair'&&o.mode==='enter'){
  const r=await getOrCreateRun(o.checkpoint.story,o.childId,owner)
  if(!r||'error' in r)return {ok:false,status:422,error:'The existing repair adventure is unavailable.'} as const
  const prior=parse(r.run.cyoaState)
  if(prior.repairReturn||r.run.completedAt)return {ok:false,status:409,error:'The repair run changed. Read it again.'} as const
  const saved=await db.twineRun.updateMany({where:{id:r.run.id,playerId:owner,questId:o.childId,cyoaState:r.run.cyoaState,completedAt:null},data:{cyoaState:JSON.stringify({...prior,repairReturn:o.checkpoint})}})
  if(saved.count!==1)return {ok:false,status:409,error:'The repair run changed. Read it again.'} as const
  return {ok:true,mode:'entered',runId:r.run.id,path:childPath(o.checkpoint,r.run.id)} as const
 }
 if(action==='resume_repair'&&o.mode==='resume'&&!o.complete){
  return {ok:true,mode:'resumed',runId:o.runId,path:o.path} as const
 }
 if(action==='return_repair'&&o.mode==='return'){
  const saved=await db.twineRun.updateMany({where:{id:o.runId,playerId:owner,questId:o.childId,cyoaState:o.runState},data:{cyoaState:JSON.stringify({...parse(o.runState),repairReturn:{...o.checkpoint,returned:true}})}})
  if(saved.count!==1)return {ok:false,status:409,error:'The repair run changed. Read it again.'} as const
  return {ok:true,mode:'returned',path:returnPath(source),barId:source,slot:o.checkpoint.slot} as const
 }
 return {ok:false,status:422,error:'Finish the repair and the child adventure before returning.'} as const
}

/** The return destination is derived from the actual retained run, never URL-supplied authority. */
export function repairReturnForRun(run:{id:string;playerId:string;questId:string|null;storyId:string;cyoaState:string}, owner:string, story:string, quest:string|undefined) {
 const held=Checkpoint.safeParse(parse(run.cyoaState).repairReturn)
 if(!held.success)return null
 const c=held.data
 if(c.returned||c.owner!==owner||run.playerId!==owner||c.story!==story||run.storyId!==story||c.child!==quest||run.questId!==quest||!/^c[a-z0-9]{24}$/.test(c.source))return null
 return returnPath(c.source)
}
