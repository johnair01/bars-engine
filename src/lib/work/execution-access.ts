import { createHash } from 'node:crypto'
import type { PrismaClient } from '@prisma/client'
import { submitExecution } from './execution-jobs'
import { EXECUTION_LANE } from './execution-fence'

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
  if(name==='box_capabilities') return {profile:'development',runtime:'python3',approvedCommits:grant.commits,maxTimeout:300,network:'none',recovery:'quarantine'}
  if(name==='box_exec') {
    const request=args as Parameters<typeof submitExecution>[2]
    if(!grant.commits.includes(request.commit) || !Array.isArray(request.argv) || request.argv[0]!=='python3') throw new Error('Target not approved')
    const t=await submitExecution(db,grant.requester,request)
    return {jobId:t.id,state:t.state}
  }
  if(!['box_status','box_logs'].includes(name) || typeof args.jobId!=='string') throw new Error('Invalid execution query')
  const t=await db.workTicket.findFirst({where:{id:args.jobId,lane:EXECUTION_LANE}})
  if(!t || (t.basis as {requester?:string}).requester!==grant.requester) throw new Error('Job not found')
  const receipt=['done','failed'].includes(t.state) && t.result ? JSON.parse(t.result) : null
  return {jobId:t.id,state:t.state,attempts:t.attempts,receipt,logsAvailable:receipt?.streams!=null}
}

/** Registered qualification only: no caller-controlled command, cwd, runtime or timeout.
 * This proves synthetic fixtures, not live Ollama integration or instrument activation. */
export async function qualifyRegisteredInstrument(db: PrismaClient, who: Principal, args: Record<string, unknown>) {
  if (Object.keys(args).sort().join(',') !== 'commit,idempotencyKey,instrument') throw new Error('Invalid qualification fields')
  if (args.instrument !== 'foundry/instrument-use@1' || typeof args.commit !== 'string' || typeof args.idempotencyKey !== 'string') throw new Error('Unknown qualification target')
  return executionTool(db, who, 'box_exec', {
    repository: 'johnair01/bars-engine', commit: args.commit, profile: 'development',
    argv: ['python3', '-B', '-m', 'unittest', '-v', 'test_instrument_use', 'test_instrument_adapter', 'test_instrument_receipt'],
    cwd: 'tools/foundry/ops', timeout: 60, idempotencyKey: args.idempotencyKey,
  })
}

/** A projection, not a replacement for the original broker-sealed receipt. */
export async function observeRegisteredQualification(db: PrismaClient, who: Principal, args: Record<string, unknown>) {
  if (Object.keys(args).some(k => k !== 'jobId' && k !== 'since') || typeof args.jobId !== 'string' || (args.since !== undefined && (typeof args.since !== 'string' || !/^[a-f0-9]{64}$/.test(args.since)))) throw new Error('Invalid observation fields')
  const result = await executionTool(db, who, 'box_status', { jobId: args.jobId })
  if (!('jobId' in result) || !('receipt' in result)) throw new Error('Invalid job result')
  const receipt = result.receipt
  const packet = { jobId: result.jobId, state: result.state, attempts: result.attempts,
    receipt: receipt ? { outcome: receipt.outcome, commit: receipt.commit, receiptSha256: receipt.receiptSha256,
      cleanupConfirmed: receipt.cleanupConfirmed, backend: receipt.backend, exitCode: receipt.exitCode } : null,
    logsAvailable: result.logsAvailable, expand: 'box_status on full gateway',
    scope: 'execution receipt projection; not instrument activation',
    next: result.state === 'held' ? 'reconcile' : result.state === 'ready' || result.state === 'claimed' ? 'observe' : receipt ? 'verify_full_receipt' : 'inspect_full_status' }
  return qualificationCheckpoint(packet, args.since as string | undefined)
}

/** Hash the exact projected snapshot; no cache lookup can bypass the live ownership check. */
export function qualificationCheckpoint(packet: Record<string, unknown>, since?: string) {
  const canonical = (value: unknown): string => {
    if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']'
    if (value !== null && typeof value === 'object') {
      const record = value as Record<string, unknown>
      return '{' + Object.keys(record).filter(k => record[k] !== undefined).sort().map(k => JSON.stringify(k) + ':' + canonical(record[k])).join(',') + '}'
    }
    return JSON.stringify(value) ?? 'null'
  }
  const checkpoint = createHash('sha256').update(canonical(packet)).digest('hex')
  return since === checkpoint ? { checkpoint, unchanged: true } : { checkpoint, unchanged: false, packet }
}
