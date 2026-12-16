'use server'

/**
 * BAR Cultivation Oracle — optional tending of ONE existing, owned BAR from the Garden or the Hand.
 *
 * The oracle prototype (bar-cultivation-oracle-003, author-qualified 2026-12-09) becomes native here. Contract:
 *  - the BAR's id, title and description (the seed) are never written; no second BAR is created;
 *  - provenance is versioned JSON under `strandMetadata.cultivationOracle` (other keys kept), so no migration;
 *  - authored reflections are appended, never edited; a declined invitation keeps the roll and no words;
 *  - nothing here mints, touches vibeulons, changes maturity, gardenId or Hand slots.
 * Writes are compare-and-set on the old strandMetadata string, so two tabs cannot lose each other's entry.
 * Idempotence: a pending roll is returned again rather than re-rolled; a roll id that is already resolved
 * returns its stored entry, so a retried tap never duplicates.
 */

import { revalidatePath } from 'next/cache'
import { db } from '@/lib/db'
import { getCurrentPlayer } from '@/lib/auth'
import { getFace, REFLECTION_QUESTIONS, type OracleFace } from '@/lib/bar-cultivation-oracle/faces'
import {
  MAX_REFLECTION, cultivatedText, entryFrom, freshState, newRollId, readOracleState, rollFace,
  seedFingerprint, writeOracleState, type OracleEntry, type OracleState,
} from '@/lib/bar-cultivation-oracle/state'

export type OracleView = {
  barId: string
  seed: string
  /** True while title+description still hash to the seed recorded when tending began. */
  seedIntact: boolean
  pending: { rollId: string; face: OracleFace; question: string } | null
  entries: OracleEntry[]
  cultivated: string
}
type Result<T> = ({ ok: true } & T) | { error: string }

const BAR_SELECT = { id: true, creatorId: true, status: true, archivedAt: true, title: true, description: true, strandMetadata: true } as const
const MAX_TRIES = 3

function view(bar: { id: string; title: string; description: string }, state: OracleState | null): OracleView {
  const pf = state?.pending ? getFace(state.pending.faceId) : undefined
  return {
    barId: bar.id,
    seed: bar.description,
    seedIntact: !state || state.seedSha === seedFingerprint(bar.title, bar.description),
    pending: state?.pending && pf ? { rollId: state.pending.rollId, face: pf, question: REFLECTION_QUESTIONS[pf.loopMove] } : null,
    entries: state?.entries ?? [],
    cultivated: cultivatedText(bar.description, state?.entries ?? []),
  }
}

async function loadOwned(barId: string) {
  const player = await getCurrentPlayer()
  if (!player) return { error: 'Not authenticated' } as const
  const bar = await db.customBar.findUnique({ where: { id: barId }, select: BAR_SELECT })
  if (!bar || bar.creatorId !== player.id) return { error: 'BAR not found' } as const
  if (bar.status !== 'active' || bar.archivedAt) return { error: 'That BAR is no longer active' } as const
  return { bar } as const
}

/**
 * Read-modify-write with compare-and-set. `step` gets the current state and returns the next state plus a
 * value to hand back, or `null` for "nothing to change" (an idempotent replay).
 */
async function mutate<T>(
  barId: string,
  step: (s: OracleState) => { next: OracleState; out: T } | { replay: T } | { error: string },
): Promise<Result<{ view: OracleView; out: T }>> {
  for (let i = 0; i < MAX_TRIES; i++) {
    const loaded = await loadOwned(barId)
    if (!loaded.bar) return { error: loaded.error }
    const { bar } = loaded
    const state = readOracleState(bar.strandMetadata) ?? freshState(bar.title, bar.description)
    const r = step(state)
    if ('error' in r) return r
    if ('replay' in r) return { ok: true, view: view(bar, state), out: r.replay }
    const raw = writeOracleState(bar.strandMetadata, r.next)
    const { count } = await db.customBar.updateMany({
      where: { id: barId, creatorId: bar.creatorId, strandMetadata: bar.strandMetadata },
      data: { strandMetadata: raw },
    })
    if (count === 1) {
      revalidatePath(`/bars/${barId}`)
      return { ok: true, view: view(bar, r.next), out: r.out }
    }
  }
  return { error: 'Another change landed first. Please try again.' }
}

export async function getCultivationOracle(barId: string): Promise<Result<{ view: OracleView }>> {
  const loaded = await loadOwned(barId)
  if (!loaded.bar) return { error: loaded.error }
  return { ok: true, view: view(loaded.bar, readOracleState(loaded.bar.strandMetadata)) }
}

/** Roll one face. With a roll still open, returns that same roll (no re-roll, so a retry cannot reroll). */
export async function rollCultivationFace(barId: string): Promise<Result<{ view: OracleView }>> {
  const r = await mutate(barId, (s) => {
    if (s.pending) return { replay: null }
    const face = rollFace()
    return { next: { ...s, pending: { rollId: newRollId(), faceId: face.id, rolledAt: new Date().toISOString() } }, out: null }
  })
  return 'error' in r ? r : { ok: true, view: r.view }
}

/** Append the player's own words for the open roll. Same rollId again returns the stored entry. */
export async function addCultivationReflection(barId: string, rollId: string, reflection: string): Promise<Result<{ view: OracleView }>> {
  const text = (reflection || '').trim()
  if (!text) return { error: 'Write a line first, or decline the invitation.' }
  if (text.length > MAX_REFLECTION) return { error: `Keep it under ${MAX_REFLECTION} characters.` }
  return resolve(barId, rollId, 'applied', text)
}

/** Decline the open roll. Keeps the roll as provenance, adds no words. */
export async function declineCultivationInvitation(barId: string, rollId: string): Promise<Result<{ view: OracleView }>> {
  return resolve(barId, rollId, 'declined')
}

async function resolve(barId: string, rollId: string, status: OracleEntry['status'], reflection?: string) {
  const r = await mutate(barId, (s) => {
    if (s.entries.some((e) => e.rollId === rollId)) return { replay: null }
    if (!s.pending || s.pending.rollId !== rollId) return { error: 'That invitation is no longer open.' }
    const face = getFace(s.pending.faceId)
    if (!face) return { error: 'That invitation is no longer open.' }
    const entry = entryFrom(face, s.entries.length + 1, rollId, status, new Date().toISOString(), reflection)
    return { next: { ...s, pending: null, entries: [...s.entries, entry] }, out: null }
  })
  return 'error' in r ? r : { ok: true as const, view: r.view }
}
