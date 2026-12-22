/**
 * Authenticated private play over the owner-scoped native CustomBar rows. PR #1456 reconciled this seam onto the
 * native BAR persistence in native-bar.ts: the native BARs are the sole durable history and the pure chat renderer is
 * reconstructed from them. No BetweenPrivate chat row and no new table stores play state.
 */
import { createHash } from 'node:crypto'
import type { PrismaClient } from '@prisma/client'
import { assertCanCreatePrivateDraft } from '@/lib/vault-limits'
import { canonical, digestOf, newPlay, playRead, playSay, refuse, ASKS_NEXT, type PlayAnswer, type PlayRecord } from './play'
import { createNativeRound, readNativeGame, settleNativeRound, tendNativeRound, validReading, nativeBarId, type NativePayload } from './native-bar'
import { settlementEligibility } from './settlement'

type Db = Pick<PrismaClient, '$transaction' | 'customBar'> & Partial<Pick<PrismaClient, 'lensGoal'>>

export interface PlayContext {
  /** Executor/actor provenance distinct from the authenticated owner. */
  by?: string
  /** Optional native LensGoal/campaign context bound on the first plant; must belong to the owner. */
  goalId?: string
  campaignId?: string
}

/** The native BARs are the sole durable history. Reconstruct the pure chat renderer from them. */
async function loadPlay(db: Db, playerId: string, game: string) {
  const rounds = await readNativeGame(db, playerId, game)
  const current = rounds.at(-1)
  const record: PlayRecord = {
    ...newPlay(game),
    completed: rounds.slice(0, -1).map(r => r.payload.events),
    events: current?.payload.events ?? [],
    by: current?.payload.by ?? [],
  }
  return { record, current, rounds }
}
type Held = Awaited<ReturnType<typeof loadPlay>>
function storedDigest(held: Held): string {
  const base = digestOf(held.record)
  if (!held.rounds.some(r => r.payload.before || r.payload.after || r.payload.settlement)) return base
  return createHash('sha256')
    .update(canonical([base, held.rounds.map(r => [r.payload.before ?? null, r.payload.after ?? null, r.payload.settlement ?? null])]))
    .digest('hex')
}
function withBar(answer: PlayAnswer, held: Held): PlayAnswer {
  const digest = storedDigest(held)
  // Owner-only executor provenance (`by`) is persisted but never shown in an answer, so two clients show the same bytes.
  const payload = held.current ? (({ by: _by, ...rest }) => rest)(held.current.payload) : undefined
  return {
    ...answer,
    digest,
    text: answer.text.replace(/State [0-9a-f]{12}\.$/, 'State ' + digest.slice(0, 12) + '.'),
    ...(held.current && payload ? { barId: held.current.id, recorded: payload } : {}),
    rounds: held.rounds.map(r => r.id),
  }
}

const ID = /^[A-Za-z0-9][A-Za-z0-9:_-]{0,79}$/
async function goalRefusal(db: Db, playerId: string, goalId: string | undefined, campaignId: string | undefined): Promise<string | null> {
  if (campaignId !== undefined && !ID.test(campaignId)) return 'campaignId is not a valid campaign reference.'
  if (goalId !== undefined) {
    if (!ID.test(goalId)) return 'goalId is not a valid goal id.'
    if (!db.lensGoal) return 'Goal context is unavailable.'
    const goal = await db.lensGoal.findUnique({ where: { id: goalId }, select: { id: true, playerId: true } })
    if (!goal || goal.playerId !== playerId) return 'That native goal is missing or belongs to another player.'
  }
  return null
}

async function reconcilePending(db: Db, playerId: string, game: string, held: Held): Promise<void> {
  const cur = held.current
  const settlement = cur?.payload.settlement
  if (!cur || !settlement || settlement.status !== 'pending' || !settlement.eligible || !cur.payload.after) return
  try {
    await settleNativeRound(db, playerId, game, cur.payload.round, cur.revision, cur.payload)
  } catch {
    // The confirmed reading stays persisted and the settlement stays pending for the next authorized reconcile.
  }
}

export async function playReadStored(db: Db, playerId: string, game: string, text?: string, round?: number): Promise<PlayAnswer> {
  const held = await loadPlay(db, playerId, game)
  if (round !== undefined && round !== held.current?.payload.round) {
    const current = held.rounds.find(r => r.payload.round === round)
    if (!current) return withBar(refuse(held.record, 'Requested native BAR round not found.'), held)
    const rounds = held.rounds.slice(0, round)
    const record = { ...newPlay(game), completed: rounds.slice(0, -1).map(r => r.payload.events), events: current.payload.events, by: current.payload.by ?? [] }
    const historical = withBar(playRead(record, text), { record, current, rounds })
    return { ...historical, moves: [], text: 'Completed private BAR round ' + round + '. Read the current round to continue.' }
  }
  return withBar(playRead(held.record, text), held)
}

