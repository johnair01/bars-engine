import { PrismaClient } from '@prisma/client'
import { createHash, randomUUID } from 'node:crypto'
import { expect, it, vi } from 'vitest'
import { admitNativePilot } from './native-worker-admission'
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
 const admissions=await Promise.all([admitNativePilot(db,id),admitNativePilot(db,id)])
 expect(admissions.filter(x=>x.ok)).toHaveLength(1)
 expect(await db.workTicket.count({where:{id}})).toBe(1)
 const claims=await Promise.all([nativeWorkerClaim(db,who,id),nativeWorkerClaim(db,who,id)])
 expect(claims.filter(Boolean)).toHaveLength(1)
 const winner=claims.find(x=>x)!
 expect(await nativeWorkerMove(db,who,id,winner.attempts+1,'done','stale')).toEqual({ok:false})
 expect(await nativeWorkerMove(db,who,id,winner.attempts,'done','trial receipt')).toEqual({ok:true})
 expect((await db.workTicket.findUniqueOrThrow({where:{id}})).result).toBe('trial receipt')
 } finally {await db.workTicket.deleteMany({where:{id}});await db.$disconnect();vi.unstubAllEnvs()}
},30000)
