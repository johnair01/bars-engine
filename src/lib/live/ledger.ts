/**
 * Contextual Foundry Ledger 0.1 (council ticket cmxi6xkbr02c72oehc338pc1i).
 *
 * A book of the Universal Asset Foundry shows the current room first, then its environment, then the whole Foundry the
 * owner may browse. The owner keeps a room's exhibit: pinned asset revisions, in order, each marked shared or private.
 * Publishing writes a visitor manifest that a room-link viewer reads; the viewer never sees the catalog, a private
 * original, a link into another room, or an edit control.
 *
 * Nothing here is new infrastructure. The exhibit and the published manifest are two files on the live store's KIT
 * shelf (`foundry-ledger/rooms/<room>/`), which is never served at /live, and which keeps the ten last versions of every
 * path, so rollback is the store's own revert. The asset catalog is the Universal Asset Foundry registry. The session
 * is the one the Worldsmith Workshop reads (src/lib/auth). The browser gets answers from /api/ledger/<room> and holds
 * no catalog and no credential.
 *
 * Authority is decided on the server from the session:
 *   owner    (admin role)   browse the catalog, edit the exhibit, preview as visitor, publish, roll back
 *   visitor  (anyone)       read the published manifest of the room they were linked to, only entries still shared
 * A revoke is immediate: a visitor's answer is the published manifest narrowed to what the exhibit still shares, so
 * unsharing or unpinning hides an entry before the next publish, and a rollback never revives a revoked entry.
 */
import { foundryFileRecord } from '@/lib/board/foundry-files'
import { specSha } from '@/lib/live/asset-foundry'
import { randomUUID } from 'node:crypto'
import { listAssets, parseRef, readRegistry, resolveRef, REGISTRY_SCHEMA, type Asset, type Registry, type Revision } from '@/lib/live/asset-foundry'
import { refsIn } from '@/lib/live/environments'
import { liveManifest, listKitFiles, putKitFile, readKitFile, readLiveFile, revertKitFile } from '@/lib/live/store'
import { envError, capabilityOf, type Who } from '@/lib/live/worldsmith'

export const LEDGER_SCHEMA = 'foundry-ledger-0.1'
export const LEDGER_GAME = 'foundry-ledger'
export const MAX_PINS = 60
export const SCOPES = ['room', 'environment', 'foundry'] as const
export type Scope = (typeof SCOPES)[number]

export type Pin = { ref: string; shared: boolean; grant?: string; label?: string; note?: string }
export type Exhibit = { schema: typeof LEDGER_SCHEMA; room: string; pins: Pin[]; updated?: { by: string; at: string } }
export type VisitorEntry = {
  ref: string; grant?: string; kind: string; label: string; note: string | null; tags: string[]
  revision: { sha: string; size: number | null }
  preview: { url: string; type: 'image' | 'model' } | null
}
export type Published = {
  schema: typeof LEDGER_SCHEMA; room: string; rev: number; at: string; by: string
  audience: { mode: 'link-viewers'; confirmedBy: string; confirmedAt: string; sharedRefs: string[] }
  entries: VisitorEntry[]
}
export type Version = { sha: string; at: string; by: string | null; current: boolean }

export interface LedgerStore {
  read<T>(path: string): Promise<{ value: T; sha: string } | null>
  write(path: string, value: unknown, by: string): Promise<{ sha: string }>
  history(path: string): Promise<Version[]>
  revert(path: string, sha: string, by: string): Promise<{ sha: string }>
}
export interface Deps {
  store: LedgerStore
  registry(): Promise<Registry>
  /** The room's kernel composition, or null when the room does not exist. */
  composition(room: string): Promise<Record<string, unknown> | null>
  /** Every environment's refs, so the catalog can say which rooms use an asset. */
  compositions(): Promise<{ room: string; refs: string[] }[]>
  /** Every room that keeps an exhibit, with the refs pinned there (owner-side cross-reference only). */
  exhibits(): Promise<{ room: string; refs: string[] }[]>
  now(): Date
}

const exhibitPath = (room: string) => `${LEDGER_GAME}/rooms/${room}/exhibit.json`
const publishedPath = (room: string) => `${LEDGER_GAME}/rooms/${room}/published.json`
const enc = (v: unknown) => new TextEncoder().encode(JSON.stringify(v, null, 1) + '\n')
const IMAGE = /\.(png|jpe?g|webp|gif|svg)$/i
const MODEL = /\.glb$/i

