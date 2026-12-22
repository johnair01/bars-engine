/**
 * @file Vesting: when the work a vibeulon bought completes, the vibeulon vests.
 * @description Wendell answered Council Board row vibeulon-vesting-trigger-1 with C (2026-12-17): "The award completion
 * event vests the root automatically." No owner signature and no timer: the event is the completion of the work the
 * vibeulon bought (`provenance.vibeulons[].bought`, charge.ts: "The vibeulons don't 'vest' until the work that they used
 * to buy completes a milestone"). Today the ticket's done is that event (queue.ts closeTicket and moveTicket).
 *
 * `vestVibeulons` is pure. `vestOnCompletion` reads the `bought` edges that point at the finished work, vests each
 * unvested vibeulon by saving the minting record again (a new save; the old one stays in the log), checks the store
 * reads it back vested, and returns a receipt. A part or a gift never vests anything: only a vibeulon that names the work.
 * It never throws into the ticket move: a failure comes back in the receipt and the ticket still closes.
 */
import type { Prisma, PrismaClient } from '@prisma/client'
import { nodeId } from './edges'

type Db = PrismaClient | Prisma.TransactionClient
const BOARD = 'council'

export interface VestingReceipt {
  /** The completion that vested them, as a node: `ticket:<id>`. */
  event: string
  at: string
  /** Vibeulon ids now vested in the store, and the record each one is on. */
  vested: { vibeulon: string; record: string }[]
  /** Ids already vested before this event, left alone. */
  already: string[]
  /** What could not be vested or checked, in a sentence each. Empty when the store check passed. */
  problems: string[]
}

/** Vest every unvested vibeulon in a record's provenance that bought `event`. Returns the new data, or null when none changed. */
export function vestVibeulons(data: Record<string, unknown>, event: string, at: string): { data: Record<string, unknown>; ids: string[]; already: string[] } | null {
  const prov = data.provenance
  if (!prov || typeof prov !== 'object' || Array.isArray(prov)) return null
  const list = (prov as Record<string, unknown>).vibeulons
  if (!Array.isArray(list)) return null
  const ids: string[] = []; const already: string[] = []
  const next = list.map(v => {
    if (!v || typeof v !== 'object' || Array.isArray(v)) return v
    const e = v as Record<string, unknown>
    if (typeof e.bought !== 'string' || nodeId(e.bought) !== event) return v
    const id = String(e.id ?? '')
    if (e.vested === true) { already.push(id); return v }
    ids.push(id)
    return { ...e, vested: true, vestedAt: at, vestedBy: event }
  })
  if (!ids.length) return null
  return { data: { ...data, provenance: { ...(prov as object), vibeulons: next } }, ids, already }
}

/** The node a finished ticket is, for the `bought` edge. */
export const ticketEvent = (id: string) => `ticket:${id}`

export async function vestOnCompletion(db: Db, event: string, now = new Date()): Promise<VestingReceipt> {
  const receipt: VestingReceipt = { event, at: now.toISOString(), vested: [], already: [], problems: [] }
  try {
    const bought = await db.boardEdge.findMany({ where: { board: BOARD, toNode: event, kind: 'bought', retiredAt: null }, select: { fromNode: true } })
    if (!bought.length) return receipt
    const mints = await db.boardEdge.findMany({
      where: { board: BOARD, kind: 'minted_by', retiredAt: null, fromNode: { in: bought.map(b => b.fromNode) } }, select: { toNode: true } })
    for (const docId of [...new Set(mints.map(m => m.toNode.replace(/^record:/, '')))]) {
      const row = await db.boardSave.findFirst({ where: { board: BOARD, collection: 'records', docId }, orderBy: [{ receivedAt: 'desc' }, { id: 'desc' }], select: { data: true } })
      if (!row) { receipt.problems.push(`${docId}: minting record not in the store`); continue }
      const v = vestVibeulons(row.data as Record<string, unknown>, event, receipt.at)
      if (!v) continue
      receipt.already.push(...v.already)
      await db.boardSave.create({ data: { board: BOARD, collection: 'records', docId, data: v.data as Prisma.InputJsonValue, source: `vesting:${event}` } })
      const back = await db.boardSave.findFirst({ where: { board: BOARD, collection: 'records', docId }, orderBy: [{ receivedAt: 'desc' }, { id: 'desc' }], select: { data: true } })
      const read = ((back?.data as Record<string, any> | undefined)?.provenance?.vibeulons ?? []) as { id?: string; vested?: boolean }[]
      for (const id of v.ids) {
        if (read.some(x => x.id === id && x.vested === true)) receipt.vested.push({ vibeulon: id, record: docId })
        else receipt.problems.push(`${id}: saved on ${docId} but the store does not read it back vested`)
      }
    }
  } catch (e) {
    receipt.problems.push(`vesting failed: ${e instanceof Error ? e.message : String(e)}`)
  }
  return receipt
}
