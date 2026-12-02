// First Tree: the isolated material-provenance ledger (store record first-tree-wake-up-001).
// Pure and deterministic: every transition takes a state and returns { state, ok, why, mint }. No clock, no network, no wallet.
// A proof, not the live farm. Every number in FIXTURE is NONCANON: exact costs, pacing, per-tree vs per-batch capacity,
// regeneration and trading are unresolved design authority (the record says so). `mint` is always 0: no swing, harvest
// or deposit mints anything, and the existing mana and mint rules in src/lib/between/farm.ts are not touched.

export const FIXTURE = Object.freeze({
  noncanon: true,
  treeYield: 4,        // timber one tree gives
  houseBill: { timber: 6 }, // greater than one tree's yield, so one tree cannot finish the house
  axeCapacityPerCultivation: 1,
  axeCapacityCap: 2,   // bounded
})

const clone = (s) => JSON.parse(JSON.stringify(s))
const refuse = (state, why) => ({ state, ok: false, why, mint: 0 })
const done = (state, extra = {}) => ({ state, ok: true, mint: 0, ...extra })
const words = (s) => (typeof s === 'string' ? s.trim().replace(/\s+/g, ' ') : '')

/** A fresh isolated world: a free tent, a farm with trees, one house plan with an authored intention. */
// `treeYield` and `requiredHits` are independent fixture parameters (Embodied Harvest 002). Left out, the world is the original
// First Tree proof: four timber from one contact. They are not balance and are not derived from the house bill.
export function newWorld({ ownerId = 'fixture-player', trees = ['tree-1', 'tree-2'], intention = '', questId = 'quest-first-hearth-fixture', recipeId = 'recipe-small-hall-fixture', treeYield = FIXTURE.treeYield, requiredHits = 1 } = {}) {
  if (!Number.isInteger(treeYield) || treeYield < 1 || !Number.isInteger(requiredHits) || requiredHits < 1) throw new Error('treeYield and requiredHits are whole numbers of at least 1')
  const t = {}
  for (const id of trees) t[id] = { id, ownerId, cultivated: false, harvested: false, evidenceIds: [], stock: treeYield, yield: treeYield, requiredHits, hits: 0, reserved: false }
  return {
    fixture: FIXTURE, ownerId, tent: { present: true }, trees: t,
    axe: { capacity: 0, earned: 0, spent: 0 },
    lots: [], lotSeq: 0,
    project: { id: 'house-plan-1', recipeId, questId, intention: words(intention), bill: { ...FIXTURE.houseBill }, deposits: [], deposited: 0, complete: false },
    keys: {}, events: [],
  }
}

function seen(state, key) { return key && state.keys[key] }
function remember(s, key, event) { if (key) s.keys[key] = true; s.events.push(event) }
function owns(state, actor) { return actor === state.ownerId }

/** The house plan needs a meaningful intention in the player's own words before cultivation or deposit. */
export function setIntention(state, actor, text, key) {
  if (!owns(state, actor)) return refuse(state, 'Not your plan')
  if (seen(state, key)) return done(state, { duplicate: true })
  const line = words(text)
  if (line.length < 8) return refuse(state, 'Say in your own words what the house is for')
  const s = clone(state); s.project.intention = line
  remember(s, key, { type: 'intention' })
  return done(s)
}

/**
 * The player approves an aligned cultivation action on one tree. Evidence names an existing move / Emotional Alchemy
 * record by id (no private words are copied in, nothing is claimed about how the player feels). It earns bounded axe
 * capacity, once per tree.
 */
export function cultivate(state, actor, treeId, evidence, key) {
  if (!owns(state, actor)) return refuse(state, 'Not your tree')
  if (seen(state, key)) return done(state, { duplicate: true })
  const tree = state.trees[treeId]
  if (!tree) return refuse(state, 'No such tree')
  if (tree.ownerId !== actor) return refuse(state, 'Not your tree')
  if (tree.cultivated) return refuse(state, 'Already cultivated')
  if (!state.project.intention) return refuse(state, 'Name what the house is for first')
  const ids = ['moveId', 'eaId', 'barId'].map((k) => evidence && evidence[k]).filter((v) => typeof v === 'string' && v.length > 0 && v.length <= 120)
  if (ids.length === 0) return refuse(state, 'Cultivation needs an aligned action to point at')
  const s = clone(state)
  s.trees[treeId].cultivated = true
  s.trees[treeId].evidenceIds = ids
  const gain = Math.min(FIXTURE.axeCapacityPerCultivation, FIXTURE.axeCapacityCap - s.axe.capacity)
  s.axe.capacity += gain; s.axe.earned += gain
  remember(s, key, { type: 'cultivate', treeId, evidenceIds: ids, capacityGained: gain })
  return done(s, { capacityGained: gain })
}

