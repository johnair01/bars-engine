// Shared Cultivation Engine, Promotion 001 (store record shared-cultivation-promotion-implementation-001).
// One versioned, deterministic store every surface (First Tree, a test harness, later First Spark) reads and writes.
// Pure: every call takes a store and returns { ok, store, why, ... }. No clock, no network, no wallet, no language model.
// It sits on the existing contract: moves come from src/lib/quest-grammar/move-table.json (passed in, never copied),
// feelings and reservations follow src/lib/cultivation/contract/bar-cultivation.json. It adds no ledger of its own:
// `mints` here are SIMULATED links (policy 'simulated'), and `certs` are action certificates a surface reads to decide
// whether its own existing ledger (First Tree's material bill) may proceed.

import { PRACTICES, practiceFor, practicesForMove } from './registry.js'
import { feelingOf, elementsOf } from './feelings.js'

export const VERSION = '0.2.0-cardcraft-001'
// Store schema: v1 (Promotion 001) held q2/q4 as bare elements; v2 (Cardcraft 001) also takes exact feeling ids
// ('fire:stuck'). load() upgrades a v1 save in place without rewriting any answer, so nothing an old save holds is lost.
export const STORE_V = 2
export const ELEMENTS = Object.freeze(['wood', 'fire', 'earth', 'metal', 'water'])
export const DOMAINS = Object.freeze(['SKILLFUL_ORGANIZING', 'RAISE_AWARENESS', 'DIRECT_ACTION', 'GATHERING_RESOURCES'])
export const OUTCOMES = Object.freeze(['shift_confirmed', 'partial', 'no_shift', 'declined'])
export const RESERVATIONS = Object.freeze(['not_good_enough', 'not_worthy', 'dont_belong', 'insignificant', 'not_ready', 'not_capable'])
export const QUESTIONS = Object.freeze(['q1', 'q2', 'q3', 'q4', 'q5', 'q6'])

const clone = (s) => JSON.parse(JSON.stringify(s))
const words = (s) => (typeof s === 'string' ? s.trim().replace(/\s+/g, ' ') : '')
const refuse = (store, why) => ({ ok: false, store, why })
const uniq = (a) => [...new Set(a)]

export function newStore({ ownerId, moveTable }) {
  if (!ownerId) throw new Error('ownerId required')
  return { v: STORE_V, version: VERSION, rev: 0, ownerId, moveTable: slimTable(moveTable), creations: {}, bars: {}, mints: [], certs: [], keys: {}, seq: 0 }
}

// Only what the resolver needs from the table, so a saved store stays small.
function slimTable(t) {
  const el = Object.fromEntries(t.channels.map((c) => [c.id, c.element]))
  return { version: t.version, moves: t.moves.map((m) => ({ id: m.id, name: m.name, family: m.family, from: el[m.from], to: el[m.to] })) }
}

// ---- guards: owner, revision, retry key. Every mutation goes through `mutate`. ----
function mutate(store, actor, expectedRev, key, fn) {
  if (actor !== store.ownerId) return refuse(store, 'Not your cultivation')
  if (key && store.keys[key]) return { ok: true, store, duplicate: true }
  if (expectedRev !== undefined && expectedRev !== store.rev) return refuse(store, 'Stale: reload before changing this')
  const s = clone(store)
  const r = fn(s)
  if (!r.ok) return refuse(store, r.why)
  s.rev += 1
  if (key) s.keys[key] = s.rev
  return { ...r, ok: true, store: s }
}

const nextId = (s, p) => `${p}-${++s.seq}`

/** Begin a creation. `parentId` links a child to its parent; the parent stays open. Inherited answers are copied as defaults, editable. */
export function createCreation(store, actor, { title, parentId = null, barId = null } = {}, key, expectedRev) {
  return mutate(store, actor, expectedRev, key, (s) => {
    const t = words(title)
    if (t.length < 3) return { ok: false, why: 'Name the creation in your own words' }
    if (parentId && !s.creations[parentId]) return { ok: false, why: 'No such parent creation' }
    const id = nextId(s, 'cr')
    s.creations[id] = { id, parentId, ownerId: s.ownerId, title: t, visibility: 'private', status: 'open', barId, answers: {}, answered: [], unpacked: [], rounds: [], aligned: false }
    return { ok: true, id }
  })
}

/** What a creation shows for each question: its own answer, else the nearest ancestor's (marked inherited). */
export function effectiveAnswers(store, id) {
  const out = {}
  const chain = []
  for (let c = store.creations[id], n = 0; c && n < 20; c = c.parentId ? store.creations[c.parentId] : null, n++) chain.push(c)
  for (const q of QUESTIONS) {
    const holder = chain.find((c) => c.answers[q] !== undefined)
    if (holder) out[q] = { value: holder.answers[q], inherited: holder.id !== id, from: holder.id }
  }
  return out
}

