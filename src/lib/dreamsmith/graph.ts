// Dreamsmith 001 graph kernel: a pure, deterministic model of the branching recursive cultivation graph.
// Ported from .specify/specs/dreamsmith-001/reference-trace.ts (spec: .specify/specs/dreamsmith-001/spec.md).
// No model call, database or network. The ranking rule is the council's draft (see rankBranches).
import { createHash } from 'node:crypto'
import { SATISFIED_SENTENCES } from '../ontology-game/claim-code'

export const sha = (x: unknown) => createHash('sha256').update(JSON.stringify(x)).digest('hex').slice(0, 12)
// ---------------------------------------------------------------- shared ontology (versioned)
// Copied from content/ontology-game/game.jsx at 366da5a (shengCycle, keCycle, routingTable) and
// src/lib/alchemy/alchemy-graph.ts (polarity labels). Neutral Metal is Fear, whose job is threat
// detection (ticket cmx6t731e). The satisfied EXPRESSION is a separate list from (channel, polarity):
// Wonder is the claim spec's name; Excitement is a candidate the player may confirm instead or as well.
export type Channel = 'anger' | 'fear' | 'sadness' | 'joy' | 'neutrality'
export type Polarity = 'dissatisfied' | 'neutral' | 'satisfied'
export const LENSES = ['magenta', 'red', 'amber', 'orange', 'green', 'teal'] as const
export type Lens = (typeof LENSES)[number]
// GM face operations are a different axis from altitude lenses. A shared colour never merges them.
export const GM_OPERATIONS = ['shaman', 'challenger', 'regent', 'architect', 'diplomat', 'sage'] as const

export const ONTOLOGY_V1 = {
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
export type Branch = 'flow-forward' | 'tempering' | 'go-deeper' | 'branch-new' | 'revisit' | 'complete'
export const RECIPE_V1 = {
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
export type Recipe = typeof RECIPE_V1

// ---------------------------------------------------------------- player priors (private)
export type PriorKind = 'claim' | 'awareness' | 'experience' | 'insight'
export type Prior = {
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
export const confirmed = (ps: Prior[]) => ps.filter((p) => p.status === 'confirmed')

// ---------------------------------------------------------------- state and transition
export type Frame = { channel: Channel; lens: Lens | null; endState: Polarity | null; depth: number }
export type State = { node: string; frame: Frame; stack: Frame[]; paused: string | null; log: string[] }
export type Input =
  | { t: 'channel'; channel: Channel }
  | { t: 'lens'; lens: Lens }
  | { t: 'hold'; shifted: boolean }
  | { t: 'confirm'; endState: Polarity }
  | { t: 'name'; named: Lens | null }
  | { t: 'harvest'; kind: Exclude<PriorKind, 'claim'> | null }
  | { t: 'branch'; branch: Branch; target?: Channel }
  | { t: 'pause' }
  | { t: 'resume' }
export type Ctx = { ontology: typeof ONTOLOGY_V1; recipe: Recipe; priors: Prior[]; injector: Injector | null; captures: Capture[] }

// Draft ranking rule for review (not canon): a branch's base weight, plus 2 for each confirmed
// unresolved harvest BAR in its target channel, plus 1 when that channel holds no confirmed claim.
// Ties break by branch name. Proposed priors never count.
export function targets(ctx: Ctx, f: Frame): Partial<Record<Branch, Channel>> {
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
export type Injector = (slot: string, key: string, baseline: string) => string
export type Capture = { slot: string; key: string; text: string; textHash: string }
export const MAX_INJECT = 200
export function beliefText(ctx: Ctx, channel: Channel, lens: Lens): string {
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
export function promote(recipe: Recipe, cap: Capture, review: { by: string; verdict: 'accept' | 'reject' }): Recipe {
  if (review.verdict !== 'accept') return recipe
  return { ...recipe, version: recipe.version + 1, alternates: { ...recipe.alternates, [cap.key]: [...(recipe.alternates[cap.key] ?? []), cap.text] } }
}

// ---------------------------------------------------------------- Metal satisfaction record (ticket 3)
// Five separate fields. The stems are designed to point toward Wonder (Wendell, 2026-12-02), so
// intendedFeeling is 'wonder' for all six Metal satisfied stems. That is design intent, not
// evidence of feeling: only the player's report fills reportedFeeling, and nothing fills capacity.
export type MetalReport = {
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
export type Grant = { purpose: 'admin-measure'; fields: 'non-identifying' }
export function adminView(priors: Prior[], grant: Grant | null) {
  if (!grant) return { ok: false as const, reason: 'no player grant' }
  return {
    ok: true as const,
    rows: confirmed(priors).map(({ kind, channel, lens, named, outcome, expression }) => ({ kind, channel, lens, named, outcome, expression })),
  }
}