export async function playSayStored(db: Db, playerId: string, game: string, say: string, digest: string, ctx: PlayContext = {}): Promise<PlayAnswer> {
  let held = await loadPlay(db, playerId, game)
  // A plain "what's next?" is a read, not a pick: it answers the list again whatever digest came with it.
  if (!ASKS_NEXT.test(say.trim()) && digest !== storedDigest(held)) {
    return withBar(refuse(held.record, 'This BAR changed since you last saw it. Here is where it stands now.'), held)
  }
  const { answer, next } = playSay(held.record, say, digestOf(held.record), ctx.by ?? '')
  if (!next) return withBar(answer, held)
  const round = next.completed.length + 1
  const isNewRound = !held.current || held.current.payload.round !== round
  if (isNewRound) {
    const cap = await assertCanCreatePrivateDraft(playerId)
    if (!cap.ok) return withBar(refuse(held.record, cap.error), held)
  }
  const currentPayload = held.current?.payload
  const goalId = ctx.goalId ?? currentPayload?.goalId
  const campaignId = ctx.campaignId ?? currentPayload?.campaignId
  if (isNewRound || ctx.goalId !== undefined || ctx.campaignId !== undefined) {
    const why = await goalRefusal(db, playerId, ctx.goalId, ctx.campaignId)
    if (why) return withBar(refuse(held.record, why), held)
  }
  const payload: NativePayload = {
    version: 1, game, round, events: next.events, by: next.by,
    ...(isNewRound ? {} : {
      ...(currentPayload?.before ? { before: currentPayload.before } : {}),
      ...(currentPayload?.after ? { after: currentPayload.after } : {}),
      ...(currentPayload?.settlement ? { settlement: currentPayload.settlement } : {}),
    }),
    ...(goalId ? { goalId } : {}),
    ...(campaignId ? { campaignId } : {}),
  }
  const saved = isNewRound
    ? await createNativeRound(db, playerId, payload, held.current?.revision)
    : await tendNativeRound(db, playerId, game, round, held.current!.revision, payload)
  held = await loadPlay(db, playerId, game)
  if (!saved) return withBar(refuse(held.record, 'This BAR changed since you last saw it. Here is where it stands now.'), held)
  if (held.current?.payload.settlement?.status === 'pending') {
    await reconcilePending(db, playerId, game, held)
    held = await loadPlay(db, playerId, game)
  }
  return withBar(digestOf(held.record) === digestOf(next) ? answer : playRead(held.record), held)
}

/** Only explicit complete human-reported readings are accepted; no model infers a charge. */
export async function recordPlayReading(db: Db, playerId: string, game: string, digest: string, when: 'before' | 'after', input: unknown): Promise<PlayAnswer> {
  const held = await loadPlay(db, playerId, game)
  const deny = (why: string) => withBar(refuse(held.record, why), held)
  if (!held.current) return deny('Plant your private BAR before recording a reading.')
  const reading = validReading(input)
  if (!reading) return deny('Confirm all five satisfied and dissatisfied element readings as integers from 0 to 5.')
  const previous = held.current.payload[when]
  if (previous) {
    if (JSON.stringify(previous) !== JSON.stringify(reading)) return deny('Confirmed reading cannot be rewritten.')
    if (when === 'after' && held.current.payload.settlement?.status === 'pending') {
      await reconcilePending(db, playerId, game, held)
      const now = await loadPlay(db, playerId, game)
      return withBar(playRead(now.record), now)
    }
    return withBar(playRead(held.record), held)
  }
  if (digest !== storedDigest(held)) return deny('This BAR changed since you last saw it.')
  const phase = playRead(held.record).phase
  if (when === 'before' && !['planted', 'tended', 'move_chosen'].includes(phase)) return deny('The before reading must precede practice.')
  if (when === 'after' && phase !== 'refined') return deny('Confirm the outcome first.')
  let payload: NativePayload
  if (when === 'before') {
    payload = { ...held.current.payload, before: reading }
  } else {
    const base: NativePayload = { ...held.current.payload, after: reading }
    const verdict = settlementEligibility(playerId, base)
    payload = {
      ...base,
      settlement: {
        eventId: held.current.id + ':settlement',
        eligible: verdict.eligible,
        status: verdict.eligible ? 'pending' : 'ineligible',
        coins: verdict.coins,
        reason: verdict.reason,
      },
    }
  }
  const saved = await tendNativeRound(db, playerId, game, held.current.payload.round, held.current.revision, payload)
  let now = await loadPlay(db, playerId, game)
  if (!saved) return withBar(refuse(now.record, 'This BAR changed since you last saw it.'), now)
  if (when === 'after' && now.current?.payload.settlement?.status === 'pending') {
    await reconcilePending(db, playerId, game, now)
    now = await loadPlay(db, playerId, game)
  }
  return withBar(playRead(now.record), now)
}

export const playBarId = nativeBarId
