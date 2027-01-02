/** Which campaign a quest belongs to, and the Kotter stage that campaign is in. */
import { db } from '@/lib/db'
import { resolveCampaignInstanceForRef } from '@/lib/campaign-instance-resolve'

/**
 * The instance and stage of the campaign this quest serves, or null when it serves none. The adventure that holds the
 * quest's thread names the campaign; a quest in no campaign adventure answers with its own campaignRef.
 */
export async function campaignStageOfQuest(quest: { id: string; campaignRef: string | null }) {
  const threadQuest = await db.threadQuest.findFirst({
    where: { questId: quest.id, thread: { adventure: { campaignRef: { not: null } } } },
    select: { thread: { select: { adventure: { select: { campaignRef: true } } } } },
  })
  const ref = threadQuest?.thread.adventure?.campaignRef?.trim() || quest.campaignRef?.trim()
  if (!ref) return null
  const instance = await resolveCampaignInstanceForRef(ref)
  return instance && { instanceId: instance.id, kotterStage: instance.kotterStage ?? 1 }
}
