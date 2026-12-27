import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { PrismaClient } from '@prisma/client'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { D20_FACES_JSON } from '../dice/ea-d20-faces'
import {
  buildReceipt, D20_FACES, D20_SHA, dieRefusal, MAX_ROLLS, rollDocId, rollGate, rollOf, rollOpenUp, withServerRolls,
} from '../ea-roll'
import { checkMove, KNOWN_DICE, parseMoveRecord, withReceipt, type MoveRecord } from '../move-rules'
import { chargesFromRolls } from '../charges-from-rolls'

const CTX = { ticket: 't-roll', frame: 'root', actor: 'agent' as const, roller: 'claude', at: '2026-12-21T23:00:00.000Z' }

describe('the pinned EA d20', () => {
  it('is the qualified faces file byte for byte, at the pinned sha', () => {
    const file = readFileSync('src/lib/board/dice/aligned-action-oracle-001-faces.json')
    expect(createHash('sha256').update(file).digest('hex')).toBe(KNOWN_DICE.d20)
    expect(Buffer.from(D20_FACES_JSON, 'utf8').equals(file)).toBe(true)
    expect(D20_SHA).toBe(KNOWN_DICE.d20)
    expect(dieRefusal()).toBeNull()
    expect(D20_FACES).toHaveLength(20)
    expect(D20_FACES.map(f => f.face)).toEqual(Array.from({ length: 20 }, (_, i) => i + 1))
  })

  it('writes a receipt with die, faceId, dieSha, method, result, actor, move and ticket, and awards nothing', () => {
    const r = buildReceipt(0, 1, CTX)
    expect(r).toMatchObject({
      die: 'd20', faceId: 'aligned-action-001-01', dieSha: KNOWN_DICE.d20, result: { grammar: ['Peace', 'Wonder', 'Poignance'] },
      actor: 'agent', move: 'openUp', ticket: 't-roll', frame: 'root', ordinal: 1, role: 'desired', simulated: true, award: 'none',
      receiptId: rollDocId('t-roll', 'root', 1),
    })
    expect(r.method).toMatch(/randomInt/)
    expect(r.method).toMatch(/no seed/)
  })

  it('reads the desired roll as a satisfied feeling and the present roll as a dissatisfied one, never as conditions', () => {
    for (let i = 0; i < 20; i++) {
      const d = buildReceipt(i, 1, CTX), p = buildReceipt(i, 2, CTX)
      const want = chargesFromRolls(D20_FACES[i], D20_FACES[i])
      expect(d.interpretation).toMatchObject({ question: 'q2', state: 'satisfied', feeling: want.q2.feeling, fromWord: D20_FACES[i].grammar[2] })
      expect(p.interpretation).toMatchObject({ question: 'q4', state: 'dissatisfied', feeling: want.q4.feeling, fromWord: D20_FACES[i].grammar[0] })
    }
    // Face 1 is Peace > Wonder > Poignance: desired Poignance, present earth's dissatisfied state.
    expect(buildReceipt(0, 2, CTX).interpretation.feeling).not.toBe('Peace')
  })

  it('opens to agents first and to a player only once unlocked', () => {
    expect(rollGate('agent', undefined, {})).toBeNull()
    expect(rollGate('person', 'p1', {})).toMatch(/not unlocked/)
    expect(rollGate('person', 'p1', { EA_ROLL_PLAYERS: 'p0, p1' })).toBeNull()
    expect(rollGate('person', undefined, { EA_ROLL_PLAYERS: 'p1' })).toMatch(/not unlocked/)
  })
})

const RECEIPT = { plot: { domain: 'SKILLFUL_ORGANIZING', campaign: 'c' }, options: [{ option: 'a', state: 'offered', why: 'b' }],
  answeredBy: { q1: { by: 'record' }, q3: { by: 'record' } } }
const unpacking = (q5: { feeling: string; logic: string; simulated?: boolean }[], extra: Record<string, unknown> = {}) => ({
  q1: { answer: 'A ticket that names its own die.', sources: ['ticket:t-roll'] },
  q3: { answer: 'The rolls are typed by hand.', sources: ['ticket:t-roll'] },
  q5, q6: { answer: 'A roll could read as a diagnosis.', simulated: true }, ...extra,
})

