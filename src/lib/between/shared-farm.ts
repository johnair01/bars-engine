/**
 * The shared farm (ticket cmx68px8d01ici0pd7gkb8p95, records shared-farm-portal-inheritance-001 and
 * village-world-direction-2026-12-02). Up to five consenting members tend one field. Isolated proof: pure, no database,
 * no production route. It reuses the private farm's verbs in `farm.ts` for every slot rule, so there is one farm engine.
 *
 * What it adds on top of the private farm:
 * - membership: one owner, invites that the invitee must accept, five members at most (owner included);
 * - actor provenance: every act is an event naming who did it;
 * - one operation id per act: a replayed id changes nothing and answers the first result;
 * - a version number: a write made against an old version is refused, and the caller retries on the fresh doc;
 * - an inspect view for members that hides each planter's BAR id, line and notes unless the planter shared them;
 * - a reward ledger that records each mint once, by operation id. The recipient is the crop's planter (board question
 *   shared-farm-reward-who-1, answered together with the field look; the planter is the look's recommended reading,
 *   see `rewardRecipient`, the one place to change it). The proof still pays nobody; the production store pays.
 *
 * The field grows (board look shared-farm-look-1, answered B, 2026-12-04): the ground is a base of 11 columns by 11 rows
 * plus one block of 3 columns for each member's arrival, so one member tends 14 by 11 (the private farm's size) and five
 * tend 26 by 11. A slot id belongs to its block, not to a coordinate: ids never shift when the field widens, and a block
 * is laid at the right edge. A sixth member is refused, so the field never passes 26 columns. A member who leaves keeps
 * their block of ground and its crops; the next newcomer takes the vacated block instead of widening the field.
 *
 * Mana: the private farm charges its owner's own mana. Who pays on a shared field is also not ruled, so this proof
 * runs the private verbs against an untouched balance and records each act's cost on its event, charged to nobody.
 *
 * Nothing here changes the private farm or the two-person Between table. A shared farm is its own entity.
 */

import * as F from './farm'

export const MAX_MEMBERS = 5
export const ROWS = 11
export const BASE_COLS = 11
export const BLOCK_COLS = 3
export const BASE_SLOTS = BASE_COLS * ROWS
export const BLOCK_SLOTS = BLOCK_COLS * ROWS
export const MAX_COLS = BASE_COLS + BLOCK_COLS * MAX_MEMBERS
/** A balance the private verbs never exhaust; the real cost is recorded per event, not charged (see the header). */
const UNCHARGED = 1_000_000

export type Role = 'owner' | 'member'
export type Member = { playerId: string; role: Role; joinedAt: string }
export type InviteState = 'pending' | 'accepted' | 'declined' | 'withdrawn'
export type Invite = { playerId: string; invitedBy: string; on: string; state: InviteState }
/** A planter's sharing choice for one crop. Default: nothing private is shown to other members. */
export type Shared = { line?: boolean; notes?: boolean; bar?: boolean }
export type Provenance = { plantedBy: string; tendedBy: Record<string, number>; shared: Shared }

export type Act = 'till' | 'plant' | 'water' | 'ripen' | 'reclear' | 'pick' | 'share'
export type Op = {
  opId: string
  act: Act
  i: number
  barId?: string
  line?: string
  crop?: unknown
  aligned?: string
  share?: Shared
}
export type Event = { seq: number; opId: string; actor: string; act: Act; i: number; at: string; cost: number; mint: number }
/** One mint the private rules would make. `recipient` is who receives it under the ruled rule (the planter); null when the crop has no recorded planter. */
export type Reward = { opId: string; act: Act; i: number; actor: string; amount: number; fromBarId?: string; recipient: string | null }
/** One block of three columns. `member` is who arrived into it; null once they left, until a newcomer takes it. */
export type Block = { member: string | null }

export type SharedFarm = {
  id: string
  version: number
  members: Member[]
  invites: Invite[]
  /** Blocks of ground in the order they were laid. Never removed, so slot ids stay put. At most MAX_MEMBERS. */
  blocks: Block[]
  field: F.Farm
  provenance: Record<string, Provenance>
  events: Event[]
  rewards: Reward[]
  /** Results already answered, by operation id, so a replay answers the same thing and writes nothing. */
  done: Record<string, { ok: boolean; why?: string; version: number }>
}

