/**
 * The seal check the Council MCP runs on a stored design pass before it writes `pass-check-<id>`.
 *
 * Wendell, 2026-12-14: "we need to update the MCP so that seals can be written by those who do the work". A session
 * whose shell cannot reach bars-engine could run six-faces-council's `council/tools/pass_check.py`, but not its
 * `--seal` write. The seal_pass tool closes that gap: it reads the pass from the store, runs these rules on the stored
 * text itself, and writes the same record `pass_check.py --seal` writes. The rules are the core of pass_check.py and
 * ontology/tools/game_frame_check.py in six-faces-council; keep them in step with those files. The scout inventory check
 * needs the council's toolbox, so it stays with the client's pass_check.py run, which the caller names.
 */
import { createHash } from 'node:crypto'

export const FACES = ['shaman', 'architect', 'challenger', 'regent', 'diplomat', 'sage'] as const
export const FIELDS = [
  'design_intent', 'intrinsic_pleasure', 'ontology_objects', 'mechanical_claims', 'aqal_attention',
  'agency_and_consent', 'evidence_and_unknowns', 'provenance_effects', 'risks_and_tests',
  'implementation_translation', 'decision_or_open_authority',
] as const
const PARTS: Record<string, string[]> = {
  'player fantasy': ['player fantasy'],
  'intake and character': ['intake and character', 'character creation', 'intake'],
  homeroom: ['homeroom', 'home base'],
  world: ['world'],
  'core loop': ['core loop'],
  encounters: ['encounters', 'encounter'],
}
const PROGRAM = new Set([
  'week', 'weeks', 'weekly', 'day', 'days', 'daily', 'homework', 'worksheet', 'worksheets', 'tracker', 'trackers',
  'log', 'logs', 'module', 'modules', 'lesson', 'lessons', 'dashboard', 'dashboards', 'course', 'program',
  'programme', 'curriculum', 'assignment', 'assignments', 'checklist', 'checklists',
])
const CHARACTER = new Set(['player', 'players', 'character', 'characters', 'you', 'your', 'hero', 'avatar'])
const MARKER = /^\s*ontology:\s*(?:profile\s*)?`?game_design`?/im

type Section = { head: string; start: number; body: string }

export function sections(text: string): Section[] {
  const found = [...text.matchAll(/^## (.+)$/gm)]
  return found.map((m, i) => {
    const start = m.index ?? 0
    const end = i + 1 < found.length ? (found[i + 1].index ?? text.length) : text.length
    return { head: m[1].trim(), start, body: text.slice(start + m[0].length, end) }
  })
}

function sectionBody(text: string, name: string): string | null {
  return sections(text).find((s) => s.head.toLowerCase().startsWith(name))?.body ?? null
}

function firstSentence(body: string): string {
  const prose = body.trim().split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('>')).join(' ')
  return prose.split(/(?<=[.!?])\s/, 1)[0] ?? ''
}

function anchorProblem(sentence: string): string | null {
  for (const word of sentence.toLowerCase().match(/[a-z]+/g) ?? []) {
    if (CHARACTER.has(word)) return null
    if (PROGRAM.has(word)) return `the Anchor's first sentence names '${word}' before the player or the character`
  }
  return "the Anchor's first sentence never names the player or the character"
}

function castFor(text: string, face: string): boolean {
  if (new RegExp(`^##\\s+${face}\\b[^\\n]*\\(\\s*\\d{1,2}\\b`, 'im').test(text)) return true
  return new RegExp(`\\b${face}\\b[^.;\\n]{0,12}?\\b(?:cast\\s*)?\\d{1,2}\\s+[A-Z]`, 'i').test(text)
}

/** Every failure the server can see in a design pass; [] passes. */
export function passProblems(text: string): string[] {
  const problems: string[] = []
  if (!MARKER.test(text)) return ['no `Ontology: profile game_design` line: only a game design pass is sealed']
  const secs = sections(text)
  const frame = secs.find((s) => s.head.toLowerCase().startsWith('game frame'))
  const faceStarts = secs.filter((s) => (FACES as readonly string[]).includes(s.head.toLowerCase().split(' ')[0]))
    .map((s) => s.start)
  if (!frame) problems.push("no '## Game frame' section")
  else {
    if (faceStarts.length && frame.start > Math.min(...faceStarts)) problems.push('the Game frame comes after the first face section')
    const leads = [...frame.body.matchAll(/^\s*(?:[-*]\s*)?\*\*([^*]+)\*\*/gm)].map((m) => m[1].toLowerCase())
    for (const [part, names] of Object.entries(PARTS))
      if (!leads.some((lead) => names.some((n) => lead.startsWith(n)))) problems.push(`the Game frame has no bold-led '${part}' part`)
  }
  for (const field of FIELDS) if (!text.includes(field)) problems.push(`output-contract field '${field}' is missing`)
  const anchor = sectionBody(text, 'anchor')
  if (anchor === null) problems.push("no '## Anchor' section")
  else { const p = anchorProblem(firstSentence(anchor)); if (p) problems.push(p) }
  if (text.includes('GAP:')) problems.push(`${text.split('GAP:').length - 1} unfilled GAP: line(s) left by convene.py`)
  const record = sectionBody(text, 'ontology record')
  if (record === null) problems.push("no '## Ontology record' section")
  else for (const name of ['ontology/manifest.yaml', 'QUICKSTART.md'])
    if (!record.includes(name)) problems.push(`the Ontology record does not name ${name} as read`)
  for (const need of ['canon/mechanics', 'canon/play-canon.md'])
    if (!text.includes(need)) problems.push(`the mechanics check is missing: ${need} is never named`)
  if (!/^\s*\**mechanics:\**\s*\S/im.test(text)) problems.push('no `Mechanics:` line naming the canon mechanics the design reuses')
  for (const face of FACES) if (!castFor(text, face)) problems.push(`no cast for the ${face} (a hexagram number next to the face)`)
  for (const daemon of ['player', 'skeptic'])
    if (!new RegExp(`daemon[- ]${daemon}`, 'i').test(text)) problems.push(`the ${daemon} daemon never ran (daemon-${daemon} is not named)`)
  if (!/daemon tokens?:?\s*[\d,]{2,}|[\d,]{3,}\s*daemon tokens?/i.test(text)) problems.push('no daemon token count (`Daemon tokens: 12,345`)')
  if (!/^\s*\**daemon reports?:\**\s*\S/im.test(text)) problems.push('no `Daemon reports:` line naming the stored Player and Skeptic reports')
  if (sectionBody(text, 'sage') === null) problems.push("no '## Sage' section: the Sage reads the five reports last")
  if (!/^\s*\**contract:\**\s*\S/im.test(text)) problems.push('no `contract:` line (the aesthetic-contract line)')
  if (!/^\s*\**scout:\**\s*\S/im.test(text)) problems.push('no `scout:` line (the tool ladder)')
  return problems
}

export function passSha(body: string): string {
  return createHash('sha256').update(body, 'utf8').digest('hex')
}

/** The pass-check body, the same keys `pass_check.py --seal` writes, plus who sealed it and how. */
export function sealBody(passId: string, body: string, sealedBy: string, clientCheck: string, at: string): string {
  const record = { pass: passId, sha256: passSha(body), ok: true, checker: 'bars-engine mcp seal_pass (src/lib/board/pass-seal.ts)',
    clientCheck, sealedBy, at }
  return JSON.stringify(record, Object.keys(record).sort())
}