describe('server rolls in the native move record', () => {
  const desired = buildReceipt(0, 1, CTX), present = buildReceipt(6, 2, CTX)
  const outcome = { ok: true as const, receipts: [desired, present] as [typeof desired, typeof present],
    rolls: [rollOf(desired), rollOf(present)] as [ReturnType<typeof rollOf>, ReturnType<typeof rollOf>], replayed: false,
    charges: chargesFromRolls(desired.result, present.result) }
  const q2 = outcome.charges.q2.feeling, q4 = outcome.charges.q4.feeling

  it('fills an agent Open Up so NPG-15 accepts it, with q5 written for the rolled feelings', () => {
    const args = withServerRolls({ move: 'openUp', unpacking: unpacking([
      { feeling: q2, logic: 'It would be true if the roll were honest.', simulated: true },
      { feeling: q4, logic: 'It would be true if the rolls stayed hand-typed.', simulated: true },
    ]) }, outcome)
    const parsed = parseMoveRecord({ move: 'openUp', ...RECEIPT, unpacking: args.unpacking, rolls: args.rolls })
    if (!parsed.ok) throw new Error(parsed.reasons.join('; '))
    const ledger: MoveRecord[] = [{ move: 'wakeUp', cites: ['ticket:t-roll'] }]
    expect(checkMove(ledger, withReceipt(parsed.record, { actor: 'agent' }), { actor: 'agent' })).toMatchObject({ ok: true })
    expect((args.unpacking as { q2: unknown[] }).q2).toEqual([{ feeling: q2, origin: 'rolled' }])
  })

  it('refuses the same record without q5 logic for the rolled feelings, naming what is missing', () => {
    const args = withServerRolls({ move: 'openUp', unpacking: unpacking([{ feeling: 'Other', logic: 'x', simulated: true }]) }, outcome)
    const parsed = parseMoveRecord({ move: 'openUp', ...RECEIPT, unpacking: args.unpacking, rolls: args.rolls })
    if (!parsed.ok) throw new Error(parsed.reasons.join('; '))
    const v = checkMove([{ move: 'wakeUp', cites: ['ticket:t-roll'] }], parsed.record, { actor: 'agent' })
    expect(v.ok).toBe(false)
    expect(v.ok ? '' : v.reasons.join('; ')).toContain(`q5 holds no emotional logic for ${q2}`)
  })

  it("keeps a simulated line a person answered for themselves, struck through, with no logic owed and nothing proposed", () => {
    const args = withServerRolls({ move: 'openUp', proposedVibeulons: [{ origin: 'rolled' }], unpacking: unpacking(
      [{ feeling: 'Calm', logic: 'He said so.' }, { feeling: q4, logic: 'He would feel it if the rolls stayed hand-typed.' }],
      { q2: [{ feeling: 'Calm', origin: 'reported' }] },
    ) }, outcome)
    const u = args.unpacking as { q2: Record<string, unknown>[] }
    expect(u.q2).toEqual([{ feeling: 'Calm', origin: 'reported' }, { feeling: q2, origin: 'rolled', superseded: true }])
    expect(args.proposedVibeulons).toBeUndefined()
    const parsed = parseMoveRecord({ move: 'openUp', ...RECEIPT, unpacking: args.unpacking, rolls: args.rolls })
    if (!parsed.ok) throw new Error(parsed.reasons.join('; '))
    expect(checkMove([{ move: 'wakeUp', cites: ['ticket:t-roll'] }], withReceipt(parsed.record, { actor: 'person' }), { actor: 'person' })).toMatchObject({ ok: true })
  })
})

const PG_TEST_URL = process.env.WORK_LOOP_TEST_DATABASE_URL
const BOARD_SAVES_DDL = `CREATE TABLE "board_saves" (
  "id" TEXT NOT NULL PRIMARY KEY, "board" TEXT NOT NULL, "collection" TEXT NOT NULL, "doc_id" TEXT NOT NULL, "data" JSONB NOT NULL,
  "received_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "recorded_at" TIMESTAMP(3), "record" TEXT,
  "source" TEXT NOT NULL DEFAULT 'board', "seq" BIGSERIAL NOT NULL UNIQUE)`

