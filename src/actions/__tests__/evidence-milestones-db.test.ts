import { randomUUID } from 'node:crypto'
import { afterAll, describe, expect, it } from 'vitest'
import { PrismaClient } from '@prisma/client'

// This runs only on the disposable PostgreSQL service in fruit-receipt-qualification.yml.
// The workflow first removes the new columns, then applies the exact evidence milestone migration.
const url = process.env.FRUIT_DB_TEST_URL
const db = url ? new PrismaClient({ datasources: { db: { url } } }) : null
afterAll(async () => { await db?.$disconnect() })

describe.skipIf(!db)('evidence milestone migration on disposable PostgreSQL', () => {
  it('preserves numeric defaults and admits distinct condition keys without duplicating one campaign condition', async () => {
    if (!db) throw new Error('FRUIT_DB_TEST_URL is required')
    const suffix = randomUUID()
    const invite = await db.invite.create({ data: { token: `milestone-${suffix}` } })
    const owner = await db.player.create({ data: {
      id: `milestone-owner-${suffix}`, name: 'Milestone test owner',
      contactType: 'test', contactValue: `milestone-${suffix}`, inviteId: invite.id,
    } })
    const campaignRef = `milestone-campaign-${suffix}`
    try {
      const numeric = await db.campaignMilestone.create({ data: {
        campaignRef, title: 'Existing numeric milestone', proposedByPlayerId: owner.id,
      } })
      const anotherNumeric = await db.campaignMilestone.create({ data: {
        campaignRef, title: 'Another numeric milestone', proposedByPlayerId: owner.id,
      } })
      expect([numeric.milestoneKind, anotherNumeric.milestoneKind]).toEqual(['numeric', 'numeric'])
      const evidence = await db.campaignMilestone.create({ data: {
        campaignRef, title: 'One witnessed condition', proposedByPlayerId: owner.id,
        milestoneKind: 'evidence', conditionKey: 'one-owned-pick', custody: 'personal',
      } })
      expect(evidence).toMatchObject({ milestoneKind: 'evidence',
        conditionKey: 'one-owned-pick', custody: 'personal', lastFruitReceiptId: null })
      await expect(db.campaignMilestone.create({ data: {
        campaignRef, title: 'Duplicate condition', proposedByPlayerId: owner.id,
        milestoneKind: 'evidence', conditionKey: 'one-owned-pick', custody: 'personal',
      } })).rejects.toMatchObject({ code: 'P2002' })
      const otherCampaign = await db.campaignMilestone.create({ data: {
        campaignRef: `${campaignRef}-other`, title: 'Same condition in another campaign',
        proposedByPlayerId: owner.id, milestoneKind: 'evidence',
        conditionKey: 'one-owned-pick', custody: 'personal',
      } })
      expect(otherCampaign.conditionKey).toBe(evidence.conditionKey)
      expect(await db.campaignMilestone.count({ where: { campaignRef } })).toBe(3)
    } finally {
      await db.campaignMilestone.deleteMany({ where: { proposedByPlayerId: owner.id } })
      await db.player.delete({ where: { id: owner.id } })
      await db.invite.delete({ where: { id: invite.id } })
    }
  })
})
