import { chargeErrors } from './charge'
import { foldLists } from './blank/lists'

/**
 * The council's records, stored one document per file (six-faces-council .specify/specs/store-only, FR-001):
 * a callsheet, a pass, a ledger entry, a rows file, a research study, a BAR (kind `bar`, with provenance) or a resolved entry from the council repo, held whole in
 * the store instead of on main. `kind` names the file's sort, `path` is the main path it came from (council/...
 * or board/... — the resolved entries come out of board/board_data.json — kept so a record can be traced back
 * to where it used to live), and `body` is the file's exact text. The checks mirror
 * schema/board-save.schema.json's `record` rule, which board/records_write.py runs before it writes, so a
 * record this refuses never leaves the session.
 */
export const RECORD_TYPES = ['callsheet', 'pass', 'ledger', 'rows', 'research', 'resolved', 'bar', 'ontology', 'board-list', 'steer-note'] as const
/** An ontology profile (kind `ontology`) is a bounded read for lanes, so it is capped lower than other records. */
export const MAX_ONTOLOGY_BYTES = 512 * 1024
/** A profile's name: lowercase words joined by hyphens or underscores, the way a lane asks for it. */
export const ONTOLOGY_PROFILE_PATTERN = /^[a-z0-9][a-z0-9_-]{0,63}$/
/** One megabyte: a callsheet with its history fits; nothing legitimate is bigger. */
export const MAX_RECORD_BYTES = 1024 * 1024

/**
 * The catalog card of a stored record: how it is found, never what it says. Wendell, 2027-01-01: "Create a weed for not
 * being able to retitle", after an old rig record kept recommending a method a newer study had replaced. An `update` may
 * change these fields and nothing else, so the text, kind, path, status and provenance a record was filed with stand.
 */
const CATALOG_LISTS = ['tags', 'strands', 'concepts', 'aliases'] as const
export const CATALOG_FIELDS = ['title', 'answer', 'supersededBy', ...CATALOG_LISTS] as const
const MAX_ANSWER = 400

export function catalogErrors(data: Record<string, unknown>): string[] {
  const errors: string[] = []
  const other = Object.keys(data).filter(k => !CATALOG_FIELDS.includes(k as never))
  if (other.length) errors.push(`a stored record's update changes its catalog card only (${CATALOG_FIELDS.join(', ')}), not `
    + `${other.join(', ')}; new text is a new docId`)
  if (!Object.keys(data).length) errors.push('name at least one catalog field')
  const line = (v: unknown, max: number) => typeof v === 'string' && /\S/.test(v) && v.length <= max && !/[\r\n]/.test(v)
  if ('title' in data && !line(data.title, 300)) errors.push('title is one line of at most 300 characters')
  if ('answer' in data && !line(data.answer, MAX_ANSWER)) errors.push(`answer is one line of at most ${MAX_ANSWER} characters: what the study found`)
  if ('supersededBy' in data && data.supersededBy !== null && !line(data.supersededBy, 200))
    errors.push('supersededBy is the docId of the record that replaced it, or null to lift it')
  for (const k of CATALOG_LISTS) {
    const v = data[k]
    if (k in data && !(Array.isArray(v) && v.length <= 24 && v.every(x => line(x, 80)))) errors.push(`${k} is a list of at most 24 short phrases`)
  }
  return errors
}

export function recordErrors(data: Record<string, unknown>): string[] {
  const errors: string[] = []
  if (!RECORD_TYPES.includes(data.kind as never)) errors.push(`a record's kind is one of ${RECORD_TYPES.join(', ')}`)
  const path = typeof data.path === 'string' ? data.path : ''
  const prefix = ['council/', 'board/'].filter(p => path.startsWith(p)).sort((a, b) => b.length - a.length)[0]
  if (!prefix || path.length <= prefix.length)
    errors.push("a record names the main path it came from (council/... or board/...)")
  if (typeof data.body !== 'string') errors.push('a record carries body, the file text it stores')
  else if (Buffer.byteLength(data.body, 'utf8') > MAX_RECORD_BYTES)
    errors.push(`a record's body is at most ${MAX_RECORD_BYTES} bytes (1 MB)`)
  if (data.kind === 'bar') errors.push(...barErrors(data))
  const prov = data.provenance
  if (prov && typeof prov === 'object' && !Array.isArray(prov) && 'charge' in prov)
    errors.push(...chargeErrors((prov as Record<string, unknown>).charge).map(e => `provenance.charge: ${e}`))
  if (data.kind === 'ontology') errors.push(...ontologyErrors(data))
  if (data.kind === 'board-list' && typeof data.body === 'string') errors.push(...foldLists({ [`board-list-${String(data.name).replace(/^board-list\//, '')}`]: data }).faults)
  return errors
}

/**
 * A native BAR record (kind `bar`): the BAR's exact text is `body`, and where it came from is `provenance`, a non-blank
 * string or a non-empty object (source, author, date, whatever the writer holds). Provenance is required so a BAR
 * never arrives without its origin; the body is kept byte for byte, never trimmed or reformatted.
 */
export function barErrors(data: Record<string, unknown>): string[] {
  const errors: string[] = []
  if (typeof data.body === 'string' && !/\S/.test(data.body)) errors.push('a bar record carries its text in body, not blank')
  const p = data.provenance
  const ok = (typeof p === 'string' && /\S/.test(p)) ||
    (!!p && typeof p === 'object' && !Array.isArray(p) && Object.keys(p).length > 0)
  if (!ok) errors.push('a bar record names its provenance (a non-blank string or a non-empty object)')
  return errors
}

/**
 * An ontology profile record (kind `ontology`, council/ontology/...): a profile the council cannot keep on main, such as
 * the Mechanics Atlas profile. `profile` names it (the name a lane asks ontology_profile for), `body` is the profile's
 * exact text, not blank and at most MAX_ONTOLOGY_BYTES. Its path must sit under council/ontology/, so the council's
 * record gate routes it to the store and never to a pull request.
 */
export function ontologyErrors(data: Record<string, unknown>): string[] {
  const errors: string[] = []
  if (typeof data.path === 'string' && !data.path.startsWith('council/ontology/'))
    errors.push('an ontology record comes from council/ontology/...')
  if (typeof data.profile !== 'string' || !ONTOLOGY_PROFILE_PATTERN.test(data.profile))
    errors.push('an ontology record names its profile (lowercase letters, digits, hyphen or underscore, at most 64 characters)')
  if (typeof data.body === 'string') {
    if (!/\S/.test(data.body)) errors.push('an ontology record carries its text in body, not blank')
    else if (Buffer.byteLength(data.body, 'utf8') > MAX_ONTOLOGY_BYTES)
      errors.push(`an ontology record's body is at most ${MAX_ONTOLOGY_BYTES} bytes (512 KB)`)
  }
  return errors
}