/** The live-store deps: kit shelf for the ledger's files, the registry, and the kernel compositions. */
export function liveDeps(): Deps {
  return {
    store: {
      async read<T>(path: string) {
        const f = await readKitFile(path)
        return f ? { value: JSON.parse(await new Response(f.body).text()) as T, sha: f.entry.sha } : null
      },
      async write(path, value, by) { const r = await putKitFile(path, enc(value), by); return { sha: r.sha } },
      async history(path) {
        const l = await listKitFiles(LEDGER_GAME)
        const cur = l.files[path]
        if (!cur) return []
        return [{ ...cur, current: true }, ...(l.history[path] ?? [])].map(h => ({ sha: h.sha, at: h.at, by: h.by ?? null, current: h.sha === cur.sha }))
      },
      async revert(path, sha, by) { const r = await revertKitFile(path, sha, by); return { sha: r.sha } },
    },
    registry: async () => {
      const publicRegistry = (await readRegistry()).registry
      const held = await readKitFile('foundry-ledger/private-registry.json')
      if (!held) return publicRegistry
      const privateRegistry = JSON.parse(await new Response(held.body).text()) as Registry
      if (privateRegistry.schema !== REGISTRY_SCHEMA) throw new Error('Invalid private registry schema')
      const ids = new Set(publicRegistry.assets.map(a => a.id))
      if (privateRegistry.assets.some(a => ids.has(a.id))) throw new Error('Private registry overlaps public registry')
      return { ...publicRegistry, assets: [...publicRegistry.assets, ...privateRegistry.assets] }
    },
    async composition(room) {
      const scoped = room === 'steven-portal--factory'
      const f = await readLiveFile(`${scoped ? 'steven-portal' : room}/composition.json`)
      if (!f) return null
      const comp = JSON.parse(await new Response(f.body).text()) as Record<string, unknown>
      if (!scoped) return comp
      const ids = new Set(['assetfoundry-desk','assetfoundry-item','worldsmith-desk','mcp-desk','animation-desk','compute-desk','joiner-bench','joiner-axe'])
      return { schema: comp.schema, entities: Array.isArray(comp.entities) ? comp.entities.filter(e => ids.has(e.id)) : [] }
    },
    async compositions() {
      const m = await liveManifest()
      const out: { room: string; refs: string[] }[] = []
      for (const key of Object.keys(m.files).filter(k => k.endsWith('/composition.json') && k.split('/').length === 2)) {
        const f = await readLiveFile(key).catch(() => null)
        if (!f) continue
        try { out.push({ room: key.split('/')[0], refs: [...new Set(refsIn(JSON.parse(await new Response(f.body).text())))] }) } catch { /* skip a broken file */ }
      }
      return out
    },
    async exhibits() {
      const l = await listKitFiles(LEDGER_GAME), out: { room: string; refs: string[] }[] = []
      for (const p of Object.keys(l.files).filter(k => /^foundry-ledger\/rooms\/[^/]+\/exhibit\.json$/.test(k))) {
        const g = await readKitFile(p).catch(() => null)
        if (!g) continue
        try { const e = JSON.parse(await new Response(g.body).text()) as Exhibit; out.push({ room: e.room, refs: e.pins.map(x => x.ref) }) } catch { /* skip */ }
      }
      return out
    },
    now: () => new Date(),
  }
}

type Fail = { ok: false; status: number; error: string }
const fail = (status: number, error: string): Fail => ({ ok: false, status, error })
const who$ = (w: NonNullable<Who>) => `ledger:${w.id}`

function roomError(room: string): string | null { return envError(room) }
const emptyExhibit = (room: string): Exhibit => ({ schema: LEDGER_SCHEMA, room, pins: [] })

function assetOf(reg: Registry, ref: string): { asset: Asset; rev: Revision } | null {
  try { const g = resolveRef(reg, ref); const last = g[g.length - 1]; return last ? { asset: last.asset, rev: last.rev } : null } catch { return null }
}

/** What a room-link viewer may know of a pinned revision: a label, kind, owner's note, tags, the revision hash and a
 * preview. Never provenance, custody, qualification, compat, imports, spec, other revisions or who registered it. */
