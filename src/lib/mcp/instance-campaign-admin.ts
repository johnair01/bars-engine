import { z } from 'zod'
import { db } from '@/lib/db'
import { createCampaignForActor } from '@/lib/campaign/create-draft'
import type { Principal, ToolResult } from '@/lib/mcp/council-route-core'

const identifier = z.string().trim().min(1).max(128)
const readInput = z.strictObject({ id: identifier })
const listInput = z.strictObject({ limit: z.number().int().min(1).max(50).optional() })
const draftInput = z.strictObject({
  instanceId: identifier,
  name: z.string().trim().min(1).max(200),
  slug: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(128),
  description: z.string().max(4000).optional(),
  parentCampaignId: identifier.nullable().optional(),
})
const worldInput = z.strictObject({ id: identifier, expectedUpdatedAt: z.string().min(1).max(64) })

const reply = (value: unknown, isError = false): ToolResult => ({
  content: [{ type: 'text', text: JSON.stringify(value) }], isError,
})

/** Game admin OAuth only: a board token or invited member must not enumerate private memberships. */
export async function instanceCampaignAdminRead(
  name: string, args: Record<string, unknown>, who: Principal,
): Promise<ToolResult> {
  if (who.via !== 'oauth' || who.access !== 'admin')
    return reply({ error: 'An authenticated Council admin is required' }, true)

  try {
    const gameAdmin = await db.playerRole.findFirst({
      where: { playerId: who.playerId, role: { key: 'admin' } }, select: { id: true },
    })
    if (!gameAdmin) return reply({ error: 'Game admin role required' }, true)
    if (name === 'list_instances_admin') {
      const parsed = listInput.safeParse(args)
      if (!parsed.success) return reply({ error: 'Invalid list input' }, true)
      const instances = await db.instance.findMany({
        orderBy: [{ slug: 'asc' }], take: parsed.data.limit ?? 50,
        select: { id: true, slug: true, name: true, domainType: true, isEventMode: true, updatedAt: true },
      })
      return reply({ instances })
    }
    if (name === 'read_instance_admin') {
      const parsed = readInput.safeParse(args)
      if (!parsed.success) return reply({ error: 'Invalid instance id' }, true)
      const instance = await db.instance.findFirst({
        where: { OR: [{ id: parsed.data.id }, { slug: parsed.data.id }] },
        select: {
          id: true, slug: true, name: true, domainType: true, isEventMode: true,
          sourceInstanceId: true, parentInstanceId: true, linkedInstanceId: true,
          spatialMapId: true, campaignRef: true, updatedAt: true,
          campaigns: { select: { id: true, slug: true, name: true, status: true, parentCampaignId: true }, orderBy: { slug: 'asc' } },
          _count: { select: { memberships: true, childInstances: true, instancesLinkedToMe: true } },
        },
      })
      return instance ? reply({ instance }) : reply({ error: 'Instance not found' }, true)
    }
    if (name === 'read_campaign_admin') {
      const parsed = readInput.safeParse(args)
      if (!parsed.success) return reply({ error: 'Invalid campaign id' }, true)
      const campaign = await db.campaign.findFirst({
        where: { OR: [{ id: parsed.data.id }, { slug: parsed.data.id }] },
        select: {
          id: true, slug: true, name: true, status: true, instanceId: true,
          parentCampaignId: true, allyshipDomain: true, updatedAt: true,
          _count: { select: { memberships: true, childCampaigns: true } },
        },
      })
      return campaign ? reply({ campaign }) : reply({ error: 'Campaign not found' }, true)
    }
    if (name === 'create_draft_campaign_admin') {
      const parsed = draftInput.safeParse(args)
      if (!parsed.success) return reply({ error: 'Invalid draft Campaign input' }, true)
      const input = parsed.data
      const existing = await db.campaign.findUnique({
        where: { slug: input.slug },
        select: { id: true, instanceId: true, name: true, description: true, parentCampaignId: true, createdById: true, status: true },
      })
      if (existing) {
        if (existing.createdById !== who.playerId || existing.instanceId !== input.instanceId || existing.name !== input.name ||
            existing.description !== (input.description?.trim() || null) ||
            existing.parentCampaignId !== (input.parentCampaignId ?? null))
          return reply({ error: 'Campaign slug already belongs to a different identity' }, true)
        if (existing.status !== 'DRAFT') return reply({ error: 'Campaign already exists outside DRAFT' }, true)
        return reply({ campaignId: existing.id, slug: input.slug, replayed: true })
      }
      const result = await createCampaignForActor(input, who.playerId)
      return 'error' in result ? reply({ error: result.error }, true)
        : reply({ campaignId: result.campaignId, slug: result.slug, replayed: false })
    }
    if (name === 'classify_world_instance_admin') {
      const parsed = worldInput.safeParse(args)
      if (!parsed.success) return reply({ error: 'Invalid world classification input' }, true)
      const expected = new Date(parsed.data.expectedUpdatedAt)
      if (!Number.isFinite(expected.getTime()) || expected.toISOString() !== parsed.data.expectedUpdatedAt)
        return reply({ error: 'expectedUpdatedAt must be an exact UTC ISO timestamp' }, true)
      const current = await db.instance.findUnique({
        where: { id: parsed.data.id },
        select: { id: true, slug: true, domainType: true, updatedAt: true },
      })
      if (!current) return reply({ error: 'Instance not found' }, true)
      if (current.domainType === 'world')
        return reply({ instance: current, replayed: true })
      if (current.updatedAt.getTime() !== expected.getTime())
        return reply({ error: 'Stale Instance version; read it again' }, true)
      const result = await db.instance.updateMany({
        where: { id: current.id, updatedAt: expected }, data: { domainType: 'world' },
      })
      if (result.count !== 1) return reply({ error: 'Concurrent Instance change; read it again' }, true)
      const instance = await db.instance.findUnique({
        where: { id: current.id }, select: { id: true, slug: true, domainType: true, updatedAt: true },
      })
      return reply({ instance, replayed: false })
    }
    return reply({ error: 'Unknown administration tool' }, true)
  } catch {
    return reply({ error: 'Administration read unavailable' }, true)
  }
}
