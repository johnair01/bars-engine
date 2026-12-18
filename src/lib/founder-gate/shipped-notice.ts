/**
 * H-ship-notice (Q10, ruled A10 on 2026-11-18: a slip in the book carries the way back to the bed). When the giver comes
 * back to their farm, the crop that carries the game master's shipped mark says so in one plain line. Pure: it reads the
 * marks already on the farm (markShipped / Plant.marks, also kept on a picked Harvest), keeps nothing, and sends nothing
 * (no email, no push).
 */
import type { Farm, Mark } from '@/lib/between/farm'

export const SHIPPED_LINE = 'Your book shipped.'

const hasShipped = (marks?: Mark[]) => Array.isArray(marks) && marks.some(m => m.kind === 'shipped')

/** The one line, or null when no crop on this farm carries a shipped mark. */
export function shippedNotice(farm: Pick<Farm, 'slots' | 'harvests'> | null | undefined): string | null {
  if (!farm) return null
  const planted = Object.values(farm.slots ?? {}).some(s => s?.plant && hasShipped(s.plant.marks))
  const picked = (farm.harvests ?? []).some(h => hasShipped(h.marks))
  return planted || picked ? SHIPPED_LINE : null
}