export function visitorEntry(reg: Registry, pin: Pin, room?: string): VisitorEntry | null {
  const hit = assetOf(reg, pin.ref)
  if (!hit) return null
  const { asset, rev } = hit
  const livePath = rev.path && rev.path.startsWith('/live/') ? rev.path.split('?')[0] : null
  const protectedImage = !livePath && typeof rev.spec?.previewFileId === 'string' && /^[a-f0-9]{64}$/.test(String(rev.spec.previewSha ?? ''))
  const type = livePath ? (IMAGE.test(livePath) ? 'image' : MODEL.test(livePath) ? 'model' : null) : null
  return {
    ref: pin.ref, grant: pin.grant, kind: asset.kind, label: (pin.label?.trim() || asset.label).slice(0, 120), note: pin.note?.trim().slice(0, 400) || null,
    tags: (asset.tags ?? []).slice(0, 12), revision: { sha: rev.sha, size: rev.size ?? null },
    preview: protectedImage && room && pin.grant ? { url: `/api/ledger/${encodeURIComponent(room)}?preview=${encodeURIComponent(pin.ref)}&grant=${encodeURIComponent(pin.grant)}`, type: 'image' } : livePath && type ? { url: `${livePath}?v=${rev.sha}`, type } : null,
  }
}

const sharedRefs = (e: Exhibit) => e.pins.filter(p => p.shared).map(p => p.ref)

async function guardRoom(d: Deps, room: string): Promise<Fail | null> {
  const bad = roomError(room)
  if (bad) return fail(400, bad)
  if (!(await d.composition(room))) return fail(404, `${room} is not a room`)
  return null
}
function ownerOnly(who: Who): Fail | null {
  const c = capabilityOf(who)
  return c === 'owner' ? null : fail(c === 'visitor' ? 401 : 403, 'only the room owner may do this')
}
async function readExhibit(d: Deps, room: string): Promise<{ exhibit: Exhibit; sha: string | null }> {
  const got = await d.store.read<Exhibit>(exhibitPath(room))
  if (!got || got.value.room !== room) return { exhibit: emptyExhibit(room), sha: got?.sha ?? null }
  return { exhibit: got.value, sha: got.sha }
}
function projection(reg: Registry, e: Exhibit, only?: Set<string>): VisitorEntry[] {
  return e.pins.filter(p => p.shared && (!only || only.has(p.ref))).map(p => visitorEntry(reg, p, e.room)).filter((x): x is VisitorEntry => !!x)
}

/** Owner: the exhibit as a visitor would see it if published now, plus the published state and its versions. */
export async function ownerState(d: Deps, room: string, who: Who) {
  const no = ownerOnly(who) ?? (await guardRoom(d, room))
  if (no) return no
  const [{ exhibit, sha }, pub, versions, reg] = await Promise.all([readExhibit(d, room), d.store.read<Published>(publishedPath(room)), d.store.history(publishedPath(room)), d.registry()])
  const unresolved = exhibit.pins.filter(p => !assetOf(reg, p.ref)).map(p => p.ref)
  const pubRefs = pub?.value.audience.sharedRefs ?? []
  return {
    ok: true as const, capability: 'owner' as const, room, exhibit, sha, unresolved,
    published: pub ? { rev: pub.value.rev, at: pub.value.at, by: pub.value.by, sha: pub.sha, sharedRefs: pubRefs } : null,
    unpublished: !pub || JSON.stringify(projection(reg, exhibit)) !== JSON.stringify(pub.value.entries),
    versions, visitorPreview: projection(reg, exhibit),
  }
}

export type CatalogItem = {
  id: string; ref: string; kind: string; label: string; scope: Scope; revisions: number; qualification: unknown; drive: boolean
  preview: VisitorEntry['preview']; pinned: boolean; shared: boolean; uses: string[]; usedBy: string[]; inRooms: string[]; pinnedIn: string[]
}
/**
 * Owner only. Every asset kind, the room's pins first, then what the room's composition already loads, then the rest
 * of the Foundry, filtered and cut on the server. Each item carries its cross-references: the assets its current
 * revision builds from, the assets built from it, the rooms whose composition loads it, and the rooms that exhibit it.
 */
