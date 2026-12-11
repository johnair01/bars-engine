import { PrismaClient } from '@prisma/client'
import { createHash, randomUUID } from 'node:crypto'
import { expect, it, vi } from 'vitest'
import { admitNativePilot } from './native-worker-admission'
import { readLiveRevision } from '@/lib/live/store'
vi.mock('@/lib/live/store',()=>({MAX_FILE_BYTES:3*1024*1024,readLiveRevision:vi.fn()}))
import { reviewNativeDeposit } from './native-publication-review'
import { stageNativeDeposit } from './native-deposit-stage'
import { backend } from '@/lib/board/content-store'
vi.mock('@/lib/board/content-store',()=>({backend:vi.fn()}))
import { nativeWorkerClaim } from './native-worker-claim'
import { nativeWorkerMove } from './native-worker-fence'
it('allows exactly one concurrent claim and refuses stale completion',async()=>{
 if(process.env.NATIVE_WORKER_DB_TRIAL !== '1' || !process.env.DATABASE_URL?.includes('127.0.0.1:5432/native_worker_trial')) throw new Error('Isolated trial database required')
 const db=new PrismaClient()
 const id=randomUUID()
 const who={via:'oauth',scope:'council',playerId:'fixture',clientId:'client'}
 vi.stubEnv('NATIVE_WORKER_ENABLED','1')
 vi.stubEnv('NATIVE_WORKER_PLAYER_ID',who.playerId)
 vi.stubEnv('NATIVE_WORKER_CLIENT_SHA256',createHash('sha256').update(who.clientId).digest('hex'))
 vi.stubEnv('NATIVE_WORKER_PILOT_TICKET_ID',id)
 vi.stubEnv('NATIVE_WORKER_PILOT_SOURCE_LANE','claude')
 try {
 await db.workTicket.create({data:{id,sourceKey:id,title:'Trial',brief:'Trial',basis:{contract:{repo:'fixture/repo',files:['README.md'],done:'receipt',goal:'test claim'}},lanes:['claude'],lane:'claude'}})
 expect(await admitNativePilot(db,'wrong-id')).toEqual({ok:false})
 const bytes=new TextEncoder().encode('pilot artifact')
 const sha256=createHash('sha256').update(bytes).digest('hex')
 await db.workTicket.update({where:{id},data:{basis:{artifactContract:{version:1,inputs:[{kind:'live',path:'fixture/input.js',sha256}],output:{kind:'isolated-live',namespace:'portable-trial'},goal:'trial',done:'receipt'}}}})
 vi.mocked(readLiveRevision).mockResolvedValue(null)
 expect(await admitNativePilot(db,id)).toEqual({ok:false})
 expect((await db.workTicket.findUniqueOrThrow({where:{id}})).lane).toBe('claude')
 vi.mocked(readLiveRevision).mockImplementation(async()=>({body:new ReadableStream({start(c){c.enqueue(bytes);c.close()}}),entry:{sha:sha256,type:'text/plain',size:bytes.length,at:''}}))
 const admissions=await Promise.all([admitNativePilot(db,id),admitNativePilot(db,id)])
 expect(admissions.filter(x=>x.ok)).toHaveLength(1)
 expect(await db.workTicket.count({where:{id}})).toBe(1)
 vi.mocked(readLiveRevision).mockResolvedValueOnce(null)
 expect(await nativeWorkerClaim(db,who,id)).toBeNull()
 const claims=await Promise.all([nativeWorkerClaim(db,who,id),nativeWorkerClaim(db,who,id)])
 expect(claims.filter(Boolean)).toHaveLength(1)
 const winner=claims.find(x=>x)!
 const write=vi.fn(async()=>{})
 vi.mocked(backend).mockReturnValue({write,read:async()=>null})
 const output=[{path:'portable-trial/output.js',bytes}]
 expect(await stageNativeDeposit(db,who,id,winner.attempts+1,output)).toBeNull()
 expect(write).not.toHaveBeenCalled()
 const staged=await stageNativeDeposit(db,who,id,winner.attempts,output)
 expect(staged).not.toBeNull()
 vi.stubEnv('NATIVE_WORKER_APPROVED_DEPOSIT_SHA256',staged!.digest)
 expect(await reviewNativeDeposit(db,id,winner.attempts,staged!.digest,'trial evidence')).toBe(false)
 vi.mocked(backend).mockReturnValue({write,read:async()=>({body:new ReadableStream({start(c){c.enqueue(bytes);c.close()}})})})
 expect(await reviewNativeDeposit(db,id,winner.attempts,staged!.digest,'trial evidence')).toBe(true)
 expect(write).toHaveBeenCalledWith('native-stage/'+sha256,bytes,'application/octet-stream')
 expect(await nativeWorkerMove(db,who,id,winner.attempts+1,'done','stale')).toEqual({ok:false})
 expect(await nativeWorkerMove(db,who,id,winner.attempts,'done','trial receipt')).toEqual({ok:true})
 expect((await db.workTicket.findUniqueOrThrow({where:{id}})).result).toBe('trial receipt')
 } finally {await db.workTicket.deleteMany({where:{id}});await db.$disconnect();vi.unstubAllEnvs()}
},30000)
