/**
 * DeftOption pre-flight (growup-deft-preflight-01): a look card reaches the board owner only when it shows the
 * artifact inline and offers at least two real branches, each with its exact mutation and its value delta.
 *
 * Value(path) = delta(Satisfaction) - delta(Dissatisfaction). A rubber-stamp card (`Approve` vs. a blank `Steer`
 * note, or prose about an artifact with no artifact inline) fails here and bounces back to its lane with a concrete
 * `delta_note` naming the failed gate(s).
 *
 * The same four gates and field names live in Python at backend/app/contracts/look.py (`ValueDelta`, `DeftOption`,
 * `deft_preflight`). Keep the two in step.
 */
import { z } from 'zod'

export const VALUE_DELTA_DIRECTIONS = ['increase_satisfaction', 'decrease_dissatisfaction'] as const
export type ValueDeltaDirection = (typeof VALUE_DELTA_DIRECTIONS)[number]

/** What an option does to Value(path): raises a documented satisfaction or lowers a documented dissatisfaction. */
export const ValueDeltaSchema = z.object({
  direction: z.enum(VALUE_DELTA_DIRECTIONS),
  emotion: z.string().trim().min(1).max(80).describe('The feeling the change serves or relieves.'),
  precedentAwardId: z.string().trim().regex(/^records\/award-[a-z0-9][a-z0-9-]*$/)
    .describe('Optional prior award record, e.g. records/award-001.').optional(),
  expectedEffect: z.string().trim().min(1).max(400).describe('What becomes different when this option is pressed.'),
})
export type ValueDelta = z.infer<typeof ValueDeltaSchema>

/** One real branch of a look card: its name, the exact change it makes, and the value it serves. */
export const DeftOptionSchema = z.object({
  v: z.string().trim().min(1).max(24),
  label: z.string().trim().min(2).max(160),
  mutation: z.string().trim().min(8).max(800)
    .describe('The exact graph or real-world change when this option is pressed. No no-op and no dead/closed refs.'),
  valueDelta: ValueDeltaSchema,
})
export type DeftOption = z.infer<typeof DeftOptionSchema>

export const DEFT_GATES = ['artifact_inline', 'distinct_options', 'consequence_clarity', 'value_vector_check'] as const
export type DeftGate = (typeof DEFT_GATES)[number]

export interface DeftGateFailure {
  gate: DeftGate
  detail: string
}

export interface DeftPreflight {
  ok: boolean
  id: string
  lane: string
  gates: Record<DeftGate, boolean>
  failures: DeftGateFailure[]
  /** Concrete note for the originating lane, naming every failed gate. Empty when ok. */
  delta_note: string
  /** The options parsed as DeftOption when every option validates. */
  options: DeftOption[]
}

