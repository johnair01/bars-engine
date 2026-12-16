import { createHash, timingSafeEqual } from 'node:crypto'
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { claimExecution, completeExecution } from '@/lib/work/execution-jobs'
import { renewExecution, EXECUTION_LANE } from '@/lib/work/execution-fence'
import { hostInspectRevision, lifecycleEnabled, lifecycleJobs } from '@/lib/work/execution-access'
import { isRegisteredNode } from '@/lib/work/registered-jobs'

export const dynamic = 'force-dynamic'
const reply = (body: unknown, status=200) => NextResponse.json(body,{status,headers:{'Cache-Control':'no-store'}})
const digest = (s:string) => createHash('sha256').update(s).digest()
const image = 'docker.io/library/python@sha256:5b5fe805d367f8f5a359ded6ab2652b7f9a206453ee6ee789c0045ba6ec15016'
function canonical(v: unknown): string {
  if (Array.isArray(v)) return '['+v.map(canonical).join(',')+']'
  if (v !== null && typeof v === 'object') {
    const o=v as Record<string,unknown>
    return '{'+Object.keys(o).sort().map(k=>canonical(k)+':'+canonical(o[k])).join(',')+'}'
  }
  return JSON.stringify(v).replace(/[\u007f-\uffff]/g,c=>'\\u'+c.charCodeAt(0).toString(16).padStart(4,'0'))
}
export async function POST(req: NextRequest) {
  const secretHash=process.env.BOX_EXECUTION_BROKER_SHA256
  if (process.env.BOX_EXECUTION_ENABLED!=='1' || !secretHash || !/^[a-f0-9]{64}$/.test(secretHash)) return reply({error:'Unavailable'},503)
  const bearer=req.headers.get('authorization')||''
  if (!/^Bearer [a-f0-9]{64}$/.test(bearer)) return reply({error:'Unauthorized'},401)
  const presented=digest(bearer.slice(7))
  const lifecycle=lifecycleEnabled() && timingSafeEqual(presented,Buffer.from(process.env.BOX_LIFECYCLE_BROKER_SHA256!,'hex'))
  if (!lifecycle && !timingSafeEqual(presented,Buffer.from(secretHash,'hex'))) return reply({error:'Unauthorized'},401)
  const broker=lifecycle?'box-lifecycle-001':'box-001'
  const reader=req.body?.getReader()
  if (!reader) return reply({error:'Body required'},400)
  const chunks: Uint8Array[]=[]
  let size=0
  while(true) {
    const {done,value}=await reader.read()
    if(done) break
    size+=value.byteLength
    if(size>1048576) { await reader.cancel(); return reply({error:'Body too large'},413) }
    chunks.push(value)
  }
  let b
  try { b=JSON.parse(Buffer.concat(chunks).toString('utf8')) } catch { return reply({error:'Invalid JSON'},400) }
  if (!b || typeof b!=='object') return reply({error:'Invalid body'},400)
  if (b.action==='claim') {
    const revision=hostInspectRevision()
    return reply({job:await claimExecution(db,broker,new Date(),!lifecycle && revision && b.hostRevision===revision ? revision : null,lifecycle)})
  }
  if (!['heartbeat','complete'].includes(b.action) || typeof b.id!=='string' || typeof b.claimant!=='string' || !b.claimant.startsWith(broker+':') || !Number.isSafeInteger(b.attempt) || b.attempt<1) return reply({error:'Invalid claim'},400)
  const now=new Date()
  if (b.action==='heartbeat') {
    const ok=await renewExecution(db,b.id,b.claimant,b.attempt,now,new Date(now.getTime()+60000))
    return reply({ok},ok?200:409)
  }
  const ticket=await db.workTicket.findFirst({where:{id:b.id,lane:EXECUTION_LANE,claimedBy:b.claimant,attempts:b.attempt,state:{in:['claimed','held','done','failed']}}})
  if(!ticket) return reply({error:'Stale claim'},409)
  const basis=ticket.basis as {fingerprint:string;request:{commit:string;profile:string;argv:string[];cwd:string;timeout:number}}
  const node=basis.request.argv[0]==='node' && isRegisteredNode(basis.request.argv,basis.request.cwd,basis.request.timeout)
  const expectedImage=node ? process.env.BOX_EXECUTION_NODE_IMAGE : image
  const r=b.receipt
  if(!r || typeof r!=='object' || Array.isArray(r) || r.jobId!==b.id || r.claimant!==b.claimant || r.attempt!==b.attempt || r.commit!==basis.request.commit || r.requestFingerprint!==basis.fingerprint) return reply({error:'Invalid provenance'},400)
  const isLifecycle=basis.request.profile==='broker-lifecycle'
  if (isLifecycle!==lifecycle) return reply({error:'Wrong broker profile'},403)
  const host=basis.request.profile==='host-inspect'
  if(isLifecycle ? (basis.request.argv.length!==1 || !(lifecycleJobs as readonly string[]).includes(basis.request.argv[0]) || r.backend!=='host-lifecycle' || r.operation!==basis.request.argv[0] || r.recipeRevision!==basis.request.commit || r.image!==undefined || r.cleanupConfirmed!==true || r.outcome!=='succeeded' || r.evidence?.verified!==true || r.evidence?.revision!==basis.request.commit || r.evidence?.operation!==r.operation) : host ? (basis.request.argv.length!==1 || basis.request.argv[0]!=='host-inspect-v1' || basis.request.cwd!=='.' || basis.request.timeout>20 || r.backend!=='host-readonly' || r.recipeRevision!==basis.request.commit || r.image!==undefined) : (basis.request.profile!=='development' || r.backend!=='podman' || !expectedImage || r.image!==expectedImage || !(basis.request.argv[0]==='python3' || node))) return reply({error:'Invalid execution profile'},400)
  const {receiptSha256,...payload}=r
  if(typeof receiptSha256!=='string' || digest(canonical(payload)).toString('hex')!==receiptSha256) return reply({error:'Receipt hash mismatch'},400)
  if (ticket.state==='done' || ticket.state==='failed') {
    let stored
    try { stored=JSON.parse(ticket.result || '') } catch { return reply({error:'Invalid stored receipt'},409) }
    const ok=stored.receiptSha256===receiptSha256 && canonical(stored)===canonical(r)
    return reply({ok},ok?200:409)
  }
  try {
    const ok=await completeExecution(db,b.id,b.claimant,b.attempt,r,new Date())
    return reply({ok},ok?200:409)
  } catch { return reply({error:'Invalid receipt'},400) }
}
