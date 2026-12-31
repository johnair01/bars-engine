import { getCurrentPlayer } from '@/lib/auth'
import { savePrivatePhoto, hash, identity, path, formats, read, limit } from '@/lib/live/private-bar-photo'
import { grantedPhotoOwner } from '@/lib/live/satchel-permission'
import { db } from '@/lib/db'

export const dynamic = 'force-dynamic'
const headers = {
  'Cache-Control': 'private, no-store',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'X-Content-Type-Options': 'nosniff',
}
const fail = (status: number, error: string) => Response.json({ error }, { status, headers })
const unavailable = () => fail(503, 'Could not verify the private photo. Retry with the same file.')
export async function GET(request: Request) {
  const player = await getCurrentPlayer()
  if (!player) return fail(401, 'Sign in required')
  const id = new URL(request.url).searchParams.get('id') ?? ''
  if (!/^photo-[a-f0-9]{64}$/.test(id)) return fail(404, 'Photo not found')
  const findPhoto = (ownerId: string) => db.asset.findFirst({
    where: {
      id, type: 'bar_attachment', ownerId, url: path(id),
      customBar: { creatorId: ownerId, visibility: 'private' },
    },
    select: { customBarId: true, mimeType: true },
  })
  let ownerId = player.id
  let asset = await findPhoto(ownerId)
  if (!asset) {
    const holder = await grantedPhotoOwner(player.id, id)
    if (!holder) return fail(404, 'Photo not found')
    ownerId = holder
    asset = await findPhoto(ownerId)
  }
  if (!asset?.customBarId || !formats.some(f => asset.mimeType === 'image/' + f)) return fail(404, 'Photo not found')
  try {
    const bytes = await read(id)
    if (!bytes || identity(ownerId, asset.customBarId, hash(bytes)) !== id) return unavailable()
    return new Response(new Uint8Array(bytes), { headers: { ...headers, 'Content-Type': asset.mimeType! } })
  } catch {
    return unavailable()
  }
}

export async function POST(request: Request) {
  const player = await getCurrentPlayer()
  if (!player) return fail(401, 'Sign in required')
  const url = new URL(request.url)
  if (request.headers.get('origin') !== url.origin) return fail(403, 'Same-origin upload required')
  const barId = url.searchParams.get('barId') ?? ''
  const side = url.searchParams.get('side')
  if (!barId || (side !== 'front' && side !== 'back')) return fail(400, 'Choose a BAR and side')
  const size = Number(request.headers.get('content-length'))
  if (!Number.isSafeInteger(size) || size <= 0 || size > limit) return fail(413, 'Choose an image up to 4 MB')
  const bytes = Buffer.from(await request.arrayBuffer())
  if (bytes.length !== size) return fail(400, 'Incomplete image')
  const raw = request.headers.get('X-Photo-Intention')
  let intention: string | undefined
  try { intention = raw ? decodeURIComponent(raw).trim().slice(0, 500) : undefined }
  catch { return fail(400, 'Invalid intention') }
  const result = await savePrivatePhoto(player.id, barId, side, bytes, intention)
  return result.ok ? Response.json(result, { headers }) : fail(result.status, result.error)
}
