import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
vi.mock('@/lib/live/store', async orig => {
  const actual = await orig<typeof import('@/lib/live/store')>()
  return {...actual, readKitFile: async (path: string) => {
    const name = path.split('/')[1]
    const bytes = readFileSync(process.env.BARS_RETAINED_INTERVIEW_DIR + '/' + name + '.json')
    return {entry:{sha:createHash('sha256').update(bytes).digest('hex'),size:bytes.length},body:bytes}
  }}
})
import { db } from '@/lib/db'
import { beginLoopWork } from '@/lib/work/loop'
import { logMoveTool } from '@/lib/mcp/council-route-core-b'
import { buildMoveLog, readLedger } from '@/lib/board/move-log'
import { nextMove } from '@/lib/board/move-rules'
import { sessionWrite } from '@/lib/board/session-write'
import type { Principal } from '@/lib/mcp/council-route-core-a'

const dir=process.env.BARS_RETAINED_INTERVIEW_DIR
const enabled=!!dir && process.env.BARS_NAMED_OPENUP_PG_TEST==='1'
describe.skipIf(!enabled)('retained Open Up through real receiver and isolated PostgreSQL',()=>{
 const who:Principal={via:'oauth',playerId:'fixture-operator',clientId:'fixture-client',scope:'council',access:'admin'}
 const bindings = enabled ? JSON.parse(readFileSync(dir+'/bindings.json','utf8')).bindings as Array<{ticket:string;frame:string;sessionId:string;statePath:string;stateSha:string;revision:number;goal:string}> : []
 const sessions=new Map<string,Awaited<ReturnType<typeof beginLoopWork>>>()
 beforeAll(async()=>{
   if(!process.env.DATABASE_URL || !['127.0.0.1','localhost','[::1]'].includes(new URL(process.env.DATABASE_URL).hostname)) throw Error('isolated test database only')
   const sql=readFileSync('prisma/migrations/20261207130000_board_doc_heads/migration.sql','utf8')
   const fn=sql.match(/CREATE OR REPLACE FUNCTION[\s\S]*?\$\$ LANGUAGE plpgsql;/)![0]
   await db.$executeRawUnsafe(fn)
   await db.$executeRawUnsafe('DROP TRIGGER IF EXISTS board_saves_doc_heads ON board_saves')
   await db.$executeRawUnsafe('CREATE TRIGGER board_saves_doc_heads AFTER INSERT ON board_saves FOR EACH ROW EXECUTE FUNCTION board_doc_heads_upsert()')
   const invite=await db.invite.create({data:{token:'fixture-named-openup'}})
   await db.player.create({data:{id:who.playerId,name:'Fixture Operator',contactType:'email',contactValue:'fixture@example.invalid',inviteId:invite.id}})
   await db.boardSave.create({data:{board:'council',collection:'records',docId:'fixture-binding',data:{kind:'research',title:'Retained binding fixture',body:JSON.stringify({bindings})}}})
   for(const b of bindings){
     if(!sessions.has(b.ticket)){
       await db.workTicket.create({data:{id:b.ticket,sourceKey:'fixture/'+b.ticket,title:'Fixture ticket',brief:'Isolated retained replay',basis:{contract:{repo:'johnair01/bars-engine',files:['src/a.ts'],done:'fixture',goal:'fixture'}},lane:'freebuff',lanes:['freebuff']}})
       const claim=await beginLoopWork(db,{ticketId:b.ticket,worker:sessions.size===0?'Surveyor':sessions.size===1?'Tiller':'Gardener',who})
       if(!claim.ok) throw Error(claim.error)
       sessions.set(b.ticket,claim)
       await wake(b.ticket,'root')
     }
     if(b.frame!=='root') await wake(b.ticket,b.frame)
   }
 },30000)
 async function wake(ticket:string,frame:string){
   const m=buildMoveLog({ticket,move:'wakeUp',result:'Isolated historical Wake Up fixture '+frame,record:{move:'wakeUp',frame,...(frame==='root'?{}:{parentFrame:'root'}),cites:['ticket:'+ticket]},at:new Date().toISOString()})
   if(!m.ok) throw Error(m.errors.join(';'))
   const w=await sessionWrite(db,[{collection:'records',docId:m.docId,data:m.data}])
   expect(w.refused).toEqual([])
 }
 afterAll(async()=>{await db.$disconnect()})
 it('all supplied exact retained states traverse the actual receiver, persist the real identity and advance once',async()=>{
  expect(bindings.length).toBeGreaterThanOrEqual(4)
  for(const b of bindings){
   const begin=sessions.get(b.ticket)!
   if(!begin.ok) throw Error(begin.error)
   const witness={source:'agent-ouroboros',sessionId:b.sessionId,statePath:b.statePath,stateSha:b.stateSha,revision:b.revision,sourceRecord:'fixture-binding',actorPlayerId:begin.session.playerId,goal:b.goal,decision:'choose'}
   const workSession={sessionKey:begin.sessionKey,claimId:begin.claim.id,fencingToken:begin.claim.fencingToken}
   const args={ticket:b.ticket,frame:b.frame,move:'openUp',result:'Isolated fixture decision: retained exploration',interview:witness,workSession,dry:false}
   expect(nextMove(await readLedger(db,b.ticket),b.frame).next).toBe('openUp')
   expect((await logMoveTool({...args,workSession:{...workSession,fencingToken:workSession.fencingToken+1}},who)).isError).toBe(true)
   expect((await logMoveTool(args,{...who,playerId:'another-principal'})).isError).toBe(true)
   await db.workTicket.update({where:{id:b.ticket},data:{attempts:{increment:1}}})
   expect((await logMoveTool(args,who)).isError).toBe(true)
   await db.workTicket.update({where:{id:b.ticket},data:{attempts:{decrement:1}}})
   expect((await logMoveTool({...args,interview:{...witness,actorPlayerId:'another-worker'}},who)).isError).toBe(true)
   const [a,c]=await Promise.all([logMoveTool(args,who), logMoveTool(args,who)])
   if(a.isError||c.isError) throw Error(JSON.stringify([a,c]))
   const records=[a,c].map(r=>JSON.parse((r.content[0] as {text:string}).text))
   expect(records.map(r=>r.already).sort()).toEqual([false,true])
   expect(records.find(r=>!r.already).readBack).toBe(true)
   const saved=await db.boardSave.findMany({where:{docId:records[0].docId}})
   expect(saved).toHaveLength(1)
   expect(saved[0].data).toMatchObject({provenance:{agentPlayerId:begin.session.playerId,namedClaimId:begin.claim.id,record:{interview:witness}}})
   expect(JSON.stringify(saved[0].data)).not.toContain(begin.sessionKey)
   expect(nextMove(await readLedger(db,b.ticket),b.frame).next).toBe('cleanUp')
   console.log(JSON.stringify({ticket:b.ticket,frame:b.frame,next:'cleanUp',docId:records[0].docId,oneSave:saved.length,readBack:true}))
  }
 },30000)
})
