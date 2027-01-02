import 'server-only'
/**
 * A player's place in a gifted world, kept on their account. Wendell, 2027-01-02: "We need her progress saved to an
 * account and for her to be able to own the world".
 *
 * A live page runs in an opaque sandbox (store.ts, LIVE_CSP): it has no sign-in cookie and no storage, so its progress
 * lived only in the page's address. The claim page is signed in, so it hands the world a save key in the link's fragment.
 * The save key names one player and one world, opens only /api/worlds/<world>/progress, and stops working when the
 * player no longer keeps the world or after 60 days; opening the gift link again makes a new one.
 *
 *   wp1.<player, base64url>.<world>.<expiry, unix seconds>.<HMAC-SHA256 of the first four parts, base64url>
 *
 * The saved text is the world's own. A world that seals its owner's answers seals its save with the same key before it
 * sends it (live pg-state.js), so this server never holds those words in the clear.
 */
import { createHmac, timingSafeEqual } from 'node:crypto'
import { db } from '@/lib/db'
import { ensureOwnerHomeRecord } from '@/lib/between/farm-store'
import { WORLD_SLUG, keepsWorld } from './world-stewards'

const VERSION = 'wp1'
export const SAVE_KEY_MAX_AGE = 60 * 60 * 24 * 60
export const MAX_SAVE_CHARS = 200_000
export const RUN = /^[a-z0-9]{4,24}$/

function secret(): Buffer | null {
  const base = process.env.PLAYER_SESSION_SECRET || process.env.MCP_OAUTH_SECRET || process.env.COUNCIL_MENU_TOKEN || ''
  return base.length < 16 ? null : createHmac('sha256', base).update('bars-engine world-progress v1').digest()
}
const mac = (k: Buffer, payload: string) => createHmac('sha256', k).update(payload).digest('base64url')
const nowSeconds = () => Math.floor(Date.now() / 1000)

/** The save key for one player in one world, or null when this server has no signing secret. */
export function signSaveKey(playerId: string, world: string, now = nowSeconds()): string | null {
  const k = secret()
  if (!k || !playerId || !WORLD_SLUG.test(world)) return null
  const payload = `${VERSION}.${Buffer.from(playerId, 'utf8').toString('base64url')}.${world}.${now + SAVE_KEY_MAX_AGE}`
  return `${payload}.${mac(k, payload)}`
}

/** The player a save key names for this world, or null when it is altered, expired or made for another world. */
export function verifySaveKey(value: unknown, world: string, now = nowSeconds()): string | null {
  const k = secret()
  if (typeof value !== 'string' || !k) return null
  const parts = value.split('.')
  if (parts.length !== 5 || parts[0] !== VERSION || parts[2] !== world) return null
  if (!/^\d{1,12}$/.test(parts[3]) || Number(parts[3]) <= now) return null
  const expected = Buffer.from(mac(k, parts.slice(0, 4).join('.'))), given = Buffer.from(parts[4])
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null
  return Buffer.from(parts[1], 'base64url').toString('utf8') || null
}

/** A link into the world with the save key in its fragment, which no server reads. */
export function withSaveKey(path: string, playerId: string, world: string): string {
  const key = signSaveKey(playerId, world)
  return key ? `${path}${path.includes('#') ? '&' : '#'}sv=${key}` : path
}

type Save = { run: string; save: string; at: string }
type Kept = Save & { before?: Save }

async function where(playerId: string, world: string) {
  const home = await ensureOwnerHomeRecord(db, playerId)
  return home.status === 'owned' ? { gardenId_playerId_key: { gardenId: home.homeId, playerId, key: `world:${world}` } } : null
}

/** Who may save here now: the save key must hold and its player must still keep the world. */
export async function saverOf(key: unknown, world: string): Promise<string | null> {
  const player = verifySaveKey(key, world)
  return player && (await keepsWorld(player, world)) ? player : null
}

export async function readProgress(playerId: string, world: string): Promise<Save | null> {
  const w = await where(playerId, world)
  if (!w) throw new Error('no home to keep progress in')
  const kept = (await db.betweenPrivate.findUnique({ where: w }))?.data as Kept | undefined
  return kept?.save ? { run: kept.run, save: kept.save, at: kept.at } : null
}

/** Keep the newest save. Starting over is a new run, and the run it replaces is kept beside it. */
export async function writeProgress(playerId: string, world: string, run: string, save: string): Promise<string> {
  const w = await where(playerId, world)
  if (!w) throw new Error('no home to keep progress in')
  const at = new Date().toISOString()
  const old = (await db.betweenPrivate.findUnique({ where: w }))?.data as Kept | undefined
  const before = old?.save && old.run !== run ? { run: old.run, save: old.save, at: old.at } : old?.before
  const data = { run, save, at, ...(before ? { before } : {}) }
  await db.betweenPrivate.upsert({ where: w, create: { ...w.gardenId_playerId_key, data }, update: { data } })
  return at
}
