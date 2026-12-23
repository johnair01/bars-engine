import 'server-only'
import sharp from 'sharp'
import { createHash } from 'node:crypto'
import { resolveStoredReference } from './foundry-stored-reference'

const fingerprint = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex')
export type Region = readonly [number, number, number, number]

/** Deterministic crop of the decoded source, without resampling or generation.
 * Coordinates are normalized against the unrotated source raster. */
export async function extractAestheticRegion(bytes: Buffer, expectedSha: string, region: Region) {
  if (fingerprint(bytes) !== expectedSha) throw new Error('Source fingerprint mismatch.')
  if (bytes.length < 1 || bytes.length > 4 * 1024 * 1024) throw new Error('Source size outside bound.')
  if (region.length !== 4 || region.some(v => !Number.isFinite(v) || v < 0 || v > 1) ||
      region[0] >= region[2] || region[1] >= region[3]) throw new Error('Invalid normalized region.')
  const source = sharp(bytes, { limitInputPixels: 24_000_000, failOn: 'warning' })
  const {width, height, pages, orientation} = await source.metadata()
  if (!width || !height || (pages ?? 1) !== 1 || (orientation ?? 1) !== 1) throw new Error('Expected single unrotated source raster.')
  const left = Math.floor(region[0] * width), top = Math.floor(region[1] * height)
  const right = Math.ceil(region[2] * width), bottom = Math.ceil(region[3] * height)
  const pixelRegion = {left, top, width:right-left, height:bottom-top}
  const crop = await source.extract(pixelRegion).png({compressionLevel:9}).toBuffer()
  if (crop.length > 3 * 1024 * 1024) throw new Error('Crop exceeds evidence publication limit.')
  return {bytes:crop, receipt:{sourceSha:expectedSha, cropSha:fingerprint(crop), sourceDimensions:{width,height},
    region:[...region], pixelRegion, format:'image/png', operation:'extract-without-resize', approval:'unapproved'}}
}

const SOURCE = {
  manifestPath:'env-foundry-exp001/manifest.json',
  manifestSha:'bfdb21483a87fe969a8edde1f53c329f01dd16b7977d83bfb5786324dee11ccd',
  artifactPath:'source/lib/art/1A.png',
  expectedOriginalSha:'462d724f7dc9f6ebf64bd501e3494de27dbf0b67c3b07ccd2ca6cfa4b8e2f6ef'
}
const regions: Record<string, Region> = {
  'la1a-bar-moon-gate': [0.70964, 0.49805, 0.76823, 0.59473],
  'la1a-bar-carved-stone': [0.79036, 0.51367, 0.83724, 0.57617],
  'la1a-bar-tea-timber': [0.88997, 0.51367, 0.93750, 0.57617],
  'la1a-bar-aged-bronze': [0.94076, 0.61914, 0.98828, 0.68555],
  'la1a-bar-blue-grey-roof-tile': [0.88997, 0.61914, 0.93750, 0.68555],
  'la1a-bar-stillness': [0.03906, 0.88184, 0.07422, 0.93555],
  'la1a-bar-martial-practice': [0.07096, 0.87793, 0.12565, 0.93945],
  'la1a-bar-traversal': [0.06445, 0.94043, 0.13151, 0.98145],
  'la1a-bar-sculptural-presence': [0.00000, 0.06836, 0.49870, 0.20020],
  'la1a-bar-organic-integration': [0.50260, 0.06836, 1.00000, 0.20020],
  'la1a-bar-modular-clarity': [0.39583, 0.50293, 0.77474, 0.72070],
  'la1a-bar-painterly-texture': [0.50260, 0.25781, 1.00000, 0.41504],
}
/** Internal pilot; no network fetch, writes or automatic canon promotion. */
export async function compostLivingArchitecture1A(barId: string) {
  if (!Object.prototype.hasOwnProperty.call(regions,barId)) throw new Error('Unknown pilot BAR.')
  const source = await resolveStoredReference(SOURCE)
  const result = await extractAestheticRegion(source.bytes,source.sha256,regions[barId])
  return {...result,receipt:{...result.receipt,barId,manifestSha:source.manifestSha,artifactPath:source.artifactPath,
    regionStatus:'candidate visual region; requires inspection'}}
}
