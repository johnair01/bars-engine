/**
 * Universal Asset Foundry registry 0.1 (council records universal-asset-foundry-001 and
 * universal-asset-foundry-001-proof-receipt; ticket cmxhw9pa402762oehsu90d75x).
 *
 * The registry is one live file, `asset-foundry/registry.json`, so it rides the live store's content-addressed history
 * and needs no new store. An asset has a stable id and immutable revisions; a reference is `uaf:<id>@<sha256>`.
 * - A file revision names a site path; its sha is the SHA-256 of the bytes that path held when it was registered.
 * - A composed revision (character, object, part, material, variation) carries a spec; its sha is the SHA-256 of
 *   canon(spec), so the spec pins every revision it builds from.
 * The browser resolver (/live/asset-foundry/resolver.js) checks the same hashes. Registering never edits a revision:
 * it appends one and moves `current`.
 */
import { createHash } from 'crypto'
import { StaleSha, putLiveFile, readLiveFile, readLiveRevision } from '@/lib/live/store'

export const REGISTRY_PATH = 'asset-foundry/registry.json'
export const REGISTRY_SCHEMA = 'uaf-registry-0.1'
export const KINDS = ['character', 'glb', 'identity', 'object', 'architecture', 'building', 'material', 'texture', 'animation', 'rig',
  'head', 'hair', 'spirit', 'vegetation', 'ui', 'audio', 'voice', 'code', 'data', 'recipe', 'variation'] as const
const ID = /^[a-z0-9][a-z0-9._-]{1,79}$/
const SHA = /^[0-9a-f]{64}$/
const REF = /^uaf:([a-z0-9][a-z0-9._-]*)@([0-9a-f]{64})$/

export type Revision = { sha: string; path?: string; size?: number; spec?: Record<string, unknown>; imports?: Record<string, string>;
  deps?: string[]; at?: string; by?: string; note?: string }
export type Asset = { id: string; kind: string; label: string; current: string; revisions: Revision[]; provenance?: Record<string, unknown>;
  custody?: Record<string, unknown>; qualification?: Record<string, unknown>; compat?: Record<string, unknown>; tags?: string[] }
export type Registry = { schema: string; title?: string; ticket?: string; readme?: string; assets: Asset[] }

/** Canonical JSON: object keys sorted, no whitespace. Python: json.dumps(v, sort_keys=True, separators=(',',':'), ensure_ascii=False). */
export function canon(v: unknown): string {
  if (Array.isArray(v)) return '[' + v.map(canon).join(',') + ']'
  if (v && typeof v === 'object') return '{' + Object.keys(v as object).sort().map(k => JSON.stringify(k) + ':' + canon((v as Record<string, unknown>)[k])).join(',') + '}'
  return JSON.stringify(v)
}
export const sha256 = (b: Uint8Array | string) => createHash('sha256').update(b).digest('hex')
export const specSha = (spec: unknown) => sha256(Buffer.from(canon(spec), 'utf8'))
export function parseRef(ref: string): { id: string; sha: string } | null { const m = REF.exec(ref.trim()); return m ? { id: m[1], sha: m[2] } : null }
export const refOf = (a: Asset, sha = a.current) => `uaf:${a.id}@${sha}`
/** A site path such as /live/<game>/<file> answers the live key <game>/<file>; any other site path is not in the live store. */
export const liveKey = (path: string) => (path.startsWith('/live/') ? path.slice(6).split('?')[0] : null)

export async function readRegistry(): Promise<{ registry: Registry; sha: string | null }> {
  const got = await readLiveFile(REGISTRY_PATH)
  if (!got) return { registry: { schema: REGISTRY_SCHEMA, assets: [] }, sha: null }
  const registry = JSON.parse(await new Response(got.body).text()) as Registry
  if (registry.schema !== REGISTRY_SCHEMA) throw new Error(`registry schema ${registry.schema} is not ${REGISTRY_SCHEMA}`)
  return { registry, sha: got.entry.sha }
}

