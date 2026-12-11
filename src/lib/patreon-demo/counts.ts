import { db } from '@/lib/db'

/** Counts only: one row per day (UTC) and step, or per day and instance. No guest hash, name or player id leaves this file. */
export type FunnelDayCount = { day: string; step: string; count: number }
export type DonationDayCount = { day: string; instanceId: string; count: number; sumCents: number }

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/

/** `since` and `until` are optional UTC dates (YYYY-MM-DD); `until` is inclusive. Returns null when one is malformed. */
export function parseRange(sp: URLSearchParams): { since: Date | null; until: Date | null } | null {
  const out: { since: Date | null; until: Date | null } = { since: null, until: null }
  for (const k of ['since', 'until'] as const) {
    const v = sp.get(k)
    if (v === null || v === '') continue
    if (!DAY_RE.test(v)) return null
    const d = new Date(`${v}T00:00:00.000Z`)
    if (Number.isNaN(d.getTime())) return null
    out[k] = k === 'until' ? new Date(d.getTime() + 86_400_000) : d
  }
  return out
}

const day = (d: Date) => d.toISOString().slice(0, 10)

export async function funnelCounts(since: Date | null, until: Date | null): Promise<FunnelDayCount[]> {
  const rows = await db.patreonDemoEvent.findMany({
    where: { createdAt: { ...(since ? { gte: since } : {}), ...(until ? { lt: until } : {}) } },
    select: { step: true, createdAt: true },
  })
  const tally = new Map<string, FunnelDayCount>()
  for (const r of rows) {
    const key = `${day(r.createdAt)}|${r.step}`
    const hit = tally.get(key)
    if (hit) hit.count += 1
    else tally.set(key, { day: day(r.createdAt), step: r.step, count: 1 })
  }
  return [...tally.values()].sort((a, b) => a.day.localeCompare(b.day) || a.step.localeCompare(b.step))
}

export async function donationCounts(since: Date | null, until: Date | null): Promise<DonationDayCount[]> {
  const rows = await db.donation.findMany({
    where: { createdAt: { ...(since ? { gte: since } : {}), ...(until ? { lt: until } : {}) } },
    select: { instanceId: true, amountCents: true, createdAt: true },
  })
  const tally = new Map<string, DonationDayCount>()
  for (const r of rows) {
    const key = `${day(r.createdAt)}|${r.instanceId}`
    const hit = tally.get(key)
    if (hit) { hit.count += 1; hit.sumCents += r.amountCents }
    else tally.set(key, { day: day(r.createdAt), instanceId: r.instanceId, count: 1, sumCents: r.amountCents })
  }
  return [...tally.values()].sort((a, b) => a.day.localeCompare(b.day) || a.instanceId.localeCompare(b.instanceId))
}
