/**
 * Native cultivation BAR persistence. This is deliberately a narrow seam over CustomBar and its existing birth-coin
 * transaction, not another BAR database. The private payload is encrypted even if a generic BAR share projects inputs.
 *
 * Identity: `nativeBarId(playerId, game, round)` is derived from the authenticated owner, the encounter name and the
 * round, so an owner-private BAR keeps a stable id across environments. Revision is the exact encrypted `inputs` string
 * on the row. Every tend is a conditional update on that revision, and every new round's unique insert is guarded by the
 * previous round's unchanged revision.
 */
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto'
import type { Prisma, PrismaClient } from '@prisma/client'
import { mintBarVibulon } from '@/lib/economy/bar-mint'
import { COMMONS_SEED_ID, COMMONS_SEED_QUEST, ownedCommonsSeedId } from '@/lib/live/commons-first-adventure-seed'
export { COMMONS_SEED_ID, COMMONS_SEED_QUEST, ownedCommonsSeedId } from '@/lib/live/commons-first-adventure-seed'
import { replay, type CultivationEvent } from '../contract'
import { ordinarySourceId, isOrdinarySourceGame } from './source-game'
import { readOwnedSavedSoil, saveOwnedSoilIfCurrent } from '@/lib/between/farm-store'
import { plant, settle } from '@/lib/between/farm'
import { sourceParcelState, plantSeedAct } from '@/lib/between/farm-world-store'

const FORMAT = 'private-cultivation-v1'
// Existing BAR writers use both attachment arrays and structured JSON records.
// Preserve record readers' original field names and keep cultivation in one reserved encrypted envelope.
const RECORD_ENVELOPE = '__barsPrivateCultivationV1'
const TITLE = 'Private cultivation BAR'
const DESCRIPTION = 'Owner-private cultivation record.'
export const BIRTH_MINT_SOURCE = 'bar_mint'
/** A second, distinct native mint for one eligible cultivation settlement; never a second birth coin. */
export const CULTIVATION_SETTLEMENT_SOURCE = 'cultivation_settlement'

type Db = Pick<PrismaClient, '$transaction' | 'customBar'>
export type Reading = { satisfied: Record<string, number>; dissatisfied: Record<string, number> }
export type SettlementState = {
  eventId: string
  eligible: boolean
  status: 'pending' | 'settled' | 'ineligible'
  coins: number
  reason: string
  coinId?: string
}
export type NativePayload = {
  version: 1
  game: string
  round: number
  events: CultivationEvent[]
  /** Executor/actor provenance for each event, kept owner-only and never in the digest. */
  by?: string[]
  before?: Reading
  after?: Reading
  settlement?: SettlementState
  /** Optional native LensGoal/campaign context bound when the BAR is planted. */
  goalId?: string
  campaignId?: string
  /** The carried native row is itself the planted BAR. Bound once, never replaced. */
  sourceSeedId?: string
  /** Immutable owner-source metadata; campaign attachment is a separate action. */
  sourceCustody?: SourceCustody
  /** Exact owner-chosen soil in the existing saved home. Not a campaign attachment. */
  sourcePlot?: { homeId: string; slot: number; plantedAt: string }
}
type SourceCustody = { type: string; visibility: string; rootId: string | null; questSource: string | null; campaignRef: string | null; lensGoalId: string | null; claimedById: string | null }
type Row = { id: string; creatorId: string; type: string; visibility: string; inputs: string; rootId: string | null; status: string; questSource: string | null; gardenId: string | null; campaignRef: string | null; lensGoalId: string | null; archivedAt: Date | null; claimedById: string | null; isSystem: boolean; mergedIntoId: string | null }