export function listAssets(reg: Registry, f: { kind?: string; q?: string; limit?: number } = {}) {
  const q = f.q?.toLowerCase().split(/\s+/).filter(Boolean) ?? []
  return reg.assets
    .filter(a => !f.kind || a.kind === f.kind)
    .filter(a => q.every(w => [a.id, a.label, a.kind, ...(a.tags ?? []), JSON.stringify(a.provenance ?? {})].join(' ').toLowerCase().includes(w)))
    .slice(0, f.limit ?? 100)
    .map(a => ({ id: a.id, kind: a.kind, label: a.label, ref: refOf(a), revisions: a.revisions.length, qualification: a.qualification?.status ?? 'unqualified',
      drive: Boolean(a.custody?.drive) }))
}

/** Every revision a ref needs, depth first, each once: the asset graph an environment must load. */
export function resolveRef(reg: Registry, ref: string, seen = new Set<string>()): { ref: string; asset: Asset; rev: Revision }[] {
  const p = parseRef(ref)
  if (!p) throw new Error(`not a pinned reference: ${ref} (want uaf:<id>@<sha256>)`)
  const asset = reg.assets.find(a => a.id === p.id)
  if (!asset) throw new Error(`asset not registered: ${p.id}`)
  const rev = asset.revisions.find(r => r.sha === p.sha)
  if (!rev) throw new Error(`revision not registered: ${ref}; held: ${asset.revisions.map(r => r.sha.slice(0, 12)).join(', ')}`)
  if (seen.has(ref)) return []
  seen.add(ref)
  const deps = [...(rev.deps ?? []), ...Object.values(rev.imports ?? {}), ...Object.values(rev.spec ?? {}).filter((v): v is string => typeof v === 'string' && v.startsWith('uaf:'))]
  return [...[...new Set(deps)].flatMap(d => resolveRef(reg, d, seen)), { ref, asset, rev }]
}

export function revisionUrl(rev: Revision, base = 'https://bars-engine.vercel.app') {
  if (!rev.path) return null
  return `${base}${rev.path}${rev.path.includes('?') ? '&' : '?'}v=${rev.sha}`
}

/** True when the registry pins `sha` to the live path `key`: the live route may then serve that blob after history drops it. */
export async function registryPins(key: string, sha: string): Promise<boolean> {
  try {
    const { registry } = await readRegistry()
    return registry.assets.some(a => a.revisions.some(r => r.sha === sha && r.path && liveKey(r.path) === key))
  } catch { return false }
}

export type RegisterInput = { id: string; kind: string; label: string; path?: string; sha?: string; spec?: Record<string, unknown>;
  imports?: Record<string, string>; provenance?: Record<string, unknown>; custody?: Record<string, unknown>; qualification?: Record<string, unknown>;
  compat?: Record<string, unknown>; tags?: string[]; note?: string }

/**
 * Validate one registration against the registry and the bytes, and answer the new registry. A file revision is hashed
 * here from the live store (the current bytes, or the history entry `sha` names); a caller cannot assert a hash it did
 * not serve. A spec revision must name only registered refs. Pure apart from reading live bytes.
 */
