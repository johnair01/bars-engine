/**
 * @file bar_trace: one read-only line from a BAR through the game tables to the board. CustomBar -> the threads its
 * quest sits in (ThreadQuest -> QuestThread) -> the board's look rows and assets that name it (board_edges) -> the
 * mechanic it carries (moveType, gmFace, myth). Reads only; writes nothing.
 */
import type { PrismaClient } from '@prisma/client'
import { db as defaultDb } from '@/lib/db'
import { neighbours } from './edges-db'

export async function barTrace(id: string, db: PrismaClient = defaultDb) {
  const bar = await db.customBar.findUnique({
    where: { id },
    select: { id: true, title: true, type: true, status: true, moveType: true, gmFace: true, mythId: true, parentId: true, rootId: true, createdAt: true },
  })
  if (!bar) return null
  const links = await db.threadQuest.findMany({ where: { questId: id }, take: 20, select: { position: true, thread: { select: { id: true, title: true, status: true, bookId: true } } } })
  const board = await neighbours(`bar:${id}`, { direction: 'both', limit: 40 }, db)
  return {
    bar,
    threads: links.map(l => ({ ...l.thread, position: l.position })),
    onBoard: board.map(n => ({ node: n.node, kind: n.kind, direction: n.direction })),
    mechanic: { moveType: bar.moveType, gmFace: bar.gmFace, myth: bar.mythId, canon: bar.moveType ? `canon/mechanics (find with canon_lookup: ${bar.moveType})` : null },
  }
}
