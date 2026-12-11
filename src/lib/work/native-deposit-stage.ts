import type { Prisma, PrismaClient } from '@prisma/client'
import { nativeWorkerGrant } from './native-worker-grant'
import { nativeDepositPlan } from './native-deposit-plan'
import { backend } from '@/lib/board/content-store'
type Db=PrismaClient|Prisma.TransactionClient
export async function stageNativeDeposit(db:Db,who:Parameters<typeof nativeWorkerGrant>[0],id:string,attempt:number,files:{path:string;bytes:Uint8Array}[]) {
 const grant=nativeWorkerGrant(who)
 if(!grant||id!==process.env.NATIVE_WORKER_PILOT_TICKET_ID||!Number.isSafeInteger(attempt)||attempt<1)return null
 const fence={id,lane:grant.lane,state:'claimed',claimedBy:grant.claimant,attempts:attempt}
 const t=await db.workTicket.findFirst({where:{...fence,leaseUntil:{gt:new Date()}}})
 if(!t)return null
 const basis=(t.basis??{}) as Record<string,unknown>
 const snapshot=files.map(f=>({path:f.path,bytes:new Uint8Array(f.bytes)}))
 const plan=nativeDepositPlan(basis.artifactContract,id,attempt,snapshot)
 if(!plan)return null
 const store=backend();if(!store)return null
 for(const f of snapshot){
  const entry=plan.entries.find(e=>e.path===f.path)!
  await store.write('native-stage/'+entry.sha256,f.bytes,'application/octet-stream')
 }
 const changed=await db.workTicket.updateMany({where:{...fence,leaseUntil:{gt:new Date()},updatedAt:t.updatedAt},data:{basis:{...basis,nativeDeposit:plan} as Prisma.InputJsonValue}})
 return changed.count===1?plan:null
}
