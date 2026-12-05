// Dreamsmith 001 reference trace. Run: npx tsx .specify/specs/dreamsmith-001/reference-trace.ts
// A pure, deterministic model of the branching recursive cultivation graph the spec describes.
// It is a reference, not production code: nothing here is imported by src/, no model is called,
// no database or network is touched. It reads two real modules to prove compatibility:
// the OAG2 claim decoder (historical claims) and the quest-grammar lexicon (ambiguous Joy words).
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { decodeClaimCode, SATISFIED_SENTENCES } from '../../../src/lib/ontology-game/claim-code'
import { KEYWORD_CHANNEL } from '../../../src/lib/quest-grammar/lexicon'

const sha = (x: unknown) => createHash('sha256').update(JSON.stringify(x)).digest('hex').slice(0, 12)

// ---------------------------------------------------------------- shared ontology (versioned)
// Copied from content/ontology-game/game.jsx at 366da5a (shengCycle, keCycle, routingTable) and
// src/lib/alchemy/alchemy-graph.ts (polarity labels). Neutral Metal is Fear, whose job is threat
// detection (ticket cmx6t731e). The satisfied EXPRESSION is a separate list from (channel, polarity):
// Wonder is the claim spec's name; Excitement is a candidate the player may confirm instead or as well.
type Channel = 'anger' | 'fear' | 'sadness' | 'joy' | 'neutrality'
type Polarity = 'dissatisfied' | 'neutral' | 'satisfied'
const LENSES = ['magenta', 'red', 'amber', 'orange', 'green', 'teal'] as const
type Lens = (typeof LENSES)[number]
// GM face operations are a different axis from altitude lenses. A shared colour never merges them.
const GM_OPERATIONS = ['shaman', 'challenger', 'regent', 'architect', 'diplomat', 'sage'] as const

const ONTOLOGY_V1 = {
  id: 'dreamsmith-ontology',
  version: 1,
  sheng: { joy: 'anger', anger: 'neutrality', neutrality: 'fear', fear: 'sadness', sadness: 'joy' } as Record<Channel, Channel>,
  ke: { joy: 'neutrality', anger: 'fear', neutrality: 'sadness', fear: 'joy', sadness: 'anger' } as Record<Channel, Channel>,
  routing: {
    sheng: { dissatisfied: 'neutral', neutral: 'satisfied', satisfied: 'satisfied' },
    ke: { dissatisfied: 'dissatisfied', neutral: 'dissatisfied', satisfied: 'satisfied' },
  } as Record<'sheng' | 'ke', Record<Polarity, Polarity>>,
  polarityLabel: { fear: { dissatisfied: 'anxiety', neutral: 'fear', satisfied: null } } as Record<string, Record<Polarity, string | null>>,
  satisfiedExpressions: {
    fear: [
      { name: 'wonder', standing: 'named in the claim spec and the Metal stems' },
      { name: 'excitement', standing: 'candidate; legacy in alchemy-graph, unpacking-walk, crops' },
    ],
  } as Record<string, { name: string; standing: string }[]>,
}

// ---------------------------------------------------------------- recipe (versioned)
// Nodes follow the game's phases. The junction is phase6 plus the multiplicity check.
type Branch = 'flow-forward' | 'tempering' | 'go-deeper' | 'branch-new' | 'revisit' | 'complete'
const RECIPE_V1 = {
  id: 'dreamsmith-recipe',
  version: 1,
  nodes: ['locate', 'channel', 'lens', 'belief', 'hold', 'confirm', 'name', 'harvest', 'junction', 'done'] as const,
  base: { 'flow-forward': 3, tempering: 2, 'go-deeper': 2, 'branch-new': 1, revisit: 1, complete: 0 } as Record<Branch, number>,
  stems: SATISFIED_SENTENCES as Record<string, Record<string, string>>,
  dissatisfied: {
    fear: { magenta: 'I reached for connection and the field went cold, like presence itself just ruptured.' },
  } as Record<string, Record<string, string>>,
  alternates: {} as Record<string, string[]>,
}
type Recipe = typeof RECIPE_V1

