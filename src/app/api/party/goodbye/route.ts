import { buildGoodbyePayload } from '@/lib/goodbye-party/service'
import { errorResponse, getCurrentPartyActor, withPartySession } from '@/lib/goodbye-party/http'
import { partyApiSignInRequired } from '@/lib/party-access'

export const dynamic = 'force-dynamic'

/**
 * Whole-party payload: deck (with both lenses), hand, board, achievements, gates.
 * The client polls this during active play so host edits propagate without any
 * realtime infrastructure.
 */
export async function GET() {
  const signedOut = await partyApiSignInRequired()
  if (signedOut) return signedOut
  try {
    const actor = await getCurrentPartyActor()
    const payload = await buildGoodbyePayload(actor.playerId)
    return withPartySession({ ok: true, player_id: actor.playerId, ...payload })
  } catch (error) {
    return errorResponse(error, 'Could not load the party', 500)
  }
}
