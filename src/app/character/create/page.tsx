import { getCurrentPlayer } from '@/lib/auth'
import { redirect } from 'next/navigation'
import Link from 'next/link'
import { OuroborosInterviewClient } from './OuroborosInterviewClient'
import { getOuroborosInterviewState } from '@/actions/ouroboros-interview'
import { db } from '@/lib/db'
import { getPlaybookForArchetype } from '@/actions/playbook'
import { ALLYSHIP_DOMAINS } from '@/lib/allyship-domains'
import { slugifyName } from '@/lib/avatar-utils'
import { layerIdsFromAvatarConfig, loadPlayerLayerCatalog } from '@/lib/wa/layer-catalog'

/**
 * @page /character/create
 * @entity PLAYER
 * @description Ouroboros-powered character creation interview - multi-step guided flow for choosing nation, archetype, domain, and answering story questions
 * @permissions authenticated
 * @relationships PLAYER (interview state), NATION, ARCHETYPE, PLAYBOOK (moves)
 * @dimensions WHO:player, WHAT:character interview, WHERE:character_creation, ENERGY:interview_step, PERSONAL_THROUGHPUT:completed_steps
 * @example /character/create
 * @agentDiscoverable false
 */

export default async function CharacterCreatePage({
  searchParams,
}: {
  searchParams: Promise<{ edit?: string }>
}) {
  const player = await getCurrentPlayer()
  if (!player) redirect('/login')

  const state = await getOuroborosInterviewState(player.id)
  if ('error' in state) redirect('/')

  // The completion card links back here with ?edit=sprite so a player can
  // change their body without replaying the narrative interview.
  const { edit } = await searchParams
  const interviewState =
    edit === 'sprite' ? { ...state, currentNodeId: 'OUROBOROS_SPRITE' as const } : state

  const [nations, archetypes] = await Promise.all([
    db.nation.findMany({
      where: { archived: false },
      select: { id: true, name: true, description: true },
      orderBy: { name: 'asc' },
    }),
    db.archetype.findMany({
      select: { id: true, name: true, description: true },
      orderBy: { name: 'asc' },
    }),
  ])

  let playbookMoves: { id: string; name: string; description: string }[] = []
  if (state.answers.archetypeId) {
    const moves = await getPlaybookForArchetype(state.answers.archetypeId)
    playbookMoves = moves.map((m) => ({ id: m.id, name: m.name, description: m.description }))
  }

  const selectedNation = nations.find((nation) => nation.id === state.answers.nationId)
  const selectedArchetype = archetypes.find((archetype) => archetype.id === state.answers.archetypeId)
  const spriteCatalog = loadPlayerLayerCatalog()
  // The sect parts are drawn for the tall cell, so the picker always composes and previews at 64.
  const spriteFrameHeight = 64
  const initialLayers = layerIdsFromAvatarConfig(player.avatarConfig)

  return (
    <div className="min-h-screen bg-black text-zinc-100 font-sans p-6 md:p-12">
      <div className="max-w-2xl mx-auto space-y-8">
        <Link
          href="/"
          className="text-zinc-500 hover:text-white transition text-xs uppercase tracking-widest flex items-center gap-2 mb-8"
        >
          ← Dashboard
        </Link>

        <Link href="/character/appearance" className="inline-block underline">Edit 3D appearance</Link>

        <OuroborosInterviewClient
          playerId={player.id}
          state={interviewState}
          nations={nations}
          archetypes={archetypes}
          playbookMoves={playbookMoves}
          domains={[...ALLYSHIP_DOMAINS]}
          spriteCatalog={spriteCatalog}
          spriteFrameHeight={spriteFrameHeight}
          initialLayers={initialLayers}
          nationKey={selectedNation ? slugifyName(selectedNation.name) : null}
          archetypeKey={selectedArchetype ? slugifyName(selectedArchetype.name) : null}
        />
      </div>
    </div>
  )
}
