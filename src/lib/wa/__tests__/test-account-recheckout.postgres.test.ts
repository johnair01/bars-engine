import type { NextRequest } from 'next/server'
import { randomUUID } from 'node:crypto'
import { afterAll, describe, expect, it, vi } from 'vitest'

// Fixture-only, real local PostgreSQL. No browser play, game advancement, or production data.
const browser = vi.hoisted(() => ({ cookie: '', writes: 0 }))
vi.mock('next/headers', () => ({ cookies: async () => ({
  set: (cookie: { value: string }) => { browser.cookie = cookie.value; browser.writes++ },
  get: () => browser.cookie ? { value: browser.cookie } : undefined,
}) }))
vi.mock('@/lib/wa/config', () => ({ WA_ADMIN_API_TOKEN: 'local-recheckout-fixture' }))
vi.mock('@/lib/db', async () => {
  const { PrismaClient } = await import('@prisma/client')
  return { db: new PrismaClient() }
})
import { db } from '@/lib/db'
import { createDisposableTestPlayer, deleteDisposableTestPlayer, reissueDisposableTestPlayer } from '../test-account-checkout'
import { GET as redeem } from '@/app/api/wa/test-accounts/sign-in/route'
import { GET as checkout } from '@/app/api/wa/test-accounts/checkout/route'
import { verifyPlayerSession } from '@/lib/player-session'

const enabled = process.env.BARS_TEST_PLAYER_RECHECKOUT_DB_TEST === '1'
const origin = 'https://local-recheckout.example.test'
const request = (url: string) => ({ nextUrl: new URL(url) }) as NextRequest
afterAll(async () => { if (enabled) await db.$disconnect() })

describe.skipIf(!enabled)('same-player recheckout on a disposable PostgreSQL database', () => {
  it('preserves retained BAR, tilled soil, player, starter pack and invite; rejects mismatches, old links and replay races', async () => {
    const u = new URL(process.env.DATABASE_URL ?? '')
    if (!['127.0.0.1', 'localhost', '[::1]'].includes(u.hostname)) throw Error('Local database only')
    vi.stubEnv('PLAYER_SESSION_SECRET', 'local-fixture-only-not-a-real-secret')
    const ownerId = randomUUID() + '-owner'
    const actor = await createDisposableTestPlayer(origin)
    const foreign = await createDisposableTestPlayer(origin)
    const homeId = randomUUID()
    const barId = randomUUID()
    const exact = { email: actor.email, playerId: actor.playerId }
    const issue = () => reissueDisposableTestPlayer(origin, actor.email, actor.playerId, ownerId)
    const account = () => db.account.findUniqueOrThrow({ where: { email: actor.email } })
    const originalAccount = await account()
    const foreignAccount = await db.account.findUniqueOrThrow({ where: { email: foreign.email } })
    const player = await db.player.findUniqueOrThrow({ where: { id: actor.playerId } })
    const readState = async () => ({
      player: await db.player.findUniqueOrThrow({ where: { id: actor.playerId } }),
      invite: await db.invite.findUniqueOrThrow({ where: { id: player.inviteId } }),
      starter: await db.starterPack.findUniqueOrThrow({ where: { playerId: actor.playerId } }),
      bar: await db.customBar.findUniqueOrThrow({ where: { id: barId } }),
      home: await db.betweenGarden.findUniqueOrThrow({ where: { id: homeId } }),
      farm: await db.betweenPrivate.findUniqueOrThrow({ where: { gardenId_playerId_key: { gardenId: homeId, playerId: actor.playerId, key: 'farm' } } }),
    })
    try {
      await db.customBar.create({ data: { id: barId, creatorId: actor.playerId, title: 'Fixture quest', description: 'Fixture only', type: 'quest', visibility: 'private', status: 'seed' } })
      await db.betweenGarden.create({ data: { id: homeId, startedById: actor.playerId, inviteToken: homeId, data: { kind: 'home' } } })
      await db.betweenPrivate.create({ data: {
        gardenId: homeId, playerId: actor.playerId, key: 'farm',
        data: { firstEntryAt: '2026-12-29', mana: 25, slots: { '153': { state: 'tilled', clearedAt: '2026-12-29', plant: null } }, harvests: [] },
      } })
      const initial = await readState()
      expect(await reissueDisposableTestPlayer(origin, actor.email, foreign.playerId, ownerId)).toBeNull()
      expect(await reissueDisposableTestPlayer(origin, foreign.email, actor.playerId, ownerId)).toBeNull()
      expect((await account()).passwordHash).toBe(originalAccount.passwordHash)
      await db.account.update({ where: { email: actor.email }, data: { emailVerifiedAt: new Date() } })
      expect(await issue()).toBeNull()
      await db.account.update({ where: { email: actor.email }, data: { emailVerifiedAt: null } })
      await db.invite.update({ where: { id: player.inviteId }, data: { uses: 2 } })
      expect(await issue()).toBeNull()
      await db.invite.update({ where: { id: player.inviteId }, data: { uses: 1 } })
      const extra = await db.player.create({ data: { accountId: player.accountId, inviteId: player.inviteId, name: 'Ambiguous fixture', contactType: 'email', contactValue: homeId + '@fixture.invalid' } })
      try { expect(await issue()).toBeNull() } finally { await db.player.delete({ where: { id: extra.id } }) }
      expect(await db.auditLog.count({ where: { actorAdminId: ownerId, action: 'WA_TEST_PLAYER_RECHECKOUT' } })).toBe(0)
      expect((await account()).passwordHash).toBe(originalAccount.passwordHash)

      const first = await issue()
      expect(first).toMatchObject(exact)
      const second = await issue()
      expect(second).toMatchObject(exact)
      expect((await account()).passwordHash).not.toBe(originalAccount.passwordHash)
      browser.cookie = ''
      browser.writes = 0
      expect((await redeem(request(actor.signInUrl))).status).toBe(404)
      expect((await redeem(request(first!.signInUrl))).status).toBe(404)
      expect(browser.writes).toBe(0)
      const race = await Promise.all([redeem(request(second!.signInUrl)), redeem(request(second!.signInUrl))])
      expect(race.map(r => r.status).sort()).toEqual([303, 404])
      expect(browser.writes).toBe(1)
      expect(verifyPlayerSession(browser.cookie)).toBe(actor.playerId)
      const receipt = await checkout()
      expect(receipt.status).toBe(200)
      expect(await receipt.json()).toMatchObject({ ok: true, ...exact })
      expect((await redeem(request(second!.signInUrl))).status).toBe(404)
      expect(await readState()).toEqual(initial)
      expect(await db.account.findUniqueOrThrow({ where: { email: foreign.email } })).toEqual(foreignAccount)
      const audits = await db.auditLog.findMany({ where: { actorAdminId: ownerId, action: 'WA_TEST_PLAYER_RECHECKOUT' } })
      expect(audits).toHaveLength(2)
      for (const audit of audits) {
        expect(audit.targetId).toBe(actor.playerId)
        expect(JSON.parse(audit.payloadJson!)).toEqual({ email: actor.email, expiresInSeconds: 300 })
      }
    } finally {
      browser.cookie = ''
      await db.auditLog.deleteMany({ where: { actorAdminId: ownerId } })
      await db.betweenGarden.deleteMany({ where: { id: homeId } })
      await db.customBar.deleteMany({ where: { id: barId } })
      await deleteDisposableTestPlayer(actor.email)
      await deleteDisposableTestPlayer(foreign.email)
      vi.unstubAllEnvs()
    }
  }, 30000)
})
