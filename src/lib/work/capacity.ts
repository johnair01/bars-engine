export type Availability = 'available' | 'draining' | 'exhausted' | 'offline' | 'unknown'
export type CapacityEvidence = { availability: Availability; source: 'manual' | 'provider' | 'worker'; expiresAt: string }
export function capacityOf(lit: boolean, raw: string | null, now: Date): Availability {
  if (!lit) return 'exhausted'
  try {
    const e = JSON.parse(raw ?? 'null') as CapacityEvidence | null
    if (!e || !['manual','provider','worker'].includes(e.source) ||
        !['available','draining','exhausted','offline'].includes(e.availability) ||
        !(Date.parse(e.expiresAt) > now.getTime())) return 'unknown'
    return e.availability
  } catch { return 'unknown' }
}