export const nativeBarStorageConfigured = () => /^[a-fA-F0-9]{64}$/.test(process.env.MCP_PRIVATE_BAR_KEY ?? '')
function secret(): Buffer {
  const key = process.env.MCP_PRIVATE_BAR_KEY
  if (!key || !/^[a-fA-F0-9]{64}$/.test(key)) throw new Error('Private BAR storage key not configured.')
  return Buffer.from(key, 'hex')
}
export function nativeBarId(playerId: string, game: string, round: number): string {
  if (round === 1 && ordinarySourceId(game)) return ordinarySourceId(game)!
  if (round === 1 && COMMONS_SEED_ID.test(game)) return game
  return 'cult-' + createHash('sha256').update(JSON.stringify([playerId, game, round])).digest('hex')
}
function aad(playerId: string, id: string): Buffer {
  return Buffer.from(JSON.stringify([FORMAT, playerId, id]))
}
export function encodeNativePayload(playerId: string, id: string, payload: NativePayload): string {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', secret(), iv)
  cipher.setAAD(aad(playerId, id))
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(payload), 'utf8'), cipher.final()])
  return JSON.stringify([{ kind: FORMAT, iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'), ciphertext: ciphertext.toString('base64') }])
}
export function decodeNativePayload(playerId: string, id: string, inputs: string): NativePayload {
  try {
    const original = parseSourceInputs(inputs)
    if (!original) throw new Error()
    const native = sourceEnvelopes(original)
    if (native.length !== 1) throw new Error()
    const box = native[0] as { iv: string; tag: string; ciphertext: string }
    const decipher = createDecipheriv('aes-256-gcm', secret(), Buffer.from(box.iv, 'base64'))
    decipher.setAAD(aad(playerId, id))
    decipher.setAuthTag(Buffer.from(box.tag, 'base64'))
    const payload = JSON.parse(Buffer.concat([decipher.update(Buffer.from(box.ciphertext, 'base64')), decipher.final()]).toString('utf8')) as NativePayload
    if (payload.version !== 1 || !Array.isArray(payload.events) || !Number.isSafeInteger(payload.round) || payload.round < 1
      || typeof payload.game !== 'string' || nativeBarId(playerId, payload.game, payload.round) !== id) throw new Error()
    return payload
  } catch {
    throw new Error('Private BAR payload unavailable or failed integrity validation.')
  }
}

const ELEMENT_KEYS = ['wood', 'fire', 'earth', 'metal', 'water'] as const
export function validReading(input: unknown): Reading | null {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null
  const r = input as Record<string, unknown>
  if (Object.keys(r).length !== 2) return null
  const out: Reading = { satisfied: {}, dissatisfied: {} }
  for (const kind of ['satisfied', 'dissatisfied'] as const) {
    const raw = r[kind]
    if (!raw || typeof raw !== 'object' || Array.isArray(raw) || Object.keys(raw).length !== 5) return null
    for (const key of ELEMENT_KEYS) {
      const n = (raw as Record<string, unknown>)[key]
      if (typeof n !== 'number' || !Number.isInteger(n) || n < 0 || n > 5) return null
      out[kind][key] = n
    }
  }
  return out
}

const select = { id: true, creatorId: true, type: true, visibility: true, inputs: true, rootId: true, status: true, questSource: true, gardenId: true, campaignRef: true, lensGoalId: true, archivedAt: true, claimedById: true, isSystem: true, mergedIntoId: true } as const
type SourceInputs = unknown[] | Record<string, unknown>
const isEnvelope = (value: unknown) => (value as { kind?: string } | null)?.kind === FORMAT

/** Only real JSON containers are legitimate source inputs; malformed or reserved-key collisions fail closed. */
function parseSourceInputs(raw: string): SourceInputs | null {
  try {
    const parsed: unknown = JSON.parse(raw)
    if (Array.isArray(parsed)) return parsed
    if (!parsed || typeof parsed !== 'object' || Object.keys(parsed).length === 0) return null
    const record = parsed as Record<string, unknown>
    if (Object.hasOwn(record, RECORD_ENVELOPE) && !isEnvelope(record[RECORD_ENVELOPE])) return null
    return record
  } catch { return null }
}

function sourceEnvelopes(input: SourceInputs): unknown[] {
  return Array.isArray(input)
    ? input.filter(isEnvelope)
    : Object.hasOwn(input, RECORD_ENVELOPE) ? [input[RECORD_ENVELOPE]] : []
}

function hasSourceEnvelope(raw: string): boolean {
  const input = parseSourceInputs(raw)
  return !!input && sourceEnvelopes(input).length > 0
}

function writeEnvelope(playerId: string, id: string, payload: NativePayload, previous: string): string {
  const old = parseSourceInputs(previous)
  if (!old) throw new Error('Original BAR inputs need recovery.')
  const [envelope] = JSON.parse(encodeNativePayload(playerId, id, payload))
  return JSON.stringify(Array.isArray(old)
    ? [...old.filter(x => !isEnvelope(x)), envelope]
    : { ...old, [RECORD_ENVELOPE]: envelope })
}
export const sourceCustodyOf = (row: Row): SourceCustody => ({
  type: row.type, visibility: row.visibility, rootId: row.rootId, questSource: row.questSource,
  campaignRef: row.campaignRef, lensGoalId: row.lensGoalId, claimedById: row.claimedById,
})
const equalCustody = (a: SourceCustody | undefined, b: SourceCustody) => Boolean(a && Object.keys(b).every(k => a[k as keyof SourceCustody] === b[k as keyof SourceCustody]))
export function ordinarySourceRevision(row: Row) {
  return createHash('sha256').update(JSON.stringify([row.id, row.creatorId, sourceCustodyOf(row), row.status, row.archivedAt, row.gardenId, row.inputs, row.isSystem, row.mergedIntoId])).digest('hex')
}
export async function readOrdinarySource(db: Pick<Db, 'customBar'>, playerId: string, game: string): Promise<Row | null> {
  const id = ordinarySourceId(game)
  if (!id) return null
  const row = await db.customBar.findUnique({ where: { id }, select })
  if (!row || row.creatorId !== playerId || !['private', 'campaign'].includes(row.visibility)
      || row.status !== 'active' || row.archivedAt !== null || row.isSystem || row.mergedIntoId !== null || row.claimedById !== null
      || (row.gardenId !== null && row.gardenId !== 'personal:' + playerId) || !parseSourceInputs(row.inputs)) return null
  return row
}
function ordinaryFence(payload: NativePayload, playerId: string) {
  return { ...payload.sourceCustody!, archivedAt: null, status: 'active', gardenId: 'personal:' + playerId, isSystem: false, mergedIntoId: null }
}
function unwrap(row: Row, playerId: string, game: string): NativePayload {
  if (ordinarySourceId(game)) {
    if (row.creatorId !== playerId || row.gardenId !== 'personal:' + playerId) throw new Error('Private BAR access refused.')
    const payload = decodeNativePayload(playerId, row.id, row.inputs)
    if (payload.game !== game || !equalCustody(payload.sourceCustody, sourceCustodyOf(row))) throw new Error('Original BAR custody changed.')
    validate(payload)
    return payload
  }
  if (row.creatorId !== playerId || row.type !== 'bar' || row.visibility !== 'private'
      || row.rootId !== nativeBarId(playerId, game, 1)) throw new Error('Private BAR access refused.')
  const payload = decodeNativePayload(playerId, row.id, row.inputs)
  if (payload.game !== game) throw new Error('Private BAR encounter mismatch.')
  if (COMMONS_SEED_ID.test(game) && (payload.sourceSeedId !== row.id || row.archivedAt !== null || row.status !== 'active' || row.questSource !== COMMONS_SEED_QUEST || row.gardenId !== 'personal:' + playerId || row.campaignRef !== payload.campaignId || (row.lensGoalId ?? undefined) !== payload.goalId))
    throw new Error('Native seed plot integrity failed.')
  validate(payload)
  return payload
}
export async function readNativeRound(db: Pick<Db, 'customBar'>, playerId: string, game: string, round: number) {
  if (isOrdinarySourceGame(game)) {
    if (round !== 1) return null
    const row = await readOrdinarySource(db, playerId, game)
    if (!row || !hasSourceEnvelope(row.inputs)) return null
    return { id: row.id, revision: row.inputs, payload: unwrap(row, playerId, game) }
  }
  if (COMMONS_SEED_ID.test(game) && (round !== 1 || ownedCommonsSeedId(playerId) !== game)) return null
  const id = nativeBarId(playerId, game, round)
  const row = await db.customBar.findUnique({ where: { id }, select })
  if (!row) return null
  if (COMMONS_SEED_ID.test(game) && row.creatorId === playerId && row.type === 'bar_seed' && row.status === 'seed') return null
  return { id, revision: row.inputs, payload: unwrap(row, playerId, game) }
}
export async function readNativeGame(db: Db, playerId: string, game: string) {
  if (COMMONS_SEED_ID.test(game) || isOrdinarySourceGame(game)) {
    const round = await readNativeRound(db, playerId, game, 1)
    return round ? [round] : []
  }
  const rootId = nativeBarId(playerId, game, 1)
  const rows = await db.customBar.findMany({ where: { creatorId: playerId, rootId, id: { startsWith: 'cult-' } }, select })
  const rounds = rows.map(row => ({ id: row.id, revision: row.inputs, payload: unwrap(row, playerId, game) }))
    .sort((a, b) => a.payload.round - b.payload.round)
  for (const [i, round] of rounds.entries()) {
    if (round.payload.round !== i + 1) throw new Error('Private BAR round history incomplete.')
    if (i < rounds.length - 1) {
      const logicalId = i === 0 ? game : game + ':' + (i + 1)
      const step = replay(logicalId, round.payload.events)
      if (!step.ok || step.session.derived.phase !== 'refined') throw new Error('Private BAR round history incomplete.')
    }
  }
  return rounds
}
function validate(payload: NativePayload): void {
  const logicalId = payload.round === 1 ? ordinarySourceId(payload.game) ?? payload.game : payload.game + ':' + payload.round
  if (!payload.events.length || payload.events[0].type !== 'plant' || !replay(logicalId, payload.events).ok)
    throw new Error('Refusing invalid cultivation event history.')
  if (payload.by !== undefined && (!Array.isArray(payload.by) || payload.by.length > payload.events.length))
    throw new Error('Invalid cultivation provenance.')
  if (payload.before !== undefined && !validReading(payload.before)) throw new Error('Invalid before reading.')
  if (payload.after !== undefined && !validReading(payload.after)) throw new Error('Invalid after reading.')
  if (payload.goalId !== undefined && !/^[A-Za-z0-9][A-Za-z0-9:_-]{0,79}$/.test(payload.goalId)) throw new Error('Invalid goal id.')
  if (COMMONS_SEED_ID.test(payload.game) && (payload.round !== 1 || payload.sourceSeedId !== payload.game || !payload.campaignId)) throw new Error('A carried seed must be planted once in an existing campaign plot.')
  if (isOrdinarySourceGame(payload.game) && (!ordinarySourceId(payload.game) || payload.round !== 1 || payload.sourceSeedId !== ordinarySourceId(payload.game) || !payload.sourceCustody || !payload.sourcePlot || !Number.isInteger(payload.sourcePlot.slot) || !payload.sourcePlot.homeId || !Number.isFinite(Date.parse(payload.sourcePlot.plantedAt)))) throw new Error('Invalid original BAR identity or saved plot.')
  if (payload.sourceSeedId !== undefined && payload.sourceSeedId !== (ordinarySourceId(payload.game) ?? payload.game)) throw new Error('Invalid source seed identity.')
  if (payload.campaignId !== undefined && !/^[A-Za-z0-9][A-Za-z0-9:_-]{0,79}$/.test(payload.campaignId)) throw new Error('Invalid campaign id.')
}
/** Unique native BAR insert and existing birth mint participate in one transaction. */
export async function createNativeRound(db: Db, playerId: string, payload: NativePayload, expectedPreviousRevision?: string, expectedSoilRevision?: string, sceneCommit?: (tx: Prisma.TransactionClient) => Promise<boolean>): Promise<boolean> {
  validate(payload)
  const id = nativeBarId(playerId, payload.game, payload.round)
  const rootId = nativeBarId(playerId, payload.game, 1)
  const inputs = encodeNativePayload(playerId, id, payload)
  try { return await db.$transaction(async tx => {
    if (isOrdinarySourceGame(payload.game)) {
      const source = await readOrdinarySource(tx, playerId, payload.game)
      if (!source || source.gardenId !== null || hasSourceEnvelope(source.inputs) || ordinarySourceRevision(source) !== expectedPreviousRevision || !equalCustody(payload.sourceCustody, sourceCustodyOf(source))) return false
      if (payload.campaignId !== (source.campaignRef ?? undefined) || payload.goalId !== (source.lensGoalId ?? undefined)) return false
      const plot = payload.sourcePlot!
      const soil = await readOwnedSavedSoil(tx, playerId)
      if (!soil || soil.homeId !== plot.homeId || soil.revision.toISOString() !== expectedSoilRevision) return false
      const parcel = await sourceParcelState(tx, soil.homeId, playerId, id)
      if (parcel.mode !== 'direct' && parcel.mode !== 'carried') return false
      const today = plot.plantedAt.slice(0, 10)
      // The existing farm reducer refuses absent/occupied/foreign soil and never tills on your behalf.
      if (soil.farm.harvests.some(h => h.fromBarId === id)) return false
      const placement = plant(settle(soil.farm, today), plot.slot, id, 'Cultivate this BAR', plot.plantedAt, today)
      if (!placement.ok) return false
      if (sceneCommit && !await sceneCommit(tx)) return false
      const planted = await tx.customBar.updateMany({
        where: { id, creatorId: playerId, ...sourceCustodyOf(source), archivedAt: null, status: 'active', gardenId: null, isSystem: false, mergedIntoId: null, inputs: source.inputs },
        data: { inputs: writeEnvelope(playerId, id, payload, source.inputs), gardenId: 'personal:' + playerId },
      })
      // A lost soil CAS rolls back the original BAR write as well.
      if (planted.count !== 1) { if (sceneCommit) throw new SoilChanged(); return false }
      if (!await saveOwnedSoilIfCurrent(tx, playerId, soil, placement.farm)) throw new SoilChanged()
      if (parcel.mode === 'carried') {
        const consumed = await plantSeedAct(fn => fn(tx), soil.homeId, playerId, parcel.seedId,
          async (_tx, seed) => ({ ok: seed.captureId === id && seed.parcelId === parcel.parcelId }))
        if (!consumed.ok) throw new SoilChanged()
      }
      // Existing BAR: no birth or draft.
      return true
    }
    if (payload.sourceSeedId) {
      if (ownedCommonsSeedId(playerId) !== id) return false
      const seed = await tx.customBar.findUnique({ where: { id }, select })
      if (!seed || seed.creatorId !== playerId || seed.type !== 'bar_seed' || seed.status !== 'seed'
        || seed.visibility !== 'private' || seed.rootId !== id || seed.questSource !== COMMONS_SEED_QUEST
        || seed.archivedAt !== null || seed.gardenId !== null || seed.campaignRef !== null || seed.lensGoalId !== null || seed.inputs !== '[]') return false
      const campaign = await tx.instance.findFirst({
        where: { OR: [{ campaignRef: payload.campaignId }, { slug: payload.campaignId }] },
        select: { campaignRef: true, slug: true },
      })
      if (!campaign || (campaign.campaignRef ?? campaign.slug) !== payload.campaignId) return false
      if (payload.goalId) {
        const goal = await tx.lensGoal.findUnique({ where: { id: payload.goalId }, select: { playerId: true } })
        if (!goal || goal.playerId !== playerId) return false
      }
      // Exact status/input/plot compare-and-swap: another player or plot cannot plant the same seed again.
      const planted = await tx.customBar.updateMany({
        where: { id, creatorId: playerId, type: 'bar_seed', status: 'seed', visibility: 'private',
          rootId: id, questSource: COMMONS_SEED_QUEST, archivedAt: null, gardenId: null, campaignRef: null, lensGoalId: null, inputs: '[]' },
        data: { type: 'bar', status: 'active', inputs, gardenId: 'personal:' + playerId, campaignRef: payload.campaignId,
          ...(payload.goalId ? { lensGoalId: payload.goalId } : {}) },
      })
      if (planted.count !== 1) return false
      // Keep NPC title, description, recipe attachments, provenance and row identity intact.
      const birth = await tx.vibulonMark.findFirst({ where: { playerId, originId: id, originSource: BIRTH_MINT_SOURCE, act: 'minted' }, select: { id: true } })
      if (!birth) await mintBarVibulon(tx, { barId: id, playerId, title: TITLE })
      return true
    }
    if (payload.round > 1) {
      const previousId = nativeBarId(playerId, payload.game, payload.round - 1)
      const previous = await tx.customBar.findUnique({ where: { id: previousId }, select })
      if (!previous) throw new Error('Previous BAR round missing.')
      if (previous.inputs !== expectedPreviousRevision) return false
      // Fence on the previous round's exact revision so two racing next-round creates cannot both pass.
      const guarded = await tx.customBar.updateMany({ where: { id: previousId, creatorId: playerId, type: 'bar', visibility: 'private', inputs: previous.inputs }, data: { inputs: previous.inputs } })
      if (guarded.count !== 1) return false
      const prior = unwrap(previous, playerId, payload.game)
      const logicalId = prior.round === 1 ? prior.game : prior.game + ':' + prior.round
      const step = replay(logicalId, prior.events)
      if (!step.ok || step.session.derived.phase !== 'refined') throw new Error('Previous BAR round is not complete.')
      if (prior.goalId && payload.goalId !== prior.goalId) throw new Error('Confirmed goal cannot be rewritten.')
      if (prior.campaignId && payload.campaignId !== prior.campaignId) throw new Error('Confirmed campaign cannot be rewritten.')
    }
    const saved = await tx.customBar.createMany({ data: [{
      id, rootId, creatorId: playerId, title: TITLE, description: DESCRIPTION,
      type: 'bar', visibility: 'private', status: 'active', reward: 0, inputs,
      ...(payload.goalId ? { lensGoalId: payload.goalId } : {}),
      ...(payload.campaignId ? { campaignRef: payload.campaignId } : {}),
    }], skipDuplicates: true })
    if (saved.count !== 1) return false
    // The mark survives spent coins; do not remint a previously deleted or recovered BAR.
    const priorBirth = await tx.vibulonMark.findFirst({ where: { playerId, originId: id, originSource: BIRTH_MINT_SOURCE, act: 'minted' }, select: { id: true } })
    if (!priorBirth) await mintBarVibulon(tx, { barId: id, playerId, title: TITLE })
    return true
  }) } catch (error) {
    if (error instanceof SoilChanged) return false
    throw error
  }
}
class SoilChanged extends Error {}
/** Caller supplies the exact previously read encrypted revision, not a free-form owner id. */
export async function tendNativeRound(db: Db, playerId: string, game: string, round: number, revision: string, payload: NativePayload): Promise<boolean> {
  if (payload.game !== game || payload.round !== round) throw new Error('Private BAR encounter mismatch.')
  validate(payload)
  const id = nativeBarId(playerId, game, round)
  const previous = decodeNativePayload(playerId, id, revision)
  // Appending one confirmed move or one previously absent reading is allowed;
  // existing original evidence cannot be rewritten through this seam.
  for (const [i, event] of previous.events.entries()) {
    if (JSON.stringify(payload.events[i]) !== JSON.stringify(event)) throw new Error('Confirmed event cannot be rewritten.')
  }
  if (payload.events.length < previous.events.length || payload.events.length > previous.events.length + 1) throw new Error('Invalid event increment.')
  const prevBy = previous.by ?? []
  const nextBy = payload.by ?? []
  for (const [i, actor] of prevBy.entries()) {
    if (nextBy[i] !== actor) throw new Error('Confirmed provenance cannot be rewritten.')
  }
  if (nextBy.length < prevBy.length || nextBy.length > payload.events.length) throw new Error('Invalid provenance increment.')
  if (payload.events.length === previous.events.length && nextBy.length !== prevBy.length) throw new Error('Invalid provenance increment.')
  for (const stage of ['before', 'after'] as const) {
    if (previous[stage] && JSON.stringify(previous[stage]) !== JSON.stringify(payload[stage])) throw new Error('Confirmed reading cannot be rewritten.')
  }
  if (previous.sourceSeedId !== payload.sourceSeedId) throw new Error('Confirmed source seed cannot be rewritten.')
  if (previous.goalId && payload.goalId !== previous.goalId) throw new Error('Confirmed goal cannot be rewritten.')
  if (previous.campaignId && payload.campaignId !== previous.campaignId) throw new Error('Confirmed campaign cannot be rewritten.')
  const prevS = previous.settlement
  if (previous.sourceSeedId && previous.campaignId !== payload.campaignId) throw new Error('Confirmed source plot cannot be rewritten.')
  if (prevS) {
    if (payload.settlement?.eventId !== prevS.eventId) throw new Error('Confirmed settlement cannot be rewritten.')
    if (prevS.status === 'settled' && JSON.stringify(payload.settlement) !== JSON.stringify(prevS)) throw new Error('Settlement cannot be rewritten.')
    if (prevS.status === 'ineligible' && payload.settlement?.status !== 'ineligible') throw new Error('Settlement cannot be rewritten.')
  }
  if (JSON.stringify(previous.sourcePlot) !== JSON.stringify(payload.sourcePlot)) throw new Error('Confirmed physical plot cannot be rewritten.')
  if (JSON.stringify(previous.sourceCustody) !== JSON.stringify(payload.sourceCustody)) throw new Error('Confirmed source custody cannot be rewritten.')
  if (ordinarySourceId(game)) {
    const saved = await db.customBar.updateMany({ where: { id, creatorId: playerId, ...ordinaryFence(payload, playerId), inputs: revision }, data: { inputs: writeEnvelope(playerId, id, payload, revision) } })
    return saved.count === 1
  }
  const inputs = encodeNativePayload(playerId, id, payload)
  const sourceFence = payload.sourceSeedId ? { archivedAt: null, status: 'active', questSource: COMMONS_SEED_QUEST, rootId: id, gardenId: 'personal:' + playerId, campaignRef: payload.campaignId, lensGoalId: payload.goalId ?? null } as const : {}
  const saved = await db.customBar.updateMany({ where: { id, creatorId: playerId, type: 'bar', visibility: 'private', inputs: revision, ...sourceFence }, data: { inputs } })
  return saved.count === 1
}

/**
 * Reconcile one pending eligible settlement through the existing native mint, exactly once. The conditional claim on
 * the exact revision is the idempotency fence: only one concurrent caller can advance the row from pending, and the
 * `cultivation_settlement` mark is checked so a recovered pending payload never mints twice. Birth mint is untouched.
 */
export async function settleNativeRound(db: Db, playerId: string, game: string, round: number, revision: string, payload: NativePayload): Promise<{ ok: boolean; coinId?: string }> {
  if (payload.game !== game || payload.round !== round) throw new Error('Private BAR encounter mismatch.')
  validate(payload)
  const current = payload.settlement
  if (!current || current.status !== 'pending' || !current.eligible) return { ok: false }
  if (!payload.after) return { ok: false }
  const id = nativeBarId(playerId, game, round)
  const ordinary = Boolean(ordinarySourceId(game))
  const claimed = ordinary ? writeEnvelope(playerId, id, payload, revision) : encodeNativePayload(playerId, id, payload)
  const sourceFence = payload.sourceSeedId ? { archivedAt: null, status: 'active', questSource: COMMONS_SEED_QUEST, rootId: id, gardenId: 'personal:' + playerId, campaignRef: payload.campaignId, lensGoalId: payload.goalId ?? null } as const : {}
  return db.$transaction(async tx => {
    const claim = await tx.customBar.updateMany({ where: { id, creatorId: playerId, inputs: revision, ...(ordinary ? ordinaryFence(payload, playerId) : { type: 'bar', visibility: 'private', ...sourceFence }) }, data: { inputs: claimed } })
    if (claim.count !== 1) return { ok: false }
    const prior = await tx.vibulonMark.findFirst({ where: { playerId, originId: id, originSource: CULTIVATION_SETTLEMENT_SOURCE, act: 'minted' }, select: { vibulonId: true } })
    const coinId = prior?.vibulonId ?? await mintBarVibulon(tx, { barId: id, playerId, title: 'Private cultivation settlement', source: CULTIVATION_SETTLEMENT_SOURCE })
    const settled: NativePayload = { ...payload, settlement: { ...current, status: 'settled', coinId } }
    await tx.customBar.updateMany({ where: { id, creatorId: playerId, inputs: claimed, ...(ordinary ? ordinaryFence(payload, playerId) : { type: 'bar', visibility: 'private' }) }, data: { inputs: ordinary ? writeEnvelope(playerId, id, settled, claimed) : encodeNativePayload(playerId, id, settled) } })
    return { ok: true, coinId }
  })
}
