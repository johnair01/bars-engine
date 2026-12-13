/**
 * @route GET /api/work/wake/claude
 * @entity SYSTEM
 * @description The Claude lane's wake: whether WORKER_ROUTINE_FIRE_URL and WORKER_ROUTINE_TOKEN are set, which scheduled
 *   task the URL names, the wake's limits, and the last twenty fires with the ticket each named and where that ticket is
 *   now (claimed by whom, when), so ready-to-claim latency can be read off. Never returns the token or the URL.
 * @permissions COUNCIL_MENU_TOKEN or the board owner's sign-in
 * @example GET /api/work/wake/claude
 *
 * @route POST /api/work/wake/claude
 * @description Replay the wake for one ticket ({"id":"cmx..."}) or run the backstop sweep over every ready Claude ticket
 *   ({}). A replay of an event already fired answers "replay" and fires nothing; a held ticket answers "held".
 * @permissions COUNCIL_MENU_TOKEN
 * @example POST /api/work/wake/claude {"id":"cmx..."}
 * @agentDiscoverable false
 */
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { isBoardOwner } from '@/lib/board/owner'
import { councilCaller } from '@/lib/work/lanes'
import { claudeWakeStatus, sweepClaudeWake, wakeClaude } from '@/lib/work/claude-wake'

export const dynamic = 'force-dynamic'
export const maxDuration = 30
const NO_STORE = { 'Cache-Control': 'no-store' }

export async function GET(req: NextRequest) {
  if (!councilCaller(req) && !(await isBoardOwner())) return NextResponse.json({ error: 'Unauthorized' }, { status: 401, headers: NO_STORE })
  return NextResponse.json(await claudeWakeStatus(db), { headers: NO_STORE })
}

export async function POST(req: NextRequest) {
  if (!councilCaller(req)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401, headers: NO_STORE })
  const b = (await req.json().catch(() => ({}))) as { id?: unknown }
  if (typeof b.id === 'string' && b.id.trim()) {
    const id = b.id.trim().slice(0, 64)
    return NextResponse.json({ id, result: await wakeClaude(db, id, { reason: 'replayed by council' }) }, { headers: NO_STORE })
  }
  return NextResponse.json({ swept: await sweepClaudeWake(db) }, { headers: NO_STORE })
}
