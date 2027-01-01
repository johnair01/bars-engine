import { repairReturnForRun } from '@/app/api/homestead/repair-adventure'
import { getCurrentPlayer } from '@/lib/auth'
import { redirect } from 'next/navigation'
import { isSafeAppPath } from '@/lib/safe-return-to'
import { getOrCreateRun } from '@/actions/twine'
import { getWorldData } from '@/actions/onboarding'
import { db } from '@/lib/db'
import Link from 'next/link'
import { PassageRenderer } from './PassageRenderer'
import { normalizeTwineStory } from '@/lib/schemas'
import { TwineErrorBoundary } from '@/components/TwineErrorBoundary'

/**
 * @page /adventures/:id/play
 * @entity QUEST
 * @description Twine-based interactive story player with progression tracking and quest completion
 * @permissions authenticated
 * @params id:string (twine story ID, required)
 * @searchParams questId:string (linked quest ID, optional)
 * @searchParams threadId:string (quest thread ID, optional)
 * @searchParams ritual:string ('true' for ritual mode, optional)
 * @relationships QUEST (questId), TWINE_STORY (story), PLAYER (run state)
 * @dimensions WHO:player, WHAT:twine passage, WHERE:story, ENERGY:currentPassageId
 * @example /adventures/story-abc/play?questId=quest-123&ritual=true
 * @agentDiscoverable false
 */

export default async function TwinePlayPage({
    params,
    searchParams
}: {
    params: Promise<{ id: string }>,
    searchParams: Promise<{ questId?: string; threadId?: string; ritual?: string; returnTo?: string; runId?: string }>
}) {
    const { id: storyId } = await params
    const { questId, threadId, ritual, returnTo, runId } = await searchParams
    const isRitual = ritual === 'true'
    const player = await getCurrentPlayer()
    if (!player) {
        const u = new URLSearchParams()
        if (questId) u.set('questId', questId)
        if (threadId) u.set('threadId', threadId)
        if (ritual === 'true') u.set('ritual', 'true')
        if (returnTo && isSafeAppPath(returnTo)) u.set('returnTo', returnTo)
        const qs = u.toString()
        const back = qs ? `/adventures/${storyId}/play?${qs}` : `/adventures/${storyId}/play`
        redirect(`/login?returnTo=${encodeURIComponent(back)}`)
    }

    const result = await getOrCreateRun(storyId, questId, undefined, runId)
    if (!result) redirect('/adventures')
    if ('error' in result) {
        return (
            <div className="min-h-screen bg-black text-zinc-200 p-8 flex items-center justify-center">
                <div className="text-center space-y-4">
                    <p className="text-red-400">{result.error}</p>
                    <Link href="/adventures" className="text-zinc-500 hover:text-white text-sm">← Back to Adventures</Link>
                </div>
            </div>
        )
    }

    const [nations, playbooks] = await getWorldData()
    const { run, story } = result
    const repairReturnTo = repairReturnForRun(run, player.id, storyId, questId)

    // Fetch quest data if questId is provided
    let quest = null
    if (questId) {
        quest = await db.customBar.findUnique({
            where: { id: questId }
        })
    }
    const rawParsed = JSON.parse(story.parsedJson)
    let parsed
    try {
        parsed = normalizeTwineStory(rawParsed)
    } catch (e: any) {
        return (
            <div className="min-h-screen bg-black text-zinc-200 p-8 flex items-center justify-center">
                <div className="text-center space-y-4 max-w-md border border-red-900/50 bg-red-950/20 p-8 rounded-2xl">
                    <h2 className="text-xl font-bold text-red-500 font-mono uppercase tracking-widest">Quest Corrupted</h2>
                    <p className="text-red-400 text-sm">JSON Parsing Error: The quest data shape is invalid.</p>
                    <Link href="/adventures" className="text-zinc-500 hover:text-white text-sm">← Back to Adventures</Link>
                </div>
            </div>
        )
    }
    const currentPassage = parsed.passages.find(
        p => p.name === run.currentPassageId || p.pid === run.currentPassageId
    )

    if (!currentPassage) {
        return (
            <div className="min-h-screen bg-black text-zinc-200 p-8 flex items-center justify-center">
                <div className="text-center space-y-4">
                    <p className="text-yellow-400">Passage &quot;{run.currentPassageId}&quot; not found in story.</p>
                    <Link href="/adventures" className="text-zinc-500 hover:text-white text-sm">← Back to Adventures</Link>
                </div>
            </div>
        )
    }

    const visited = JSON.parse(run.visited) as string[]
    const progress = Math.round((visited.length / parsed.passages.length) * 100)

    const isFeedbackPassage = currentPassage.name === 'FEEDBACK' || (currentPassage.tags && (currentPassage.tags as string[]).includes('feedback'))
    const feedbackSourceStep = isFeedbackPassage && visited.length >= 2 ? visited[visited.length - 2] : undefined

    // Avatar preview for Build Your Character: derive on-the-fly when player has nation+playbook but no avatarConfig
    const playerAny = player as any
    const isAdmin = playerAny.roles?.some((r: any) => r.role?.key === 'admin') ?? false

    const isBuildCharQuest = questId === 'build-character-quest'
    let avatarPreviewConfig: string | null = null
    if (isBuildCharQuest && player && !playerAny.avatarConfig && playerAny.nationId && playerAny.archetypeId) {
        const { deriveAvatarConfig } = await import('@/lib/avatar-utils')
        const nation = nations.find((n: { id: string }) => n.id === playerAny.nationId)
        const playbook = playbooks.find((p: { id: string }) => p.id === playerAny.archetypeId)
        avatarPreviewConfig = deriveAvatarConfig(
            playerAny.nationId,
            playerAny.archetypeId,
            playerAny.campaignDomainPreference,
            { nationName: nation?.name, archetypeName: playbook?.name, pronouns: playerAny.pronouns }
        )
    }

    return (
        <div className="min-h-screen bg-black text-zinc-200 p-4 sm:p-8">
            <div className="max-w-2xl mx-auto space-y-6">
                {/* Header */}
                <div className="flex items-center justify-between">
                    <Link href={repairReturnTo || "/adventures"} className="text-sm text-zinc-500 hover:text-white transition">{repairReturnTo ? "← Return to your plot" : "← Adventures"}</Link>
                    <div className="text-xs text-zinc-600 font-mono">{story.title} &middot; {progress}%</div>
                </div>

                <div className="h-1 bg-zinc-800 rounded-full overflow-hidden">
                    <div className="h-full bg-purple-600 transition-all duration-500" style={{ width: `${progress}%` }} />
                </div>

                {/* Passage */}
                <TwineErrorBoundary>
                    <PassageRenderer
                        storyId={storyId}
                        passage={currentPassage as any}
                        isEnd={!currentPassage.links || currentPassage.links.length === 0}
                        bindings={(story as any).bindings || []}
                        nations={nations}
                        playbooks={playbooks}
                        questId={questId}
                        quest={quest as any}
                        threadId={threadId}
                        isRitual={isRitual}
                        repairReturnTo={repairReturnTo ?? undefined}
                        postOnboardingReturnTo={returnTo && isSafeAppPath(returnTo) ? returnTo : undefined}
                        feedbackSourceStep={feedbackSourceStep}
                        player={player}
                        avatarPreviewConfig={avatarPreviewConfig}
                        isAdmin={isAdmin}
                        authContext={{ isAuthenticated: !!player, playerId: player?.id }}
                        runState={{ artifactLedger: [] }} // TBD in Phase 2
                    />
                </TwineErrorBoundary>
            </div>
        </div>
    )
}
