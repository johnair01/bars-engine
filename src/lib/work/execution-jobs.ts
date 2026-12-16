import { createHash, randomUUID } from 'node:crypto'
import type { PrismaClient, Prisma } from '@prisma/client'
import { EXECUTION_LANE, quarantineExpiredExecutions } from './execution-fence'

type Request = { repository: string; commit: string; profile: string; argv: string[]; cwd: string; timeout: number; idempotencyKey: string }
const hash = (s: string) => createHash('sha256').update(s).digest('hex')
function normalize(r: Request): Request {
  if (!r || Object.keys(r).sort().join(',') !== 'argv,commit,cwd,idempotencyKey,profile,repository,timeout') throw new Error('invalid fields')
  if (r.repository !== 'johnair01/bars-engine' || typeof r.commit !== 'string' || !/^[a-f0-9]{40}$/.test(r.commit) || !['development','host-inspect','broker-lifecycle'].includes(r.profile)) throw new Error('invalid target')
  if (!Array.isArray(r.argv) || r.argv.length < 1 || r.argv.length > 64 || !(r.profile==='broker-lifecycle' ? r.argv.length===1 && ['stage-broker','activate-broker','rollback-broker'].includes(r.argv[0]) : r.profile==='host-inspect' ? r.argv.length===1 && r.argv[0]==='host-inspect-v1' : ['python3','node'].includes(r.argv[0])) || r.argv.some(a => typeof a !== 'string' || !a || a.length > 4096 || a.includes('\0'))) throw new Error('invalid argv')
  if (typeof r.cwd !== 'string' || r.cwd.length > 512 || (r.cwd !== '.' && r.cwd.split('/').some(p => !/^[A-Za-z0-9_.-]+$/.test(p) || p === '.' || p === '..'))) throw new Error('invalid cwd')
  if (!Number.isInteger(r.timeout) || r.timeout < 1 || r.timeout > 300 || typeof r.idempotencyKey !== 'string' || !/^[A-Za-z0-9_-]{16,128}$/.test(r.idempotencyKey)) throw new Error('invalid limits')
  if (r.profile==='broker-lifecycle' && (r.cwd!=='.' || r.timeout!==300 || !/^[A-Za-z0-9-]{16,128}$/.test(r.idempotencyKey))) throw new Error('invalid lifecycle limits')
  if (r.profile==='host-inspect' && (r.cwd!=='.' || r.timeout>20)) throw new Error('invalid host inspection limits')
  return { repository:r.repository, commit:r.commit, profile:r.profile, argv:[...r.argv], cwd:r.cwd, timeout:r.timeout, idempotencyKey:r.idempotencyKey }
}

// Internal only: caller must authenticate requester and check exact-commit grant.
export async function submitExecution(db: PrismaClient, requester: string, input: Request) {
  if (!requester || requester.length > 256) throw new Error('invalid requester')
  const request = normalize(input)
  const fingerprint = hash(JSON.stringify(request))
  const sourceKey = 'box-execution:' + hash(JSON.stringify([requester, request.idempotencyKey]))
  const basis = { requester, request, fingerprint }
  // Single INSERT ON CONFLICT, not a read-then-create race.
  await db.$executeRaw`
    INSERT INTO "work_tickets" ("id","source_key","title","brief","basis","lanes","lane","state","updated_at")
    VALUES (${randomUUID()},${sourceKey},'Box execution','Immutable execution request',${JSON.stringify(basis)}::jsonb,ARRAY[${EXECUTION_LANE}]::text[],${EXECUTION_LANE},'ready',NOW())
    ON CONFLICT ("source_key") DO NOTHING
  `
  const ticket = await db.workTicket.findUniqueOrThrow({where:{sourceKey}})
  const stored = ticket.basis as Record<string, unknown>
  if (ticket.lane !== EXECUTION_LANE || stored.requester !== requester || stored.fingerprint !== fingerprint) throw new Error('idempotency conflict')
  return ticket
}

// Internal only: authenticated broker identity; unique claim token returned as claimedBy.
export async function claimExecution(db: PrismaClient, broker: string, now = new Date(), hostRevision: string | null = null, lifecycleOnly=false) {
  if (hostRevision!==null && !/^[a-f0-9]{40}$/.test(hostRevision)) throw new Error('invalid host revision')
  if (!broker || broker.length > 128) throw new Error('invalid broker')
  await quarantineExpiredExecutions(db,now)
  const claimant = broker + ':' + randomUUID()
  const until = new Date(now.getTime()+60000)
  const rows = await db.$queryRaw<{id:string; basis:Prisma.JsonValue; attempts:number; claimedBy:string; leaseUntil:Date}[]>`
    UPDATE "work_tickets" SET "state"='claimed',"claimed_by"=${claimant},"attempts"="attempts"+1,"lease_until"=${until},"updated_at"=${now}
    WHERE "id"=(SELECT "id" FROM "work_tickets" WHERE "lane"=${EXECUTION_LANE} AND "state"='ready' AND "attempts"=0 AND ((${lifecycleOnly} AND "basis"->'request'->>'profile'='broker-lifecycle') OR (NOT ${lifecycleOnly} AND ("basis"->'request'->>'profile'='development' OR ("basis"->'request'->>'profile'='host-inspect' AND "basis"->'request'->>'commit'=${hostRevision ?? ''})))) ORDER BY "created_at","id" LIMIT 1 FOR UPDATE SKIP LOCKED)
    RETURNING "id","basis","attempts","claimed_by" AS "claimedBy","lease_until" AS "leaseUntil"
  `
  return rows[0] ?? null
}

type VerifiedReceipt = { outcome: 'succeeded'|'failed'|'timeout'|'cancelled'|'infrastructure_error'; cleanupConfirmed: true; backend: 'podman'|'host-readonly'|'host-lifecycle'; receiptSha256: string; jobId: string; claimant: string; attempt: number }
// Internal only: receipt must already have passed broker authentication, full hash and provenance verification.
export async function completeExecution(db: PrismaClient, id: string, claimant: string, attempt: number, receipt: VerifiedReceipt, now = new Date()) {
  if (!receipt || receipt.cleanupConfirmed !== true || !['podman','host-readonly','host-lifecycle'].includes(receipt.backend) || receipt.jobId !== id || receipt.claimant !== claimant || receipt.attempt !== attempt || !/^[a-f0-9]{64}$/.test(receipt.receiptSha256) || !['succeeded','failed','timeout','cancelled','infrastructure_error'].includes(receipt.outcome)) throw new Error('invalid receipt')
  const result = JSON.stringify(receipt)
  if (Buffer.byteLength(result)>1048576) throw new Error('receipt too large')
  const changed = await db.workTicket.updateMany({
    where:{id,lane:EXECUTION_LANE,claimedBy:claimant,attempts:attempt,OR:[{state:'claimed'},{state:'held',result:'Execution lease expired; independent cleanup verification required'}]},
    data:{state:receipt.outcome==='succeeded'?'done':'failed',result,doneAt:now,leaseUntil:null}
  })
  return changed.count===1
}
