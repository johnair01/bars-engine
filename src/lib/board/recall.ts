/**
 * @file Recall: what the board already holds on a subject, handed over when work on it starts.
 *
 * Wendell, 2027-01-01: "There should be a hook for waking up". A thread tuned a skirt for hours while two studies with
 * the answer sat in the store (weed-past-research-unseen-skirts-20270101-001). Nothing on the way in offered them, and a
 * shell hook cannot: many sessions run no repo hooks or cannot reach this site. The board answers every lane, so it
 * does the offering, on next_move (when a Wake Up is next) and on work_begin.
 *
 * It offers and never gates. A failed or empty read says so, because silence reads as "nobody has studied this".
 */
import { findResearch, type ResearchHit } from './store'

const LIMIT = 5
const QUERY_MAX = 300

export type Recall = { query: string; records: { id: string; title: string; answer?: string; supersededBy?: string }[]; line: string }

type Find = (query: string, limit: number, offset: number) => Promise<ResearchHit[]>

/** The words to look for: the subject without ids, links and the names of the moves, which match half the store. */
export function recallQuery(subject: string): string {
  return subject.replace(/https?:\/\/\S+/g, ' ').replace(/\b[a-z]{2,}-[a-z0-9-]*\d[a-z0-9-]*\b|\bcm[a-z0-9]{20,}\b/gi, ' ')
    .replace(/\b(wake|open|clean|grow|show)[ -]?up\b/gi, ' ').replace(/[^\p{L}\p{N}'\s-]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, QUERY_MAX)
}

export async function recall(subject: string, find: Find = findResearch): Promise<Recall | null> {
  const query = recallQuery(subject)
  if (!query) return null
  const again = 'Then call search_research with one or two plain words of your own.'
  try {
    const hits = await find(query, LIMIT, 0)
    const records = hits.map(h => ({ id: h.id, title: h.title, ...(h.answer ? { answer: h.answer } : {}), ...(h.supersededBy ? { supersededBy: h.supersededBy } : {}) }))
    return { query, records, line: records.length
      ? `The board may already hold this. Read the ones that fit with read_rows (collection records) before you build. ${again}`
      : `No stored research matched these words, which does not mean there is none. ${again}` }
  } catch {
    return { query, records: [], line: `The research could not be read just now, so this says nothing about what the board holds. ${again}` }
  }
}
