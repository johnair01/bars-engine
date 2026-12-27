// Shared Cultivation Engine, Promotion 001 (store record shared-cultivation-promotion-implementation-001).
// One versioned, deterministic store every surface (First Tree, a test harness, later First Spark) reads and writes.
// Pure: every call takes a store and returns { ok, store, why, ... }. No clock, no network, no wallet, no language model.
// It sits on the existing contract: moves come from src/lib/quest-grammar/move-table.json (passed in, never copied),
// feelings and reservations follow src/lib/cultivation/contract/bar-cultivation.json. It adds no ledger of its own:
// `mints` here are SIMULATED links (policy 'simulated'), and `certs` are action certificates a surface reads to decide
// whether its own existing ledger (First Tree's material bill) may proceed.

import { PRACTICES, practiceFor, practicesForMove } from './registry.js'
import { feelingOf, elementsOf } from './feelings.js'

export const VERSION = '0.3.0-cardcraft-002'
// Store schema: v1 (Promotion 001) held q2/q4 as bare elements; v2 (Cardcraft 001) also takes exact feeling ids
// ('fire:stuck'). v3 (Cardcraft 002) adds private sessions per creation and a kept draft. load() upgrades v1 and v2
// saves in place without rewriting any answer, round or BAR, so nothing an old save holds is lost.
export const STORE_V = 3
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
  return { v: STORE_V, version: VERSION, rev: 0, ownerId, moveTable: slimTable(moveTable), creations: {}, bars: {}, mints: [], certs: [], quests: {}, campaigns: {}, keys: {}, seq: 0 }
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
    s.creations[id] = { id, parentId, ownerId: s.ownerId, title: t, visibility: 'private', status: 'open', barId, answers: {}, answered: [], unpacked: [], rounds: [], aligned: false, sessions: [], pendingDraft: null }
    if (parentId) note(s, parentId, 'child', { creationId: id })
    note(s, id, 'planted', {})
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
    note(s, id, 'answered', { q })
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
    c.rounds[c.rounds.length - 1].sessionId = note(s, id, 'round', { roundId })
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
    note(s, id, 'reported', { roundId })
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
    note(s, id, 'bar', { roundId: r.id, barId, mintId: r.mintId })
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
    note(s, id, 'certified', { certId: cert.id })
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

// ---- sessions (Cardcraft 002, record cultivation-session-quest-thread-001) ----
// A session is one sitting with a creation. It opens on the first thing the player does and ends only when they say
// "Done for now". Ending a session is not finishing a practice (saveBar) and not finishing a creation (closeCreation):
// the creation stays open, nothing is minted, nothing is certified. Events are ordered by the store's own counter, so
// the thread is chronological without a clock; a surface may pass `at` (its own time string) when the session ends.

const openSession = (c) => (c.sessions || []).find((x) => !x.endedSeq)

/** Record one event in the creation's open session, opening a session if none is open. Returns the session id. */
function note(s, creationId, kind, ref) {
  const c = s.creations[creationId]
  if (!c) return null
  if (!c.sessions) c.sessions = []
  let ss = openSession(c)
  if (!ss) { ss = { id: nextId(s, 'ss'), creationId, n: c.sessions.length + 1, openedSeq: s.seq, endedSeq: null, endedAt: null, events: [], synthesis: '', next: '' }; c.sessions.push(ss) }
  ss.events.push({ seq: ++s.seq, kind, ...ref })
  return ss.id
}

/** What is still in the player's hands: a practice started and not reported, or a reported round not yet kept or set aside. */
export function pendingOf(store, creationId) {
  const c = store.creations[creationId]
  if (!c) return []
  return c.rounds.filter((r) => r.status === 'practicing' || (r.status === 'reported' && r.outcome !== 'declined' && r.observation)).map((r) => ({ roundId: r.id, status: r.status, moveId: r.moveId }))
}

