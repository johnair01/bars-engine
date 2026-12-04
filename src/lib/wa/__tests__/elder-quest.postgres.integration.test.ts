import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { PrismaClient } from '@prisma/client'
import { buildElderQuestState, saveElderQuestNote } from '../elder-quest'

// This test is deliberately opt-in and refuses anything except a local fixture DB.
const url = process.env.PARITY_TEST_DATABASE_URL
const parsed = url ? new URL(url) : null
if (parsed && (!['127.0.0.1', 'localhost'].includes(parsed.hostname) || parsed.pathname !== '/parity_test')) throw new Error('Use only the local parity_test database')
const suite = parsed ? describe : describe.skip

suite('Elder shared state with PostgreSQL', () => {
  let db: PrismaClient
  const input = { playerId: 'parity-p1', questId: 'parity-q', title: 'Practice', elder: 'elder-shaman', text: 'A quiet step', requestId: 'parity-request-0001' }
  beforeAll(async () => {
    db = new PrismaClient({ datasources: { db: { url: url! } } })
    await db.invite.create({ data: { id: 'parity-invite', token: 'parity-token' } })
    for (const id of ['parity-p1', 'parity-p2']) await db.player.create({ data: { id, name: id, contactType: 'email', contactValue: `${id}@example.test`, inviteId: 'parity-invite' } })
    await db.book.create({ data: { id: 'parity-book', slug: 'alter-ego-effect', title: 'Fixture', author: 'Fixture' } })
    await db.customBar.create({ data: { id: 'parity-q', creatorId: 'parity-p1', title: 'Embodiment Exercise', description: 'fixture', type: 'quest', status: 'active', completionEffects: JSON.stringify({ bookId: 'parity-book' }) } })
  })
  afterAll(async () => { await db?.$disconnect() })

  it('makes concurrent identical saves converge on one BAR and one claim', async () => {
    const results = await Promise.all(Array.from({ length: 6 }, () => saveElderQuestNote(db, input)))
    expect(new Set(results.map(r => r.barId)).size).toBe(1)
    expect(results.every(r => !!r.barId)).toBe(true)
    expect(await db.customBar.count({ where: { creatorId: input.playerId, type: 'bar' } })).toBe(1)
    expect(await db.playerQuest.count({ where: { playerId: input.playerId, questId: input.questId } })).toBe(1)
    expect(await saveElderQuestNote(db, { ...input, text: 'Different' })).toMatchObject({ conflict: true })
  })

  it('returns the same owned IDs on reload and no private IDs to another player or a guest', async () => {
    const owner = await buildElderQuestState(db, { playerId: 'parity-p1' }, null)
    const other = await buildElderQuestState(db, { playerId: 'parity-p2' }, null)
    const guest = await buildElderQuestState(db, null, null)
    expect(owner).toMatchObject({ accepted: true, noted: true, authenticated: true })
    expect(owner.playerQuestId).toBeTruthy()
    expect(owner.noteBarId).toBeTruthy()
    expect(other).toMatchObject({ accepted: false, noted: false, playerQuestId: null, noteBarId: null })
    expect(guest).toMatchObject({ authenticated: false, playerQuestId: null, noteBarId: null })
  })

  it('rolls back note creation if the quest claim violates its foreign key', async () => {
    const before = await db.customBar.count({ where: { creatorId: input.playerId } })
    await expect(saveElderQuestNote(db, { ...input, questId: 'missing-quest', requestId: 'rollback-request-001' })).rejects.toThrow()
    expect(await db.customBar.count({ where: { creatorId: input.playerId } })).toBe(before)
  })
})