export async function planRegistration(reg: Registry, input: RegisterInput, by: string, now = new Date()): Promise<{ registry: Registry; ref: string; created: boolean; same: boolean }> {
  if (!ID.test(input.id ?? '')) throw new Error('id must be lowercase letters, digits, dot, dash or underscore (2-80)')
  if (!(KINDS as readonly string[]).includes(input.kind)) throw new Error(`kind must be one of ${KINDS.join(', ')}`)
  if (!input.label?.trim()) throw new Error('label is required')
  if (Boolean(input.path) === Boolean(input.spec)) throw new Error('give exactly one of path (a file revision) or spec (a composed revision)')
  const rev: Revision = { sha: '', at: now.toISOString(), by }
  if (input.note) rev.note = input.note
  if (input.path) {
    const key = liveKey(input.path)
    if (!key) throw new Error('path must be a /live/<game>/<file> path (deposit other originals with foundry_file_* and name them in custody)')
    const got = input.sha ? await readLiveRevision(key, input.sha) : await readLiveFile(key)
    if (!got) throw new Error(input.sha ? `${input.path} never held ${input.sha.slice(0, 12)} (list_live_files shows its history)` : `${input.path} is not live`)
    const bytes = new Uint8Array(await new Response(got.body).arrayBuffer())
    rev.sha = sha256(bytes); rev.path = input.path; rev.size = bytes.length
    if (input.sha && rev.sha !== input.sha) throw new Error(`hash mismatch: store answered ${rev.sha.slice(0, 12)} for ${input.sha.slice(0, 12)}`)
    if (input.imports) {
      for (const [spec, ref] of Object.entries(input.imports)) if (!spec.startsWith('.')) throw new Error(`import ${spec} is not relative`); else resolveRef(reg, ref)
      rev.imports = input.imports; rev.deps = Object.values(input.imports)
    }
  } else {
    const spec = input.spec as Record<string, unknown>
    const refs = Object.values(spec).filter((v): v is string => typeof v === 'string' && v.startsWith('uaf:'))
    for (const r of refs) resolveRef(reg, r)
    rev.spec = spec; rev.sha = specSha(spec); rev.deps = refs
  }
  const ref = `uaf:${input.id}@${rev.sha}`
  const assets = reg.assets.map(a => ({ ...a }))
  let asset = assets.find(a => a.id === input.id)
  const created = !asset
  if (asset && asset.kind !== input.kind) throw new Error(`${input.id} is a ${asset.kind}; an id keeps its kind`)
  if (asset?.revisions.some(r => r.sha === rev.sha)) {
    if (asset.current === rev.sha) return { registry: reg, ref, created: false, same: true }
    asset.current = rev.sha
    return { registry: { ...reg, assets }, ref, created: false, same: false }
  }
  if (!asset) { asset = { id: input.id, kind: input.kind, label: input.label.trim(), current: rev.sha, revisions: [] }; assets.push(asset) }
  asset.revisions = [rev, ...asset.revisions]; asset.current = rev.sha; asset.label = input.label.trim()
  for (const k of ['provenance', 'custody', 'qualification', 'compat'] as const) if (input[k]) asset[k] = input[k]
  if (input.tags) asset.tags = input.tags
  return { registry: { ...reg, assets }, ref, created, same: false }
}

/** Registrations in this server instance take turns, so two calls here never read the same registry. */
let registryTurn: Promise<unknown> = Promise.resolve()

/**
 * Reads the registry, plans the registration and writes it back only if the registry's live sha is still the one read
 * (compare-and-swap). When the sha moved, another writer got in between: read again and retry once, then refuse.
 * The blob store has no conditional write, so a writer on another server instance can still land between the check and
 * the write; the check shrinks that window to one manifest write and the turn queue closes it inside one instance.
 */
export function registerAsset(input: RegisterInput, by: string) {
  const run = registryTurn.then(() => registerOnce(input, by, 2), () => registerOnce(input, by, 2))
  registryTurn = run.catch(() => undefined)
  return run
}

async function registerOnce(input: RegisterInput, by: string, tries: number): Promise<{ ref: string; created: boolean; same: boolean; registrySha: string | null; previousRegistry?: string | null }> {
  const { registry, sha } = await readRegistry()
  const plan = await planRegistration(registry, input, by)
  if (plan.same) return { ref: plan.ref, created: false, same: true, registrySha: sha }
  try {
    const put = await putLiveFile(REGISTRY_PATH, new TextEncoder().encode(JSON.stringify(plan.registry, null, 1) + '\n'), by, { sha })
    return { ref: plan.ref, created: plan.created, same: false, registrySha: put.sha, previousRegistry: put.previous }
  } catch (e) {
    if (e instanceof StaleSha) {
      if (tries > 1) return registerOnce(input, by, tries - 1)
      throw new Error(`registry moved twice while registering ${input.id}; nothing was written, call register_asset again`)
    }
    throw e
  }
}
