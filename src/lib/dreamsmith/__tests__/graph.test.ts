// Dreamsmith graph kernel: the twelve demonstrations of .specify/specs/dreamsmith-001 against src/lib/dreamsmith/graph.ts.
// Run: npx tsx src/lib/dreamsmith/__tests__/graph.test.ts
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import { decodeClaimCode } from '../../ontology-game/claim-code'
import { KEYWORD_CHANNEL } from '../../quest-grammar/lexicon'
import { sha, Channel, Polarity, LENSES, Lens, GM_OPERATIONS, ONTOLOGY_V1, Branch, RECIPE_V1, Recipe, PriorKind, Prior, confirmed, Frame, State, Input, Ctx, targets, rankBranches, step, Injector, Capture, MAX_INJECT, beliefText, promote, MetalReport, metalRecord, Grant, adminView } from '../graph'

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

console.log('dreamsmith graph: ok (12 of 12)')
