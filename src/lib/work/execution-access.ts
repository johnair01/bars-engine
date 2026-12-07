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
export async function executionTool(db:PrismaClient,who:Principal,name:string,args:Record<string,unknown>) {
  const grant=executionGrant(who)
  if(!grant) throw new Error('Execution grant required')
  if(name==='box_capabilities') return {profile:'development',runtime:'python3',registeredJobs:registeredJobNames(),approvedCommits:grant.commits,maxTimeout:300,network:'none',recovery:'quarantine'}
  if(name==='box_exec') {
    const request=(args.job!==undefined ? expandRegisteredJob(args.job,args.commit,args.idempotencyKey) : args) as Parameters<typeof submitExecution>[2]
    if(!grant.commits.includes(request.commit) || !Array.isArray(request.argv) || !(request.argv[0]==='python3' || (request.argv[0]==='node' && isRegisteredNode(request.argv,request.cwd,request.timeout)))) throw new Error('Target not approved')
    const t=await submitExecution(db,grant.requester,request)
    return {jobId:t.id,state:t.state}
  }
  if(!['box_status','box_logs'].includes(name) || typeof args.jobId!=='string') throw new Error('Invalid execution query')
  const t=await db.workTicket.findFirst({where:{id:args.jobId,lane:EXECUTION_LANE}})
  if(!t || (t.basis as {requester?:string}).requester!==grant.requester) throw new Error('Job not found')
  const receipt=['done','failed'].includes(t.state) && t.result ? JSON.parse(t.result) : null
  return {jobId:t.id,state:t.state,attempts:t.attempts,receipt,logsAvailable:receipt?.streams!=null}
}