/** Selective unpacking: the player picks which questions to open now. No mandatory order. */
export function unpack(store, actor, id, questions, key, expectedRev) {
  return mutate(store, actor, expectedRev, key, (s) => {
    const c = s.creations[id]
    if (!c) return { ok: false, why: 'No such creation' }
    if (!Array.isArray(questions) || questions.length === 0 || questions.some((q) => !QUESTIONS.includes(q))) return { ok: false, why: 'Pick questions from q1 to q6' }
    c.unpacked = uniq([...c.unpacked, ...questions]).sort()
    return { ok: true }
  })
}

/** Answer one question. q1 q3 free text; q2 q4 element lists (q4 may hold several, mixed feelings allowed); q5 per-feeling text; q6 reservations or 'none'; q3 may carry domains. */
export function answer(store, actor, id, q, value, key, expectedRev) {
  return mutate(store, actor, expectedRev, key, (s) => {
    const c = s.creations[id]
    if (!c) return { ok: false, why: 'No such creation' }
    if (!QUESTIONS.includes(q)) return { ok: false, why: 'Not a question' }
    let v
    if (q === 'q1') { v = words(value); if (!v) return { ok: false, why: 'An answer in your own words is needed' } }
    else if (q === 'q3') {
      const text = words(value && value.text)
      const primary = value && value.primaryDomain ? value.primaryDomain : null
      const support = uniq((value && value.supportDomains) || [])
      if (primary && !DOMAINS.includes(primary)) return { ok: false, why: 'Not an Allyship domain' }
      if (support.some((d) => !DOMAINS.includes(d))) return { ok: false, why: 'Not an Allyship domain' }
      if (primary && support.includes(primary)) return { ok: false, why: 'The primary domain is not also support' }
      if (!text && !primary) return { ok: false, why: 'Say what life is like now, or confirm a domain' }
      v = { text, primaryDomain: primary, supportDomains: support, domainConfirmed: !!primary }
    }
    else if (q === 'q2' || q === 'q4') {
      // Exact feeling ids ('metal:overwhelmed') or, as in v1, bare elements. The pick is kept as given; the element is derived.
      const state = q === 'q2' ? 'satisfied' : 'dissatisfied'
      const list = uniq(Array.isArray(value) ? value : [])
      if (!list.length || list.some((e) => !feelingOf(e, state))) return { ok: false, why: 'Pick one or more feelings' }
      v = list
    } else if (q === 'q5') {
      const eff = effectiveElementKeys(s, id, q, null)
      const bad = Object.keys(value || {}).find((k) => !eff.includes(k))
      if (bad) return { ok: false, why: `${bad} is not a feeling you chose` }
      v = { ...(c.answers.q5 || {}), ...Object.fromEntries(Object.entries(value || {}).map(([k, t]) => [k, words(t)])) }
    } else {
      if (value !== 'none' && (!Array.isArray(value) || value.some((r) => !RESERVATIONS.includes(r)))) return { ok: false, why: 'Not one of the six reservations' }
      v = value === 'none' ? 'none' : uniq(value)
    }
    c.answers[q] = v
    c.answered = uniq([...c.answered, q]).sort()
    c.unpacked = uniq([...c.unpacked, q]).sort()
    return { ok: true }
  })
}

function effectiveElementKeys(s, id) {
  const e = effectiveAnswers(s, id)
  // One q5 key per chosen feeling, so two feelings of one element each get their own perceived object.
  return [...((e.q2 && e.q2.value) || []).map((x) => `satisfied:${x}`), ...((e.q4 && e.q4.value) || []).map((x) => `dissatisfied:${x}`)]
}

/** The canonical resolver: moves that start in a felt dissatisfaction (q4) and land in a wanted satisfaction (q2). Deterministic order. */
export function availableMoves(store, id) {
  const e = effectiveAnswers(store, id)
  const current = elementsOf(e.q4 && e.q4.value, 'dissatisfied')
  const desired = elementsOf(e.q2 && e.q2.value, 'satisfied')
  const order = { generative: 0, transcend: 1, control: 2 }
  const out = []
  for (const toward of desired) {
    const hits = store.moveTable.moves.filter((m) => m.to === toward && current.includes(m.from))
      .sort((a, b) => order[a.family] - order[b.family] || current.indexOf(a.from) - current.indexOf(b.from))
    for (const m of hits) if (!out.some((o) => o.id === m.id)) out.push({ ...m, practices: practicesForMove(m.id).map((p) => ({ id: p.id, canonical: p.canonical, available: p.available })) })
  }
  return out
}

