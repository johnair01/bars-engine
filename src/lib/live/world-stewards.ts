import 'server-only'
/**
 * World stewards: a person who stewards one live world may plant and tend in it from their own Claude Code.
 *
 * Wendell, 2026-12-29, on Pragya's birthday world (live/pragya-seed-001): "she's the steward of this world and so she
 * should be able to plant and tend. She is not the steward of Calrunia in general and so any changes she'd want to make
 * to Calrunia go to me. I'm gifting her a world." And: "she wouldn't be changing the code she'd be adding to the live
 * store." Council record spec-as-map-commons-anchor-ruling-007: "A human can be a steward", and the world's creator
 * decides.
 *
 * So a grant names one world (a live game slug) and one person. It opens live-store tools for paths under `<world>/`
 * and world-local collaborator administration; no board, other world, other player's BARs or global admin tool opens.
 * The gift's owner alone can transfer or permanently delete the world; neither operation is exposed by steward_world.
 * This is a different thing from the Council "steward" role in src/lib/council/access.ts, which manages
 * invites, and from InstanceMembership roleKey `steward`, which edits a campaign; neither is read or written here.
 *
 * Grants live in the board store, board `council`, collection `world-stewards`, one document per world. A global admin or
 * local world steward may manage that world's grants; the latter cannot touch another world. A grant names
 * a player id, or an email that counts only once the account has proved it (Google or GitHub sign-in sets
 * emailVerifiedAt; a password signup leaves it empty, so typing someone's address claims nothing).
 */
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { db } from '@/lib/db'

export const STEWARD_COLLECTION = 'world-stewards'
const BOARD = 'council'
const MAX_WORLDS = 500

export type StewardEntry = { player?: string; email?: string; grantedBy: string; at: string; via?: string }
/**
 * A claim link (Wendell, 2026-12-29: "She signs with a link I give her that makes her the owner of the world"). Only
 * the token's SHA-256 is kept; the token itself is shown once, to the owner, when the link is made. The first signed-in
 * person to claim it becomes its owner or a steward, as the link says, and the link stops working. It expires, and a
 * local admin can cancel it. Claiming an owner link also grants its signed-in issuer co-stewardship.
 */
export type StewardInvite = {
  id: string; hash: string; landing: string; createdBy: string; at: string; expiresAt: string
  role?: 'owner' | 'steward'
  cancelledAt?: string; claimedBy?: string; claimedAt?: string
}
export type WorldStewardDoc = { world: string; owner?: string; stewards: StewardEntry[]; invites?: StewardInvite[] }

/** A world is a live game slug: the first folder of a live path. */
export const WORLD_SLUG = /^[a-z0-9][a-z0-9-]{0,47}$/
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export const normalEmail = (e: string) => e.trim().toLowerCase()

/** The latest grant document of every world. */
async function allGrants(): Promise<WorldStewardDoc[]> {
  const rows = await db.boardSave.findMany({
    where: { board: BOARD, collection: STEWARD_COLLECTION },
    orderBy: [{ receivedAt: 'desc' }, { id: 'desc' }],
    distinct: ['docId'],
    // One document per world: a few hundred worlds is far more than will ever hold a steward.
    take: MAX_WORLDS,
    select: { docId: true, data: true },
  })
  return rows.map((r) => {
    const d = (r.data ?? {}) as Partial<WorldStewardDoc>
    return { world: r.docId, owner: d.owner, stewards: Array.isArray(d.stewards) ? d.stewards : [], invites: Array.isArray(d.invites) ? d.invites : [] }
  })
}

async function grantOf(world: string): Promise<WorldStewardDoc> {
  const row = await db.boardSave.findFirst({
    where: { board: BOARD, collection: STEWARD_COLLECTION, docId: world },
    orderBy: [{ receivedAt: 'desc' }, { id: 'desc' }],
    select: { data: true },
  })
  const d = (row?.data ?? {}) as Partial<WorldStewardDoc>
  return { world, owner: d.owner, stewards: Array.isArray(d.stewards) ? d.stewards : [], invites: Array.isArray(d.invites) ? d.invites : [] }
}

async function saveGrant(doc: WorldStewardDoc, source: string): Promise<void> {
  await db.boardSave.create({ data: {
    board: BOARD, collection: STEWARD_COLLECTION, docId: doc.world, data: doc as object, source,
    recordedAt: new Date(), record: 'world steward grant; not an answer',
  } })
}