// ---------------------------------------------------------------- player priors (private)
type PriorKind = 'claim' | 'awareness' | 'experience' | 'insight'
type Prior = {
  id: string
  kind: PriorKind
  status: 'proposed' | 'confirmed'
  channel: Channel
  lens?: Lens
  named?: Lens // claim only: the altitude sentence the player pressed
  outcome: 'satisfied' | 'unresolved' // a harvested BAR may stay unresolved; a claim is always satisfied
  expression?: { wonder: boolean; excitement: boolean } // either, both or neither, by player confirmation
  words?: string // private; never leaves the device or reaches an admin view
  legacyTitle?: string
}
const confirmed = (ps: Prior[]) => ps.filter((p) => p.status === 'confirmed')

// ---------------------------------------------------------------- state and transition
type Frame = { channel: Channel; lens: Lens | null; endState: Polarity | null; depth: number }
type State = { node: string; frame: Frame; stack: Frame[]; paused: string | null; log: string[] }
type Input =
  | { t: 'channel'; channel: Channel }
  | { t: 'lens'; lens: Lens }
  | { t: 'hold'; shifted: boolean }
  | { t: 'confirm'; endState: Polarity }
  | { t: 'name'; named: Lens | null }
  | { t: 'harvest'; kind: Exclude<PriorKind, 'claim'> | null }
  | { t: 'branch'; branch: Branch; target?: Channel }
  | { t: 'pause' }
  | { t: 'resume' }
type Ctx = { ontology: typeof ONTOLOGY_V1; recipe: Recipe; priors: Prior[]; injector: Injector | null; captures: Capture[] }

// Draft ranking rule for review (not canon): a branch's base weight, plus 2 for each confirmed
// unresolved harvest BAR in its target channel, plus 1 when that channel holds no confirmed claim.
// Ties break by branch name. Proposed priors never count.
function targets(ctx: Ctx, f: Frame): Partial<Record<Branch, Channel>> {
  return { 'flow-forward': ctx.ontology.sheng[f.channel], tempering: ctx.ontology.ke[f.channel], 'go-deeper': f.channel }
}
export function rankBranches(ctx: Ctx, s: State): { branch: Branch; target: Channel | null; score: number }[] {
  const ps = confirmed(ctx.priors)
  const t = targets(ctx, s.frame)
  const out: { branch: Branch; target: Channel | null; score: number }[] = []
  const unresolved = ps.filter((p) => p.kind !== 'claim' && p.outcome === 'unresolved')
  const revisitTarget = unresolved.map((p) => p.channel).filter((c) => c !== s.frame.channel).sort()[0] ?? null
  for (const b of Object.keys(ctx.recipe.base).sort() as Branch[]) {
    if (b === 'revisit' && !revisitTarget) continue // eligible only with a confirmed unresolved prior elsewhere
    if (b === 'go-deeper' && s.frame.depth >= 2) continue // recursion bound
    const target = b === 'revisit' ? revisitTarget : b === 'complete' || b === 'branch-new' ? null : t[b] ?? null
    let score = ctx.recipe.base[b]
    if (target) {
      score += 2 * unresolved.filter((p) => p.channel === target).length
      if (!ps.some((p) => p.kind === 'claim' && p.channel === target)) score += 1
    }
    out.push({ branch: b, target, score })
  }
  return out.sort((a, b) => b.score - a.score || a.branch.localeCompare(b.branch))
}

