'use server'

import { db } from '@/lib/db'
import { getCurrentPlayer } from '@/lib/auth'
import { dissatisfactionGrid, fileDissatisfactionBar } from '@/lib/dissatisfaction/persist'

/** File the signed-in player's dissatisfaction as a charge-bearing BAR. Private unless `consent: true`. Idempotent by key. */
export async function reportDissatisfaction(payload: unknown) {
  const player = await getCurrentPlayer()
  if (!player) return { ok: false as const, error: 'Not logged in' }
  return fileDissatisfactionBar(db, player.id, payload)
}

/** The open-dissatisfaction grid for the signed-in player: their own reports and any consented ones. */
export async function getDissatisfactionGrid() {
  const player = await getCurrentPlayer()
  return dissatisfactionGrid(db, player?.id ?? null)
}
