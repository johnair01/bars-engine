import { describe, expect, it, vi } from 'vitest'

const bytes = new TextEncoder().encode('export const x = 1\n')
vi.mock('server-only', () => ({}))
vi.mock('@/lib/live/store', () => ({
  readLiveFile: vi.fn(async (key: string) => key === 'g/a.js' ? { body: new Response(bytes).body, entry: { sha: 'x', type: 'text/javascript', size: bytes.length, at: '' } } : null),
  readLiveRevision: vi.fn(async () => null),
  putLiveFile: vi.fn(),
  StaleSha: class StaleSha extends Error {},
}))

import * as store from '@/lib/live/store'
import { canon, liveKey, registerAsset, listAssets, planRegistration, resolveRef, sha256, specSha, type Registry } from '@/lib/live/asset-foundry'

const empty: Registry = { schema: 'uaf-registry-0.1', assets: [] }

describe('Universal Asset Foundry registry', () => {
  it('hashes a composed spec the way the Python registry writer and the browser resolver do', () => {
    // mat-mp003-stone-paving as gen_registry.py wrote it on 2026-12-10 (records/universal-asset-foundry-001-proof-receipt)
    const spec = { module: 'uaf:code-mp003-materials@91061775d1700c150861b967793ec6ce25950de167783a45bc179854e80fcfff', profile: 'stone-paving' }
    expect(canon({ profile: 'stone-paving', module: spec.module })).toBe(canon(spec))
    expect(specSha(spec)).toBe('81c4f6de05e85d6f9d89b6f1d85a537621b51872ba22c6ef5af7e06ececdcd3f')
  })

  it('registers a file revision by hashing the bytes the store serves', async () => {
    const plan = await planRegistration(empty, { id: 'code-a', kind: 'code', label: 'A', path: '/live/g/a.js' }, 'test')
    expect(plan.ref).toBe(`uaf:code-a@${sha256(bytes)}`)
    expect(plan.registry.assets[0].revisions[0]).toMatchObject({ path: '/live/g/a.js', size: bytes.length })
  })

  it('refuses a missing file, a path outside the live store and a spec with an unregistered ref', async () => {
    await expect(planRegistration(empty, { id: 'code-b', kind: 'code', label: 'B', path: '/live/g/missing.js' }, 't')).rejects.toThrow(/not live/)
    await expect(planRegistration(empty, { id: 'code-b', kind: 'code', label: 'B', path: '/sect/x.glb' }, 't')).rejects.toThrow(/live/)
    await expect(planRegistration(empty, { id: 'mat-c', kind: 'material', label: 'C', spec: { module: 'uaf:nope@' + '0'.repeat(64) } }, 't')).rejects.toThrow(/not registered/)
  })

  it('appends revisions and never edits an earlier one; the same spec again changes nothing', async () => {
    const a = await planRegistration(empty, { id: 'code-a', kind: 'code', label: 'A', path: '/live/g/a.js' }, 't')
    const m1 = await planRegistration(a.registry, { id: 'mat-x', kind: 'material', label: 'X', spec: { module: a.ref, profile: 'p1' } }, 't')
    const m2 = await planRegistration(m1.registry, { id: 'mat-x', kind: 'material', label: 'X', spec: { module: a.ref, profile: 'p2' } }, 't')
    const x = m2.registry.assets.find(v => v.id === 'mat-x')!
    expect(x.revisions.map(r => r.spec?.profile)).toEqual(['p2', 'p1'])
    expect(x.current).toBe(x.revisions[0].sha)
    expect((await planRegistration(m2.registry, { id: 'mat-x', kind: 'material', label: 'X', spec: { module: a.ref, profile: 'p2' } }, 't')).same).toBe(true)
    await expect(planRegistration(m2.registry, { id: 'mat-x', kind: 'object', label: 'X', spec: { module: a.ref } }, 't')).rejects.toThrow(/keeps its kind/)
    expect(resolveRef(m2.registry, m1.ref).map(g => g.asset.id)).toEqual(['code-a', 'mat-x'])
    expect(listAssets(m2.registry, { kind: 'material' })).toHaveLength(1)
  })

  it('maps a site path to its live key', () => {
    expect(liveKey('/live/asset-foundry/registry.json?v=1')).toBe('asset-foundry/registry.json')
    expect(liveKey('/sect/cult/ual.glb')).toBeNull()
  })
})

