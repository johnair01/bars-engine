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
 * So a grant names one world (a live game slug) and one person. It opens the live-store tools in STEWARD_TOOLS
 * (src/lib/mcp-oauth) for paths under `<world>/` and nothing else: no board, no other world, no other player's BARs, no
 * admin tool. This is a different thing from the Council "steward" role in src/lib/council/access.ts, which manages
 * invites, and from InstanceMembership roleKey `steward`, which edits a campaign; neither is read or written here.
 *
 * Grants live in the board store, board `council`, collection `world-stewards`, one document per world. Only the owner's
 * connection writes them (steward_world, which a newcomer, member, lane or read-only grant cannot call). A grant names
 * a player id, or an email that counts only once the account has proved it (Google or GitHub sign-in sets
 * emailVerifiedAt; a password signup leaves it empty, so typing someone's address claims nothing).
 */
import { db } from '@/lib/db'

export const STEWARD_COLLECTION = 'world-stewards'
const BOARD = 'council'
const MAX_WORLDS = 500

export type StewardEntry = { player?: string; email?: string; grantedBy: string; at: string }
export type WorldStewardDoc = { world: string; stewards: StewardEntry[] }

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
    return { world: r.docId, stewards: Array.isArray(d.stewards) ? d.stewards : [] }
  })
}

async function grantOf(world: string): Promise<WorldStewardDoc> {
  const row = await db.boardSave.findFirst({
    where: { board: BOARD, collection: STEWARD_COLLECTION, docId: world },
    orderBy: [{ receivedAt: 'desc' }, { id: 'desc' }],
    select: { data: true },
  })
  const d = (row?.data ?? {}) as Partial<WorldStewardDoc>
  return { world, stewards: Array.isArray(d.stewards) ? d.stewards : [] }
}

/** Pure: which worlds the grants give this player, given the player's verified email (or null). Exported for the test. */
export function worldsFrom(grants: WorldStewardDoc[], playerId: string, verifiedEmail: string | null): string[] {
  const email = verifiedEmail ? normalEmail(verifiedEmail) : null
  return grants
    .filter((g) => g.stewards.some((s) => (s.player && s.player === playerId) || (email && s.email && normalEmail(s.email) === email)))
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
  return { world: doc.world, stewards: remove ? kept : [...kept, { ...(who.player ? { player: who.player } : {}), ...(email ? { email } : {}), grantedBy, at }] }
}

export type GrantArgs = { world?: unknown; player?: unknown; email?: unknown; remove?: unknown }

/** steward_world: add or remove one steward of one world. The caller is already known to be the owner's connection. */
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
  const doc = nextGrant(before, { player, email }, remove, grantedBy, new Date().toISOString())
  const changed = JSON.stringify(doc.stewards.map((s) => [s.player, s.email])) !== JSON.stringify(before.stewards.map((s) => [s.player, s.email]))
  if (changed) await db.boardSave.create({ data: {
    board: BOARD, collection: STEWARD_COLLECTION, docId: world, data: doc as object, source: `mcp:${grantedBy}`,
    recordedAt: new Date(), record: 'world steward grant; not an answer',
  } })
  return { ok: true, doc, changed }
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
