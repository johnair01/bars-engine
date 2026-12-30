import { randomUUID } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
import type { PlayAnswer } from '@/lib/cultivation/chat/play'

const session = vi.hoisted(() => ({ playerId: null as string | null }))
vi.mock('@/lib/auth', () => ({ getCurrentPlayer: async () => session.playerId ? { id: session.playerId } : null }))
vi.mock('next/headers', () => ({ cookies: async () => ({ get: (key: string) => key === 'bars_player_id' && session.playerId ? { value: session.playerId } : undefined }) }))
vi.mock('server-only', () => ({}))

describe.skipIf(process.env.BARS_PRIVATE_CHAT_DB_TEST !== '1')('Commons seed-to-pick-and-accept seam on disposable PostgreSQL', () => {
  it('plays the real owned seed route, binds the existing test campaign frame, and accepts only the native picked witness', async () => {
    if (!['localhost', '127.0.0.1', '[::1]'].includes(new URL(process.env.DATABASE_URL ?? '').hostname)) throw new Error('Local database required')
    vi.stubEnv('MCP_PRIVATE_BAR_KEY', 'ab'.repeat(32))
    const { db } = await import('@/lib/db')
    const seedRoute = await import('@/app/api/creations/quest-seed/route')
    const playRoute = await import('@/app/api/creations/quest-seed/play/route')
    const { logMoveTool } = await import('@/lib/mcp/council-route-core-b')
    const fruitRoute = await import('@/app/api/between/fruit/route')
    const { NextRequest } = await import('next/server')
    const id = randomUUID(), player = id + '-a', other = id + '-b', campaign = id + '-campaign', ticket = id + '-t'
    const base = 'https://local.invalid/api/creations/quest-seed'
    const post = (path: string, body: unknown) => new Request(base + path, { method: 'POST', headers: { origin: 'https://local.invalid', 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    const log = async (args: Record<string, unknown>, actor = player) => {
      const r = await logMoveTool({ ticket, dry: false, ...args }, { via: 'oauth', playerId: actor, clientId: 'local-test', scope: 'council', access: 'admin' })
      const raw = (r.content[0] as { text: string }).text
      return { ok: !r.isError, raw, data: r.isError ? null : JSON.parse(raw) }
    }
    try {
      await db.invite.create({ data: { id, token: id } })
      await db.player.createMany({ data: [player, other].map(p => ({ id: p, name: 'Local test principal', contactType: 'email', contactValue: p+'@example.invalid', inviteId: id })) })
      await db.instance.create({ data: { slug: campaign, name: 'Local campaign plot', domainType: 'campaign', campaignRef: campaign } })
      await db.campaign.create({ data: { id: campaign, slug: campaign, name: 'Local campaign plot', createdBy: { connect: { id: player } }, instance: { connect: { slug: campaign } } } })
      // Native campaign and quest fixture, not a move or a fruit witness.
      await db.boardSave.create({ data: { board: 'council', collection: 'records', docId: campaign,
        data: { title: 'Local campaign plot', kind: 'research', barType: 'campaign', body: 'An existing test campaign plot' }, source: 'test-campaign' } })
      await db.workTicket.create({ data: { id: ticket, sourceKey: 'test:' + id, title: 'Local native quest', brief: 'Play actual carried seed',
        basis: { campaign: 'record:' + campaign }, lanes: ['chatgpt'], lane: 'chatgpt' } })
      session.playerId = player
      const award = await seedRoute.POST(post('', { quest: 'commons-first-forging', intention: 'A life with poignance' }))
      expect(award.status).toBe(201)
      const seedId: string = (await award.json()).seed.id
      const frame = 'bar:' + seedId
      const get = () => playRoute.GET(new Request(base + '/play?seedId=' + seedId))
      const say = async (digest: string, pick: string, campaignId?: string) => (await (await playRoute.POST(post('/play', { seedId, action: 'say', say: pick, digest, campaignId }))).json()).play as PlayAnswer
      const first = await (await get()).json()
      let play = await say(first.play.digest, 'plant', campaign)
      expect(play.refused).toBeUndefined()
      const show = { move: 'showUp', result: 'Local route made and used the seed', bar: seedId, frame, builds: ['bar:' + seedId], shows: [base + '/play?seedId=' + seedId], reached: 'picked', skipped: [{ move: 'cleanUp', reason: 'No block in qualification fixture' }, { move: 'growUp', reason: 'No new capability required in qualification fixture' }] }
      expect((await log(show)).ok).toBe(false)
      expect(await db.fruitMoveWitness.count({ where: { sourceBarId: seedId } })).toBe(0)
      const wake = await log({ move: 'wakeUp', result: 'Read owned planted seed', frame, parentFrame: 'root', cites: ['bar:' + seedId, 'ticket:' + ticket] })
      expect(wake.ok, wake.raw).toBe(true)
      const open = await log({ move: 'openUp', result: 'Choose existing plot', frame, unpacking: {
        q1: { answer: 'A life with poignance', sources: ['ticket:' + ticket] }, q2: [{ feeling: 'Peace', origin: 'reported' }],
        q3: { answer: 'The seed needs tending', sources: ['ticket:' + ticket] }, q4: [{ feeling: 'Anxiety', origin: 'reported' }],
        q5: [{ feeling: 'Peace', logic: 'Tend it' }, { feeling: 'Anxiety', logic: 'A plot exists' }], q6: { answer: 'None' }
      }, plot: { domain: 'SKILLFUL_ORGANIZING', campaign: 'record:' + campaign }, options: [{ option: 'Use existing plot', state: 'offered', why: 'It carries this seed' }] })
      expect(open.ok, open.raw).toBe(true)
      const early = await log(show)
      expect(early.ok, early.raw).toBe(false)
      expect(early.raw).toContain('Complete the native cultivation')
      for (const pick of ['q1: A life with poignance', 'q2: poignance', 'q4: apathy', 'earth_water', '1: noticed progress', '1']) {
        const reload = (await (await get()).json()).play
        expect(reload.digest).toBe(play.digest)
        play = await say(reload.digest, pick)
        expect(play.refused).toBeUndefined()
      }
      expect(play.phase).toBe('refined')
      expect(await db.fruitMoveWitness.count({ where: { sourceBarId: seedId } })).toBe(0)
      const foreign = await log(show, other)
      expect(foreign.ok, foreign.raw).toBe(false)
      // Refused for whose seed it is, not for a field the record left out.
      expect(foreign.raw).not.toContain('(builds)')
      const picked = await log(show)
      expect(picked.ok, picked.raw).toBe(true)
      expect(picked.data.fruitSource).toBe(picked.data.docId)
      const moveRecordId = picked.data.fruitSource
      expect(await db.fruitMoveWitness.findUnique({ where: { moveRecordId } })).toMatchObject({ ticketId: ticket, sourceBarId: seedId, ownerPlayerId: player })
      const fruitURL = 'https://local.invalid/api/between/fruit'
      const accept = () => fruitRoute.POST(new NextRequest(fruitURL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ moveRecordId }) }))
      session.playerId = other
      expect((await accept()).status).toBe(422)
      session.playerId = player
      const firstFruit = await accept()
      expect(firstFruit.status).toBe(201)
      const accepted = await firstFruit.json()
      expect(accepted).toMatchObject({ replayed: false, receipt: { sourceBarId: seedId, ownerPlayerId: player } })
      const readFruit = () => fruitRoute.GET(new NextRequest(fruitURL + '?id=' + accepted.receipt.id))
      const stored = await readFruit()
      expect(stored.status).toBe(200)
      expect(await stored.json()).toMatchObject({ id: accepted.receipt.id, sourceBarId: seedId, ownerPlayerId: player })
      session.playerId = other
      expect((await readFruit()).status).toBe(404)
      session.playerId = player
      const repeated = await accept()
      expect(repeated.status).toBe(200)
      expect(await repeated.json()).toMatchObject({ replayed: true, receipt: { id: accepted.receipt.id } })
      expect((await log(show)).data.fruitSource).toBe(moveRecordId)
      expect(await db.fruitReceipt.count({ where: { sourceBarId: seedId } })).toBe(1)
    } finally {
      await db.$disconnect()
      session.playerId = null
      vi.unstubAllEnvs()
    }
  }, 30_000)
})
