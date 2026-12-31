import type { PrismaClient } from '@prisma/client'

/**
 * The stalled row (Wendell, 2026-12-02: "work isn't complete until it's gotten to" a decision of his). A hold, a
 * failure and a lane that wanted workers and started none are three stops the machine already sees and used to keep to
 * itself: the reason sat on the ticket, or on the `tick` beat that the next tick overwrote, and he only found it by
 * asking for it. Each stop files one board record a day, written through the same sessionWrite as the close
 * (src/lib/close/store.ts), so it is a record in the store: no second queue, no schema change, nothing for a worker to
 * learn. The audit that named the stops is docs/WORK_STOPS_WITHOUT_A_DECISION.md.
 */
export type StallShape = 'held' | 'failed' | 'wants-workers'

/** The path a record names: where this row would live if it were a file (the records rule, src/lib/board/records.ts). */
export const STALL_PATH = 'board/work'

/** What the stop is, in one line: the row's own explanation, so it reads without opening a ticket. */
export const STALL_WHY: Record<StallShape, string> = {
  held: 'a ticket was held and nothing asked him',
  failed: 'a ticket failed and nothing asked him',
  'wants-workers': 'the lane wanted workers and none started',
}

/** The Pacific day the board keeps time by, the clock the close and the tick read. */
export function pacificDay(now: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles' }).format(now)
}

/** One row a stall shape a day, never one a ticket, so a stall that repeats files once and a busy day stays readable. */
export function stallDocId(shape: StallShape, day: string): string {
  return `work-stall-${day}-${shape}`
}

/** The ids a body already carries, read back so a second stall the same day adds to the row instead of replacing it. */
export function stallIds(body: string): string[] {
  const line = /^ids: (\[.*\])$/m.exec(body)
  if (!line) return []
  try {
    const v: unknown = JSON.parse(line[1])
    return Array.isArray(v) ? v.filter((id): id is string => typeof id === 'string' && id.trim().length > 0) : []
  } catch { return [] }
}

export function stallBody(shape: StallShape, day: string, ids: string[],
                          input: { lanes?: string[]; note?: string } = {}): string {
  const lanes = (input.lanes ?? []).filter(l => typeof l === 'string' && /\S/.test(l))
  const note = (input.note ?? '').trim().replace(/\s+/g, ' ').slice(0, 300)
  return [
    `# Work stalled: ${shape} (${day})`,
    '',
    `${STALL_WHY[shape]}. The work machine filed this when it saw the stop, not a worker, so the stop reaches the board`,
    'instead of waiting for him to find it.',
    '',
    `- tickets: ${ids.length}`,
    `- lanes: ${lanes.length ? lanes.join(', ') : 'unrecorded'}`,
    ...(note ? [`- last note: ${note}`] : []),
    '',
    `ids: ${JSON.stringify(ids)}`,
    '',
    'Ask a chat with the Council Board to steer the ticket (steer_ticket) or close it with its result. The board is at https://bars-engine.vercel.app/board/council.',
  ].join('\n')
}

/**
 * File the row, or nothing. Never throws: a board that cannot take the write must not fail the claim, the move or the
 * tick that saw the stop. Null when there is no board to write to (a test's fake, a client without the delegate), when
 * no ticket is named, or when the store refused the record.
 */
export async function fileStall(db: unknown, shape: StallShape,
                                input: { ids: string[]; lanes?: string[]; note?: string },
                                now = new Date()): Promise<string | null> {
  const write = (db as { boardSave?: { create?: unknown } } | null | undefined)?.boardSave
  if (!write || typeof write.create !== 'function') return null
  const ids = [...new Set(input.ids.filter(id => typeof id === 'string' && id.trim().length > 0))].slice(0, 50)
  if (!ids.length) return null
  const day = pacificDay(now)
  const docId = stallDocId(shape, day)
  try {
    // Loaded here, not at the top: the queue is read by tests whose client has no store, and a stall nobody can file
    // must cost them nothing.
    const [{ sessionWrite }, { latestDoc }] = await Promise.all([
      import('@/lib/board/session-write'), import('@/lib/board/store'),
    ])
    const prev = await latestDoc('council', 'records', docId)
    const body = prev && typeof prev.body === 'string' ? prev.body : ''
    const all = [...new Set([...stallIds(body), ...ids])].slice(0, 50)
    const res = await sessionWrite(db as Pick<PrismaClient, 'boardSave'>, [{
      collection: 'records', docId, mode: 'set',
      data: {
        kind: 'research', path: `${STALL_PATH}/${docId}.md`, title: `Work stalled: ${shape} (${day})`,
        status: 'stalled', strands: ['work-queues'], body: stallBody(shape, day, all, input),
      },
    }])
    return res.refused.length ? null : docId
  } catch { return null }
}
