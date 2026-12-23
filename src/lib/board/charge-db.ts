/**
 * @file The dry run for charge in provenance (src/lib/board/charge.ts): for one strand of research records, what a
 * reading agent would write into each record's `provenance.charge` and `provenance.vibeulons`, and the lineage links the
 * graph would gain. It writes nothing. Wendell or a steward approves the list before anything lands in the store.
 */
import type { Prisma, PrismaClient } from '@prisma/client'
import { db as defaultDb } from '@/lib/db'
import { chargeOf, inheritsOf, isBar, simulateCharge, vibeulonsOf, type Charge, type VibeulonEntry } from './charge'
import { latestDoc } from './store'
import { projectEntry } from '@/lib/dissatisfaction/report'
import { recordsServed } from './look-lineage'
import { matchLooks, ownRecords } from './look-records'

type Db = PrismaClient | Prisma.TransactionClient
const BOARD = 'council'

export interface ChargeProposal {
  docId: string
  title: string | null
  /** True when the record already holds a charge and so already counts as a BAR. */
  barNow: boolean
  /** The charge it holds now, or the simulated one proposed for it. */
  charge: Charge
  proposed: boolean
  /** The vibeulon proposed with the charge: unvested, bought nothing yet, no value until a human reports satisfaction. */
  vibeulon: VibeulonEntry | null
  /** The records it inherits that exist in the store: the `inherits` links the graph would hold. */
  inherits: string[]
  /** Ids it names as inherited that are not records in the store: never linked. */
  missing: string[]
}

/** The id a proposed vibeulon gets: one per BAR from its first reading. */
export const firstVibeulonId = (docId: string) => `${docId}-v1`

/**
 * Propose charges for a strand: the root record and every record whose lineage names it. `limit` caps the records read.
 * Read only; the answer is the list to approve.
 */
export async function chargeDryRun(root: string, opts: { agent: string; at?: string; limit?: number } = { agent: 'reading-agent' }, db: Db = defaultDb) {
  const at = opts.at ?? new Date().toISOString()
  const limit = Math.max(1, Math.min(opts.limit ?? 200, 500))
  const heads = await db.boardDocHead.findMany({
    where: { board: BOARD, collection: 'records', OR: [{ docId: root }, { bodyHead: { contains: root } }] },
    select: { docId: true }, take: limit,
  })
  const docs: { docId: string; data: Record<string, unknown> }[] = []
  for (const h of heads) {
    const data = (await latestDoc(BOARD, 'records', h.docId)) as Record<string, unknown> | null
    if (data && (h.docId === root || inheritsOf(h.docId, data).includes(root))) docs.push({ docId: h.docId, data })
  }
  const named = [...new Set(docs.flatMap(d => inheritsOf(d.docId, d.data)))]
  const found = named.length
    ? await db.boardDocHead.findMany({ where: { board: BOARD, collection: 'records', docId: { in: named } }, select: { docId: true } })
    : []
  return proposeCharges(root, docs, new Set(found.map(f => f.docId)), { agent: opts.agent, at })
}

/** The pure half of the dry run, so it can run on records read any way (a test, a script over a store export). */
export function proposeCharges(root: string, docs: { docId: string; data: Record<string, unknown> }[], existing: Set<string>,
  opts: { agent: string; at: string }) {
  const proposals: ChargeProposal[] = docs.map(({ docId, data }) => {
    const held = chargeOf(data)
    const named = inheritsOf(docId, data)
    const hasVib = vibeulonsOf(data).length > 0
    return {
      docId,
      title: typeof data.title === 'string' ? data.title : null,
      barNow: isBar(data),
      charge: held ?? simulateCharge(docId, data, { agent: opts.agent, at: opts.at, throughput: `read ${docId} and worked out its vector` }),
      proposed: !held,
      vibeulon: hasVib ? null : { id: firstVibeulonId(docId), vested: false },
      inherits: named.filter(n => existing.has(n)),
      missing: named.filter(n => !existing.has(n)),
    }
  })
  proposals.sort((a, b) => Number(b.docId === root) - Number(a.docId === root) || a.docId.localeCompare(b.docId))
  return {
    board: BOARD, root, at: opts.at, agent: opts.agent,
    records: proposals.length,
    barsNow: proposals.filter(p => p.barNow).length,
    toCharge: proposals.filter(p => p.proposed).length,
    links: proposals.reduce((n, p) => n + p.inherits.length, 0),
    proposals,
    note: 'Dry run: nothing written. Each proposed charge is simulated by an agent and gives no vibeulon value until a human reports satisfaction with the work.',
  }
}

/**
 * What the graph shows beside a record node: whether it counts as a BAR, the charge it holds and its vibeulons. Null for
 * a node that isn't a record, or a record the store doesn't hold.
 */
export async function chargeOfNode(node: string): Promise<{ bar: boolean; charge: Charge | null; vibeulons: VibeulonEntry[] } | null> {
  const b = /^bar:(dsr_[0-9a-f]{24})$/.exec(node.trim())
  if (b) {
    // A dissatisfaction report BAR (src/lib/dissatisfaction): the graph shows it only after the author consented to sharing.
    const bar = await defaultDb.customBar.findUnique({ where: { id: b[1] }, select: { id: true, type: true, visibility: true, creatorId: true, strandMetadata: true } })
    const entry = bar ? projectEntry(bar, null) : null
    return entry ? { bar: true, charge: entry.charge, vibeulons: [] } : null
  }
  const m = /^record:(.+)$/.exec(node.trim())
  if (!m) return null
  const data = (await latestDoc(BOARD, 'records', m[1])) as Record<string, unknown> | null
  if (!data) return null
  return { bar: isBar(data), charge: chargeOf(data), vibeulons: vibeulonsOf(data) }
}

/** Read every look row and propose the record each serves (src/lib/board/look-records.ts). Writes nothing. */
export async function lookRecordDryRun(db: Db = defaultDb, opts: { limit?: number } = {}) {
  const take = Math.max(1, Math.min(opts.limit ?? 2000, 5000))
  const ids = await db.$queryRaw<{ doc_id: string }[]>`
    SELECT DISTINCT doc_id FROM board_saves WHERE board = ${BOARD} AND collection = 'rows'
      AND (doc_id ~ '-look-[0-9]+$' OR data->>'look' = 'true')
    ORDER BY doc_id ASC LIMIT ${take}`
  const looks: { docId: string; data: Record<string, unknown> }[] = []
  for (const { doc_id } of ids) {
    const data = (await latestDoc(BOARD, 'rows', doc_id)) as Record<string, unknown> | null
    if (data && (data.look === true || /-look-\d+$/.test(doc_id))) looks.push({ docId: doc_id, data })
  }
  const named = new Set<string>()
  for (const l of looks) {
    for (const r of recordsServed(l.data)) named.add(r.slice('record:'.length))
    for (const r of ownRecords(l.data)?.records ?? []) named.add(r.slice('record:'.length))
  }
  const found = named.size ? await db.boardDocHead.findMany({ where: { board: BOARD, collection: 'records', docId: { in: [...named] } }, select: { docId: true } }) : []
  return { board: BOARD, ...matchLooks(looks, new Set(found.map(f => f.docId))) }
}