/** Pure: which worlds the grants give this player, given the player's verified email (or null). Exported for the test. */
export function worldsFrom(grants: WorldStewardDoc[], playerId: string, verifiedEmail: string | null): string[] {
  const email = verifiedEmail ? normalEmail(verifiedEmail) : null
  return grants
    .filter((g) => g.owner === playerId || g.stewards.some((s) => (s.player && s.player === playerId) || (email && s.email && normalEmail(s.email) === email)))
    .map((g) => g.world)
    .sort()
}

/**
 * The worlds this player stewards. Never throws: a store that cannot be read gives no worlds, so the connection keeps
 * the grant it signed in with and gains nothing.
 */
export async function stewardWorldsFor(playerId: string): Promise<string[]> {
  try {
    const grants = await allGrants()
    if (!grants.length) return []
    const player = await db.player.findUnique({
      where: { id: playerId },
      select: { account: { select: { email: true, emailVerifiedAt: true } } },
    })
    const verified = player?.account?.emailVerifiedAt ? player.account.email : null
    return worldsFrom(grants, playerId, verified)
  } catch {
    return []
  }
}

/** Pure: the grant document after adding or removing one steward. Exported for the test. */
export function nextGrant(doc: WorldStewardDoc, who: { player?: string; email?: string }, remove: boolean, grantedBy: string, at: string): WorldStewardDoc {
  const email = who.email ? normalEmail(who.email) : undefined
  const same = (s: StewardEntry) => (who.player && s.player === who.player) || (email && s.email && normalEmail(s.email) === email)
  const kept = doc.stewards.filter((s) => !same(s))
  return { ...doc, stewards: remove ? kept : [...kept, { ...(who.player ? { player: who.player } : {}), ...(email ? { email } : {}), grantedBy, at }] }
}

export type GrantArgs = { world?: unknown; player?: unknown; email?: unknown; remove?: unknown }

/** steward_world: add or remove one steward of one world. The caller's world scope is checked at the MCP boundary. */
export async function stewardWorld(args: GrantArgs, grantedBy: string, worldExists: (world: string) => Promise<boolean>):
  Promise<{ ok: true; doc: WorldStewardDoc; changed: boolean } | { ok: false; error: string }> {
  const world = typeof args.world === 'string' ? args.world.trim() : ''
  if (!WORLD_SLUG.test(world)) return { ok: false, error: 'steward_world needs world: a live game slug, e.g. `pragya-seed-001`' }
  const player = typeof args.player === 'string' && args.player.trim() ? args.player.trim() : undefined
  const email = typeof args.email === 'string' && args.email.trim() ? args.email.trim() : undefined
  if (!player === !email) return { ok: false, error: 'steward_world needs exactly one of player (a player id, as whoami shows it) or email (one the person signs in with through Google or GitHub)' }
  if (email && !EMAIL.test(email)) return { ok: false, error: `${email}: not an email address` }
  if (player) {
    const found = await db.player.findUnique({ where: { id: player }, select: { id: true } })
    if (!found) return { ok: false, error: `there is no player ${player}` }
  }
  if (!(await worldExists(world))) return { ok: false, error: `${world} has no live files yet; a world is a live game that already exists` }
  const remove = args.remove === true
  const before = await grantOf(world)
  if (remove && player && before.owner === player) return { ok: false, error: 'The world owner cannot be removed as a steward.' }
  const doc = nextGrant(before, { player, email }, remove, grantedBy, new Date().toISOString())
  const changed = JSON.stringify(doc.stewards.map((s) => [s.player, s.email])) !== JSON.stringify(before.stewards.map((s) => [s.player, s.email]))
  if (changed) await saveGrant(doc, `mcp:${grantedBy}`)
  return { ok: true, doc, changed }
}

// ---- claim links ---------------------------------------------------------------------------------------------------

export const INVITE_HOURS_DEFAULT = 72
export const INVITE_HOURS_MAX = 24 * 14
const hashOf = (token: string) => createHash('sha256').update(token).digest('hex')
const sameHash = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b))

/** What a local admin may see of an invite: never its hash. */
export const inviteView = (i: StewardInvite) => {
  const { hash: _hash, ...rest } = i
  const state = i.claimedAt ? 'claimed' : i.cancelledAt ? 'cancelled' : Date.parse(i.expiresAt) <= Date.now() ? 'expired' : 'open'
  return { ...rest, state }
}