/**
 * "Done for now". Ends the open session of one creation. Idempotent: with no open session it answers ok, ended: false.
 * drafts: when a practice or an unkept reported round is pending the player must choose 'keep' or 'discard'; nothing is
 * chosen for them. 'keep' leaves the rounds as they are and stores the unsent words (`draft`) privately on the creation
 * so resume puts them back. 'discard' sets those rounds aside (status 'set_aside', words dropped). Saved BARs are never
 * touched. synthesis and next are optional, in the player's words, private. No mint, no certificate, no closing.
 */
export function endSession(store, actor, creationId, { drafts, draft = null, synthesis = '', next = '', at = null } = {}, key, expectedRev) {
  return mutate(store, actor, expectedRev, key, (s) => {
    const c = s.creations[creationId]
    if (!c) return { ok: false, why: 'No such creation' }
    const pend = pendingOf(s, creationId)
    const hasDraft = pend.length > 0 || (draft && Object.values(draft).some((x) => (Array.isArray(x) ? x.length : words(String(x ?? '')))))
    if (hasDraft && drafts !== 'keep' && drafts !== 'discard') return { ok: false, why: 'Keep the unfinished words, or let them go' }
    if (hasDraft && drafts === 'discard') {
      for (const r of c.rounds) if (pend.some((p) => p.roundId === r.id)) { r.status = 'set_aside'; r.observation = ''; r.feelings = { satisfied: [], dissatisfied: [] } }
      c.pendingDraft = null
    } else if (hasDraft) c.pendingDraft = draft ? clone(draft) : c.pendingDraft || null
    const ss = openSession(c)
    if (!ss) return { ok: true, ended: false }
    if (hasDraft) ss.events.push({ seq: ++s.seq, kind: drafts === 'keep' ? 'draft_kept' : 'draft_set_aside', roundIds: pend.map((p) => p.roundId) })
    ss.synthesis = words(synthesis).slice(0, 600)
    ss.next = words(next).slice(0, 200)
    ss.endedSeq = ++s.seq
    ss.endedAt = typeof at === 'string' ? at.slice(0, 40) : null
    return { ok: true, ended: true, sessionId: ss.id }
  })
}

/** Resume: the kept draft, read once by the surface and cleared by `takeDraft`. Nothing is replayed. */
export function takeDraft(store, actor, creationId, key, expectedRev) {
  return mutate(store, actor, expectedRev, key, (s) => {
    const c = s.creations[creationId]
    if (!c) return { ok: false, why: 'No such creation' }
    const draft = c.pendingDraft || null
    c.pendingDraft = null
    return { ok: true, draft }
  })
}

/** The private thread of one creation, in order. Owner only: anyone else gets nothing. Holds the player's words. */
export function threadFor(store, viewer, creationId) {
  if (viewer !== store.ownerId) return null
  const c = store.creations[creationId]
  if (!c) return null
  const inSession = new Set((c.sessions || []).flatMap((x) => x.events.filter((e) => e.roundId).map((e) => e.roundId)))
  const round = (id) => { const r = c.rounds.find((x) => x.id === id); return r ? { id: r.id, moveId: r.moveId, practiceId: r.practiceId, canonical: r.canonical, status: r.status, outcome: r.outcome, barId: r.barId, mintId: r.mintId, text: r.barId ? store.bars[r.barId].text : r.observation } : null }
  const earlier = c.rounds.filter((r) => !inSession.has(r.id)).map((r) => round(r.id))
  return {
    creation: { id: c.id, title: c.title, parentId: c.parentId, status: c.status, aligned: c.aligned },
    quest: c.questId ? { id: c.questId } : null,
    label: c.questId ? null : 'Unassigned creation thread',
    questDrafts: Object.values(store.quests || {}).filter((q) => q.creationId === c.id),
    earlier,
    sessions: (c.sessions || []).map((x) => ({ id: x.id, n: x.n, open: !x.endedSeq, endedAt: x.endedAt, synthesis: x.synthesis, next: x.next,
      events: x.events.map((e) => ({ ...e, round: e.roundId ? round(e.roundId) : null })) })),
    children: Object.values(store.creations).filter((x) => x.parentId === c.id).map((x) => ({ id: x.id, title: x.title, status: x.status })),
    next: [...(c.sessions || [])].reverse().find((x) => x.next)?.next || '',
    evidence: { certified: c.aligned, certIds: store.certs.filter((x) => x.creationId === c.id).map((x) => x.id) },
    pendingDraft: !!c.pendingDraft, pending: pendingOf(store, c.id),
  }
}

