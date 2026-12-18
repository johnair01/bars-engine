/** UI projection only. The server is the source of completion. */
export type SharedExhibit = {
  questId: string
  title: string
  status: string
  assignedAt: string
  completedAt: string | null
  completionKind: 'seed-keeper' | null
}
export function seedKeeperAssignment(exhibits: SharedExhibit[]) {
  const rows = exhibits.filter(e => e.completionKind === 'seed-keeper')
  // Never pick an arbitrary quest if provisioning is ambiguous.
  return rows.length === 1 ? rows[0] : null
}
export function eligiblePlant(exhibit: SharedExhibit | null, bar: { kind: string; stage: number; plantedAt?: string }) {
  return !!exhibit && ['assigned', 'active'].includes(exhibit.status) &&
    bar.kind === 'stuck' && bar.stage >= 1 &&
    Date.parse(bar.plantedAt ?? '') >= Date.parse(exhibit.assignedAt)
}

// Local quest key from the current shared Commons composition, not a database
// id. The journal may remember dialogue, but only server completion seals it.
export const SEED_KEEPER_LOCAL_QUEST = 'steven-commons'
export function seedKeeperStep(localStep: number, of: number, exhibit: SharedExhibit | null) {
  if (of < 1 || !exhibit) return localStep
  return exhibit.status === 'completed' ? of : Math.max(0, Math.min(localStep, of - 1))
}