export async function catalog(d: Deps, room: string, who: Who, f: { scope?: string; kind?: string; q?: string; limit?: number; offset?: number } = {}) {
  const no = ownerOnly(who) ?? (await guardRoom(d, room))
  if (no) return no
  if (f.scope && !(SCOPES as readonly string[]).includes(f.scope)) return fail(400, `scope must be one of ${SCOPES.join(', ')}`)
  const [reg, { exhibit }, comp, comps] = await Promise.all([d.registry(), readExhibit(d, room), d.composition(room), d.compositions()])
  const pinIds = new Map(exhibit.pins.map(p => [parseRef(p.ref)?.id ?? '', p]))
  const envIds = new Set<string>()
  for (const r of refsIn(comp)) { try { for (const g of resolveRef(reg, r)) envIds.add(g.asset.id) } catch { /* stale ref: not in this environment's graph */ } }
  const rooms = comps.map(c => ({ room: c.room, ids: new Set(c.refs.map(r => parseRef(r)?.id).filter((x): x is string => !!x)) }))
  const pinnedElsewhere = new Map<string, string[]>()
  for (const x of await d.exhibits()) if (x.room !== room) for (const r of x.refs) { const id = parseRef(r)?.id; if (id) pinnedElsewhere.set(id, [...(pinnedElsewhere.get(id) ?? []), x.room]) }
  const rank: Record<Scope, number> = { room: 0, environment: 1, foundry: 2 }
  const depsOf = (a: Asset) => {
    const rev = a.revisions.find(r => r.sha === a.current)
    return [...new Set([...(rev?.deps ?? []), ...Object.values(rev?.spec ?? {}).filter((v): v is string => typeof v === 'string' && v.startsWith('uaf:'))].map(r => parseRef(r)?.id).filter((x): x is string => !!x))]
  }
  const usedBy = new Map<string, string[]>()
  for (const a of reg.assets) for (const id of depsOf(a)) usedBy.set(id, [...(usedBy.get(id) ?? []), a.id])
  const all = listAssets(reg, { kind: f.kind, q: f.q, limit: 100000 })
  const items: CatalogItem[] = all.map(x => {
    const a = reg.assets.find(y => y.id === x.id) as Asset
    const scope: Scope = pinIds.has(a.id) ? 'room' : envIds.has(a.id) ? 'environment' : 'foundry'
    const pin = pinIds.get(a.id)
    return { id: a.id, ref: x.ref, kind: a.kind, label: a.label, scope, revisions: a.revisions.length, qualification: x.qualification, drive: x.drive,
      preview: (() => { const rev = a.revisions.find(r => r.sha === a.current); if (rev?.spec?.previewFileId && !rev.path) return { type: 'image' as const, url: `/api/ledger/${encodeURIComponent(room)}?owner-preview=${encodeURIComponent(x.ref)}` }; return visitorEntry(reg, { ref: x.ref, shared: false })?.preview ?? null })(),
      pinned: !!pin, shared: !!pin?.shared, uses: depsOf(a), usedBy: usedBy.get(a.id) ?? [], inRooms: rooms.filter(r => r.ids.has(a.id)).map(r => r.room),
      pinnedIn: pinnedElsewhere.get(a.id) ?? [] }
  }).filter(i => !f.scope || i.scope === f.scope).sort((a, b) => rank[a.scope] - rank[b.scope] || a.label.localeCompare(b.label))
  const limit = Math.max(1, Math.min(f.limit ?? 60, 200))
  const counts = { room: 0, environment: 0, foundry: 0 } as Record<Scope, number>
  for (const i of items) counts[i.scope]++
  const offset = Math.max(0, Math.min(items.length, Number.isFinite(f.offset) ? Math.floor(f.offset!) : 0))
  return { ok: true as const, room, total: items.length, counts, offset, nextOffset: offset + limit < items.length ? offset + limit : null, items: items.slice(offset, offset + limit) }
}

export type EditOp =
  | { op: 'pin'; ref: string; shared?: boolean; label?: string; note?: string; at?: number }
  | { op: 'unpin'; ref: string }
  | { op: 'move'; ref: string; to: number }
  | { op: 'share'; ref: string; shared: boolean }
  | { op: 'describe'; ref: string; label?: string; note?: string }

