import 'server-only'
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import type { Prisma } from '@prisma/client'
import { db } from '@/lib/db'
import { ticketServes } from '@/lib/board/member-scope'
import { playerCampaignRefs } from '@/lib/campaign/player-campaigns'

export const COUNCIL_ROLES = ['observer', 'contributor', 'steward'] as const
export type CouncilRole = (typeof COUNCIL_ROLES)[number]
export type CouncilManagerRole = 'owner' | 'steward'

/** Membership permission that lets a member read tickets marked personal. */
export const PERSONAL_TICKETS_PERMISSION = 'personal_tickets'
export const COUNCIL_PERMISSIONS = [PERSONAL_TICKETS_PERMISSION] as const

/** `campaigns` holds the id and slug of each campaign the member belongs to. None means no board rows and no tickets. */
export type CouncilMemberScope = { lanes: string[]; permissions: string[]; campaigns: string[] }

export type CouncilAccess =
  | { kind: 'owner' }
  | { kind: 'admin' }
  | ({ kind: 'member'; role: CouncilRole } & CouncilMemberScope)

type ManagerResult = { ok: true; role: CouncilManagerRole } | { ok: false; status: number; error: string }

const INVITE_DAYS = 14
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const LANE_RE = /^[a-z0-9][a-z0-9-]{0,39}$/

export function normalizeEmail(value: string): string {
  return value.trim().toLowerCase()
}

export function isCouncilRole(value: unknown): value is CouncilRole {
  return typeof value === 'string' && (COUNCIL_ROLES as readonly string[]).includes(value)
}

function hashSecret(secret: string): string {
  return createHash('sha256').update(secret).digest('hex')
}

function secretMatches(secret: string, hash: string | null | undefined): boolean {
  if (!secret || !hash) return false
  const a = Buffer.from(hashSecret(secret), 'hex')
  const b = Buffer.from(hash, 'hex')
  return a.length === b.length && timingSafeEqual(a, b)
}

/** Clean a list of granted ticket lanes: lowercase identifiers, no repeats. */
export function cleanMemberLanes(value: unknown): string[] | null {
  if (value === undefined || value === null) return []
  if (!Array.isArray(value)) return null
  const out: string[] = []
  for (const item of value) {
    if (typeof item !== 'string') return null
    const lane = item.trim().toLowerCase()
    if (!lane) continue
    if (!LANE_RE.test(lane)) return null
    if (!out.includes(lane)) out.push(lane)
  }
  return out.slice(0, 40)
}

/** Clean a list of membership permissions. Only known permissions are accepted. */
export function cleanMemberPermissions(value: unknown): string[] | null {
  if (value === undefined || value === null) return []
  if (!Array.isArray(value)) return null
  const out: string[] = []
  for (const item of value) {
    if (typeof item !== 'string') return null
    const permission = item.trim().toLowerCase()
    if (!permission) continue
    if (!(COUNCIL_PERMISSIONS as readonly string[]).includes(permission)) return null
    if (!out.includes(permission)) out.push(permission)
  }
  return out
}

function ownerPlayerId(): string | null {
  return process.env.BOARD_OWNER_PLAYER_ID || process.env.COUNCIL_MENU_PLAYER_ID || null
}

export function isCouncilOwner(playerId: string): boolean {
  return !!playerId && ownerPlayerId() === playerId
}

/** Full Board MCP access: the owner and site admins, or an active invited member. Null means no access. */
export async function resolveCouncilAccess(playerId: string, client: Pick<Prisma.TransactionClient, 'player' | 'councilMember' | 'campaign'> = db): Promise<CouncilAccess | null> {
  if (!playerId) return null
  if (isCouncilOwner(playerId)) return { kind: 'owner' }
  const player = await client.player.findUnique({
    where: { id: playerId },
    select: { id: true, roles: { select: { role: { select: { key: true } } } } },
  })
  if (!player) return null
  if ((player.roles ?? []).some((r) => r.role.key === 'admin')) return { kind: 'admin' }
  const member = await client.councilMember.findUnique({ where: { playerId } })
  if (member && member.status === 'active' && !member.revokedAt && isCouncilRole(member.role)) {
    return {
      kind: 'member',
      role: member.role,
      lanes: Array.isArray(member.lanes) ? member.lanes : [],
      permissions: Array.isArray(member.permissions) ? member.permissions : [],
      campaigns: await playerCampaignRefs(playerId, client),
    }
  }
  return null
}

