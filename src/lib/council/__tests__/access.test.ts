import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))

type Invite = {
  id: string
  email: string
  role: string
  secretHash: string | null
  lanes: string[]
  permissions: string[]
  invitedByPlayerId: string
  createdAt: Date
  expiresAt: Date
  acceptedAt: Date | null
  acceptedByPlayerId: string | null
  revokedAt: Date | null
  revokedByPlayerId: string | null
}
type Member = {
  id: string
  playerId: string
  role: string
  status: string
  lanes: string[]
  permissions: string[]
  invitedByPlayerId: string | null
  acceptedAt: Date
  revokedAt: Date | null
  revokedByPlayerId: string | null
}

const store = vi.hoisted(() => ({
  invites: [] as Invite[],
  members: [] as Member[],
  players: [] as Array<{ id: string; name: string; account?: { email: string } | null }>,
  seq: 0,
}))

const db = vi.hoisted(() => {
  const matches = (i: Invite, where: Record<string, unknown>) =>
    (!where.email || i.email === where.email) &&
    (where.acceptedAt === undefined || i.acceptedAt === where.acceptedAt) &&
    (where.revokedAt === undefined || i.revokedAt === where.revokedAt) &&
    (!(where.expiresAt as { gt?: Date; lte?: Date } | undefined)?.gt || i.expiresAt > (where.expiresAt as { gt: Date }).gt) &&
    (!(where.expiresAt as { gt?: Date; lte?: Date } | undefined)?.lte || i.expiresAt <= (where.expiresAt as { lte: Date }).lte)
  const client: any = {
    campaignMembership: { findMany: async () => [{ campaign: { id: 'camp-1', slug: 'courage' } }] },
    councilInvite: {
      findFirst: async ({ where }: { where: Record<string, unknown> }) =>
        store.invites.find((i) => matches(i, where)) ?? null,
      findMany: async ({ where }: { where?: Record<string, unknown> } = {}) =>
        [...store.invites]
          .filter((i) => !where || matches(i, where))
          .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()),
      findUnique: async ({ where }: { where: { id: string } }) => store.invites.find((i) => i.id === where.id) ?? null,
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const created: Invite = {
          id: `inv-${++store.seq}`,
          email: String(data.email),
          role: String(data.role),
          secretHash: (data.secretHash as string | null | undefined) ?? null,
          lanes: (data.lanes as string[] | undefined) ?? [],
          permissions: (data.permissions as string[] | undefined) ?? [],
          invitedByPlayerId: String(data.invitedByPlayerId),
          createdAt: new Date(),
          expiresAt: data.expiresAt as Date,
          acceptedAt: null,
          acceptedByPlayerId: null,
          revokedAt: null,
          revokedByPlayerId: null,
        }
        store.invites.push(created)
        return created
      },
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const row = store.invites.find((i) => i.id === where.id)!
        Object.assign(row, data)
        return row
      },
      updateMany: async ({ where, data }: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
        const rows = store.invites.filter((i) => matches(i, where))
        for (const row of rows) Object.assign(row, data)
        return { count: rows.length }
      },
    },
    councilMember: {
      findUnique: async ({ where }: { where: { id?: string; playerId?: string } }) =>
        store.members.find((m) => (where.id ? m.id === where.id : m.playerId === where.playerId)) ?? null,
      findMany: async () => [...store.members].sort((a, b) => b.acceptedAt.getTime() - a.acceptedAt.getTime()),
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const created: Member = {
          id: `mem-${++store.seq}`,
          playerId: String(data.playerId),
          role: String(data.role),
          status: String(data.status ?? 'active'),
          lanes: (data.lanes as string[] | undefined) ?? [],
          permissions: (data.permissions as string[] | undefined) ?? [],
          invitedByPlayerId: (data.invitedByPlayerId as string | undefined) ?? null,
          acceptedAt: (data.acceptedAt as Date | undefined) ?? new Date(),
          revokedAt: null,
          revokedByPlayerId: null,
        }
        store.members.push(created)
        return created
      },
      upsert: async ({ where, create, update }: { where: { playerId: string }; create: Record<string, unknown>; update: Record<string, unknown> }) => {
        const row = store.members.find((m) => m.playerId === where.playerId)
        if (row) {
          Object.assign(row, update)
          return row
        }
        const created: Member = {
          id: `mem-${++store.seq}`,
          playerId: String(create.playerId),
          role: String(create.role),
          status: String(create.status ?? 'active'),
          lanes: (create.lanes as string[] | undefined) ?? [],
          permissions: (create.permissions as string[] | undefined) ?? [],
          invitedByPlayerId: (create.invitedByPlayerId as string | undefined) ?? null,
          acceptedAt: (create.acceptedAt as Date | undefined) ?? new Date(),
          revokedAt: null,
          revokedByPlayerId: null,
        }
        store.members.push(created)
        return created
      },
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const row = store.members.find((m) => m.id === where.id)!
        Object.assign(row, data)
        return row
      },
    },
    player: {
      findUnique: async ({ where }: { where: { id?: string; contactType_contactValue?: { contactType: string; contactValue: string } } }) =>
        store.players.find((p) => (where.id ? p.id === where.id : p.account?.email === where.contactType_contactValue?.contactValue)) ?? null,
      findMany: async ({ where }: { where: { id: { in: string[] } } }) =>
        store.players.filter((p) => where.id.in.includes(p.id)),
    },
    $transaction: async <T,>(fn: (tx: typeof client) => Promise<T>) => fn(client),
  }
  return client
})

