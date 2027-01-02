/**
 * Marked weeds in the Homestead. A blocker is marked at the Commons computer (src/lib/computer/commons-computer.ts) and
 * comes up here, over the bed whose work it blocks. Its owner walks to it and cuts it, and the sickle bites only once a
 * Clean Up has named that weed and shown its cause is gone.
 *
 * Wendell, 2027-01-01: "Clearing a places weed means doing a clean up practice. They much actually remove the block
 * through play" (record homestead-weeds-ouroboros-approval-20270101-001). The farm's own rules are in between/farm.ts.
 */
import type { PrismaClient } from '@prisma/client'
import { credit, cutMarkedWeed, growMarkedWeed, marked, settle, type MarkedWeed } from '@/lib/between/farm'
import { initializeOwnerHomestead, readOwnedSavedSoil, saveOwnedSoilIfCurrent } from '@/lib/between/farm-store'
import { LEAST_ROUNDS } from '@/lib/board/three-rounds'
import { markCoins, withCoinIds } from '@/lib/economy/coin-marks'
import { enterScene, STEP_MS, stepScene } from './scene-authority'
import { ENTRY } from './scene-map'
import { walkTo } from './walk-and-plant'

const no = (why: string) => ({ ok: false as const, why })
const day = (d: Date) => d.toISOString().slice(0, 10)
const sleep = (ms: number) => new Promise<void>(r => setTimeout(r, ms))

export async function growInHomestead(db: PrismaClient, weed: { id: string; title: string; playerId: string; blocks?: string; again?: string }, now = new Date()) {
  const home = await initializeOwnerHomestead(db, weed.playerId)
  if (home.status !== 'ready') return no('This Homestead needs its records put straight first.')
  for (let attempt = 0; attempt < 3; attempt++) {
    const soil = await readOwnedSavedSoil(db, weed.playerId)
    if (!soil) return no('This Homestead has no saved soil.')
    const r = growMarkedWeed(soil.farm, { id: weed.id, title: weed.title, now: now.toISOString(), today: day(now),
      ...(weed.blocks ? { barId: weed.blocks } : {}), ...(weed.again ? { again: weed.again } : {}) })
    if (!r.ok) return no(r.why ?? 'It could not grow.')
    if (r.farm === soil.farm || await saveOwnedSoilIfCurrent(db, weed.playerId, soil, r.farm)) return { ok: true as const, slot: r.slot }
  }
  return no('The farm was changing. Mark it again.')
}

/** What grows here that someone marked. A player with no farm yet has none. */
export async function weedsIn(db: PrismaClient, playerId: string): Promise<{ slot: number; weed: MarkedWeed }[]> {
  const soil = await readOwnedSavedSoil(db, playerId)
  return soil ? marked(soil.farm) : []
}

type Doc = { data: unknown }
type Proof = { command: string; exit: 0 } | { look: string }
/**
 * The Clean Up that frees this weed: logged by the farm's own player after the weed came up, naming it, with its proof.
 * A look counts when it shows an asset against its reference in three rounds or more, as the board already asks of a look.
 */
export async function proofFor(db: Pick<PrismaClient, '$queryRaw'>, playerId: string, weed: Pick<MarkedWeed, 'id' | 'placedAt'>): Promise<{ ok: true; move: string } | { ok: false; why: string }> {
  const ref = [weed.id, 'record:' + weed.id]
  const moves = await db.$queryRaw<(Doc & { docId: string })[]>`
    SELECT DISTINCT ON (doc_id) doc_id AS "docId", data FROM board_saves
    WHERE board = 'council' AND collection = 'records' AND doc_id LIKE 'move-%-cleanup-%'
      AND data->'provenance'->'record'->'clears'->>'weed' = ANY(${ref})
    ORDER BY doc_id, seq DESC`
  let why = 'The sickle does not bite. Log a Clean Up that names this weed (clears) and shows its cause is gone.'
  for (const m of moves) {
    const p = (m.data as { provenance?: { at?: string; agentPlayerId?: string; record?: { clears?: { proof?: Proof } } } }).provenance
    if (!p?.at || p.at <= weed.placedAt) { why = 'That Clean Up is older than the weed.'; continue }
    if (p.agentPlayerId !== playerId) { why = 'That Clean Up was made by someone else. The farm\'s own player clears its weeds.'; continue }
    const proof = p.record?.clears?.proof
    if (proof && 'exit' in proof && proof.exit === 0) return { ok: true, move: m.docId }
    if (proof && 'look' in proof) {
      const id = proof.look.replace(/^row:/, '')
      const [look] = await db.$queryRaw<Doc[]>`
        SELECT data FROM board_saves WHERE board = 'council' AND collection = 'rows' AND doc_id = ${id} ORDER BY seq DESC LIMIT 1`
      const d = look?.data as { about?: unknown; rounds?: unknown } | undefined
      if (d?.about === 'asset' && Array.isArray(d.rounds) && d.rounds.length >= LEAST_ROUNDS) return { ok: true, move: m.docId }
      why = `Its look ${id} does not show the three rounds against a reference.`
    }
  }
  return { ok: false, why }
}

