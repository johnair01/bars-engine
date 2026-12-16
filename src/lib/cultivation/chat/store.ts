import { createHash } from 'node:crypto'
import type { PrismaClient } from '@prisma/client'
import { assertCanCreatePrivateDraft } from '@/lib/vault-limits'
import { digestOf, newPlay, playRead, playSay, refuse, type PlayAnswer, type PlayRecord } from './play'
import { createNativeRound, readNativeGame, tendNativeRound, type NativePayload, type Reading } from './native-bar'

type Db = Pick<PrismaClient, '$transaction' | 'customBar'>

/** The native BARs are the sole durable history. Reconstruct the pure chat renderer from them. */
async function loadPlay(db: Db, playerId: string, game: string) {
  const rounds = await readNativeGame(db,playerId,game)
  const current = rounds.at(-1)
  const record: PlayRecord = {
    ...newPlay(game),
    completed: rounds.slice(0,-1).map(r=>r.payload.events),
    events: current?.payload.events ?? [],
  }
  return { record,current,rounds }
}
type Held = Awaited<ReturnType<typeof loadPlay>>
function storedDigest(held:Held):string {
  const base=digestOf(held.record)
  if(!held.rounds.some(r=>r.payload.before||r.payload.after)) return base
  return createHash('sha256').update(JSON.stringify([base,held.rounds.map(r=>[r.payload.before??null,r.payload.after??null])])).digest('hex')
}
function withBar(answer:PlayAnswer,held:Held):PlayAnswer {
  const digest=storedDigest(held)
  return {...answer,digest,text:answer.text.replace(/State [0-9a-f]{12}\.$/,'State '+digest.slice(0,12)+'.'),
    ...(held.current?{barId:held.current.id,recorded:held.current.payload}:{}),rounds:held.rounds.map(r=>r.id)}
}
export async function playReadStored(db: Db, playerId: string, game: string, text?: string, round?:number): Promise<PlayAnswer> {
  const held=await loadPlay(db,playerId,game)
  if(round!==undefined && round!==held.current?.payload.round) {
    const current=held.rounds.find(r=>r.payload.round===round)
    if(!current)return withBar(refuse(held.record,'Requested native BAR round not found.'),held)
    const rounds=held.rounds.slice(0,round)
    const record={...newPlay(game),completed:rounds.slice(0,-1).map(r=>r.payload.events),events:current.payload.events}
    const historical=withBar(playRead(record,text),{record,current,rounds})
    return {...historical,moves:[],text:'Completed private BAR round '+round+'. Read the current round to continue.'}
  }
  return withBar(playRead(held.record,text),held)
}

export async function playSayStored(db: Db, playerId: string, game: string, say: string, digest: string): Promise<PlayAnswer> {
  const held=await loadPlay(db,playerId,game)
  if(digest!==storedDigest(held))return withBar(refuse(held.record,'This BAR changed since you last saw it. Here is where it stands now.'),held)
  const { answer, next }=playSay(held.record,say,digestOf(held.record))
  if (!next) return withBar(answer,held)
  const round=next.completed.length+1
  const isNewRound=!held.current || held.current.payload.round!==round
  if(isNewRound){
    const cap=await assertCanCreatePrivateDraft(playerId)
    if(!cap.ok)return withBar(refuse(held.record,cap.error),held)
  }
  const payload:NativePayload={...(isNewRound?{}:held.current!.payload),version:1,game,round,events:next.events}
  const saved=isNewRound
    ? await createNativeRound(db,playerId,payload,held.current?.revision)
    : await tendNativeRound(db,playerId,game,round,held.current!.revision,payload)
  const current=await loadPlay(db,playerId,game)
  if (saved) return withBar(digestOf(current.record)===digestOf(next)?answer:playRead(current.record),current)
  return withBar(refuse(current.record,'This BAR changed since you last saw it. Here is where it stands now.'),current)
}


// Only explicit complete human-reported readings are accepted; no model infers a charge.
const KEYS=['wood','fire','earth','metal','water'] as const
function validReading(input:unknown):Reading|null {
  if(!input||typeof input!=='object')return null
  const r=input as Record<string,unknown>
  if(Object.keys(r).length!==2)return null
  const out:Reading={satisfied:{},dissatisfied:{}}
  for(const kind of ['satisfied','dissatisfied'] as const){
    const raw=r[kind]
    if(!raw||typeof raw!=='object'||Array.isArray(raw)||Object.keys(raw).length!==5)return null
    for(const key of KEYS){
      const n=(raw as Record<string,unknown>)[key]
      if(typeof n!=='number'||!Number.isInteger(n)||n<0||n>5)return null
      out[kind][key]=n
    }
  }
  return out
}
export async function recordPlayReading(db:Db,playerId:string,game:string,digest:string,when:'before'|'after',input:unknown):Promise<PlayAnswer>{
  const held=await loadPlay(db,playerId,game)
  const deny=(why:string)=>withBar(refuse(held.record,why),held)
  if(!held.current)return deny('Plant your private BAR before recording a reading.')
  const reading=validReading(input)
  if(!reading)return deny('Confirm all five satisfied and dissatisfied element readings as integers from 0 to 5.')
  const previous=held.current.payload[when]
  if(previous && JSON.stringify(previous)===JSON.stringify(reading))return withBar(playRead(held.record),held)
  if(digest!==storedDigest(held))return deny('This BAR changed since you last saw it.')
  if(previous)return deny('Confirmed reading cannot be rewritten.')
  const phase=playRead(held.record).phase
  if(when==='before' && !['planted','tended','move_chosen'].includes(phase))return deny('The before reading must precede practice.')
  if(when==='after' && phase!=='refined')return deny('Confirm the outcome first.')
  const saved=await tendNativeRound(db,playerId,game,held.current.payload.round,held.current.revision,{...held.current.payload,[when]:reading})
  const current=await loadPlay(db,playerId,game)
  return withBar(saved?playRead(current.record):refuse(current.record,'This BAR changed since you last saw it.'),current)
}
