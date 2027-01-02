/**
 * The farm's rules (six-faces-council .specify/specs/bars-farm, round 3 look overriding the spec: a 14 x 11 grid of
 * slots, the hoe tills any slot). Pure: every act takes the farm doc, the player's local date and returns a new doc
 * plus what it cost or minted, so a test clock can run the days. The route stores the doc and mints vibeulons.
 */

import { isCrop, type Crop } from './crops'

export const COLS = 14
export const ROWS = 11
export const SLOTS = COLS * ROWS
export const GROW_DAYS = 7
export const WEEDS_AFTER = 3
export const TILL_COST = 5
export const RECLEAR_COST = 1
export const WATER_COST = 1
/**
 * The day's budget is earned (cf2-rate-compare-look-1, answered B 2026-12-10; store records/cozy-farm-foundry-002-rate-ruling).
 * Each local day opens with MANA_PER_VIBEULON for every vibeulon the farm minted the day before, so a quiet day shrinks the
 * next. Day one gets DAY_ONE_MANA. MIN_DAY_MANA is a floor so a returning player is never left with nothing: it is this
 * session's choice, not his ruling (a floor of 0 stalled four of seven practice-bay runs). The practice bay ran seven seeds
 * and three beds: day one 30 with a floor of 5 finished every run (monoculture 14 days, polyculture 9, optimized 9).
 */
export const DAY_ONE_MANA = 30
export const MANA_PER_VIBEULON = 5
export const MIN_DAY_MANA = 5
/** Mana has no store in bars-engine yet (spec evidence_and_unknowns); the farm keeps its own balance, this many on first entry. */
export const STARTING_MANA = DAY_ONE_MANA

export type Note = { on: string; line: string }
/** A mark the game master set on a crop: the gift seen, then the book shipped (A3). `ref` is his own reference, so a mark lands once. */
export type MarkKind = 'gift' | 'ripe' | 'shipped'
export type Mark = { kind: MarkKind; ref: string; on: string }
export type Plant = {
  barId: string; line: string; plantedAt: string; plantedOn: string
  tendedDays: number; lastTendedOn: string | null; untendedSince: string | null
  notes: Note[]; ripe: boolean
  /** The satisfaction crop (family x form). Absent means the generic pod. */
  crop?: Crop
  /** The game master's marks (H-marks): a gift mark when the crop is planted for the player, a shipped mark when the book goes out. */
  marks?: Mark[]
  fertilizer?: AppliedFertilizer[]
}
/**
 * A blocker marked at the Commons computer, growing here (Wendell, 2027-01-01 and 2027-01-02). `id` is the weed's own
 * record. `times` counts how often the same cause has come back: a weed that returns grows back bigger.
 */
export type MarkedWeed = { id: string; title: string; placedAt: string; placedOn: string; times: number }
export type Slot = { state: 'tilled' | 'planted' | 'weeded'; clearedAt: string; plant: Plant | null; weeds?: MarkedWeed[] }
/** `crop` and `marks` travel with a picked crop (H-harvest-crop), so its family and form survive and a later mark can still land on it. */
export type Harvest = { id?: string; fromBarId: string; line: string; notes: Note[]; pickedOn: string; vibeulon: 1; quests: string[]; crop?: Crop; marks?: Mark[]; sourcePlot?: { slot: number; plantedAt: string }; fertilizer?: AppliedFertilizer[] }
/**
 * The tool box and the satchel (farm-toolbox-look-2 and farm-toolbox-dir-look-2, answered A on 2026-11-22). The box at the
 * gate holds every tool and seed the player has, 24 places, shown only when opened. The satchel is the ring round the hand:
 * six places, each a tool or a seed. A seed's own record lives in the pouch (farm-world-store); the satchel names it.
 */
