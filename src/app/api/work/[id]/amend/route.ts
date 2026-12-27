/**
 * @route POST /api/work/:id/amend
 * @entity SYSTEM
 * @description Amend the contract (repo, files, done, goal), the alignment (parent, campaign), or with `authority` the title or brief, of a ready or held ticket without changing its id, his
 *   ruling, its source or its history: src/lib/work/amend.ts. The change is written to basis.contract and logged in
 *   basis.amendments. The same amendment twice changes nothing the second time. The answer is read back from the store.
 *   A claimed, done or failed ticket is refused (409); a bad repo, empty files or an unknown field is refused (400).
 * @permissions COUNCIL_MENU_TOKEN, or the board owner's sign-in
 * @example POST /api/work/ckx123/amend {"repo":"johnair01/bars-engine","files":["src/lib/x.ts"],"done":"npm test passes","goal":"career-q1","reason":"filed without a contract"}
 * @agentDiscoverable false
 */
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { isBoardOwner } from '@/lib/board/owner'
import { councilCaller } from '@/lib/work/lanes'
import { amendTicket } from '@/lib/work/amend'

export const dynamic = 'force-dynamic'

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const council = councilCaller(req)
  if (!council && !(await isBoardOwner())) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const b = (await req.json().catch(() => ({}))) as { amendment?: unknown; reason?: unknown; by?: unknown; authority?: unknown }
  const by = typeof b.by === 'string' && b.by.trim() ? b.by.trim() : council ? 'council' : 'owner'
  const r = await amendTicket(db, id, b.amendment, by, typeof b.reason === 'string' ? b.reason : '', new Date(), { authority: b.authority })
  if (!r.ok) return NextResponse.json({ error: r.error, ...(r.remedy ?? {}) }, { status: r.status })
  return NextResponse.json({ changed: r.changed, alignment: r.alignment, fields: r.fields, contract: r.contract, lacks: r.lacks, line: r.line,
    amendments: r.amendments, ticket: { id: r.ticket.id, state: r.ticket.state, lane: r.ticket.lane, lanes: r.ticket.lanes } },
  { headers: { 'Cache-Control': 'no-store' } })
}
