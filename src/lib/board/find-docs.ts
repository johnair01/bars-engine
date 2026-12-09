import { kindsAs } from '@/lib/board/records'

/**
 * @file Find board documents by words, so a client that does not hold an exact id can still discover a record.
 * @description The pure half of the find_records tool and of read_rows' suggestions on a miss. `matchDocs` ranks heads
 * (id, title, path, kind, status and the start of the body) against a query; the store reads the heads. Kept apart
 * from the store so the matching is tested without a database.
 */

export type DocHead = {
  docId: string
  title: string | null
  path: string | null
  kind: string | null
  status: string | null
  /** The start of the body, enough to match and to show a snippet. */
  body: string | null
  receivedAt?: Date | string | null
}

export type DocMatch = Omit<DocHead, 'body' | 'receivedAt'> & { snippet: string | null; score: number }

export const BODY_HEAD_CHARS = 4000
const SNIPPET_CHARS = 200

/** Lowercase words of letters and digits, so "Sit / Stand", "sit-stand" and "sit_stand" all read as sit, stand. */
export function words(s: string): string[] {
  return s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []
}

const has = (hay: string | null | undefined, token: string) => !!hay && words(hay).some((w) => w.includes(token))

/**
 * Rank heads for a query. Every query word must appear somewhere in the id, title, path or body start (AND), so a
 * title typed whole finds its record. A hit in the title or id outranks one in the path, and that one outranks the
 * body. `kind` and `status` filter exactly (case-insensitive); `as` (e.g. `bar`) also takes every kind that specializes it, so `as: 'bar'` returns bars and research, while `kind: 'research'` stays research only. With no query words the filters alone choose, newest first.
 */
export function matchDocs(heads: DocHead[], opts: { query?: string; kind?: string; as?: string; status?: string; limit?: number } = {}): DocMatch[] {
  const tokens = words(opts.query ?? '')
  const kind = opts.kind?.trim().toLowerCase()
  const asKinds = opts.as?.trim() ? kindsAs(opts.as) : null
  const status = opts.status?.trim().toLowerCase()
  const limit = Math.max(1, Math.min(opts.limit ?? 20, 100))
  const out: (DocMatch & { at: number })[] = []
  for (const h of heads) {
    if (kind && (h.kind ?? '').toLowerCase() !== kind) continue
    if (asKinds && !asKinds.includes((h.kind ?? '').toLowerCase())) continue
    if (status && (h.status ?? '').toLowerCase() !== status) continue
    let score = 0
    let all = true
    for (const t of tokens) {
      if (has(h.docId, t) || has(h.title, t)) score += 3
      else if (has(h.path, t)) score += 2
      else if (has(h.body, t)) score += 1
      else { all = false; break }
    }
    if (!all) continue
    const body = (h.body ?? '').replace(/\s+/g, ' ').trim()
    const rest = { docId: h.docId, title: h.title, path: h.path, kind: h.kind, status: h.status }
    out.push({ ...rest, snippet: body ? body.slice(0, SNIPPET_CHARS) : null, score, at: h.receivedAt ? new Date(h.receivedAt).getTime() : 0 })
  }
  out.sort((a, b) => b.score - a.score || b.at - a.at || a.docId.localeCompare(b.docId))
  return out.slice(0, limit).map((m) => ({ docId: m.docId, title: m.title, path: m.path, kind: m.kind, status: m.status, snippet: m.snippet, score: m.score }))
}
