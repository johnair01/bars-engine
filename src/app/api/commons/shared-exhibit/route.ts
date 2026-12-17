/** Shared read channel for the Commons host and WorkAdventure.
 * Only the account's assigned, server-marked exhibit quests are exposed.
 * No client-supplied quest ID or URL progress is trusted.
 */
import { db } from '@/lib/db'
import { completeQuestForPlayer } from '@/actions/quest-engine'
import { CommonsProofError, SEED_KEEPER_PROOF, withCommonsPrincipal } from '@/lib/commons/seed-keeper-proof'
import { readCommonsAccountContext } from '@/lib/commons/account-context'
import { elderQuestPlayer } from '@/lib/wa/elder-quest-identity'
import { WA_MAP_STORAGE_PUBLIC_URL } from '@/lib/wa/config'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const headers = {
  'Access-Control-Allow-Origin': new URL(WA_MAP_STORAGE_PUBLIC_URL).origin,
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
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
    select: { questId: true, status: true, completedAt: true, assignedAt: true,
      quest: { select: { title: true, isSystem: true, successCondition: true } } },
    orderBy: { questId: 'asc' },
  })])
  return Response.json({ signedIn: true, context, exhibits: assignments.map(a => ({
    questId: a.questId, title: a.quest.title, status: a.status,
    completedAt: a.completedAt, assignedAt: a.assignedAt,
    completionKind: a.quest.isSystem && a.quest.successCondition === SEED_KEEPER_PROOF ? 'seed-keeper' : null,
  })) }, { headers })
}

/** One authenticated completion channel for both surfaces. The quest engine
 * rechecks assignment and persisted planting evidence under its existing lock.
 */
export async function POST(request: Request) {
  const token = request.headers.get('x-wa-token') || request.headers.get('authorization')
  if (!token && request.headers.get('origin') !== new URL(request.url).origin) {
    return Response.json({ error: 'Origin not allowed' }, { status: 403, headers })
  }
  const player = await elderQuestPlayer(request, 'commons-shared-exhibit', db)
  if (!player) return Response.json({ error: 'Sign in first' }, { status: 401, headers })
  const body = await request.json().catch(() => null)
  if (!body || typeof body.questId !== 'string' || typeof body.barId !== 'string' ||
      body.questId.length > 150 || body.barId.length > 150) {
    return Response.json({ error: 'Quest and planted BAR required' }, { status: 400, headers })
  }
  const assignment = await db.playerQuest.findUnique({
    where: { playerId_questId: { playerId: player.id, questId: body.questId } },
    select: { quest: { select: { questSource: true, isSystem: true } } },
  })
  if (assignment?.quest.questSource !== 'commons_exhibit' || !assignment.quest.isSystem) {
    return Response.json({ error: 'Exhibit not assigned' }, { status: 403, headers })
  }
  try {
    const result = await withCommonsPrincipal(player.id, () => completeQuestForPlayer(player.id, body.questId, { barId: body.barId }, undefined, { skipRevalidate: true }))
    if ('error' in result) return Response.json({ error: result.error }, { status: 422, headers })
    return Response.json({ completed: true, duplicate: result.duplicate, reward: result.reward }, { headers })
  } catch (e) {
    if (e instanceof CommonsProofError) return Response.json({ error: e.message }, { status: 422, headers })
    console.error('Commons exhibit completion failed', e)
    return Response.json({ error: 'Completion failed' }, { status: 500, headers })
  }
}
