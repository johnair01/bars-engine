/**
 * @file Two refusals on a board row (ticket cmy364d160s9v9o99hbs6qy6q; both happened on 2026-12-25):
 *
 *  - a question he answered keeps what he read: its question, title, options and batch. A session had posted a different
 *    question over the answered `ship-batch-2`, so his saved "A" pointed at words he never saw. A new question takes a new id;
 *  - a ship question (`ship-batch-<n>`) posts only after the six faces' read of that batch is stored
 *    (`ship-batch-read-<n>`), and only for the same pull requests at the same commits (board `ship-align-1`, answer B).
 *    It names its batch ticket as `carrier`, so his answer wakes that ticket (src/lib/work/carrier.ts).
 *
 * Both sit in sessionWriteGoverned, so the MCP tools and the session-writes route answer the same way. The checks are
 * pure; the store reads come in through SettledStore.
 */
import { answerOf, carrierId, type AnswerDoc } from '@/lib/work/ticket'
import { canonical, type SessionDoc } from './session-write'

type Doc = Record<string, unknown>
export type SettledStore = (collection: string, docId: string) => Promise<Doc | null>

/** What he judged when he answered. Pictures, links and lineage may still be repaired. */
export const SETTLED_FIELDS = ['kind', 'q', 'title', 'options', 'batch'] as const
const SHIP_ROW = /^ship-batch-(\d+)$/
const ENTRY = /^#?(\d+)@([0-9a-f]{40})$/

/** Did he answer? "Later" is not an answer, so a deferred question may still be rewritten before it comes back. */
export function isAnswered(save: Doc | null, resolved: Doc | null): boolean {
  if (save && (answerOf(save as AnswerDoc) || (typeof save.steer === 'string' && save.steer.trim()))) return true
  return typeof resolved?.decision === 'string' && resolved.decision !== '' && resolved.decision !== 'deferred'
}

export function changedFields(prev: Doc, next: Doc): string[] {
  return SETTLED_FIELDS.filter(f => canonical(prev[f] ?? null) !== canonical(next[f] ?? null))
}

/** A batch as `<number>@<40-character commit>` entries, sorted; null when it is missing, empty, malformed or repeats a number. */
export function batchOf(v: unknown): string[] | null {
  if (!Array.isArray(v) || !v.length) return null
  const found = v.map(e => (typeof e === 'string' ? ENTRY.exec(e.trim()) : null))
  if (found.some(m => !m)) return null
  const numbers = found.map(m => m![1])
  return new Set(numbers).size === numbers.length ? found.map(m => `${m![1]}@${m![2]}`).sort() : null
}

/** Is this row the question that ships a batch? By its id or its strand, so a different id does not walk past the read. */
export const isShipRow = (docId: string, data: Doc) =>
  data.kind === 'questions' && (/^ship-batch(-|$)/.test(docId) || data.strand === 'ship-batch')

export async function shipReadRefusal(docId: string, data: Doc, store: SettledStore): Promise<string | null> {
  const n = SHIP_ROW.exec(docId)?.[1]
  if (!n) return 'a ship question is named ship-batch-<n>, the number on its batch ticket'
  const batch = batchOf(data.batch)
  if (!batch) return 'a ship question needs `batch`, one "<pull request>@<40-character commit>" for each pull request the six faces read'
  if (!carrierId(data.carrier)) return 'a ship question names its `carrier`, the id of its batch ticket, so his answer wakes that ticket and files no second one'
  const readId = `ship-batch-read-${n}`
  const read = await store('records', readId)
  if (read?.kind !== 'pass') return `the six faces have not read this batch: store their pass as records/${readId} with the same \`batch\` first`
  const seen = batchOf(read.batch)
  if (!seen) return `records/${readId} does not say which commits it read: give it \`batch\``
  const differ = [...batch.filter(e => !seen.includes(e)), ...seen.filter(e => !batch.includes(e))]
  if (differ.length) return `the read and the question name different batches (${differ.map(e => `#${e.slice(0, e.indexOf('@') + 8)}`).join(', ')}): read what ships, then ask`
  // An option's `then` is what the shipping session carries out, so it may only name what was read.
  const numbers = new Set(batch.map(e => e.split('@')[0]))
  const thens = (Array.isArray(data.options) ? data.options : []).map(o => String((o as Doc | null)?.then ?? '')).join(' ')
  const extra = [...new Set([...thens.matchAll(/#(\d+)/g)].map(m => m[1]))].filter(x => !numbers.has(x))
  return extra.length ? `an option ships ${extra.map(x => `#${x}`).join(', ')}, which the six faces did not read in this batch` : null
}

/** Refusals by docId for the rows in one write. A row that changes nothing is never refused. */
export async function settledRefusals(docs: SessionDoc[], store: SettledStore): Promise<Map<string, string>> {
  const out = new Map<string, string>()
  for (const d of docs) {
    if (d.collection !== 'rows' || !d.data || typeof d.data !== 'object' || Array.isArray(d.data)) continue
    const prev = await store('rows', d.docId)
    const next: Doc = d.mode === 'update' && prev ? { ...prev, ...(d.data as Doc) } : (d.data as Doc)
    if (prev && canonical(prev) === canonical(next)) continue
    if (prev?.kind === 'questions') {
      const [save, resolved] = await Promise.all([store('questions', d.docId), store('resolved', `questions--${d.docId}`)])
      if (isAnswered(save, resolved)) {
        const changed = changedFields(prev, next)
        if (changed.length) out.set(d.docId, `he already answered this question, so its ${changed.join(', ')} cannot change. Post the new question under a new id`)
        continue
      }
    }
    if (isShipRow(d.docId, next)) {
      const why = await shipReadRefusal(d.docId, next, store)
      if (why) out.set(d.docId, why)
    }
  }
  return out
}
