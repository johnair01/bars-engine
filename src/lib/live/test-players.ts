import 'server-only'
/**
 * Test players an agent can play as, with no password anywhere.
 *
 * Wendell, 2026-12-30: "Making a test account isn't mine to do it's an essential capacity of the game world and there's
 * even feature in admin to do it". The admin spawner (spawnTestPlayer in src/actions/admin.ts) shows the new player's
 * email and password on screen, and an agent may neither see nor type a password, so an agent could not run a
 * newcomer's path end to end with it.
 *
 * So the owner's connection spawns a test player through the board (test_player), and that player has no password at
 * all: its account holds no password hash, so the sign-in form can never open it. An agent then calls board tools as
 * that player under the newcomer grant, and the owner can open a one-use link that signs a browser in as that player,
 * for a walk on a phone. Both work only for a player this module spawned and recorded, never for a real person.
 *
 * Records live in the board store, board `council`, collection `test-players`, one document per test player.
 */
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { db } from '@/lib/db'

export const TEST_PLAYER_COLLECTION = 'test-players'
const BOARD = 'council'
const MAX_TEST_PLAYERS = 200

export const LINK_MINUTES_DEFAULT = 60
export const LINK_MINUTES_MAX = 24 * 60
/** Where a sign-in link lands when the owner names nowhere else: the signed-in Commons. */
export const LINK_LANDING_DEFAULT = '/board/creations/commons'
/** A browser signed in by a link stays signed in this long. */
export const LINK_SESSION_SECONDS = 12 * 60 * 60

/** One sign-in link. Only the token's SHA-256 is kept; the token is answered once, to the owner, when it is made. */
export type TestPlayerLink = { id: string; hash: string; landing: string; createdBy: string; at: string; expiresAt: string; usedAt?: string }
export type TestPlayerDoc = { player: string; name: string; email: string; spawnedBy: string; at: string; links: TestPlayerLink[] }

/** Test players' addresses use a domain that can never receive mail (RFC 2606), so nobody can claim one by email. */
export const TEST_EMAIL_DOMAIN = 'test-players.invalid'
const PLAYER_ID = /^[A-Za-z0-9_-]{3,64}$/

const hashOf = (token: string) => createHash('sha256').update(token).digest('hex')
const sameHash = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b))

/** What the owner may see of a link: never its hash. */
export const linkView = (l: TestPlayerLink, now = Date.now()) => {
  const { hash: _hash, ...rest } = l
  return { ...rest, state: l.usedAt ? 'used' : Date.parse(l.expiresAt) <= now ? 'expired' : 'open' }
}
export const testPlayerView = (d: TestPlayerDoc) => ({ player: d.player, name: d.name, spawnedBy: d.spawnedBy, at: d.at, links: d.links.map((l) => linkView(l)) })

async function docOf(player: string): Promise<TestPlayerDoc | null> {
  if (!PLAYER_ID.test(player)) return null
  const row = await db.boardSave.findFirst({
    where: { board: BOARD, collection: TEST_PLAYER_COLLECTION, docId: player },
    orderBy: [{ receivedAt: 'desc' }, { id: 'desc' }],
    select: { data: true },
  })
  const d = (row?.data ?? null) as unknown as Partial<TestPlayerDoc> | null
  if (!d || d.player !== player) return null
  return { player, name: String(d.name ?? ''), email: String(d.email ?? ''), spawnedBy: String(d.spawnedBy ?? ''), at: String(d.at ?? ''), links: Array.isArray(d.links) ? d.links : [] }
}

async function saveDoc(doc: TestPlayerDoc, source: string): Promise<void> {
  await db.boardSave.create({ data: {
    board: BOARD, collection: TEST_PLAYER_COLLECTION, docId: doc.player, data: doc as object, source,
    recordedAt: new Date(), record: 'test player record; not an answer',
  } })
}

/** The test player's record, or null when this id is not a player this module spawned. */
export const testPlayerOf = (player: string) => docOf(player)

/** Every test player, newest first. */
export async function listTestPlayers(): Promise<TestPlayerDoc[]> {
  const rows = await db.boardSave.findMany({
    where: { board: BOARD, collection: TEST_PLAYER_COLLECTION },
    orderBy: [{ receivedAt: 'desc' }, { id: 'desc' }],
    distinct: ['docId'],
    take: MAX_TEST_PLAYERS,
    select: { docId: true, data: true },
  })
  return rows.map((r) => r.data as unknown as TestPlayerDoc).filter((d) => d && typeof d.player === 'string')
}