export type Out = { farm: SharedFarm; ok: boolean; why?: string; replay?: boolean }

const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x))
const no = (farm: SharedFarm, why: string): Out => ({ farm, ok: false, why })
const okId = (s: unknown): s is string => typeof s === 'string' && s.length > 0 && s.length <= 120

export const isMember = (farm: SharedFarm, playerId: string) => farm.members.some(m => m.playerId === playerId)
export const ownerOf = (farm: SharedFarm) => farm.members.find(m => m.role === 'owner')!.playerId

export function newSharedFarm(id: string, ownerId: string, now: string): SharedFarm {
  return {
    id, version: 0,
    members: [{ playerId: ownerId, role: 'owner', joinedAt: now }],
    invites: [],
    blocks: [{ member: ownerId }],
    field: { ...F.newFarm(), mana: UNCHARGED, firstEntryAt: now },
    provenance: {}, events: [], rewards: [], done: {},
  }
}

/** Columns the field has now: the base plus three for each block laid. 14 for one member, 26 for five, never more. */
export const columnsOf = (farm: SharedFarm) => BASE_COLS + BLOCK_COLS * farm.blocks.length
/** Slot ids run 0 to this, exclusive. Base ground is 0..120; block b (from 0) is 121 + 33b .. 153 + 33b. */
export const slotCountOf = (farm: SharedFarm) => BASE_SLOTS + BLOCK_SLOTS * farm.blocks.length
export const validSlot = (farm: SharedFarm, i: unknown): i is number => Number.isInteger(i) && (i as number) >= 0 && (i as number) < slotCountOf(farm)

/** Where a slot id sits now. The id never changes; the position is only for drawing. */
export function slotPos(i: number): { row: number; col: number; block: number | null } {
  if (i < BASE_SLOTS) return { row: Math.floor(i / BASE_COLS), col: i % BASE_COLS, block: null }
  const j = i - BASE_SLOTS, b = Math.floor(j / BLOCK_SLOTS), r = j % BLOCK_SLOTS
  return { row: Math.floor(r / BLOCK_COLS), col: BASE_COLS + b * BLOCK_COLS + (r % BLOCK_COLS), block: b }
}
/** The slot id at a position, or -1 when that column is not laid yet. */
export function slotAt(farm: SharedFarm, row: number, col: number): number {
  if (row < 0 || row >= ROWS || col < 0 || col >= columnsOf(farm)) return -1
  if (col < BASE_COLS) return row * BASE_COLS + col
  const b = Math.floor((col - BASE_COLS) / BLOCK_COLS)
  return BASE_SLOTS + b * BLOCK_SLOTS + row * BLOCK_COLS + ((col - BASE_COLS) % BLOCK_COLS)
}

/** The phone's jump control: one stop for the base ground and one for each member's block, with the column to scroll to and a first slot to select. */
export type JumpStop = { label: 'base' | 'member'; playerId: string | null; block: number | null; firstCol: number; lastCol: number; firstSlot: number }
export function jumpStops(farm: SharedFarm): JumpStop[] {
  const stops: JumpStop[] = [{ label: 'base', playerId: null, block: null, firstCol: 0, lastCol: BASE_COLS - 1, firstSlot: 0 }]
  farm.blocks.forEach((b, k) => stops.push({
    label: 'member', playerId: b.member, block: k,
    firstCol: BASE_COLS + k * BLOCK_COLS, lastCol: BASE_COLS + (k + 1) * BLOCK_COLS - 1, firstSlot: BASE_SLOTS + k * BLOCK_SLOTS,
  }))
  return stops
}

/** The ruled harvest rule: the planter receives the harvest and its vibeulon. An aligned act or a weed-clearing line mints for the one who did it. Change the harvest ruling here and nowhere else. */
export const rewardRecipient = (planter: string | undefined): string | null => planter || null

const bump = (f: SharedFarm) => { f.version += 1; return f }

/** The owner invites one player. Membership starts only when that player accepts. */
export function invite(farm: SharedFarm, by: string, playerId: string, on: string): Out {
  if (!okId(playerId)) return no(farm, 'Name who to invite')
  if (ownerOf(farm) !== by) return no(farm, 'Only the farm’s keeper invites')
  if (isMember(farm, playerId)) return no(farm, 'Already tends this farm')
  if (farm.invites.some(x => x.playerId === playerId && x.state === 'pending')) return no(farm, 'Already invited')
  if (farm.members.length >= MAX_MEMBERS) return no(farm, `Five tend this farm already`)
  const f = clone(farm)
  f.invites.push({ playerId, invitedBy: by, on, state: 'pending' })
  return { farm: bump(f), ok: true }
}

