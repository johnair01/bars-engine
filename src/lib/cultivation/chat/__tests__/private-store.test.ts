import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { playReadStored, playSayStored, recordPlayReading } from '../store'
import type { PlayAnswer } from '../play'
import { HOMESTEAD_PLACEMENT_REFUSAL } from '../source-game'
import { newFarm, till } from '@/lib/between/farm'
import { CULTIVATION_SETTLEMENT_SOURCE, decodeNativePayload, encodeNativePayload, nativeBarId, readNativeRound, readOrdinarySource, settleNativeRound, tendNativeRound } from '../native-bar'

const state = vi.hoisted(() => ({
  birth: 0,
  fullVault: false,
  settle: 0,
  failNextSettle: false,
  marks: new Map<string, { vibulonId: string }>(),
  goals: new Map<string, { id: string; playerId: string }>(),
  legacy: new Map<string, { data: unknown }[]>(),
}))
vi.mock('@/lib/vault-limits', () => ({ assertCanCreatePrivateDraft: async () => state.fullVault ? ({ ok: false, error: 'Your Vault is full for private drafts (100 max).' }) : ({ ok: true }) }))
vi.mock('@/lib/economy/bar-mint', () => ({
  mintBarVibulon: async (_tx: unknown, { barId, playerId, source }: { barId: string; playerId: string; source?: string }) => {
    const src = source ?? 'bar_mint'
    if (src === CULTIVATION_SETTLEMENT_SOURCE) {
      if (state.failNextSettle) { state.failNextSettle = false; throw new Error('mint unavailable') }
      state.settle += 1
    } else state.birth += 1
    const coinId = `${src}-coin-${state.settle + state.birth}-${barId}`
    state.marks.set(`${playerId}|${barId}|${src}`, { vibulonId: coinId })
    return coinId
  },
}))

type Row = { id: string; creatorId: string; rootId: string | null; type: string; visibility: string; inputs: string; lensGoalId?: string | null; campaignRef?: string | null; status?: string; archivedAt?: Date | null; gardenId?: string | null; claimedById?: string | null; isSystem?: boolean; mergedIntoId?: string | null; questSource?: string | null }
const rows = new Map<string, Row>()
let soil = { data: newFarm(), updatedAt: new Date(0) }
const soilHome = 'home-a'

const adapter = {
  betweenGarden: { async findMany({ where }: { where: { startedById: string } }) {
    return where.startedById === 'a' ? [{ id: soilHome }] : []
  } },
  betweenPrivate: {
    async findUnique({ where }: { where: { gardenId_playerId_key: { gardenId: string; playerId: string; key: string } } }) {
      return where.gardenId_playerId_key.gardenId === soilHome && where.gardenId_playerId_key.playerId === 'a' && where.gardenId_playerId_key.key === 'farm' ? structuredClone(soil) : null
    },
    async updateMany({ where, data }: { where: { gardenId: string; playerId: string; updatedAt: Date }; data: { data: typeof soil.data } }) {
      if (where.gardenId !== soilHome || where.playerId !== 'a' || +where.updatedAt !== +soil.updatedAt) return { count: 0 }
      soil = { data: structuredClone(data.data), updatedAt: new Date(+soil.updatedAt + 1) }
      return { count: 1 }
    },
    async findMany({ where }: { where: { playerId: string; key: string } }) { return state.legacy.get(where.playerId + ':' + where.key) ?? [] } },
  lensGoal: { async findUnique({ where: { id } }: { where: { id: string } }) { return state.goals.get(id) ?? null } },
  customBar: {
    async findUnique({ where: { id } }: { where: { id: string } }) { return rows.get(id) ?? null },
    async findMany({ where }: { where: { creatorId: string; rootId: string; id: { startsWith: string } } }) {
      return [...rows.values()].filter(r => r.creatorId === where.creatorId && r.rootId === where.rootId && r.id.startsWith(where.id.startsWith))
    },
    async createMany({ data: [r] }: { data: Row[] }) { if (rows.has(r.id)) return { count: 0 }; rows.set(r.id, { ...r }); return { count: 1 } },
    async updateMany({ where, data }: { where: { id: string; creatorId: string; type: string; visibility: string; inputs: string }; data: { inputs: string } }) {
      const r = rows.get(where.id)
      if (!r || Object.entries(where).some(([k, v]) => r[k as keyof Row] !== v)) return { count: 0 }
      rows.set(r.id, { ...r, ...data }); return { count: 1 }
    },
  },
  vibulonMark: {
    async findFirst({ where }: { where: { playerId: string; originId: string; originSource: string; act: string } }) {
      return state.marks.get(`${where.playerId}|${where.originId}|${where.originSource}`) ?? null
    },
  },
  async $transaction<T>(fn: (tx: unknown) => Promise<T>) { return fn(adapter) },
}
const db = adapter as unknown as Parameters<typeof playReadStored>[0]
const RATINGS = { wood: 0, earth: 0, fire: 0, metal: 0, water: 0 }
const BEFORE = { satisfied: { ...RATINGS, water: 1 }, dissatisfied: { ...RATINGS, wood: 1, fire: 1, earth: 3, metal: 1 } }
const AFTER = { satisfied: { ...RATINGS, water: 4 }, dissatisfied: { ...RATINGS, wood: 0, fire: 0, earth: 1, metal: 0 } }

