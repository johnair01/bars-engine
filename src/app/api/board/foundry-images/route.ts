import { NextRequest, NextResponse } from 'next/server'
import { isBoardOwner } from '@/lib/board/owner'
import { councilCaller } from '@/lib/work/lanes'
import { FoundryInputError, MAX_FOUNDRY_SOURCE_BYTES, MODEL_TYPE, publishFoundryEvidence, verifiedReference }
  from '@/lib/board/foundry-images'

export const runtime = 'nodejs'
const headers = { 'Cache-Control': 'private, no-store' }

function error(message: string, status: number) {
  return NextResponse.json({ error: message }, { status, headers })
}

export async function POST(req: NextRequest) {
  // A shell sends COUNCIL_MENU_TOKEN (the bearer header is not sent by a browser on its own, so it needs no
  // same-origin check); the owner's browser session still has to come from the upload page.
  const token = councilCaller(req)
  if (!token && !(await isBoardOwner())) return error('Sign in as the Council Board owner, or send COUNCIL_MENU_TOKEN.', 401)
  const fetchSite = req.headers.get('sec-fetch-site')
  const origin = req.headers.get('origin')
  if (!token && (fetchSite ? fetchSite !== 'same-origin' : origin !== req.nextUrl.origin)) {
    return error('Use the Council upload page.', 403)
  }
  const length = Number(req.headers.get('content-length'))
  if (length > MAX_FOUNDRY_SOURCE_BYTES + 16_384) return error('The original exceeds 4 MiB.', 413)

  let form: FormData
  try {
    form = await req.formData()
  } catch {
    return error('Provide one file as multipart form data.', 400)
  }
  // `evidence` is the current field; `image` and `model` are what earlier pages sent.
  const file = form.get('evidence') ?? form.get('image') ?? form.get('model')
  if (!file || typeof file === 'string') return error('Select a file.', 400)
  if (file.size > MAX_FOUNDRY_SOURCE_BYTES) return error('The original exceeds 4 MiB.', 413)

  try {
    const receipt = await publishFoundryEvidence(Buffer.from(await file.arrayBuffer()), Object.fromEntries(form))
    return NextResponse.json(receipt, { headers })
  } catch (cause) {
    if (cause instanceof FoundryInputError) return error(cause.message, 400)
    console.error('Council evidence publication failed', cause)
    return error('The store could not verify publication. Retry the same upload.', 503)
  }
}

export async function GET(req: NextRequest) {
  if (!councilCaller(req) && !(await isBoardOwner())) return error('Sign in as the Council Board owner, or send COUNCIL_MENU_TOKEN.', 401)
  const sha = req.nextUrl.searchParams.get('sha') ?? ''
  if (!/^[a-f0-9]{64}$/.test(sha)) return error('Provide a SHA-256.', 400)
  const got = await verifiedReference(sha)
  if (!got) return error('The private reference was not found.', 404)
  // A model is served as a file, so a browser saves the exact bytes instead of rendering them.
  const model = got.type === MODEL_TYPE
  return new NextResponse(new Uint8Array(got.bytes), {
    headers: {
      ...headers,
      'Content-Type': got.type,
      'X-Content-Type-Options': 'nosniff',
      ...(model ? { 'Content-Disposition': `attachment; filename="foundry-${sha}.glb"` } : {}),
    },
  })
}