/** Begin a practice round. A missing practice is honestly unavailable; nothing is generated as canon. */
export function startRound(store, actor, id, moveId, practiceId, key, expectedRev) {
  return mutate(store, actor, expectedRev, key, (s) => {
    const c = s.creations[id]
    if (!c) return { ok: false, why: 'No such creation' }
    if (c.status !== 'open') return { ok: false, why: 'This creation is closed' }
    if (!availableMoves(s, id).some((m) => m.id === moveId)) return { ok: false, why: 'That move does not start from a feeling you named and land on one you want' }
    const p = practiceId ? practiceFor(practiceId) : practicesForMove(moveId).find((x) => x.canonical)
    if (!p) return { ok: false, why: 'No such practice' }
    if (!p.available) return { ok: false, why: `Practice unavailable: ${p.unavailable}` }
    if (p.move !== moveId) return { ok: false, why: 'No such practice for that move' }
    if (c.rounds.some((r) => r.status === 'practicing')) return { ok: false, why: 'Finish the practice in hand first' }
    const roundId = nextId(s, 'rd')
    c.rounds.push({ id: roundId, moveId, practiceId: p.id, canonical: p.canonical, fixture: p.fixture, status: 'practicing', prompt: p.prompt, observation: '', states: { satisfied: [], dissatisfied: [] }, feelings: { satisfied: [], dissatisfied: [] }, outcome: null, barId: null, mintId: null })
    return { ok: true, roundId, prompt: p.prompt, practice: { id: p.id, canonical: p.canonical, experimental: !p.canonical, version: p.version, source: p.source } }
  })
}

/** The player reports what they actually noticed. Mixed states are kept as they are; nothing is forced to shift. */
export function report(store, actor, id, roundId, { observation, satisfied = [], dissatisfied = [], outcome }, key, expectedRev) {
  return mutate(store, actor, expectedRev, key, (s) => {
    const c = s.creations[id]
    const r = c && c.rounds.find((x) => x.id === roundId)
    if (!r) return { ok: false, why: 'No such round' }
    if (r.status !== 'practicing') return { ok: false, why: 'This round is already reported' }
    if (!OUTCOMES.includes(outcome)) return { ok: false, why: 'Say whether something moved: yes, a little, no, or rather not say' }
    const text = words(observation)
    if (outcome !== 'declined' && !text) return { ok: false, why: 'Say what you noticed, in your own words' }
    if (satisfied.some((e) => !feelingOf(e, 'satisfied')) || dissatisfied.some((e) => !feelingOf(e, 'dissatisfied'))) return { ok: false, why: 'Not a feeling' }
    r.observation = outcome === 'declined' ? '' : text
    // Mixed states stay mixed: exact feelings as picked, plus the elements they stand on.
    r.states = { satisfied: elementsOf(satisfied, 'satisfied'), dissatisfied: elementsOf(dissatisfied, 'dissatisfied') }
    r.feelings = outcome === 'declined' ? { satisfied: [], dissatisfied: [] } : { satisfied: uniq(satisfied), dissatisfied: uniq(dissatisfied) }
    r.outcome = outcome
    r.status = 'reported'
    return { ok: true }
  })
}

/** Explicit BAR save. Only on the player's say, only for a reported round that has words, once per round. No decline, no auto-save. */
export function saveBar(store, actor, id, roundId, { confirm, text } = {}, key, expectedRev) {
  return mutate(store, actor, expectedRev, key, (s) => {
    const c = s.creations[id]
    const r = c && c.rounds.find((x) => x.id === roundId)
    if (!r) return { ok: false, why: 'No such round' }
    if (confirm !== true) return { ok: false, why: 'Saving a BAR needs your explicit yes' }
    if (r.status !== 'reported') return { ok: false, why: r.status === 'saved' ? 'This round already has its BAR' : 'Report the practice first' }
    if (r.outcome === 'declined' || !r.observation) return { ok: false, why: 'Nothing to save: you chose not to say' }
    // The BAR is editable before it is saved: the player's own edit replaces the observation; an empty edit keeps it.
    if (words(text)) r.observation = words(text)
    const barId = `bar-${s.ownerId}-${r.id}`
    if (s.bars[barId]) return { ok: false, why: 'This round already has its BAR' }
    s.bars[barId] = { id: barId, kind: 'reflection', ownerId: s.ownerId, creationId: id, roundId: r.id, moveId: r.moveId, practiceId: r.practiceId, text: r.observation, outcome: r.outcome, feelings: r.feelings || r.states, visibility: 'private' }
    r.barId = barId
    r.status = 'saved'
    // Simulated linked mint: one per eligible confirmed fixture round. No wallet is touched; the id is stable so a replay cannot double it.
    const eligible = r.fixture === true && r.outcome === 'shift_confirmed'
    let mint = null
    if (eligible) {
      const originId = `sim-mint:${s.ownerId}:${r.id}`
      if (!s.mints.some((m) => m.originId === originId)) {
        mint = { id: nextId(s, 'sm'), originId, barId, creationId: id, roundId: r.id, amount: 1, simulated: true, wallet: null }
        s.mints.push(mint); r.mintId = mint.id
      }
    }
    return { ok: true, barId, mint }
  })
}

