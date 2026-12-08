import { exportAltar } from '@/lib/valkyrie-party/service'
import { requirePartyAdmin } from '@/lib/valkyrie-party/http'
import { partyApiSignInRequired } from '@/lib/party-access'

export async function GET(request: Request) {
  const signedOut = await partyApiSignInRequired()
  if (signedOut) return signedOut
  try {
    const { searchParams } = new URL(request.url)
    await requirePartyAdmin(searchParams.get('admin_token'))
    const payload = await exportAltar()
    return Response.json({ ok: true, ...payload })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Could not export altar'
    return Response.json({ ok: false, error: message }, { status: 400 })
  }
}