const PICTURE_URL = /\.(png|jpe?g|gif|webp)(\?|#|$)/i
const DATA_PICTURE = /^data:image\/(png|jpe?g|gif|webp);base64,/i
// A branch is concrete unless it is the built-in Compost/Hold move or a blank "Steer it" note.
const NON_BRANCH = /^(compost|hold)\b/i
const STEER_NOTE = /^(?:note\.?\s*)?steer\b/i
// Phrases a mutation may not use: no-ops, placeholders and dead/closed references.
const VAGUE_MUTATION = /\b(nothing\s+(moves|changes|happens|waits\s+on\s+it)|no\s+change|none|n\/?a|tbd|todo|dead|closed|steer\s+it)\b/i
const DEAD_REF = /\b(?:ticket|row|card|look)\b[^.;]{0,60}\b(?:is\s+)?(?:dead|closed|done|retired)\b/i

const textOf = (v: unknown) => (typeof v === 'string' ? v.trim() : '')

/** The literal picture, text or diff the card approves, inline on the row itself. Empty when the card only describes it. */
export function inlineArtifact(row: Record<string, unknown>): string {
  const still = textOf(row.still)
  if (DATA_PICTURE.test(still)) return still
  if ((/^https:\/\//i.test(still) || still.startsWith('/')) && PICTURE_URL.test(still)) return still
  for (const f of Array.isArray(row.files) ? row.files : []) {
    if (!f || typeof f !== 'object') continue
    const src = textOf((f as Record<string, unknown>).src)
    if (DATA_PICTURE.test(src) || ((/^https:\/\//i.test(src) || src.startsWith('/')) && PICTURE_URL.test(src))) return src
  }
  const a = row.artifact
  if (typeof a === 'string' && a.trim()) return a.trim()
  if (a && typeof a === 'object') {
    const obj = a as Record<string, unknown>
    const kind = textOf(obj.kind)
    const body = ['body', 'content', 'text', 'diff', 'src', 'url'].map((k) => textOf(obj[k])).find(Boolean) || ''
    if (body && (!kind || ['text', 'diff', 'image'].includes(kind))) return body
  }
  for (const key of ['diff', 'artifact_text', 'artifactText']) {
    const v = textOf(row[key])
    if (v) return v
  }
  return ''
}

function laneOf(row: Record<string, unknown>): string {
  return textOf(row.lane) || textOf(row.originLane) || textOf(row.owner) || 'unassigned'
}

/**
 * Run the four gates on one look row before show_look or decision_queue renders a card. Pure: no database.
 * A failure returns a `delta_note` that names the failed gate(s) and the originating lane.
 */
export function deftPreflight(id: string, row: Record<string, unknown>): DeftPreflight {
  const lane = laneOf(row)
  const issues: Record<DeftGate, string[]> = {
    artifact_inline: [], distinct_options: [], consequence_clarity: [], value_vector_check: [],
  }

  if (!inlineArtifact(row)) {
    issues.artifact_inline.push('the artifact being approved is not inline (show a picture, literal text or diff on the card)')
  }

  const rawOpts = (Array.isArray(row.options) ? row.options : [])
    .filter((o): o is Record<string, unknown> => !!o && typeof o === 'object')
  const branches = new Set<string>()
  const parsed: DeftOption[] = []

  for (const [i, o] of rawOpts.entries()) {
    const v = textOf(o.v)
    const label = textOf(o.label)
    const mutation = textOf(o.mutation)
    const tag = v ? `option ${v}` : `option #${i + 1}`
    const nonBranch = !v || !label || NON_BRANCH.test(v) || NON_BRANCH.test(label) || STEER_NOTE.test(label) || /^note$/i.test(v)
    const mutationOk = mutation.length >= 8 && !VAGUE_MUTATION.test(mutation) && !DEAD_REF.test(mutation)
    if (!nonBranch && mutationOk) branches.add(mutation.toLowerCase().replace(/\s+/g, ' '))

    if (!mutation) issues.consequence_clarity.push(`${tag} declares no mutation`)
    else if (mutation.length < 8) issues.consequence_clarity.push(`${tag} mutation is too short to name the exact change`)
    else if (VAGUE_MUTATION.test(mutation) || DEAD_REF.test(mutation)) {
      issues.consequence_clarity.push(`${tag} mutation is a no-op or names a dead/closed ref: "${mutation}"`)
    }

    const vd = ValueDeltaSchema.safeParse(o.valueDelta)
    if (!vd.success) {
      const why = vd.error.issues.map((e) => `${e.path.join('.') || 'valueDelta'}: ${e.message}`).join('; ')
      issues.value_vector_check.push(`${tag} valueDelta is missing or invalid (${why})`)
    }

    if (mutationOk && vd.success && label) {
      const full = DeftOptionSchema.safeParse({ v: o.v, label, mutation, valueDelta: o.valueDelta })
      if (full.success) parsed.push(full.data)
    }
  }

  if (branches.size < 2) {
    issues.distinct_options.push(`need at least two concrete named options with different real mutations (found ${branches.size})`)
  }

  const gates = Object.fromEntries(
    DEFT_GATES.map((g) => [g, issues[g].length === 0]),
  ) as Record<DeftGate, boolean>
  const failures: DeftGateFailure[] = DEFT_GATES
    .filter((g) => !gates[g])
    .map((g) => ({ gate: g, detail: issues[g].join('; ') }))
  const delta_note = failures.length
    ? `delta_note: ${id} bounced to lane ${lane}; failed gates: `
      + failures.map((f) => `${f.gate} (${f.detail})`).join('; ')
    : ''

  return { ok: failures.length === 0, id, lane, gates, failures, delta_note, options: parsed }
}