export const BOX_SLOTS = 24
export const SATCHEL_MAX = 6
/** One tool for each farm verb the page already has: hoe tills, watering can waters, trowel plants, sickle clears weeds, gloves pick. */
export const TOOLS = ['hoe', 'watering-can', 'trowel', 'sickle', 'gloves'] as const
export type Tool = (typeof TOOLS)[number]
// Keep physical material custody in the same owner's existing save and satchel; no separate material writer.
// satchel is the legacy six-place tool/seed selector, not a prerequisite to own materials.
export type MaterialSource = { slot: number; barId: string; plantedAt: string; untendedSince: string; recurrence: string }
export type CompostMaturity = 'fresh' | 'early' | 'active' | 'fertile'
export type MaterialLot = {
  id: string; kind: 'biomass' | 'fertilizer'; quantity: number; source: MaterialSource; harvestedOn: string
  batchId?: string; depositedAt?: number; collectedAt?: number; maturity?: CompostMaturity; humus?: number
}
export type CompostBatch = { id: string; source: MaterialSource; biomass: number; depositedAt: number; materialId: string; harvestedOn: string }
export type AppliedFertilizer = { material: MaterialLot; target: { slot: number; barId: string; plantedAt: string }; appliedAt: number }
export type MaterialReceipt =
  | { stage: 'harvest'; materialId: string; source: MaterialSource; quantity: number; harvestedOn: string }
  | { stage: 'deposit'; materialId: string; source: MaterialSource; quantity: number; batchId: string; depositedAt: number }
  | { stage: 'collect'; materialId: string; source: MaterialSource; quantity: number; batchId: string; collectedAt: number; depositedAt: number; maturity: CompostMaturity; humus: number; producedIds: string[]; consumedBiomass: number }
  | { stage: 'apply'; materialId: string; source: MaterialSource; quantity: number; batchId: string; target: AppliedFertilizer['target']; appliedAt: number; remainingQuantity: number }

export type Kit = { satchel: string[]; materials?: MaterialLot[] }
export const DEFAULT_SATCHEL = ['tool:hoe', 'tool:watering-can']
/** The day the mana was last refilled, and the vibeulons the farm has minted on that day so far (tomorrow's budget). */
export type Budget = { day: string; minted: number }
export type Farm = { firstEntryAt: string | null; mana: number; slots: Record<string, Slot>; harvests: Harvest[]; kit?: Kit; budget?: Budget; compostHeap?: CompostBatch[]; compostHumus?: number; cutWeeds?: { id: string; on: string; times: number }[] }
export type Result = { farm: Farm; ok: boolean; why?: string; mint: number; harvest?: Harvest; materialReceipt?: MaterialReceipt }

export const newFarm = (): Farm => ({ firstEntryAt: null, mana: STARTING_MANA, slots: {}, harvests: [] })

const DAY = 86_400_000
const dayNum = (d: string) => Math.floor(Date.parse(d + 'T00:00:00Z') / DAY)
export const daysBetween = (a: string, b: string) => dayNum(b) - dayNum(a)
const okDate = (d: unknown): d is string => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && Number.isFinite(Date.parse(d))
const clone = (f: Farm): Farm => JSON.parse(JSON.stringify(f))
const fail = (farm: Farm, why: string): Result => ({ farm, ok: false, why, mint: 0 })
const inGrid = (i: unknown): i is number => Number.isInteger(i) && (i as number) >= 0 && (i as number) < SLOTS
const words = (s: unknown) => (typeof s === 'string' ? s.trim().slice(0, 280) : '')

/** First entry stamps firstEntryAt (the cinematic plays when it was null). */
export function enter(farm: Farm, now: string): Farm {
  if (farm.firstEntryAt) return farm
  return { ...clone(farm), firstEntryAt: now }
}

/**
 * Opens a new local day's budget. A farm with no budget record yet (every farm before 2026-12-10) keeps today's mana and starts
 * counting; from tomorrow it refills. Yesterday means exactly the day before: a gap of two days or more earns nothing, so the floor applies.
 */
export function refill(farm: Farm, today: string): Farm {
  if (!okDate(today)) return farm
  const b = farm.budget
  if (b && okDate(b.day) && daysBetween(b.day, today) <= 0) return farm
  if (!b) return { ...clone(farm), budget: { day: today, minted: 0 } }
  const earned = daysBetween(b.day, today) === 1 ? Math.max(0, Math.floor(b.minted) || 0) : 0
  return { ...clone(farm), mana: Math.max(MIN_DAY_MANA, MANA_PER_VIBEULON * earned), budget: { day: today, minted: 0 } }
}

/** Counts vibeulons the farm minted today toward tomorrow's budget. */
export function credit(farm: Farm, mint: number, today: string): Farm {
  if (!(mint > 0) || !okDate(today)) return farm
  const f = refill(farm, today)
  return { ...clone(f), budget: { day: today, minted: (f.budget?.minted ?? 0) + mint } }
}

