import { describe, it, expect, vi, beforeEach } from 'vitest'
vi.mock('server-only', () => ({}))
vi.mock('../store', () => ({ latestDoc: vi.fn() }))
vi.mock('../foundry-images', () => ({ verifiedReference: vi.fn() }))
import { latestDoc } from '../store'
import { verifiedReference } from '../foundry-images'
import { requireConstructionReference } from '../visual-construction-gate'
const sha = 'a'.repeat(64)
const input = { researchId:'research', referenceId:'ref', expectedOriginalSha:sha }
const item = {sha,size:3,type:'image/png'}
const record = {recordType:'visual-reference',researchId:'research',approval:'approved',status:'reference',original:item,published:item}
describe('construction visual gate', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    vi.mocked(latestDoc).mockResolvedValue(record as Awaited<ReturnType<typeof latestDoc>>)
    vi.mocked(verifiedReference).mockResolvedValue({bytes:Buffer.from([1,2,3]),type:'image/png'})
  })
  it('accepts verified canonical metadata and storage', async () => {
    await expect(requireConstructionReference(input)).resolves.toMatchObject({originalSha:sha})
  })
  it('refuses missing or unapproved references', async () => {
    vi.mocked(latestDoc).mockResolvedValue(null)
    await expect(requireConstructionReference(input)).rejects.toThrow()
    vi.mocked(latestDoc).mockResolvedValue({...record,approval:'candidate'} as Awaited<ReturnType<typeof latestDoc>>)
    await expect(requireConstructionReference(input)).rejects.toThrow()
  })
  it('refuses wrong original hash', async () => {
    await expect(requireConstructionReference({...input,expectedOriginalSha:'b'.repeat(64)})).rejects.toThrow()
  })
  it('refuses missing or mismatched storage', async () => {
    vi.mocked(verifiedReference).mockResolvedValue(null)
    await expect(requireConstructionReference(input)).rejects.toThrow()
    vi.mocked(verifiedReference).mockResolvedValue({bytes:Buffer.from([1]),type:'image/png'})
    await expect(requireConstructionReference(input)).rejects.toThrow()
  })
})
