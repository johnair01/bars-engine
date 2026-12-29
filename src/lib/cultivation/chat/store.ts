/**
 * Authenticated private play over the owner-scoped native CustomBar rows. PR #1456 reconciled this seam onto the
 * native BAR persistence in native-bar.ts: the native BARs are the sole durable history and the pure chat renderer is
 * reconstructed from them. Old BetweenPrivate histories remain read-only until an explicit migration; no legacy writes.
 */
import { createHash } from 'node:crypto'
import type { PrismaClient } from '@prisma/client'
import { assertCanCreatePrivateDraft } from '@/lib/vault-limits'
import { canonical, digestOf, newPlay, playRead, playSay, refuse, sessionOf, PLAY_VERSION, ASKS_NEXT, type PlayAnswer, type PlayRecord } from './play'
import { createNativeRound, readNativeGame, settleNativeRound, tendNativeRound, validReading, nativeBarId, COMMONS_SEED_ID, ownedCommonsSeedId, type NativePayload } from './native-bar'
import { settlementEligibility } from './settlement'

type Db = Pick<PrismaClient, '$transaction' | 'customBar'> & Partial<Pick<PrismaClient, 'lensGoal' | 'instance' | 'betweenPrivate'>>

export interface PlayContext {
  /** Executor/actor provenance distinct from the authenticated owner. */
  by?: string
  /** Optional native LensGoal/campaign context bound on the first plant; must belong to the owner. */
  goalId?: string
  campaignId?: string
  sourceSeedId?: string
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
  // Previous deployed play used owner-private BetweenPrivate rows named play-<game>.
  // Read them only if native history does not yet exist. Never create a blank native BAR
  // over an existing legacy history or automatically mint while reading.
  if (!current && !COMMONS_SEED_ID.test(game) && db.betweenPrivate) {
    const legacyRows = await db.betweenPrivate.findMany({
      where: { playerId, key: 'play-' + game }, select: { data: true }, take: 2,
    })
    if (legacyRows.length) {
      if (legacyRows.length === 1) {
        const old = legacyRows[0].data as unknown as Partial<PlayRecord> | null
        if (old?.v === PLAY_VERSION && old.game === game && Array.isArray(old.events)) {
          const legacy = { ...newPlay(game), events: old.events, by: Array.isArray(old.by) ? old.by : [] }
          try {
            sessionOf(legacy)
            return { record: legacy, current, rounds, legacy: 'readable' as const }
          } catch { /* Preserve the row; a damaged history requires deliberate recovery. */ }
        }
      }
      return { record, current, rounds, legacy: 'needs-recovery' as const }
    }
  }
  return { record, current, rounds, legacy: undefined }
}
type Held = Awaited<ReturnType<typeof loadPlay>>
function legacyGuard(held: Held): PlayAnswer | null {
  if (!held.legacy) return null
  const why = held.legacy === 'readable'
    ? 'Your existing private history is retained. Native migration is required before continuing, so nothing new is planted or changed.'
    : 'An existing private history needs recovery before native cultivation. Nothing was deleted, rewritten or planted.'
  const read = playRead(held.record)
  const context = held.legacy === 'readable'
    ? read.text.split('\n').filter(line => !/^(What.s next:|\d+\. |Reply with a number|State )/.test(line)).join('\n')
      + '\n' + held.record.events.length + ' confirmed actions preserved.'
    : 'Private legacy BAR retained.'
  return { ...read, refused: why, moves: [], rounds: [], text: context + '\n' + why }
}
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
    ...(held.current?.payload.sourceSeedId ? { moves: answer.moves.filter(m => m.id !== 'new_bar') } : {}),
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
  const legacy = legacyGuard(held)
  if (legacy) return legacy
  if (round !== undefined && round !== held.current?.payload.round) {
    const current = held.rounds.find(r => r.payload.round === round)
    if (!current) return withBar(refuse(held.record, 'Requested native BAR round not found.'), held)
    const rounds = held.rounds.slice(0, round)
    const record = { ...newPlay(game), completed: rounds.slice(0, -1).map(r => r.payload.events), events: current.payload.events, by: current.payload.by ?? [] }
    const historical = withBar(playRead(record, text), { record, current, rounds, legacy: undefined })
    return { ...historical, moves: [], text: 'Completed private BAR round ' + round + '. Read the current round to continue.' }
  }
  return withBar(playRead(held.record, text), held)
}

export async function playSayStored(db: Db, playerId: string, game: string, say: string, digest: string, ctx: PlayContext = {}): Promise<PlayAnswer> {
  let held = await loadPlay(db, playerId, game)
  const legacy = legacyGuard(held)
  if (legacy) return legacy
  const sourceMode = COMMONS_SEED_ID.test(game)
  if (sourceMode && ownedCommonsSeedId(playerId) !== game) return withBar(refuse(held.record, 'That seed is not in your inventory.'), held)
  if (ctx.sourceSeedId !== undefined && (!sourceMode || ctx.sourceSeedId !== game)) return withBar(refuse(held.record, 'Source seed does not match this BAR.'), held)
  // A plain "what's next?" is a read, not a pick: it answers the list again whatever digest came with it.
  if (!ASKS_NEXT.test(say.trim()) && digest !== storedDigest(held)) {
    return withBar(refuse(held.record, 'This BAR changed since you last saw it. Here is where it stands now.'), held)
  }
  const { answer, next } = playSay(held.record, say, digestOf(held.record), ctx.by ?? '')
  if (!next) return withBar(answer, held)
  const round = next.completed.length + 1
  const isNewRound = !held.current || held.current.payload.round !== round
  if (sourceMode && round !== 1) return withBar(refuse(held.record, 'This seed has been planted; choose another seed for a new round.'), held)
  if (isNewRound && !sourceMode) {
    const cap = await assertCanCreatePrivateDraft(playerId)
    if (!cap.ok) return withBar(refuse(held.record, cap.error), held)
  }
  const currentPayload = held.current?.payload
  const goalId = ctx.goalId ?? currentPayload?.goalId
  let campaignId = ctx.campaignId ?? currentPayload?.campaignId
  if (sourceMode) {
    if (currentPayload) {
      if ((ctx.campaignId !== undefined && ctx.campaignId !== currentPayload.campaignId) || (ctx.goalId !== undefined && ctx.goalId !== currentPayload.goalId))
        return withBar(refuse(held.record, 'This seed is already bound to its plot.'), held)
    } else {
      if (!campaignId || !ID.test(campaignId) || !db.instance) return withBar(refuse(held.record, 'Choose an existing campaign plot.'), held)
      const campaign = await db.instance.findFirst({ where: { OR: [{ campaignRef: campaignId }, { slug: campaignId }] }, select: { campaignRef: true, slug: true } })
      if (!campaign) return withBar(refuse(held.record, 'That campaign plot could not be found.'), held)
      campaignId = campaign.campaignRef ?? campaign.slug
    }
  }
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
    ...(sourceMode ? { sourceSeedId: game } : {}),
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
  const legacy = legacyGuard(held)
  if (legacy) return legacy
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