/** Weeds cover a planted, unripe slot from the third untended day in a row; the seed and its tended days wait under them. */
export function settle(farm: Farm, today: string): Farm {
  if (!okDate(today)) return farm
  farm = refill(farm, today)
  let out: Farm | null = null
  for (const [k, s] of Object.entries(farm.slots)) {
    const p = s.plant
    if (s.state !== 'planted' || !p || p.ripe) continue
    const since = p.lastTendedOn ?? p.plantedOn
    if (daysBetween(since, today) >= WEEDS_AFTER) {
      out = out ?? clone(farm)
      out.slots[k].state = 'weeded'
      out.slots[k].plant!.untendedSince = since
    }
  }
  return out ?? farm
}

/** The hoe: tills any slot (bare earth, weeds or soil). First till costs 5 mana; a tilled slot stays tilled. */
export function till(farm: Farm, i: number, now: string): Result {
  if (!inGrid(i)) return fail(farm, 'That slot is off the field')
  const k = String(i)
  if (farm.slots[k]) return fail(farm, 'Already soil')
  if (farm.mana < TILL_COST) return fail(farm, 'Not enough mana to till')
  const f = clone(farm)
  f.mana -= TILL_COST
  f.slots[k] = { state: 'tilled', clearedAt: now, plant: null }
  return { farm: f, ok: true, mint: 0 }
}

/** Plant one BAR with one line (one word is enough) in tilled soil. */
export function plant(farm: Farm, i: number, barId: string, line: string, now: string, today: string, crop?: unknown): Result {
  const s = inGrid(i) ? farm.slots[String(i)] : undefined
  if (!s || s.state !== 'tilled') return fail(farm, 'Till the slot first')
  const l = words(line)
  if (!barId || !l) return fail(farm, 'A BAR and one line')
  if (!okDate(today)) return fail(farm, 'No date')
  if (Object.values(farm.slots).some(x => x.plant?.barId === barId)) return fail(farm, 'That BAR is already planted')
  const f = clone(farm)
  f.slots[String(i)] = { ...s, state: 'planted', plant: { barId, line: l, plantedAt: now, plantedOn: today, tendedDays: 0, lastTendedOn: null, untendedSince: null, notes: [], ripe: false, ...(isCrop(crop) ? { crop: { family: crop.family, form: crop.form } } : {}) } }
  return { farm: f, ok: true, mint: 0 }
}

/**
 * Till and plant in one act on bare earth. Every refusal is decided before mana moves, so a refused plant costs nothing;
 * the 5 mana is taken only once the seed is in the ground.
 */
export function tillAndPlant(farm: Farm, i: number, barId: string, line: string, now: string, today: string, crop?: unknown): Result {
  if (!inGrid(i)) return fail(farm, 'That slot is off the field')
  if (farm.slots[String(i)]) return plant(farm, i, barId, line, now, today, crop)
  if (farm.mana < TILL_COST) return fail(farm, 'Not enough mana to till')
  const t = till(farm, i, now)
  if (!t.ok) return t
  const p = plant(t.farm, i, barId, line, now, today, crop)
  return p.ok ? p : fail(farm, p.why ?? 'Could not plant')
}

/** Ids the field page mints for a seed typed as words (no BAR row behind them). Any other id must be a BAR the player holds. */
export const isTypedSeedId = (id: string) => /^bar-[a-z0-9-]{1,60}$/.test(id)

/** A typed seed remains compatible. Native BARs must belong to the player, be unarchived, and be active or a Commons BAR seed. */
export function canPlantBar(barId: string, playerId: string, bar: { creatorId: string; status: string; archivedAt: Date | string | null; type?: string } | null): boolean {
  if (isTypedSeedId(barId)) return true
  return !!bar && bar.creatorId === playerId && !bar.archivedAt && (bar.status === 'active' || (bar.status === 'seed' && bar.type === 'bar_seed'))
}

/** Water once per local day with 1 mana or an aligned action (which mints one vibeulon). Seven tended days bring it to full. */
export function water(farm: Farm, i: number, how: 'mana' | { aligned: string }, today: string): Result {
  const s0 = inGrid(i) ? farm.slots[String(i)] : undefined
  if (!s0?.plant) return fail(farm, 'Nothing planted there')
  if (s0.state === 'weeded') return fail(farm, 'Clear the weeds first')
  if (s0.plant.ripe) return fail(farm, 'Already full')
  if (s0.plant.lastTendedOn === today) return fail(farm, 'Watered today')
  const aligned = how !== 'mana' && typeof how === 'object' && typeof how.aligned === 'string' && how.aligned.length > 0
  if (!aligned && how !== 'mana') return fail(farm, 'Water with mana or an aligned action')
  if (!aligned && farm.mana < WATER_COST) return fail(farm, 'Not enough mana')
  const f = clone(farm)
  if (!aligned) f.mana -= WATER_COST
  tend(f.slots[String(i)].plant!, today)
  return { farm: f, ok: true, mint: aligned ? 1 : 0 }
}

