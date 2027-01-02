/**
 * A player plants by walking. This is the same walk the Homestead page sends, one step at a time, for someone with no
 * browser open: a character or test player the admin account speaks for, or a player planting through their own connector.
 * They enter at the gate, walk to the bed, hoe it when it is bare, and plant. Every step, hoe swing and landing goes
 * through scene-authority.ts at its own pace, so nothing here can put a seed in a bed nobody walked to.
 */
import type { PrismaClient } from '@prisma/client'
import { initializeOwnerHomestead, readOwnedSavedSoil } from '@/lib/between/farm-store'
import { ordinarySourceRevision, readOrdinarySource } from '@/lib/cultivation/chat/native-bar'
import { playReadStored, playSayStored } from '@/lib/cultivation/chat/store'
import { bedPoint, beginScenePlacement, cancelScenePlacement, directionStep, enterScene, placementStance, readScenePlacement, STEP_MS, stepScene } from './scene-authority'
import { ENTRY, type MapPoint } from './scene-map'

type Dir = Parameters<typeof directionStep>[1]
type Act = 'till' | 'plant'
const DIRS: Dir[] = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW']
const BEDS = 154
const spot = (p: MapPoint) => Math.round(p.x * 2) + ':' + Math.round(p.z * 2)

/** A short walk to a place where one of these beds can be worked with both the hoe and the seed, straightest way first. */
export function walkTo(start: MapPoint, beds: number[]): { slot: number; path: Dir[] } | null {
  const points = beds.map(slot => ({ slot, at: bedPoint(slot)! }))
  const far = (p: MapPoint) => Math.min(...points.map(b => Math.hypot(b.at.x - p.x, b.at.z - p.z)))
  type Node = { p: MapPoint; steps: number; from: Node | null; dir: Dir | null }
  const open: Node[][] = [], seen = new Map([[spot(start), 0]])
  // Half a metre a step, so what is left to walk is never overstated and the walk stays a short one.
  const put = (n: Node) => { const cost = Math.ceil(n.steps + far(n.p) / 0.5); (open[cost] ??= []).push(n) }
  if (points.length) put({ p: start, steps: 0, from: null, dir: null })
  for (let cost = 0; cost < open.length; cost++) while (open[cost]?.length) {
    const here = open[cost].pop()!
    const bed = here.steps ? points.find(b => placementStance(here.p, b.slot, 'till') && placementStance(here.p, b.slot, 'plant')) : undefined
    if (bed) {
      const path: Dir[] = []
      for (let n: Node | null = here; n?.dir; n = n.from) path.unshift(n.dir)
      return { slot: bed.slot, path }
    }
    for (const dir of DIRS) {
      const next = directionStep(here.p, dir), steps = here.steps + 1
      if (next === here.p || (seen.get(spot(next)) ?? Infinity) <= steps) continue
      seen.set(spot(next), steps); put({ p: next, steps, from: here, dir })
      // A step can look cheaper than the shelf being read by rounding; it is read again from there.
      cost = Math.min(cost, Math.ceil(steps + far(next) / 0.5))
    }
  }
  return null
}

const no = (why: string) => ({ ok: false as const, why })
const sleep = (ms: number) => new Promise<void>(r => setTimeout(r, ms))

export async function walkAndPlant(db: PrismaClient, playerId: string, barId: string, slot?: number, wait: (ms: number) => Promise<void> = sleep) {
  const game = 'bar-native-' + barId
  if (!await readOrdinarySource(db, playerId, game)) return no('That seed is not in this satchel.')
  const entrance = await initializeOwnerHomestead(db, playerId)
  const soil = entrance.status === 'ready' ? await readOwnedSavedSoil(db, playerId) : null
  if (!soil) return no('This Homestead needs its records put straight before anything is planted.')
  const planted = Object.entries(soil.farm.slots).find(([, s]) => s.plant?.barId === barId)
  if (planted) return { ok: true as const, changed: false, slot: Number(planted[0]), steps: 0 }
  const free = (s: number) => { const bed = soil.farm.slots[String(s)]; return !bed || (bed.state === 'tilled' && !bed.plant) }
  const beds = slot === undefined ? Array.from({ length: BEDS }, (_, s) => s).filter(free) : free(slot) ? [slot] : []
  if (!beds.length) return no(slot === undefined ? 'Every bed here is taken.' : 'That bed is taken.')
  const walk = walkTo(ENTRY, beds)
  if (!walk) return no('There is no way to walk to that bed.')

  const entered = await enterScene(db, playerId)
  if (!entered.ok) return no(entered.error)
  const session = entered.scene.session
  for (const dir of walk.path) {
    await wait(STEP_MS + 5)
    const stepped = await stepScene(db, playerId, session, dir)
    if (!stepped.ok) return no(stepped.error)
  }
  const work = async (act: Act) => {
    await wait(STEP_MS + 5)
    const [play, source, now] = [await playReadStored(db, playerId, game), await readOrdinarySource(db, playerId, game), await readOwnedSavedSoil(db, playerId)]
    if (!source || !now || !play.moves.some(m => m.id === (act === 'till' ? 'till' : 'plant:' + walk.slot))) return play.refused ?? 'This bed does not offer that now.'
    const begun = await beginScenePlacement(db, playerId, session, { act, slot: walk.slot, barId, digest: play.digest,
      sourceRevision: ordinarySourceRevision(source), soilRevision: now.revision.toISOString() })
    if (!begun.ok) return begun.error
    const pending = begun.scene.pending!
    await wait(Math.max(0, pending.readyAt - Date.now()) + 5)
    const landed = await readScenePlacement(db, playerId, session, pending.event)
    if (!landed) return 'The seed did not land.'
    const done = await playSayStored(db, playerId, game, act === 'till' ? 'till: ' + (walk.slot + 1) : 'plant:' + walk.slot, landed.intent.digest,
      { by: 'homestead-scene', sourceSeedId: barId, scenePlacement: landed.intent })
    if (done.refused) { await cancelScenePlacement(db, playerId, session, pending.event); return done.refused }
    return null
  }
  const why = (!soil.farm.slots[String(walk.slot)] ? await work('till') : null) ?? await work('plant')
  if (why) return no(why)
  const after = await readOwnedSavedSoil(db, playerId)
  if (after?.farm.slots[String(walk.slot)]?.plant?.barId !== barId) return no('The bed does not hold this seed.')
  return { ok: true as const, changed: true, slot: walk.slot, steps: walk.path.length }
}
