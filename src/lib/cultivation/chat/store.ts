/**
 * Authenticated private play over the owner-scoped native CustomBar rows. PR #1456 reconciled this seam onto the
 * native BAR persistence in native-bar.ts: the native BARs are the sole durable history and the pure chat renderer is
 * reconstructed from them. Old BetweenPrivate histories remain read-only until an explicit migration; no legacy writes.
 */
import { createHash, randomUUID } from 'node:crypto'
import type { PrismaClient } from '@prisma/client'
import { assertCanCreatePrivateDraft } from '@/lib/vault-limits'
import { canonical, digestOf, newPlay, playRead, playSay, refuse, sessionOf, PLAY_VERSION, ASKS_NEXT, type PlayAnswer, type PlayRecord } from './play'
import { createNativeRound, readNativeGame, settleNativeRound, tendNativeRound, validReading, nativeBarId, COMMONS_SEED_ID, ownedCommonsSeedId, readOrdinarySource, ordinarySourceRevision, sourceCustodyOf, type NativePayload } from './native-bar'
import { settlementEligibility } from './settlement'
import { ordinarySourceId, isOrdinarySourceGame, HOMESTEAD_PLACEMENT_REFUSAL } from './source-game'
import { readOwnedSavedSoil, saveOwnedSoilIfCurrent, type OwnedPlotStore } from '@/lib/between/farm-store'
import { SLOTS, TILL_COST, settle, till, water, pick, credit, WATER_COST } from '@/lib/between/farm'
import { markCoins, withCoinIds } from '@/lib/economy/coin-marks'
import { sourceParcelState, parcelAct } from '@/lib/between/farm-world-store'
import { consumeScenePlacement, type ScenePlacementIntent } from '@/lib/homestead/scene-authority'

class SceneSoilChanged extends Error {}
type Db = Pick<PrismaClient, '$transaction' | 'customBar'> & Partial<Pick<PrismaClient, 'lensGoal' | 'instance' | 'betweenPrivate' | 'betweenGarden'>>

export interface PlayContext {
  /** Executor/actor provenance distinct from the authenticated owner. */
  by?: string
  /** Optional native LensGoal/campaign context bound on the first plant; must belong to the owner. */
  goalId?: string
  campaignId?: string
  sourceSeedId?: string
  /** Only the server scene receiver supplies this; no generic say handler accepts it. */
  scenePlacement?: ScenePlacementIntent
}

/** The native BARs are the sole durable history. Reconstruct the pure chat renderer from them. */
async function loadPlay(db: Db, playerId: string, game: string) {
  const ordinary = isOrdinarySourceGame(game)
  const source = ordinary ? await readOrdinarySource(db, playerId, game) : null
  const rounds = await readNativeGame(db, playerId, game)
  const current = rounds.at(-1)
  const soil = ordinary && source && db.betweenGarden && db.betweenPrivate
    ? await readOwnedSavedSoil(db as OwnedPlotStore, playerId) : null
  const parcel = soil && source && !current && db.betweenPrivate ? await sourceParcelState(db as OwnedPlotStore, soil.homeId, playerId, source.id) : null
  const quoteDay = new Date().toISOString().slice(0, 10)
  const quoteFarm = soil ? settle(soil.farm, quoteDay) : null
  const availableSlots = soil ? Object.entries(soil.farm.slots).filter(([k, slot]) => /^\d+$/.test(k) && Number(k) < SLOTS && slot.state === 'tilled' && !slot.plant).map(([k]) => Number(k)).sort((a, b) => a - b) : []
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
            return { record: legacy, current, rounds, source, ordinary, soil, parcel, availableSlots, quoteDay, quoteFarm, legacy: 'readable' as const }
          } catch { /* Preserve the row; a damaged history requires deliberate recovery. */ }
        }
      }
      return { record, current, rounds, source, ordinary, soil, parcel, availableSlots, quoteDay, quoteFarm, legacy: 'needs-recovery' as const }
    }
  }
  return { record, current, rounds, source, ordinary, soil, parcel, availableSlots, quoteDay, quoteFarm, legacy: undefined }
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
  if (held.ordinary) return createHash('sha256').update(canonical([base, held.source ? ordinarySourceRevision(held.source) : null, held.soil?.homeId, held.soil?.revision.toISOString(), held.parcel, held.availableSlots, held.quoteDay, held.quoteFarm?.mana])).digest('hex')
  if (!held.rounds.some(r => r.payload.before || r.payload.after || r.payload.settlement)) return base
  return createHash('sha256')
    .update(canonical([base, held.rounds.map(r => [r.payload.before ?? null, r.payload.after ?? null, r.payload.settlement ?? null])]))
    .digest('hex')
}
/** Observation is a Wake Up affordance, not a cultivation event or a ledger write.
 * Preserve existing numbered choices; append Inspect so existing clients never select a different act.
 */