function tend(p: Plant, today: string) {
  p.tendedDays = Math.min(GROW_DAYS, p.tendedDays + 1)
  p.lastTendedOn = today
  p.untendedSince = null
  if (p.tendedDays >= GROW_DAYS) p.ripe = true
}

/** The planted BAR's task is done: kneel, say one line about what you did, and the plant ripens at once. */
export function ripen(farm: Farm, i: number, line: string, today: string): Result {
  const s0 = inGrid(i) ? farm.slots[String(i)] : undefined
  const l = words(line)
  if (!s0?.plant || s0.state !== 'planted') return fail(farm, 'Nothing growing there')
  if (s0.plant.ripe) return fail(farm, 'Already full')
  if (!l) return fail(farm, 'One line about what you did')
  const f = clone(farm)
  const p = f.slots[String(i)].plant!
  p.notes.push({ on: today, line: l })
  p.tendedDays = GROW_DAYS
  p.ripe = true
  p.lastTendedOn = today
  return { farm: f, ok: true, mint: 0 }
}

/** Re-clear weeds: 1 mana and one line about what kept you away; the line is a note, waters the plant, mints a vibeulon. */
export function reclear(farm: Farm, i: number, line: string, today: string): Result {
  return harvestWeed(farm, i, farm.slots[String(i)]?.plant?.barId ?? '', line, today)
}

/** Existing player reclear is the actual harvest producer. GM marks never call this. */
export function harvestWeed(farm: Farm, i: number, expectedBarId: string, line: string, today: string): Result {
  const s0 = inGrid(i) ? farm.slots[String(i)] : undefined
  const l = words(line)
  if (!s0?.plant || s0.state !== 'weeded') return fail(farm, 'No weeds there')
  if (s0.weeds?.length) return fail(farm, 'A marked weed grows here. Clear what it blocks first')
  if (!expectedBarId || s0.plant.barId !== expectedBarId) return fail(farm, 'That BAR is not in this plot')
  const since = s0.plant.untendedSince
  if (!okDate(today) || !since || !okDate(since) || daysBetween(since, today) < WEEDS_AFTER) return fail(farm, 'No settled weed recurrence')
  if (!l) return fail(farm, 'One line about what kept you away')
  if (farm.mana < RECLEAR_COST) return fail(farm, 'Not enough mana')
  const f = clone(farm)
  f.mana -= RECLEAR_COST
  const s = f.slots[String(i)]
  s.state = 'planted'
  s.plant!.notes.push({ on: today, line: l })
  tend(s.plant!, today)
  const source: MaterialSource = { slot: i, barId: s0.plant.barId, plantedAt: s0.plant.plantedAt, untendedSince: since,
    recurrence: encodeURIComponent(JSON.stringify([i, s0.plant.barId, s0.plant.plantedAt, since])) }
  const lot: MaterialLot = { id: 'material:weed:' + source.recurrence, kind: 'biomass', quantity: 1, source, harvestedOn: today }
  if (materialSatchelOf(farm).some(x => x.id === lot.id) || compostHeapOf(farm).some(x => x.materialId === lot.id)) return fail(farm, 'That weed is already harvested')
  writeMaterialSatchel(f, [...materialSatchelOf(f), lot])
  return { farm: f, ok: true, mint: 1, materialReceipt: { stage: 'harvest', materialId: lot.id, source, quantity: 1, harvestedOn: today } }
}

/** An agent's farm starts at 9 by 9 beds (Wendell, 2027-01-01). With that many under weeds it takes no new ticket. */
export const AGENT_BEDS = 81
export const marked = (farm: Farm): { slot: number; weed: MarkedWeed }[] =>
  Object.entries(farm.slots).flatMap(([k, s]) => (s.weeds ?? []).map(weed => ({ slot: Number(k), weed })))

/**
 * A marked blocker comes up. Tied to work growing in a bed, it covers that bed; otherwise it lands on a free one, picked
 * from the weed's own id, so the same mark always picks the same bed. The same mark twice grows once, and one already cut
 * stays cut. `again` names an earlier weed with the same cause.
 */
