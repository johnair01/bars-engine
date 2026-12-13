import { createHash } from 'crypto'
import { describe, expect, it, vi } from 'vitest'
vi.mock('@/lib/board/foundry-files', () => ({ foundryFileRecord: vi.fn() }))
import { catalog, editExhibit, ownerState, previewAsVisitor, publish, rollback, visitorView, type Deps, type LedgerStore, type Version } from '@/lib/live/ledger'
import type { Registry } from '@/lib/live/asset-foundry'

const h = (s: string) => createHash('sha256').update(s).digest('hex')
const owner = { id: 'own1', name: 'Owner', admin: true }
const guest = { id: 'g1', name: 'Guest', admin: false }

/** One in-memory store that every "session" shares, like the live store does. */
function memStore(): LedgerStore {
  const files = new Map<string, { sha: string; text: string }>(), hist = new Map<string, Version[]>(), blobs = new Map<string, string>()
  return {
    async read(path) { const f = files.get(path); return f ? { value: JSON.parse(f.text), sha: f.sha } : null },
    async write(path, value, by) {
      const text = JSON.stringify(value), sha = h(text), cur = files.get(path)
      if (cur?.sha === sha) return { sha }
      blobs.set(sha, text)
      if (cur) hist.set(path, [{ sha: cur.sha, at: 't', by, current: false }, ...(hist.get(path) ?? [])])
      files.set(path, { sha, text }); return { sha }
    },
    async history(path) { const c = files.get(path); return c ? [{ sha: c.sha, at: 't', by: null, current: true }, ...(hist.get(path) ?? [])] : [] },
    async revert(path, sha) {
      const cur = files.get(path)
      if (cur) hist.set(path, [{ sha: cur.sha, at: 't', by: null, current: false }, ...(hist.get(path) ?? []).filter(x => x.sha !== sha && x.sha !== cur.sha)])
      files.set(path, { sha, text: blobs.get(sha)! }); return { sha }
    },
  }
}

const rev = (id: string, extra: Record<string, unknown> = {}) => ({ sha: h(id), path: `/live/art/${id}`, size: 10, at: 't', by: 'secret-registrar', ...extra })
const registry: Registry = {
  schema: 'uaf-registry-0.1',
  assets: [
    { id: 'obj-axe', kind: 'object', label: 'Axe', current: h('axe'), revisions: [{ sha: h('axe'), spec: { head: 'iron' }, at: 't' }], provenance: { who: 'private maker' }, custody: { drive: { fileId: 'DRIVE-SECRET' } } },
    { id: 'bld-hall', kind: 'building', label: 'Hall', current: h('hall'), revisions: [{ sha: h('hall'), spec: { door: 'uaf:obj-axe@' + h('axe') }, deps: ['uaf:obj-axe@' + h('axe')] }] },
    { id: 'concept-gate', kind: 'concept', label: 'Gate concept', current: h('gate.png'), revisions: [rev('gate.png')], qualification: { status: 'internal-only' }, tags: ['gate'] },
    { id: 'bar-warm', kind: 'bar', label: 'Warm hearth aesthetic', current: h('bar.json'), revisions: [{ ...rev('bar.json'), path: '/live/art/bar.json' }], custody: { drive: { fileId: 'DRIVE-SECRET-2' } } },
    { id: 'char-a', kind: 'character', label: 'Walker', current: h('walker'), revisions: [{ sha: h('walker'), spec: { x: 1 } }] },
  ],
}
const ref = (id: string) => { const a = registry.assets.find(x => x.id === id)!; return `uaf:${id}@${a.current}` }

function sessionDeps(store: LedgerStore): Deps {
  const comps: Record<string, Record<string, unknown>> = {
    'room-a': { schema: 'env-kernel-0.1', entities: [{ asset: ref('bld-hall') }] },
    'room-b': { schema: 'env-kernel-0.1', entities: [{ asset: ref('char-a') }] },
    'steven-portal': { schema: 'env-kernel-0.1', entities: [{ asset: ref('obj-axe') }] },
  }
  return { store, registry: async () => registry, composition: async r => comps[r] ?? null,
    compositions: async () => Object.entries(comps).map(([room, c]) => ({ room, refs: JSON.stringify(c).match(/uaf:[a-z0-9-]+@[0-9a-f]{64}/g) ?? [] })),
    exhibits: async () => [], now: () => new Date('2026-12-10T12:00:00Z') }
}

