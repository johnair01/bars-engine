import { NextRequest, NextResponse } from 'next/server'
import { isBoardOwner } from '@/lib/board/owner'
import { FoundryInputError, MAX_FOUNDRY_SOURCE_BYTES, publishFoundryImage, verifiedReference } from '@/lib/board/foundry-images'

export const runtime = 'nodejs'
const headers = { 'Cache-Control': 'private, no-store' }

function error(message: string, status: number) {
  return NextResponse.json({ error: message }, { status, headers })
}

export async function POST(req: NextRequest) {
  if (!(await isBoardOwner())) return error('Sign in as the Council Board owner.', 401)
  const fetchSite = req.headers.get('sec-fetch-site')
  const origin = req.headers.get('origin')
  if (fetchSite ? fetchSite !== 'same-origin' : origin !== req.nextUrl.origin) {
    return error('Use the Council upload page.', 403)
  }
  const length = Number(req.headers.get('content-length'))
  if (length > MAX_FOUNDRY_SOURCE_BYTES + 16_384) return error('The original exceeds 4 MiB.', 413)

  let form: FormData
  try {
    form = await req.formData()
  } catch {
    return error('Provide one image as multipart form data.', 400)
  }
  const file = form.get('image')
  if (!file || typeof file === 'string') return error('Select an image.', 400)
  if (file.size > MAX_FOUNDRY_SOURCE_BYTES) return error('The original exceeds 4 MiB.', 413)

  try {
    const receipt = await publishFoundryImage(Buffer.from(await file.arrayBuffer()), Object.fromEntries(form))
    return NextResponse.json(receipt, { headers })
  } catch (cause) {
    if (cause instanceof FoundryInputError) return error(cause.message, 400)
    console.error('Council image publication failed', cause)
    return error('The store could not verify publication. Retry the same upload.', 503)
  }
}

export async function GET(req: NextRequest) {
  if (!(await isBoardOwner())) return error('Sign in as the Council Board owner.', 401)
  const sha = req.nextUrl.searchParams.get('sha') ?? ''
  if (!/^[a-f0-9]{64}$/.test(sha)) return error('Provide a SHA-256.', 400)
  const got = await verifiedReference(sha)
  if (!got) return error('The private image was not found.', 404)
  return new NextResponse(new Uint8Array(got.bytes), {
    headers: { ...headers, 'Content-Type': got.type, 'X-Content-Type-Options': 'nosniff' },
  })
}
