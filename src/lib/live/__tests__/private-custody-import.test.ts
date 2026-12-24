import { describe, expect, it, vi, beforeEach } from 'vitest'
vi.mock('server-only', () => ({}))
vi.mock('@/lib/board/store', () => ({ latestDoc: vi.fn() }))
vi.mock('@/lib/board/foundry-files', () => ({ finalizeFoundryFile: vi.fn() }))
vi.mock('@/lib/live/ledger', () => ({ ownerState: vi.fn(), registerProtectedPreview: vi.fn(), editExhibit: vi.fn() }))
vi.mock('@/lib/live/worldsmith', () => ({ capabilityOf: (w: {admin?: boolean} | null) => w?.admin ? 'owner' : 'visitor' }))
import { latestDoc } from '@/lib/board/store'
import { finalizeFoundryFile } from '@/lib/board/foundry-files'
import { ownerState, registerProtectedPreview, editExhibit, type Deps } from '@/lib/live/ledger'
import { importPrivateCustody } from '@/lib/live/private-custody-import'

const owner = { id: 'owner', name: 'Owner', admin: true }
const d = {} as Deps
const source = 'a'.repeat(64), crop = 'b'.repeat(64)
const registrySha = 'c'.repeat(64)
const receipt = { original: { sha256: source, bytes: 100 }, components: [{ barId: 'test-bar', sha256: crop, bytes: 20, archiveEntry: 'crops/bar.png' }], verified: 2, chargePoolRef: 'pool', chargeChange: 0, publicSharingChange: false }
const rec = (body: unknown) => ({ kind: 'research', status: 'reference', title: 'Test', body: JSON.stringify(body), parentId: 'test-bible-integration-001' })
const records: Record<string, unknown> = { 'test-receipt': rec(receipt), 'test-bible-integration-001': { title: 'Test — integration' }, 'test-bar': rec({ cropSha256: crop, sourceSha256: source, chargePoolRef: 'pool' }) }
const state = { ok: true as const, capability: 'owner' as const, room: 'room', exhibit: { schema: 'foundry-ledger-0.1' as const, room: 'room', pins: [] }, sha: null, unresolved: [], published: null, unpublished: true, versions: [], visitorPreview: [] }
beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(latestDoc).mockImplementation(async (_board, _collection, id) => records[id] as Awaited<ReturnType<typeof latestDoc>>)
  vi.mocked(ownerState).mockResolvedValue(state as unknown as Awaited<ReturnType<typeof ownerState>>)
  vi.mocked(finalizeFoundryFile).mockImplementation(async input => ({ verified: true, file: { sha: input.sha, size: input.sha === source ? 100 : 20 }, fileId: 'foundry-file-' + input.sha }) as Awaited<ReturnType<typeof finalizeFoundryFile>>)
  vi.mocked(registerProtectedPreview).mockImplementation(async (_d, _w, input) => ({ ok: true, ref: 'uaf:' + input.id + '@' + registrySha }))
  vi.mocked(editExhibit).mockResolvedValue({ ok: true } as Awaited<ReturnType<typeof editExhibit>>)
})
describe('private custody import', () => {
  it('rejects visitors before accessing records', async () => {
    expect(await importPrivateCustody(d, 'room', null, 'test-receipt')).toMatchObject({ok:false,status:401})
    expect(latestDoc).not.toHaveBeenCalled()
  })
  it('finalizes exact private chunks and pins without sharing', async () => {
    expect(await importPrivateCustody(d, 'room', owner, 'test-receipt')).toMatchObject({ok:true,count:2,newlyPinned:2})
    expect(finalizeFoundryFile).toHaveBeenCalledWith(expect.objectContaining({ sha: crop, chunks: [crop] }))
    expect(editExhibit).toHaveBeenCalledWith(d, 'room', owner, [
      expect.objectContaining({op:'pin',shared:false,ref:'uaf:test-concept@'+registrySha}),
      expect.objectContaining({op:'pin',shared:false,ref:'uaf:test-bar@'+registrySha})
    ], '')
  })
  it('does not register if a constituent contradicts the receipt', async () => {
    vi.mocked(latestDoc).mockImplementation(async (_b,_c,id) => (id === 'test-bar' ? rec({cropSha256:source}) : records[id]) as Awaited<ReturnType<typeof latestDoc>>)
    expect(await importPrivateCustody(d, 'room', owner, 'test-receipt')).toMatchObject({ok:false,status:422})
    expect(finalizeFoundryFile).not.toHaveBeenCalled()
    expect(registerProtectedPreview).not.toHaveBeenCalled()
  })
  it('replay preserves existing pins', async () => {
    vi.mocked(ownerState).mockResolvedValue({ ...state, exhibit: { ...state.exhibit, pins: [{ref:'uaf:test-concept@'+registrySha,shared:false},{ref:'uaf:test-bar@'+registrySha,shared:false}] } } as Awaited<ReturnType<typeof ownerState>>)
    expect(await importPrivateCustody(d, 'room', owner, 'test-receipt')).toMatchObject({ok:true,count:2,newlyPinned:0})
    expect(editExhibit).not.toHaveBeenCalled()
  })
})
