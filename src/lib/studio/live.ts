/** The Studio's read of the board store (Postgres): his saves and the work tickets, shaped as the run's records the
 * fleet, the Shaman's loop and the Stores draw. Nothing is read from six-faces-council main and nothing is cached here,
 * so a save shows on the next load. `readLive` throws when the store cannot be read; each caller shows its cold state.
 *
 *   an answer, a step tick or a placement   a record of its own, at the time he saved it
 *   work still owed on his answers          an open work ticket (ready, claimed, held or failed) resting on a board row
 *   work landed (the Foundry's seed)        such a ticket's doneAt
 *
 * The database is imported inside the reads, so the pure halves load with no server. */
import type { ShamanPull, StepDoc } from './shaman'
import type { Placement } from './stores'

/** One document's latest save, cut to the fields the Studio reads. */
export type Save = { collection: string; docId: string; receivedAt: Date; data: Record<string, unknown> }
export type Ticket = { id: string; sourceKey: string; title: string; state: string; createdAt: Date; doneAt: Date | null; basis: unknown }
export type Run = { pulls: ShamanPull[]; builds: string[] }

const FIELDS = ['choice', 'choices', 'status', 'steer', 'savedAt', 'deferred', 'do', 'text', 'why', 'at', 'what', 'done', 'doneAt',
  'note', 'noteAt', 'deprecated', 'retired', 'blocking', 'holds', 'aiBack', 'discards', 'run', 'thing', 'kind', 'words', 'to',
  'price', 'state', 'crate']
/** Ticket keys an answer of his files under (src/lib/work/ticket.ts); chat replies and lane cards are not board work. */
const ANSWER_KEY = /^council\/(questions|positions|steps)\/([^@]+)/

/** Every step and placement, and the answers saved since `since`; then the tickets still open or finished since it. */
export async function readLive(since: Date): Promise<{ saves: Save[]; tickets: Ticket[] }> {
  const [{ db }, { Prisma }, { EXECUTION_LANE }, { allTicketPages, ticketPages }] = await Promise.all([
    import('@/lib/db'), import('@prisma/client'), import('@/lib/work/execution-fence'), import('@/lib/work/ticket-read')])
  const [saves, tickets] = await Promise.all([
    db.$queryRaw<Save[]>`
      SELECT collection, doc_id AS "docId", received_at AS "receivedAt",
        (SELECT coalesce(jsonb_object_agg(e.key, e.value), '{}'::jsonb) FROM jsonb_each(latest.data) e
         WHERE e.key IN (${Prisma.join(FIELDS)})) AS data
      FROM (
        SELECT DISTINCT ON (collection, doc_id) collection, doc_id, received_at, data FROM board_saves
        WHERE board = 'council' AND (collection IN ('steps', 'stores')
          OR (collection IN ('questions', 'positions') AND received_at >= ${since}))
        ORDER BY collection, doc_id, received_at DESC, id DESC
      ) latest`,
    // Only `basis.carried`, in pages: every open ticket's whole basis passed 5 MB (2026-12-30).
    allTicketPages(ticketPages<Omit<Ticket, 'basis'> & { carried: unknown }>(db, {
      where: Prisma.sql`lane <> ${EXECUTION_LANE} AND (state IN ('ready', 'claimed', 'held', 'failed') OR (state = 'done' AND done_at >= ${since}))`,
      fields: Prisma.sql`source_key AS "sourceKey", title, state, done_at AS "doneAt", basis -> 'carried' AS carried`, page: 500 })),
  ])
  return { saves, tickets: tickets.map(({ carried, ...t }) => ({ ...t, basis: { carried } })) }
}

