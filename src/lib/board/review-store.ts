import type { PrismaClient } from '@prisma/client'
import type { Store } from './review-receiver'

/** Postgres store: each transaction takes a transaction-scoped advisory lock on the key first, so the
 * existence check and the write of concurrent duplicates serialise (also across server instances). Records are
 * plain `records` rows on the council board, like post_board_docs writes. */
export function prismaReviewStore(db: Pick<PrismaClient, '$transaction'>): Store {
  return {
    transaction: (key, fn) => db.$transaction(async (t) => {
      const tx = t as unknown as PrismaClient
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'review:' + key}))`
      return fn({
        async get(docId) {
          const r = await tx.boardSave.findFirst({ where: { board: 'council', collection: 'records', docId }, orderBy: [{ receivedAt: 'desc' }, { id: 'desc' }] })
          return (r?.data as Record<string, unknown> | undefined) ?? null
        },
        async put(docId, data, source) {
          await tx.boardSave.create({ data: { board: 'council', collection: 'records', docId, data: data as object, source,
            recordedAt: new Date(), record: 'review evidence receiver; candidate, not an answer' } })
        },
      })
    }, { timeout: 15000 }),
  }
}