export function step(ctx: Ctx, s: State, i: Input): State {
  const log = (e: string) => [...s.log, e]
  if (s.paused && i.t !== 'resume') throw new Error('paused: only resume continues')
  if (i.t === 'pause') return { ...s, paused: s.node, log: log(`pause@${s.node}`) }
  if (i.t === 'resume') return { ...s, paused: null, log: log(`resume@${s.paused}`) }
  const f = s.frame
  switch (s.node) {
    case 'locate':
    case 'channel':
      if (i.t !== 'channel') break
      return { ...s, node: 'lens', frame: { ...f, channel: i.channel }, log: log(`channel:${i.channel}`) }
    case 'lens':
      if (i.t !== 'lens') break
      return { ...s, node: 'hold', frame: { ...f, lens: i.lens }, log: log(`lens:${i.lens}|belief:${beliefText(ctx, f.channel, i.lens)}`) }
    case 'hold':
      if (i.t !== 'hold') break
      return { ...s, node: i.shifted ? 'confirm' : 'hold', log: log(`shifted:${i.shifted}`) }
    case 'confirm':
      if (i.t !== 'confirm') break
      return { ...s, node: i.endState === 'satisfied' ? 'name' : 'harvest', frame: { ...f, endState: i.endState }, log: log(`end:${i.endState}`) }
    case 'name':
      if (i.t !== 'name') break
      return { ...s, node: 'harvest', log: log(i.named ? `claim:${f.channel}@${i.named}` : 'not-now') }
    case 'harvest':
      if (i.t !== 'harvest') break
      return { ...s, node: 'junction', log: log(i.kind ? `harvest:${i.kind}:${f.endState === 'satisfied' ? 'satisfied' : 'unresolved'}` : 'no-harvest') }
    case 'junction': {
      if (i.t !== 'branch') break
      const ranked = rankBranches(ctx, s)
      const pick = ranked.find((r) => r.branch === i.branch)
      if (!pick) throw new Error(`branch not eligible: ${i.branch}`)
      const head = `branch:${i.branch}->${pick.target ?? '-'}|ranked:${ranked.map((r) => r.branch).join(',')}`
      if (i.branch === 'complete') {
        if (s.stack.length) {
          const back = s.stack[s.stack.length - 1]
          return { ...s, node: 'junction', frame: back, stack: s.stack.slice(0, -1), log: log(`${head}|return:${back.channel}@${back.depth}`) }
        }
        return { ...s, node: 'done', log: log(head) }
      }
      if (i.branch === 'branch-new') {
        const ch = i.target ?? 'fear'
        return { ...s, node: 'lens', frame: { channel: ch, lens: null, endState: null, depth: f.depth }, log: log(`${head}|new:${ch}`) }
      }
      if (i.branch === 'revisit' || i.branch === 'go-deeper') {
        const ch = pick.target as Channel
        return { ...s, node: 'lens', stack: [...s.stack, f], frame: { channel: ch, lens: null, endState: null, depth: f.depth + 1 }, log: log(head) }
      }
      const kind = i.branch === 'flow-forward' ? 'sheng' : 'ke'
      const incoming = ctx.ontology.routing[kind][f.endState ?? 'dissatisfied']
      return { ...s, node: 'lens', frame: { channel: pick.target as Channel, lens: null, endState: null, depth: f.depth }, log: log(`${head}|incoming:${incoming}`) }
    }
  }
  throw new Error(`input ${i.t} not accepted at ${s.node}`)
}

// ---------------------------------------------------------------- bounded AI injection
// One slot only (the wording of a dissatisfied belief). The injector may change text, never
// channel, polarity, eligibility or ranking. Each response is captured; replay uses the capture
// and never calls. Any error or out-of-bounds text falls back to the recipe's own wording.
type Injector = (slot: string, key: string, baseline: string) => string
type Capture = { slot: string; key: string; text: string; textHash: string }
const MAX_INJECT = 200
function beliefText(ctx: Ctx, channel: Channel, lens: Lens): string {
  const key = `${channel}|${lens}`
  const baseline = ctx.recipe.dissatisfied[channel]?.[lens] ?? `${channel}/${lens} belief (recipe v${ctx.recipe.version})`
  const cap = ctx.captures.find((c) => c.slot === 'belief' && c.key === key)
  if (cap) return `replay:${cap.textHash}`
  if (!ctx.injector) return `baseline:${sha(baseline)}`
  let text: string
  try {
    text = ctx.injector('belief', key, baseline)
  } catch {
    return `fallback-error:${sha(baseline)}`
  }
  if (typeof text !== 'string' || !text.trim() || text.length > MAX_INJECT || /\n/.test(text)) return `fallback-bounds:${sha(baseline)}`
  const c: Capture = { slot: 'belief', key, text, textHash: sha(text) }
  ctx.captures.push(c)
  return `injected:${c.textHash}`
}