/** A newcomer takes the first vacated block, else a new block at the right edge. Five members never need a sixth block. */
function seat(f: SharedFarm, playerId: string) {
  const free = f.blocks.find(b => b.member === null)
  if (free) free.member = playerId
  else f.blocks.push({ member: playerId })
}

/** Only the invited player answers. Yes joins while there is room; the fifth member is the last. */
export function answer(farm: SharedFarm, playerId: string, yes: boolean, now: string): Out {
  const k = farm.invites.findIndex(x => x.playerId === playerId && x.state === 'pending')
  if (k < 0) return no(farm, 'No invitation waiting')
  const f = clone(farm)
  if (!yes) { f.invites[k].state = 'declined'; return { farm: bump(f), ok: true } }
  if (farm.members.length >= MAX_MEMBERS) return no(farm, 'Five tend this farm already')
  f.invites[k].state = 'accepted'
  f.members.push({ playerId, role: 'member', joinedAt: now })
  seat(f, playerId)
  return { farm: bump(f), ok: true }
}

/** A member leaves. Their crops stay with their provenance; nothing they planted is deleted. The keeper cannot leave. */
export function leave(farm: SharedFarm, playerId: string): Out {
  if (!isMember(farm, playerId)) return no(farm, 'Not a member')
  if (ownerOf(farm) === playerId) return no(farm, 'The keeper hands the farm on before leaving')
  const f = clone(farm)
  f.members = f.members.filter(m => m.playerId !== playerId)
  f.blocks.forEach(b => { if (b.member === playerId) b.member = null })
  return { farm: bump(f), ok: true }
}

/**
 * One act by one member. `expected` is the version the actor's screen was showing; a write against an old version is
 * refused with `stale`, and the caller reloads and tries again (the store does the same with a conditional update).
 */
export function act(farm: SharedFarm, actor: string, op: Op, now: string, today: string, expected?: number): Out {
  if (!okId(op?.opId)) return no(farm, 'Every act carries an operation id')
  const seen = farm.done[op.opId]
  if (seen) return { farm, ok: seen.ok, why: seen.why, replay: true }
  if (!isMember(farm, actor)) return no(farm, 'Only members tend this farm')
  if (expected !== undefined && expected !== farm.version) return no(farm, 'stale')

  if (!validSlot(farm, op.i)) return no(farm, 'That slot is off the field')
  const base = F.settle(farm.field, today)
  const k = String(op.i)
  const before = base.mana
  let r: F.Result
  if (op.act === 'share') {
    const p = farm.provenance[k]
    if (!p || !base.slots[k]?.plant) return no(farm, 'Nothing planted there')
    if (p.plantedBy !== actor) return no(farm, 'Only the planter shares what they wrote')
    const f = clone(farm)
    f.provenance[k].shared = { line: !!op.share?.line, notes: !!op.share?.notes, bar: !!op.share?.bar }
    return record(f, actor, op, now, 0, 0, true)
  }
  // The private verbs know slots 0..153 only. Run each on a scratch field where the target slot sits at key 0 and every
  // other slot is parked under a prefix, so the shared ids can pass 153 and the private farm stays untouched.
  const scratch = toScratch(base, k)
  switch (op.act) {
    case 'till': r = F.till(scratch, 0, now); break
    case 'plant': r = F.plant(scratch, 0, op.barId ?? '', op.line ?? '', now, today, op.crop); break
    case 'water': r = F.water(scratch, 0, op.aligned ? { aligned: op.aligned } : 'mana', today); break
    case 'ripen': r = F.ripen(scratch, 0, op.line ?? '', today); break
    case 'reclear': r = F.reclear(scratch, 0, op.line ?? '', today); break
    case 'pick': r = F.pick(scratch, 0, today); break
    default: return no(farm, 'Unknown act')
  }
  if (r.ok) r = { ...r, farm: fromScratch(r.farm, k) }
  if (!r.ok) {
    const f = clone(farm)
    f.done[op.opId] = { ok: false, why: r.why, version: f.version }
    return { farm: f, ok: false, why: r.why }
  }
  const f = clone(farm)
  f.field = { ...r.farm, mana: UNCHARGED }
  const cost = before - r.farm.mana
  if (op.act === 'plant') f.provenance[k] = { plantedBy: actor, tendedBy: {}, shared: {} }
  if ((op.act === 'water' || op.act === 'reclear' || op.act === 'ripen') && f.provenance[k]) {
    f.provenance[k].tendedBy[actor] = (f.provenance[k].tendedBy[actor] ?? 0) + 1
  }
  if (r.mint > 0) f.rewards.push({ opId: op.opId, act: op.act, i: op.i, actor, amount: r.mint, ...(r.harvest ? { fromBarId: r.harvest.fromBarId } : {}), recipient: op.act === 'pick' ? rewardRecipient(farm.provenance[k]?.plantedBy) : actor })
  if (op.act === 'pick') delete f.provenance[k]
  return record(f, actor, op, now, cost, r.mint, true)
}