/** Embodied harvest: spends one unit of axe capacity per tree (noncanon) and writes one material lot with full lineage. */
export function harvest(state, actor, treeId, key) {
  if (!owns(state, actor)) return refuse(state, 'Not your tree')
  if (seen(state, key)) return done(state, { duplicate: true })
  const tree = state.trees[treeId]
  if (!tree) return refuse(state, 'No such tree')
  if (tree.ownerId !== actor) return refuse(state, 'Not your tree')
  if (tree.harvested) return refuse(state, 'This tree is already harvested')
  if (!tree.cultivated) return refuse(state, 'Cultivate the tree before the axe will serve')
  if (state.axe.capacity < 1) return refuse(state, 'No axe capacity earned')
  const s = clone(state)
  s.axe.capacity -= 1; s.axe.spent += 1
  s.trees[treeId].harvested = true
  const qty = s.trees[treeId].stock; s.trees[treeId].stock = 0
  s.lotSeq += 1
  const lot = { id: `lot-${s.lotSeq}`, kind: 'timber', treeId, ownerId: actor, quantity: qty, remaining: qty, evidenceIds: [...tree.evidenceIds], questId: s.project.questId, recipeId: s.project.recipeId }
  s.lots.push(lot)
  remember(s, key, { type: 'harvest', treeId, lotId: lot.id, quantity: qty })
  return done(s, { lot })
}

/**
 * Embodied Harvest 002: one accepted axe contact on a tree. The first accepted contact reserves the tree's one unit of axe
 * capacity (one earned entitlement buys the bounded run of contacts on this tree, not one per hit). Contacts 1 .. requiredHits-1
 * only add damage: no lot, the tree stands. Contact number requiredHits fells the tree and writes one lot of the tree's whole
 * yield. A contact on a felled tree, a repeated key, or a contact without capacity is refused and changes nothing.
 * Returns { hit, final, lot? } on success.
 */
export function strike(state, actor, treeId, key) {
  if (!owns(state, actor)) return refuse(state, 'Not your tree')
  if (seen(state, key)) return done(state, { duplicate: true })
  const tree = state.trees[treeId]
  if (!tree) return refuse(state, 'No such tree')
  if (tree.ownerId !== actor) return refuse(state, 'Not your tree')
  if (tree.harvested) return refuse(state, 'This tree is already felled')
  if (!tree.cultivated) return refuse(state, 'Cultivate the tree before the axe will serve')
  const need = tree.requiredHits ?? 1, hits = tree.hits ?? 0
  if (!tree.reserved && state.axe.capacity < 1) return refuse(state, 'No axe capacity earned')
  const s = clone(state), t = s.trees[treeId]
  if (!t.reserved) { s.axe.capacity -= 1; s.axe.spent += 1; t.reserved = true }
  t.hits = hits + 1
  if (t.hits < need) { remember(s, key, { type: 'strike', treeId, hit: t.hits, of: need }); return done(s, { hit: t.hits, final: false }) }
  t.harvested = true
  const qty = t.stock; t.stock = 0
  s.lotSeq += 1
  const lot = { id: `lot-${s.lotSeq}`, kind: 'timber', treeId, ownerId: actor, quantity: qty, remaining: qty, evidenceIds: [...t.evidenceIds], questId: s.project.questId, recipeId: s.project.recipeId, hits: t.hits }
  s.lots.push(lot)
  remember(s, key, { type: 'strike', treeId, hit: t.hits, of: need, final: true, lotId: lot.id, quantity: qty })
  return done(s, { hit: t.hits, final: true, lot })
}

