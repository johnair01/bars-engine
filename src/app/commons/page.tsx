/**
 * /commons, the Commons' own door. Nobody reads this page: it sends a player with no character to the creator room
 * first, and everyone else into the village (src/app/commons/entry.ts).
 */
import { redirect } from 'next/navigation'
import { db } from '@/lib/db'
import { getCurrentPlayer } from '@/lib/auth'
import { readCharacter } from '@/lib/commons/character-saves'
import { entryFor, VILLAGE } from './entry'

export const dynamic = 'force-dynamic'

export default async function CommonsDoor({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const player = await getCurrentPlayer()
  const hasCharacter = player ? !!(await readCharacter(db, player.id)) : false
  redirect(entryFor({ signedIn: !!player, hasCharacter, query: await searchParams, door: 'commons' }) ?? VILLAGE)
}
