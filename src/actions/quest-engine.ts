'use server'

import { db } from '@/lib/db'
import { getCurrentPlayer } from '@/lib/auth'
import { isCampaignQuest } from '@/lib/quest-scope'
import { completePackQuest } from '@/actions/quest-pack'
import { advanceThread } from '@/actions/quest-thread'
import { getOnboardingStatus, completeOnboardingStep, assignGatedThreads } from '@/actions/onboarding'
import { revalidatePath } from 'next/cache'
import { mintVibulon } from '@/actions/economy'
import { deriveAvatarConfig } from '@/lib/avatar-utils'
import { enqueueSpriteGeneration } from '@/lib/sprite-queue'
import { appendDaemonEvolutionLog } from '@/lib/daemon-evolution'
import { queryActiveSummonedDaemonId } from '@/lib/daemon-active-state'
import {
    derivePolaritiesFromNationArchetype,
    mergeStoryProgressGridPolarities,
} from '@/lib/creator-scene-grid-deck/polarities'
import { persistPlayerFeedbackToBacklog } from '@/lib/feedback/persist-player-feedback-to-backlog'
import { markCoins, withCoinIds } from '@/lib/economy/coin-marks'
import { CommonsProofError, requireSeedKeeperProof, SEED_KEEPER_PROOF, withCommonsPrincipal, hasCommonsPrincipal } from '@/lib/commons/seed-keeper-proof'

/**
 * Checks the status of a specific quest for the current player.
 * Useful for the modal to know if it's already done.
 */
export async function checkQuestStatus(questId: string, context?: { packId?: string, threadId?: string }) {
    const player = await getCurrentPlayer()
    if (!player) return { error: 'Not logged in' }

    // 1. Check if it's in a Pack
    if (context?.packId) {
        const progress = await db.packProgress.findUnique({
            where: { packId_playerId: { packId: context.packId, playerId: player.id } }
        })
        if (progress) {
            const completed = JSON.parse(progress.completed) as string[]
            return {
                status: completed.includes(questId) ? 'completed' : 'active',
                completedAt: progress.completedAt
            }
        }
    }

    // 2. Check standalone assignment (PlayerQuest)
    const assignment = await db.playerQuest.findFirst({
        where: {
            playerId: player.id,
            questId: questId
        }
    })

    if (assignment) {
        return {
            status: assignment.status,
            completedAt: assignment.completedAt
        }
    }

    return { status: 'available' }
}

/**
 * Complete a quest.
 * Handles both Pack context and Standalone context.
 * Campaign quests can only be completed when source is 'gameboard'.
 */
export type QuestCompletionSource = 'dashboard' | 'quest_wallet' | 'twine_end' | 'adventure_passage' | 'gameboard'
type QuestCompletionContext = {
  packId?: string
  threadId?: string
  source?: QuestCompletionSource
  instanceId?: string
  kotterStage?: number
}
type QuestCompletionOptions = { skipRevalidate?: boolean }

export async function completeQuest(questId: string, inputs: any, context?: QuestCompletionContext, options?: QuestCompletionOptions) {
    try {
        const player = await getCurrentPlayer()
        if (!player) return { error: 'Not logged in' }

        console.log(`[QuestEngine] Completing quest ${questId} for player ${player.id}`)
        return await withCommonsPrincipal(player.id, () => completeQuestForPlayer(player.id, questId, inputs, context, options))
    } catch (err: any) {
        console.error(`[QuestEngine] Fatal error in completeQuest:`, err)
        return { error: err.message || 'A technical error occurred while completing the quest.' }
    }
}

/**
 * Test-friendly completion path that bypasses auth context.
 * Use from scripts only (never from client code).
 */