/** Owner: add, remove, reorder and mark pinned revisions. Ops apply in order; if one fails nothing is saved. */
export async function editExhibit(d: Deps, room: string, who: Who, ops: EditOp[], base?: string) {
  const no = ownerOnly(who) ?? (await guardRoom(d, room))
  if (no) return no
  if (!Array.isArray(ops) || ops.length === 0 || ops.length > 40) return fail(400, 'ops must be 1-40 edits')
  const { exhibit, sha } = await readExhibit(d, room)
  if (base !== undefined && (sha ?? '') !== base) return fail(409, 'the exhibit changed since you loaded it; reload and apply again')
  const reg = await d.registry()
  const pins = exhibit.pins.map(p => ({ ...p }))
  const find = (ref: string) => pins.findIndex(p => p.ref === ref)
  for (const o of ops) {
    if (!parseRef(o.ref ?? '')) return fail(400, `${o.ref}: pin a revision, uaf:<id>@<sha256>`)
    const i = find(o.ref)
    if (o.op === 'pin') {
      if (!assetOf(reg, o.ref)) return fail(422, `${o.ref} is not in the registry`)
      if (i >= 0) return fail(409, `${o.ref} is already pinned`)
      if (pins.length >= MAX_PINS) return fail(422, `an exhibit holds at most ${MAX_PINS} pins`)
      const pin: Pin = { ref: o.ref, shared: o.shared === true, grant: o.shared === true ? randomUUID() : undefined }
      if (o.label?.trim()) pin.label = o.label.trim().slice(0, 120)
      if (o.note?.trim()) pin.note = o.note.trim().slice(0, 400)
      const at = Number.isInteger(o.at) ? Math.max(0, Math.min(o.at as number, pins.length)) : pins.length
      pins.splice(at, 0, pin)
    } else {
      if (i < 0) return fail(404, `${o.ref} is not pinned in ${room}`)
      if (o.op === 'unpin') pins.splice(i, 1)
      else if (o.op === 'share') pins[i] = { ...pins[i], shared: o.shared === true, grant: o.shared === true ? (pins[i].shared && pins[i].grant ? pins[i].grant : randomUUID()) : undefined }
      else if (o.op === 'describe') {
        const p = { ...pins[i] }
        if (o.label !== undefined) { if (o.label.trim()) p.label = o.label.trim().slice(0, 120); else delete p.label }
        if (o.note !== undefined) { if (o.note.trim()) p.note = o.note.trim().slice(0, 400); else delete p.note }
        pins[i] = p
      } else if (o.op === 'move') {
        const to = Math.max(0, Math.min(Number.isInteger(o.to) ? o.to : i, pins.length - 1))
        const [p] = pins.splice(i, 1); pins.splice(to, 0, p)
      } else return fail(400, `unknown op ${(o as { op: string }).op}`)
    }
  }
  const next: Exhibit = { schema: LEDGER_SCHEMA, room, pins, updated: { by: who!.id, at: d.now().toISOString() } }
  const w = await d.store.write(exhibitPath(room), next, who$(who!))
  return { ok: true as const, exhibit: next, sha: w.sha, visitorPreview: projection(reg, next) }
}

/**
 * Owner: publish the shared pins as the room's visitor manifest. The owner must confirm the audience by naming every
 * shared revision the link viewers will see; a confirmation that leaves one out, or adds one, is refused.
 */
export async function publish(d: Deps, room: string, who: Who, confirm: { audience?: string; sharedRefs?: string[] }) {
  const no = ownerOnly(who) ?? (await guardRoom(d, room))
  if (no) return no
  if (confirm?.audience !== 'link-viewers') return fail(400, 'confirm the audience: audience must be "link-viewers" (anyone holding the room link)')
  const { exhibit } = await readExhibit(d, room)
  const shared = sharedRefs(exhibit), named = [...new Set(confirm.sharedRefs ?? [])]
  const missing = shared.filter(r => !named.includes(r)), extra = named.filter(r => !shared.includes(r))
  if (missing.length || extra.length) return fail(409, `the confirmation must name exactly what link viewers will see; missing ${missing.length}, not shared ${extra.length}`)
  const reg = await d.registry()
  const entries = projection(reg, exhibit)
  if (entries.length !== shared.length) return fail(422, 'a shared pin no longer resolves in the registry; unpin it first')
  const prev = await d.store.read<Published>(publishedPath(room))
  const at = d.now().toISOString()
  const doc: Published = { schema: LEDGER_SCHEMA, room, rev: (prev?.value.rev ?? 0) + 1, at, by: who!.id,
    audience: { mode: 'link-viewers', confirmedBy: who!.id, confirmedAt: at, sharedRefs: shared }, entries }
  const w = await d.store.write(publishedPath(room), doc, who$(who!))
  return { ok: true as const, rev: doc.rev, sha: w.sha, entries: entries.length, previous: prev?.sha ?? null }
}