const PARK = 's'
function toScratch(field: F.Farm, k: string): F.Farm {
  const slots: F.Farm['slots'] = {}
  for (const [id, s] of Object.entries(field.slots)) slots[id === k ? '0' : PARK + id] = s
  return { ...field, slots }
}
function fromScratch(scratch: F.Farm, k: string): F.Farm {
  const slots: F.Farm['slots'] = {}
  for (const [id, s] of Object.entries(scratch.slots)) slots[id === '0' ? k : id.slice(PARK.length)] = s
  return { ...scratch, slots }
}

function record(f: SharedFarm, actor: string, op: Op, now: string, cost: number, mint: number, ok: boolean): Out {
  f.events.push({ seq: f.events.length + 1, opId: op.opId, actor, act: op.act, i: op.i, at: now, cost, mint })
  bump(f)
  f.done[op.opId] = { ok, version: f.version }
  return { farm: f, ok }
}

/** What a member sees on one crop. Private writing shows only to its planter, or to all members once the planter shares it. */
export type CropView = {
  i: number
  state: F.Slot['state']
  crop: F.Plant['crop'] | null
  tendedDays: number
  growDays: number
  ripe: boolean
  plantedOn: string
  lastTendedOn: string | null
  plantedBy: string
  tendedBy: Record<string, number>
  line?: string
  notes?: F.Note[]
  barId?: string
  marks?: F.MarkKind[]
}

export function inspect(farm: SharedFarm, viewer: string, i: number, today: string): { ok: true; view: CropView } | { ok: false; why: string } {
  if (!isMember(farm, viewer)) return { ok: false, why: 'Only members see this farm' }
  const field = F.settle(farm.field, today)
  const s = field.slots[String(i)]
  if (!s?.plant) return { ok: false, why: 'Nothing planted there' }
  const p = s.plant
  const prov = farm.provenance[String(i)] ?? { plantedBy: '', tendedBy: {}, shared: {} }
  const mine = prov.plantedBy === viewer
  const view: CropView = {
    i, state: s.state, crop: p.crop ?? null, tendedDays: p.tendedDays, growDays: F.GROW_DAYS, ripe: p.ripe,
    plantedOn: p.plantedOn, lastTendedOn: p.lastTendedOn, plantedBy: prov.plantedBy, tendedBy: { ...prov.tendedBy },
  }
  if (mine || prov.shared.line) view.line = p.line
  if (mine || prov.shared.notes) view.notes = p.notes
  if (mine || prov.shared.bar) view.barId = p.barId
  if (p.marks?.length) view.marks = p.marks.map(m => m.kind)
  return { ok: true, view }
}

/** The farm as a member's screen gets it: the field with every crop redacted for that viewer. An outsider gets nothing. */
export function viewFor(farm: SharedFarm, viewer: string, today: string) {
  if (!isMember(farm, viewer)) return null
  const field = F.settle(farm.field, today)
  const crops: CropView[] = []
  for (const k of Object.keys(field.slots)) {
    const r = inspect(farm, viewer, Number(k), today)
    if (r.ok) crops.push(r.view)
  }
  const tilled = Object.entries(field.slots).filter(([, s]) => !s.plant).map(([k]) => Number(k))
  return { id: farm.id, version: farm.version, members: farm.members, cols: columnsOf(farm), rows: ROWS, blocks: farm.blocks, jump: jumpStops(farm), crops, tilled, events: farm.events }
}
