import { createHash, timingSafeEqual } from 'node:crypto'
import type { PrismaClient } from '@prisma/client'
import { submitExecution } from './execution-jobs'
import { EXECUTION_LANE } from './execution-fence'
import { GPU_TOOL_NAMES, gpuTool } from './remote-gpu/gateway'
import { expandRegisteredJob, isRegisteredNode, registeredJobNames } from './registered-jobs'

type Principal = {via:string; playerId?:string; clientId?:string; scope?:string; lane?:string}
// Per-lane Box tokens: BOX_EXECUTION_LANE_TOKENS is JSON {"<lane>":"<sha256 hex of that lane's token>"}.
// Only hashes live in env; delete a lane's entry (and redeploy) to revoke it without touching any other lane.
export function laneForToken(token:string|null, env=process.env):string|null {
  if(!token || !env.BOX_EXECUTION_LANE_TOKENS) return null
  let map:Record<string,unknown>
  try { map=JSON.parse(env.BOX_EXECUTION_LANE_TOKENS) } catch { return null }
  const given=createHash('sha256').update(token).digest()
  let found:string|null=null
  for(const [lane,hex] of Object.entries(map)) {
    if(!/^[a-z0-9-]{1,32}$/.test(lane) || typeof hex!=='string' || !/^[a-f0-9]{64}$/.test(hex)) continue
    if(timingSafeEqual(given,Buffer.from(hex,'hex'))) found=lane
  }
  return found
}
export function executionGrant(who:Principal, env=process.env) {
  if(who.via==='lane-token') {
    if(env.BOX_EXECUTION_ENABLED!=='1' || !who.lane) return null
    const laneCommits=(env.BOX_EXECUTION_APPROVED_COMMITS||'').split(',').filter(Boolean)
    if(!laneCommits.length || laneCommits.some(c=>! /^[a-f0-9]{40}$/.test(c))) return null
    return {requester:createHash('sha256').update(JSON.stringify(['lane',who.lane])).digest('hex'),commits:laneCommits,lane:who.lane}
  }
  if(env.BOX_EXECUTION_ENABLED!=='1' || who.via!=='oauth' || who.scope!=='council' || !who.playerId || !who.clientId) return null
  const clientHash=createHash('sha256').update(who.clientId).digest('hex')
  if(who.playerId!==env.BOX_EXECUTION_PLAYER_ID || clientHash!==env.BOX_EXECUTION_CLIENT_SHA256) return null
  const commits=(env.BOX_EXECUTION_APPROVED_COMMITS||'').split(',').filter(Boolean)
  if(!commits.length || commits.some(c=>! /^[a-f0-9]{40}$/.test(c))) return null
  return {requester:createHash('sha256').update(JSON.stringify([who.playerId,clientHash])).digest('hex'),commits,lane:undefined as string|undefined}
}
// Separate opt-in grant. The installed host recipe revision must also be approved.
export function hostInspectRevision(env=process.env): string | null {
  const rev=env.BOX_HOST_INSPECT_REVISION || ''
  return env.BOX_HOST_INSPECT_ENABLED==='1' && /^[a-f0-9]{40}$/.test(rev) && (env.BOX_EXECUTION_APPROVED_COMMITS||'').split(',').includes(rev) ? rev : null
}
// One audit row per call, accepted or refused, in audit_logs. Records job, commit and key only.
async function audit(db:PrismaClient,who:Principal,name:string,args:Record<string,unknown>,outcome:string) {
  try {
    await db.auditLog.create({data:{actorAdminId:'box-lane:'+(who.lane ?? (who.via==='oauth'?'oauth':who.via)),action:name,targetType:'box-execution',targetId:String(args.job ?? args.jobId ?? name).slice(0,128),payloadJson:JSON.stringify({outcome,commit:args.commit,idempotencyKey:args.idempotencyKey,jobId:args.jobId})}})
  } catch { /* the call proceeds; a missing row shows as a gap in audit_logs */ }
}
export async function executionTool(db:PrismaClient,who:Principal,name:string,args:Record<string,unknown>) {
  try {
    const out=await executionToolInner(db,who,name,args)
    await audit(db,who,name,args,'ok')
    return out
  } catch(e) {
    await audit(db,who,name,args,'refused')
    throw e
  }
}
async function executionToolInner(db:PrismaClient,who:Principal,name:string,args:Record<string,unknown>) {
  const grant=executionGrant(who)
  if(!grant) throw new Error('Execution grant required')
  const hostRevision=hostInspectRevision()
  if(GPU_TOOL_NAMES.includes(name)) return gpuTool(grant.requester,name,args)
  if(name==='box_capabilities') return {hostInspection:hostRevision?{job:'host-inspect-v1',revision:hostRevision,profile:'host-inspect',maxTimeout:20,scope:'read-only inventory; no sudo, logs, secrets or state changes'}:null,profile:'development',runtime:'python3',registeredJobs:registeredJobNames(),approvedCommits:grant.commits,maxTimeout:300,network:'none',recovery:'quarantine'}
  if(name==='box_exec') {
    if(grant.lane && !(typeof args.job==='string' && (registeredJobNames().includes(args.job) || args.job==='host-inspect-v1'))) throw new Error('Lane tokens run registered jobs only')
    const request=(args.job==='host-inspect-v1' ? (() => {
      if(!hostRevision || args.commit!==hostRevision || Object.keys(args).some(k=>!['job','commit','idempotencyKey'].includes(k))) throw new Error('Host inspection not approved')
      return {repository:'johnair01/bars-engine',commit:hostRevision,profile:'host-inspect',argv:['host-inspect-v1'],cwd:'.',timeout:20,idempotencyKey:args.idempotencyKey}
    })() : args.job!==undefined ? expandRegisteredJob(args.job,args.commit,args.idempotencyKey) : args) as Parameters<typeof submitExecution>[2]
    if(!grant.commits.includes(request.commit) || !Array.isArray(request.argv) || (request.profile==='host-inspect' ? (args.job!=='host-inspect-v1' || request.commit!==hostRevision) : !(request.argv[0]==='python3' || (request.argv[0]==='node' && isRegisteredNode(request.argv,request.cwd,request.timeout))))) throw new Error('Target not approved')
    const t=await submitExecution(db,grant.requester,request)
    return {jobId:t.id,state:t.state}
  }
  if(!['box_status','box_logs'].includes(name) || typeof args.jobId!=='string') throw new Error('Invalid execution query')
  const t=await db.workTicket.findFirst({where:{id:args.jobId,lane:EXECUTION_LANE}})
  if(!t || (t.basis as {requester?:string}).requester!==grant.requester) throw new Error('Job not found')
  const receipt=['done','failed'].includes(t.state) && t.result ? JSON.parse(t.result) : null
  return {jobId:t.id,state:t.state,attempts:t.attempts,receipt,logsAvailable:receipt?.streams!=null}
}
