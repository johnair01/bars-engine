/**
 * The Council Board's MCP route, with recoverable work boundaries added to the ticket tools.
 *
 * The board server itself stays in src/lib/mcp/legacy-route.ts. This module answers POST through it and adds
 * the shared boundary contract (src/lib/work/recovery.ts) to list_tickets, read_ticket, ticket_check and
 * steer_ticket, so a client sees the same cause, evidence, authorized remediation, verification and
 * continuation that the queue and the HTTP work routes use. Tool names and count do not change.
 */
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { dryLanes } from '@/lib/work/queue'
import { invalidLaneBoundary, notFoundBoundary, ticketBoundary } from '@/lib/work/recovery'
import { LANES } from '@/lib/work/lanes'
import { DELETE, GET, POST as legacyPost } from '@/lib/mcp/legacy-route'

export { DELETE, GET }
export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

type RpcBody = Record<string, unknown>
type TicketContent = { type: string; text?: string }
type ToolResultBody = { content?: TicketContent[]; isError?: boolean }
type JsonRpcAnswer = { result?: ToolResultBody & { tools?: { name: string; description?: string }[] } }

const BOUNDARY_NOTES: Record<string, string> = {
  list_tickets: ' Each ticket carries a typed boundary: cause, reason, evidence, authorized remediation, verification and continuation.',
  read_ticket: ' The answer carries the ticket\'s typed boundary and actionable next step.',
  ticket_check: ' The answer carries the ticket\'s typed boundary and actionable next step.',
  steer_ticket: ' An authorized recovery steer clears attempts only at the retry limit and records the prior hold and attempts in basis.recoveries; the answer carries the boundary and recovery record.',
}

async function messageOf(req: NextRequest): Promise<RpcBody | null> {
  try {
    const body = typeof (req as unknown as { clone?: unknown }).clone === 'function'
      ? await req.clone().json()
      : await req.json()
    return body && typeof body === 'object' && !Array.isArray(body) ? (body as RpcBody) : null
  } catch {
    return null
  }
}

function parseResult(answer: JsonRpcAnswer): ToolResultBody | null {
  const result = answer.result
  if (!result || typeof result !== 'object' || !Array.isArray(result.content)) return null
  return result
}

function parseJson(text: string | undefined): Record<string, unknown> | null {
  if (!text) return null
  try {
    const value = JSON.parse(text)
    return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null
  } catch {
    return null
  }
}

function countRecoveries(basis: unknown): number {
  if (!basis || typeof basis !== 'object') return 0
  const recoveries = (basis as { recoveries?: unknown }).recoveries
  return Array.isArray(recoveries) ? recoveries.length : 0
}

function lastRecovery(basis: unknown): unknown {
  if (!basis || typeof basis !== 'object') return null
  const recoveries = (basis as { recoveries?: unknown }).recoveries
  return Array.isArray(recoveries) && recoveries.length ? recoveries[recoveries.length - 1] : null
}

function answerWith(answer: JsonRpcAnswer, res: Response): NextResponse {
  const headers = new Headers(res.headers)
  headers.delete('content-length')
  return new NextResponse(JSON.stringify(answer), { status: res.status, headers })
}

