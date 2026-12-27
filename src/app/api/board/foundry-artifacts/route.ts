/**
 * @route /api/board/foundry-artifacts
 * @entity SYSTEM
 * @description VRP-001B: the ordered manifest over the Foundry chunk store (chunks go to /api/board/foundry-files).
 *   POST body {researchId, title, artifacts[...], grantId} -> manifest, verified per part and whole
 *   POST ?register=1&manifest=<id>  body {classification, approval?, decisions?, apply?, grantId} -> per-artifact outcomes (dry run unless apply)
 *   GET  ?manifest=<id>&grant=<id>     -> the manifest   GET ?manifest=<id>&name=<artifact>&grant=<id> -> original bytes
 *   The tenant is the caller (the council token or the board owner), never a field of the request.
 * @permissions the board owner's sign-in, or COUNCIL_MENU_TOKEN, plus a signed artifact grant whose principal,
 *   audience, action and (for association/retrieval) exact manifest digest cover the act. A caller without one answers
 *   403 with entitlement `unknown` or `denied`; no act is inferred from a hash, a manifest or the tenant string.
 *   Chunks are shared by hash across callers; isolation is at the manifest. Registration is unapproved or candidate only.
 * @agentDiscoverable false
 */
import { NextRequest, NextResponse } from 'next/server'
import { isBoardOwner } from '@/lib/board/owner'
import { councilCaller } from '@/lib/work/lanes'
import { FoundryInputError } from '@/lib/board/foundry-images'
import { EntitlementError } from '@/lib/board/foundry-artifact-authority'
import { ingestArtifactManifest, readArtifactBytes, readArtifactManifest, registerManifestReferences, type BridgeAuthority } from '@/lib/board/foundry-artifact-bridge'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
const headers = { 'Cache-Control': 'private, no-store' }
const error = (message: string, status: number) => NextResponse.json({ error: message }, { status, headers })
async function tenant(req: NextRequest): Promise<string | null> {
  if (councilCaller(req)) return 'council'
  return (await isBoardOwner()) ? 'owner' : null
}
/** The presented grant's name only. The grant itself is read and verified from the store, never from the request. */
function authorityOf(grantId: unknown): BridgeAuthority {
  return { grantId: typeof grantId === 'string' ? grantId.trim() : '' }
}

export async function POST(req: NextRequest) {
  const who = await tenant(req)
  if (!who) return error('Sign in as the board owner, or send COUNCIL_MENU_TOKEN.', 401)
  let body: Record<string, unknown>
  try { body = await req.json() } catch { return error('Send JSON.', 400) }
  if (!body || typeof body !== 'object' || Array.isArray(body)) return error('Send JSON.', 400)
  try {
    const params = req.nextUrl.searchParams
    if (params.get('register')) {
      return NextResponse.json(await registerManifestReferences(who, params.get('manifest') ?? '', {
        classification: body.classification, approval: body.approval, decisions: body.decisions,
      }, body.apply !== true, authorityOf(body.grantId)), { headers })
    }
    return NextResponse.json(await ingestArtifactManifest(who, body as never, authorityOf(body.grantId)), { headers })
  } catch (cause) {
    if (cause instanceof EntitlementError) {
      return NextResponse.json({ error: cause.message, entitlement: cause.status }, { status: 403, headers })
    }
    if (cause instanceof FoundryInputError) return error(cause.message, 400)
    console.error('Foundry artifact bridge failed', cause)
    return error('The store could not verify the request. Retry the same request.', 503)
  }
}

export async function GET(req: NextRequest) {
  const who = await tenant(req)
  if (!who) return error('Sign in as the board owner, or send COUNCIL_MENU_TOKEN.', 401)
  const id = req.nextUrl.searchParams.get('manifest') ?? ''
  const name = req.nextUrl.searchParams.get('name')
  const authority = authorityOf(req.nextUrl.searchParams.get('grant'))
  try {
    if (name === null) {
      const m = await readArtifactManifest(who, id, authority)
      return m ? NextResponse.json(m, { headers }) : error('No manifest has that ID.', 404)
    }
    const found = await readArtifactBytes(who, id, name, authority)
    if (!found) return error('No such artifact in that manifest.', 404)
    return new NextResponse(new Uint8Array(found.bytes), {
      headers: { ...headers, 'Content-Type': 'application/octet-stream', 'X-Content-Type-Options': 'nosniff', 'X-Artifact-Sha256': found.row.sha },
    })
  } catch (cause) {
    if (cause instanceof EntitlementError) {
      return NextResponse.json({ error: cause.message, entitlement: cause.status }, { status: 403, headers })
    }
    console.error('Foundry artifact readback failed', cause)
    return error('The store could not verify the artifact.', 503)
  }
}