export function growMarkedWeed(farm: Farm, a: { id: string; title: string; now: string; today: string; barId?: string; again?: string }): Result & { slot?: number } {
  const title = words(a.title)
  if (!a.id || !title) return fail(farm, 'A weed needs its record and its name')
  if (!okDate(a.today)) return fail(farm, 'No date')
  const here = marked(farm).find(m => m.weed.id === a.id)
  if (here) return { farm, ok: true, mint: 0, slot: here.slot }
  if (farm.cutWeeds?.some(w => w.id === a.id)) return { farm, ok: true, mint: 0 }
  let slot = -1
  if (a.barId) {
    const k = Object.keys(farm.slots).find(key => farm.slots[key].plant?.barId === a.barId)
    if (k === undefined) return fail(farm, 'The work it blocks is not planted here')
    if (farm.slots[k].plant!.ripe) return fail(farm, 'That work is already full, so nothing blocks it')
    slot = Number(k)
  } else {
    const free = Array.from({ length: SLOTS }, (_, i) => i).filter(i => { const s = farm.slots[String(i)]; return !s || (s.state === 'tilled' && !s.plant) })
    if (!free.length) return fail(farm, 'No free bed for it')
    slot = free[[...a.id].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % free.length]
  }
  const f = clone(farm)
  const before = a.again ? Math.max(0, ...(f.cutWeeds ?? []).filter(w => w.id === a.again).map(w => w.times), ...marked(f).filter(m => m.weed.id === a.again).map(m => m.weed.times)) : 0
  const s = f.slots[String(slot)] ?? { state: 'weeded', clearedAt: a.now, plant: null }
  f.slots[String(slot)] = { ...s, state: 'weeded', weeds: [...(s.weeds ?? []), { id: a.id, title, placedAt: a.now, placedOn: a.today, times: before + 1 }] }
  return { farm: f, ok: true, mint: 0, slot }
}

/**
 * The sickle on a marked weed. The caller has already read the Clean Up that proves the cause is gone; the farm does not
 * judge that. It costs what any weed costs, leaves the same material for the heap, and the bed opens when its last weed goes.
 */
export function cutMarkedWeed(farm: Farm, i: number, weedId: string, line: string, today: string): Result {
  const s0 = inGrid(i) ? farm.slots[String(i)] : undefined
  const weed = s0?.weeds?.find(w => w.id === weedId)
  const l = words(line)
  if (!s0 || !weed) return fail(farm, 'That weed is not in this bed')
  if (!okDate(today)) return fail(farm, 'No date')
  if (!l) return fail(farm, 'One line about what it blocked')
  if (farm.mana < RECLEAR_COST) return fail(farm, 'Not enough mana')
  const f = clone(farm)
  f.mana -= RECLEAR_COST
  const s = f.slots[String(i)]
  const left = s.weeds!.filter(w => w.id !== weedId)
  if (left.length) s.weeds = left
  else {
    delete s.weeds
    if (!s.plant) s.state = 'tilled'
    else if (!s.plant.untendedSince) {
      s.state = 'planted'
      // The bed could not be watered under the weed, so clearing it counts as today's tending, as any other weed does.
      if (s.plant.lastTendedOn !== today) tend(s.plant, today)
    }
  }
  s.plant?.notes.push({ on: today, line: l })
  f.cutWeeds = [...(f.cutWeeds ?? []), { id: weed.id, on: today, times: weed.times }]
  const source: MaterialSource = { slot: i, barId: s0.plant?.barId ?? weed.id, plantedAt: s0.plant?.plantedAt ?? weed.placedAt,
    untendedSince: weed.placedOn, recurrence: encodeURIComponent(JSON.stringify([i, weed.id])) }
  const lot: MaterialLot = { id: 'material:weed:' + source.recurrence, kind: 'biomass', quantity: 1, source, harvestedOn: today }
  writeMaterialSatchel(f, [...materialSatchelOf(f), lot])
  return { farm: f, ok: true, mint: 1, materialReceipt: { stage: 'harvest', materialId: lot.id, source, quantity: 1, harvestedOn: today } }
}

