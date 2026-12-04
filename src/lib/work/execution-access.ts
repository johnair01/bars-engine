import { createHash } from 'node:crypto'
import type { PrismaClient } from '@prisma/client'
import { submitExecution } from './execution-jobs'
import { EXECUTION_LANE } from './execution-fence'

type Principal = {via:string; playerId?:string; clientId?:string; scope?:string}
export async function executionGrant(db:Pick<PrismaClient,'playerRole'>,who:Principal, env=process.env) {
  if(env.BOX_EXECUTION_ENABLED!=='1' || who.via!=='oauth' || !['council','council:execution'].includes(who.scope||'') || !who.playerId || !who.clientId) return null
  const clientHash=createHash('sha256').update(who.clientId).digest('hex')
  const legacyRequester=createHash('sha256').update(JSON.stringify([who.playerId,clientHash])).digest('hex')
  const legacy=env.BOX_EXECUTION_LEGACY_ENABLED!=='0' && who.scope==='council' && who.playerId===env.BOX_EXECUTION_PLAYER_ID && clientHash===env.BOX_EXECUTION_CLIENT_SHA256
  const players=(env.BOX_EXECUTION_PLAYER_IDS||'').split(',').map(p=>p.trim()).filter(Boolean)
  const explicit=players.includes(who.playerId)
  let admin=false
  if(!explicit && env.BOX_EXECUTION_ALLOW_ADMINS==='1') {
    try { admin=!!await db.playerRole.findFirst({where:{playerId:who.playerId,role:{key:'admin'}},select:{id:true}}) }
    catch { return null }
  }
  if(!explicit && !admin && !legacy) return null
  const commits=(env.BOX_EXECUTION_APPROVED_COMMITS||'').split(',').filter(Boolean)
  if(!commits.length || commits.some(c=>! /^[a-f0-9]{40}$/.test(c))) return null
  const requester=explicit||admin ? createHash('sha256').update(JSON.stringify(['player-v1',who.playerId])).digest('hex') : legacyRequester
  const nodeImage=env.BOX_EXECUTION_NODE_IMAGE||''
  const nodeCommits=(env.BOX_EXECUTION_NODE_COMMITS||'').split(',').filter(Boolean)
  const nodeEnabled=env.BOX_EXECUTION_NODE_ENABLED==='1' && /^docker\.io\/library\/node@sha256:[a-f0-9]{64}$/.test(nodeImage) && nodeCommits.length>0 && nodeCommits.every(c=>/^[a-f0-9]{40}$/.test(c))
  return {requester,legacyRequester,commits,clientHash,nodeCommits:nodeEnabled?nodeCommits:[]}
}
export async function executionTool(db:PrismaClient,who:Principal,name:string,args:Record<string,unknown>) {
  const grant=await executionGrant(db,who)
  if(!grant) throw new Error('Execution grant required')
  if(name==='box_capabilities') return {profile:'development',runtime:'python3',approvedCommits:grant.commits,nodeVerification:{enabled:grant.nodeCommits.length>0,approvedCommits:grant.nodeCommits,memoryMiB:2048,defaultHeapMiB:1536},pythonMemoryMiB:512,maxTimeout:300,network:'none',recovery:'quarantine'}
  if(name==='box_exec') {
    const request=args as Parameters<typeof submitExecution>[2]
    if(!Array.isArray(request.argv) || !(request.argv[0]==='python3' ? grant.commits.includes(request.commit) : request.argv[0]==='node' && grant.nodeCommits.includes(request.commit))) throw new Error('Target not approved')
    const t=await submitExecution(db,grant.requester,request,grant.clientHash)
    return {jobId:t.id,state:t.state}
  }
  if(!['box_status','box_logs'].includes(name) || typeof args.jobId!=='string') throw new Error('Invalid execution query')
  const t=await db.workTicket.findFirst({where:{id:args.jobId,lane:EXECUTION_LANE}})
  if(!t || ![grant.requester,grant.legacyRequester].includes((t.basis as {requester?:string}).requester||'')) throw new Error('Job not found')
  const receipt=['done','failed'].includes(t.state) && t.result ? JSON.parse(t.result) : null
  return {jobId:t.id,state:t.state,attempts:t.attempts,receipt,logsAvailable:receipt?.streams!=null}
}
