import { getCurrentPlayer } from '@/lib/auth'
import { redirect } from 'next/navigation'
import { getCharacterCreatorData } from '@/actions/character-creator'
import { CharacterCreatorRunner } from './CharacterCreatorRunner'
import { creatorLoginHref, isSafeReturn } from '@/lib/live/handshake'

/**
 * @page /character-creator
 * @entity PLAYER
 * @description Character creator flow for choosing or updating player archetype/playbook
 * @permissions authenticated
 * @relationships PLAYER (archetype, nation), PLAYBOOK (archetypes)
 * @dimensions WHO:player, WHAT:character creation, WHERE:character_creator, ENERGY:archetype_selection
 * @searchParams returnTo:string (optional) - same-site path to offer after the character is saved (the live environment the player came from)
 * @example /character-creator
 * @agentDiscoverable false
 */

export default async function CharacterCreatorPage({ searchParams }: { searchParams?: Promise<{ returnTo?: string }> }) {
  const sp = searchParams ? await searchParams : {}
  const returnTo = isSafeReturn(sp.returnTo) ? sp.returnTo : null
  const player = await getCurrentPlayer()
  if (!player) redirect(creatorLoginHref(returnTo))

  const data = await getCharacterCreatorData()

  return (
    <CharacterCreatorRunner
      archetypes={data.archetypes}
      playerNationId={data.playerNationId}
      playerNationName={data.playerNationName}
      existingPlaybook={data.existingPlaybook}
      returnTo={returnTo}
    />
  )
}
