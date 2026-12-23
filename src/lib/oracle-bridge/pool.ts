/**
 * The 64-hexagram BAR pool (record zo-pydantic-hexagram-64-triumph-001): public, active test-admin CustomBars whose
 * stored provenance names the same hex_id. A campaign quest or story that merely carries a hexagramId is not in it.
 */
import type { HexagramPool } from './route'

export interface PoolRow { id: string; title: string; strandMetadata: string | null }
export interface PoolDb {
  customBar: { findMany(args: Record<string, unknown>): Promise<PoolRow[]> }
}

const hexIdOf = (strandMetadata: string | null): unknown => {
  try {
    return JSON.parse(strandMetadata ?? '')?.provenance?.hex_id
  } catch {
    return undefined
  }
}

export const hexagramPool = (db: PoolDb): HexagramPool => async (hexagramId) => {
  const rows = await db.customBar.findMany({
    where: { creatorId: 'test-admin', hexagramId, status: 'active', visibility: 'public', archivedAt: null },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    select: { id: true, title: true, strandMetadata: true },
  })
  const hit = rows.find((r) => hexIdOf(r.strandMetadata) === hexagramId)
  return hit ? { barId: hit.id, title: hit.title } : null
}