/** The words of the cards named, from their rows; a settled card keeps its row, so an answer still has its text. */
export async function rowWords(ids: string[]): Promise<Record<string, string>> {
  if (!ids.length) return {}
  const [{ db }, { Prisma }] = await Promise.all([import('@/lib/db'), import('@prisma/client')])
  const rows = await db.$queryRaw<{ docId: string; words: string | null }[]>`
    SELECT DISTINCT ON (doc_id) doc_id AS "docId", coalesce(data->>'q', data->>'pos') AS words FROM board_saves
    WHERE board = 'council' AND collection = 'rows' AND doc_id IN (${Prisma.join(ids)})
    ORDER BY doc_id, received_at DESC, id DESC`
  return Object.fromEntries(rows.filter(r => r.words).map(r => [r.docId, r.words!]))
}

const str = (v: unknown) => (typeof v === 'string' ? v : '')
const obj = (v: unknown) => (v && typeof v === 'object' ? v as Record<string, unknown> : null)

/** The row a ticket rests on, as `collection/id`; null when it rests on no answer of his. */
function rowOf(t: Ticket): { row: string; at: string } | null {
  const carried = obj(t.basis)?.carried
  const last = Array.isArray(carried) ? obj(carried[carried.length - 1]) : null
  const m = ANSWER_KEY.exec(str(last?.key)) ?? ANSWER_KEY.exec(t.sourceKey)
  return m ? { row: `${m[1]}/${m[2]}`, at: str(last?.at) || t.createdAt.toISOString() } : null
}

/** The saves and tickets since `since` as the run's records, oldest first. */
export function runOf(saves: Save[], tickets: Ticket[], since: Date): Run {
  const from = since.getTime(), pulls: ShamanPull[] = [], builds: string[] = []
  const add = (at: string, stem: string, rest: Partial<ShamanPull>) => {
    const t = Date.parse(at)
    if (!Number.isNaN(t) && t >= from) pulls.push({ at: new Date(t).toISOString(), stem, answers: {}, steps: [], needs_work: [], ...rest })
  }
  for (const { collection, docId: id, data: d, receivedAt } of saves) {
    const savedAt = str(d.savedAt) || receivedAt.toISOString()
    if (collection === 'questions' || collection === 'positions') {
      const choice = Array.isArray(d.choices) && d.choices.length ? d.choices.filter(Boolean).join(', ') : str(d.choice)
      const status = str(d.status)
      if (d.deferred || !(choice || status || str(d.steer).trim())) continue
      const kind = collection === 'questions' ? 'question' : 'position'
      add(savedAt, 'save', { answers: { [id]: { kind, choice, status, savedAt } as ShamanPull['answers'][string] } })
    } else if (collection === 'steps') {
      const does = str(d.do), note = str(d.note).trim()
      const step = (at: string, what: string) => add(at, 'save', { steps: [{ id, at, what, note, do: does } as ShamanPull['steps'][number]] })
      if (d.done === true && d.doneAt) step(str(d.doneAt), 'ticked')
      if (note && d.noteAt) step(str(d.noteAt), 'note')
      if (obj(d.deprecated)) step(str(obj(d.deprecated)!.at), 'deprecated')
      for (const x of Array.isArray(d.discards) ? d.discards : []) step(str(obj(x)?.at), 'discarded')
      if (obj(d.aiBack)) step(str(obj(d.aiBack)!.at), 'back to AI')
    } else if (collection === 'stores' && str(d.to)) {
      add(savedAt, 'save', { steps: [{ id, at: savedAt, what: 'stores', do: str(d.words) }] })
    }
  }
  for (const t of tickets) {
    const r = rowOf(t)
    if (!r) continue
    if (t.state === 'done') { if (t.doneAt && t.doneAt.getTime() >= from) builds.push(t.doneAt.toISOString()) }
    else add(r.at, `ticket-${t.id}`, { needs_work: [`${r.row}: ${t.title}`] })
  }
  return { pulls: pulls.sort((a, b) => a.at.localeCompare(b.at)), builds }
}

const docs = (saves: Save[], collection: string) =>
  Object.fromEntries(saves.filter(s => s.collection === collection).map(s => [s.docId, s.data]))
export const stepsOf = (saves: Save[]) => docs(saves, 'steps') as Record<string, StepDoc>
export const placedOf = (saves: Save[]) => docs(saves, 'stores') as Record<string, Placement>