describe('Environment Kernel instantiation', () => {
  it('collects every uaf ref in a composition, nested anywhere', async () => {
    const { refsIn } = await import('@/lib/live/environments')
    const r = 'uaf:a@' + 'a'.repeat(64)
    expect(refsIn({ map: { ground: { material: r } }, npcs: [{ body: r, story: { story: 'x' } }], n: 3 })).toEqual([r, r])
  })
})

describe('registerAsset compare-and-swap', () => {
  const reg = (ids: string[]) => ({ body: new Response(JSON.stringify({ schema: 'uaf-registry-0.1', assets: ids.map(id => ({ id, kind: 'code', label: id, current: 'a', revisions: [{ sha: 'a', at: '' , by: 't', path: '/live/g/a.js' }] })) })).body, entry: { sha: 'reg-' + ids.join('+'), type: 'application/json', size: 1, at: '' } })
  const input = { id: 'code-new', kind: 'code', label: 'New', path: '/live/g/a.js' }

  it('writes against the sha it read', async () => {
    vi.mocked(store.readLiveFile).mockImplementation(async (k: string) => k === 'g/a.js' ? { body: new Response(bytes).body, entry: { sha: 'x', type: 't', size: 1, at: '' } } : reg([]))
    vi.mocked(store.putLiveFile).mockResolvedValue({ sha: 'new', previous: 'reg-' } as never)
    const r = await registerAsset(input, 't')
    expect(r.created).toBe(true)
    expect(vi.mocked(store.putLiveFile).mock.calls.at(-1)![3]).toEqual({ sha: 'reg-' })
  })

  it('rereads and retries once when the registry moved, keeping the other writer\'s asset', async () => {
    let reads = 0
    vi.mocked(store.readLiveFile).mockImplementation(async (k: string) => k === 'g/a.js' ? { body: new Response(bytes).body, entry: { sha: 'x', type: 't', size: 1, at: '' } } : (reads++ === 0 ? reg([]) : reg(['other'])))
    const puts: string[] = []
    vi.mocked(store.putLiveFile).mockReset()
    vi.mocked(store.putLiveFile).mockImplementation((async (_p: string, b: Uint8Array, _by: string, expect: { sha: string | null }) => {
      if (expect.sha === 'reg-') throw new (store as unknown as { StaleSha: new (m: string) => Error }).StaleSha('moved')
      puts.push(new TextDecoder().decode(b)); return { sha: 'new', previous: expect.sha }
    }) as never)
    const r = await registerAsset(input, 't')
    expect(r.created).toBe(true)
    expect(JSON.parse(puts[0]).assets.map((a: { id: string }) => a.id).sort()).toEqual(['code-new', 'other'])
  })

  it('refuses after the second stale answer and writes nothing', async () => {
    vi.mocked(store.readLiveFile).mockImplementation(async (k: string) => k === 'g/a.js' ? { body: new Response(bytes).body, entry: { sha: 'x', type: 't', size: 1, at: '' } } : reg([]))
    vi.mocked(store.putLiveFile).mockReset()
    vi.mocked(store.putLiveFile).mockImplementation((async () => { throw new (store as unknown as { StaleSha: new (m: string) => Error }).StaleSha('moved') }) as never)
    await expect(registerAsset(input, 't')).rejects.toThrow(/moved twice/)
    expect(vi.mocked(store.putLiveFile)).toHaveBeenCalledTimes(2)
  })

  it('runs two simultaneous calls one after the other', async () => {
    const order: string[] = []
    vi.mocked(store.readLiveFile).mockImplementation(async (k: string) => { if (k !== 'g/a.js') order.push('read'); return k === 'g/a.js' ? { body: new Response(bytes).body, entry: { sha: 'x', type: 't', size: 1, at: '' } } : reg([]) })
    vi.mocked(store.putLiveFile).mockReset()
    vi.mocked(store.putLiveFile).mockImplementation((async () => { order.push('put'); return { sha: 'n', previous: null } }) as never)
    await Promise.all([registerAsset({ ...input, id: 'code-p' }, 't'), registerAsset({ ...input, id: 'code-q' }, 't')])
    expect(order).toEqual(['read', 'put', 'read', 'put'])
  })
})