/** The "Done for now" preview of the open session: the intention, the moves played, the BARs kept and their simulated coins. */
export function sessionSummary(store, viewer, creationId) {
  const t = threadFor(store, viewer, creationId)
  if (!t) return null
  const c = store.creations[creationId]
  const ss = openSession(c)
  const evs = ss ? ss.events : []
  const roundIds = uniq(evs.filter((e) => e.roundId).map((e) => e.roundId))
  const rounds = roundIds.map((id) => c.rounds.find((r) => r.id === id)).filter(Boolean)
  return {
    intention: (c.answers.q1 || c.title),
    sessionId: ss ? ss.id : null, n: ss ? ss.n : (c.sessions || []).length,
    moves: rounds.map((r) => ({ roundId: r.id, moveId: r.moveId, practiceId: r.practiceId, status: r.status, outcome: r.outcome })),
    bars: rounds.filter((r) => r.barId).map((r) => ({ id: r.barId, text: store.bars[r.barId].text, moveId: r.moveId, mint: r.mintId ? store.mints.find((m) => m.id === r.mintId) : null })),
    pending: pendingOf(store, creationId),
    earlierBars: c.rounds.filter((r) => r.barId && !roundIds.includes(r.id)).length,
  }
}

// ---- quest drafts (Cardcraft 002 gate 2, record cultivation-to-campaign-bridge-001) ----
// A quest draft is the player's own explicit goal, made from BARs they kept. Its fields are the existing QuestProposal
// row's (prisma/schema.prisma: barId, campaignRef, title, description, domain, questType, completionConditions,
// emotionalAlchemy, reviewStatus) so the admin review and publish path in src/lib/bar-quest-generation can take it
// later; nothing here publishes, assigns, completes or mints. The five basic moves are PersonalMoveType
// (src/lib/quest-grammar/types.ts). A campaign here is the creation's group of related drafts: either a real campaign
// the surface passes in, or a local draft that says it is local. No campaign id is ever made up.
export const BASIC_MOVES = Object.freeze(['wakeUp', 'openUp', 'cleanUp', 'growUp', 'showUp'])
export const QUEST_SOURCES = Object.freeze(['opening', 'reservation', 'learning', 'aligned_action'])

const rootOf = (s, id) => { let c = s.creations[id]; for (let n = 0; c && c.parentId && n < 20; n++) c = s.creations[c.parentId]; return c }
const familyIds = (s, rootId) => { const out = [rootId]; for (let i = 0; i < out.length; i++) for (const c of Object.values(s.creations)) if (c.parentId === out[i]) out.push(c.id); return out }

/**
 * The player accepts one goal. confirm must be true. goal and criterion are their words; criterion is something another
 * person could see happen. sourceBarIds are BARs they kept inside this creation or its children. campaign: a real
 * context the surface verified ({ ref, label }) or null for the creation's local draft. relatesTo links a second quest to
 * one already drafted, without making it a step in a sequence.
 */
