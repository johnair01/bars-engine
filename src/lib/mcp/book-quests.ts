/**
 * Read-only views of the library's quests for the board's MCP server.
 *
 * A book's quests are CustomBar rows whose completionEffects JSON names the book: `{"source":"library","bookId":"..."}`
 * (src/actions/book-analyze.ts). Status is draft until a steward approves it at /admin/books/<id>/quests, then active,
 * or archived. These two reads let an agent with no admin session see which books have approved quests, so the map
 * can hand them to NPCs. They change nothing.
 */
import { db } from '@/lib/db'

export const QUEST_STATUSES = ['draft', 'active', 'archived'] as const
type QuestStatus = (typeof QUEST_STATUSES)[number]

const DESCRIPTION_CHARS = 280
const bookMarker = (bookId: string) => `"bookId":"${bookId}"`

type Counts = Record<QuestStatus, number> & { other: number }

function emptyCounts(): Counts {
  return { draft: 0, active: 0, archived: 0, other: 0 }
}

/** Every book with its quest counts by status, newest book first. */
export async function listBooks() {
  const books = await db.book.findMany({
    select: { id: true, title: true, author: true, slug: true, status: true },
    orderBy: { createdAt: 'desc' },
  })
  const withCounts = await Promise.all(
    books.map(async (b) => {
      const groups = await db.customBar.groupBy({
        by: ['status'],
        where: { completionEffects: { contains: bookMarker(b.id) } },
        _count: { _all: true },
      })
      const quests = emptyCounts()
      for (const g of groups) {
        const n = g._count._all
        if ((QUEST_STATUSES as readonly string[]).includes(g.status)) quests[g.status as QuestStatus] += n
        else quests.other += n
      }
      return { ...b, quests }
    }),
  )
  return { books: withCounts }
}

export type BookQuestsArgs = { book?: unknown; status?: unknown; limit?: unknown }

/** One book's quests, the book named by id, slug or title (a title may be part of one). */
export async function bookQuests(args: BookQuestsArgs) {
  const key = typeof args.book === 'string' ? args.book.trim() : ''
  if (!key) return { error: 'book_quests needs book: a book id, slug or title' }
  const status = typeof args.status === 'string' && args.status.trim() ? args.status.trim() : 'active'
  if (status !== 'all' && !(QUEST_STATUSES as readonly string[]).includes(status)) {
    return { error: `status must be draft, active, archived or all, not "${status}"` }
  }
  const n = Number(args.limit)
  const limit = Number.isInteger(n) && n >= 1 ? Math.min(n, 200) : 50

  const select = { id: true, title: true, author: true, slug: true, status: true }
  let book = await db.book.findFirst({ where: { OR: [{ id: key }, { slug: key }] }, select })
  if (!book) {
    const byTitle = await db.book.findMany({
      where: { title: { contains: key, mode: 'insensitive' } },
      select,
      take: 6,
    })
    if (byTitle.length === 0) return { error: `no book matches "${key}"` }
    if (byTitle.length > 1) {
      return { error: `"${key}" matches more than one book; pass its id`, matches: byTitle.map((b) => ({ id: b.id, title: b.title })) }
    }
    book = byTitle[0]
  }

  const where = {
    completionEffects: { contains: bookMarker(book.id) },
    ...(status === 'all' ? {} : { status }),
  }
  const [total, rows] = await Promise.all([
    db.customBar.count({ where }),
    db.customBar.findMany({
      where,
      select: {
        id: true, title: true, description: true, status: true, moveType: true, allyshipDomain: true,
        nation: true, archetype: true, kotterStage: true, visibility: true, createdAt: true,
      },
      orderBy: { createdAt: 'asc' },
      take: limit,
    }),
  ])
  const quests = rows.map((q) => ({
    ...q,
    description: q.description && q.description.length > DESCRIPTION_CHARS
      ? `${q.description.slice(0, DESCRIPTION_CHARS)}…`
      : q.description,
  }))
  return { book, status, total, shown: quests.length, quests }
}
