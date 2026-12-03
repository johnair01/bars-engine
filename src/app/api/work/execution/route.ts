/**
 * @route POST /api/work/execution
 * @entity SYSTEM
 * @description The bounded execution gateway's single endpoint (spec box-execution-gateway). External AI
 * clients submit, inspect, stream and cancel bounded execution jobs over the canonical gateway; the box
 * execution broker on the Foundry VPS claims, heartbeats and completes them with sealed receipts. One
 * durable queue (the execution_jobs table), one executor (the dedicated broker, with its drawer token),
 * no replica of either. Every field of a submission is validated to the same contract the broker
 * enforces on the box, so what the gateway accepts the broker runs.
 * @permissions principals: EXECUTION_BROKER_TOKEN (the drawer: claim, heartbeat, complete — fail closed
 * when unset) and COUNCIL_MENU_TOKEN (submit, capabilities, status, logs, cancel, artifact reads; a
 * claude.ai connector's OAuth token reads status and logs of terminal jobs through the MCP route).
 * @example POST /api/work/execution {"action":"submit","request":{...},"principal":"thread: foundry"}
 * @example POST /api/work/execution {"action":"claim","claimant":"bars-exec@box"}
 * @agentDiscoverable false
 */
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { givenToken, tokenMatches } from '@/lib/council/token'
import {
  cancelExecution, claimNextExecution, completeExecution, executionCapabilities, executionLogs,
  executionStatus, heartbeatExecution, submitExecution, LOG_CHUNK_BYTES,
} from '@/lib/work/execution'

export const dynamic = 'force-dynamic'
const NO_STORE = { 'Cache-Control': 'no-store' }

function err(res: string, status = 400): NextResponse {
  return NextResponse.json({ ok: false, error: res }, { status, headers: NO_STORE })
}

const badText = (e: unknown) => (e instanceof Error ? e.message : String(e))

/** The drawer's claim identity, exactly as its transport sends it (`claimedBy`). */
function drawerCaller(body: Record<string, unknown>): string {
  const c = (typeof body.claimedBy === 'string' && body.claimedBy.trim()) ? body.claimedBy.trim().slice(0, 200) : ''
  if (c) return c
  // The broker's own claim object spells identity `claimant`; accept its spelling too.
  if (typeof body.claimant === 'string' && body.claimant.trim()) return body.claimant.trim().slice(0, 200)
  return 'box-broker'
}
/** The attempt number, however the drawer spells it (it sends `attempt`; the row keeps `attempts`). */
function drawerAttempt(body: Record<string, unknown>): number {
  for (const k of ['attempt', 'attempts']) {
    if (typeof body[k] === 'number') return body[k] as number
  }
  return -1
}

function isDrawer(req: NextRequest): boolean {
  const secret = process.env.EXECUTION_BROKER_TOKEN
  // Fail closed: with no drawer configured, no broker action answers — not even with the council token.
  return Boolean(secret) && tokenMatches(givenToken(req), secret!)
}

function isPrincipal(req: NextRequest): boolean {
  const secret = process.env.COUNCIL_MENU_TOKEN
  return Boolean(secret) && tokenMatches(givenToken(req), secret!)
}

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null
  if (!body || typeof body !== 'object') return err('the body must be one JSON object', 400)
  const action = typeof body.action === 'string' ? body.action.replace(/[^a-z_]/g, '') : ''

  const DRAWER = new Set(['claim', 'heartbeat', 'complete'])

  const id = typeof body.id === 'string' ? body.id : ''
  const principal = (typeof body.principal === 'string' && body.principal.trim()) ? body.principal.trim().slice(0, 200) : 'council-token'

  try {
    if (DRAWER.has(action)) {
      if (!isDrawer(req)) return err('Unauthorized', 401)
      if (action === 'claim') {
        const claimant = drawerCaller(body) || 'box-broker'
        const job = await claimNextExecution(db, { claimant, now: new Date() })
        if (!job) return NextResponse.json({ ok: true, job: null }, { headers: NO_STORE })
        // Exactly the claim drawer shape the broker's transport binds: id, claimedBy, attempts and the
        // basis (the request as stored plus its fingerprint), so its receipt binds the same evidence.
        return NextResponse.json({ ok: true, job: {
          id: job.id, claimedBy: job.claimedBy, attempts: job.attempts,
          basis: { request: job.request, fingerprint: job.fingerprint },
        } }, { headers: NO_STORE })
      }
      if (action === 'heartbeat') {
        const attempt = drawerAttempt(body)
        const r = await heartbeatExecution(db, { id, claimant: drawerCaller(body), attempt, now: new Date() })
        return NextResponse.json(r, { status: r.ok ? 200 : 409, headers: NO_STORE })
      }
      // complete
      const attempt = drawerAttempt(body)
      const r = await completeExecution(db, { id, claimant: drawerCaller(body), attempt, receipt: body.receipt, now: new Date() })
      return NextResponse.json(r, { status: r.ok ? 200 : 409, headers: NO_STORE })
    }

    if (action === 'capabilities') {
      if (!isPrincipal(req)) return err('Unauthorized', 401)
      return NextResponse.json({ ok: true, ...executionCapabilities() }, { headers: NO_STORE })
    }

    if (!isPrincipal(req)) return err('Unauthorized', 401)

    if (action === 'submit') {
      const r = await submitExecution(db, { principal, raw: body.request, undertaking: typeof body.undertaking === 'string' ? body.undertaking.slice(0, 200) : undefined })
      return NextResponse.json({ ok: true, jobId: r.job.id, created: r.created, job: r.job }, { status: r.created ? 201 : 200, headers: NO_STORE })
    }
    if (action === 'status') {
      const r = await executionStatus(db, { id })
      if (!r) return err('no such job', 404)
      return NextResponse.json({
        ok: true,
        job: {
          id: r.job.id, undertaking: r.job.undertaking, profile: r.job.profile, state: r.job.state,
          attempts: r.job.attempts, createdAt: r.job.createdAt, startedAt: r.job.startedAt, doneAt: r.job.doneAt,
          failureClass: r.job.failureClass, cancelRequested: r.job.cancelRequested,
        },
        request: r.request,
        receipt: r.receipt,
        receiptError: r.receiptError,
      }, { headers: NO_STORE })
    }
    if (action === 'logs') {
      const stream = body.stream === 'stderr' ? 'stderr' : 'stdout'
      const offset = Number.isFinite(body.offset) ? Math.max(0, Math.trunc(body.offset as number)) : 0
      const limitReq = Number.isFinite(body.limit) ? Math.trunc(body.limit as number) : LOG_CHUNK_BYTES
      const limit = Math.min(Math.max(1, limitReq), LOG_CHUNK_BYTES)
      const r = await executionLogs(db, { id, stream, offset, limit })
      if (!r) return err('no such job', 404)
      return NextResponse.json({ ok: true, id, ...r }, { headers: NO_STORE })
    }
    if (action === 'cancel') {
      // Slice 1: every authenticated principal stands for the council, so any of them may cancel; the
      // cancelledBy field records who asked. A finer ownership split arrives with scoped principals.
      const r = await cancelExecution(db, { id, principal })
      if (!r.ok) return err(r.reason, 409)
      return NextResponse.json({ ok: true, job: r.job }, { headers: NO_STORE })
    }
    return err(`unknown action: ${action || '(none)'}`, 400)
  } catch (e) {
    return err(badText(e), 400)
  }
}