/** Only the owner and active stewards grant or revoke Council access. Admins do not get this by themselves. */
export async function councilManagerRole(playerId: string): Promise<CouncilManagerRole | null> {
  if (!playerId) return null
  if (isCouncilOwner(playerId)) return 'owner'
  const member = await db.councilMember.findUnique({ where: { playerId } })
  if (member && member.status === 'active' && !member.revokedAt && member.role === 'steward') return 'steward'
  return null
}

async function requireManager(playerId: string): Promise<ManagerResult> {
  const role = await councilManagerRole(playerId)
  if (!role) return { ok: false, status: 403, error: 'Only the owner or a steward can manage Council access.' }
  return { ok: true, role }
}

export type AcceptInviteOptions = {
  /** True only when the sign-in provider verified ownership of the email. */
  emailVerified?: boolean
  /** The per-invite secret from the invite link. */
  inviteToken?: string
}

/**
 * Accept the newest valid pending invite for this player. A verified email may accept by address; an unverified
 * email/password account must present the per-invite secret sent to that address. Returns true when the player is a
 * member.
 */
export async function acceptCouncilInviteForPlayer(
  playerId: string,
  rawEmail: string,
  opts: AcceptInviteOptions = {},
): Promise<boolean> {
  const email = normalizeEmail(rawEmail || '')
  if (!playerId || !email) return false
  const existing = await db.councilMember.findUnique({ where: { playerId } })
  if (existing && existing.status === 'active' && !existing.revokedAt) return true
  const now = new Date()
  const baseWhere = { email, acceptedAt: null, revokedAt: null, expiresAt: { gt: now } }
  let invite: Awaited<ReturnType<typeof db.councilInvite.findFirst>> = null
  if (typeof opts.inviteToken === 'string' && opts.inviteToken.trim()) {
    const candidates = await db.councilInvite.findMany({
      where: baseWhere,
      orderBy: { createdAt: 'desc' },
      take: 20,
    })
    invite = candidates.find((i) => secretMatches(opts.inviteToken!.trim(), i.secretHash)) ?? null
  } else if (opts.emailVerified === true) {
    invite = await db.councilInvite.findFirst({
      where: baseWhere,
      orderBy: { createdAt: 'desc' },
    })
  }
  if (!invite || !isCouncilRole(invite.role)) return false
  const lanes = Array.isArray(invite.lanes) ? invite.lanes : []
  const permissions = Array.isArray(invite.permissions) ? invite.permissions : []
  await db.$transaction(async (tx) => {
    await tx.councilMember.upsert({
      where: { playerId },
      create: {
        playerId,
        role: invite.role,
        status: 'active',
        lanes,
        permissions,
        invitedByPlayerId: invite.invitedByPlayerId,
        acceptedAt: now,
      },
      update: {
        role: invite.role,
        status: 'active',
        lanes,
        permissions,
        invitedByPlayerId: invite.invitedByPlayerId,
        acceptedAt: now,
        revokedAt: null,
        revokedByPlayerId: null,
      },
    })
    await tx.councilInvite.update({
      where: { id: invite.id },
      data: { acceptedAt: now, acceptedByPlayerId: playerId },
    })
  })
  return true
}

/** A ticket is personal when its basis marks it so. */
export function ticketIsPersonal(basis: unknown): boolean {
  if (!basis || typeof basis !== 'object') return false
  const b = basis as Record<string, unknown>
  return b.personal === true || b.personal === 'true' || b.scope === 'personal' || b.visibility === 'personal'
}

export type TicketScopeFacts = { lane: string; lanes?: string[] | null; basis?: unknown }

/**
 * Ticket scope for an invited member: the ticket must use a lane granted on the membership and serve one of the member's
 * campaigns, and a personal ticket needs the personal_tickets permission. No granted lanes or no campaign means no tickets.
 */