/** Aligned action certification is separate from insight. A surface asks for it explicitly; only a certificate lets that surface's own ledger earn capacity. */
export function certifyAction(store, actor, id, { actionRef, confirm }, key, expectedRev) {
  return mutate(store, actor, expectedRev, key, (s) => {
    const c = s.creations[id]
    if (!c) return { ok: false, why: 'No such creation' }
    if (confirm !== true) return { ok: false, why: 'Certifying an action needs your explicit yes' }
    const ref = words(actionRef)
    if (!ref || ref.length > 120) return { ok: false, why: 'Name the action you took' }
    if (!c.rounds.some((r) => r.status === 'saved' || r.status === 'reported')) return { ok: false, why: 'Cultivate at least one round first' }
    const cert = { id: nextId(s, 'ct'), creationId: id, actionRef: ref, roundIds: c.rounds.filter((r) => r.status === 'saved' || r.status === 'reported').map((r) => r.id) }
    s.certs.push(cert)
    c.aligned = true
    return { ok: true, cert }
  })
}

/** Evidence references a surface may pass to its own ledger: ids only, never words. Empty until an action is certified. */
export function evidenceFor(store, id) {
  const c = store.creations[id]
  if (!c) return null
  const cert = store.certs.filter((x) => x.creationId === id).slice(-1)[0]
  if (!cert) return null
  const saved = c.rounds.filter((r) => r.barId)
  const last = saved.slice(-1)[0] || c.rounds.slice(-1)[0]
  return { moveId: last.moveId, eaId: `${last.practiceId}:${last.id}`, barId: last.barId || `unsaved:${last.id}`, certId: cert.id }
}

/** Return to the world: the parent stays open. Closing a creation is its own explicit act and never follows from insight. */
export function closeCreation(store, actor, id, { confirm }, key, expectedRev) {
  return mutate(store, actor, expectedRev, key, (s) => {
    const c = s.creations[id]
    if (!c) return { ok: false, why: 'No such creation' }
    if (confirm !== true) return { ok: false, why: 'Closing needs your explicit yes' }
    if (!c.aligned) return { ok: false, why: 'A creation closes after an aligned action is certified, not from insight alone' }
    c.status = 'closed'
    return { ok: true }
  })
}

/** What anyone else, a log or the MCP may read: ids, elements, phases and outcomes. Never the player's words. */
export function publicView(store) {
  return {
    version: store.version, rev: store.rev,
    creations: Object.values(store.creations).map((c) => ({
      id: c.id, parentId: c.parentId, status: c.status, answered: c.answered, aligned: c.aligned,
      desired: elementsOf(c.answers.q2, 'satisfied'), current: elementsOf(c.answers.q4, 'dissatisfied'),
      rounds: c.rounds.map((r) => ({ id: r.id, moveId: r.moveId, practiceId: r.practiceId, canonical: r.canonical, status: r.status, outcome: r.outcome, states: r.states, barId: r.barId, mintId: r.mintId })),
    })),
    simulatedMints: store.mints.map((m) => ({ id: m.id, originId: m.originId, barId: m.barId, amount: m.amount, simulated: true })),
  }
}

export const save = (store) => JSON.stringify(store)
export function load(text, ownerId) {
  const s = JSON.parse(text)
  if (!s || (s.v !== 1 && s.v !== STORE_V) || s.ownerId !== ownerId) throw new Error('Not your save')
  return s.v === 1 ? migrateV1(s) : s
}

/** v1 to v2: bare-element answers stay as they are (feelingOf reads them with the labels the v1 card showed); each
 *  reported round gains the `feelings` field from its element states. Nothing is dropped and no exact word is guessed. */
export function migrateV1(old) {
  const s = clone(old)
  for (const c of Object.values(s.creations)) for (const r of c.rounds) if (!r.feelings) r.feelings = { satisfied: [...((r.states && r.states.satisfied) || [])], dissatisfied: [...((r.states && r.states.dissatisfied) || [])] }
  s.v = STORE_V; s.migratedFrom = { v: 1, version: old.version }
  return s
}

export { PRACTICES }
