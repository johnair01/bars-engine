import { beforeEach, describe, expect, it, vi } from 'vitest'
const mocks = vi.hoisted(() => ({ player: vi.fn(), source: vi.fn(), soil: vi.fn(), read: vi.fn(), say: vi.fn(), record: vi.fn(), findMany: vi.fn() }))
vi.mock('@/lib/auth', () => ({ getCurrentPlayer: mocks.player }))
vi.mock('@/lib/db', () => ({ db: { customBar: { findMany: mocks.findMany }, fruitMoveWitness: { findMany: async () => [] }, fruitReceipt: { findUnique: async () => null } } }))
vi.mock('@/lib/between/farm-store', () => ({ readOwnedSavedSoil: mocks.soil }))
vi.mock('@/lib/cultivation/chat/native-bar', () => ({ readOrdinarySource: mocks.source }))
vi.mock('@/lib/cultivation/chat/store', () => ({ playReadStored: mocks.read, playSayStored: mocks.say, recordPlayReading: mocks.record }))
import { GET, POST } from '../route'
import { HOMESTEAD_PLACEMENT_REFUSAL } from '@/lib/cultivation/chat/source-game'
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
  it.each(['1', '1: 4', '1 4', 'plant:0', 'plant', 'till: 4'])('refuses hidden placement %s before the write receiver; never exposes replay', async (say) => {
    const res = await POST(request({ barId:id, digest, action:'say', say, playerId:'other', slot:99 }))
    expect(res.status).toBe(200)
    expect(mocks.read).toHaveBeenCalledWith(expect.anything(), 'owner','bar-native-'+id)
    expect(mocks.say).not.toHaveBeenCalled()
    const payload = await res.json()
    expect(payload.play.refused).toBe(HOMESTEAD_PLACEMENT_REFUSAL)
    expect(payload.play.moves).toEqual([])
    expect(payload.play.text).toContain('Placement is unavailable')
    expect(payload.play.digest).toBe(digest)
    expect(payload.play.plot).toBe(0)
    expect(payload.play.recorded).toBeUndefined()
    expect(payload.play.barId).toBe(id)
  })
  it('preserves the exact non-renumbered Inspect offer under session ownership', async () => {
    const offered = {...answer,moves:[{n:1,id:'till',line:'Till',needs:'text'},{n:2,id:'inspect',line:'Inspect',needs:'none'}]}
    mocks.read.mockResolvedValue(offered)
    mocks.say.mockResolvedValue({...offered, observation:'Available soil mana: 0.'})
    const hidden = await POST(request({barId:id,digest,action:'say',say:'1: 4'}))
    expect((await hidden.json()).play).toMatchObject({refused:HOMESTEAD_PLACEMENT_REFUSAL,moves:[{id:'inspect',n:2}]})
    expect(mocks.say).not.toHaveBeenCalled()
    const visible = await POST(request({barId:id,digest,action:'say',say:'2',playerId:'other',slot:99}))
    expect((await visible.json()).play).toMatchObject({barId:id,digest,observation:'Available soil mana: 0.',moves:[{id:'inspect',n:2}]})
    expect(mocks.say).toHaveBeenCalledWith(expect.anything(),'owner','bar-native-'+id,'2',digest,{by:'homestead-account',sourceSeedId:id})
  })
  it('does not forward stale hidden placement and returns the current revision', async () => {
    const current = 'b'.repeat(64)
    mocks.read.mockResolvedValue({...answer,digest:current})
    const res = await POST(request({barId:id,digest,action:'say',say:'1'}))
    const body = await res.json()
    expect(body.play.digest).toBe(current)
    expect(body.play.refused).toContain('This BAR changed')
    expect(mocks.say).not.toHaveBeenCalled()
  })
  it('projects read-only owner inspection to the scene without inventing a change', async () => {
    mocks.say.mockResolvedValueOnce({ ...answer, recorded: undefined, observation:'Available soil mana: 0.' })
    const res = await POST(request({ barId:id, digest, action:'say', say:'inspect' }))
    const body = await res.json()
    expect(body.play.observation).toBe('Available soil mana: 0.')
    expect(body.play.digest).toBe(digest)
    expect(body.play.recorded).toBeUndefined()
  })
  it('lists only session-owned candidate rows and reads without creating soil', async () => {
    mocks.findMany.mockResolvedValue([{ id, title:'Original' }])
    const res = await GET(new Request(url))
    expect(await res.json()).toEqual({ok:true,bars:[{id,title:'Original'}],soil:null})
    expect(mocks.findMany).toHaveBeenCalledWith(expect.objectContaining({where:{
      creatorId:'owner', status:'active', visibility:{in:['private','campaign']}, archivedAt:null,
      isSystem:false, mergedIntoId:null, claimedById:null, OR:[{gardenId:null},{gardenId:'personal:owner'}],
    }}))
    expect(mocks.soil).toHaveBeenCalledWith(expect.anything(),'owner')
  })
})
