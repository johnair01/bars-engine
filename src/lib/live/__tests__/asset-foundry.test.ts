import { beforeEach, describe, expect, it, vi } from 'vitest'

const bytes = new TextEncoder().encode('export const x = 1\n')
vi.mock('server-only', () => ({}))
vi.mock('@/lib/live/store', () => ({
  readLiveFile: vi.fn(async (key: string) => key === 'g/a.js' ? { body: new Response(bytes).body, entry: { sha: 'x', type: 'text/javascript', size: bytes.length, at: '' } } : null),
  readLiveRevision: vi.fn(async () => null),
  putLiveFile: vi.fn(),
  StaleWriteError: class StaleWriteError extends Error {},
}))

import { putLiveFile, readLiveFile } from '@/lib/live/store'
import { canon, liveKey, listAssets, planRegistration, registerAsset, REGISTRY_PATH, resolveRef, sha256, specSha, type Registry } from '@/lib/live/asset-foundry'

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
    const cust = { store: 's', drive: { fileId: 'f', sha256: 'x' } }
    const withCustody = await planRegistration(m2.registry, { id: 'mat-x', kind: 'material', label: 'X', spec: { module: a.ref, profile: 'p2' }, custody: cust }, 't')
    expect(withCustody.same).toBe(false)
    expect(withCustody.registry.assets.find(x => x.id === 'mat-x')?.custody).toEqual(cust)
    expect(withCustody.registry.assets.find(x => x.id === 'mat-x')?.revisions.length).toBe(m2.registry.assets.find(x => x.id === 'mat-x')?.revisions.length)
    expect((await planRegistration(withCustody.registry, { id: 'mat-x', kind: 'material', label: 'X', spec: { module: a.ref, profile: 'p2' }, custody: cust }, 't')).same).toBe(true)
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

describe('registerAsset under concurrent writers', () => {
  const regBytes = (r: Registry) => new TextEncoder().encode(JSON.stringify(r))
  const asRegistry = (sha: string, r: Registry) => ({ body: new Response(regBytes(r)).body, entry: { sha, type: 'application/json', size: 1, at: '' } })
  const queue: [string, Registry][] = []
  const reg = (sha: string, r: Registry = empty) => { queue.push([sha, r]) }
  beforeEach(() => {
    queue.length = 0
    const orig = vi.mocked(readLiveFile).getMockImplementation()!
    vi.mocked(readLiveFile).mockImplementation(async (k: string) => {
      if (k !== REGISTRY_PATH) return orig(k)
      const [sha, r] = queue.length > 1 ? queue.shift()! : queue[0]
      return asRegistry(sha, r) as never
    })
  })

  it('writes against the sha it read', async () => {
    vi.mocked(putLiveFile).mockClear()
    reg('s1')
    vi.mocked(putLiveFile).mockResolvedValueOnce({ sha: 's2', previous: 's1' } as never)
    await registerAsset({ id: 'code-a', kind: 'code', label: 'A', path: '/live/g/a.js' }, 't')
    expect(vi.mocked(putLiveFile).mock.calls[0][3]).toBe('s1')
  })

  it('on a stale refusal re-reads, plans against the newer registry, and keeps the other writer\'s asset', async () => {
    const { StaleWriteError } = await import('@/lib/live/store')
    vi.mocked(putLiveFile).mockClear()
    const other = (await planRegistration(empty, { id: 'code-other', kind: 'code', label: 'O', path: '/live/g/a.js' }, 't')).registry
    reg('s1')
    reg('s2', other)
    vi.mocked(putLiveFile).mockRejectedValueOnce(new StaleWriteError('x', null, null) as never).mockResolvedValueOnce({ sha: 's3', previous: 's2' } as never)
    await registerAsset({ id: 'code-mine', kind: 'code', label: 'M', path: '/live/g/a.js' }, 't')
    const calls = vi.mocked(putLiveFile).mock.calls
    expect(calls.map(c => c[3])).toEqual(['s1', 's2'])
    const written = JSON.parse(new TextDecoder().decode(calls[1][1])) as Registry
    expect(written.assets.map(a => a.id).sort()).toEqual(['code-mine', 'code-other'])
  })

  it('gives up after one retry', async () => {
    const { StaleWriteError } = await import('@/lib/live/store')
    reg('s1'); reg('s2')
    vi.mocked(putLiveFile).mockRejectedValue(new StaleWriteError('x', null, null) as never)
    await expect(registerAsset({ id: 'code-z', kind: 'code', label: 'Z', path: '/live/g/a.js' }, 't')).rejects.toThrow()
    vi.mocked(putLiveFile).mockReset()
  })
})