/** Pick a full plant: a harvest carrying the seed's id, lines and notes, and one vibeulon. The slot stays soil. */
export function pick(farm: Farm, i: number, today: string, harvestId?: string): Result {
  const s0 = inGrid(i) ? farm.slots[String(i)] : undefined
  if (!s0?.plant?.ripe) return fail(farm, 'Not full yet')
  const f = clone(farm)
  const p = s0.plant
  const harvest: Harvest = { ...(harvestId ? { id: harvestId } : {}), fromBarId: p.barId, line: p.line, notes: p.notes, pickedOn: today, vibeulon: 1, quests: [], sourcePlot: { slot: i, plantedAt: p.plantedAt }, ...(p.crop ? { crop: p.crop } : {}), ...(p.marks?.length ? { marks: p.marks } : {}), ...(p.fertilizer?.length ? { fertilizer: p.fertilizer } : {}) }
  f.slots[String(i)] = { ...f.slots[String(i)], state: 'tilled', plant: null }
  f.harvests.push(harvest)
  return { farm: f, ok: true, mint: 1, harvest }
}

const isRefStr = (r: unknown): r is string => typeof r === 'string' && r.length > 0 && r.length <= 120

/** The game master's gift mark planted a crop for this ref already. */
const hasMark = (farm: Farm, kind: MarkKind, ref: string) =>
  Object.values(farm.slots).some(s => s.plant?.marks?.some(m => m.kind === kind && m.ref === ref)) ||
  farm.harvests.some(h => h.marks?.some(m => m.kind === kind && m.ref === ref))

/**
 * The game master's mark plants a crop for a player who sent a gift (H-till-mana, H-marks). The mark tills the first
 * bare slot at no mana cost, since the player did not choose to spend it, plants the crop with the gift mark on it, and
 * leaves the player's mana as it was. Marking the same ref again changes nothing and still answers ok.
 */
export function plantByMark(farm: Farm, a: { ref: string; barId: string; line: string; crop?: unknown; now: string; today: string }): Result & { slot?: number } {
  if (!isRefStr(a.ref)) return fail(farm, 'A reference')
  const l = words(a.line)
  if (!a.barId || !l) return fail(farm, 'A BAR and one line')
  if (!okDate(a.today)) return fail(farm, 'No date')
  if (hasMark(farm, 'gift', a.ref)) return { farm, ok: true, mint: 0 }
  if (Object.values(farm.slots).some(x => x.plant?.barId === a.barId)) return fail(farm, 'That BAR is already planted')
  let slot = -1
  for (let i = 0; i < SLOTS; i++) if (!farm.slots[String(i)]) { slot = i; break }
  if (slot < 0) return fail(farm, 'No bare slot on the farm')
  const f = clone(farm)
  const crop = isCrop(a.crop) ? { crop: { family: a.crop.family, form: a.crop.form } } : {}
  f.slots[String(slot)] = {
    state: 'planted', clearedAt: a.now,
    plant: { barId: a.barId, line: l, plantedAt: a.now, plantedOn: a.today, tendedDays: 0, lastTendedOn: null, untendedSince: null, notes: [], ripe: false, ...crop, marks: [{ kind: 'gift', ref: a.ref, on: a.today }] },
  }
  return { farm: f, ok: true, mint: 0, slot }
}

/**
 * The shipped mark: the book went out, and the same crop gets its second mark (A3). `barId` names the crop; the same ref
 * twice changes nothing. A crop already picked is gone from the bed, so that is refused for the picker to handle.
 */
export function markShipped(farm: Farm, a: { barId: string; ref: string; today: string }): Result {
  if (!isRefStr(a.ref)) return fail(farm, 'A reference')
  if (!okDate(a.today)) return fail(farm, 'No date')
  if (hasMark(farm, 'shipped', a.ref)) return { farm, ok: true, mint: 0 }
  const mark: Mark = { kind: 'shipped', ref: a.ref, on: a.today }
  const k = Object.keys(farm.slots).find(key => farm.slots[key].plant?.barId === a.barId)
  if (k) {
    const f = clone(farm)
    const p = f.slots[k].plant!
    p.marks = [...(p.marks ?? []), mark]
    return { farm: f, ok: true, mint: 0 }
  }
  /* The crop was picked already (H-harvest-crop): its harvest keeps the marks, so the second mark lands there. */
  const h = farm.harvests.findIndex(x => x.fromBarId === a.barId)
  if (h < 0) return fail(farm, 'No crop with that BAR')
  const f = clone(farm)
  f.harvests[h].marks = [...(f.harvests[h].marks ?? []), mark]
  return { farm: f, ok: true, mint: 0 }
}

/**
 * The game master's mark ripens the crop (H-ripen-by-mark). The player says nothing: his mark is the sign that the gift
 * is real, so the crop is full at once, with a note naming it and a ripe mark on it. The same ref twice changes nothing;
 * a crop that is already full takes the mark and stays as it was.
 */
