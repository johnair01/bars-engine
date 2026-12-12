/**
 * Architectural derivative proposals filed as Council tickets (Architectural Workshop 004, ticket cmxhyi03q028h2oehih6c4trx).
 *
 * The workshop page sends a proposal; this file checks it, gives it a digest, and shapes the ticket. Nothing here
 * trusts the page: every field is bounded, reference ids must have the shapes the catalogue hands out, and a retry
 * with the same submission id and the same digest answers the ticket it already made.
 */
import { createHash } from 'node:crypto'

export const SOURCE_PREFIX = 'worldsmith/arch/'
export const SCHEMA = 'architectural-derivative-proposal-002'
const SUBMISSION_ID = /^[A-Za-z0-9_-]{16,64}$/
const SHA = /^[0-9a-f]{64}$/
/** cpic:<first 16 hex of the picture's sha256> names a stored picture; abar:<id> names an aesthetic BAR region. */
const REF_ID = /^(cpic:[0-9a-f]{16}|abar:[a-z0-9][a-z0-9-]{2,79})$/

const text = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '')
const num = (v: unknown, lo: number, hi: number) => (typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi ? v : null)

export interface Reference { id: string; sha: string; label: string; kind: 'picture' | 'aesthetic-bar'; building?: string }
export interface Proposal {
  submissionId: string
  parent: { workshop: string; family: string; key: string; label: string; revision: { galleryJsSha: string; indexHtmlSha?: string } }
  dimensions: { scale: [number, number, number]; envelopeM: [number, number, number] | null }
  components: { index: number; name: string; visible: boolean }[]
  references: Reference[]
  tags: string[]
  proposedChanges: string
  authorRuling: string
  generationBrief: string
}
export type Checked = { ok: true; proposal: Proposal; digest: string } | { ok: false; error: string }

const stable = (v: unknown): unknown => Array.isArray(v) ? v.map(stable)
  : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map(k => [k, stable((v as Record<string, unknown>)[k])])) : v
export const digestOf = (p: Proposal) => createHash('sha256').update(JSON.stringify(stable({ ...p, submissionId: undefined }))).digest('hex')

export function checkProposal(raw: unknown): Checked {
  if (!raw || typeof raw !== 'object') return { ok: false, error: 'Expected a proposal object.' }
  const o = raw as Record<string, any>
  const submissionId = text(o.submissionId, 64)
  if (!SUBMISSION_ID.test(submissionId)) return { ok: false, error: 'submissionId must be 16 to 64 letters, digits, - or _ (the page makes one per proposal so a retry is the same ticket).' }
  const p = o.parent ?? {}
  const galleryJsSha = text(p.revision?.galleryJsSha, 64)
  if (!SHA.test(galleryJsSha)) return { ok: false, error: 'parent.revision.galleryJsSha must be the sha256 of the inherited workshop file.' }
  const indexHtmlSha = text(p.revision?.indexHtmlSha, 64)
  const parent = { workshop: text(p.workshop, 80), family: text(p.family, 80), key: text(p.key, 80), label: text(p.label, 120),
    revision: { galleryJsSha, ...(SHA.test(indexHtmlSha) ? { indexHtmlSha } : {}) } }
  if (!parent.workshop || !parent.family || !parent.key) return { ok: false, error: 'parent needs workshop, family and key.' }
  const scale = Array.isArray(o.dimensions?.scale) ? o.dimensions.scale.map((x: unknown) => num(x, 0.1, 10)) : []
  if (scale.length !== 3 || scale.some((x: number | null) => x === null)) return { ok: false, error: 'dimensions.scale must be three numbers between 0.1 and 10.' }
  const env = Array.isArray(o.dimensions?.envelopeM) ? o.dimensions.envelopeM.map((x: unknown) => num(x, 0, 1000)) : null
  const components = (Array.isArray(o.components) ? o.components : []).slice(0, 300).map((c: any) => ({
    index: Number.isInteger(c?.index) && c.index >= 0 ? c.index : -1, name: text(c?.name, 80), visible: c?.visible !== false }))
  if (components.some((c: { index: number }) => c.index < 0)) return { ok: false, error: 'components[].index must be a whole number.' }
  const refs: Reference[] = []
  for (const r of (Array.isArray(o.references) ? o.references : []).slice(0, 24)) {
    const id = text(r?.id, 100), sha = text(r?.sha, 64)
    if (!REF_ID.test(id)) return { ok: false, error: `Reference ${id || '(blank)'} is not a catalogue id (cpic:… or abar:…).` }
    if (!SHA.test(sha)) return { ok: false, error: `Reference ${id} needs its source sha256.` }
    if (refs.some(x => x.id === id)) continue
    refs.push({ id, sha, label: text(r?.label, 160), kind: id.startsWith('abar:') ? 'aesthetic-bar' : 'picture', ...(text(r?.building, 120) ? { building: text(r?.building, 120) } : {}) })
  }
  const proposal: Proposal = { submissionId, parent, dimensions: { scale: scale as [number, number, number], envelopeM: env && env.length === 3 && !env.includes(null) ? env : null },
    components, references: refs, tags: (Array.isArray(o.tags) ? o.tags : []).map((t: unknown) => text(t, 40)).filter(Boolean).slice(0, 20),
    proposedChanges: text(o.proposedChanges, 4000), authorRuling: text(o.authorRuling, 2000), generationBrief: text(o.generationBrief, 4000) }
  if (!proposal.proposedChanges && !proposal.authorRuling && !proposal.generationBrief && !refs.length)
    return { ok: false, error: 'Say what you propose: proposed changes, an author ruling, a brief or at least one reference.' }
  return { ok: true, proposal, digest: digestOf(proposal) }
}