describe.skipIf(!PG_TEST_URL)('EA d20 receipts on real PostgreSQL', () => {
  let db: PrismaClient, db2: PrismaClient
  beforeAll(async () => {
    db = new PrismaClient({ datasources: { db: { url: PG_TEST_URL } } })
    db2 = new PrismaClient({ datasources: { db: { url: PG_TEST_URL } } })
    await db.$executeRawUnsafe('DROP TABLE IF EXISTS "board_saves" CASCADE')
    await db.$executeRawUnsafe(BOARD_SAVES_DDL)
  })
  afterAll(async () => { await db2?.$disconnect(); await db?.$disconnect() })
  beforeEach(async () => { await db.$executeRawUnsafe('TRUNCATE TABLE "board_saves"') })

  const base = { ticket: 'pg-roll', frame: 'root', actor: 'agent' as const, roller: 'claude', source: 'test' }
  const receiptsIn = async (ticket: string) => (await db.boardSave.findMany({ where: { docId: { startsWith: `ea-roll-${ticket}-` } } }))

  it('stores two receipts, then replays them unchanged; a third roll is refused', async () => {
    let n = 0
    const first = await rollOpenUp(db, { ...base, draw: () => [3, 14][n++] })
    if (!first.ok) throw new Error(first.error)
    expect(first.replayed).toBe(false)
    expect(first.receipts.map(r => [r.faceId, r.role, r.ordinal])).toEqual([
      ['aligned-action-001-04', 'desired', 1], ['aligned-action-001-15', 'present', 2]])
    const saved = await receiptsIn('pg-roll')
    expect(saved).toHaveLength(2)
    expect(saved.every(s => s.source === 'test')).toBe(true)
    expect((saved[0].data as { provenance: { roll: { dieSha: string } } }).provenance.roll.dieSha).toBe(KNOWN_DICE.d20)

    const again = await rollOpenUp(db, { ...base, draw: () => { throw new Error('a replay must not draw') } })
    if (!again.ok) throw new Error(again.error)
    expect(again.replayed).toBe(true)
    expect(again.receipts).toEqual(first.receipts)
    expect(await receiptsIn('pg-roll')).toHaveLength(2)

    expect(await rollOpenUp(db, { ...base, ordinal: MAX_ROLLS + 1 })).toMatchObject({ ok: false, error: expect.stringContaining('roll 3 is refused') })
    expect(await receiptsIn('pg-roll')).toHaveLength(2)
  })

  it('gives two racing callers one pair of receipts', async () => {
    const [a, b] = await Promise.all([
      rollOpenUp(db, { ...base, ticket: 'pg-race', draw: () => 1 }),
      rollOpenUp(db2, { ...base, ticket: 'pg-race', draw: () => 2 }),
    ])
    if (!a.ok || !b.ok) throw new Error('both callers get the stored pair')
    expect(a.receipts).toEqual(b.receipts)
    expect([a.replayed, b.replayed].sort()).toEqual([false, true])
    expect(await receiptsIn('pg-race')).toHaveLength(2)
  })

  it('refuses a locked caller a new draw and still replays stored receipts to them', async () => {
    const locked = { ...base, ticket: 'pg-lock', actor: 'person' as const, locked: 'not unlocked' }
    expect(await rollOpenUp(db, locked)).toEqual({ ok: false, error: 'not unlocked' })
    expect(await receiptsIn('pg-lock')).toHaveLength(0)
    const made = await rollOpenUp(db, { ...base, ticket: 'pg-lock' })
    const read = await rollOpenUp(db, locked)
    if (!made.ok || !read.ok) throw new Error('replayed')
    expect(read).toMatchObject({ replayed: true, receipts: made.receipts })
  })

  it('keeps the first roll when a later save lands under the same receipt id', async () => {
    const made = await rollOpenUp(db, { ...base, ticket: 'pg-first', draw: () => 0 })
    if (!made.ok) throw new Error(made.error)
    const id = made.receipts[0].receiptId
    await db.boardSave.create({ data: { board: 'council', collection: 'records', docId: id, source: 'later',
      data: { provenance: { roll: { ...made.receipts[0], faceId: 'aligned-action-001-20' } } } } })
    const again = await rollOpenUp(db, { ...base, ticket: 'pg-first' })
    if (!again.ok) throw new Error(again.error)
    expect(again.receipts[0].faceId).toBe('aligned-action-001-01')
  })

  it('keeps frames apart: a child frame gets its own two rolls', async () => {
    const root = await rollOpenUp(db, { ...base, ticket: 'pg-frames', draw: () => 0 })
    const child = await rollOpenUp(db, { ...base, ticket: 'pg-frames', frame: 'bar:abc123', draw: () => 19 })
    if (!root.ok || !child.ok) throw new Error('rolled')
    expect(child.receipts[0].receiptId).toBe('ea-roll-pg-frames-bar-abc123-openup-1')
    expect(child.receipts[0].faceId).toBe('aligned-action-001-20')
    expect(root.receipts[0].faceId).toBe('aligned-action-001-01')
    expect(await receiptsIn('pg-frames')).toHaveLength(4)
  })

  it('draws from the secure source when no draw is given, within the twenty faces', async () => {
    const r = await rollOpenUp(db, { ...base, ticket: 'pg-secure' })
    if (!r.ok) throw new Error(r.error)
    for (const x of r.receipts) expect(D20_FACES.map(f => f.id)).toContain(x.faceId)
  })
})
