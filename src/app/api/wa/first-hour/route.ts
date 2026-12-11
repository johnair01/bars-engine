/**
 * @route GET /api/wa/first-hour
 * @entity PLAYER
 * @description The Heaven sect's first-hour story graph and where this player stands on it: the nodes in order, which
 * are done, the next one, and a one-line path for the map banner. The map script passes what only WorkAdventure knows
 * (yun=1, lit=1, accepted=1, giver=1); everything that pays or keeps is read from the database.
 * @permissions WorkAdventure room token (x-wa-token or ?waToken) or the session cookie; a guest reads the graph with
 * only the map's own flags.
 * @relationships PLAYER, CUSTOMBAR (the Elder note and the garden BARs), PLAYER_QUEST, VIBULON_EVENT
 * @example GET /api/wa/first-hour?yun=1&lit=1
 * @agentDiscoverable true
 */
import type { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { WA_MAP_STORAGE_PUBLIC_URL } from '@/lib/wa/config'
import { elderQuestPlayer } from '@/lib/wa/elder-quest-identity'
import { FIRST_HOUR_NODES, firstHourProgress, firstHourServerFacts, mapFactsFrom, pathLine } from '@/lib/wa/first-hour'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const ORIGIN = new URL(WA_MAP_STORAGE_PUBLIC_URL).origin
const cors = {
  'Access-Control-Allow-Origin': ORIGIN,
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, x-wa-token',
  Vary: 'Origin',
}
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: cors })

export function OPTIONS() {
  return new Response(null, { status: 204, headers: cors })
}

export async function GET(request: NextRequest) {
  const player = await elderQuestPlayer(request, 'first-hour', db)
  const server = await firstHourServerFacts(db, player)
  const progress = firstHourProgress(mapFactsFrom(request.nextUrl.searchParams), server)
  return json({
    signedIn: server.signedIn,
    vibeulonsFromQuests: server.vibeulonsFromQuests,
    nodes: FIRST_HOUR_NODES,
    ...progress,
    line: pathLine(progress),
  })
}
