/**
 * @file sessionWrite behind the BAR alignment gate (bar-alignment.ts). The MCP `post_board_docs` tool and the
 * `/api/board/session-writes` route call this instead of sessionWrite, so a new BAR record without a declared, resolvable
 * campaign alignment is refused at both governed boundaries with the reason, and every other document passes through unchanged.
 */
import type { PrismaClient } from '@prisma/client'
import { sessionWrite, type SessionDoc, type SessionResult } from './session-write'
import { gateBars, storeLookup } from './bar-alignment'

export type GovernedResult = SessionResult & { alignmentWarnings?: string[] }

export async function sessionWriteGoverned(db: Pick<PrismaClient, 'boardSave'>, docs: SessionDoc[], dry = false,
    ...rest: [missing?: Parameters<typeof sessionWrite>[3], loads?: Parameters<typeof sessionWrite>[4], source?: string]): Promise<GovernedResult> {
  const verdicts = await gateBars(docs, storeLookup(db as never))
  const refused = new Map(verdicts.filter(v => v.refusal).map(v => [v.docId, v.refusal as string]))
  const warnings = verdicts.flatMap(v => v.warnings.map(w => `${v.docId}: ${w}`))
  const passing = docs.filter(d => !(d.collection === 'records' && refused.has(d.docId)))
  const r = await sessionWrite(db, passing, dry, ...rest)
  for (const [id, why] of refused) r.refused.push(`records/${id}: ${why}`)
  return warnings.length ? { ...r, alignmentWarnings: warnings } : r
}