describe('native private BAR persistence and settlement', () => {
  beforeEach(() => {
    soil = { data: till(till(newFarm(), 3, 'now').farm, 7, 'now').farm, updatedAt: new Date(0) }; rows.clear(); state.birth = 0; state.fullVault = false; state.settle = 0; state.failNextSettle = false; state.marks.clear(); state.goals.clear(); state.legacy.clear()
    vi.stubEnv('MCP_PRIVATE_BAR_KEY', 'ab'.repeat(32))
  })
  afterEach(() => vi.unstubAllEnvs())

  async function say(player: string, game: string, text: string, a?: PlayAnswer): Promise<PlayAnswer> {
    const seen = a ?? await playReadStored(db, player, game)
    const next = await playSayStored(db, player, game, text, seen.digest)
    expect(next.refused).toBeUndefined()
    return next
  }

  it('refuses every numeric placement from the Homestead account scene while allowing inspection', async () => {
    const id = 'c' + 'i'.repeat(24)
    const row = { id, rootId: id, creatorId: 'a', type: 'insight', status: 'active', archivedAt: null,
      gardenId: null, claimedById: null, isSystem: false, mergedIntoId: null, questSource: null,
      lensGoalId: null, visibility: 'private', campaignRef: null, inputs: '[]' }
    rows.set(id, row)
    const game = 'bar-native-' + id
    const ctx = { by: 'homestead-account', sourceSeedId: id }
    for (const farm of [soil.data, newFarm()]) {
      soil.data = farm
      soil.data.mana = 10
      const before = structuredClone(soil)
      const { digest } = await playReadStored(db, 'a', game)
      for (const say of ['plant:3', '1', 'till: 4', '1: 4']) {
        expect((await playSayStored(db, 'a', game, say, digest, ctx)).refused).toBe(HOMESTEAD_PLACEMENT_REFUSAL)
      }
      expect((await playSayStored(db, 'a', game, 'inspect', digest, ctx)).refused).toBeUndefined()
      expect(soil).toEqual(before)
      expect(rows.get(id)).toEqual(row)
    }
  })

  it('offers read-only Inspect with contextual costs and preserves numbered planting, identity, and budget', async () => {
    const id = 'c' + 'i'.repeat(24)
    const row = { id, rootId: id, creatorId: 'a', type: 'insight', status: 'active', archivedAt: null,
      gardenId: null, claimedById: null, isSystem: false, mergedIntoId: null, questSource: null,
      lensGoalId: null, visibility: 'private', campaignRef: null, inputs: '[]' }
    rows.set(id, row)
    soil.data.mana = 0
    const game = 'bar-native-' + id
    const start = await playReadStored(db, 'a', game)
    expect(start.moves.map(m => m.id)).toEqual(['plant:3', 'plant:7', 'inspect'])
    expect(start.moves[0].line).toContain('0 mana on tilled soil')
    const before = structuredClone(soil)
    const inspected = await playSayStored(db, 'a', game, 'inspect', start.digest)
    expect(inspected.refused).toBeUndefined()
    expect(inspected.text).toContain('Available soil mana: ' + before.data.mana)
    expect(inspected.text).toContain('Available tilled plots: 4, 8.')
    expect(inspected.digest).toBe(start.digest)
    expect(soil).toEqual(before)
    expect(rows.get(id)).toEqual(row)
    expect((await playSayStored(db, 'a', game, '3', start.digest)).digest).toBe(start.digest)
    expect((await playSayStored(db, 'b', game, 'inspect', start.digest)).refused).toBeTruthy()
    expect((await playSayStored(db, 'a', game, 'inspect', '0'.repeat(64))).refused).toBeTruthy()
    const plant = await playSayStored(db, 'a', game, '1', start.digest)
    expect(plant.refused).toBeUndefined()
    expect(plant.barId).toBe(id)
    expect(soil.data.mana).toBe(before.data.mana)
    expect(soil.data.slots['3'].plant?.barId).toBe(id)
  })

  it('allows Inspect when no tilled plot is available, without silently tilling', async () => {
    const id = 'c' + 'j'.repeat(24)
    rows.set(id, { id, rootId: id, creatorId: 'a', type: 'insight', status: 'active',
      visibility: 'campaign', campaignRef: 'seedcraft-campaign-001', inputs: '[]', archivedAt: null, gardenId: null, claimedById: null, isSystem: false, mergedIntoId: null, questSource: null, lensGoalId: null })
    soil.data = newFarm()
    soil.data.mana = 0
    const game = 'bar-native-' + id
    const start = await playReadStored(db, 'a', game)
    expect(start.moves.map(m => m.id)).toEqual(['inspect'])
    expect(start.text).toContain('Not enough mana to till (5 mana required)')
    const before = structuredClone(soil)
    const inspected = await playSayStored(db, 'a', game, '1', start.digest)
    expect(inspected.text).toContain('Available tilled plots: none.')
    expect(inspected.digest).toBe(start.digest)
    expect(soil).toEqual(before)
    expect((await playSayStored(db, 'a', game, 'plant:3', start.digest)).refused).toBeTruthy()
  })

  it('refuses ineligible rows independently of BAR type', async () => {
    const id = 'c' + 'k'.repeat(24), game = 'bar-native-' + id
    const source: Row = {id, rootId:id, creatorId:'a', type:'quest', visibility:'private', inputs:'[]',
      status:'active', archivedAt:null, gardenId:null, claimedById:null, isSystem:false,
      mergedIntoId:null, campaignRef:null, questSource:null, lensGoalId:null}
    rows.set(id, source)
    expect(await readOrdinarySource(db, 'a', game)).toEqual(source)
    expect(await readOrdinarySource(db, 'b', game)).toBeNull()
    for (const bad of [{status:'draft'}, {status:'seed',type:'bar_seed'}, {visibility:'public'}, {archivedAt:new Date(1)},
      {gardenId:'personal:b'}, {claimedById:'b'}, {isSystem:true}, {mergedIntoId:'merged'}, {inputs:'{}'}, {inputs:'not-json'}, {inputs:'42'}, {inputs:'null'}, {inputs:'{"__barsPrivateCultivationV1":false}'}]) {
      rows.set(id, {...source, ...bad})
      expect(await readOrdinarySource(db, 'a', game)).toBeNull()
    }
    rows.delete(id)
    expect(await readOrdinarySource(db, 'a', game)).toBeNull()
  })

  // Observed native writer tags, sampled as otherwise eligible sources; never a production allowlist.
  it.each(['insight','quest','vibe','story','bar','promise_move','event_invite','charge_capture','appreciation','campaign_kernel','claim','doc','image','move','outer_news','select','self_report','text','textarea','tutorial'])('cultivates original %s sources in place at full Vault, preserving visibility, attachments and identity', async (type) => {
    // Synthetic rows with the two observed source shapes; no production data or actual Homestead soil.
    const a = 'c' + 'a'.repeat(24), b = 'c' + 'b'.repeat(24)
    const shared = { creatorId: 'a', type, status: 'active', archivedAt: null, gardenId: null, claimedById: null, isSystem: false, mergedIntoId: null, questSource: null, lensGoalId: null }
    const attachments = JSON.stringify(type === 'charge_capture'
      // Actual createChargeBar record shape, not an invented array conversion.
      ? { emotion_channel: 'sadness', intensity: 2, satisfaction: null, context_note: 'Retained private context', sceneType: 'transcend', personal_move: 'cleanUp' }
      : [{ type: 'text', label: 'Retained attachment' }])
    rows.set(a, { ...shared, id: a, rootId: type === 'charge_capture' ? null : a, visibility: 'campaign', campaignRef: 'seedcraft-campaign-001', inputs: attachments })
    rows.set(b, { ...shared, id: b, rootId: type === 'charge_capture' ? null : b, visibility: 'private', campaignRef: null, inputs: attachments })
    state.fullVault = true
    const generic = await playReadStored(db, 'a', 'new-draft')
    expect((await playSayStored(db, 'a', 'new-draft', 'plant', generic.digest)).refused).toContain('Vault is full')
    for (const id of [a, b]) {
      const game = 'bar-native-' + id
      const original = { ...rows.get(id)! }
      const start = await playReadStored(db, 'a', game)
      expect(start.barId).toBe(id)
      expect(start.moves[0].line).toContain('existing BAR')
      expect((await playSayStored(db, 'a', game, 'plant', start.digest)).refused).toContain('Choose a tilled plot')
      const foreign = await playReadStored(db, 'b', game)
      expect(foreign.moves).toEqual([])
      expect((await playSayStored(db, 'b', game, 'plant', start.digest)).refused).toBeTruthy()
      expect((await playSayStored(db, 'a', game, '1', start.digest, { campaignId: 'wrong' })).refused).toBeTruthy()
      const plants = await Promise.all([1, 2].map(() => playSayStored(db, 'a', game, '1', start.digest)))
      expect(plants.filter(x => !x.refused)).toHaveLength(1)
      let current = await playReadStored(db, 'a', game)
      expect(current.barId).toBe(id)
      expect(current.recorded?.events[0]).toMatchObject({ type: 'plant', barId: id })
      expect(soil.data.slots[String(current.recorded!.sourcePlot!.slot)].plant?.barId).toBe(id)
      for (const pick of ['q1: test cultivation', 'q2: poignance', 'q4: apathy', 'earth_water', '1: noticed', '1']) {
        const seen = await playReadStored(db, 'a', game)
        expect(seen.digest).toBe(current.digest)
        current = await playSayStored(db, 'a', game, pick, seen.digest)
        expect(current.refused).toBeUndefined()
        expect(current.barId).toBe(id)
      }
      expect(current.phase).toBe('refined')
      expect(current.moves.map(m => m.id)).toEqual(['water_plot'])
      expect(current.text).toContain('Water this BAR (1 mana)')
      expect((await playSayStored(db, 'a', game, 'new_bar', current.digest)).refused).toBeTruthy()
      expect(rows.get(id)).toMatchObject({ ...original, inputs: expect.any(String), gardenId: 'personal:a' })
      const storedInputs = JSON.parse(rows.get(id)!.inputs)
      const beforeInputs = JSON.parse(attachments)
      if (Array.isArray(beforeInputs)) expect(storedInputs[0]).toEqual(beforeInputs[0])
      else {
        const { __barsPrivateCultivationV1: envelope, ...sourceFields } = storedInputs
        expect(sourceFields).toEqual(beforeInputs)
        expect(envelope).toMatchObject({ kind: 'private-cultivation-v1', ciphertext: expect.any(String) })
        expect(decodeNativePayload('a', id, rows.get(id)!.inputs).sourceCustody?.type).toBe('charge_capture')
      }
      expect(rows.get(id)!.inputs).not.toContain('test cultivation')
      expect(() => decodeNativePayload('b', id, rows.get(id)!.inputs)).toThrow()
    }
    expect(rows.size).toBe(2)
    expect(state.birth).toBe(0)
    const missing = await playReadStored(db, 'a', 'bar-native-c' + 'd'.repeat(24))
    expect(missing.moves).toEqual([])
  })

  it('runs the Architect dice specimen with human readings separate from its simulated provenance', async () => {
    let a = await playReadStored(db, 'a', 'specimen')
    a = await say('a', 'specimen', 'plant', a)
    const firstId = a.barId!
    // Human-confirmed before reading, kept separate from the dice-generated specimen context below.
    a = await recordPlayReading(db, 'a', 'specimen', a.digest, 'before', BEFORE)
    expect(a.refused).toBeUndefined()
    a = await say('a', 'specimen', 'q1: simulate poignance from the dice specimen', a)
    a = await say('a', 'specimen', 'q2: poignance', a)
    a = await say('a', 'specimen', 'q4: apathy', a)
    a = await say('a', 'specimen', 'q6: insignificant', a)
    a = await say('a', 'specimen', 'earth_water', a)
    expect(a.text).toContain('Reopen Sensitivity')
    a = await say('a', 'specimen', '1: noticed the energy of the practice', a)
    a = await say('a', 'specimen', '1', a)
    expect(a.phase).toBe('refined')
    expect(a.recorded?.before).toEqual(BEFORE)
    a = await recordPlayReading(db, 'a', 'specimen', a.digest, 'after', AFTER)
    expect(a.refused).toBeUndefined()
    expect(a.recorded?.settlement?.status).toBe('settled')
    expect(a.recorded?.settlement?.coins).toBe(1)
    expect(state.birth).toBe(1)
    expect(state.settle).toBe(1)
    expect(a.recorded?.before).toEqual(BEFORE)
    expect(a.recorded?.after).toEqual(AFTER)
    // The specimen's dice provenance is recorded through the existing game context only; it is not a human reading.
    expect(rows.get(firstId)?.inputs).not.toContain('poignance')
    expect(rows.get(firstId)?.visibility).toBe('private')
    // No second settlement on repeat reading, re-read, or a new round.
    const repeat = await recordPlayReading(db, 'a', 'specimen', a.digest, 'after', AFTER)
    expect(repeat.refused).toBeUndefined()
    const reread = await playReadStored(db, 'a', 'specimen')
    expect(reread.recorded?.settlement?.coins).toBe(1)
    a = await say('a', 'specimen', 'new_bar', reread)
    expect(a.round).toBe(2)
    expect(a.barId).not.toBe(firstId)
    expect(a.rounds).toEqual([firstId, a.barId])
    expect(state.birth).toBe(2)
    expect(state.settle).toBe(1)
    expect((await readNativeRound(db, 'a', 'specimen', 1))?.payload.after).toEqual(AFTER)
    const historical = await playReadStored(db, 'a', 'specimen', undefined, 1)
    expect(historical.recorded?.after).toEqual(AFTER)
    expect(historical.moves).toEqual([])
  })

  it('denies wrong-owner access, shared digests, stale picks and rewrites', async () => {
    const seed = await playReadStored(db, 'a', 'same')
    const plant = await playSayStored(db, 'a', 'same', 'plant', seed.digest)
    expect(plant.refused).toBeUndefined()
    const next = await say('a', 'same', 'q1: private desire')
    expect(rows.size).toBe(1)
    const row = rows.get(next.barId!)!
    expect(next.barId).toBe(nativeBarId('a', 'same', 1))
    expect(row.inputs).not.toContain('private desire')
    expect(JSON.stringify(decodeNativePayload('a', row.id, row.inputs))).toContain('private desire')
    expect(() => decodeNativePayload('b', row.id, row.inputs)).toThrow()
    const otherSeed = await playReadStored(db, 'b', 'same')
    expect(otherSeed.digest).toBe(seed.digest)
    expect((await playSayStored(db, 'b', 'same', 'q1: steal', next.digest)).refused).toBeTruthy()
    expect((await playSayStored(db, 'b', 'same', 'plant', next.digest)).refused).toBeTruthy()
    expect((await playSayStored(db, 'a', 'same', 'q1: stale', seed.digest)).refused).toContain('changed')
    const before = await recordPlayReading(db, 'a', 'same', next.digest, 'before', BEFORE)
    expect(before.refused).toBeUndefined()
    const rewrite = await recordPlayReading(db, 'a', 'same', before.digest, 'before', AFTER)
    expect(rewrite.refused).toContain('cannot be rewritten')
    const held = (await readNativeRound(db, 'a', 'same', 1))!
    await expect(tendNativeRound(db, 'a', 'same', 1, held.revision, { ...held.payload, before: AFTER })).rejects.toThrow('Confirmed reading')
    expect(state.birth).toBe(1)
  })

  it('admits one plant and one mutation from each revision under concurrency', async () => {
    const seed = await playReadStored(db, 'a', 'race')
    const plants = await Promise.all([1, 2].map(() => playSayStored(db, 'a', 'race', 'plant', seed.digest)))
    expect(plants.filter(x => !x.refused)).toHaveLength(1)
    expect(state.birth).toBe(1)
    const current = await playReadStored(db, 'a', 'race')
    const picks = await Promise.all(['first', 'second'].map(x => playSayStored(db, 'a', 'race', 'q1: ' + x, current.digest)))
    expect(picks.filter(x => !x.refused)).toHaveLength(1)
    expect((await readNativeRound(db, 'a', 'race', 1))?.payload.events).toHaveLength(2)
    expect((await playSayStored(db, 'a', 'race', 'q1: replay', current.digest)).refused).toBeTruthy()
    expect(state.birth).toBe(1)
  })

  it('keeps an eligible settlement pending across mint failure and reconciles exactly once', async () => {
    let a = await playReadStored(db, 'a', 'settle')
    a = await say('a', 'settle', 'plant', a)
    const id = a.barId!
    a = await recordPlayReading(db, 'a', 'settle', a.digest, 'before', BEFORE)
    for (const s of ['q1: a life', 'q2: poignance', 'q4: apathy', 'earth_water', '1: noticed', '1']) a = await say('a', 'settle', s, a)
    state.failNextSettle = true
    a = await recordPlayReading(db, 'a', 'settle', a.digest, 'after', AFTER)
    expect(a.refused).toBeUndefined()
    expect(a.recorded?.after).toEqual(AFTER)
    expect(a.recorded?.settlement?.status).toBe('pending')
    expect(state.settle).toBe(0)
    // Repeat the same confirmed after reading: reconcile once, then never again.
    a = await recordPlayReading(db, 'a', 'settle', a.digest, 'after', AFTER)
    expect(a.recorded?.settlement?.status).toBe('settled')
    expect(state.settle).toBe(1)
    expect(state.birth).toBe(1)
    const again = await recordPlayReading(db, 'a', 'settle', a.digest, 'after', AFTER)
    expect(again.recorded?.settlement?.status).toBe('settled')
    expect(state.settle).toBe(1)
    // A recovered pending payload with an existing settlement mark reuses the coin and does not mint twice.
    state.marks.set(`a|${id}|${CULTIVATION_SETTLEMENT_SOURCE}`, { vibulonId: 'existing-coin' })
    const held = (await readNativeRound(db, 'a', 'settle', 1))!
    const pendingPayload = { ...held.payload, settlement: { ...held.payload.settlement!, status: 'pending' as const } }
    const pendingRevision = encodeNativePayload('a', id, pendingPayload)
    rows.set(id, { ...rows.get(id)!, inputs: pendingRevision })
    const reconciled = await settleNativeRound(db, 'a', 'settle', 1, pendingRevision, pendingPayload)
    expect(reconciled.ok).toBe(true)
    expect(reconciled.coinId).toBe('existing-coin')
    expect(state.settle).toBe(1)
  })

  it('marks a non-confirmed outcome ineligible with no settlement coin', async () => {
    let a = await playReadStored(db, 'a', 'declined')
    a = await say('a', 'declined', 'plant', a)
    a = await recordPlayReading(db, 'a', 'declined', a.digest, 'before', BEFORE)
    for (const s of ['q1: a life', 'q2: poignance', 'q4: apathy', 'earth_water', '1: noticed', '4']) a = await say('a', 'declined', s, a)
    expect(a.phase).toBe('refined')
    a = await recordPlayReading(db, 'a', 'declined', a.digest, 'after', AFTER)
    expect(a.recorded?.settlement?.status).toBe('ineligible')
    expect(a.recorded?.settlement?.coins).toBe(0)
    expect(state.settle).toBe(0)
    expect(state.birth).toBe(1)
  })

  it('fails closed for corrupt or copied ciphertext, missing key, wrong owner and publicized native BAR', async () => {
    const seed = await playReadStored(db, 'a', 'same')
    const plant = await playSayStored(db, 'a', 'same', 'plant', seed.digest)
    const row = rows.get(plant.barId!)!
    const payload = decodeNativePayload('a', row.id, row.inputs)
    expect(() => decodeNativePayload('a', nativeBarId('a', 'other', 1), row.inputs)).toThrow()
    expect(payload.events).toHaveLength(1)
    vi.stubEnv('MCP_PRIVATE_BAR_KEY', '')
    expect(() => encodeNativePayload('a', row.id, payload)).toThrow()
    vi.stubEnv('MCP_PRIVATE_BAR_KEY', 'ab'.repeat(32))
    rows.set(row.id, { ...row, inputs: '[]' })
    await expect(playReadStored(db, 'a', 'same')).rejects.toThrow('integrity')
    rows.set(row.id, { ...row, creatorId: 'someone-else' })
    expect((await playReadStored(db, 'a', 'same')).phase).toBe('seed')
    rows.set(row.id, { ...row, creatorId: 'a', visibility: 'public' })
    await expect(playReadStored(db, 'a', 'same')).rejects.toThrow('access refused')
  })

  it('binds goal and campaign context to native ownership and refuses another player goal', async () => {
    state.goals.set('goal-a', { id: 'goal-a', playerId: 'a' })
    state.goals.set('goal-b', { id: 'goal-b', playerId: 'b' })
    const seed = await playReadStored(db, 'a', 'goal')
    const denied = await playSayStored(db, 'a', 'goal', 'plant', seed.digest, { goalId: 'goal-b' })
    expect(denied.refused).toContain('another player')
    const planted = await playSayStored(db, 'a', 'goal', 'plant', seed.digest, { goalId: 'goal-a', campaignId: 'campaign:1' })
    expect(planted.refused).toBeUndefined()
    expect(rows.get(planted.barId!)?.lensGoalId).toBe('goal-a')
    expect(rows.get(planted.barId!)?.campaignRef).toBe('campaign:1')
    const moved = await playSayStored(db, 'a', 'goal', 'q1: aim', planted.digest)
    expect(moved.recorded?.goalId).toBe('goal-a')
    const mismatch = await playSayStored(db, 'a', 'goal', 'q2: peace', moved.digest, { goalId: 'goal-b' })
    expect(mismatch.refused).toBeTruthy()
  })
  it('preserves the existing owner-private chat history and refuses native duplication before migration', async () => {
    const game = 'legacy'
    const data = { v: 'chat-play-v2', game, events: [{ id: 'e1', type: 'plant', barId: game }], by: ['owner'] }
    state.legacy.set('a:play-legacy', [{ data }])
    const read = await playReadStored(db, 'a', game)
    expect(read.phase).toBe('planted')
    expect(read.text).toContain('1 confirmed actions preserved')
    expect(read.refused).toContain('Native migration is required')
    expect(read.moves).toEqual([])
    const mutate = await playSayStored(db, 'a', game, 'q1: new text', read.digest)
    expect(mutate.refused).toContain('Native migration is required')
    expect(rows.size).toBe(0)
    expect(state.birth).toBe(0)
    expect(state.legacy.get('a:play-legacy')).toEqual([{ data }])
    expect((await playReadStored(db, 'b', game)).phase).toBe('seed')
    state.legacy.set('a:play-legacy', [{ data }, { data }])
    const ambig = await playReadStored(db, 'a', game)
    expect(ambig.refused).toContain('needs recovery')
    expect(ambig.moves).toEqual([])
  })

})
