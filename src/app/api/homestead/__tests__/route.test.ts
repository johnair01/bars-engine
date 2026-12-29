import { beforeEach, describe, expect, it, vi } from 'vitest'
const mocks = vi.hoisted(() => ({ player: vi.fn(), source: vi.fn(), soil: vi.fn(), read: vi.fn(), say: vi.fn(), record: vi.fn(), findMany: vi.fn() }))
vi.mock('@/lib/auth', () => ({ getCurrentPlayer: mocks.player }))
vi.mock('@/lib/db', () => ({ db: { customBar: { findMany: mocks.findMany }, fruitMoveWitness: { findMany: async () => [] }, fruitReceipt: { findUnique: async () => null } } }))
vi.mock('@/lib/between/farm-store', () => ({ readOwnedSavedSoil: mocks.soil }))
vi.mock('@/lib/cultivation/chat/native-bar', () => ({ readOrdinarySource: mocks.source }))
vi.mock('@/lib/cultivation/chat/store', () => ({ playReadStored: mocks.read, playSayStored: mocks.say, recordPlayReading: mocks.record }))
import { GET, POST } from '../route'
const id = 'c' + 'a'.repeat(24)
const digest = 'a'.repeat(64)
const url = 'https://example.test/api/homestead'
const request = (body: unknown, origin = 'https://example.test') => new Request(url, { method: 'POST', headers: { origin }, body: JSON.stringify(body) })
const answer = { barId: id, phase: 'seed', digest, moves: [{ n: 1, id: 'plant:0', line: 'Plant', needs: 'none' }], text: 'Plant', recorded: { events: ['private'], sourcePlot: { slot: 0 } } }
beforeEach(() => {
  vi.resetAllMocks()
  mocks.player.mockResolvedValue({ id: 'owner' })
  mocks.source.mockResolvedValue({ id })
  mocks.soil.mockResolvedValue(null)
  mocks.read.mockResolvedValue(answer)
  mocks.say.mockResolvedValue(answer)
})
describe('signed-in Homestead receiver', () => {
  it('refuses visitors, cross-site writes, and foreign sources', async () => {
    mocks.player.mockResolvedValueOnce(null)
    expect((await GET(new Request(url))).status).toBe(401)
    expect((await POST(request({ barId:id, digest }, 'https://another.test'))).status).toBe(403)
    mocks.source.mockResolvedValueOnce(null)
    expect((await POST(request({ barId:id, digest, action:'say', say:'1' }))).status).toBe(404)
    expect(mocks.say).not.toHaveBeenCalled()
  })
  it('routes the exact existing source and digest under session ownership; never exposes replay', async () => {
    const res = await POST(request({ barId:id, digest, action:'say', say:'1', playerId:'other', slot:99 }))
    expect(res.status).toBe(200)
    expect(mocks.say).toHaveBeenCalledWith(expect.anything(), 'owner','bar-native-'+id,'1',digest,{ by:'homestead-account',sourceSeedId:id })
    const payload = await res.json()
    expect(payload.play.plot).toBe(0)
    expect(payload.play.recorded).toBeUndefined()
    expect(payload.play.barId).toBe(id)
  })
  it('lists only session-owned candidate rows and reads without creating soil', async () => {
    mocks.findMany.mockResolvedValue([{ id, title:'Original' }])
    const res = await GET(new Request(url))
    expect(await res.json()).toEqual({ok:true,bars:[{id,title:'Original'}],soil:null})
    expect(mocks.findMany).toHaveBeenCalledWith(expect.objectContaining({where:expect.objectContaining({creatorId:'owner'})}))
    expect(mocks.soil).toHaveBeenCalledWith(expect.anything(),'owner')
  })
})
