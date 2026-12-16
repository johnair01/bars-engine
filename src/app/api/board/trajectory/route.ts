import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { isBoardOwner } from '@/lib/board/owner'
import { neighbours } from '@/lib/board/edges-db'
import { latestDoc } from '@/lib/board/store'
import { readAnswers } from '@/lib/board/mcp-reads'

export const dynamic = 'force-dynamic'
const NO_STORE = { 'Cache-Control': 'no-store' }

// Owner-only, bounded projection of the existing graph. A citation is not proof of
// production, authorization, acceptance or credit. No graph or work writes here.
export async function GET(req: NextRequest) {
  if (!(await isBoardOwner())) return NextResponse.json({ error: 'Unauthorized' }, { status: 401, headers: NO_STORE })
  const id = req.nextUrl.searchParams.get('row') ?? ''
  if (!/^[A-Za-z0-9][\w.-]{0,159}$/.test(id)) return NextResponse.json({ error: 'Invalid question id' }, { status: 400, headers: NO_STORE })
  const node = 'row:' + id
  const [row, answers, direct, citations] = await Promise.all([
    latestDoc('council', 'rows', id),
    readAnswers([id]),
    neighbours(node, { direction: 'in', kind: 'answers', limit: 40 }),
    neighbours(node, { direction: 'in', kind: 'cites', limit: 12 }),
  ])
  if (!row || row.kind !== 'questions') return NextResponse.json({ error: 'Question not found' }, { status: 404, headers: NO_STORE })
  const roots = direct.filter(e => e.node.startsWith('ticket:')).map(e => e.node)
  const records = citations.filter(e => e.node.startsWith('record:')).map(e => e.node)
  const expanded = await Promise.all(records.map(async ref => ({ ref, links: await neighbours(ref, { direction: 'out', limit: 40 }) })))
  // Only expand compositions that cite a ticket answering this exact question.
  // Other incoming citations remain references, not a guessed work trajectory.
  const compositions = expanded.filter(r => r.links.some(e => e.kind === 'cites' && roots.includes(e.node)))
  const related = [...new Set(compositions.flatMap(r => r.links.filter(e => ['cites','serves','parent'].includes(e.kind)).map(e => e.node)))].filter(n => n !== node)
  const ids = [...new Set([...roots, ...related.filter(n => n.startsWith('ticket:'))])].slice(0, 40).map(n => n.slice(7))
  const rowIds = related.filter(n => n.startsWith('row:')).slice(0, 20).map(n => n.slice(4))
  const recordIds = [...new Set([...records, ...related.filter(n => n.startsWith('record:'))])].slice(0, 30).map(n => n.slice(7))
  const [tickets, relatedAnswers, docs] = await Promise.all([
    db.workTicket.findMany({ where: { id: { in: ids }, lane: { not: 'box-execution' } }, select: { id: true, title: true, state: true, lane: true, result: true, createdAt: true, doneAt: true } }),
    readAnswers(rowIds),
    Promise.all(recordIds.map(async ref => {
      const d = await latestDoc('council', 'records', ref)
      return { id: ref, title: d?.title ?? d?.name ?? ref, status: d?.status ?? null, found: !!d }
    })),
  ])
  return NextResponse.json({
    question: { id, text: row.q ?? id, answer: answers[0] ?? null },
    tickets: tickets.map(t => ({ ...t, result: t.result?.slice(0, 4000) ?? null, relation: roots.includes('ticket:' + t.id) ? 'answers' : 'cited' })),
    relatedQuestions: relatedAnswers, records: docs,
    compositions: compositions.map(r => ({ id: r.ref, links: r.links.filter(e => ['cites','serves','parent'].includes(e.kind)) })),
    limits: { bounded: true, directTickets: 40, citations: 12, relatedQuestions: 20, records: 30 },
    note: 'Work closure is not outcome acceptance. Missing links mean unknown, not no work. Cited relationships are references, not causal proof.',
  }, { headers: NO_STORE })
}
