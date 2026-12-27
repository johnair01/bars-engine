'use server'

import { revalidatePath } from 'next/cache'
import { db } from '@/lib/db'
import { getCurrentPlayer } from '@/lib/auth'

/** Owner review. Admin only. Approving shows the booking link on the review page; it never emails or books. */
export async function reviewPodcastGuest(formData: FormData): Promise<void> {
  const player = await getCurrentPlayer()
  if (!player) return
  const admin = await db.playerRole.findFirst({
    where: { playerId: player.id, role: { key: 'admin' } },
    select: { id: true },
  })
  if (!admin) return

  const id = formData.get('id')
  const decision = formData.get('decision')
  if (typeof id !== 'string' || (decision !== 'approved' && decision !== 'declined' && decision !== 'new')) return

  await db.podcastGuestRequest.update({
    where: { id },
    data: { status: decision, reviewedAt: decision === 'new' ? null : new Date() },
  })
  revalidatePath('/admin/podcast-guests')
}
