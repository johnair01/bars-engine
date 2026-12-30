import { createHash } from 'node:crypto'
import sharp from 'sharp'
import { backend } from '@/lib/board/content-store'
import { db } from '@/lib/db'

const fail = (status: number, error: string) => ({ ok: false as const, status, error })
const unavailable = () => fail(503, 'Could not verify the private photo. Retry with the same file.')
const hash = (bytes: Buffer | string) => createHash('sha256').update(bytes).digest('hex')
const identity = (owner: string, bar: string, sha: string) => 'photo-' + hash(JSON.stringify([owner, bar, sha]))
const path = (id: string) => '/api/assets/private-photo?id=' + id
export const limit = 4 * 1024 * 1024
const formats = ['png', 'jpeg', 'gif', 'webp']

// Deliberately outside both the Council manifest and its shared reference namespace.
// Neither a Foundry reference ID nor an arbitrary object key grants access.
export async function read(id: string) {
  const stored = await backend()?.read('private-bar-photos/' + id)
  return stored && Buffer.from(await new Response(stored.body).arrayBuffer())
}

export { hash, identity, path, formats }

// Both entry points authenticate the actor themselves. Never accept a claimed creator ID.
export async function savePrivatePhoto(ownerId: string, barId: string, side: 'front' | 'back',
  bytes: Buffer, intention?: string, jpegOnly = false) {
  if (!bytes.length || bytes.length > limit) return fail(413, 'Choose an image up to 4 MB')
  const bar = await db.customBar.findFirst({
    where: { id: barId, creatorId: ownerId, visibility: 'private' }, select: { id: true },
  })
  if (!bar) return fail(404, 'Private BAR not found')
  const format = await sharp(bytes, { limitInputPixels: 24_000_000 }).metadata().then(m => m.format).catch(() => null)
  if (!format || !formats.includes(format)) return fail(415, 'Expected JPEG, PNG, GIF or WebP')
  if (jpegOnly && format !== 'jpeg') return fail(415, 'Expected JPEG')
  const sha = hash(bytes)
  const id = identity(ownerId, barId, sha)
  const mimeType = 'image/' + format
  try {
    const store = backend()
    if (!store) return unavailable()
    await store.write('private-bar-photos/' + id, bytes, mimeType)
    if (!(await read(id))?.equals(bytes)) return unavailable()
    const saved = await db.asset.upsert({
      where: { id }, update: {},
      create: {
        id, type: 'bar_attachment', customBarId: barId, ownerId, side,
        mimeType, url: path(id), metadataJson: JSON.stringify({ sha, intention }),
      },
    })
    if (saved.side !== side) return fail(409, 'This photo is already attached on the other side.')
    if (saved.customBarId !== barId || saved.ownerId !== ownerId || saved.url !== path(id) ||
        saved.type !== 'bar_attachment' || saved.mimeType !== mimeType) return unavailable()
    return { ok: true as const, barId, id, url: saved.url, sha, size: bytes.length }
  } catch {
    return unavailable()
  }
}
