import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))

type Account = { id: string; email: string; passwordHash: string | null; emailVerifiedAt: Date | null; createdAt: Date }
type Player = {
  id: string
  accountId: string | null
  name: string
  contactType: string
  contactValue: string
  onboardingMode: string | null
  inviteId?: string
  createdAt: Date
}
type Identity = {
  id: string
  accountId: string
  provider: string
  providerAccountId: string
  email: string
  emailVerified: boolean
}
type Invite = {
  id: string
  email: string
  role: string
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
  invitedByPlayerId: string | null
  acceptedAt: Date
  revokedAt: Date | null
  revokedByPlayerId: string | null
}

const store = vi.hoisted(() => ({
  accounts: [] as Account[],
  players: [] as Player[],
  identities: [] as Identity[],
  invites: [] as Invite[],
  members: [] as Member[],
  seq: 0,
  failInviteLookup: false,
}))

function playersFor(accountId: string): Player[] {
  return store.players
    .filter((p) => p.accountId === accountId)
    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
}

const db = vi.hoisted(() => {
  const client: any = {
    account: {
      findUnique: async ({ where, include }: { where: { id?: string; email?: string }; include?: unknown }) => {
        const row = store.accounts.find((a) => (where.id ? a.id === where.id : a.email === where.email))
        if (!row) return null
        return include ? { ...row, players: playersFor(row.id) } : { ...row }
      },
      create: async ({ data, include }: { data: { email: string; passwordHash?: string | null; emailVerifiedAt?: Date | null }; include?: unknown }) => {
        const row: Account = {
          id: `acc-${++store.seq}`,
          email: data.email,
          passwordHash: data.passwordHash ?? null,
          emailVerifiedAt: data.emailVerifiedAt ?? null,
          createdAt: new Date(),
        }
        store.accounts.push(row)
        return include ? { ...row, players: [] } : { ...row }
      },
      update: async ({ where, data, include }: { where: { id: string }; data: Record<string, unknown>; include?: unknown }) => {
        const row = store.accounts.find((a) => a.id === where.id)!
        Object.assign(row, data)
        return include ? { ...row, players: playersFor(row.id) } : { ...row }
      },
    },
    player: {
      findUnique: async ({
        where,
      }: {
        where: { id?: string; contactType_contactValue?: { contactType: string; contactValue: string } }
      }) => {
        if (where.id) return store.players.find((p) => p.id === where.id) ?? null
        const key = where.contactType_contactValue
        if (!key) return null
        return (
          store.players.find((p) => p.contactType === key.contactType && p.contactValue === key.contactValue) ?? null
        )
      },
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const row = store.players.find((p) => p.id === where.id)!
        Object.assign(row, data)
        return row
      },
    },
    oAuthIdentity: {
      findUnique: async ({
        where,
      }: {
        where:
          | { provider_providerAccountId: { provider: string; providerAccountId: string } }
          | { accountId_provider: { accountId: string; provider: string } }
      }) => {
        if ('provider_providerAccountId' in where) {
          const key = where.provider_providerAccountId
          return (
            store.identities.find(
              (i) => i.provider === key.provider && i.providerAccountId === key.providerAccountId,
            ) ?? null
          )
        }
        const key = where.accountId_provider
        return (
          store.identities.find((i) => i.accountId === key.accountId && i.provider === key.provider) ?? null
        )
      },
      create: async ({ data }: { data: Omit<Identity, 'id'> }) => {
        const row: Identity = { id: `oid-${++store.seq}`, ...data }
        store.identities.push(row)
        return row
      },
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const row = store.identities.find((i) => i.id === where.id)!
        Object.assign(row, data)
        return row
      },
    },
    invite: {
      create: async ({
        data,
        include,
      }: {
        data: { token: string; status: string; usedAt: Date; players?: { create: Record<string, unknown> } }
        include?: { players?: boolean }
      }) => {
        const row: Invite = {
          id: `inv-${++store.seq}`,
          email: '',
          role: '',
          invitedByPlayerId: '',
          createdAt: new Date(),
          expiresAt: new Date(),
          acceptedAt: null,
          acceptedByPlayerId: null,
          revokedAt: null,
          revokedByPlayerId: null,
        }
        store.invites.push(row)
        const players: Player[] = []
        if (data.players?.create) {
          const p = data.players.create as Record<string, unknown>
          const player: Player = {
            id: `p-${++store.seq}`,
            accountId: (p.accountId as string | null) ?? null,
            name: String(p.name),
            contactType: String(p.contactType),
            contactValue: String(p.contactValue),
            onboardingMode: (p.onboardingMode as string | null) ?? null,
            inviteId: row.id,
            createdAt: new Date(),
          }
          store.players.push(player)
          players.push(player)
        }
        return include?.players ? { ...row, players } : row
      },
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const row = store.invites.find((i) => i.id === where.id)!
        Object.assign(row, data)
        return row
      },
    },
    councilInvite: {
      findFirst: async ({ where }: { where: Record<string, unknown> }) => {
        if (store.failInviteLookup) throw new Error('invite lookup failed')
        return (
          store.invites.find(
            (i) =>
              (!where.email || i.email === where.email) &&
              (where.acceptedAt === undefined || i.acceptedAt === where.acceptedAt) &&
              (where.revokedAt === undefined || i.revokedAt === where.revokedAt) &&
              (!(where.expiresAt as { gt?: Date } | undefined)?.gt ||
                i.expiresAt > (where.expiresAt as { gt: Date }).gt),
          ) ?? null
        )
      },
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const row = store.invites.find((i) => i.id === where.id)!
        Object.assign(row, data)
        return row
      },
    },
    councilMember: {
      findUnique: async ({ where }: { where: { playerId?: string; id?: string } }) =>
        store.members.find((m) => (where.id ? m.id === where.id : m.playerId === where.playerId)) ?? null,
      upsert: async ({
        where,
        create,
        update,
      }: {
        where: { playerId: string }
        create: Record<string, unknown>
        update: Record<string, unknown>
      }) => {
        const existing = store.members.find((m) => m.playerId === where.playerId)
        if (existing) {
          Object.assign(existing, update)
          return existing
        }
        const row: Member = {
          id: `mem-${++store.seq}`,
          playerId: String(create.playerId),
          role: String(create.role),
          status: String(create.status ?? 'active'),
          invitedByPlayerId: (create.invitedByPlayerId as string | undefined) ?? null,
          acceptedAt: (create.acceptedAt as Date | undefined) ?? new Date(),
          revokedAt: null,
          revokedByPlayerId: null,
        }
        store.members.push(row)
        return row
      },
    },
    $transaction: async <T,>(fn: (tx: typeof client) => Promise<T>) => fn(client),
  }
  return client
})