/** Pure: why this token cannot be claimed in this world now, or the invite it opens. Exported for the test. */
export function openInvite(doc: WorldStewardDoc, token: string, now: number):
  { ok: true; invite: StewardInvite } | { ok: false; why: 'unknown' | 'claimed' | 'cancelled' | 'expired' } {
  const h = hashOf(token)
  const invite = (doc.invites ?? []).find((i) => sameHash(i.hash, h))
  if (!invite) return { ok: false, why: 'unknown' }
  if (invite.claimedAt) return { ok: false, why: 'claimed' }
  if (invite.role === 'owner' && doc.owner) return { ok: false, why: 'claimed' }
  if (invite.cancelledAt) return { ok: false, why: 'cancelled' }
  if (Date.parse(invite.expiresAt) <= now) return { ok: false, why: 'expired' }
  return { ok: true, invite }
}

const LANDING = /^[A-Za-z0-9._\/-]{1,200}$/

/** Make a claim link for one world. The token is answered once and never stored. */
export async function createInvite(args: { world?: unknown; hours?: unknown; landing?: unknown; owner?: unknown }, createdBy: string, worldExists: (world: string) => Promise<boolean>):
  Promise<{ ok: true; token: string; invite: ReturnType<typeof inviteView> } | { ok: false; error: string }> {
  const world = typeof args.world === 'string' ? args.world.trim() : ''
  if (!WORLD_SLUG.test(world)) return { ok: false, error: 'invite needs world: a live game slug, e.g. `pragya-seed-001`' }
  if (!(await worldExists(world))) return { ok: false, error: `${world} has no live files yet; a world is a live game that already exists` }
  const hours = typeof args.hours === 'number' && Number.isFinite(args.hours) ? Math.min(Math.max(args.hours, 1), INVITE_HOURS_MAX) : INVITE_HOURS_DEFAULT
  const rest = typeof args.landing === 'string' && args.landing.trim() ? args.landing.trim().replace(/^\/+/, '') : 'candidate/index.html'
  if (!LANDING.test(rest) || rest.includes('..') || rest.includes('//')) return { ok: false, error: `${rest}: landing is a file path inside the world, e.g. candidate/index.html` }
  const doc = await grantOf(world)
  if (args.owner === true && doc.owner) return { ok: false, error: `${world} already has an owner; this tool cannot transfer ownership` }
  const token = randomBytes(32).toString('base64url')
  const now = Date.now()
  const invite: StewardInvite = {
    id: hashOf(token).slice(0, 12), hash: hashOf(token), landing: `${world}/${rest}`, createdBy,
    role: args.owner === true ? 'owner' : 'steward',
    at: new Date(now).toISOString(), expiresAt: new Date(now + hours * 3_600_000).toISOString(),
  }
  await saveGrant({ ...doc, invites: [...(doc.invites ?? []), invite] }, `mcp:${createdBy}`)
  return { ok: true, token, invite: inviteView(invite) }
}

/** Cancel one claim link by its id. A claimed link stays claimed: cancelling it takes nothing away (remove does). */
export async function cancelInvite(world: string, id: string, by: string):
  Promise<{ ok: true; invite: ReturnType<typeof inviteView> } | { ok: false; error: string }> {
  if (!WORLD_SLUG.test(world)) return { ok: false, error: 'cancel needs world: a live game slug' }
  const doc = await grantOf(world)
  const invite = (doc.invites ?? []).find((i) => i.id === id)
  if (!invite) return { ok: false, error: `${world} has no claim link ${id}` }
  if (invite.claimedAt) return { ok: false, error: `link ${id} was already claimed by ${invite.claimedBy}; take the grant away with remove instead` }
  if (invite.cancelledAt) return { ok: true, invite: inviteView(invite) }
  const next = { ...invite, cancelledAt: new Date().toISOString() }
  await saveGrant({ ...doc, invites: (doc.invites ?? []).map((i) => (i.id === id ? next : i)) }, `mcp:${by}`)
  return { ok: true, invite: inviteView(next) }
}

/** A local admin's view of one world: its owner, stewards and links, never a hash. */
export async function worldGrantView(world: string) {
  const doc = await grantOf(world)
  return { world, owner: doc.owner ?? null, stewards: doc.stewards, invites: (doc.invites ?? []).map(inviteView) }
}