const NAME = /^[\p{L}\p{N} .'-]{1,40}$/u

/**
 * Spawn a test player: an invite (the Player model needs one), an account with no password hash, and a player who has
 * not been through orientation, so it meets the game the way a newcomer does.
 */
export async function spawnTestPlayer(args: { name?: unknown }, spawnedBy: string):
  Promise<{ ok: true; doc: TestPlayerDoc } | { ok: false; error: string }> {
  const stamp = `${Date.now()}${randomBytes(3).toString('hex')}`
  const asked = typeof args.name === 'string' ? args.name.trim() : ''
  if (asked && !NAME.test(asked)) return { ok: false, error: 'name is letters, numbers and spaces, up to 40 characters' }
  const name = asked || `Test newcomer ${stamp.slice(-4)}`
  const email = `test.newcomer.${stamp}@${TEST_EMAIL_DOMAIN}`
  const invite = await db.invite.create({ data: { token: `test_player_${stamp}`, maxUses: 1, status: 'active' } })
  // No passwordHash: the sign-in form can never open this account, and no password exists to show anyone.
  const account = await db.account.create({ data: { email } })
  const player = await db.player.create({ data: {
    accountId: account.id, name, contactType: 'email', contactValue: email, inviteId: invite.id,
    onboardingComplete: false, hasSeenWelcome: false,
  } })
  const doc: TestPlayerDoc = { player: player.id, name, email, spawnedBy, at: new Date().toISOString(), links: [] }
  await saveDoc(doc, `mcp:${spawnedBy}`)
  return { ok: true, doc }
}

/** Make a one-use sign-in link for a test player. The token is answered once and never stored. */
export async function createSignInLink(player: string, args: { minutes?: unknown; landing?: unknown }, createdBy: string, isSafePath: (p: string) => boolean):
  Promise<{ ok: true; token: string; link: ReturnType<typeof linkView> } | { ok: false; error: string }> {
  const doc = await docOf(player)
  if (!doc) return { ok: false, error: `${player || '(no player)'} is not a test player; a link signs in only as a player test_player spawned` }
  const minutes = typeof args.minutes === 'number' && Number.isFinite(args.minutes)
    ? Math.min(Math.max(Math.round(args.minutes), 5), LINK_MINUTES_MAX) : LINK_MINUTES_DEFAULT
  const landing = typeof args.landing === 'string' && args.landing.trim() ? args.landing.trim() : LINK_LANDING_DEFAULT
  if (!isSafePath(landing)) return { ok: false, error: `${landing}: landing is a path on this site, e.g. ${LINK_LANDING_DEFAULT}` }
  const token = randomBytes(32).toString('base64url')
  const now = Date.now()
  const link: TestPlayerLink = {
    id: hashOf(token).slice(0, 12), hash: hashOf(token), landing, createdBy,
    at: new Date(now).toISOString(), expiresAt: new Date(now + minutes * 60_000).toISOString(),
  }
  await saveDoc({ ...doc, links: [...doc.links, link] }, `mcp:${createdBy}`)
  return { ok: true, token, link: linkView(link, now) }
}

export type LinkRefusal = 'unknown' | 'used' | 'expired'

/** Pure: the open link this token names on this record, or why it is not open. Exported for the test. */
export function openLink(doc: TestPlayerDoc, token: string, now: number): { ok: true; link: TestPlayerLink } | { ok: false; why: LinkRefusal } {
  if (!token) return { ok: false, why: 'unknown' }
  const h = hashOf(token)
  const link = doc.links.find((l) => sameHash(l.hash, h))
  if (!link) return { ok: false, why: 'unknown' }
  if (link.usedAt) return { ok: false, why: 'used' }
  if (Date.parse(link.expiresAt) <= now) return { ok: false, why: 'expired' }
  return { ok: true, link }
}

/** Reads only: is this link open now? The link page draws from it, so a preview cannot spend it. */
export async function checkSignInLink(player: string, token: string) {
  const doc = await docOf(player)
  if (!doc) return { ok: false as const, why: 'unknown' as const }
  const open = openLink(doc, token, Date.now())
  return open.ok ? { ok: true as const, name: doc.name, landing: open.link.landing } : open
}

/** Spend the link. The record is read again just before the write, so a link used a moment ago is refused. */
export async function useSignInLink(player: string, token: string):
  Promise<{ ok: true; landing: string } | { ok: false; why: LinkRefusal }> {
  const doc = await docOf(player)
  if (!doc) return { ok: false, why: 'unknown' }
  const open = openLink(doc, token, Date.now())
  if (!open.ok) return open
  const usedAt = new Date().toISOString()
  await saveDoc({ ...doc, links: doc.links.map((l) => (l.id === open.link.id ? { ...l, usedAt } : l)) }, `link:${open.link.id}`)
  return { ok: true, landing: open.link.landing }
}