function inspectOffer(n: number) {
  return { n, id: 'inspect', line: 'Inspect this BAR (Wake Up; 0 mana)', needs: 'none' as const }
}
function inspectContext(held: Held): string {
  const mana = held.quoteFarm ? 'Available soil mana: ' + held.quoteFarm.mana + '.' : 'No saved soil budget available.'
  const custody = held.parcel?.mode === 'sealed' ? 'In a sealed parcel.' : held.parcel?.mode === 'unavailable' ? 'Parcel custody needs recovery.' : 'In your custody.'
  return [custody, mana, 'Available tilled plots: ' + (held.availableSlots.map(i => i + 1).join(', ') || 'none') + '.'].join(' ')
}

/** Physical affordances come from the exact owner plot and existing farm reducer, not the chat phase alone. */
function physicalOffer(held: Held) {
  const plot = held.current?.payload.sourcePlot
  if (!held.ordinary || !held.source || !plot || held.soil?.homeId !== plot.homeId) return null
  const farm = settle(held.soil.farm, held.quoteDay)
  const cell = farm.slots[String(plot.slot)]
  if (cell?.plant?.barId !== held.source.id || cell.plant.plantedAt !== plot.plantedAt || cell.state !== 'planted') return null
  if (cell.plant.ripe) return playRead(held.record).phase === 'refined' ? { id: 'pick_fruit', line: 'Pick the ripe fruit from this BAR', needs: 'none' as const } : null
  if (cell.plant.lastTendedOn !== held.quoteDay && farm.mana >= WATER_COST) return { id: 'water_plot', line: 'Water this BAR (1 mana)', needs: 'none' as const }
  return null
}