/** Partial deposit of a lot into the house project. Persistent; refuses over-deposit, foreign lots and repeats. */
export function deposit(state, actor, lotId, quantity, key) {
  if (!owns(state, actor)) return refuse(state, 'Not your lot')
  if (seen(state, key)) return done(state, { duplicate: true })
  if (state.project.complete) return refuse(state, 'The house is finished')
  const lot = state.lots.find((l) => l.id === lotId)
  if (!lot) return refuse(state, 'No such lot')
  if (lot.ownerId !== actor) return refuse(state, 'Not your lot')
  if (!Number.isInteger(quantity) || quantity < 1) return refuse(state, 'Deposit a whole number of timber')
  if (quantity > lot.remaining) return refuse(state, 'The lot does not hold that much')
  const need = state.project.bill.timber - state.project.deposited
  if (quantity > need) return refuse(state, 'The house needs less than that')
  const s = clone(state)
  const l = s.lots.find((x) => x.id === lotId)
  l.remaining -= quantity
  s.project.deposited += quantity
  s.project.deposits.push({ lotId, quantity, treeId: l.treeId, evidenceIds: [...l.evidenceIds] })
  remember(s, key, { type: 'deposit', lotId, quantity })
  return done(s)
}

/** The house stands only when every unit of the bill has a lot behind it. */
export function complete(state, actor, key) {
  if (!owns(state, actor)) return refuse(state, 'Not your plan')
  if (seen(state, key)) return done(state, { duplicate: true })
  if (state.project.complete) return refuse(state, 'Already finished')
  if (state.project.deposited < state.project.bill.timber) return refuse(state, `Needs ${state.project.bill.timber - state.project.deposited} more timber`)
  const s = clone(state); s.project.complete = true
  remember(s, key, { type: 'complete' })
  return done(s)
}

/** Conservation: timber is neither made nor lost. Returns a list of broken invariants (empty = sound). */
export function audit(state) {
  const bad = []
  const harvested = Object.values(state.trees).filter((t) => t.harvested)
  const lotTotal = state.lots.reduce((n, l) => n + l.quantity, 0)
  if (lotTotal !== harvested.reduce((n, t) => n + (t.yield ?? state.fixture.treeYield), 0)) bad.push('lots do not equal harvested yield')
  for (const t of Object.values(state.trees)) {
    if ((t.hits ?? 0) > (t.requiredHits ?? 1)) bad.push(`${t.id} took more hits than it needs`)
    if (t.harvested && t.requiredHits != null && t.hits != null && t.hits > 0 && t.hits !== t.requiredHits) bad.push(`${t.id} fell without its hits`)
    if (!t.harvested && t.stock !== (t.yield ?? state.fixture.treeYield)) bad.push(`${t.id} lost timber while standing`)
  }
  const remaining = state.lots.reduce((n, l) => n + l.remaining, 0)
  if (lotTotal - remaining !== state.project.deposited) bad.push('deposits do not equal what left the lots')
  if (state.project.deposits.reduce((n, d) => n + d.quantity, 0) !== state.project.deposited) bad.push('deposit list does not sum')
  if (state.axe.earned - state.axe.spent !== state.axe.capacity) bad.push('axe capacity not conserved')
  if (state.project.deposited > state.project.bill.timber) bad.push('over-deposited')
  for (const d of state.project.deposits) {
    const lot = state.lots.find((l) => l.id === d.lotId)
    if (!lot) { bad.push(`deposit names missing ${d.lotId}`); continue }
    if (!state.trees[lot.treeId]?.harvested) bad.push(`${lot.id} has no harvested tree`)
    if (lot.evidenceIds.length === 0) bad.push(`${lot.id} has no evidence`)
  }
  return bad
}

/** Follow one deposited unit back: deposit -> lot -> tree -> evidence, quest and recipe. */
export function lineage(state) {
  return state.project.deposits.map((d) => {
    const lot = state.lots.find((l) => l.id === d.lotId)
    return { quantity: d.quantity, lotId: d.lotId, treeId: lot.treeId, ownerId: lot.ownerId, evidenceIds: lot.evidenceIds, questId: lot.questId, recipeId: lot.recipeId }
  })
}

export const save = (state) => JSON.stringify(state)
export const load = (text) => JSON.parse(text)
