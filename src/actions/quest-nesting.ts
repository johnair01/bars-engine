'use server'

import { db } from '@/lib/db'
import { getCurrentPlayer } from '@/lib/auth'
import { revalidatePath } from 'next/cache'
import { FREE_NESTED_EFFECTS, quoteNesting } from '@/lib/quest-grammar/nesting-quote'

/**
 * Creates a new sub-quest nested under a parent quest. Free when it makes one of the five basic moves, and then it pays
 * nothing by itself. Any other sub-quest has no agreed price, so it is refused with nothing spent (nesting-quote.ts).
 */
export async function createSubQuest(parentId: string, data: {
    title: string,
    description: string,
    inputLabel?: string,
    inputType?: string,
    /** Optional: wakeUp | cleanUp | growUp | showUp for unblock subquests */
    moveType?: string,
    /** Optional: friction encountered when attempting parent (charge from blockers) */
    frictionNote?: string,
    /** Optional: charge BAR this subquest was spawned from */
    sourceChargeBarId?: string,
    /** Optional: tetris key-unlock — completing this subquest unblocks root + siblings (Phase 3) */
    isKeyUnblocker?: boolean
}) {
    const player = await getCurrentPlayer()
    if (!player) return { error: 'Not logged in' }
    const quote = quoteNesting(data.moveType)
    if (!quote.known) return { error: quote.refusal }

    try {
        const result = await db.$transaction(async (tx) => {
            // 1. Check parent quest
            const parent = await tx.customBar.findUnique({
                where: { id: parentId },
                select: { id: true, rootId: true, title: true }
            })
            if (!parent) throw new Error('Parent quest not found')

            // 2. Create the child bar
            const frictionSuffix = data.frictionNote ? `\n\nFriction: ${data.frictionNote}` : ''
            const description = data.description + frictionSuffix

            const inputs = JSON.stringify([
                {
                    key: 'response',
                    label: data.inputLabel || 'Response',
                    type: data.inputType || 'text',
                    placeholder: ''
                }
            ])

            const rootId = parent.rootId || parent.id

            const subQuest = await tx.customBar.create({
                data: {
                    creatorId: player.id,
                    title: data.title,
                    description,
                    type: 'vibe',
                    reward: 0,
                    completionEffects: FREE_NESTED_EFFECTS,
                    inputs,
                    visibility: 'private', // Subquests are private by default
                    claimedById: player.id, // Assigned to self
                    parentId: parent.id,
                    rootId,
                    status: 'active',
                    moveType: data.moveType ?? undefined,
                    sourceBarId: data.sourceChargeBarId ?? undefined,
                    isKeyUnblocker: data.isKeyUnblocker ?? false,
                }
            })

            // Tetris: when isKeyUnblocker, set root + siblings to blocked; key stays active
            if (data.isKeyUnblocker) {
                const cluster = await tx.customBar.findMany({
                    where: {
                        OR: [{ id: rootId }, { rootId }],
                        id: { not: subQuest.id },
                    },
                    select: { id: true },
                })
                for (const q of cluster) {
                    await tx.customBar.update({
                        where: { id: q.id },
                        data: { status: 'blocked' },
                    })
                }
            }

            // 3. Assign to player's hand
            await tx.playerQuest.create({
                data: {
                    playerId: player.id,
                    questId: subQuest.id,
                    status: 'assigned'
                }
            })

            return subQuest
        })

        revalidatePath('/')
        return { success: true, questId: result.id }
    } catch (e: any) {
        console.error('Create sub-quest failed:', e)
        return { error: e?.message || 'Failed to create sub-quest' }
    }
}

/**
 * Appends an existing quest as a sub-quest of another. Free when that quest already makes one of the five basic moves;
 * otherwise its price is unknown and it is refused with nothing spent. Its own reward is left as it was.
 */
export async function appendExistingQuest(parentId: string, questId: string) {
    const player = await getCurrentPlayer()
    if (!player) return { error: 'Not logged in' }

    if (parentId === questId) return { error: 'Cannot nest a quest within itself' }

    try {
        const result = await db.$transaction(async (tx) => {
            // 1. Check parent and child
            const [parent, child] = await Promise.all([
                tx.customBar.findUnique({
                    where: { id: parentId },
                    select: { id: true, rootId: true, title: true }
                }),
                tx.customBar.findUnique({
                    where: { id: questId },
                    select: { id: true, parentId: true, title: true, claimedById: true, moveType: true }
                })
            ])

            if (!parent) throw new Error('Parent quest not found')
            if (!child) throw new Error('Quest to append not found')
            if (child.claimedById !== player.id) throw new Error('You do not own the quest you are trying to nest')
            if (child.parentId === parentId) throw new Error('Quest is already a sub-quest of this parent')
            const quote = quoteNesting(child.moveType)
            if (!quote.known) throw new Error(quote.refusal)

            // 2. Update child bar
            await tx.customBar.update({
                where: { id: questId },
                data: {
                    parentId: parent.id,
                    rootId: parent.rootId || parent.id
                }
            })

            return { success: true }
        })

        revalidatePath('/')
        return result
    } catch (e: any) {
        console.error('Append quest failed:', e)
        return { error: e?.message || 'Failed to append quest' }
    }
}

/**
 * Calculates the total rewards of a quest and all its recursive children.
 */
export async function getClusterBounty(questId: string) {
    try {
        const quest = await db.customBar.findUnique({
            where: { id: questId },
            select: { id: true, rootId: true }
        })

        if (!quest) return { bounty: 0 }

        // Fetch all quests sharing the same rootId (the whole tree)
        const rootId = quest.rootId || quest.id
        const cluster = await db.customBar.findMany({
            where: {
                OR: [
                    { id: rootId },
                    { rootId: rootId }
                ]
            },
            select: { reward: true }
        })

        const total = cluster.reduce((sum, q) => sum + (q.reward || 0), 0)
        return { success: true, bounty: total }
    } catch (e) {
        return { success: false, bounty: 0, error: 'Failed to calculate bounty' }
    }
}