function withBar(answer: PlayAnswer, held: Held): PlayAnswer {
  const digest = storedDigest(held)
  // Owner-only executor provenance (`by`) is persisted but never shown in an answer, so two clients show the same bytes.
  const payload = held.current ? (({ by: _by, ...rest }) => rest)(held.current.payload) : undefined
  const sourceBound = Boolean(held.current?.payload.sourceSeedId)
  const originalOffer = held.ordinary && held.source && !held.current
  if (originalOffer) {
    if (held.parcel?.mode === 'sealed') {
      const line = 'Open the parcel containing this BAR into your satchel (0 soil mana)'
      return { ...answer, barId: held.source!.id, digest, rounds: [], moves: [{ n: 1, id: 'open_parcel', line, needs: 'none' }, inspectOffer(2)],
        text: [answer.refused, 'Your BAR is still in a sealed parcel.', '1. ' + line, '2. ' + inspectOffer(2).line, 'State ' + digest.slice(0, 12) + '.'].filter(Boolean).join('\n') }
    }
    if (held.parcel?.mode === 'unavailable') return { ...answer, barId: held.source!.id, digest, moves: [], rounds: [], text: 'The parcel custody needs recovery before planting.' }
    const bare = held.quoteFarm && held.availableSlots.length === 0 &&
      Array.from({ length: SLOTS }, (_, i) => i).some(slot => !held.quoteFarm!.slots[String(slot)])
    if (bare && held.quoteFarm!.mana >= TILL_COST) {
      const line = 'Till an empty plot on your own soil (Open Up; ' + TILL_COST + ' mana; plot number 1–' + SLOTS + ')'
      return { ...answer, barId: held.source!.id, digest, rounds: [], moves: [{ n: 1, id: 'till', line, needs: 'text' }, inspectOffer(2)],
        text: [answer.refused, 'No saved tilled plot available. Available soil mana: ' + held.quoteFarm!.mana + '.', '1. ' + line, '2. ' + inspectOffer(2).line, 'Reply with 1: plot number, or 2 to Inspect.', 'State ' + digest.slice(0, 12) + '.'].filter(Boolean).join('\n') }
    }
    const moves = held.availableSlots.map((slot, i) => ({ n: i + 1, id: 'plant:' + slot, line: 'Plant this existing BAR in saved plot ' + (slot + 1) + ' (0 mana on tilled soil)', needs: 'none' as const }))
    const hasPlots = moves.length > 0
    moves.push(inspectOffer(moves.length + 1))
    return { ...answer, barId: held.source!.id, moves, digest, rounds: [],
      text: [answer.refused, 'Choose your own tilled plot for this existing BAR.', ...moves.map(m => m.n + '. ' + m.line),
        ...(hasPlots ? ['Reply with the number of your choice.'] : [bare ? 'Not enough mana to till (' + TILL_COST + ' mana required).' : 'No saved tilled plot available.']), 'State ' + digest.slice(0, 12) + '.'].filter(Boolean).join('\n') }
  }
  const physical = physicalOffer(held)
  const baseMoves = sourceBound ? answer.moves.filter(m => m.id !== 'new_bar') : answer.moves
  const moves = physical ? [...baseMoves, { ...physical, n: baseMoves.length + 1 }] : baseMoves
  let text = (sourceBound ? answer.text.replace(/^1\. Plant a new BAR in this game.*\n?/m, '') : answer.text).replace(/State [0-9a-f]{12}\.$/, 'State ' + digest.slice(0, 12) + '.')
  if (physical) text = text.replace(/Reply with a number/, `${moves.length}. ${physical.line}\nReply with a number`)
  return {
    ...answer, digest, moves, text,
    ...(held.current && payload ? { barId: held.current.id, recorded: payload } : {}),
    rounds: held.rounds.map(r => r.id),
  }
}

function sourceGuard(held: Held): PlayAnswer | null {
  if (!held.ordinary) return null
  const plot = held.current?.payload.sourcePlot
  if (held.source && !held.current && held.source.gardenId === null) return null
  if (held.source && plot && held.soil?.homeId === plot.homeId &&
      ((held.soil.farm.slots[String(plot.slot)]?.plant?.barId === held.source.id && held.soil.farm.slots[String(plot.slot)]?.plant?.plantedAt === plot.plantedAt) ||
        (playRead(held.record).phase === 'refined' && held.soil.farm.harvests.some(h => h.fromBarId === held.source!.id && (!h.sourcePlot || (h.sourcePlot.slot === plot.slot && h.sourcePlot.plantedAt === plot.plantedAt)))))) return null
  const why = 'That existing BAR is not available for planting in your inventory, or it is already planted.'
  return { ...withBar(refuse(held.record, why), held), moves: [], text: why }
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
  const denied = sourceGuard(held)
  if (denied) return denied
  if (round !== undefined && round !== held.current?.payload.round) {
    const current = held.rounds.find(r => r.payload.round === round)
    if (!current) return withBar(refuse(held.record, 'Requested native BAR round not found.'), held)
    const rounds = held.rounds.slice(0, round)
    const record = { ...newPlay(game), completed: rounds.slice(0, -1).map(r => r.payload.events), events: current.payload.events, by: current.payload.by ?? [] }
    const historical = withBar(playRead(record, text), { ...held, record, current, rounds, legacy: undefined })
    return { ...historical, moves: [], text: 'Completed private BAR round ' + round + '. Read the current round to continue.' }
  }
  return withBar(playRead(held.record, text), held)
}

