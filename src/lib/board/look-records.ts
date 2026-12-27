/**
 * @file The dry run that binds old looks to the research record (the BAR) each serves (plan "How every look can name
 * the BAR it serves", step 3, Dec 12). It reads every look row, proposes a `serves` link to a record for each look that
 * names none, and writes nothing: Wendell or a steward approves the list before anything lands in the store.
 *
 * A look's record is found, most sure first: the record its own `record` field names, a `record:<id>` its prose
 * mentions, then a record another look of its strand (same `<stem>-look-N`) already serves or was matched to. Only
 * records that exist are proposed.
 */
import { mentionsIn } from './edges'
import { lookStrand, recordsServed } from './look-lineage'

export type LookMatchVia = 'record field' | 'prose mention' | 'strand'
export interface LookProposal { look: string; records: string[]; via: LookMatchVia; from?: string }
export interface LookRecordDryRun {
  looks: number
  bound: number
  toBind: number
  proposals: LookProposal[]
  unmatched: string[]
  /** Records a look named that the store doesn't hold; never proposed. */
  missing: { look: string; record: string }[]
  note: string
}

const PROSE = ['link', 'play', 'research', 'why', 'then', 'body', 'brief', 'result', 'question'] as const

/** The records a look names itself, and how. Pure. */
export function ownRecords(data: Record<string, unknown>): { records: string[]; via: LookMatchVia } | null {
  if (typeof data.record === 'string' && data.record.trim()) {
    const id = data.record.trim()
    return { records: [id.startsWith('record:') ? id : `record:${id}`], via: 'record field' }
  }
  const named = new Set<string>()
  for (const f of PROSE) for (const n of mentionsIn(data[f])) if (n.startsWith('record:')) named.add(n)
  return named.size ? { records: [...named], via: 'prose mention' } : null
}

/** Match every look to the records it serves. `exists` is the set of record ids (without `record:`) the store holds. Pure. */
export function matchLooks(looks: { docId: string; data: Record<string, unknown> }[], exists: Set<string>): LookRecordDryRun {
  const real = (rs: string[]) => rs.filter(r => exists.has(r.slice('record:'.length)))
  const missing: { look: string; record: string }[] = []
  const known = new Map<string, string[]>() // look id -> records it serves or was matched to
  const proposals: LookProposal[] = []
  let bound = 0
  const pending: { docId: string }[] = []
  for (const { docId, data } of looks) {
    const served = recordsServed(data)
    if (served.length) { bound++; known.set(docId, served); continue }
    const own = ownRecords(data)
    if (own) {
      for (const r of own.records) if (!exists.has(r.slice('record:'.length))) missing.push({ look: docId, record: r })
      const ok = real(own.records)
      if (ok.length) { proposals.push({ look: docId, records: ok, via: own.via }); known.set(docId, ok); continue }
    }
    pending.push({ docId })
  }
  // Strand: a look takes the records of its nearest sibling that has some, the earlier look first.
  const byStem = new Map<string, { id: string; n: number }[]>()
  for (const id of [...known.keys(), ...pending.map(p => p.docId)]) {
    const s = lookStrand(id)
    if (s) (byStem.get(s.stem) ?? byStem.set(s.stem, []).get(s.stem)!).push({ id, n: s.n })
  }
  const unmatched: string[] = []
  for (const { docId } of pending) {
    const s = lookStrand(docId)
    const sibs = s ? (byStem.get(s.stem) ?? []).filter(x => x.id !== docId && known.has(x.id))
      .sort((a, b) => Math.abs(a.n - s.n) - Math.abs(b.n - s.n) || a.n - b.n) : []
    if (sibs.length) proposals.push({ look: docId, records: known.get(sibs[0].id)!, via: 'strand', from: sibs[0].id })
    else unmatched.push(docId)
  }
  proposals.sort((a, b) => a.look.localeCompare(b.look))
  unmatched.sort()
  return {
    looks: looks.length, bound, toBind: proposals.length, proposals, unmatched, missing,
    note: 'Dry run: nothing was written. Each proposal adds links: [{to: <record>, kind: "serves"}] to that look once '
      + 'Wendell or a steward approves the list.',
  }
}