// Promotion: a reviewed variation becomes an alternate in a NEW recipe version. v1 never changes.
function promote(recipe: Recipe, cap: Capture, review: { by: string; verdict: 'accept' | 'reject' }): Recipe {
  if (review.verdict !== 'accept') return recipe
  return { ...recipe, version: recipe.version + 1, alternates: { ...recipe.alternates, [cap.key]: [...(recipe.alternates[cap.key] ?? []), cap.text] } }
}

// ---------------------------------------------------------------- Metal satisfaction record (ticket 3)
// Five separate fields. The stems are designed to point toward Wonder (Wendell, 2026-12-02), so
// intendedFeeling is 'wonder' for all six Metal satisfied stems. That is design intent, not
// evidence of feeling: only the player's report fills reportedFeeling, and nothing fills capacity.
type MetalReport = {
  lens: Lens
  beliefRecognized: 'yes' | 'partial' | 'no'
  endState: Polarity
  feelings: string[] // what the player confirmed, in their order; may be empty
  namedClaim: Lens | null
}
export function metalRecord(r: MetalReport) {
  const reported = r.feelings.map((x) => x.toLowerCase())
  return {
    satisfiedTheme: SATISFIED_SENTENCES.fear[r.lens], // what the stem says is true
    satisfiedBelief: r.beliefRecognized, // whether the player recognized it as true for them
    intendedFeeling: 'wonder' as const, // where the stem points; design intent only
    reportedFeeling: reported.length ? reported : null, // the only feeling evidence
    expression: { wonder: reported.includes('wonder'), excitement: reported.includes('excitement') },
    playerSatisfied: r.endState === 'satisfied',
    namedClaim: r.namedClaim ? { channel: 'fear', polarity: 'satisfied', named: r.namedClaim } : null,
    capacity: null, // developmental capacity is never inferred from one report
  }
}

// ---------------------------------------------------------------- privacy view
type Grant = { purpose: 'admin-measure'; fields: 'non-identifying' }
export function adminView(priors: Prior[], grant: Grant | null) {
  if (!grant) return { ok: false as const, reason: 'no player grant' }
  return {
    ok: true as const,
    rows: confirmed(priors).map(({ kind, channel, lens, named, outcome, expression }) => ({ kind, channel, lens, named, outcome, expression })),
  }
}

// ================================================================ the demonstrations
const start = (channel: Channel = 'fear'): State => ({ node: 'channel', frame: { channel, lens: null, endState: null, depth: 0 }, stack: [], paused: null, log: [] })
const run = (ctx: Ctx, inputs: Input[], s = start()) => inputs.reduce((acc, i) => step(ctx, acc, i), s)
const ctxOf = (priors: Prior[], over: Partial<Ctx> = {}): Ctx => ({ ontology: ONTOLOGY_V1, recipe: RECIPE_V1, priors, injector: null, captures: [], ...over })
const metalThread: Input[] = [
  { t: 'channel', channel: 'fear' },
  { t: 'lens', lens: 'magenta' },
  { t: 'hold', shifted: true },
  { t: 'confirm', endState: 'satisfied' },
  { t: 'name', named: 'magenta' },
  { t: 'harvest', kind: 'insight' },
]
const results: Record<string, unknown> = {}
const check = (name: string, fn: () => unknown) => {
  results[name] = fn()
  console.log(`ok  ${name}`)
}