const kinds = (r: unknown) => ((r as { entries?: { kind: string }[] }).entries ?? []).map(x => x.kind)
const entriesOf = (r: unknown) => (r as { entries?: { kind: string; label: string; note: string | null; preview: unknown }[] }).entries ?? []

describe('contextual foundry ledger', () => {
  it('projects protected representations only through a fresh room grant', async () => {
    const d = sessionDeps(memStore())
    const privateAsset = { id: 'concept-private', kind: 'concept', label: 'Private concept', current: h('private-spec'), revisions: [{ sha: h('private-spec'), spec: { previewFileId: 'foundry-file-' + h('file'), previewSha: h('image') } }] }
    d.registry = async () => ({ ...registry, assets: [...registry.assets, privateAsset] })
    const r = 'uaf:concept-private@' + privateAsset.current
    await editExhibit(d, 'room-a', owner, [{ op: 'pin', ref: r, shared: true }])
    expect(await visitorView(d, 'room-a', r)).toMatchObject({ ok: false, status: 404 })
    await publish(d, 'room-a', owner, { audience: 'link-viewers', sharedRefs: [r] })
    const first = await visitorView(d, 'room-a', r)
    if (!first.ok || !first.entry) throw new Error('missing entry')
    expect(first.entry.preview?.url).toContain('/api/ledger/room-a?preview=')
    expect(JSON.stringify(first)).not.toContain('foundry-file-')
    expect(await visitorView(d, 'room-b', r)).toMatchObject({ ok: false, status: 404 })
    await editExhibit(d, 'room-a', owner, [{ op: 'share', ref: r, shared: false }, { op: 'share', ref: r, shared: true }])
    expect(await visitorView(d, 'room-a', r)).toMatchObject({ ok: false, status: 404 })
    await publish(d, 'room-a', owner, { audience: 'link-viewers', sharedRefs: [r] })
    const second = await visitorView(d, 'room-a', r)
    if (!second.ok || !second.entry) throw new Error('missing entry')
    expect(second.entry.grant).not.toBe(first.entry.grant)
  })

  it('orders the catalog room, then environment, then the whole Foundry, across every kind, with cross-references', async () => {
    const d = sessionDeps(memStore())
    await editExhibit(d, 'room-a', owner, [{ op: 'pin', ref: ref('concept-gate') }])
    const c = await catalog(d, 'room-a', owner)
    if (!c.ok) throw new Error('catalog failed')
    expect(c.items.map(i => i.scope)).toEqual(['room', 'environment', 'environment', 'foundry', 'foundry'])
    expect(c.items[0].id).toBe('concept-gate')
    const first = await catalog(d, 'room-a', owner, { limit: 2 })
    const next = await catalog(d, 'room-a', owner, { limit: 2, offset: 2 })
    if (!first.ok || !next.ok) throw new Error('pagination failed')
    expect(first.nextOffset).toBe(2)
    expect(next.items.map(i => i.id)).toEqual(c.items.slice(2,4).map(i => i.id))
    expect(new Set(c.items.map(i => i.kind))).toEqual(new Set(['concept', 'building', 'object', 'bar', 'character']))
    const axe = c.items.find(i => i.id === 'obj-axe')!
    expect(axe.usedBy).toEqual(['bld-hall']); expect(axe.inRooms).toContain('steven-portal')
    expect((await catalog(d, 'room-a', owner, { scope: 'foundry' })).ok && true).toBe(true)
    expect((await catalog(d, 'room-a', owner, { q: 'hearth' }) as { items: unknown[] }).items).toHaveLength(1)
  })

  it('walks owner and visitor in independent sessions: unshared concept art and BAR stay hidden until shared and published', async () => {
    const store = memStore()
    const ownerSession = sessionDeps(store), visitorSession = sessionDeps(store)
    const e = await editExhibit(ownerSession, 'room-a', owner, [{ op: 'pin', ref: ref('concept-gate'), note: 'First sketch' }, { op: 'pin', ref: ref('bar-warm') }])
    expect(e.ok).toBe(true)
    // pinned but private: the visitor sees nothing, even after a publish that confirms an empty audience
    expect(await visitorView(visitorSession, 'room-a')).toMatchObject({ ok: true, entries: [] })
    expect((await publish(ownerSession, 'room-a', owner, { audience: 'link-viewers', sharedRefs: [] })).ok).toBe(true)
    expect(await visitorView(visitorSession, 'room-a')).toMatchObject({ entries: [] })
    // share the concept art only
    await editExhibit(ownerSession, 'room-a', owner, [{ op: 'share', ref: ref('concept-gate'), shared: true }])
    expect(await visitorView(visitorSession, 'room-a')).toMatchObject({ entries: [] }) // not published yet
    const pv = await previewAsVisitor(ownerSession, 'room-a', owner)
    expect(pv.ok && pv.entries.map(x => x.label)).toEqual(['Gate concept'])
    const p = await publish(ownerSession, 'room-a', owner, { audience: 'link-viewers', sharedRefs: [ref('concept-gate')] })
    expect(p).toMatchObject({ ok: true, rev: 2, entries: 1 })
    // a fresh "reload": new deps over the same store
    const v = await visitorView(sessionDeps(store), 'room-a')
    expect(entriesOf(v)).toHaveLength(1)
    expect(entriesOf(v)[0]).toMatchObject({ label: 'Gate concept', note: 'First sketch', kind: 'concept', preview: { type: 'image', url: `/live/art/gate.png?v=${h('gate.png')}` } })
    const text = JSON.stringify(v)
    for (const secret of ['DRIVE-SECRET', 'secret-registrar', 'internal-only', 'private maker', 'bar-warm', 'obj-axe']) expect(text).not.toContain(secret)
    // share the BAR and republish: it appears, with no preview (not an image or model)
    await editExhibit(ownerSession, 'room-a', owner, [{ op: 'share', ref: ref('bar-warm'), shared: true }])
    await publish(ownerSession, 'room-a', owner, { audience: 'link-viewers', sharedRefs: [ref('concept-gate'), ref('bar-warm')] })
    const v2 = await visitorView(visitorSession, 'room-a')
    expect(kinds(v2)).toEqual(['concept', 'bar'])
  })

  it('revokes at once, and a rollback never revives a revoked entry', async () => {
    const store = memStore(), d = sessionDeps(store)
    await editExhibit(d, 'room-a', owner, [{ op: 'pin', ref: ref('concept-gate'), shared: true }, { op: 'pin', ref: ref('bar-warm'), shared: true }])
    await publish(d, 'room-a', owner, { audience: 'link-viewers', sharedRefs: [ref('concept-gate'), ref('bar-warm')] })
    const state = await ownerState(d, 'room-a', owner)
    const firstSha = state.ok ? state.versions[0].sha : ''
    await editExhibit(d, 'room-a', owner, [{ op: 'share', ref: ref('bar-warm'), shared: false }])
    const afterRevoke = await visitorView(d, 'room-a')
    expect(kinds(afterRevoke)).toEqual(['concept']) // before any republish
    await publish(d, 'room-a', owner, { audience: 'link-viewers', sharedRefs: [ref('concept-gate')] })
    const st = await ownerState(d, 'room-a', owner)
    if (!st.ok) throw new Error('state')
    expect(st.versions).toHaveLength(2)
    const r = await rollback(d, 'room-a', owner, firstSha)
    expect(r).toMatchObject({ ok: true, rev: 1 })
    const back = await visitorView(d, 'room-a')
    expect(kinds(back)).toEqual(['concept']) // the BAR stays revoked
    await editExhibit(d, 'room-a', owner, [{ op: 'share', ref: ref('bar-warm'), shared: true }])
    const again = await visitorView(d, 'room-a')
    expect(kinds(again)).toEqual(['concept']) // a new grant requires fresh publication
    expect((await publish(d, 'room-a', owner, { audience: 'link-viewers', sharedRefs: [ref('concept-gate'), ref('bar-warm')] })).ok).toBe(true)
    expect(kinds(await visitorView(d, 'room-a'))).toEqual(['concept', 'bar'])
    expect(await rollback(d, 'room-a', owner, h('nope'))).toMatchObject({ ok: false, status: 404 })
  })

  it('refuses unauthorized direct requests', async () => {
    const d = sessionDeps(memStore())
    for (const who of [null, guest]) {
      const status = who ? 403 : 401
      expect(await catalog(d, 'room-a', who)).toMatchObject({ ok: false, status })
      expect(await ownerState(d, 'room-a', who)).toMatchObject({ ok: false, status })
      expect(await previewAsVisitor(d, 'room-a', who)).toMatchObject({ ok: false, status })
      expect(await editExhibit(d, 'room-a', who, [{ op: 'pin', ref: ref('concept-gate') }])).toMatchObject({ ok: false, status })
      expect(await publish(d, 'room-a', who, { audience: 'link-viewers', sharedRefs: [] })).toMatchObject({ ok: false, status })
      expect(await rollback(d, 'room-a', who, h('x'))).toMatchObject({ ok: false, status })
    }
    // a visitor asking for an unshared asset by ref gets the same 404 as one that does not exist
    expect(await visitorView(d, 'room-a', ref('obj-axe'))).toMatchObject({ ok: false, status: 404 })
    expect(await visitorView(d, 'room-a', 'uaf:nothing@' + h('z'))).toMatchObject({ ok: false, status: 404 })
  })

  it('requires an explicit, exact audience confirmation', async () => {
    const d = sessionDeps(memStore())
    await editExhibit(d, 'room-a', owner, [{ op: 'pin', ref: ref('concept-gate'), shared: true }])
    expect(await publish(d, 'room-a', owner, { sharedRefs: [ref('concept-gate')] })).toMatchObject({ ok: false, status: 400 })
    expect(await publish(d, 'room-a', owner, { audience: 'link-viewers', sharedRefs: [] })).toMatchObject({ ok: false, status: 409 })
    expect(await publish(d, 'room-a', owner, { audience: 'link-viewers', sharedRefs: [ref('concept-gate'), ref('bar-warm')] })).toMatchObject({ ok: false, status: 409 })
    expect((await publish(d, 'room-a', owner, { audience: 'link-viewers', sharedRefs: [ref('concept-gate')] })).ok).toBe(true)
  })

  it('keeps rooms apart and leaves the other rooms\' exhibits alone', async () => {
    const store = memStore(), d = sessionDeps(store)
    await editExhibit(d, 'steven-portal', owner, [{ op: 'pin', ref: ref('obj-axe'), shared: true }])
    await publish(d, 'steven-portal', owner, { audience: 'link-viewers', sharedRefs: [ref('obj-axe')] })
    await editExhibit(d, 'room-a', owner, [{ op: 'pin', ref: ref('concept-gate'), shared: true }])
    await publish(d, 'room-a', owner, { audience: 'link-viewers', sharedRefs: [ref('concept-gate')] })
    const a = await visitorView(d, 'room-a'), s = await visitorView(d, 'steven-portal'), b = await visitorView(d, 'room-b')
    expect(kinds(a)).toEqual(['concept'])
    expect(kinds(s)).toEqual(['object'])
    expect(entriesOf(b)).toEqual([])
    expect(await visitorView(d, 'room-b', ref('concept-gate'))).toMatchObject({ ok: false, status: 404 })
    expect(await visitorView(d, 'no-such-room')).toMatchObject({ ok: false, status: 404 })
    expect(await visitorView(d, 'key')).toMatchObject({ ok: false, status: 400 })
    await editExhibit(d, 'room-a', owner, [{ op: 'unpin', ref: ref('concept-gate') }])
    const s2 = await visitorView(d, 'steven-portal')
    expect(entriesOf(s2)).toHaveLength(1)
  })

  it('edits: add, reorder, remove, and refuses stale bases and unknown revisions', async () => {
    const d = sessionDeps(memStore())
    const e1 = await editExhibit(d, 'room-a', owner, [{ op: 'pin', ref: ref('concept-gate') }, { op: 'pin', ref: ref('bar-warm') }, { op: 'pin', ref: ref('char-a'), at: 0 }])
    if (!e1.ok) throw new Error('edit')
    expect(e1.exhibit.pins.map(p => p.ref)).toEqual([ref('char-a'), ref('concept-gate'), ref('bar-warm')])
    const e2 = await editExhibit(d, 'room-a', owner, [{ op: 'move', ref: ref('char-a'), to: 2 }, { op: 'unpin', ref: ref('concept-gate') }], e1.sha)
    expect(e2.ok && e2.exhibit.pins.map(p => p.ref)).toEqual([ref('bar-warm'), ref('char-a')])
    expect(await editExhibit(d, 'room-a', owner, [{ op: 'unpin', ref: ref('bar-warm') }], e1.sha)).toMatchObject({ ok: false, status: 409 })
    expect(await editExhibit(d, 'room-a', owner, [{ op: 'pin', ref: 'uaf:obj-axe@' + h('old') }])).toMatchObject({ ok: false, status: 422 })
    expect(await editExhibit(d, 'room-a', owner, [{ op: 'pin', ref: 'obj-axe' }])).toMatchObject({ ok: false, status: 400 })
    expect(await editExhibit(d, 'room-a', owner, [{ op: 'pin', ref: ref('char-a') }])).toMatchObject({ ok: false, status: 409 })
  })
})
