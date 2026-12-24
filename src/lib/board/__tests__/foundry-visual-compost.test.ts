import { createHash } from 'node:crypto'
import sharp from 'sharp'
import { describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
import { extractAestheticRegion, compostLivingArchitecture1A, type Region } from '../foundry-visual-compost'
const hash = (b: Buffer) => createHash('sha256').update(b).digest('hex')
async function fixture() {
  const raw = Buffer.from(Array.from({length: 4*4*3}, (_,i) => i))
  const bytes = await sharp(raw,{raw:{width:4,height:4,channels:3}}).png().toBuffer()
  return {raw,bytes,sha:hash(bytes)}
}
describe('visual composting', () => {
  it('preserves exact decoded pixels and provenance without resizing', async () => {
    const f=await fixture()
    const r=await extractAestheticRegion(f.bytes,f.sha,[.25,.25,.75,.75])
    const decoded=await sharp(r.bytes).raw().toBuffer({resolveWithObject:true})
    expect(decoded.info.width).toBe(2)
    expect(decoded.info.height).toBe(2)
    expect(decoded.data).toEqual(Buffer.concat([f.raw.subarray(15,21),f.raw.subarray(27,33)]))
    expect(r.receipt).toMatchObject({sourceSha:f.sha,cropSha:hash(r.bytes),pixelRegion:{left:1,top:1,width:2,height:2},approval:'unapproved'})
    expect(hash(f.bytes)).toBe(f.sha)
  })
  it('produces identical encoded crops for repeated input in this runtime',async()=>{
    const f=await fixture(), region:Region=[0,0,.5,.5]
    const a=await extractAestheticRegion(f.bytes,f.sha,region)
    const b=await extractAestheticRegion(f.bytes,f.sha,region)
    expect(a.bytes).toEqual(b.bytes)
  })
  it('rounds boundaries outward and preserves full raster',async()=>{
    const f=await fixture()
    const a=await extractAestheticRegion(f.bytes,f.sha,[.26,.26,.74,.74])
    expect(a.receipt.pixelRegion).toEqual({left:1,top:1,width:2,height:2})
    const b=await extractAestheticRegion(f.bytes,f.sha,[0,0,1,1])
    expect(await sharp(b.bytes).raw().toBuffer()).toEqual(f.raw)
  })
  it('rejects wrong source hash',async()=>{const f=await fixture();await expect(extractAestheticRegion(f.bytes,'0'.repeat(64),[0,0,1,1])).rejects.toThrow('fingerprint')})
  it.each([[0,0,0,1],[0,0,1,2],[-.1,0,1,1],[0,NaN,1,1],[.7,0,.3,1]])('rejects invalid region %j',async(...region)=>{const f=await fixture();await expect(extractAestheticRegion(f.bytes,f.sha,region.slice(0,4) as unknown as Region)).rejects.toThrow('region')})
  it('rejects unknown pilot BAR before source retrieval',async()=>{await expect(compostLivingArchitecture1A('__proto__')).rejects.toThrow('Unknown pilot BAR')})
  it('rejects corrupt image bytes even with correct fingerprint',async()=>{const bytes=Buffer.from('not an image');await expect(extractAestheticRegion(bytes,hash(bytes),[0,0,1,1])).rejects.toThrow()})
})