export function memberCanReadTicket(scope: CouncilMemberScope, ticket: TicketScopeFacts): boolean {
  if (ticketIsPersonal(ticket.basis) && !scope.permissions.includes(PERSONAL_TICKETS_PERMISSION)) return false
  const granted = new Set(scope.lanes ?? [])
  if (granted.size === 0) return false
  const ticketLanes = [ticket.lane, ...(Array.isArray(ticket.lanes) ? ticket.lanes : [])].filter(Boolean)
  return ticketLanes.some((lane) => granted.has(lane)) && ticketServes(ticket.basis, scope.campaigns)
}

/** The refusal sentence for a ticket outside a member's scope, or null when the member may read it. */
export function memberTicketRefusal(scope: CouncilMemberScope, ticket: TicketScopeFacts): string | null {
  if (memberCanReadTicket(scope, ticket)) return null
  if (ticketIsPersonal(ticket.basis) && !scope.permissions.includes(PERSONAL_TICKETS_PERMISSION)) {
    return 'This ticket is personal and your Council membership does not grant personal tickets.'
  }
  return 'This ticket is outside the lanes and campaigns of your Council membership.'
}

export type CouncilOverview = {
  invites: Array<{
    id: string
    email: string
    role: string
    lanes: string[]
    permissions: string[]
    createdAt: string
    expiresAt: string
    acceptedAt: string | null
    revokedAt: string | null
    status: 'pending' | 'accepted' | 'revoked' | 'expired'
  }>
  members: Array<{
    id: string
    playerId: string
    name: string
    email: string | null
    role: string
    lanes: string[]
    permissions: string[]
    status: string
    acceptedAt: string
    revokedAt: string | null
  }>
}

function inviteStatus(i: { acceptedAt: Date | null; revokedAt: Date | null; expiresAt: Date }, now: Date) {
  if (i.revokedAt) return 'revoked' as const
  if (i.acceptedAt) return 'accepted' as const
  return i.expiresAt > now ? ('pending' as const) : ('expired' as const)
}

export async function listCouncilAccess(): Promise<CouncilOverview> {
  const now = new Date()
  const [invites, members] = await Promise.all([
    db.councilInvite.findMany({ orderBy: { createdAt: 'desc' }, take: 200 }),
    db.councilMember.findMany({ orderBy: { acceptedAt: 'desc' }, take: 200 }),
  ])
  const ids = [...new Set(members.map((m) => m.playerId))]
  const players = ids.length
    ? await db.player.findMany({
        where: { id: { in: ids } },
        select: { id: true, name: true, account: { select: { email: true } } },
      })
    : []
  const byId = new Map(players.map((p) => [p.id, p]))
  return {
    invites: invites.map((i) => ({
      id: i.id,
      email: i.email,
      role: i.role,
      lanes: Array.isArray(i.lanes) ? i.lanes : [],
      permissions: Array.isArray(i.permissions) ? i.permissions : [],
      createdAt: i.createdAt.toISOString(),
      expiresAt: i.expiresAt.toISOString(),
      acceptedAt: i.acceptedAt?.toISOString() ?? null,
      revokedAt: i.revokedAt?.toISOString() ?? null,
      status: inviteStatus(i, now),
    })),
    members: members.map((m) => {
      const player = byId.get(m.playerId)
      return {
        id: m.id,
        playerId: m.playerId,
        name: player?.name ?? m.playerId,
        email: player?.account?.email ?? null,
        role: m.role,
        lanes: Array.isArray(m.lanes) ? m.lanes : [],
        permissions: Array.isArray(m.permissions) ? m.permissions : [],
        status: m.status,
        acceptedAt: m.acceptedAt.toISOString(),
        revokedAt: m.revokedAt?.toISOString() ?? null,
      }
    }),
  }
}

export async function createCouncilInvite(
  actorPlayerId: string,
  input: { email: string; role: unknown; lanes?: unknown; permissions?: unknown },
): Promise<
  | { ok: true; invite: { id: string; email: string; role: string; lanes: string[]; permissions: string[]; expiresAt: string; token: string } }
  | { ok: false; status: number; error: string }
