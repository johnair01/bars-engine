import { AsyncLocalStorage } from 'node:async_hooks'
import type { Prisma } from '@prisma/client'
import { GUIDE_SOURCE } from '@/lib/wa/guide'
import { goalKeyOf } from '@/lib/patreon-goals/tally'

// Candidate binding for the existing "Plant something in the Commons" exhibit.
// The marker must be set by an authorized system quest publisher; no quest is
// created or relabeled here. The browser may only name a persisted BAR.
export const SEED_KEEPER_PROOF = 'commons_seed_keeper_guide_plant_v1'
export class CommonsProofError extends Error {}

export async function requireSeedKeeperProof(
  tx: Pick<Prisma.TransactionClient, 'customBar'>,
  playerId: string,
  assignedAt: Date,
  barId: unknown,
) {
  if (typeof barId !== 'string' || !barId || barId.length > 150) {
    throw new CommonsProofError('Choose a BAR you planted after receiving this exhibit.')
  }
  const row = await tx.customBar.findFirst({
    where: { id: barId, creatorId: playerId, type: 'bar', status: 'active' },
    select: { id: true, inputs: true, plantSnapshot: true },
  })
  if (!row) throw new CommonsProofError('That planted BAR is not yours.')
  let meta: Record<string, unknown>
  try { meta = JSON.parse(row.inputs) } catch { throw new CommonsProofError('BAR planting evidence is missing.') }
  const snap = row.plantSnapshot
  const time = typeof meta?.plantedAt === 'string' ? Date.parse(meta.plantedAt) : NaN
  if (!meta || meta.source !== GUIDE_SOURCE || meta.kind !== 'stuck' ||
      typeof meta.stage !== 'number' || !Number.isInteger(meta.stage) || meta.stage < 1 ||
      typeof meta.goal !== 'string' || !goalKeyOf(meta.goal) ||
      !snap || typeof snap !== 'object' || Array.isArray(snap) || snap.source !== GUIDE_SOURCE || snap.kind !== 'stuck' ||
      !Number.isFinite(time) || time < assignedAt.getTime() || time > Date.now()) {
    throw new CommonsProofError('Plant a BAR through the village guide after accepting this exhibit.')
  }
  return row.id
}

// Server-only request scope, inherited AsyncLocalStorage pattern from day-server.
// A serialized server-action call cannot supply this scope as an argument.
const principal = new AsyncLocalStorage<string>()
export function withCommonsPrincipal<T>(playerId: string, run: () => Promise<T>): Promise<T> {
  return principal.run(playerId, run)
}
export function hasCommonsPrincipal(playerId: string): boolean {
  return principal.getStore() === playerId
}