/** Is this token, for this world, claimable now? Reads only; the claim page draws from it. */
export async function checkInvite(world: string, token: string) {
  if (!WORLD_SLUG.test(world) || !token) return { ok: false as const, why: 'unknown' as const }
  return openInvite(await grantOf(world), token, Date.now())
}

/**
 * Claim: the signed-in player becomes the world's steward and the link is spent. The grant is read again just before the
 * write, so a link spent a moment ago is refused.
 */
export async function claimInvite(world: string, token: string, playerId: string):
  Promise<{ ok: true; landing: string; already: boolean } | { ok: false; why: 'unknown' | 'claimed' | 'cancelled' | 'expired' }> {
  if (!WORLD_SLUG.test(world) || !token) return { ok: false, why: 'unknown' }
  const doc = await grantOf(world)
  const open = openInvite(doc, token, Date.now())
  if (!open.ok) return open
  const at = new Date().toISOString()
  const already = doc.stewards.some((s) => s.player === playerId)
  const creator = open.invite.role === 'owner' && open.invite.createdBy.startsWith('player:')
    ? open.invite.createdBy.slice('player:'.length) : null
  const stewards = already ? [...doc.stewards] : [...doc.stewards, { player: playerId, grantedBy: open.invite.createdBy, at, via: `link:${open.invite.id}` }]
  if (creator && creator !== playerId && !stewards.some((s) => s.player === creator))
    stewards.push({ player: creator, grantedBy: `claim:${playerId}`, at, via: `co-steward:${open.invite.id}` })
  const invites = (doc.invites ?? []).map((i) => (i.id === open.invite.id ? { ...i, claimedBy: playerId, claimedAt: at } : i))
  await saveGrant({ ...doc, owner: open.invite.role === 'owner' ? playerId : doc.owner, stewards, invites }, `claim:${playerId}`)
  return { ok: true, landing: open.invite.landing, already }
}

/** The player who took a world through this link, or null. The link stays their way back in after it is spent. */
export async function takenBy(world: string, token: string): Promise<{ player: string; landing: string } | null> {
  if (!WORLD_SLUG.test(world) || !token) return null
  const h = hashOf(token)
  const i = ((await grantOf(world)).invites ?? []).find((x) => sameHash(x.hash, h))
  return i?.claimedAt && i.claimedBy ? { player: i.claimedBy, landing: i.landing } : null
}

/** Does this player own or steward this world now? */
export async function keepsWorld(playerId: string, world: string): Promise<boolean> {
  const doc = await grantOf(world)
  return doc.owner === playerId || doc.stewards.some((s) => s.player === playerId)
}

/** The world a live path belongs to: its first folder. */
export const worldOfPath = (path: string) => path.split('/')[0] ?? ''

/**
 * Pure: why a steward-only connection may not make this call, or null when it may. A steward reaches the live-store
 * tools for their own worlds and nothing else; list_live_files must name one of them.
 */
export function stewardRefusal(tool: string, args: Record<string, unknown>, worlds: readonly string[]): string | null {
  const mine = (p: string) => !p.includes('..') && !p.includes('//') && !p.startsWith('/') && worlds.includes(worldOfPath(p)) && p.includes('/')
  const outside = (p: string) => `${p || '(no path)'} is outside your world${worlds.length > 1 ? 's' : ''} (${worlds.join(', ')}). `
    + 'You steward your world, not Calrunia at large: a change you want anywhere else goes to the world\'s creator.'
  if (tool === 'list_live_files') {
    const game = typeof args.game === 'string' ? args.game.trim() : ''
    if (!game) return `list_live_files needs game: your world, ${worlds.join(' or ')}`
    return worlds.includes(game) ? null : outside(game)
  }
  if (tool === 'steward_world') {
    const world = typeof args.world === 'string' ? args.world.trim() : ''
    return worlds.includes(world) ? null : outside(world)
  }
  if (tool === 'put_live_files') {
    const files = Array.isArray(args.files) ? args.files : []
    for (const f of files) {
      const p = typeof (f as Record<string, unknown>)?.path === 'string' ? String((f as Record<string, unknown>).path).trim() : ''
      if (!mine(p)) return outside(p)
    }
    return null
  }
  if (tool === 'read_live_file' || tool === 'revert_live_file' || tool === 'remove_live_file') {
    const p = typeof args.path === 'string' ? args.path.trim() : ''
    return mine(p) ? null : outside(p)
  }
  return null
}
