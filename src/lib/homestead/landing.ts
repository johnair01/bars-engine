/**
 * Server-side seam only. No HTTP request can supply a position, animation frame,
 * or receipt. Until the scene authority exists, no production adapter is installed.
 */
export type RequestKey = { actor: string; instance: string; bed: string; seed: string; milestone: string; revision: string }
type Point = readonly [number, number, number]
type Scene = {
  owner: string; instance: string; scene: string; revision: string
  bed: { id: string; owner: string; instance: string; state: 'tilled' | 'occupied' | 'bare'; stand: Point; landing: Point; tolerance: number }
  source: { id: string; owner: string; revision: string; milestone: string; available: boolean }
}
type Witness = RequestKey & {
  scene: string; event: 'seed-landed'; sourceRevision: string; stand: Point; contact: Point
  approachTick: number; landingTick: number; validThrough: number; consumed: boolean
}
export type LandingTransaction = {
  // Resolve both from locked, server-owned rows in the same serializable transaction.
  current(actor: string, instance: string, bed: string, seed: string): Promise<Scene | null>
  witnessed(actor: string, instance: string): Promise<Witness | null>
  tick(): number
  // Compare-and-swap the exact source custody, bed, milestone and unspent event.
  // Append history on the original BAR. Never mint or substitute a new seed.
  commit(scene: Scene, witness: Witness): Promise<boolean>
}
export type Authority = {
  // Registration binds the trusted scene revision. Never register a legacy numeric slot table.
  canonicalScene: string
  serializable<T>(run: (tx: LandingTransaction) => Promise<T>): Promise<T>
}
const named = (s: unknown) => typeof s === 'string' && !!s.trim()
function near(a: Point, b: Point, tolerance: number) {
  return Array.isArray(a) && Array.isArray(b) && a.length === 3 && b.length === 3 &&
    [...a, ...b].every(Number.isFinite) &&
    Math.hypot(a[0]-b[0], a[1]-b[1], a[2]-b[2]) <= tolerance
}

/** actor must come from the authenticated session. The other keys select a candidate only. */
export async function commitLanding(actor: string, intent: Omit<RequestKey, 'actor'>, authority?: Authority) {
  if (!authority || !named(authority.canonicalScene)) return false
  const { instance, bed, seed, milestone, revision } = intent
  if (![actor, instance, bed, seed, milestone, revision].every(named)) return false
  return authority.serializable(async tx => {
    const s = await tx.current(actor, instance, bed, seed)
    if (!s || s.scene !== authority.canonicalScene || s.owner !== actor || s.instance !== instance ||
        s.revision !== revision || s.bed.id !== bed || s.bed.owner !== actor || s.bed.instance !== instance ||
        s.bed.state !== 'tilled' || s.source.owner !== actor || s.source.id !== seed ||
        s.source.milestone !== milestone || !named(s.source.revision) || s.source.available !== true) return false
    const w = await tx.witnessed(actor, instance)
    const now = tx.tick()
    if (!w || w.event !== 'seed-landed' || w.consumed !== false || w.actor !== actor ||
        w.instance !== instance || w.scene !== s.scene || w.bed !== bed || w.seed !== seed ||
        w.milestone !== milestone || w.revision !== revision || w.sourceRevision !== s.source.revision ||
        ![w.approachTick, w.landingTick, now, w.validThrough].every(Number.isSafeInteger) ||
        w.approachTick < 0 || w.approachTick >= w.landingTick || w.landingTick > now || now > w.validThrough ||
        !Number.isFinite(s.bed.tolerance) || s.bed.tolerance < 0 ||
        !near(w.stand, s.bed.stand, s.bed.tolerance) || !near(w.contact, s.bed.landing, s.bed.tolerance)) return false
    // A partial CAS must abort the whole transaction, never return normally.
    if (!await tx.commit(s, w)) throw new Error('Homestead placement changed during commit')
    return true
  })
}
