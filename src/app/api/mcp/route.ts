import { NextRequest, NextResponse } from 'next/server'
import { POST as postHandler, GET as getHandler, DELETE as deleteHandler, OPTIONS as optionsHandler } from '@/lib/mcp/council-route-api'
import { authenticate } from '@/lib/mcp/council-route-core-a'
import { callInvestChargeTool } from '@/lib/mcp/invest-charge'
import { callOpenCampaignTool } from '@/lib/mcp/open-campaign'
import { db } from '@/lib/db'
import { recordArgs, wakeUpCiteErrors } from '@/lib/board/move-log'
import { parseMoveRecord } from '@/lib/board/move-rules'
import { getOrCreateAgentPlayer } from '@/lib/mcp/agent-player'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
// A character walks to a bed at the Homestead's own pace before planting, which takes up to a minute.
export const maxDuration = 120

/**
 * @route POST /api/mcp
 * @entity SYSTEM
 * @description The Council Board's MCP server, Streamable HTTP with JSON answers. Allowed under the council scopes;
 *   invest_charge and log_move add their own entry checks for NPG-13 and NPG-2.
 * @permissions COUNCIL_MENU_TOKEN
 * @energyCost 0
 * @dimensions WHO:agent, WHAT:SYSTEM, WHERE:council board, ENERGY:0
 * @example POST /api/mcp {"jsonrpc":"2.0","id":1,"method":"tools/list"}
 * @agentDiscoverable false
 */
export async function POST(req: NextRequest) {
  let body: Record<string, unknown> | null = null
  try {
    body = typeof req.clone === 'function' ? await req.clone().json() : await req.json()
  } catch { body = null }
  const params = body && typeof body.params === 'object' && body.params !== null ? body.params as Record<string, unknown> : null
  if (body && body.method === 'tools/call' && params && (params.name === 'invest_charge' || params.name === 'open_campaign')) {
    const id = typeof body.id === 'string' || typeof body.id === 'number' ? body.id : null
    const who = await authenticate(req)
    if (who instanceof NextResponse) return who
    const args = params.arguments && typeof params.arguments === 'object' && !Array.isArray(params.arguments)
      ? params.arguments as Record<string, unknown> : {}
    const result = await (params.name === 'open_campaign' ? callOpenCampaignTool : callInvestChargeTool)(args, who)
    return NextResponse.json({ jsonrpc: '2.0', id, result: { content: result.content, isError: result.isError } })
  }
  if (body && body.method === 'tools/call' && params && params.name === 'log_move') {
    const id = typeof body.id === 'string' || typeof body.id === 'number' ? body.id : null
    const args = params.arguments && typeof params.arguments === 'object' && !Array.isArray(params.arguments)
      ? params.arguments as Record<string, unknown> : {}
    const parsed = parseMoveRecord(recordArgs(args.move, args))
    if (parsed.ok && parsed.record.move === 'wakeUp') {
      const ticket = typeof args.ticket === 'string' ? args.ticket.trim().replace(/^ticket:/, '') : ''
      const citeErrors = ticket ? await wakeUpCiteErrors(db as never, ticket, parsed.record) : []
      if (citeErrors.length) {
        return NextResponse.json({ jsonrpc: '2.0', id, result: {
          content: [{ type: 'text', text: `log_move refused, nothing written: ${citeErrors.join('; ')}` }], isError: true,
        } })
      }
    }
    const agentName = typeof args.agent === 'string' ? args.agent.trim() : ''
    // An interview Open Up carries no pendingAward; adding the agent id there would trip the interview route's
    // no-award check. The agent string still names the mover in the record.
    if (agentName && args.interview === undefined) {
      try {
        const agentPlayer = await getOrCreateAgentPlayer(agentName, db as never)
        const nextBody = JSON.parse(JSON.stringify(body)) as Record<string, any>
        nextBody.params.arguments = {
          ...(nextBody.params.arguments ?? {}),
          pendingAward: {
            ...(args.pendingAward && typeof args.pendingAward === 'object' && !Array.isArray(args.pendingAward) ? args.pendingAward : {}),
            _agentPlayerId: agentPlayer.id,
          },
        }
        const nextReq = new NextRequest(req.url, { method: 'POST', headers: req.headers, body: JSON.stringify(nextBody) })
        return postHandler(nextReq)
      } catch { /* if no agent player can be resolved, the move continues as before */ }
    }
  }
  return postHandler(req)
}

export function GET() {
  return getHandler()
}

export function DELETE() {
  return deleteHandler()
}

export function OPTIONS() {
  return optionsHandler()
}