const P0: Prior[] = [
  { id: 'p-claim-fear', kind: 'claim', status: 'confirmed', channel: 'fear', lens: 'magenta', named: 'magenta', outcome: 'satisfied', expression: { wonder: true, excitement: false } },
]

check('1 same prior and inputs give the same transition', () => {
  const a = run(ctxOf(P0), metalThread)
  const b = run(ctxOf(structuredClone(P0)), metalThread)
  assert.deepEqual(a, b)
  const ra = rankBranches(ctxOf(P0), a)
  assert.deepEqual(ra, rankBranches(ctxOf(P0), b))
  return { traceHash: sha(a.log), ranked: ra.map((r) => `${r.branch}:${r.score}`) }
})

check('2 a newly confirmed BAR changes eligible and ranked branches', () => {
  const s = run(ctxOf(P0), metalThread)
  const before = rankBranches(ctxOf(P0), s)
  const proposed: Prior = { id: 'p-aw-joy', kind: 'awareness', status: 'proposed', channel: 'joy', outcome: 'unresolved' }
  const asProposed = rankBranches(ctxOf([...P0, proposed]), s)
  assert.deepEqual(asProposed, before, 'a proposed prior changes nothing')
  const nowConfirmed = rankBranches(ctxOf([...P0, { ...proposed, status: 'confirmed' }]), s)
  assert.ok(!before.some((r) => r.branch === 'revisit') && nowConfirmed.some((r) => r.branch === 'revisit'), 'revisit becomes eligible')
  assert.notEqual(before[0].branch, nowConfirmed[0].branch, 'top branch changes')
  return { before: before.map((r) => `${r.branch}:${r.score}`), after: nowConfirmed.map((r) => `${r.branch}:${r.score}`) }
})

const P1: Prior[] = [...P0, { id: 'p-aw-joy', kind: 'awareness', status: 'confirmed', channel: 'joy', outcome: 'unresolved' }]
check('3 an alternate branch and a recursive revisit', () => {
  const ctx = ctxOf(P1)
  const alt = run(ctx, [...metalThread, { t: 'branch', branch: 'flow-forward' }])
  assert.equal(alt.frame.channel, 'sadness') // sheng: fear -> sadness
  const rec = run(ctx, [
    ...metalThread,
    { t: 'branch', branch: 'revisit' }, // into joy, depth 1
    { t: 'lens', lens: 'orange' },
    { t: 'hold', shifted: true },
    { t: 'confirm', endState: 'neutral' },
    { t: 'harvest', kind: 'awareness' },
    { t: 'branch', branch: 'complete' }, // returns to the fear junction
    { t: 'branch', branch: 'complete' },
  ])
  assert.equal(rec.node, 'done')
  assert.ok(rec.log.some((e) => e.includes('return:fear@0')))
  return { alternate: alt.log.at(-1), recursive: rec.log }
})

check('4 pause and resume continue the same path', () => {
  const ctx = ctxOf(P1)
  const straight = run(ctx, metalThread)
  const mid = run(ctx, metalThread.slice(0, 3))
  const paused = step(ctx, mid, { t: 'pause' })
  assert.throws(() => step(ctx, paused, { t: 'confirm', endState: 'satisfied' }))
  const resumed = run(ctx, metalThread.slice(3), step(ctx, JSON.parse(JSON.stringify(paused)), { t: 'resume' }))
  assert.deepEqual(resumed.frame, straight.frame)
  assert.deepEqual(resumed.log.filter((e) => !/^(pause|resume)@/.test(e)), straight.log)
  return { resumedAt: 'confirm' }
})

