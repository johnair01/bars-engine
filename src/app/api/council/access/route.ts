import { NextRequest, NextResponse } from 'next/server'
import { getCurrentPlayer } from '@/lib/auth'
import { publicOrigin } from '@/lib/mcp-oauth'
import { sendEmail } from '@/lib/email'
import { inviteLinkAs } from '@/lib/campaign/open'
import {
  councilManagerRole, createCouncilInvite, listCouncilAccess, revokeCouncilInvite, revokeCouncilMember,
  updateCouncilMemberAccess,
} from '@/lib/council/access'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const noStore = { 'Cache-Control': 'no-store' }

export async function GET() {
  const player = await getCurrentPlayer()
  if (!player) return NextResponse.json({ error: 'Sign in first.' }, { status: 401, headers: noStore })
  if (!(await councilManagerRole(player.id))) {
    return NextResponse.json({ error: 'Only the owner or a steward can manage Council access.' }, { status: 403, headers: noStore })
  }
  return NextResponse.json(await listCouncilAccess(), { headers: noStore })
}

export async function POST(req: NextRequest) {
  const player = await getCurrentPlayer()
  if (!player) return NextResponse.json({ error: 'Sign in first.' }, { status: 401, headers: noStore })
  let body: Record<string, unknown>
  try {
    body = (await req.json()) as Record<string, unknown>
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body.' }, { status: 400, headers: noStore })
  }
  const action = typeof body.action === 'string' ? body.action : ''
  if (action === 'invite') {
    const result = await createCouncilInvite(player.id, {
      email: typeof body.email === 'string' ? body.email : '',
      role: body.role,
      lanes: body.lanes,
      permissions: body.permissions,
    })
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status, headers: noStore })
    const inviteUrl = `${publicOrigin()}/connect/council?invite=${encodeURIComponent(result.invite.token)}`
    // Send the invite secret to the invited address; the link is also returned to the manager once.
    await sendEmail({
      to: result.invite.email,
      subject: 'Your Council Board invite',
      text: `You are invited to the Council Board as ${result.invite.role}. Open this link to accept: ${inviteUrl}`,
    }).catch(() => undefined)
    return NextResponse.json(
      { ...result, inviteUrl, overview: await listCouncilAccess() },
      { status: 201, headers: noStore },
    )
  }
  if (action === 'helperLink') {
    // One link for one person: the campaign and the helper role. Nothing is sent; the manager sends the link.
    if (!(await councilManagerRole(player.id))) {
      return NextResponse.json({ error: 'Only the owner or a steward can manage Council access.' }, { status: 403, headers: noStore })
    }
    const result = await inviteLinkAs(player.id, {
      campaignId: typeof body.campaignId === 'string' ? body.campaignId : '',
      helper: { name: body.name, role: body.role },
    })
    if ('error' in result) return NextResponse.json({ error: result.error }, { status: 400, headers: noStore })
    return NextResponse.json({ ok: true, inviteUrl: result.inviteUrl, overview: await listCouncilAccess() }, { status: 201, headers: noStore })
  }
  if (action === 'updateMember') {
    const id = typeof body.id === 'string' ? body.id : ''
    if (!id) return NextResponse.json({ error: 'Missing id.' }, { status: 400, headers: noStore })
    const result = await updateCouncilMemberAccess(player.id, id, { lanes: body.lanes, permissions: body.permissions })
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status, headers: noStore })
    return NextResponse.json({ ok: true, overview: await listCouncilAccess() }, { headers: noStore })
  }
  if (action === 'revokeInvite' || action === 'revokeMember') {
    const id = typeof body.id === 'string' ? body.id : ''
    if (!id) return NextResponse.json({ error: 'Missing id.' }, { status: 400, headers: noStore })
    const result = action === 'revokeInvite'
      ? await revokeCouncilInvite(player.id, id)
      : await revokeCouncilMember(player.id, id)
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status, headers: noStore })
    return NextResponse.json({ ok: true, overview: await listCouncilAccess() }, { headers: noStore })
  }
  return NextResponse.json({ error: 'Unknown action.' }, { status: 400, headers: noStore })
}
