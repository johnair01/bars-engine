import 'server-only'
import { latestDoc } from '@/lib/board/store'
import { listOpen } from '@/lib/board/mcp-reads'
import { buildChatCards, type ChatCardSource } from '@/lib/board/chat-cards-pure'

/**
 * The top open decisions as chat cards (ticket cmxtbnfnw08o0kv9n415m1pad; pass looks-as-play-wake-001, ruling C on
 * looks-remediation-path-1). Admin stays the ledger: a card's answer goes through answer_row, which writes the same
 * store row the board page reads.
 */
export async function chatCards(limit = 3) {
  const open = await listOpen(200)
  const top = open.questions.slice(0, Math.max(limit * 3, limit))
  const sources: ChatCardSource[] = []
  for (const q of top) {
    const row = await latestDoc('council', 'rows', q.id).catch(() => null)
    sources.push({ ...q, row: row as Record<string, unknown> | null })
  }
  return { board: 'council', asOf: open.asOf, totalOpen: open.totalQuestions, ...buildChatCards(sources, limit),
    ...(open.failed?.length ? { failed: open.failed } : {}) }
}
