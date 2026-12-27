/**
 * @route GET /api/board/chat
 * @entity SYSTEM
 * @description The chat on a Council Board card or look (board-chat-wrapper, 2026-12-13): the messages saved to
 *   collection chat with docId <about>--<time>, oldest first, and `next`, the log number to ask from after this read.
 *   The chat panel asks every few seconds while it is open; a message is written by POST /api/board/saves (his, as
 *   from: wendell) or a session write (Claude's reply, from: claude).
 * @permissions owner (bars-engine sign-in cookie naming BOARD_OWNER_PLAYER_ID), or COUNCIL_MENU_TOKEN for a session
 * @example GET /api/board/chat?about=patreon-paid-tools-q-1&after=0
 * @agentDiscoverable false
 */
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { isBoardOwner } from '@/lib/board/owner'
import { councilCaller } from '@/lib/work/lanes'

export const dynamic = 'force-dynamic'
const NO_STORE = { 'Cache-Control': 'no-store' }

export async function GET(req: NextRequest) {
  if (!councilCaller(req) && !(await isBoardOwner()))
    return NextResponse.json({ error: 'Sign in as the board owner' }, { status: 401 })
  const q = req.nextUrl.searchParams
  const about = q.get('about') ?? ''
  if (!about || about.length > 160) return NextResponse.json({ error: 'about names a card' }, { status: 400 })
  const after = Number(q.get('after') ?? '0')
  if (!Number.isSafeInteger(after) || after < 0) return NextResponse.json({ error: 'after is a log number, 0 or more' }, { status: 400 })
  const rows = await db.boardSave.findMany({
    where: { board: 'council', collection: 'chat', docId: { startsWith: `${about}--` }, seq: { gt: BigInt(after) } },
    orderBy: { seq: 'asc' }, take: 200, select: { docId: true, data: true, seq: true, receivedAt: true },
  })
  const messages = rows.map(r => ({ id: r.docId, ...(r.data as Record<string, unknown>), seq: Number(r.seq) }))
  const next = rows.length ? Number(rows[rows.length - 1].seq) : after
  return NextResponse.json({ about, messages, next }, { headers: NO_STORE })
}