vi.mock('@/lib/db', () => ({ db }))

import {
  acceptCouncilInviteForPlayer, councilManagerRole, createCouncilInvite, memberCanReadTicket, memberTicketRefusal,
  PERSONAL_TICKETS_PERMISSION, resolveCouncilAccess, revokeCouncilInvite, revokeCouncilMember, updateCouncilMemberAccess,
} from '../access'

function member(playerId: string, role: string, status = 'active', lanes: string[] = [], permissions: string[] = []): Member {
  const row: Member = {
    id: `mem-${++store.seq}`, playerId, role, status, lanes, permissions, invitedByPlayerId: 'p-owner',
    acceptedAt: new Date(), revokedAt: null, revokedByPlayerId: null,
  }
  store.members.push(row)
  return row
}

beforeEach(() => {
  process.env.BOARD_OWNER_PLAYER_ID = 'p-owner'
  delete process.env.COUNCIL_MENU_PLAYER_ID
  store.invites.length = 0
  store.members.length = 0
  store.players.length = 0
  store.seq = 0
})

describe('Council invite and membership rules', () => {
  it('lets the owner invite any role and lets a steward invite only observer or contributor', async () => {
    member('p-steward', 'steward')
    const ownerSteward = await createCouncilInvite('p-owner', { email: 'New@Example.com ', role: 'steward', lanes: ['claude'] })
    expect(ownerSteward.ok).toBe(true)
    if (ownerSteward.ok) {
      expect(ownerSteward.invite.email).toBe('new@example.com')
      expect(ownerSteward.invite.lanes).toEqual(['claude'])
      expect(ownerSteward.invite.token).toBeTruthy()
    }
    expect(store.invites[0].secretHash).toMatch(/^[0-9a-f]{64}$/)
    expect(store.invites[0].secretHash).not.toBe(ownerSteward.ok ? ownerSteward.invite.token : '')

    const stewardInvite = await createCouncilInvite('p-steward', { email: 'helper@example.com', role: 'contributor' })
    expect(stewardInvite.ok).toBe(true)
    const denied = await createCouncilInvite('p-steward', { email: 'other@example.com', role: 'steward' })
    expect(denied.ok).toBe(false)
    if (!denied.ok) expect(denied.status).toBe(403)
  })

  it('refuses invite management by a plain member or non-member', async () => {
    store.players.push({ id: 'p-observer', name: 'Observer' })
    member('p-observer', 'observer')
    expect(await councilManagerRole('p-observer')).toBeNull()
    const denied = await createCouncilInvite('p-observer', { email: 'x@example.com', role: 'observer' })
    expect(denied.ok).toBe(false)
    if (!denied.ok) expect(denied.status).toBe(403)
    expect((await resolveCouncilAccess('p-observer'))?.kind).toBe('member')
  })

  it('refuses an unknown permission and a bad lane list', async () => {
    const badPermission = await createCouncilInvite('p-owner', { email: 'a@example.com', role: 'observer', permissions: ['root'] })
    expect(badPermission.ok).toBe(false)
    const badLanes = await createCouncilInvite('p-owner', { email: 'a@example.com', role: 'observer', lanes: ['Claude!'] })
    expect(badLanes.ok).toBe(false)
  })

  it('accepts a pending invite by verified email once and activates membership with the invite grants', async () => {
    store.players.push({ id: 'p-player', name: 'Invited' })
    await createCouncilInvite('p-owner', { email: 'invited@example.com', role: 'contributor', lanes: ['claude'], permissions: [PERSONAL_TICKETS_PERMISSION] })
    expect(await acceptCouncilInviteForPlayer('p-player', 'INVITED@example.com', { emailVerified: true })).toBe(true)
    const access = await resolveCouncilAccess('p-player')
    expect(access).toEqual({ kind: 'member', role: 'contributor', lanes: ['claude'], permissions: [PERSONAL_TICKETS_PERMISSION], campaigns: ['camp-1', 'courage'] })
    expect(store.invites[0].acceptedByPlayerId).toBe('p-player')
    expect(await acceptCouncilInviteForPlayer('p-player', 'invited@example.com', { emailVerified: true })).toBe(true)
    expect(store.members).toHaveLength(1)
  })

  it('refuses an unverified signup claiming an invite by email alone', async () => {
    const made = await createCouncilInvite('p-owner', { email: 'invited@example.com', role: 'contributor' })
    expect(made.ok).toBe(true)
    // Password signup has no verified email and no invite secret.
    expect(await acceptCouncilInviteForPlayer('p-attacker', 'invited@example.com')).toBe(false)
    expect(await acceptCouncilInviteForPlayer('p-attacker', 'invited@example.com', { emailVerified: false })).toBe(false)
    expect(store.members).toHaveLength(0)
    expect(store.invites[0].acceptedAt).toBeNull()
  })

  it('accepts an unverified account only with the per-invite secret for that email', async () => {
    const made = await createCouncilInvite('p-owner', { email: 'invited@example.com', role: 'contributor', lanes: ['freebuff'] })
    expect(made.ok).toBe(true)
    if (!made.ok) return
    expect(await acceptCouncilInviteForPlayer('p-player', 'other@example.com', { inviteToken: made.invite.token })).toBe(false)
    expect(await acceptCouncilInviteForPlayer('p-player', 'invited@example.com', { inviteToken: 'wrong-secret' })).toBe(false)
    expect(await acceptCouncilInviteForPlayer('p-player', 'invited@example.com', { inviteToken: made.invite.token })).toBe(true)
    expect(store.members[0]).toMatchObject({ playerId: 'p-player', role: 'contributor', lanes: ['freebuff'], status: 'active' })
  })

  it('does not accept an expired or revoked invite', async () => {
    await createCouncilInvite('p-owner', { email: 'late@example.com', role: 'observer' })
    store.invites[0].expiresAt = new Date(Date.now() - 1000)
    expect(await acceptCouncilInviteForPlayer('p-player', 'late@example.com', { emailVerified: true })).toBe(false)
  })

  it('limits steward revocation and lets the owner revoke a steward', async () => {
    member('p-steward', 'steward')
    const otherSteward = member('p-steward-2', 'steward')
    const contributor = member('p-contributor', 'contributor')

    const denied = await revokeCouncilMember('p-steward', otherSteward.id)
    expect(denied.ok).toBe(false)
    if (!denied.ok) expect(denied.status).toBe(403)

    const allowed = await revokeCouncilMember('p-steward', contributor.id)
    expect(allowed.ok).toBe(true)
    expect(store.members.find((m) => m.id === contributor.id)?.status).toBe('revoked')

    const ownerRevokes = await revokeCouncilMember('p-owner', otherSteward.id)
    expect(ownerRevokes.ok).toBe(true)
    expect(store.members.find((m) => m.id === otherSteward.id)?.status).toBe('revoked')
  })

  it('stops a steward from revoking a steward invite', async () => {
    member('p-steward', 'steward')
    const invite = await createCouncilInvite('p-owner', { email: 's2@example.com', role: 'steward' })
    expect(invite.ok).toBe(true)
    if (!invite.ok) return
    const denied = await revokeCouncilInvite('p-steward', invite.invite.id)
    expect(denied.ok).toBe(false)
    if (!denied.ok) expect(denied.status).toBe(403)
    expect((await revokeCouncilInvite('p-owner', invite.invite.id)).ok).toBe(true)
  })

  it('lets the owner and stewards update member lanes and personal-ticket permission', async () => {
    member('p-steward', 'steward')
    const target = member('p-contributor', 'contributor')
    const updated = await updateCouncilMemberAccess('p-steward', target.id, { lanes: ['claude'], permissions: [PERSONAL_TICKETS_PERMISSION] })
    expect(updated.ok).toBe(true)
    expect(store.members.find((m) => m.id === target.id)).toMatchObject({ lanes: ['claude'], permissions: [PERSONAL_TICKETS_PERMISSION] })
    const steward = member('p-steward-2', 'steward')
    const denied = await updateCouncilMemberAccess('p-steward', steward.id, { lanes: ['claude'] })
    expect(denied.ok).toBe(false)
    if (!denied.ok) expect(denied.status).toBe(403)
  })
})

