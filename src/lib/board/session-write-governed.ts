/**
 * @file sessionWrite behind the BAR alignment gate (bar-alignment.ts). The MCP `post_board_docs` tool and the
 * `/api/board/session-writes` route call this instead of sessionWrite, so a new BAR record without a declared, resolvable
 * campaign alignment is refused at both governed boundaries with the reason, and every other document passes through unchanged.
 * It also holds the two row refusals in settled-row.ts: an answered question keeps its words, and a ship question needs the six faces' read.
 */
import type { PrismaClient } from '@prisma/client'
import { sessionWrite, type SessionDoc, type SessionResult } from './session-write'
import { gateBars, storeLookup } from './bar-alignment'
import { settledRefusals } from './settled-row'

export type GovernedResult = SessionResult & { alignmentWarnings?: string[] }

export async function sessionWriteGoverned(db: Pick<PrismaClient, 'boardSave'>, docs: SessionDoc[], dry = false,
    ...rest: [missing?: Parameters<typeof sessionWrite>[3], loads?: Parameters<typeof sessionWrite>[4], source?: string]): Promise<GovernedResult> {
  const verdicts = await gateBars(docs, storeLookup(db as never))
  const refused = new Map(verdicts.filter(v => v.refusal).map(v => [v.docId, v.refusal as string]))
  const warnings = verdicts.flatMap(v => v.warnings.map(w => `${v.docId}: ${w}`))
  const settled = await settledRefusals(docs, async (collection, docId) => {
    const row = await db.boardSave.findFirst({ where: { board: 'council', collection, docId }, orderBy: [{ receivedAt: 'desc' }, { id: 'desc' }] })
    return (row?.data as Record<string, unknown> | undefined) ?? null
  })
  const passing = docs.filter(d => !(d.collection === 'records' && refused.has(d.docId)) && !(d.collection === 'rows' && settled.has(d.docId)))
  const r = await sessionWrite(db, passing, dry, ...rest)
  for (const [id, why] of refused) r.refused.push(`records/${id}: ${why}`)
  for (const [id, why] of settled) r.refused.push(`rows/${id}: ${why}`)
  return warnings.length ? { ...r, alignmentWarnings: warnings } : r
}