check('5 no-AI baseline and bounded fallback', () => {
  const base = run(ctxOf(P1), metalThread)
  const boom = run(ctxOf(P1, { injector: () => { throw new Error('offline') } }), metalThread)
  const long = run(ctxOf(P1, { injector: () => 'x'.repeat(500) }), metalThread)
  assert.match(base.log[1], /baseline:/)
  assert.match(boom.log[1], /fallback-error:/)
  assert.match(long.log[1], /fallback-bounds:/)
  for (const s of [boom, long]) assert.deepEqual(s.log.slice(2), base.log.slice(2), 'only the wording slot differs')
  return { baseline: base.log[1], error: boom.log[1], bounds: long.log[1] }
})

check('6 injected variation replays from its capture and promotes only by review', () => {
  const captures: Capture[] = []
  const live = run(ctxOf(P1, { injector: () => 'The cold went quiet, and I could not tell if anyone was still there.', captures }), metalThread)
  assert.equal(captures.length, 1)
  let calls = 0
  const replay = run(ctxOf(P1, { injector: () => (calls++, 'different'), captures: [...captures] }), metalThread)
  assert.equal(calls, 0, 'replay never calls the injector')
  assert.equal(replay.log[1].split(':').at(-1), live.log[1].split(':').at(-1), 'replay carries the captured text hash')
  const v1Before = run(ctxOf(P1), metalThread).log
  const v2 = promote(RECIPE_V1, captures[0], { by: 'wendell', verdict: 'accept' })
  assert.equal(RECIPE_V1.version, 1)
  assert.deepEqual(RECIPE_V1.alternates, {})
  assert.equal(v2.version, 2)
  assert.deepEqual(promote(RECIPE_V1, captures[0], { by: 'council', verdict: 'reject' }), RECIPE_V1)
  const v1Again = run(ctxOf(P1), metalThread)
  assert.deepEqual(v1Again.log, v1Before, 'v1 traces replay unchanged after promotion')
  return { live: live.log[1], v2Alternates: v2.alternates }
})

check('7 Metal: wonder, excitement, both or neither, kept apart from channel and polarity', () => {
  const both = metalRecord({ lens: 'red', beliefRecognized: 'yes', endState: 'satisfied', feelings: ['wonder', 'excitement'], namedClaim: null })
  const neither = metalRecord({ lens: 'red', beliefRecognized: 'yes', endState: 'satisfied', feelings: ['steady'], namedClaim: null })
  const exciteOnly = metalRecord({ lens: 'orange', beliefRecognized: 'yes', endState: 'satisfied', feelings: ['excitement'], namedClaim: null })
  assert.deepEqual(both.expression, { wonder: true, excitement: true })
  assert.deepEqual(neither.expression, { wonder: false, excitement: false })
  assert.deepEqual(exciteOnly.expression, { wonder: false, excitement: true })
  for (const r of [both, neither, exciteOnly]) assert.equal(r.intendedFeeling, 'wonder')
  return { both: both.expression, neither: neither.expression, exciteOnly: exciteOnly.expression }
})

check('8 ticket 3 cases: theme, belief, intended, reported, capacity stay separate', () => {
  const recognizedNoSat = metalRecord({ lens: 'amber', beliefRecognized: 'yes', endState: 'neutral', feelings: [], namedClaim: null })
  assert.equal(recognizedNoSat.satisfiedBelief, 'yes')
  assert.equal(recognizedNoSat.playerSatisfied, false)
  assert.equal(recognizedNoSat.reportedFeeling, null, 'a recognized belief is not a feeling')
  const partialSat = metalRecord({ lens: 'green', beliefRecognized: 'partial', endState: 'satisfied', feelings: ['wonder'], namedClaim: null })
  assert.equal(partialSat.satisfiedBelief, 'partial')
  assert.equal(partialSat.playerSatisfied, true)
  const mixed = metalRecord({ lens: 'teal', beliefRecognized: 'yes', endState: 'satisfied', feelings: ['wonder', 'grief'], namedClaim: null })
  assert.deepEqual(mixed.reportedFeeling, ['wonder', 'grief'])
  const named = metalRecord({ lens: 'magenta', beliefRecognized: 'yes', endState: 'satisfied', feelings: [], namedClaim: 'magenta' })
  assert.deepEqual(named.namedClaim, { channel: 'fear', polarity: 'satisfied', named: 'magenta' })
  assert.equal(named.reportedFeeling, null, 'pressing a named sentence does not report a feeling')
  for (const r of [recognizedNoSat, partialSat, mixed, named]) assert.equal(r.capacity, null)
  return { recognizedNoSat, partialSat: partialSat.expression, mixed: mixed.reportedFeeling, named: named.namedClaim }
})

