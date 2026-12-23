/**
 * @route /api/board/foundry-files
 * @entity SYSTEM
 * @description The Foundry bridge's route for files too big for one request (a 16 MB evidence zip, a GLB). A
 *   shell deposits it as chunks of at most 4 MiB, then finalizes one record that lists them. Reading it back is the
 *   same in reverse, so one store and one spec carry the whole handoff.
 *   POST ?chunk=1[&sha=<chunk sha256>]   body: the chunk's bytes             -> {sha, size, duplicate}
 *   POST ?finalize=1                     body: JSON {researchId, title, source, name, type, classification, sha, chunks[]}
 *   GET  ?file=<foundry-file id>          -> the file record, with its chunk list
 *   GET  ?file=<id>&part=<n>              -> chunk n's bytes (0-based)
 *   scripts/foundry_file.py does all of it from a shell.
 * @permissions the board owner's sign-in, or COUNCIL_MENU_TOKEN
 * @agentDiscoverable false
 */
import { NextRequest, NextResponse } from 'next/server'
import { isBoardOwner } from '@/lib/board/owner'
import { councilCaller } from '@/lib/work/lanes'
import { FoundryInputError } from '@/lib/board/foundry-images'
import {
  MAX_FOUNDRY_CHUNK_BYTES, finalizeFoundryFile, foundryFileRecord, readFoundryChunk, storeFoundryChunk,
} from '@/lib/board/foundry-files'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
const headers = { 'Cache-Control': 'private, no-store' }

const error = (message: string, status: number) => NextResponse.json({ error: message }, { status, headers })
const allowed = async (req: NextRequest) => councilCaller(req) || (await isBoardOwner())

export async function POST(req: NextRequest) {
  if (!(await allowed(req))) return error('Sign in as the board owner, or send COUNCIL_MENU_TOKEN.', 401)
  const params = req.nextUrl.searchParams
  try {
    if (params.get('finalize')) {
      let body: unknown
      try { body = await req.json() } catch { return error('Send the file record as JSON.', 400) }
      if (!body || typeof body !== 'object' || Array.isArray(body)) return error('Send the file record as JSON.', 400)
      return NextResponse.json(await finalizeFoundryFile(body as Record<string, unknown>), { headers })
    }
    if (!params.get('chunk')) return error('Use ?chunk=1 to deposit a chunk or ?finalize=1 to record the file.', 400)
    if (Number(req.headers.get('content-length')) > MAX_FOUNDRY_CHUNK_BYTES) return error('A chunk exceeds 4 MiB.', 413)
    const bytes = Buffer.from(await req.arrayBuffer())
    return NextResponse.json(await storeFoundryChunk(bytes, params.get('sha') ?? ''), { headers })
  } catch (cause) {
    if (cause instanceof FoundryInputError) return error(cause.message, 400)
    console.error('Foundry file deposit failed', cause)
    return error('The store could not verify the deposit. Retry the same request.', 503)
  }
}

export async function GET(req: NextRequest) {
  if (!(await allowed(req))) return error('Sign in as the board owner, or send COUNCIL_MENU_TOKEN.', 401)
  const id = req.nextUrl.searchParams.get('file') ?? ''
  const record = await foundryFileRecord(id)
  if (!record) return error('No Foundry file has that ID.', 404)
  const part = req.nextUrl.searchParams.get('part')
  if (part === null) return NextResponse.json({ fileId: id, ...record }, { headers })
  const chunks = (record.chunks ?? []) as Array<{ sha: string }>
  const n = Number(part)
  if (!Number.isInteger(n) || n < 0 || n >= chunks.length) return error(`Part is 0 to ${chunks.length - 1}.`, 400)
  const bytes = await readFoundryChunk(chunks[n].sha)
  if (!bytes) return error('That chunk is missing from the store.', 404)
  return new NextResponse(new Uint8Array(bytes), {
    headers: { ...headers, 'Content-Type': 'application/octet-stream', 'X-Content-Type-Options': 'nosniff' },
  })
}