> {
  const auth = await requireManager(actorPlayerId)
  if (!auth.ok) return auth
  const email = normalizeEmail(input.email || '')
  if (!EMAIL_RE.test(email)) return { ok: false, status: 400, error: 'Enter a valid email address.' }
  if (!isCouncilRole(input.role)) return { ok: false, status: 400, error: 'Role must be observer, contributor or steward.' }
  if (auth.role === 'steward' && input.role === 'steward') {
    return { ok: false, status: 403, error: 'Only the owner can invite a steward.' }
  }
  const lanes = cleanMemberLanes(input.lanes)
  if (lanes === null) return { ok: false, status: 400, error: 'Lanes must be a list of lane names.' }
  const permissions = cleanMemberPermissions(input.permissions)
  if (permissions === null) {
    return { ok: false, status: 400, error: `Permissions may only include: ${COUNCIL_PERMISSIONS.join(', ')}.` }
  }
  const now = new Date()
  // Retire expired pending invites so the one-pending-invite-per-email index accepts the new one.
  await db.councilInvite.updateMany({
    where: { email, acceptedAt: null, revokedAt: null, expiresAt: { lte: now } },
    data: { revokedAt: now, revokedByPlayerId: actorPlayerId },
  })
  const pending = await db.councilInvite.findFirst({
    where: { email, acceptedAt: null, revokedAt: null, expiresAt: { gt: now } },
  })
  if (pending) return { ok: false, status: 409, error: 'A pending invite already exists for this email.' }
  const player = await db.player.findUnique({
    where: { contactType_contactValue: { contactType: 'email', contactValue: email } },
    select: { id: true },
  })
  if (player) {
    const member = await db.councilMember.findUnique({ where: { playerId: player.id } })
    if (member && member.status === 'active' && !member.revokedAt) {
      return { ok: false, status: 409, error: 'This email already has active Council access.' }
    }
  }
  const token = randomBytes(24).toString('base64url')
  const expiresAt = new Date(now.getTime() + INVITE_DAYS * 24 * 60 * 60 * 1000)
  try {
    const invite = await db.councilInvite.create({
      data: { email, role: input.role, secretHash: hashSecret(token), lanes, permissions, invitedByPlayerId: actorPlayerId, expiresAt },
    })
    return {
      ok: true,
      invite: { id: invite.id, email, role: invite.role, lanes, permissions, expiresAt: expiresAt.toISOString(), token },
    }
  } catch (e) {
    if ((e as { code?: string }).code === 'P2002') {
      return { ok: false, status: 409, error: 'A pending invite already exists for this email.' }
    }
    throw e
  }
}

export async function updateCouncilMemberAccess(
  actorPlayerId: string,
  memberId: string,
  input: { lanes?: unknown; permissions?: unknown },
): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  const auth = await requireManager(actorPlayerId)
  if (!auth.ok) return auth
  const member = await db.councilMember.findUnique({ where: { id: memberId } })
  if (!member) return { ok: false, status: 404, error: 'Member not found.' }
  if (isCouncilOwner(member.playerId)) return { ok: false, status: 400, error: 'The owner access is fixed.' }
  if (auth.role === 'steward' && member.role === 'steward') {
    return { ok: false, status: 403, error: 'Only the owner can change a steward.' }
  }
  const lanes = input.lanes === undefined ? undefined : cleanMemberLanes(input.lanes)
  if (lanes === null) return { ok: false, status: 400, error: 'Lanes must be a list of lane names.' }
  const permissions = input.permissions === undefined ? undefined : cleanMemberPermissions(input.permissions)
  if (permissions === null) {
    return { ok: false, status: 400, error: `Permissions may only include: ${COUNCIL_PERMISSIONS.join(', ')}.` }
  }
  if (lanes === undefined && permissions === undefined) {
    return { ok: false, status: 400, error: 'Send lanes or permissions to change.' }
  }
  await db.councilMember.update({
    where: { id: member.id },
    data: {
      ...(lanes !== undefined ? { lanes } : {}),
      ...(permissions !== undefined ? { permissions } : {}),
    },
  })
  return { ok: true }
}

