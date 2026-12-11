import type { Prisma, PrismaClient } from '@prisma/client'
import { artifactContractValid } from './artifact-contract'
import { nativeDepositPlan } from './native-deposit-plan'
import { backend } from '@/lib/board/content-store'
type Db=PrismaClient|Prisma.TransactionClient
// Server-side operator primitive; never expose through worker grant.
export async function reviewNativeDeposit(db:Db,id:string,attempt:number,digest:string,evidence:string) {
 if(process.env.NATIVE_WORKER_ENABLED!=='1'||id!==process.env.NATIVE_WORKER_PILOT_TICKET_ID||digest!==process.env.NATIVE_WORKER_APPROVED_DEPOSIT_SHA256||!evidence.trim())return false
 const t=await db.workTicket.findFirst({where:{id,lane:'chatgpt',state:'claimed',attempts:attempt,leaseUntil:{gt:new Date()}}})
 if(!t)return false
 const basis=(t.basis??{}) as Record<string,unknown>
 const plan=basis.nativeDeposit as ReturnType<typeof nativeDepositPlan>
 if(!artifactContractValid(basis.artifactContract)||!plan||plan.digest!==digest||plan.ticketId!==id||plan.attempt!==attempt||plan.namespace!==basis.artifactContract.output.namespace||!Array.isArray(plan.entries)||plan.entries.length>20)return false
 const store=backend();if(!store)return false
 const files=[]
 for(const entry of plan.entries){
  if(!/^[a-f0-9]{64}$/.test(entry.sha256)||!Number.isSafeInteger(entry.size)||entry.size<0||entry.size>3*1024*1024)return false
  const got=await store.read('native-stage/'+entry.sha256);if(!got)return false
  const reader=got.body.getReader();const chunks:Uint8Array[]=[];let size=0
  try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>entry.size)return false;chunks.push(value)}}finally{await reader.cancel().catch(()=>{});reader.releaseLock()}
  if(size!==entry.size)return false
  const bytes=new Uint8Array(size);let offset=0;for(const c of chunks){bytes.set(c,offset);offset+=c.length}
  files.push({path:entry.path,bytes})
 }
 const verified=nativeDepositPlan(basis.artifactContract,id,attempt,files)
 if(!verified||verified.digest!==digest)return false
 const changed=await db.workTicket.updateMany({where:{id,lane:'chatgpt',state:'claimed',attempts:attempt,claimedBy:t.claimedBy,leaseUntil:{gt:new Date()},updatedAt:t.updatedAt},data:{basis:{...basis,nativeQualification:{digest,attempt,evidence,at:new Date().toISOString()}} as Prisma.InputJsonValue}})
 return changed.count===1
}
