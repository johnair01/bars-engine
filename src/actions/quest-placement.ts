'use server'

import { db } from '@/lib/db'
import { getCurrentPlayer } from '@/lib/auth'
import { revalidatePath } from 'next/cache'

/**
 * Add a personal quest to a thread.
 * Creates a ThreadQuest at the end of the thread's quest list.
 * Player must own the quest; thread must be active.
 */
export async function addQuestToThread(
    questId: string,
    threadId: string
): Promise<{ success: true } | { error: string }> {
    const player = await getCurrentPlayer()
    if (!player) return { error: 'Not logged in' }

    try {
        const [quest, thread] = await Promise.all([
            db.customBar.findUnique({
                where: { id: questId },
                select: { id: true, creatorId: true, claimedById: true },
            }),
            db.questThread.findUnique({
                where: { id: threadId },
                select: { id: true, status: true, quests: { select: { position: true }, orderBy: { position: 'desc' }, take: 1 } },
            }),
        ])

        if (!quest) return { error: 'Quest not found' }
        if (quest.creatorId !== player.id && quest.claimedById !== player.id) {
            return { error: 'You do not own this quest' }
        }
        if (!thread || thread.status !== 'active') return { error: 'Thread not found or inactive' }

        // Check not already in this thread
        const existing = await db.threadQuest.findUnique({
            where: { threadId_questId: { threadId, questId } },
        })
        if (existing) return { error: 'Quest is already in this thread' }

        const nextPosition = (thread.quests[0]?.position ?? 0) + 1

        await db.threadQuest.create({
            data: { threadId, questId, position: nextPosition },
        })

        revalidatePath('/vault')
        revalidatePath('/')
        return { success: true }
    } catch (e: any) {
        console.error('[addQuestToThread]', e)
        return { error: e?.message || 'Failed to add quest to thread' }
    }
}

export type PlacementOptions = {
    threads: Array<{ id: string; title: string; description: string | null }>
}

/**
 * Return the threads available for quest placement.
 * Threads: orientation + threads the player has progress on.
 */
export async function getPlacementOptionsForQuest(
    _questId: string
): Promise<PlacementOptions | { error: string }> {
    const player = await getCurrentPlayer()
    if (!player) return { error: 'Not logged in' }

    try {
        const threadRows = await db.questThread.findMany({
                where: {
                    status: 'active',
                    OR: [
                        { threadType: 'orientation' },
                        { progress: { some: { playerId: player.id } } },
                    ],
                },
                select: { id: true, title: true, description: true },
                orderBy: { title: 'asc' },
            })

        const threads = threadRows
            // exclude orientation-only "build character" thread
            .filter(t => t.id !== 'build-character-thread')

        return { threads }
    } catch (e: any) {
        console.error('[getPlacementOptionsForQuest]', e)
        return { error: e?.message || 'Failed to get placement options' }
    }
}