check('9 ambiguous Joy words never move the channel', () => {
  assert.equal(KEYWORD_CHANNEL.wonder, 'Joy')
  assert.equal(KEYWORD_CHANNEL.excitement, 'Joy')
  // Dreamsmith takes the channel from the thread's structure. Free words only PROPOSE an expression.
  const words = 'I felt wonder, maybe excitement'
  const proposal: Prior = {
    id: 'p-words', kind: 'experience', status: 'proposed', channel: 'fear', outcome: 'unresolved', words,
    expression: { wonder: /\bwonder\b/i.test(words), excitement: /\bexcit/i.test(words) },
  }
  assert.equal(proposal.channel, 'fear')
  assert.equal(proposal.status, 'proposed', 'the player confirms before it counts')
  return { lexicon: { wonder: KEYWORD_CHANNEL.wonder, excitement: KEYWORD_CHANNEL.excitement }, dreamsmithChannel: proposal.channel }
})

check('10 historical OAG2 claims stay valid priors', () => {
  const body = Buffer.from(JSON.stringify({ v: 2, build: 'b', s: { totalCycles: 3, channelCounts: { fear: 2 }, channelsSatisfied: { Fear: true } }, k: [[1763350000000, 'fear', 'red', 'magenta', 'words']] })).toString('base64url')
  const code = 'OAG2.' + body + '.' + createHash('sha256').update(body).digest('hex').slice(0, 8)
  const d = decodeClaimCode(code)
  assert.ok(d.ok)
  if (!d.ok) return null
  const legacy: Prior[] = d.claims.map((c) => ({
    id: `oag2-${c.at}-${c.channel}`, kind: 'claim', status: 'confirmed', channel: c.channel as Channel,
    lens: c.lens as Lens, named: c.named as Lens, outcome: 'satisfied', legacyTitle: 'Wonder', words: c.words,
    // expression left unset: an old claim's title is not the player's report of a feeling
  }))
  assert.equal(legacy[0].expression, undefined)
  const s = run(ctxOf(legacy), metalThread)
  return { prior: { ...legacy[0], words: '[private]' }, ranked: rankBranches(ctxOf(legacy), s).map((r) => r.branch) }
})

check('11 privacy: no grant, no view; a grant shows no words', () => {
  const ps: Prior[] = [...P1, { ...P0[0], id: 'p-w', words: 'my private words' }]
  assert.deepEqual(adminView(ps, null), { ok: false, reason: 'no player grant' })
  const v = adminView(ps, { purpose: 'admin-measure', fields: 'non-identifying' })
  assert.ok(v.ok && v.rows.every((r) => !('words' in r) && !('id' in r)))
  return { rows: v.ok ? v.rows.length : 0 }
})

check('12 altitude lenses and GM operations are separate axes', () => {
  assert.equal(LENSES.length, GM_OPERATIONS.length)
  assert.ok(LENSES.every((l) => !(GM_OPERATIONS as readonly string[]).includes(l)))
  return { lenses: [...LENSES], operations: [...GM_OPERATIONS] }
})

const outPath = join(__dirname, 'reference-trace.out.json')
writeFileSync(outPath, JSON.stringify({ ontology: `${ONTOLOGY_V1.id}@${ONTOLOGY_V1.version}`, recipe: `${RECIPE_V1.id}@${RECIPE_V1.version}`, results }, null, 2) + '\n')
console.log(`all 12 demonstrations passed; wrote ${outPath}`)