export async function POST(req: NextRequest) {
  const rpc = await messageOf(req)
  const method = typeof rpc?.method === 'string' ? rpc.method : ''
  const params = rpc?.params && typeof rpc.params === 'object' && !Array.isArray(rpc.params)
    ? (rpc.params as Record<string, unknown>)
    : {}
  const tool = method === 'tools/call' && typeof params.name === 'string' ? params.name : ''
  const args = params.arguments && typeof params.arguments === 'object' && !Array.isArray(params.arguments)
    ? (params.arguments as Record<string, unknown>)
    : {}
  const ticketId = typeof args.id === 'string' ? args.id.trim() : ''
  const steerLane = typeof args.lane === 'string' ? args.lane.trim() : ''

  // Read the ticket before a steer so the wrapper can report what that single call changed.
  const before = tool === 'steer_ticket' && ticketId
    ? await db.workTicket.findUnique({ where: { id: ticketId } }).catch(() => null)
    : null
  const previousRecoveries = countRecoveries(before?.basis)

  const res = await legacyPost(req)
  if (method !== 'tools/list' && !['list_tickets', 'read_ticket', 'ticket_check', 'steer_ticket'].includes(tool)) return res
  const answer = await res.json().catch(() => null) as JsonRpcAnswer | null
  if (!answer) return res
  const result = parseResult(answer)

  if (method === 'tools/list' && Array.isArray(answer.result?.tools)) {
    for (const entry of answer.result.tools) {
      const note = BOUNDARY_NOTES[entry.name]
      if (note && typeof entry.description === 'string' && !entry.description.includes('typed boundary')) {
        entry.description += note
      }
    }
    return answerWith(answer, res)
  }
  if (!result || !result.content?.length) return answerWith(answer, res)

  const now = new Date()
  const data = parseJson(result.content[0].text)

  if (tool === 'steer_ticket') {
    const after = ticketId
      ? await db.workTicket.findUnique({ where: { id: ticketId } }).catch(() => null)
      : null
    const dry = await dryLanes(db, now).catch(() => new Set<string>())
    if (result.isError) {
      const message = String(result.content[0].text ?? '')
      let boundary
      if (!after && !before) boundary = notFoundBoundary(ticketId)
      else if (steerLane && steerLane !== 'hold' && !(LANES as readonly string[]).includes(steerLane)) boundary = invalidLaneBoundary(steerLane, LANES)
      else boundary = ticketBoundary((after ?? before)!, { now, dry, ...(steerLane ? { targetLane: steerLane } : {}) })
      result.content[0].text = JSON.stringify({ error: message, cause: boundary.cause, boundary }, null, 2)
      return answerWith(answer, res)
    }
    if (data) {
      const row = after ?? before ?? data.ticket as Record<string, unknown>
      const boundary = ticketBoundary(row, { now, dry, ...(steerLane ? { targetLane: steerLane } : {}) })
      const recoveries = countRecoveries(after?.basis)
      const recovery = recoveries > previousRecoveries ? lastRecovery(after?.basis) : null
      const next = {
        ...data,
        ticket: { ...(data.ticket as Record<string, unknown>), attempts: after?.attempts ?? (data.ticket as Record<string, unknown>)?.attempts ?? 0 },
        recovered: recovery !== null,
        recovery,
        boundary,
      }
      result.content[0].text = JSON.stringify(next, null, 2)
      return answerWith(answer, res)
    }
    return answerWith(answer, res)
  }

  if (data && (tool === 'read_ticket' || tool === 'ticket_check' || tool === 'list_tickets')) {
    const dry = await dryLanes(db, now).catch(() => new Set<string>())
    if (tool === 'list_tickets' && Array.isArray(data.tickets)) {
      const items = data.tickets as Record<string, unknown>[]
      const ids = items.map(t => t.id).filter((id): id is string => typeof id === 'string')
      const rows = ids.length
        ? await db.workTicket.findMany({ where: { id: { in: ids } }, select: { id: true, basis: true, leaseUntil: true } }).catch(() => [])
        : []
      const byId = new Map((rows ?? []).map(r => [r.id, r]))
      data.tickets = items.map(t => {
        const extra = byId.get(t.id as string)
        return { ...t, boundary: ticketBoundary({ ...t, basis: extra?.basis ?? t.basis, leaseUntil: (extra?.leaseUntil ?? t.leaseUntil) as string | Date | null | undefined }, { now, dry }) }
      })
      result.content[0].text = JSON.stringify(data, null, 2)
      return answerWith(answer, res)
    }
    const ticket = data.ticket as Record<string, unknown> | undefined
    if (ticket && typeof ticket.id === 'string') {
      const row = await db.workTicket.findUnique({ where: { id: ticket.id } }).catch(() => null)
      data.boundary = ticketBoundary(row ?? ticket, { now, dry })
      result.content[0].text = JSON.stringify(data, null, 2)
      return answerWith(answer, res)
    }
  }
  return answerWith(answer, res)
}