vi.mock('@/lib/db', () => ({ db }))

import { findOrCreateOAuthPlayer } from '../oauth-users'

function seedInvite(email: string, role = 'contributor'): Invite {
  const invite: Invite = {
    id: `inv-${++store.seq}`,
    email,
    role,
    invitedByPlayerId: 'p-owner',
    createdAt: new Date(Date.now() - 1000),
    expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
    acceptedAt: null,
    acceptedByPlayerId: null,
    revokedAt: null,
    revokedByPlayerId: null,
  }
  store.invites.push(invite)
  return invite
}

beforeEach(() => {
  store.accounts.length = 0
  store.players.length = 0
  store.identities.length = 0
  store.invites.length = 0
  store.members.length = 0
  store.seq = 0
  store.failInviteLookup = false
})

describe('findOrCreateOAuthPlayer account linking', () => {
  it('creates a new account, player and identity for a first-time Google sign-in and accepts the pending invite', async () => {
    const invite = seedInvite('new@example.com', 'steward')
    const playerId = await findOrCreateOAuthPlayer({
      provider: 'google',
      providerAccountId: 'google-1',
      email: 'New@Example.com',
      name: 'New Person',
    })

    expect(store.accounts).toHaveLength(1)
    expect(store.accounts[0]).toMatchObject({ email: 'new@example.com', passwordHash: null })
    expect(store.players).toHaveLength(1)
    expect(store.players[0]).toMatchObject({
      id: playerId,
      accountId: store.accounts[0].id,
      contactValue: 'new@example.com',
      onboardingMode: 'oauth',
    })
    expect(store.identities).toHaveLength(1)
    expect(store.identities[0]).toMatchObject({
      accountId: store.accounts[0].id,
      provider: 'google',
      providerAccountId: 'google-1',
      email: 'new@example.com',
      emailVerified: true,
    })
    expect(invite.acceptedAt).toBeInstanceOf(Date)
    expect(invite.acceptedByPlayerId).toBe(playerId)
    expect(store.members).toHaveLength(1)
    expect(store.members[0]).toMatchObject({ playerId, role: 'steward', status: 'active' })
  })

  it('returns the linked player for a returning OAuth identity without creating another account or identity', async () => {
    const firstId = await findOrCreateOAuthPlayer({
      provider: 'github',
      providerAccountId: '4242',
      email: 'returning@example.com',
      name: 'Returning',
    })
    const invite = seedInvite('returning@example.com', 'observer')

    const secondId = await findOrCreateOAuthPlayer({
      provider: 'github',
      providerAccountId: '4242',
      email: 'returning@example.com',
      name: 'Returning',
    })

    expect(secondId).toBe(firstId)
    expect(store.accounts).toHaveLength(1)
    expect(store.players).toHaveLength(1)
    expect(store.identities).toHaveLength(1)
    expect(invite.acceptedByPlayerId).toBe(firstId)
    expect(store.members[0]).toMatchObject({ playerId: firstId, role: 'observer' })
  })

  it('refuses to link a pre-registered password account whose email is not verified', async () => {
    const existing = await db.account.create({ data: { email: 'both@example.com', passwordHash: 'hashed-pw' } })
    const invite = await db.invite.create({
      data: {
        token: 't',
        status: 'used',
        usedAt: new Date(),
        players: {
          create: {
            accountId: existing.id,
            name: 'Both',
            contactType: 'email',
            contactValue: 'both@example.com',
            onboardingMode: 'mga',
          },
        },
      },
      include: { players: true },
    })
    const existingPlayerId = invite.players[0].id as string

    await expect(findOrCreateOAuthPlayer({
      provider: 'google',
      providerAccountId: 'g-both',
      email: 'both@example.com',
      name: 'Both',
    })).rejects.toThrow(/password account/)

    expect(existingPlayerId).toBeTruthy()
    expect(store.accounts).toHaveLength(1)
    expect(store.accounts[0].passwordHash).toBe('hashed-pw')
    expect(store.accounts[0].emailVerifiedAt).toBeNull()
    expect(store.players).toHaveLength(1)
    expect(store.identities).toHaveLength(0)
  })

  it('claims an invited email from an unverified password squatter without reusing the squatter player', async () => {
    const existing = await db.account.create({ data: { email: 'squatted@example.com', passwordHash: 'hashed-pw' } })
    const signup = await db.invite.create({
      data: {
        token: 't-squat', status: 'used', usedAt: new Date(),
        players: {
          create: {
            accountId: existing.id,
            name: 'Squatter',
            contactType: 'email',
            contactValue: 'squatted@example.com',
            onboardingMode: 'mga',
          },
        },
      },
      include: { players: true },
    })
    const oldPlayerId = signup.players[0].id as string
    const invite = seedInvite('squatted@example.com', 'contributor')

    const playerId = await findOrCreateOAuthPlayer({
      provider: 'google',
      providerAccountId: 'g-squatted',
      email: 'Squatted@Example.com',
      name: 'Real Owner',
    })

    expect(playerId).not.toBe(oldPlayerId)
    expect(store.accounts).toHaveLength(1)
    expect(store.accounts[0]).toMatchObject({ id: existing.id, email: 'squatted@example.com', passwordHash: null })
    expect(store.accounts[0].emailVerifiedAt).toBeInstanceOf(Date)
    expect(store.players).toHaveLength(2)
    const oldPlayer = store.players.find((p) => p.id === oldPlayerId)!
    expect(oldPlayer.accountId).toBeNull()
    expect(oldPlayer.contactValue).toBe(`squatted@example.com#unverified-${oldPlayerId}`)
    expect(store.players.find((p) => p.id === playerId)).toMatchObject({
      accountId: existing.id,
      name: 'Real Owner',
      contactValue: 'squatted@example.com',
      onboardingMode: 'oauth',
    })
    expect(store.identities).toEqual([expect.objectContaining({
      accountId: existing.id, provider: 'google', providerAccountId: 'g-squatted', email: 'squatted@example.com', emailVerified: true,
    })])
    expect(invite.acceptedAt).toBeInstanceOf(Date)
    expect(invite.acceptedByPlayerId).toBe(playerId)
    expect(store.members).toHaveLength(1)
    expect(store.members[0]).toMatchObject({ playerId, role: 'contributor', status: 'active' })
  })

  it('links a second provider to an existing account only when its email is verified', async () => {
    const existing = await db.account.create({ data: { email: 'verified@example.com', passwordHash: 'hashed-pw', emailVerifiedAt: new Date() } })
    const invite = await db.invite.create({
      data: {
        token: 't2', status: 'used', usedAt: new Date(),
        players: { create: { accountId: existing.id, name: 'Verified', contactType: 'email', contactValue: 'verified@example.com', onboardingMode: 'mga' } },
      },
      include: { players: true },
    })
    const playerId = await findOrCreateOAuthPlayer({
      provider: 'github', providerAccountId: 'gh-verified', email: 'verified@example.com', name: 'Verified',
    })
    expect(playerId).toBe(invite.players[0].id)
    expect(store.accounts).toHaveLength(1)
    expect(store.accounts[0].passwordHash).toBe('hashed-pw')
    expect(store.identities).toHaveLength(1)
    expect(store.identities[0]).toMatchObject({ accountId: existing.id, provider: 'github', providerAccountId: 'gh-verified' })
  })

  it('updates an existing same-provider identity when the provider account id changes', async () => {
    const firstId = await findOrCreateOAuthPlayer({
      provider: 'github',
      providerAccountId: 'old-sub',
      email: 'moved@example.com',
      name: 'Moved',
    })
    const accountId = store.accounts[0].id

    const playerId = await findOrCreateOAuthPlayer({
      provider: 'github',
      providerAccountId: 'new-sub',
      email: 'moved@example.com',
      name: 'Moved',
    })

    expect(playerId).toBe(firstId)
    expect(store.identities).toHaveLength(1)
    expect(store.identities[0]).toMatchObject({
      id: store.identities[0].id,
      accountId,
      provider: 'github',
      providerAccountId: 'new-sub',
    })
  })
})