export function draftQuest(store, actor, creationId, { confirm, title, goal, criterion, moveType, domain = null, sourceKind, sourceBarIds = [], campaign = null, relatesTo = null } = {}, key, expectedRev) {
  return mutate(store, actor, expectedRev, key, (s) => {
    const c = s.creations[creationId]
    if (!c) return { ok: false, why: 'No such creation' }
    if (confirm !== true) return { ok: false, why: 'A quest starts with your explicit yes' }
    const g = words(goal), cr = words(criterion), t = words(title) || g.slice(0, 80)
    if (g.length < 3) return { ok: false, why: 'Say the goal in your own words' }
    if (cr.length < 3) return { ok: false, why: 'Say what someone could see happen when it is done' }
    if (!BASIC_MOVES.includes(moveType)) return { ok: false, why: 'Pick one of the five moves' }
    if (domain && !DOMAINS.includes(domain)) return { ok: false, why: 'Not an Allyship domain' }
    if (!QUEST_SOURCES.includes(sourceKind)) return { ok: false, why: 'Say where this quest came from' }
    const root = rootOf(s, creationId), fam = familyIds(s, root.id)
    const bars = uniq(sourceBarIds)
    if (!bars.length) return { ok: false, why: 'Pick at least one BAR this quest grows from' }
    if (bars.some((b) => !s.bars[b] || !fam.includes(s.bars[b].creationId))) return { ok: false, why: 'Only BARs you kept in this creation' }
    if (!s.quests) s.quests = {}
    if (!s.campaigns) s.campaigns = {}
    if (relatesTo && (!s.quests[relatesTo] || !fam.includes(s.quests[relatesTo].creationId))) return { ok: false, why: 'No such quest in this creation' }
    let ref
    if (campaign && campaign.ref) {
      ref = String(campaign.ref).slice(0, 80)
      if (!s.campaigns[ref]) s.campaigns[ref] = { ref, label: words(campaign.label) || ref, local: false, rootCreationId: root.id, questIds: [] }
    } else {
      ref = `local-draft:${root.id}`
      if (!s.campaigns[ref]) s.campaigns[ref] = { ref, label: `${root.title} (local draft)`, local: true, rootCreationId: root.id, questIds: [] }
    }
    const camp = s.campaigns[ref]
    const dupe = Object.values(s.quests).find((q) => q.campaignRef === ref && q.description.toLowerCase() === g.toLowerCase())
    if (dupe) return { ok: false, why: 'This campaign already holds that goal' }
    const id = nextId(s, 'qd')
    const moves = uniq(bars.map((b) => s.bars[b].moveId))
    s.quests[id] = {
      id, creationId, campaignRef: ref, title: t, description: g, completionConditions: [cr], domain, questType: null,
      moveType, sourceKind, sourceBarIds: bars, emotionalAlchemy: { moveIds: moves }, relatesTo: relatesTo ? [relatesTo] : [],
      reviewStatus: 'local_draft', status: 'draft', visibility: 'private', evidence: [],
    }
    camp.questIds.push(id)
    note(s, creationId, 'quest', { questId: id, campaignRef: ref })
    return { ok: true, questId: id, campaignRef: ref, local: camp.local }
  })
}

/** Change a draft's words or move. Only while it is a local draft. */
export function reviseQuest(store, actor, questId, patch = {}, key, expectedRev) {
  return mutate(store, actor, expectedRev, key, (s) => {
    const q = s.quests && s.quests[questId]
    if (!q) return { ok: false, why: 'No such quest' }
    if (q.reviewStatus !== 'local_draft') return { ok: false, why: 'Only a local draft changes here' }
    if (patch.goal !== undefined) { const g = words(patch.goal); if (g.length < 3) return { ok: false, why: 'Say the goal in your own words' }; q.description = g }
    if (patch.criterion !== undefined) { const cr = words(patch.criterion); if (cr.length < 3) return { ok: false, why: 'Say what someone could see happen when it is done' }; q.completionConditions = [cr] }
    if (patch.title !== undefined && words(patch.title)) q.title = words(patch.title)
    if (patch.moveType !== undefined) { if (!BASIC_MOVES.includes(patch.moveType)) return { ok: false, why: 'Pick one of the five moves' }; q.moveType = patch.moveType }
    note(s, q.creationId, 'quest_revised', { questId })
    return { ok: true }
  })
}

/** The creation's campaign graph: drafts in the order they were made, with their links. Owner only. */
export function campaignFor(store, viewer, creationId) {
  if (viewer !== store.ownerId) return null
  const root = rootOf(store, creationId)
  if (!root) return null
  const camps = Object.values(store.campaigns || {}).filter((x) => x.rootCreationId === root.id)
  return camps.map((x) => ({ ...x, quests: x.questIds.map((id) => store.quests[id]) }))
}

