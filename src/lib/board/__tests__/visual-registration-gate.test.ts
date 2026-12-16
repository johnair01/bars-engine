import { describe, it, expect } from 'vitest'
import sharp from 'sharp'
import { decodePictureData, storePicture } from '../picture-store'

describe('visual registration ingestion', () => {
  it('rejects local paths, malformed and noncanonical base64', () => {
    for (const data of ['/mnt/data/concept.png', 'abc!', 'A', 'Zh==']) {
      expect(decodePictureData(data, 'image/png')).toHaveProperty('error')
    }
  })
  it('preserves exact valid base64 bytes', async () => {
    const bytes = await sharp({create:{width:2,height:2,channels:3,background:'#ab8844'}}).png().toBuffer()
    expect(decodePictureData(bytes.toString('base64'), 'image/png')).toEqual({type:'image/png',bytes})
  })
  it('rejects non-image, truncated and mismatched MIME before storage', async () => {
    const png = await sharp({create:{width:2,height:2,channels:3,background:'#ab8844'}}).png().toBuffer()
    for (const [bytes,type] of [[Buffer.from('not an image'),'image/png'],[png.subarray(0,20),'image/png'],[png,'image/jpeg']] as const) {
      const result = await storePicture({data:bytes.toString('base64'),type})
      expect(result.error).toMatch(/picture bytes/)
      expect(result.picture).toBeUndefined()
    }
  })
})
