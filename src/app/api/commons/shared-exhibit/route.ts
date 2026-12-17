/** Shared read channel for the Commons host and WorkAdventure.
 * Only the account's assigned, server-marked exhibit quests are exposed.
 * No client-supplied quest ID or URL progress is trusted.
 */
import { db } from '@/lib/db'
import { readCommonsAccountContext } from '@/lib/commons/account-context'
import { elderQuestPlayer } from '@/lib/wa/elder-quest-identity'
import { WA_MAP_STORAGE_PUBLIC_URL } from '@/lib/wa/config'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const headers = {
  'Access-Control-Allow-Origin': new URL(WA_MAP_STORAGE_PUBLIC_URL).origin,
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, x-wa-token',
  'Cache-Control': 'private, no-store',
  Vary: 'Origin, Cookie, x-wa-token',
}
export function OPTIONS() {
  return new Response(null, { status: 204, headers })
}
export async function GET(request: Request) {
  const player = await elderQuestPlayer(request, 'commons-shared-exhibit', db)
  if (!player) return Response.json({ signedIn: false, exhibits: [] }, { status: 401, headers })
  const [context, assignments] = await Promise.all([readCommonsAccountContext(db, player.id), db.playerQuest.findMany({
    where: { playerId: player.id, quest: { questSource: 'commons_exhibit' } },
    select: { questId: true, status: true, completedAt: true,
      quest: { select: { title: true } } },
    orderBy: { questId: 'asc' },
  })])
  return Response.json({ signedIn: true, context, exhibits: assignments.map(a => ({
    questId: a.questId, title: a.quest.title, status: a.status,
    completedAt: a.completedAt,
  })) }, { headers })
}