/** Walk from the gate to the weed's bed and cut it. The walk is the one the Homestead page sends, a step at a time. */
export async function walkAndCut(db: PrismaClient, playerId: string, weedId: string, line: string, wait: (ms: number) => Promise<void> = sleep) {
  const soil = await readOwnedSavedSoil(db, playerId)
  if (!soil) return no('This Homestead has no saved soil.')
  const here = marked(soil.farm).find(m => m.weed.id === weedId)
  if (!here) return soil.farm.cutWeeds?.some(w => w.id === weedId)
    ? { ok: true as const, changed: false, slot: null, steps: 0, compost: null, note: 'That weed is already cut.' }
    : no('That weed does not grow in this Homestead.')
  const proof = await proofFor(db, playerId, here.weed)
  if (!proof.ok) return no(proof.why)
  const trial = cutMarkedWeed(settle(soil.farm, day(new Date())), here.slot, weedId, line, day(new Date()))
  if (!trial.ok) return no(trial.why ?? 'It could not be cut.')
  const walk = walkTo(ENTRY, [here.slot])
  if (!walk) return no('There is no way to walk to that bed.')
  const entered = await enterScene(db, playerId)
  if (!entered.ok) return no(entered.error)
  for (const dir of walk.path) {
    await wait(STEP_MS + 5)
    const stepped = await stepScene(db, playerId, entered.scene.session, dir)
    if (!stepped.ok) return no(stepped.error)
  }
  const cut = await cutHere(db, playerId, weedId, line)
  return cut.ok ? { ok: true as const, changed: true, slot: here.slot, steps: walk.path.length, compost: cut.compost,
    note: 'They walked to the bed and cut the weed. ' + (cut.open ? 'The bed is open again.' : 'Another weed still covers it.') } : cut
}

/** The cut itself, once its player stands at the bed: farm, compost material and vibeulon in one transaction. */
export async function cutHere(db: PrismaClient, playerId: string, weedId: string, line: string) {
  return db.$transaction(async tx => {
    const soil = await readOwnedSavedSoil(tx, playerId)
    const here = soil && marked(soil.farm).find(m => m.weed.id === weedId)
    if (!soil || !here) return no('That weed does not grow in this Homestead.')
    const proof = await proofFor(tx, playerId, here.weed)
    if (!proof.ok) return no(proof.why)
    const today = day(new Date())
    const r = cutMarkedWeed(settle(soil.farm, today), here.slot, weedId, line, today)
    if (!r.ok) return no(r.why ?? 'It could not be cut.')
    if (!await saveOwnedSoilIfCurrent(tx, playerId, soil, credit(r.farm, r.mint, today))) return no('The farm was changing. Cut it again.')
    const coins = withCoinIds([{ ownerId: playerId, originSource: 'farm', originId: `farm-weed-${weedId}`, originTitle: 'Farm return' }])
    await tx.vibulon.createMany({ data: coins })
    await markCoins(tx, coins, 'minted', { playerId, place: 'farm' })
    return { ok: true as const, slot: here.slot, compost: r.materialReceipt!.materialId, open: r.farm.slots[String(here.slot)].state !== 'weeded' }
  }, { isolationLevel: 'Serializable' })
}
