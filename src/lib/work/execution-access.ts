import { createHash } from 'node:crypto'
import type { PrismaClient } from '@prisma/client'
import { submitExecution } from './execution-jobs'
import { EXECUTION_LANE } from './execution-fence'
import { expandRegisteredJob, isRegisteredNode, registeredJobNames } from './registered-jobs'

type Principal = {via:string; playerId?:string; clientId?:string; scope?:string}
export function executionGrant(who:Principal, env=process.env) {
  if(env.BOX_EXECUTION_ENABLED!=='1' || who.via!=='oauth' || who.scope!=='council' || !who.playerId || !who.clientId) return null
  const clientHash=createHash('sha256').update(who.clientId).digest('hex')
  if(who.playerId!==env.BOX_EXECUTION_PLAYER_ID || clientHash!==env.BOX_EXECUTION_CLIENT_SHA256) return null
  const commits=(env.BOX_EXECUTION_APPROVED_COMMITS||'').split(',').filter(Boolean)
  if(!commits.length || commits.some(c=>! /^[a-f0-9]{40}$/.test(c))) return null
  return {requester:createHash('sha256').update(JSON.stringify([who.playerId,clientHash])).digest('hex'),commits}
}
export const lifecycleJobs = ['stage-broker','activate-broker','rollback-broker'] as const
export function lifecycleEnabled(env=process.env): boolean {
  const a=env.BOX_LIFECYCLE_BROKER_SHA256 || '', b=env.BOX_EXECUTION_BROKER_SHA256 || ''
  return env.BOX_LIFECYCLE_ENABLED==='1' && /^[a-f0-9]{64}$/.test(a) && /^[a-f0-9]{64}$/.test(b) && a!==b
}
// Separate opt-in grant. The installed host recipe revision must also be approved.
export function hostInspectRevision(env=process.env): string | null {
  const rev=env.BOX_HOST_INSPECT_REVISION || ''
  return env.BOX_HOST_INSPECT_ENABLED==='1' && /^[a-f0-9]{40}$/.test(rev) && (env.BOX_EXECUTION_APPROVED_COMMITS||'').split(',').includes(rev) ? rev : null
}
export async function executionTool(db:PrismaClient,who:Principal,name:string,args:Record<string,unknown>) {
  const grant=executionGrant(who)
  if(!grant) throw new Error('Execution grant required')
  const hostRevision=hostInspectRevision()
  if(name==='box_capabilities') return {lifecycle:lifecycleEnabled()?{jobs:lifecycleJobs,scope:'independent local authorization required; exact approved revision only'}:null,hostInspection:hostRevision?{job:'host-inspect-v1',revision:hostRevision,profile:'host-inspect',maxTimeout:20,scope:'read-only inventory; no sudo, logs, secrets or state changes'}:null,profile:'development',runtime:'python3',registeredJobs:registeredJobNames(),approvedCommits:grant.commits,maxTimeout:300,network:'none',recovery:'quarantine'}
  if(name==='box_exec') {
    const lifecycle = typeof args.job==='string' && (lifecycleJobs as readonly string[]).includes(args.job)
    const request=(lifecycle ? (() => {
      if(!lifecycleEnabled() || Object.keys(args).some(k=>!['job','commit','idempotencyKey'].includes(k))) throw new Error('Lifecycle not approved')
      return {repository:'johnair01/bars-engine',commit:args.commit,profile:'broker-lifecycle',argv:[args.job],cwd:'.',timeout:300,idempotencyKey:args.idempotencyKey}
    })() : args.job==='host-inspect-v1' ? (() => {
      if(!hostRevision || args.commit!==hostRevision || Object.keys(args).some(k=>!['job','commit','idempotencyKey'].includes(k))) throw new Error('Host inspection not approved')
      return {repository:'johnair01/bars-engine',commit:hostRevision,profile:'host-inspect',argv:['host-inspect-v1'],cwd:'.',timeout:20,idempotencyKey:args.idempotencyKey}
    })() : args.job!==undefined ? expandRegisteredJob(args.job,args.commit,args.idempotencyKey) : args) as Parameters<typeof submitExecution>[2]
    if(!grant.commits.includes(request.commit) || !Array.isArray(request.argv) || (request.profile==='broker-lifecycle' ? (!lifecycle || !lifecycleEnabled()) : request.profile==='host-inspect' ? (args.job!=='host-inspect-v1' || request.commit!==hostRevision) : !(request.argv[0]==='python3' || (request.argv[0]==='node' && isRegisteredNode(request.argv,request.cwd,request.timeout))))) throw new Error('Target not approved')
    const t=await submitExecution(db,grant.requester,request)
    return {jobId:t.id,state:t.state}
  }
  if(!['box_status','box_logs'].includes(name) || typeof args.jobId!=='string') throw new Error('Invalid execution query')
  const t=await db.workTicket.findFirst({where:{id:args.jobId,lane:EXECUTION_LANE}})
  if(!t || (t.basis as {requester?:string}).requester!==grant.requester) throw new Error('Job not found')
  const receipt=['done','failed'].includes(t.state) && t.result ? JSON.parse(t.result) : null
  return {jobId:t.id,state:t.state,attempts:t.attempts,receipt,logsAvailable:receipt?.streams!=null}
}