/** Owner: point the published manifest back at an earlier version the store holds. The exhibit is untouched. */
export async function rollback(d: Deps, room: string, who: Who, sha: string) {
  const no = ownerOnly(who) ?? (await guardRoom(d, room))
  if (no) return no
  if (!/^[0-9a-f]{64}$/.test(sha ?? '')) return fail(400, 'sha must be 64 hex characters')
  const hist = await d.store.history(publishedPath(room))
  if (!hist.some(h => h.sha === sha)) return fail(404, 'that version is not in this room\'s published history')
  const r = await d.store.revert(publishedPath(room), sha, who$(who!))
  const now = await d.store.read<Published>(publishedPath(room))
  return { ok: true as const, sha: r.sha, rev: now?.value.rev ?? null }
}

/** Owner: preview what a link viewer sees if the exhibit were published now. */
export async function previewAsVisitor(d: Deps, room: string, who: Who) {
  const no = ownerOnly(who) ?? (await guardRoom(d, room))
  if (no) return no
  const { exhibit } = await readExhibit(d, room)
  return { ok: true as const, room, preview: true, entries: projection(await d.registry(), exhibit) }
}

/**
 * Anyone holding the room link: the published manifest narrowed to what the exhibit still shares. Nothing else of the
 * Foundry, no other room, no catalog. `ref` asks for one entry; one that is not on the visitor's list answers 404,
 * the same as a ref that does not exist.
 */
export async function visitorView(d: Deps, room: string, ref?: string) {
  const bad = await guardRoom(d, room)
  if (bad) return bad
  const [pub, { exhibit }] = await Promise.all([d.store.read<Published>(publishedPath(room)), readExhibit(d, room)])
  const stillShared = new Map(exhibit.pins.filter(p => p.shared && p.grant).map(p => [p.ref, p.grant]))
  const entries = (pub?.value.entries ?? []).filter(e => !!e.grant && stillShared.get(e.ref) === e.grant && pub!.value.audience.sharedRefs.includes(e.ref))
  if (ref) {
    const one = entries.find(e => e.ref === ref)
    return one ? { ok: true as const, room, entry: one } : fail(404, 'not found')
  }
  return { ok: true as const, room, rev: pub?.value.rev ?? 0, entries }
}

/** Owner-only registration of an explicitly selected raster representation. Never writes the public registry. */
export async function registerProtectedPreview(d: Deps, who: Who, input: { id: string; label: string; fileId: string; sha: string; kind: string }) {
  const no = ownerOnly(who); if (no) return no
  if (!/^[a-z0-9][a-z0-9._-]{1,79}$/.test(input.id) || !['concept','bar'].includes(input.kind) || !input.label?.trim() || !/^[a-f0-9]{64}$/.test(input.sha)) return fail(400, 'Invalid representation')
  const record = await foundryFileRecord(input.fileId)
  const file = record?.file as { sha: string; size: number; type: string } | undefined
  if (!file || file.sha !== input.sha || !['image/png','image/jpeg','image/webp','image/gif'].includes(file.type)) return fail(404, 'Representation not found')
  const path = 'foundry-ledger/private-registry.json'
  const held = await d.store.read<Registry>(path)
  const registry = held?.value ?? { schema: REGISTRY_SCHEMA, assets: [] }
  const spec = { previewFileId: input.fileId, previewSha: input.sha }
  const sha = specSha(spec), ref = 'uaf:' + input.id + '@' + sha
  const existing = (await d.registry()).assets.find(a => a.id === input.id)
  if (existing) return registry.assets.some(a => a.id === input.id && a.current === sha) ? { ok: true as const, ref } : fail(409, 'Asset identity already exists')
  const asset: Asset = { id: input.id, label: input.label.trim().slice(0,120), kind: input.kind, current: sha, revisions: [{ sha, spec, size: file.size }] }
  await d.store.write(path, { ...registry, assets: [...registry.assets, asset] }, who$(who!))
  return { ok: true as const, ref }
}
