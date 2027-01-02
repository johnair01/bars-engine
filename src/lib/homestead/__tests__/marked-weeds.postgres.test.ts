import { randomUUID } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
import { AGENT_BEDS, marked } from '@/lib/between/farm'
import { homesteadFull, initializeOwnerHomestead, readOwnedSavedSoil, saveOwnedSoilIfCurrent } from '@/lib/between/farm-store'
import { grantSeed } from '@/lib/between/homestead-satchel'
import { callMarkWeed } from '@/lib/computer/commons-computer'
import { sessionWrite } from '@/lib/board/session-write'
import { growInHomestead, walkAndCut } from '../marked-weeds'
import { walkAndPlant } from '../walk-and-plant'

vi.mock('server-only', () => ({}))

// Local disposable database only, like the other private play tests.
describe.skipIf(process.env.BARS_PRIVATE_CHAT_DB_TEST !== '1')('a character clears a marked weed', () => {
  it('marks at the computer, is refused while the cause stands, proves it gone, walks over and cuts', async () => {
    const url = new URL(process.env.DATABASE_URL ?? '')
    if (!['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) throw new Error('Requires a local disposable PostgreSQL database.')
    const { PrismaClient } = await import('@prisma/client')
    vi.stubEnv('MCP_PRIVATE_BAR_KEY', 'ab'.repeat(32))
    const db = new PrismaClient(), id = randomUUID(), maker = id + '-maker', other = id + '-other', made: string[] = []
    const walk = async (ms: number) => { vi.setSystemTime(Date.now() + ms) }
    const admin = { via: 'oauth', playerId: other, clientId: 'c', scope: 'council', access: 'admin' } as never
    const write = async (doc: { docId: string }, source: string) => { made.push(doc.docId); return sessionWrite(db, [doc as never], false, undefined, undefined, source) }
    const mark = async (args: Record<string, unknown>, actsFor = async () => true) => {
      const r = await callMarkWeed({ observed: 'Seen on broad.', ...args }, admin, { write, actsFor, grow: w => growInHomestead(db, w), store: { customBar: { findMany: async () => [] } } as never })
      const text = (r.content[0] as { text: string }).text
      return r.isError ? { error: text } : JSON.parse(text)
    }
    const cleanUp = async (weed: string, proof: unknown, by = maker, at = new Date(Date.now() + 1000).toISOString()) => {
      const docId = `move-test-cleanup-${randomUUID().slice(0, 8)}`; made.push(docId)
      await db.boardSave.create({ data: { board: 'council', collection: 'records', docId, data: { provenance: { at, agentPlayerId: by, record: { move: 'cleanUp', clears: { weed, proof } } } } as never } })
    }
    try {
      await db.invite.create({ data: { id, token: id } })
      await db.player.createMany({ data: [maker, other].map(p => ({ id: p, name: p, creatorType: 'agent', contactType: 'agent', contactValue: p, inviteId: id })) })
      const source = await db.customBar.create({ data: { creatorId: other, title: 'Hands', description: 'Hands', type: 'insight' } })
      const home = await initializeOwnerHomestead(db, maker)
      if (home.status !== 'ready') throw new Error('no home')
      const sent = await grantSeed((<T>(fn: (tx: never) => Promise<T>) => db.$transaction(tx => fn(tx as never))) as never, home.homeId, maker, { captureId: source.id, label: 'Hands that open' }, new Date().toISOString())
      const seed = (sent as { seed: { id: string } }).seed.id
      vi.useFakeTimers({ toFake: ['Date'] })
      expect(await walkAndPlant(db, maker, seed, 20, walk)).toMatchObject({ ok: true, slot: 20 })

      // A real player's Homestead is not open to anyone else.
      expect((await mark({ title: 'Knobby knuckles', blocks: seed, player: maker }, async () => false)).error).toContain('nothing written')
      const a = await mark({ title: 'Knobby knuckles', blocks: seed, player: maker })
      expect(a).toMatchObject({ grew: true, bed: 20 })
      const loose = await mark({ title: 'No bench for hands', player: maker })
      expect(loose.grew).toBe(true)
      expect(loose.bed).not.toBe(20)

      const cut = (weed = a.marked) => walkAndCut(db, maker, weed, 'the knuckles stood out', walk)
      expect((await cut() as { why: string }).why).toContain('does not bite')
      await cleanUp(a.marked, { command: 'x', exit: 0 }, other)
      expect((await cut() as { why: string }).why).toContain('someone else')
      await cleanUp(a.marked, { command: 'x', exit: 0 }, maker, '2020-01-01T00:00:00.000Z')
      expect((await cut() as { ok: boolean }).ok).toBe(false)
      const look = `look-${id}`
      await db.boardSave.create({ data: { board: 'council', collection: 'rows', docId: look, data: { about: 'asset', rounds: [1, 2] } } })
      await cleanUp(a.marked, { look })
      expect((await cut() as { ok: boolean }).ok).toBe(false)
      await db.boardSave.create({ data: { board: 'council', collection: 'rows', docId: look, data: { about: 'asset', rounds: [1, 2, 3] } } })

      const done = await cut()
      expect(done).toMatchObject({ ok: true, changed: true, slot: 20 })
      expect((done as { steps: number }).steps).toBeGreaterThan(20)
      const farm = (await readOwnedSavedSoil(db, maker))!.farm
      expect(farm.slots['20']).toMatchObject({ state: 'planted', plant: { barId: seed } })
      expect(farm.kit!.materials).toHaveLength(1)
      expect(await db.vibulon.count({ where: { ownerId: maker, originId: 'farm-weed-' + a.marked } })).toBe(1)
      expect(await cut()).toMatchObject({ ok: true, changed: false })
      expect(marked(farm).map(m => m.weed.id)).toEqual([loose.marked])

      // Weeds eat capacity.
      expect(await homesteadFull(db, maker)).toBeNull()
      const soil = (await readOwnedSavedSoil(db, maker))!, full = structuredClone(soil.farm)
      for (let i = 0; i < AGENT_BEDS; i++) full.slots[i] = { state: 'weeded', clearedAt: 'x', plant: null, weeds: [{ id: 'w' + i, title: 'Weed ' + i, placedAt: 'x', placedOn: '2027-01-02', times: 1 }] }
      await saveOwnedSoilIfCurrent(db, maker, soil, full)
      expect(await homesteadFull(db, maker)).toContain('Weed 0')
    } finally {
      vi.useRealTimers(); vi.unstubAllEnvs()
      const ids = [maker, other]
      await db.boardSave.deleteMany({ where: { OR: [{ docId: { in: made } }, { docId: `look-${id}` }] } })
      await db.vibulon.deleteMany({ where: { ownerId: { in: ids } } })
      await db.customBar.deleteMany({ where: { creatorId: { in: ids } } })
      await db.betweenPrivate.deleteMany({ where: { playerId: { in: ids } } })
      await db.betweenMember.deleteMany({ where: { playerId: { in: ids } } })
      await db.betweenGarden.deleteMany({ where: { startedById: { in: ids } } })
      await db.$disconnect()
    }
  }, 120_000)
})
