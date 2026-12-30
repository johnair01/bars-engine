import { NextRequest, NextResponse } from 'next/server'
import { listTickets, postTicketTool, readTicket, type Principal } from '@/lib/mcp/council-route-core'
import { shipQueueRefusal } from '@/lib/work/github-oidc'
import { shipQueueCallRefusal } from '@/lib/work/ship-queue-caller'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

/**
 * @route POST /api/mcp/ci-ship-queue
 * @entity SYSTEM
 * @description The three board calls the hourly ship queue needs, for GitHub's own sign-in of that one job on main.
 *   It answers in the shape of /api/mcp tools/call and offers nothing else.
 * @permissions GitHub Actions OIDC
 * @energyCost 0
 * @dimensions WHO:agent, WHAT:SYSTEM, WHERE:council board, ENERGY:0
 * @example POST /api/mcp/ci-ship-queue {"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"list_tickets","arguments":{}}}
 * @agentDiscoverable false
 */
export async function POST(req: NextRequest) {
  const token = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '')
  const refused = await shipQueueRefusal(token)
  if (refused) return NextResponse.json({ error: `refused: ${refused}` }, { status: 401 })
  const body = await req.json().catch(() => null)
  const name = body?.params?.name
  const args = (body?.params?.arguments ?? {}) as Record<string, unknown>
  const why = body?.method === 'tools/call' ? shipQueueCallRefusal(name, args) : 'only tools/call is answered'
  if (why) return NextResponse.json({ error: `refused: ${why}` }, { status: 403 })
  const who: Principal = { via: 'council-token' }
  const run = name === 'list_tickets' ? listTickets : name === 'read_ticket' ? readTicket : postTicketTool
  const result = await run(args, who)
  return NextResponse.json({ jsonrpc: '2.0', id: body.id ?? null, result: { content: result.content, isError: result.isError } })
}