describe('findOrCreateOAuthPlayer legacy email-player case', () => {
  it('links a legacy email player that has no account instead of creating a duplicate player', async () => {
    store.players.push({
      id: 'p-legacy',
      accountId: null,
      name: 'Legacy Player',
      contactType: 'email',
      contactValue: 'legacy@example.com',
      onboardingMode: 'expert',
      createdAt: new Date(Date.now() - 60_000),
    })
    const invite = seedInvite('legacy@example.com', 'contributor')

    const playerId = await findOrCreateOAuthPlayer({
      provider: 'google',
      providerAccountId: 'g-legacy',
      email: 'Legacy@Example.com',
      name: 'New Profile Name',
    })

    expect(playerId).toBe('p-legacy')
    expect(store.players).toHaveLength(1)
    expect(store.accounts).toHaveLength(1)
    expect(store.accounts[0]).toMatchObject({ email: 'legacy@example.com', passwordHash: null })
    expect(store.players[0].accountId).toBe(store.accounts[0].id)
    expect(store.identities).toHaveLength(1)
    expect(store.identities[0]).toMatchObject({
      accountId: store.accounts[0].id,
      provider: 'google',
      providerAccountId: 'g-legacy',
      email: 'legacy@example.com',
      emailVerified: true,
    })
    expect(invite.acceptedAt).toBeInstanceOf(Date)
    expect(invite.acceptedByPlayerId).toBe('p-legacy')
    expect(store.members).toHaveLength(1)
    expect(store.members[0]).toMatchObject({ playerId: 'p-legacy', role: 'contributor', status: 'active' })
  })

  it('links a legacy email player to an existing verified account that has no players yet', async () => {
    const account = await db.account.create({ data: { email: 'legacy-two@example.com', passwordHash: 'pw-hash', emailVerifiedAt: new Date() } })
    store.players.push({
      id: 'p-legacy-two',
      accountId: null,
      name: 'Legacy Two',
      contactType: 'email',
      contactValue: 'legacy-two@example.com',
      onboardingMode: 'expert',
      createdAt: new Date(Date.now() - 60_000),
    })

    const playerId = await findOrCreateOAuthPlayer({
      provider: 'github',
      providerAccountId: 'gh-legacy-two',
      email: 'legacy-two@example.com',
      name: 'Legacy Two',
    })

    expect(playerId).toBe('p-legacy-two')
    expect(store.accounts).toHaveLength(1)
    expect(store.accounts[0].id).toBe(account.id)
    expect(store.accounts[0].passwordHash).toBe('pw-hash')
    expect(store.players).toHaveLength(1)
    expect(store.players[0].accountId).toBe(account.id)
    expect(store.identities).toHaveLength(1)
    expect(store.identities[0]).toMatchObject({ accountId: account.id, provider: 'github' })
  })

  it('still signs the player in when invite acceptance lookup fails', async () => {
    seedInvite('resilient@example.com', 'observer')
    store.failInviteLookup = true

    const playerId = await findOrCreateOAuthPlayer({
      provider: 'google',
      providerAccountId: 'g-resilient',
      email: 'resilient@example.com',
      name: 'Resilient',
    })

    expect(playerId).toBeTruthy()
    expect(store.players).toHaveLength(1)
    expect(store.identities).toHaveLength(1)
    expect(store.members).toHaveLength(0)
  })
})