/** One draft as a QuestProposal row would hold it, for a hand-off to the server once an endpoint accepts one. Not sent. */
export function proposalRowOf(store, questId) {
  const q = store.quests && store.quests[questId]
  if (!q) return null
  const camp = store.campaigns[q.campaignRef]
  return { barId: q.sourceBarIds[0], campaignRef: camp && !camp.local ? q.campaignRef : null, playerId: store.ownerId, title: q.title, description: q.description,
    domain: q.domain, questType: q.questType, completionConditions: JSON.stringify(q.completionConditions), emotionalAlchemy: JSON.stringify({ ...q.emotionalAlchemy, moveType: q.moveType, sourceBarIds: q.sourceBarIds }), reviewStatus: 'pending' }
}

/** What anyone else, a log or the MCP may read: ids, elements, phases and outcomes. Never the player's words. */
export function publicView(store) {
  return {
    version: store.version, rev: store.rev,
    creations: Object.values(store.creations).map((c) => ({
      id: c.id, parentId: c.parentId, status: c.status, answered: c.answered, aligned: c.aligned,
      desired: elementsOf(c.answers.q2, 'satisfied'), current: elementsOf(c.answers.q4, 'dissatisfied'),
      rounds: c.rounds.map((r) => ({ id: r.id, moveId: r.moveId, practiceId: r.practiceId, canonical: r.canonical, status: r.status, outcome: r.outcome, states: r.states, barId: r.barId, mintId: r.mintId })),
      sessions: (c.sessions || []).map((x) => ({ id: x.id, n: x.n, open: !x.endedSeq, events: x.events.map((e) => ({ seq: e.seq, kind: e.kind, roundId: e.roundId, barId: e.barId, mintId: e.mintId, creationId: e.creationId, q: e.q, certId: e.certId })) })),
    })),
    questDrafts: Object.values(store.quests || {}).map((q) => ({ id: q.id, creationId: q.creationId, campaignRef: q.campaignRef, moveType: q.moveType, sourceBarIds: q.sourceBarIds, relatesTo: q.relatesTo, status: q.status })),
    simulatedMints: store.mints.map((m) => ({ id: m.id, originId: m.originId, barId: m.barId, amount: m.amount, simulated: true })),
  }
}

export const save = (store) => JSON.stringify(store)
export function load(text, ownerId) {
  const s = JSON.parse(text)
  if (!s || ![1, 2, STORE_V].includes(s.v) || s.ownerId !== ownerId) throw new Error('Not your save')
  return migrateV2(s.v === 1 ? migrateV1(s) : s)
}

/** v2 to v3: each creation gains an empty session list and no kept draft. Rounds played before sessions existed stay
 *  where they are; the thread shows them as earlier, outside any session, and no session is invented for them. */
export function migrateV2(old) {
  if (old.v === STORE_V) return old
  const s = clone(old)
  for (const c of Object.values(s.creations)) { if (!c.sessions) c.sessions = []; if (c.pendingDraft === undefined) c.pendingDraft = null }
  if (!s.quests) s.quests = {}
  if (!s.campaigns) s.campaigns = {}
  s.v = STORE_V; s.migratedFrom = old.migratedFrom ? { ...old.migratedFrom, via: 2 } : { v: 2, version: old.version }; s.version = VERSION
  return s
}

/** v1 to v2: bare-element answers stay as they are (feelingOf reads them with the labels the v1 card showed); each
 *  reported round gains the `feelings` field from its element states. Nothing is dropped and no exact word is guessed. */
export function migrateV1(old) {
  const s = clone(old)
  for (const c of Object.values(s.creations)) for (const r of c.rounds) if (!r.feelings) r.feelings = { satisfied: [...((r.states && r.states.satisfied) || [])], dissatisfied: [...((r.states && r.states.dissatisfied) || [])] }
  s.v = 2; s.migratedFrom = { v: 1, version: old.version }
  return s
}

export { PRACTICES }
