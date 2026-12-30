/**
 * @file The shape contract for reads of the board's growing tables (ticket cmyae6pgx09qy2jy8h8r0ae7x).
 * @description whats_next failed on 2026-12-30 because it read every open ticket's whole `basis` at once (7.06 MB, over
 * Prisma's 5 MB limit), the day after graph_doctor failed the same way. Each tool broke only when its data grew past the
 * limit, because nothing checked the shape of a read before it shipped. This finds the reads that will break that way:
 * a `findMany` on a growing table that loads whole rows or a history column, with nothing that bounds how many rows
 * come back. Walk such a table with ticketPages in src/lib/work/ticket-read.ts instead. The test beside it (src/lib/work/__tests__/read-shape-guard.test.ts) fails a pull request that adds one,
 * and keeps the reads already there in a list that may only shrink.
 *
 * A read counts as bounded by an id or key list (`x: { in: ... }`), by one key (`id: x`, `docId: x`, `claimId: x`), or
 * by a literal `take` of 100 or less. Where the text cannot show the bound, a `// read-shape: bounded by ...` comment on
 * the line above says what bounds it, so a reviewer reads the reason. It is a text check, not a type check.
 * Pure: no imports, so `node --experimental-strip-types` can run it from a script.
 */

/** Growing tables, and the columns on each that carry history or bodies. */
export const GROWING: Record<string, string[]> = {
  workTicket: ['basis'],
  customBar: ['provenance', 'completionEffects', 'agentMetadata'],
  boardSave: ['data'],
  boardEdge: [],
  boardDocHead: [],
  vibulon: ['energy', 'face'],
}

export const MAX_TAKE = 100
/** Columns that name one row or a short list of rows: a read filtered by one of these is bounded by its caller. */
const KEYS = ['id', 'docId', 'saveId', 'sourceKey', 'ticketId', 'claimId', 'barId', 'fromNode', 'toNode'].join('|')
/** A comment on the line above a read that says why it is bounded when the text cannot show it. */
export const MARK = /\/\/\s*read-shape:\s*bounded\b/

export interface WideRead { file: string; line: number; model: string; why: string }

/** The text inside the call's parentheses, from just after `(`. */
function callText(src: string, open: number): string {
  let depth = 1
  let i = open
  while (i < src.length && depth) {
    const c = src[i]
    if (c === '(') depth++
    else if (c === ')') depth--
    i++
  }
  return src.slice(open, i - 1)
}

/** The `where: { ... }` object of a call, or '' when it has none or names it by a variable or a call. */
function whereText(text: string): string {
  const m = /\bwhere\s*:\s*\{/.exec(text)
  if (!m) return ''
  let depth = 1
  let i = m.index + m[0].length
  while (i < text.length && depth) {
    if (text[i] === '{') depth++
    else if (text[i] === '}') depth--
    i++
  }
  return text.slice(m.index + m[0].length, i - 1)
}

/** Why a findMany call on `model` is wide, or null when it is bounded or narrow. */
export function wideWhy(model: string, call: string): string | null {
  const text = call.replace(/\s+/g, ' ')
  const take = text.match(/\btake\s*:\s*(\d+)\b/)
  if (take && Number(take[1]) <= MAX_TAKE) return null
  const where = whereText(text)
  if (new RegExp(`\\b(?:${KEYS})\\s*:\\s*\\{\\s*in\\s*:`).test(where)) return null
  if (new RegExp(`(?:^|[\\s{,])(?:${KEYS})\\s*(?::\\s*(?![{\\s])|,|\\}|$)`).test(where)) return null
  const shape = !/\bselect\b/.test(text)
    ? 'whole rows'
    : (GROWING[model] ?? []).filter(col => new RegExp(`\\b${col}\\s*:\\s*true\\b`).test(text)).map(col => `whole ${col}`).join(', ')
  if (!shape) return null
  const cap = /\btake\s*:/.test(text) ? 'a take over 100 or not a literal' : 'no take'
  return `${shape}, ${cap}`
}

/** Every wide read in one source file. */
export function wideReads(file: string, src: string): WideRead[] {
  const out: WideRead[] = []
  for (const model of Object.keys(GROWING)) {
    const re = new RegExp(`\\b${model}\\.findMany\\(`, 'g')
    for (let m = re.exec(src); m; m = re.exec(src)) {
      const before = src.slice(0, m.index).split('\n')
      if (MARK.test(before.at(-2) ?? '') || MARK.test(before.at(-1) ?? '')) continue
      const why = wideWhy(model, callText(src, m.index + m[0].length))
      if (why) out.push({ file, line: src.slice(0, m.index).split('\n').length, model, why })
    }
  }
  return out.sort((a, b) => a.line - b.line)
}

/** Wide reads per file, as `file#model` to a count: the shape the ratchet list keeps. */
export function countWide(reads: WideRead[]): Record<string, number> {
  const out: Record<string, number> = {}
  for (const r of reads) out[`${r.file}#${r.model}`] = (out[`${r.file}#${r.model}`] ?? 0) + 1
  return Object.fromEntries(Object.entries(out).sort(([a], [b]) => a.localeCompare(b)))
}