export async function revokeCouncilInvite(
  actorPlayerId: string,
  inviteId: string,
): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  const auth = await requireManager(actorPlayerId)
  if (!auth.ok) return auth
  const invite = await db.councilInvite.findUnique({ where: { id: inviteId } })
  if (!invite) return { ok: false, status: 404, error: 'Invite not found.' }
  if (auth.role === 'steward' && invite.role === 'steward') {
    return { ok: false, status: 403, error: 'Only the owner can revoke a steward invite.' }
  }
  if (invite.revokedAt) return { ok: true }
  await db.councilInvite.update({
    where: { id: invite.id },
    data: { revokedAt: new Date(), revokedByPlayerId: actorPlayerId },
  })
  return { ok: true }
}

export async function revokeCouncilMember(
  actorPlayerId: string,
  memberId: string,
): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  const auth = await requireManager(actorPlayerId)
  if (!auth.ok) return auth
  const member = await db.councilMember.findUnique({ where: { id: memberId } })
  if (!member) return { ok: false, status: 404, error: 'Member not found.' }
  if (member.playerId === actorPlayerId) return { ok: false, status: 400, error: 'You cannot revoke your own access.' }
  if (isCouncilOwner(member.playerId)) return { ok: false, status: 400, error: 'The owner cannot be revoked.' }
  if (auth.role === 'steward' && member.role === 'steward') {
    return { ok: false, status: 403, error: 'Only the owner can revoke a steward.' }
  }
  if (member.status !== 'active' || member.revokedAt) return { ok: true }
  await db.councilMember.update({
    where: { id: member.id },
    data: { status: 'revoked', revokedAt: new Date(), revokedByPlayerId: actorPlayerId },
  })
  return { ok: true }
}

/**
 * Helper links: one campaign Invite that also carries a Council role, so one person joins a campaign and becomes a helper
 * through one link (ticket cmy95rr4x00b62jy8odkc5x52). The CouncilInvite holds the role, the expiry and the revocation, and
 * the campaign Invite points at it. Both carry the same secret, so an Invite row pointed at a CouncilInvite by any other
 * code opens nothing. In place of an email the CouncilInvite is labelled with the person's name, which never matches an
 * account's address, so it cannot be accepted by sign-in.
 */
export const HELPER_TARGET = 'council_invite'
export const HELPER_ROLES = ['observer', 'contributor'] as const
export type HelperRole = (typeof HELPER_ROLES)[number]

/** A helper link that cannot be used. The message is for the person holding it. */
export class HelperLinkError extends Error {}

const helperLabel = (name: string) => `one link: ${name.trim().replace(/\s+/g, ' ').toLowerCase()}`
const RANK: Record<CouncilRole, number> = { observer: 0, contributor: 1, steward: 2 }

/** Check a request for a helper link. Writes nothing. */
export async function checkHelperInvite(
  actorPlayerId: string,
  input: { name?: unknown; role?: unknown },
): Promise<{ ok: true; label: string; role: HelperRole } | { ok: false; status: number; error: string }> {
  const auth = await requireManager(actorPlayerId)
  if (!auth.ok) return auth
  const name = typeof input.name === 'string' ? input.name.trim() : ''
  if (!name || name.length > 80 || name.includes('@')) return { ok: false, status: 400, error: 'Name the one person this link is for, up to 80 letters and without an email address.' }
  const role = HELPER_ROLES.find((r) => r === input.role)
  if (!role) return { ok: false, status: 400, error: 'A helper link gives the observer or contributor role.' }
  const label = helperLabel(name)
  const pending = await db.councilInvite.findFirst({ where: { email: label, acceptedAt: null, revokedAt: null, expiresAt: { gt: new Date() } } })
  if (pending) return { ok: false, status: 409, error: `${name} already has a helper link waiting. Revoke it to make another.` }
  return { ok: true, label, role }
}