export async function completeQuestForPlayer(
    playerId: string,
    questId: string,
    inputs: any,
    context?: QuestCompletionContext,
    options?: QuestCompletionOptions
) {
    if (!playerId) throw new Error('No active player')

    // Fetch the quest to check for Story Clock bonuses
    const quest = await db.customBar.findUnique({
        where: { id: questId }
    })

    if (!quest) throw new Error('Quest not found')

    if (quest.status === 'blocked') {
        return {
            error: 'This quest is blocked. Complete the key subquest to unlock it.',
        }
    }

    const storyMeta = parseStoryQuestMeta(quest.completionEffects)
    const isStoryClockQuest = storyMeta.questSource === 'story_clock'
    const isPersonalIChingQuest =
        storyMeta.questSource === 'personal_iching' ||
        (quest.storyPath === 'personal' && quest.type === 'inspiration')

    if (isPersonalIChingQuest && quest.creatorId === playerId) {
        return {
            error: 'You cannot complete your own personal I Ching quest. Offer it to the collective.'
        }
    }

    const isBounty = quest.questSource === 'bounty' || (quest.stakedPool ?? 0) > 0
    if (isBounty && quest.creatorId === playerId) {
        return {
            error: 'You cannot complete your own bounty. Others must complete it to earn your staked vibeulons.'
        }
    }

    if (isBounty) {
        const completedCount = await db.playerQuest.count({
            where: { questId, status: 'completed' },
        })
        if (completedCount >= (quest.maxAssignments ?? 1)) {
            return {
                error: 'This bounty has reached its maximum number of completions.',
            }
        }
        const poolRemaining = quest.stakedPool ?? 0
        const rewardAmount = quest.reward ?? 1
        if (poolRemaining < rewardAmount) {
            return {
                error: 'This bounty has insufficient staked vibeulons remaining.',
            }
        }
    }

    // Campaign quests can only be completed on the gameboard
    const isCampaign = await isCampaignQuest(questId)
    if (isCampaign && context?.source !== 'gameboard') {
        return {
            error: 'Campaign quests can only be completed on the gameboard.'
        }
    }

    // Shared Commons exhibit completions are one-shot across all entry surfaces.
    // Policy is read from the stored quest, never from a client-supplied completion context.
    const isSharedExhibit = quest.questSource === 'commons_exhibit'
    if (isSharedExhibit && !hasCommonsPrincipal(playerId)) {
        return { error: 'Use the authenticated Commons exhibit channel.' }
    }
    if (isSharedExhibit && (isBounty || isStoryClockQuest || isPersonalIChingQuest ||
        (quest.hexagramId && quest.periodGenerated) || questId === 'system-feedback' ||
        context?.packId || context?.threadId)) {
        return { error: 'Shared exhibit completion requires a standalone, non-repeatable quest.' }
    }

    if (isSharedExhibit && (!quest.isSystem || quest.successCondition !== SEED_KEEPER_PROOF || quest.status !== 'active' ||
        quest.completionEffects || quest.grantsMoveId || quest.isKeyUnblocker || context?.instanceId || context?.kotterStage != null)) {
        return { error: 'This shared exhibit has no qualified standalone completion binding.' }
    }

    // CHECK FOR STORY CLOCK BONUS
    let bonusMultiplier = 1
    let isFirstCompleter = false

    if (isStoryClockQuest || (quest.hexagramId && quest.periodGenerated)) {
        const globalState = await db.globalState.findUnique({ where: { id: 'singleton' } })

        // Old period bonus
        if (!isStoryClockQuest && globalState && quest.periodGenerated != null && quest.periodGenerated < globalState.currentPeriod) {
            bonusMultiplier = 1.5 // +50% bonus
        }

        // Check if this is the first completer
        if (!quest.firstCompleterId) {
            isFirstCompleter = true
            // Update quest with first completer
            await db.customBar.update({
                where: { id: questId },
                data: { firstCompleterId: playerId }
            })
        }
    }

    // MARK QUEST AS COMPLETE AND GRANT REWARDS IN TRANSACTION
    const result = await db.$transaction(async (tx) => {
        // Inherit the WA quest-payout transaction lock: serialize the read and every
        // reward/effect for the same player and quest, regardless of entry surface.
        if (isSharedExhibit) {
            await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`commons_exhibit:${questId}:${playerId}`}))`
        }
        // CHECK IF ALREADY COMPLETED (for reward bypass)
        const existingCompletion = await tx.playerQuest.findUnique({
            where: {
                playerId_questId: { playerId, questId }
            }
        })

        const isRepeat = existingCompletion?.status === 'completed'
        const isOnboarding = quest.type === 'onboarding'
        if (isSharedExhibit && isRepeat) {
            // Preserve the original receipt; do not repeat player or creator rewards,
            // completion effects, or downstream hooks.
            return { success: true, reward: 0, isFirstCompleter: false, bonusApplied: false, threadType: null, duplicate: true }
        }

        if (isSharedExhibit) {
            if (!existingCompletion || !['assigned', 'active'].includes(existingCompletion.status)) {
                throw new CommonsProofError('This exhibit is not assigned to your account.')
            }
            const barId = await requireSeedKeeperProof(tx, playerId, existingCompletion.assignedAt, inputs?.barId)
            // Store only the native proof reference, not client-authored text or charge.
            inputs = { barId }
        }

        const playerQuest = await tx.playerQuest.upsert({
            where: {
                playerId_questId: {
                    playerId,
                    questId
                }
            },
            update: {
                status: 'completed',
                inputs: JSON.stringify(inputs),
                completedAt: new Date(),
            },
            create: {
                playerId,
                questId,
                status: 'completed',
                inputs: JSON.stringify(inputs),
                completedAt: new Date(),
                assignedAt: new Date()
            }
        })

        // GRANT VIBEULONS with bonus (BYPASS IF REPEAT ONBOARDING)
        const baseReward = isSharedExhibit ? quest.reward : (quest.reward || 1)
        let finalReward = Math.floor(baseReward * bonusMultiplier)

        if (isOnboarding && isRepeat) {
            finalReward = 0
            console.log(`[QuestEngine] Bypass rewards for repeated onboarding quest ${questId} for player ${playerId}`)
        }

        if (isStoryClockQuest) {
            finalReward = isFirstCompleter ? 2 : 1
        }

        if (isPersonalIChingQuest) {
            finalReward = 1
        }

        // REPEATABLE FEEDBACK QUEST LOGIC
        if (questId === 'system-feedback') {
            const feedbackCount = await tx.vibulonEvent.count({
                where: {
                    playerId,
                    questId: 'system-feedback',
                    source: 'quest'
                }
            })
            if (feedbackCount >= 5) {
                finalReward = 0
                console.log(`[QuestEngine] Feedback cap reached for ${playerId}. Reward set to 0.`)
            }
        }

        await tx.vibulonEvent.create({
            data: {
                playerId,
                source: 'quest',
                amount: finalReward,
                notes: `Quest Completed: ${quest.title}${bonusMultiplier > 1 ? ' (+50% period bonus!)' : ''}${isFirstCompleter ? ' (FIRST!)' : ''}`,
                archetypeMove: 'IGNITE',
                questId: questId,
            }
        })

        // Bounty: pay from escrow (transfer); otherwise mint new tokens
        const isBountyInTx = quest.questSource === 'bounty' || (quest.stakedPool ?? 0) > 0
        if (isBountyInTx && finalReward > 0) {
            const stakes = await tx.bountyStake.findMany({
                where: { barId: questId },
                take: finalReward,
            })
            await markCoins(tx, stakes.map((s) => s.vibulonId), 'given', { playerId: quest.creatorId ?? playerId, place: 'quest-bounty', barId: questId, toId: playerId })
            for (const stake of stakes) {
                await tx.vibulon.update({
                    where: { id: stake.vibulonId },
                    data: { ownerId: playerId },
                })
                await tx.bountyStake.delete({ where: { id: stake.id } })
            }
            await tx.customBar.update({
                where: { id: questId },
                data: { stakedPool: { decrement: finalReward } },
            })
        } else if (finalReward > 0) {
            const creatorId =
                quest.creatorId && !quest.isSystem ? quest.creatorId : null
            const tokenData: Array<{ ownerId: string; creatorId: string | null; originSource: string; originId: string; originTitle: string }> = []
            for (let i = 0; i < finalReward; i++) {
                tokenData.push({
                    ownerId: playerId,
                    creatorId,
                    originSource: 'quest',
                    originId: questId,
                    originTitle: quest.title
                })
            }
            const questCoins = withCoinIds(tokenData)
            await tx.vibulon.createMany({ data: questCoins })
            await markCoins(tx, questCoins, 'minted', { playerId, place: 'quest', barId: questId })
        }

        // BAR CREATOR MINT: Public BARs appended to this quest (parentId = questId) get 1 vibeulon per creator
        const appendedBars = await tx.customBar.findMany({
            where: {
                parentId: questId,
                visibility: 'public',
                creatorId: { not: playerId },
            },
            select: { id: true, creatorId: true, title: true },
        })
        for (const bar of appendedBars) {
            await tx.vibulonEvent.create({
                data: {
                    playerId: bar.creatorId,
                    source: 'bar_creator_quest_completion',
                    amount: 1,
                    notes: `BAR creator: ${bar.title} used in quest: ${quest.title}`,
                    archetypeMove: 'IGNITE',
                    questId: questId,
                },
            })
            const [creatorCoin] = withCoinIds([{
                ownerId: bar.creatorId,
                creatorId: bar.creatorId,
                originSource: 'bar_creator_quest_completion',
                originId: questId,
                originTitle: quest.title,
            }])
            await tx.vibulon.create({ data: creatorCoin })
            await markCoins(tx, [creatorCoin], 'minted', { playerId: bar.creatorId, place: 'quest', barId: bar.id })
        }

        // PROCESS COMPLETION EFFECTS (e.g. setNation, setPlaybook from onboarding quests)
        await processCompletionEffects(tx, playerId, quest, inputs)

        // Daemons: unlock stage talisman when completing campaign quest on gameboard
        if (
          context?.source === 'gameboard' &&
          context?.instanceId &&
          context?.kotterStage != null
        ) {
          const existing = await tx.blessedObjectEarned.findFirst({
            where: {
              playerId,
              source: 'stage_talisman',
              instanceId: context.instanceId,
              kotterStage: context.kotterStage,
            },
          })
          if (!existing) {
            await tx.blessedObjectEarned.create({
              data: {
                playerId,
                source: 'stage_talisman',
                instanceId: context.instanceId,
                kotterStage: context.kotterStage,
                questId,
              },
            })
          }
        }

        // MOVES LIBRARY: unlock move if quest grants one (idempotent)
        if (quest.grantsMoveId) {
            const moveExists = await tx.nationMove.findUnique({
                where: { id: quest.grantsMoveId },
                select: { id: true },
            })
            if (moveExists) {
                await tx.playerNationMoveUnlock.upsert({
                    where: { playerId_moveId: { playerId, moveId: quest.grantsMoveId } },
                    create: { playerId, moveId: quest.grantsMoveId },
                    update: {},
                })
            }
        }

        // K-Space Librarian: DocQuest completion → DocEvidenceLink
        if (quest.type === 'doc' && quest.docQuestMetadata) {
            try {
                const meta = JSON.parse(quest.docQuestMetadata) as { targetDocNodeId?: string }
                const docNodeId = meta.targetDocNodeId
                const evidenceKind = (inputs?.evidenceKind as string) || 'observation'
                const validKinds = ['observation', 'instruction', 'canon_statement']
                const kind = validKinds.includes(evidenceKind) ? evidenceKind : 'observation'
                if (docNodeId) {
                    await tx.docEvidenceLink.create({
                        data: {
                            docNodeId,
                            questId: questId,
                            playerQuestId: playerQuest.id,
                            kind,
                            weight: 1.0,
                            confidence: 0.8
                        }
                    })
                }
            } catch (e) {
                console.warn('[QuestEngine] DocQuest DocEvidenceLink creation failed:', e)
            }
        }

        // Handle Pack/Thread progression - PASSING TX for atomicity
        if (context?.packId) {
            const { completePackQuestForPlayer } = await import('@/actions/quest-pack')
            await (completePackQuestForPlayer as any)(playerId, context.packId, questId, tx)
        }

        let threadType: string | null = null
        if (context?.threadId) {
            const { advanceThreadForPlayer } = await import('@/actions/quest-thread')
            const advanceResult = await advanceThreadForPlayer(playerId, context.threadId, questId, tx) as any
            if ('threadType' in advanceResult) {
                threadType = advanceResult.threadType
            }
        }

        // Repeatable feedback quest: drop assignment if present (Share Your Signal persists after tx — see below).
        // Use deleteMany: dashboard adds system-feedback to the visible list without always inserting PlayerQuest;
        // delete() would throw P2025 and fail completion on mobile/prod for those players.
        if (questId === 'system-feedback') {
            await tx.playerQuest.deleteMany({
                where: { playerId, questId: 'system-feedback' },
            })
        }

        return {
            success: true,
            reward: finalReward,
            isFirstCompleter,
            bonusApplied: bonusMultiplier > 1,
            threadType,
            duplicate: false
        }
    }, {
        timeout: 10000, // Increase timeout to 10s for intensive operations
        ...(isSharedExhibit ? { isolationLevel: 'ReadCommitted' as const } : {})
    })

    if (result.duplicate || isSharedExhibit) return result

    // Share Your Signal → durable BacklogItem (+ best-effort JSONL for local triage)
    if (result && !('error' in result) && questId === 'system-feedback') {
        try {
            const p = await db.player.findUnique({
                where: { id: playerId },
                select: { name: true },
            })
            const sentiment = (inputs as Record<string, unknown>)?.sentiment ?? 'N/A'
            const clarity = (inputs as Record<string, unknown>)?.clarity ?? 'N/A'
            const transmission = (inputs as Record<string, unknown>)?.feedback ?? ''
            const rawImage = (inputs as Record<string, unknown>)?.signalImageUrl
            const signalImageUrl =
                typeof rawImage === 'string' && rawImage.trim().length > 0 ? rawImage.trim() : ''
            const feedbackText = [
                `Resonance: ${sentiment} | Clarity: ${clarity}`,
                transmission ? `\n\nTransmission: ${transmission}` : '',
                signalImageUrl ? `\n\nScreenshot: ${signalImageUrl}` : '',
            ]
                .join('')
                .trim() || 'No text provided'
            const persist = await persistPlayerFeedbackToBacklog({
                source: 'share_your_signal',
                playerId,
                playerName: p?.name,
                questId: 'system-feedback',
                passageName: 'Share Your Signal',
                feedback: feedbackText,
                context: {
                    sentiment,
                    clarity,
                    transmission: typeof transmission === 'string' ? transmission : JSON.stringify(transmission),
                    ...(signalImageUrl ? { signalImageUrl } : {}),
                },
            })
            if ('error' in persist) {
                console.error('[QuestEngine] Share Your Signal backlog persist failed:', persist.error)
            }
        } catch (err) {
            console.error('[QuestEngine] Failed to persist Share Your Signal to backlog:', err)
        }
    }

    // Tetris: on key completion, cascade unblock root + siblings
    if (result && !('error' in result) && quest.isKeyUnblocker) {
        const rootId = quest.rootId || quest.id
        await db.customBar.updateMany({
            where: {
                OR: [{ id: rootId }, { rootId }],
                status: 'blocked',
            },
            data: { status: 'active' },
        })
    }

    // 321 metabolizability: update questCompletedAt when quest was created from 321
    if (result && !('error' in result)) {
        await db.shadow321Session.updateMany({
            where: { linkedQuestId: questId },
            data: { questCompletedAt: new Date() },
        })
    }

    // IE-14: append daemon evolution when an active summon exists (non-blocking)
    if (result && !('error' in result)) {
        try {
            const summonerDaemonId = await queryActiveSummonedDaemonId(playerId)
            if (summonerDaemonId) {
                const d = await db.daemon.findUnique({
                    where: { id: summonerDaemonId },
                    select: { channel: true, altitude: true },
                })
                if (d) {
                    await appendDaemonEvolutionLog(summonerDaemonId, {
                        event: 'quest_completed',
                        channelBefore: d.channel,
                        channelAfter: d.channel,
                        altitudeBefore: d.altitude,
                        altitudeAfter: d.altitude,
                        questId,
                    })
                }
            }
        } catch (e) {
            console.warn('[QuestEngine] daemon evolution log skipped', e)
        }
    }

    // Unlock hook: when player completes campaign quest (admin capacity signal)
    if (result && !('error' in result) && quest.campaignRef) {
        try {
            const { onPlayerQuestCompletion } = await import('@/actions/quest-completion')
            await onPlayerQuestCompletion(questId, playerId, quest.campaignRef)
        } catch (e) {
            console.warn('[QuestEngine] onPlayerQuestCompletion failed (non-blocking):', e)
        }
    }

    // LEGACY CHECK: Moved OUTSIDE transaction to avoid bloat
    try {
        const obStatus = await getOnboardingStatus(playerId)
        if (!('error' in obStatus) && !obStatus.hasCompletedFirstQuest) {
            await completeOnboardingStep('firstQuest', playerId, { skipRevalidate: true })
        }
    } catch (e) {
        console.warn(`[QuestEngine] Non-critical onboarding update failed:`, e)
    }

    // Auto-assign any gated threads that the player now qualifies for
    // (e.g. if they just set their nation/archetype via completion effects)
    await assignGatedThreads(playerId)

    if (!options?.skipRevalidate) {
        revalidatePath('/')
        revalidatePath('/creator-scene-deck')
    }

    // Golden Path: Visible Impact — add campaignImpact and nextQuestId to success response
    if (result && !('error' in result)) {
        let campaignImpact = 'Progress recorded.'
        if (quest.campaignRef) {
            const inst = await db.instance.findFirst({
                where: { OR: [{ campaignRef: quest.campaignRef }, { slug: quest.campaignRef }] },
                select: { name: true },
            })
            const campaignName = inst?.name ?? quest.campaignRef
            const impactPhrase = quest.campaignGoal?.trim() || 'Progress recorded.'
            campaignImpact = `Your action contributed to ${campaignName}. ${impactPhrase}`
        }

        let nextQuestId: string | null = null
        let nextQuestTitle: string | null = null
        if (context?.threadId) {
            const progress = await db.threadProgress.findUnique({
                where: { threadId_playerId: { threadId: context.threadId, playerId } },
                select: { currentPosition: true },
            })
            if (progress?.currentPosition) {
                const tq = await db.threadQuest.findFirst({
                    where: { threadId: context.threadId, position: progress.currentPosition },
                    include: { quest: { select: { id: true, title: true } } },
                })
                if (tq?.quest) {
                    nextQuestId = tq.quest.id
                    nextQuestTitle = tq.quest.title
                }
            }
        }

        if (!nextQuestId) {
            const { getCascadeQuestAfterComplete } = await import('@/actions/next-action-bridge')
            const cascade = await getCascadeQuestAfterComplete(playerId, questId)
            if (cascade) {
                nextQuestId = cascade.questId
                nextQuestTitle = cascade.questTitle
            }
        }

        return {
            ...result,
            campaignImpact,
            nextQuestId: nextQuestId ?? undefined,
            nextQuestTitle: nextQuestTitle ?? undefined,
        }
    }

    return result
}

function parseStoryQuestMeta(raw: string | null) {
    if (!raw) return { questSource: null as string | null }
    try {
        const parsed = JSON.parse(raw)
        return {
            questSource: typeof parsed.questSource === 'string' ? parsed.questSource : null
        }
    } catch {
        return { questSource: null as string | null }
    }
}

// ============================================================
// COMPLETION EFFECTS ENGINE
// ============================================================

interface CompletionEffect {
    type:
        | 'setNation'
        | 'setPlaybook'
        | 'markOnboardingComplete'
        | 'grantVibeulons'
        | 'setPlayerName'
        | 'deriveAvatarFromExisting'
        | 'strengthenResidency'
        | 'forgeInvitationBar'
        | 'advanceCampaignWatering'
        | 'mergeGridPolarities'
        | 'commitDerivedSceneAtlasAxes'
    value?: string   // nationId, playbookId, targetId, face, etc.
    amount?: number  // for grantVibeulons
    fromInput?: string // key in quest inputs to read the value from
    targetType?: 'nation' | 'school' // for forgeInvitationBar
    face?: string    // for advanceCampaignWatering: shaman | regent | challenger | architect | diplomat | sage
    campaignBarId?: string // for advanceCampaignWatering: optional specific bar
    /** Scene Atlas: explicit axis poles (mergeGridPolarities) */
    pair1?: { negativeLabel: string; positiveLabel: string }
    pair2?: { negativeLabel: string; positiveLabel: string }
    /** Stored in storyProgress.gridPolarities.source — use `oriented` for commitDerivedSceneAtlasAxes */
    gridPolaritiesSource?: string
    adventureSlug?: string
}

/**
 * Parse and execute structured completion effects from a quest's completionEffects JSON.
 * Effects can set player nation/playbook, mark onboarding complete, or grant bonus vibeulons.
 *
 * The `completionEffects` JSON can contain:
 * - `effects`: an array of CompletionEffect objects
 * - Legacy fields like `questSource` are ignored (handled by parseStoryQuestMeta)
 *
 * Example completionEffects JSON:
 * {
 *   "questSource": "onboarding",
 *   "effects": [
 *     { "type": "setNation", "fromInput": "nationId" },
 *     { "type": "markOnboardingComplete" }
 *   ]
 * }
 *
 * Scene Atlas (`storyProgress.gridPolarities`):
 * - `commitDerivedSceneAtlasAxes` — after nation+playbook are set, writes **derived** pair1/pair2 and marks source `oriented` (frozen at onboarding).
 * - `mergeGridPolarities` — set explicit poles from `fromInput` (object or JSON string with pair1/pair2) or inline `pair1`/`pair2` on the effect; optional `gridPolaritiesSource` (default `adventure`).
 */
/** Forge an invitation BAR inside a transaction. Used by strengthenResidency and forgeInvitationBar effects. */
async function _forgeInvitationBarInTx(
    tx: Parameters<Parameters<typeof db.$transaction>[0]>[0],
    playerId: string,
    questId: string,
    targetType: 'nation' | 'school' = 'nation',
    targetId?: string
) {
    const player = await tx.player.findUnique({
        where: { id: playerId },
        select: { nationId: true },
    })
    const resolvedTargetId = targetId || player?.nationId || ''
    if (!resolvedTargetId) return

    const token = `invite_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`
    const invite = await tx.invite.create({
        data: {
            token,
            status: 'active',
            forgerId: playerId,
            invitationTargetType: targetType,
            invitationTargetId: resolvedTargetId,
        },
    })
    const bar = await tx.customBar.create({
        data: {
            creatorId: playerId,
            title: 'You are invited',
            description: 'A fellow player has invited you into the game. Accept to begin your journey.',
            type: 'bar',
            reward: 0,
            visibility: 'private',
            status: 'active',
            inviteId: invite.id,
            sourceBarId: questId,
            inputs: '[]',
            rootId: 'temp',
        },
    })
    await tx.customBar.update({ where: { id: bar.id }, data: { rootId: bar.id } })
}

async function processCompletionEffects(
    tx: Parameters<Parameters<typeof db.$transaction>[0]>[0],
    playerId: string,
    quest: { id: string; completionEffects: string | null; title: string; creatorId?: string | null; isSystem?: boolean },
    inputs: Record<string, any>
) {
    if (!quest.completionEffects) return

    let parsed: { effects?: CompletionEffect[]; barTypeOnCompletion?: 'insight' | 'vibe' }
    try {
        parsed = JSON.parse(quest.completionEffects)
    } catch {
        return // Not valid JSON or legacy format — skip silently
    }

    // Handle barTypeOnCompletion: spawn BAR for completer when quest completes
    const barType = parsed.barTypeOnCompletion
    if (barType === 'insight' || barType === 'vibe') {
        const reflection = typeof inputs.reflection === 'string' ? inputs.reflection : JSON.stringify(inputs)
        const bar = await tx.customBar.create({
            data: {
                creatorId: playerId,
                title: `${barType === 'insight' ? 'Insight' : 'Vibe'} from: ${quest.title}`,
                description: reflection?.slice(0, 2000) || `${quest.title} completed.`,
                type: barType,
                reward: 0,
                visibility: 'private',
                status: 'active',
                inputs: '[]',
                rootId: 'temp',
            }
        })
        await tx.customBar.update({
            where: { id: bar.id },
            data: { rootId: bar.id }
        })
    }

    const effects = parsed.effects
    if (!Array.isArray(effects) || effects.length === 0) return

    for (const effect of effects) {
        try {
            switch (effect.type) {
                case 'setNation': {
                    const nationId = effect.fromInput
                        ? inputs[effect.fromInput]
                        : effect.value
                    if (nationId) {
                        await tx.player.update({
                            where: { id: playerId },
                            data: { nationId }
                        })
                        console.log(`[CompletionEffects] Set nation=${nationId} for player ${playerId}`)
                    }
                    break
                }
                case 'setPlaybook': {
                    const archetypeId = effect.fromInput
                        ? inputs[effect.fromInput]
                        : effect.value
                    if (archetypeId) {
                        await tx.player.update({
                            where: { id: playerId },
                            data: { archetypeId }
                        })
                        console.log(`[CompletionEffects] Set archetype=${archetypeId} for player ${playerId}`)
                    }
                    break
                }
                case 'markOnboardingComplete': {
                    await tx.player.update({
                        where: { id: playerId },
                        data: {
                            onboardingComplete: true,
                            onboardingCompletedAt: new Date()
                        }
                    })
                    console.log(`[CompletionEffects] Marked onboarding complete for player ${playerId}`)
                    break
                }
                case 'setPlayerName': {
                    const name = effect.fromInput
                        ? inputs[effect.fromInput]
                        : effect.value
                    if (name) {
                        await tx.player.update({
                            where: { id: playerId },
                            data: { name }
                        })
                        console.log(`[CompletionEffects] Set name=${name} for player ${playerId}`)
                    }
                    break
                }
                case 'grantVibeulons': {
                    const amount = effect.amount || 0
                    if (amount > 0) {
                        await tx.vibulonEvent.create({
                            data: {
                                playerId,
                                source: 'completion_effect',
                                amount,
                                notes: `Bonus from quest: ${quest.title}`,
                                archetypeMove: 'IGNITE',
                                questId: quest.id,
                            }
                        })
                        const creatorId =
                            quest.creatorId && !quest.isSystem ? quest.creatorId : null
                        const bonusTokens = withCoinIds(Array.from({ length: amount }, () => ({
                            ownerId: playerId,
                            creatorId,
                            originSource: 'completion_effect',
                            originId: quest.id,
                            originTitle: quest.title
                        })))
                        await tx.vibulon.createMany({ data: bonusTokens })
                        await markCoins(tx, bonusTokens, 'minted', { playerId, place: 'quest', barId: quest.id })
                        console.log(`[CompletionEffects] Granted ${amount} bonus vibeulons to player ${playerId}`)
                    }
                    break
                }
                case 'deriveAvatarFromExisting': {
                    const player = await tx.player.findUnique({
                        where: { id: playerId },
                        select: { nationId: true, archetypeId: true, campaignDomainPreference: true, pronouns: true }
                    })
                    if (!player?.nationId || !player?.archetypeId) break
                    const [nation, playbook] = await Promise.all([
                        tx.nation.findUnique({ where: { id: player.nationId }, select: { name: true } }),
                        tx.archetype.findUnique({ where: { id: player.archetypeId }, select: { name: true } })
                    ])
                    const avatarConfig = deriveAvatarConfig(
                        player.nationId,
                        player.archetypeId,
                        player.campaignDomainPreference,
                        { nationName: nation?.name, archetypeName: playbook?.name, pronouns: player.pronouns }
                    )
                    if (avatarConfig) {
                        await tx.player.update({
                            where: { id: playerId },
                            data: { avatarConfig }
                        })
                        console.log(`[CompletionEffects] Derived avatarConfig for player ${playerId}`)
                        // Enqueue sprite generation — fire-and-forget (Shaman threshold gate)
                        void enqueueSpriteGeneration(playerId, avatarConfig).catch(err =>
                            console.warn('[CompletionEffects] Sprite enqueue failed (non-blocking):', err)
                        )
                    }
                    break
                }
                case 'strengthenResidency': {
                    const completionType = effect.fromInput ? inputs[effect.fromInput] : null
                    if (!completionType || typeof completionType !== 'string') break
                    const type = completionType.toLowerCase()
                    // Log visible system effects (donation_received, invite_sent, feedback_submitted, campaign_shared)
                    if (type === 'donate') {
                        // Vibeulon already minted by Twine completion. Optionally increment Instance funding.
                        const instance = await tx.instance.findFirst({ where: { isEventMode: true }, select: { id: true, currentAmountCents: true } })
                        if (instance) {
                            await tx.instance.update({
                                where: { id: instance.id },
                                data: { currentAmountCents: { increment: 100 } } // +$1.00 symbolic
                            })
                            console.log(`[CompletionEffects] Strengthen donate: incremented instance funding for player ${playerId}`)
                        }
                    } else if (type === 'invite') {
                        // Auto-forge invitation BAR linked to this quest
                        await _forgeInvitationBarInTx(tx, playerId, quest.id)
                        console.log(`[CompletionEffects] Strengthen invite: forged invitation BAR for player ${playerId}`)
                    } else if (type === 'feedback' || type === 'share') {
                        console.log(`[CompletionEffects] Strengthen ${type}: player ${playerId} completed via ${type}`)
                    }
                    break
                }
                case 'forgeInvitationBar': {
                    const targetType = effect.targetType || 'nation'
                    const targetId = effect.fromInput
                        ? inputs[effect.fromInput]
                        : effect.value
                    await _forgeInvitationBarInTx(tx, playerId, quest.id, targetType, targetId)
                    console.log(`[CompletionEffects] forgeInvitationBar: forged for player ${playerId}`)
                    break
                }
                case 'advanceCampaignWatering': {
                    const { advanceCampaignWatering } = await import('@/actions/campaign-bar')
                    const face = effect.face || (effect.fromInput === 'face' ? inputs.face : effect.value)
                    const campaignBarId = effect.campaignBarId || inputs.campaignBarId
                    const response = effect.fromInput && effect.fromInput !== 'face' ? inputs[effect.fromInput] : undefined
                    if (face && /^(shaman|regent|challenger|architect|diplomat|sage)$/.test(face)) {
                        await advanceCampaignWatering(tx, playerId, face as import('@/actions/campaign-bar').WateringFace, campaignBarId, response)
                        console.log(`[CompletionEffects] advanceCampaignWatering: ${face} for player ${playerId}`)
                    }
                    break
                }
                case 'mergeGridPolarities': {
                    let pair1: { negativeLabel: string; positiveLabel: string } | undefined
                    let pair2: { negativeLabel: string; positiveLabel: string } | undefined
                    if (effect.fromInput) {
                        const raw = inputs[effect.fromInput]
                        let obj: Record<string, unknown> | null = null
                        if (raw != null && typeof raw === 'object' && !Array.isArray(raw)) {
                            obj = raw as Record<string, unknown>
                        } else if (typeof raw === 'string' && raw.trim()) {
                            try {
                                const p = JSON.parse(raw) as unknown
                                if (p && typeof p === 'object' && !Array.isArray(p)) obj = p as Record<string, unknown>
                            } catch {
                                obj = null
                            }
                        }
                        if (obj) {
                            const p1 = obj.pair1 as Record<string, unknown> | undefined
                            const p2 = obj.pair2 as Record<string, unknown> | undefined
                            if (p1 && p2) {
                                pair1 = {
                                    negativeLabel: String(p1.negativeLabel ?? '').trim(),
                                    positiveLabel: String(p1.positiveLabel ?? '').trim(),
                                }
                                pair2 = {
                                    negativeLabel: String(p2.negativeLabel ?? '').trim(),
                                    positiveLabel: String(p2.positiveLabel ?? '').trim(),
                                }
                            }
                        }
                    } else if (effect.pair1 && effect.pair2) {
                        pair1 = {
                            negativeLabel: String(effect.pair1.negativeLabel).trim(),
                            positiveLabel: String(effect.pair1.positiveLabel).trim(),
                        }
                        pair2 = {
                            negativeLabel: String(effect.pair2.negativeLabel).trim(),
                            positiveLabel: String(effect.pair2.positiveLabel).trim(),
                        }
                    }
                    if (
                        !pair1 ||
                        !pair2 ||
                        !pair1.negativeLabel ||
                        !pair1.positiveLabel ||
                        !pair2.negativeLabel ||
                        !pair2.positiveLabel
                    ) {
                        console.warn('[CompletionEffects] mergeGridPolarities: invalid or missing pair1/pair2')
                        break
                    }
                    const row = await tx.player.findUnique({
                        where: { id: playerId },
                        select: { storyProgress: true },
                    })
                    const merged = mergeStoryProgressGridPolarities(row?.storyProgress, {
                        pair1,
                        pair2,
                        source: effect.gridPolaritiesSource ?? 'adventure',
                        adventureSlug: effect.adventureSlug ?? quest.id,
                    })
                    await tx.player.update({
                        where: { id: playerId },
                        data: { storyProgress: merged },
                    })
                    console.log(`[CompletionEffects] mergeGridPolarities for player ${playerId}`)
                    break
                }
                case 'commitDerivedSceneAtlasAxes': {
                    const row = await tx.player.findUnique({
                        where: { id: playerId },
                        select: {
                            storyProgress: true,
                            nation: { select: { name: true, element: true } },
                            archetype: {
                                select: { name: true, description: true, primaryWaveStage: true },
                            },
                        },
                    })
                    if (!row?.nation || !row?.archetype) {
                        console.warn(
                            '[CompletionEffects] commitDerivedSceneAtlasAxes: missing nation or archetype'
                        )
                        break
                    }
                    const derived = derivePolaritiesFromNationArchetype(
                        { name: row.nation.name, element: row.nation.element },
                        {
                            name: row.archetype.name,
                            description: row.archetype.description,
                            primaryWaveStage: row.archetype.primaryWaveStage,
                        }
                    )
                    if (!derived) {
                        console.warn('[CompletionEffects] commitDerivedSceneAtlasAxes: derive returned null')
                        break
                    }
                    const merged = mergeStoryProgressGridPolarities(row.storyProgress, {
                        pair1: derived.pair1,
                        pair2: derived.pair2,
                        source: 'oriented',
                        adventureSlug: effect.adventureSlug ?? quest.id,
                    })
                    await tx.player.update({
                        where: { id: playerId },
                        data: { storyProgress: merged },
                    })
                    console.log(`[CompletionEffects] commitDerivedSceneAtlasAxes for player ${playerId}`)
                    break
                }
                default:
                    console.warn(`[CompletionEffects] Unknown effect type: ${(effect as any).type}`)
            }
        } catch (err) {
            console.error(`[CompletionEffects] Failed to process effect ${effect.type}:`, err)
            // Don't throw — process remaining effects
        }
    }
}

/**
 * Run completion effects for a quest (used when completing via Twine auto-complete).
 * Fetches the quest, parses completionEffects, and runs processCompletionEffects with db.
 */
export async function runCompletionEffectsForQuest(
    playerId: string,
    questId: string,
    inputs: Record<string, any>
) {
    const quest = await db.customBar.findUnique({
        where: { id: questId },
        select: { id: true, completionEffects: true, title: true, creatorId: true, isSystem: true, questSource: true }
    })
    if (!quest?.completionEffects || quest.questSource === 'commons_exhibit') return
    await processCompletionEffects(db as any, playerId, quest, inputs)
}

/**
 * Fire a trigger to auto-complete matching quests.
 */
export async function fireTrigger(trigger: string, options?: { skipRevalidate?: boolean }) {
    const player = await getCurrentPlayer()
    if (!player) return { error: 'Not logged in' }

    // 1. Find all active PlayerQuests for this player
    const activeAssignments = await db.playerQuest.findMany({
        where: {
            playerId: player.id,
            status: 'assigned'
        },
        include: {
            quest: true
        }
    })

    // 2. Also find quests in active Threads
    const activeThreads = await db.threadProgress.findMany({
        where: {
            playerId: player.id,
            completedAt: null
        },
        include: {
            thread: {
                include: {
                    quests: {
                        include: {
                            quest: true
                        }
                    }
                }
            }
        }
    })

    const candidates: { questId: string, threadId?: string }[] = []

    // Collect candidates from standalone assignments
    for (const assignment of activeAssignments) {
        const inputs = JSON.parse(assignment.quest.inputs || '[]') as any[]
        if (inputs.some(input => input.trigger === trigger)) {
            candidates.push({ questId: assignment.questId })
        }
    }

    // Collect candidates from threads (only the CURRENT quest in the thread)
    for (const progress of activeThreads) {
        const currentQuestEntry = progress.thread.quests.find(q => q.position === progress.currentPosition)
        if (currentQuestEntry) {
            const inputs = JSON.parse(currentQuestEntry.quest.inputs || '[]') as any[]
            if (inputs.some(input => input.trigger === trigger)) {
                candidates.push({
                    questId: currentQuestEntry.questId,
                    threadId: progress.threadId
                })
            }
        }
    }

    if (candidates.length === 0) return { success: false, message: 'No matching quests found for trigger' }

    // 3. Complete them
    console.log(`[QuestEngine] fireTrigger(${trigger}) found ${candidates.length} candidates for player ${player.id}`)
    const results = []
    for (const candidate of candidates) {
        console.log(`[QuestEngine] fireTrigger executing completion for quest ${candidate.questId} (thread: ${candidate.threadId || 'none'})`)
        const result = await completeQuest(candidate.questId, { autoTriggered: true, trigger }, { threadId: candidate.threadId, source: 'gameboard' }, options)
        console.log(`[QuestEngine] fireTrigger result for ${candidate.questId}:`, JSON.stringify(result))
        results.push(result)
    }

    return { success: true, results }
}

/**
 * Delete a BAR/Quest.
 * Admin: Any BAR.
 * Player: Own private BAR if not yet accepted as a quest or updated by another.
 */
export async function deleteBar(barId: string) {
    const player = await getCurrentPlayer()
    if (!player) return { error: 'Not logged in' }

    const bar = await db.customBar.findUnique({
        where: { id: barId },
        include: {
            assignments: { take: 1 },
            children: { take: 1 }
        }
    })

    if (!bar) return { error: 'BAR not found' }

    const isAdmin = player.roles.some(r => r.role.key === 'ADMIN')

    if (!isAdmin) {
        if (bar.creatorId !== player.id) return { error: 'Unauthorized' }
        if (bar.assignments.length > 0) return { error: 'Cannot delete a BAR that has been accepted as a quest' }
        if (bar.children.length > 0) return { error: 'Cannot delete a BAR that has been updated or forked' }
    }

    await db.customBar.delete({
        where: { id: barId }
    })

    revalidatePath('/')
    revalidatePath('/bars/available')
    return { success: true }
}

/**
 * Fetch the current player's archetype (playbook) data for handbook display.
 */
export async function getArchetypeHandbookData() {
    const player = await getCurrentPlayer()
    if (!player || !player.archetype) {
        return { error: 'No archetype found' }
    }

    return {
        success: true,
        archetype: player.archetype
    }
}