export function ripenByMark(farm: Farm, a: { barId: string; ref: string; today: string }): Result {
  if (!isRefStr(a.ref)) return fail(farm, 'A reference')
  if (!okDate(a.today)) return fail(farm, 'No date')
  if (hasMark(farm, 'ripe', a.ref)) return { farm, ok: true, mint: 0 }
  const k = Object.keys(farm.slots).find(key => farm.slots[key].plant?.barId === a.barId)
  if (!k) return fail(farm, 'No crop with that BAR')
  const f = clone(farm)
  const p = f.slots[k].plant!
  if (f.slots[k].state === 'weeded' && !f.slots[k].weeds?.length) f.slots[k].state = 'planted'
  if (!p.ripe) {
    p.notes.push({ on: a.today, line: 'Marked by the game master' })
    p.tendedDays = GROW_DAYS
    p.ripe = true
    p.lastTendedOn = a.today
    p.untendedSince = null
  }
  p.marks = [...(p.marks ?? []), { kind: 'ripe', ref: a.ref, on: a.today }]
  return { farm: f, ok: true, mint: 0 }
}

const SATCHEL_ENTRY = /^(tool:(hoe|watering-can|trowel|sickle|gloves)|seed:[A-Za-z0-9_.:-]{1,80})$/

/** What the player carries: the saved satchel, or the hoe and the watering can before the first change. */
export const satchelOf = (farm: Farm): string[] => (farm.kit && Array.isArray(farm.kit.satchel) ? farm.kit.satchel : DEFAULT_SATCHEL)

/** Set what the ring carries: at most six places, no repeats, each a known tool or a seed id. The page filters seeds to those it holds. */
export function setSatchel(farm: Farm, ids: unknown): Result {
  if (!Array.isArray(ids) || ids.length > SATCHEL_MAX) return fail(farm, `The satchel holds ${SATCHEL_MAX}`)
  if (!ids.every((x): x is string => typeof x === 'string' && SATCHEL_ENTRY.test(x))) return fail(farm, 'The satchel holds tools and seeds')
  if (new Set(ids).size !== ids.length) return fail(farm, 'One of each in the satchel')
  const f = clone(farm)
  f.kit = { ...f.kit, satchel: ids }
  return { farm: f, ok: true, mint: 0 }
}

// Inherit the donor's provisional physical compost rules, homestead-compost-loop-001/loop.js
// SHA256 3e8bee0dc612ab02566becafa87d0b566b295d189893ce0a7cc1fdef89e23d43; crop weed biomass per
// player reclear = 1 from weed-backlog-usable-compost-replay-001 (not wild-patch yield of 3).
const COMPOST_BIN_CAPACITY = 12
const COMPOST_PARTS = 3
const COMPOST_STATES = { early: 10, active: 25, fertile: 40 } as const
const COMPOST_USABLE = { early: 1, active: 2, fertile: 3 } as const
const validClock = (nowMs: unknown): nowMs is number => Number.isSafeInteger(nowMs) && (nowMs as number) >= 0
export const materialSatchelOf = (farm: Farm): MaterialLot[] => Array.isArray(farm.kit?.materials) ? farm.kit.materials : []
export const compostHeapOf = (farm: Farm): CompostBatch[] => Array.isArray(farm.compostHeap) ? farm.compostHeap : []
const writeMaterialSatchel = (farm: Farm, materials: MaterialLot[]) => { farm.kit = { satchel: [...satchelOf(farm)], materials } }

/** The receiver supplies an authoritative clock; the player cannot advance a batch. */
export function compostMaturity(batch: CompostBatch, nowMs: number): CompostMaturity | null {
  if (!validClock(nowMs) || !validClock(batch.depositedAt) || nowMs < batch.depositedAt) return null
  const age = (nowMs - batch.depositedAt) / 1000
  let state: CompostMaturity = 'fresh'
  for (const key of Object.keys(COMPOST_STATES) as (keyof typeof COMPOST_STATES)[]) if (age >= COMPOST_STATES[key]) state = key
  return state
}