/** Write the Council half of a helper link, inside the transaction that writes its campaign Invite. */
export async function writeHelperInvite(
  tx: Prisma.TransactionClient,
  a: { actorPlayerId: string; label: string; role: HelperRole; token: string },
): Promise<{ id: string; expiresAt: Date }> {
  const now = new Date()
  await tx.councilInvite.updateMany({
    where: { email: a.label, acceptedAt: null, revokedAt: null, expiresAt: { lte: now } },
    data: { revokedAt: now, revokedByPlayerId: a.actorPlayerId },
  })
  return tx.councilInvite.create({
    data: {
      email: a.label, role: a.role, secretHash: hashSecret(a.token), lanes: [], permissions: [],
      invitedByPlayerId: a.actorPlayerId, expiresAt: new Date(now.getTime() + INVITE_DAYS * 24 * 60 * 60 * 1000),
    },
    select: { id: true, expiresAt: true },
  })
}

type HelperLink = { role: HelperRole; usable: boolean; acceptedByPlayerId: string | null; id: string }

/** The Council half of a campaign Invite, or null for an ordinary link. A pointer whose secret differs is never usable. */
export async function helperLinkOf(
  invite: { token: string; invitationTargetType: string | null; invitationTargetId: string | null },
  client: Pick<Prisma.TransactionClient, 'councilInvite'> = db,
): Promise<HelperLink | null> {
  if (invite.invitationTargetType !== HELPER_TARGET) return null
  const held = invite.invitationTargetId ? await client.councilInvite.findUnique({ where: { id: invite.invitationTargetId } }) : null
  const role = HELPER_ROLES.find((r) => r === held?.role)
  if (!held || !role || !secretMatches(invite.token, held.secretHash)) throw new HelperLinkError('This helper link is not valid. Ask for a new one.')
  return { id: held.id, role, acceptedByPlayerId: held.acceptedByPlayerId, usable: !held.acceptedAt && !held.revokedAt && held.expiresAt > new Date() }
}

/**
 * Give the player the link's role, once. Someone who already holds a higher role keeps it, with their lanes and
 * permissions. A person whose access was revoked gets it back, because a manager made this link for them.
 */
export async function takeHelperInvite(tx: Prisma.TransactionClient, playerId: string, link: HelperLink): Promise<void> {
  const now = new Date()
  const took = await tx.councilInvite.updateMany({
    where: { id: link.id, acceptedAt: null, revokedAt: null, expiresAt: { gt: now } },
    data: { acceptedAt: now, acceptedByPlayerId: playerId },
  })
  if (!took.count) throw new HelperLinkError('This helper link has expired or was already used. Ask for a new one.')
  const { invitedByPlayerId } = await tx.councilInvite.findUniqueOrThrow({ where: { id: link.id }, select: { invitedByPlayerId: true } })
  const member = await tx.councilMember.findUnique({ where: { playerId } })
  const active = member && member.status === 'active' && !member.revokedAt
  if (active) {
    if (isCouncilRole(member.role) && RANK[member.role] >= RANK[link.role]) return
    await tx.councilMember.update({ where: { playerId }, data: { role: link.role } })
    return
  }
  const fresh = { role: link.role, status: 'active', lanes: [], permissions: [], invitedByPlayerId, acceptedAt: now }
  await tx.councilMember.upsert({
    where: { playerId },
    create: { playerId, ...fresh },
    update: { ...fresh, revokedAt: null, revokedByPlayerId: null },
  })
}

/** What the join page says about a link before anyone presses: null for an ordinary link. Writes nothing. */
export async function helperLinkState(token: string, playerId?: string): Promise<{ role: HelperRole | null; state: 'open' | 'mine' | 'spent' } | null> {
  const invite = await db.invite.findUnique({ where: { token }, select: { token: true, invitationTargetType: true, invitationTargetId: true } })
  if (!invite) return null
  try {
    const link = await helperLinkOf(invite)
    if (!link) return null
    if (playerId && link.acceptedByPlayerId === playerId) return { role: link.role, state: 'mine' }
    return { role: link.role, state: link.usable ? 'open' : 'spent' }
  } catch (err) {
    if (err instanceof HelperLinkError) return { role: null, state: 'spent' }
    throw err
  }
}