export async function playSayStored(db: Db, playerId: string, game: string, say: string, digest: string, ctx: PlayContext = {}): Promise<PlayAnswer> {
  let held = await loadPlay(db, playerId, game)
  const legacy = legacyGuard(held)
  if (legacy) return legacy
  const denied = sourceGuard(held)
  if (denied) return denied
  const sourceMode = COMMONS_SEED_ID.test(game) || held.ordinary
  if (COMMONS_SEED_ID.test(game) && ownedCommonsSeedId(playerId) !== game) return withBar(refuse(held.record, 'That seed is not in your inventory.'), held)
  if (ctx.sourceSeedId !== undefined && (!sourceMode || ctx.sourceSeedId !== (ordinarySourceId(game) ?? game))) return withBar(refuse(held.record, 'Source seed does not match this BAR.'), held)
  // A plain "what's next?" is a read, not a pick: it answers the list again whatever digest came with it.
  if (!ASKS_NEXT.test(say.trim()) && digest !== storedDigest(held)) {
    return withBar(refuse(held.record, 'This BAR changed since you last saw it. Here is where it stands now.'), held)
  }
  // Honor only the exact current owner-scoped offer, including its existing digest fence.
  // No new BAR, event, resource spend, or mutation occurs on observation.
  if (held.ordinary && held.source && !held.current && held.parcel?.mode !== 'unavailable') {
    const offered = withBar(playRead(held.record), held)
    const inspect = offered.moves.find(m => m.id === 'inspect')
    if (inspect && (say.trim().toLowerCase() === inspect.id || say.trim() === String(inspect.n))) {
      const observation = inspectContext(held)
      return { ...offered, observation, text: observation + '\n' + offered.text }
    }
  }
  const physical = physicalOffer(held)
  const physicalNumber = withBar(playRead(held.record), held).moves.find(m => m.id === physical?.id)?.n
  const requested = say.trim()
  if (held.ordinary && held.current && (requested === 'water_plot' || requested === 'pick_fruit' || (physicalNumber !== undefined && requested === String(physicalNumber)))) {
    if (!physical || (requested !== physical.id && requested !== String(physicalNumber)) || !held.soil || !held.source || !held.current.payload.sourcePlot)
      return withBar(refuse(held.record, 'That physical act is not offered on this plot.'), held)
    const observed = held.soil, plot = held.current.payload.sourcePlot, sourceRevision = ordinarySourceRevision(held.source)
    const sourceId = held.source.id, roundRevision = held.current.revision
    const act = physical.id, harvestId = randomUUID(), today = held.quoteDay
    let why = 'Your soil changed. Read it again.'
    let saved = false
    try {
      saved = await db.$transaction(async tx => {
        const source = await readOrdinarySource(tx, playerId, game)
        const current = await readOwnedSavedSoil(tx, playerId)
        if (!source || ordinarySourceRevision(source) !== sourceRevision || source.inputs !== roundRevision ||
            !current || current.homeId !== observed.homeId || +current.revision !== +observed.revision) return false
        const base = settle(current.farm, today)
        const plant = base.slots[String(plot.slot)]?.plant
        if (!plant || plant.barId !== sourceId || plant.plantedAt !== plot.plantedAt) return false
        const result = act === 'water_plot' ? water(base, plot.slot, 'mana', today) : pick(base, plot.slot, today, harvestId)
        if (!result.ok) { why = result.why ?? why; return false }
        if (!await saveOwnedSoilIfCurrent(tx, playerId, current, credit(result.farm, result.mint, today))) return false
        if (result.mint) {
          // Same farm coin and mark semantics, committed atomically with the persisted pick.
          const coins = withCoinIds([{ ownerId: playerId, originSource: 'farm', originId: `farm-${plot.slot}-${today}`, originTitle: 'Farm harvest' }])
          await tx.vibulon.createMany({ data: coins })
          await markCoins(tx, coins, 'minted', { playerId, place: 'farm' })
        }
        return true
      }, { isolationLevel: 'Serializable' })
    } catch (error) { if ((error as { code?: string }).code !== 'P2034') throw error }
    held = await loadPlay(db, playerId, game)
    return withBar(saved ? playRead(held.record) : refuse(held.record, why), held)
  }
  let sourcePlot = held.current?.payload.sourcePlot
  if (held.ordinary && !held.current && !ASKS_NEXT.test(say.trim())) {
    if (held.parcel?.mode === 'sealed' && held.soil) {
      if (!['1', 'open_parcel'].includes(say.trim())) return withBar(refuse(held.record, 'Open this parcel first.'), held)
      const parcelId = held.parcel.parcelId
      const homeId = held.soil.homeId
      const sourceId = held.source!.id
      let opened = false
      try {
        opened = await db.$transaction(async tx => {
          const current = await sourceParcelState(tx, homeId, playerId, sourceId)
          if (current.mode !== 'sealed' || current.parcelId !== parcelId) return false
          const result = await parcelAct(fn => fn(tx), homeId, playerId, parcelId, 'take', new Date().toISOString())
          return result.ok && result.state === 'opened'
        }, { isolationLevel: 'Serializable' })
      } catch (error) {
        if ((error as { code?: string }).code !== 'P2034') throw error
      }
      held = await loadPlay(db, playerId, game)
      return withBar(opened ? playRead(held.record) : refuse(held.record, 'The parcel changed. Read it again.'), held)
    }
    if (held.parcel?.mode === 'unavailable') return withBar(refuse(held.record, 'Recover your parcel custody first.'), held)
    // The account scene's numeric offer is a Between slot, not a witnessed Homestead bed.
    // Guard before parsing *any* spelling (including numeric replies) or opening a write transaction.
    if (ctx.by === 'homestead-account' || (ctx.by === 'homestead-scene' && !ctx.scenePlacement))
      return withBar(refuse(held.record, HOMESTEAD_PLACEMENT_REFUSAL), held)
    // Same owner-scoped soil action and CAS as the existing farm receiver. No auto-till or auto-plant.
    const tillPick = /^(?:till|1):\s*([1-9][0-9]*)$/.exec(say.trim())
    if (tillPick && held.availableSlots.length === 0 && held.soil && held.source) {
      if (!withBar(playRead(held.record), held).moves.some(m => m.id === 'till')) return withBar(refuse(held.record, 'Till is not offered in this context.'), held)
      const slot = Number(tillPick[1]) - 1
      if (ctx.scenePlacement && (ctx.scenePlacement.act !== 'till' || ctx.scenePlacement.slot !== slot || ctx.scenePlacement.digest !== digest)) return withBar(refuse(held.record, HOMESTEAD_PLACEMENT_REFUSAL), held)
      if (!Number.isSafeInteger(slot) || slot < 0 || slot >= SLOTS || held.soil.farm.slots[String(slot)])
        return withBar(refuse(held.record, 'Choose an empty plot on your own soil.'), held)
      if ((ctx.campaignId !== undefined && ctx.campaignId !== held.source.campaignRef) ||
          (ctx.goalId !== undefined && ctx.goalId !== held.source.lensGoalId))
        return withBar(refuse(held.record, 'Campaign and goal attachment are separate from tilling your soil.'), held)
      const observed = held.soil
      const sourceRevision = ordinarySourceRevision(held.source)
      const now = new Date().toISOString()
      if (now.slice(0, 10) !== held.quoteDay) return withBar(refuse(held.record, 'Your energy budget changed. Read it again.'), held)
      let reason: string | undefined
      let saved = false
      try {
        saved = await db.$transaction(async tx => {
          const source = await readOrdinarySource(tx, playerId, game)
          const current = await readOwnedSavedSoil(tx, playerId)
          if (!source || source.gardenId !== null || ordinarySourceRevision(source) !== sourceRevision ||
              !current || current.homeId !== observed.homeId ||
              +current.revision !== +observed.revision) return false
          const parcel = await sourceParcelState(tx, current.homeId, playerId, source.id)
          if (canonical(parcel) !== canonical(held.parcel)) return false
          if (new Date().toISOString().slice(0, 10) !== held.quoteDay) return false
          const projected = settle(current.farm, held.quoteDay)
          if (projected.mana !== held.quoteFarm?.mana) return false
          const result = till(projected, slot, now)
          if (!result.ok) { reason = result.why; return false }
          if (ctx.scenePlacement && !await consumeScenePlacement(tx, playerId, ctx.scenePlacement, {
            home: current.homeId, barId: source.id, sourceRevision, soilRevision: current.revision.toISOString(), slot, act:'till',
          })) return false
          const changed = await saveOwnedSoilIfCurrent(tx, playerId, current, result.farm)
          if (!changed && ctx.scenePlacement) throw new SceneSoilChanged()
          return changed
        }, { isolationLevel: 'Serializable' })
      } catch (error) {
        if (!(error instanceof SceneSoilChanged) && (error as { code?: string }).code !== 'P2034') throw error
      }
      held = await loadPlay(db, playerId, game)
      return withBar(saved ? playRead(held.record) : refuse(held.record, reason ?? 'Your soil changed. Read it again.'), held)
    }
    const pick = /^(?:plant:([0-9]+)|([1-9][0-9]*))$/.exec(say.trim())
    const slot = pick?.[1] !== undefined ? Number(pick[1]) : pick?.[2] ? held.availableSlots[Number(pick[2]) - 1] : undefined
    if (slot === undefined || !held.soil || !held.availableSlots.includes(slot)) return withBar(refuse(held.record, 'Choose a tilled plot from the offered list; no automatic planting.'), held)
    if (ctx.scenePlacement && (ctx.scenePlacement.act !== 'plant' || ctx.scenePlacement.slot !== slot || ctx.scenePlacement.digest !== digest)) return withBar(refuse(held.record, HOMESTEAD_PLACEMENT_REFUSAL), held)
    sourcePlot = { homeId: held.soil.homeId, slot, plantedAt: new Date().toISOString() }
    say = 'plant'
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
  const goalId = held.ordinary ? held.source?.lensGoalId ?? undefined : ctx.goalId ?? currentPayload?.goalId
  let campaignId = held.ordinary ? held.source?.campaignRef ?? undefined : ctx.campaignId ?? currentPayload?.campaignId
  if (held.ordinary) {
    if ((ctx.campaignId !== undefined && ctx.campaignId !== campaignId) || (ctx.goalId !== undefined && ctx.goalId !== goalId))
      return withBar(refuse(held.record, 'Campaign and goal attachment are separate from planting an existing BAR.'), held)
  } else if (sourceMode) {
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
    ...(sourceMode ? { sourceSeedId: ordinarySourceId(game) ?? game } : {}),
    ...(sourcePlot ? { sourcePlot } : {}),
    ...(held.ordinary && held.source ? { sourceCustody: currentPayload?.sourceCustody ?? sourceCustodyOf(held.source) } : {}),
  }
  const saved = isNewRound
    ? await createNativeRound(db, playerId, payload, held.ordinary && held.source ? ordinarySourceRevision(held.source) : held.current?.revision, held.soil?.revision.toISOString(),
      ctx.scenePlacement && held.source && held.soil && sourcePlot ? tx => consumeScenePlacement(tx, playerId, ctx.scenePlacement!, {
        home: held.soil!.homeId, barId: held.source!.id, sourceRevision: ordinarySourceRevision(held.source!), soilRevision: held.soil!.revision.toISOString(), slot: sourcePlot!.slot, act:'plant',
      }) : undefined)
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
  const denied = sourceGuard(held)
  if (denied) return denied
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
