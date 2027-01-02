/**
 * Worldsmith Workshop 0.1 (worldsmith campaign, ticket cmxhw9rmm02782oehbx3n6e43): save, publish and roll back an
 * environment's composition from inside the environment.
 *
 * The live page is sandboxed and holds no credential. The app wrapper (/worldsmith/<env>) relays the workshop's requests
 * to /api/worldsmith/<env>, and this module decides on the server what the signed-in player may do:
 *   owner   (admin role)    publish a new composition revision, roll back to any revision the live store keeps, read drafts
 *   guest   (signed in)     save one draft beside the canon, in which they may only add their own attributed entities
 *   visitor (not signed in) walk the page; nothing is written
 * A guest's draft never touches <env>/composition.json; the owner approves it by opening it and publishing.
 */
import { canon, readRegistry, resolveRef } from '@/lib/live/asset-foundry'
import { instantiateEnvironment } from '@/lib/live/environments'
import { liveManifest, liveUrl, putLiveFile, readLiveFile, revertLiveFile } from '@/lib/live/store'

export type Capability = 'owner' | 'guest' | 'visitor'
export type Who = { id: string; name: string; admin: boolean } | null
export const DRAFTS = 'worldsmith-drafts'
const ENV_ID = /^[a-z0-9][a-z0-9-]{2,47}$/
// 'key', 'tickets' and 'session' are Architecture Workshop 004's routes (bars #1335) beside this one
const RESERVED_IDS = new Set([DRAFTS, 'asset-foundry', 'env-kernel', 'key', 'tickets', 'session'])
const GUEST_KINDS = new Set(['object', 'architecture'])
type Comp = Record<string, unknown> & { entities?: Entity[] }
type Entity = Record<string, unknown> & { id?: string; asset?: string; guest?: { by?: string; name?: string; at?: string }; interact?: { action?: unknown } }

export const capabilityOf = (who: Who): Capability => (!who ? 'visitor' : who.admin ? 'owner' : 'guest')
export function envError(env: string): string | null {
  return ENV_ID.test(env) && !RESERVED_IDS.has(env) ? null : 'not an environment id'
}
const draftPath = (env: string, who: { id: string }) => `${DRAFTS}/${env}/${who.id.replace(/[^A-Za-z0-9_-]/g, '')}.json`

/** The scope a guest has: the draft equals the canon except for entities the guest added, each stamped with their id,
 * each a registry object or architecture part, none carrying a link. Returns the first breach, or null. */
export function guestDraftError(base: Comp, draft: Comp, userId: string, kindOf: (ref: string) => string | null): string | null {
  const strip = (c: Comp) => { const { entities: _e, ...rest } = c; return canon(rest) }
  if (strip(base) !== strip(draft)) return 'a guest may change only entities they placed; the rest of the composition must match the canon'
  const baseEntities = new Map((base.entities ?? []).map(e => [String(e.id), canon(e)]))
  const draftEntities = draft.entities ?? []
  const seen = new Set<string>()
  for (const e of draftEntities) {
    const id = String(e.id ?? '')
    if (!id || seen.has(id)) return `entity id ${id || '(none)'} is missing or repeated`
    seen.add(id)
    if (baseEntities.has(id)) { if (baseEntities.get(id) !== canon(e)) return `${id} belongs to the canon; a guest cannot change it`; continue }
    if (!e.guest || e.guest.by !== userId) return `${id} is not stamped as placed by this guest`
    if (e.interact && (e.interact as { action?: unknown }).action) return `${id}: a guest entity cannot carry a link`
    const kind = typeof e.asset === 'string' ? kindOf(e.asset) : null
    if (!kind || !GUEST_KINDS.has(kind)) return `${id}: a guest may place registry objects and architecture parts only`
  }
  for (const id of baseEntities.keys()) if (!seen.has(id)) return `${id} belongs to the canon; a guest cannot remove it`
  return null
}

async function readJson(path: string): Promise<{ value: Comp; sha: string } | null> {
  const f = await readLiveFile(path)
  if (!f) return null
  return { value: JSON.parse(await new Response(f.body).text()) as Comp, sha: f.entry.sha }
}

export async function workshopState(env: string, who: Who) {
  const capability = capabilityOf(who)
  const m = await liveManifest(true)
  const key = `${env}/composition.json`, cur = m.files[key]
  if (!cur) return { ok: false as const, error: `${env} has no composition` }
  const history = [{ ...cur, current: true }, ...(m.history[key] ?? [])].map(h => ({ sha: h.sha, at: h.at, by: h.by ?? null, current: h.sha === cur.sha }))
  const drafts = capability === 'owner'
    ? Object.entries(m.files).filter(([p]) => p.startsWith(`${DRAFTS}/${env}/`)).map(([p, e]) => ({ path: p, url: liveUrl(p), at: e.at, by: e.by ?? null }))
    : []
  const mine = who && capability === 'guest' ? m.files[draftPath(env, who)] ?? null : null
  return { ok: true as const, capability, user: who ? { id: who.id, name: who.name } : null, sha: cur.sha, history: capability === 'owner' ? history : [], drafts, myDraft: mine ? draftPath(env, who!) : null }
}

export async function saveDraft(env: string, who: Who, composition: Comp) {
  const capability = capabilityOf(who)
  if (!who || capability === 'visitor') return { ok: false as const, status: 401, error: 'sign in to save a draft' }
  const base = await readJson(`${env}/composition.json`)
  if (!base) return { ok: false as const, status: 404, error: `${env} has no composition` }
  if (capability === 'guest') {
    const { registry } = await readRegistry()
    const kindOf = (ref: string) => { try { return resolveRef(registry, ref)[0]?.asset.kind ?? null } catch { return null } }
    const err = guestDraftError(base.value, composition, who.id, kindOf)
    if (err) return { ok: false as const, status: 403, error: err }
  }
  const draft = { ...composition, environment: env, draft: { by: who.id, name: who.name, base: base.sha, at: new Date().toISOString(), approved: false } }
  const path = draftPath(env, who)
  const r = await putLiveFile(path, new TextEncoder().encode(JSON.stringify(draft, null, 1)), `worldsmith:${who.id}`)
  return { ok: true as const, path, sha: r.sha, url: r.url }
}

export async function publish(env: string, who: Who, composition: Comp, replaces: string | undefined) {
  if (capabilityOf(who) !== 'owner') return { ok: false as const, status: 403, error: 'only the owner publishes' }
  const { draft: _d, ...comp } = composition as Comp & { draft?: unknown }
  const r = await instantiateEnvironment({ environment: env, composition: comp, replaces }, `worldsmith:${who!.id}`)
  if (!r.ok) return { ok: false as const, status: 422, error: 'some references do not resolve', unresolved: r.unresolved }
  return { ok: true as const, sha: r.composition?.sha ?? null, url: r.url, resolved: r.resolved?.length ?? 0 }
}

export async function rollback(env: string, who: Who, sha: string) {
  if (capabilityOf(who) !== 'owner') return { ok: false as const, status: 403, error: 'only the owner rolls back' }
  if (!/^[0-9a-f]{64}$/.test(sha)) return { ok: false as const, status: 400, error: 'sha must be 64 hex characters' }
  const r = await revertLiveFile(`${env}/composition.json`, sha, `worldsmith:${who!.id}`)
  return { ok: true as const, sha: r.sha, previous: r.previous }
}

export async function readDraft(env: string, who: Who, path: string) {
  if (capabilityOf(who) !== 'owner' && !(who && path === draftPath(env, who))) return null
  if (!path.startsWith(`${DRAFTS}/${env}/`)) return null
  return (await readJson(path))?.value ?? null
}