/** Deposit only existing owned raw material; a batch retains its original clock and provenance. */
export function depositCompost(farm: Farm, materialId: string, nowMs: number): Result {
  if (!validClock(nowMs)) return fail(farm, 'No compost clock')
  const raw = materialSatchelOf(farm).find(x => x.id === materialId && x.kind === 'biomass')
  if (!raw || raw.quantity !== 1) return fail(farm, 'No owned weed material')
  const heap = compostHeapOf(farm)
  if (heap.reduce((sum, b) => sum + b.biomass, 0) + raw.quantity > COMPOST_BIN_CAPACITY) return fail(farm, 'Compost heap is full')
  const batch: CompostBatch = { id: 'compost:' + raw.source.recurrence, source: raw.source,
    biomass: raw.quantity, depositedAt: nowMs, materialId: raw.id, harvestedOn: raw.harvestedOn }
  if (heap.some(x => x.id === batch.id)) return fail(farm, 'Already deposited')
  const f = clone(farm)
  f.compostHeap = [...compostHeapOf(f), { ...batch, source: { ...batch.source } }]
  writeMaterialSatchel(f, materialSatchelOf(f).filter(x => x.id !== raw.id))
  return { farm: f, ok: true, mint: 0, materialReceipt: { stage: 'deposit', materialId: raw.id, source: raw.source,
    quantity: raw.quantity, batchId: batch.id, depositedAt: nowMs } }
}

/** Fertilizer mode of the existing donor's collect; no extra mint or automatic mana.
 * Units have distinct IDs so the same apply pick cannot spend a second unit by replay. */
export function collectCompost(farm: Farm, batchId: string, nowMs: number): Result {
  const b = compostHeapOf(farm).find(x => x.id === batchId)
  if (!b || b.biomass !== 1) return fail(farm, 'No owned compost batch')
  const state = compostMaturity(b, nowMs)
  if (!state) return fail(farm, 'No compost clock')
  if (state === 'fresh') return fail(farm, 'Still raw. It needs time.')
  const quantity = b.biomass * COMPOST_USABLE[state], humus = b.biomass * COMPOST_PARTS - quantity
  const produced = Array.from({ length: quantity }, (_, i): MaterialLot => ({
    id: 'material:fertilizer:' + b.source.recurrence + ':' + (i + 1), kind: 'fertilizer', quantity: 1, source: { ...b.source },
    harvestedOn: b.harvestedOn, batchId: b.id, depositedAt: b.depositedAt, collectedAt: nowMs, maturity: state, humus,
  }))
  if (produced.some(x => materialSatchelOf(farm).some(y => y.id === x.id))) return fail(farm, 'Already collected')
  const f = clone(farm)
  f.compostHeap = compostHeapOf(f).filter(x => x.id !== batchId)
  f.compostHumus = (f.compostHumus ?? 0) + humus
  writeMaterialSatchel(f, [...materialSatchelOf(f), ...produced])
  return { farm: f, ok: true, mint: 0, materialReceipt: { stage: 'collect', materialId: produced[0].id, source: b.source,
    quantity, batchId: b.id, depositedAt: b.depositedAt, collectedAt: nowMs, maturity: state,
    humus, producedIds: produced.map(x => x.id), consumedBiomass: b.biomass } }
}

/** Feed the exact existing plant. Donor physical time boost has no validated mapping to native tended days,
 * so retain explicit fertilizer context and its provenance; don't fake extra days, EA progress or bonus fruit. */
export function fertilize(farm: Farm, i: number, expectedBarId: string, materialId: string, nowMs: number): Result {
  const slot = inGrid(i) ? farm.slots[String(i)] : undefined
  if (slot?.state !== 'planted' || !slot.plant || slot.plant.ripe || !expectedBarId || slot.plant.barId !== expectedBarId)
    return fail(farm, 'Choose your growing BAR in this plot')
  const unit = materialSatchelOf(farm).find(x => x.id === materialId && x.kind === 'fertilizer')
  if (!unit || unit.quantity !== 1 || !unit.batchId || !validClock(unit.collectedAt)) return fail(farm, 'No owned fertilizer')
  if (!validClock(nowMs) || nowMs < unit.collectedAt) return fail(farm, 'No cultivation clock')
  const f = clone(farm)
  const target = { slot: i, barId: expectedBarId, plantedAt: slot.plant.plantedAt }
  const destination = f.slots[String(i)].plant!
  const material = materialSatchelOf(f).find(x => x.id === materialId)!
  destination.fertilizer = [...(destination.fertilizer ?? []), { material, target, appliedAt: nowMs }]
  writeMaterialSatchel(f, materialSatchelOf(f).filter(x => x.id !== materialId))
  return { farm: f, ok: true, mint: 0, materialReceipt: { stage: 'apply', materialId, source: unit.source, quantity: 1,
    batchId: unit.batchId, target, appliedAt: nowMs, remainingQuantity: 0 } }
}