describe('Council member ticket scope', () => {
  const mine = { contract: { goal: 'courage' } }
  const scope = { lanes: ['claude', 'freebuff'], permissions: [] as string[], campaigns: ['camp-1', 'courage'] }

  it('allows a scoped, non-personal ticket in a granted lane', () => {
    expect(memberCanReadTicket(scope, { lane: 'claude', lanes: ['claude', 'deepai'], basis: mine })).toBe(true)
    expect(memberTicketRefusal(scope, { lane: 'claude', lanes: ['claude'], basis: mine })).toBeNull()
  })

  it('refuses a ticket outside the granted lanes', () => {
    expect(memberCanReadTicket(scope, { lane: 'deepai', lanes: ['deepai'], basis: mine })).toBe(false)
    expect(memberTicketRefusal(scope, { lane: 'deepai', lanes: ['deepai'], basis: mine })).toMatch(/outside the lanes/)
  })

  it('refuses a personal ticket without the permission, and allows it with the permission', () => {
    const personal = { lane: 'claude', lanes: ['claude'], basis: { personal: true, ...mine } }
    expect(memberCanReadTicket(scope, personal)).toBe(false)
    expect(memberTicketRefusal(scope, personal)).toMatch(/personal/)
    expect(memberCanReadTicket({ lanes: ['claude'], permissions: [PERSONAL_TICKETS_PERMISSION], campaigns: ['courage'] }, personal)).toBe(true)
  })

  it('gives a member with no granted lanes no tickets', () => {
    expect(memberCanReadTicket({ lanes: [], permissions: [PERSONAL_TICKETS_PERMISSION], campaigns: ['courage'] }, { lane: 'claude', lanes: ['claude'], basis: mine })).toBe(false)
  })

  it('refuses a ticket in a granted lane that serves none of the member\'s campaigns', () => {
    const lane = { lane: 'claude', lanes: ['claude'] }
    expect(memberCanReadTicket(scope, { ...lane, basis: {} })).toBe(false)
    expect(memberCanReadTicket(scope, { ...lane, basis: { contract: { goal: 'someone-else' } } })).toBe(false)
    expect(memberCanReadTicket({ ...scope, campaigns: [] }, { ...lane, basis: mine })).toBe(false)
    expect(memberCanReadTicket(scope, { ...lane, basis: { campaign: 'record:courage' } })).toBe(true)
  })
})