export const sourceKeyOf = (submissionId: string) => SOURCE_PREFIX + submissionId

export function ticketFor(p: Proposal, digest: string, by: string) {
  const dims = p.dimensions.envelopeM ? p.dimensions.envelopeM.map(x => x.toFixed(2)).join(' × ') + ' m' : p.dimensions.scale.join(' × ') + ' (scale)'
  const hidden = p.components.filter(c => !c.visible).map(c => `${c.name || 'component'} #${c.index}`)
  const lines = [
    `An author proposed a derivative of ${p.parent.label || p.parent.key} (${p.parent.family}) in Architectural Workshop 004.`,
    `Parent recipe revision: ${p.parent.workshop}, gallery.js sha256 ${p.parent.revision.galleryJsSha}.`,
    `Dimensions: ${dims}; scale ${p.dimensions.scale.join(' × ')}.`,
    `Components hidden: ${hidden.length ? hidden.join(', ') : 'none'}.`,
    p.references.length ? `References (${p.references.length}):\n` + p.references.map(r => `- ${r.id} sha256 ${r.sha} ${r.label}${r.building ? ` (for ${r.building})` : ''}`).join('\n') : 'References: none selected.',
    p.tags.length ? `Tags: ${p.tags.join(', ')}.` : '',
    p.proposedChanges ? `Proposed changes:\n${p.proposedChanges}` : '',
    p.authorRuling ? `Author ruling:\n${p.authorRuling}` : '',
    p.generationBrief ? `Generation brief:\n${p.generationBrief}` : '',
    `Filed held, by ${by}: the receipt is the ticket id. Coordinates with the Worldsmith Workshop ticket cmxhw9rmm02782oehbx3n6e43. Concept art is made outside the Claude lane (no image model there), so a build from this proposal splits into concept art first, then a Claude build.`,
    'repo: johnair01/bars-engine', 'done: a candidate derivative built from the parent recipe, checked against the listed references, with a note of what was not checked.',
  ].filter(Boolean)
  const verbs = p.parent.label || p.parent.key
  return {
    title: `Architecture proposal: ${verbs}${p.tags.length ? ` (${p.tags.slice(0, 3).join(', ')})` : ''}`.slice(0, 200),
    brief: lines.join('\n\n'),
    basis: { rows: [] as string[], answer: '', label: 'Architectural Workshop 004 proposal', steer: '', savedAt: new Date().toISOString(),
      worldsmith: { schema: SCHEMA, digest, submittedBy: by, proposal: p, coordinates: ['cmxhw9rmm02782oehbx3n6e43'] } },
  }
}
