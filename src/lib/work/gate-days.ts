/**
 * @file How often chats leave the path, by day, from the counts the chat gate saves (council/tools/work_gate.py).
 * @description One record per chat per day, `gate-day-<date>-<chat>`, saved again as the day goes on, so only the newest
 * save of each counts. The baseline is the count made by hand from one transcript (record board-gate-wakeup-001): 93
 * working turns, the engine asked in at most 20 and a ticket held in at most 5. A miss with the gate on is a different
 * thing from a miss before it, so the two are shown beside each other and never subtracted.
 */
import type { PrismaClient } from '@prisma/client'

export const GATE_BASELINE = { record: 'board-gate-wakeup-001', workingTurns: 93, askedTheEngine: 20, heldATicket: 5 }
const COUNTS = ['working', 'refused', 'sentBack', 'stoppedAnyway', 'backOnPath'] as const
type Day = { date: string; chats: number; missesPerWorkingTurn: number | null } & Record<(typeof COUNTS)[number], number>

export async function gateDays(db: PrismaClient, days: number, now = new Date()) {
  const since = new Date(now.getTime() - days * 86_400_000)
  const heads = await db.boardDocHead.findMany({ where: { board: 'council', collection: 'records', docId: { startsWith: 'gate-day-' }, receivedAt: { gte: since } },
    orderBy: { receivedAt: 'desc' }, take: 1000, select: { saveId: true } })
  const saves = heads.length ? await db.boardSave.findMany({ where: { id: { in: heads.map(h => h.saveId) } }, select: { data: true } }) : []
  const byDay = new Map<string, Day>()
  for (const { data } of saves) {
    const d = (data ?? {}) as Record<string, unknown>
    const date = typeof d.date === 'string' ? d.date : ''
    if (!/^\d{4}-\d\d-\d\d$/.test(date)) continue
    const day = byDay.get(date) ?? { date, chats: 0, working: 0, refused: 0, sentBack: 0, stoppedAnyway: 0, backOnPath: 0, missesPerWorkingTurn: null }
    day.chats += 1
    for (const k of COUNTS) day[k] += typeof d[k] === 'number' ? (d[k] as number) : 0
    day.missesPerWorkingTurn = day.working ? Math.round(((day.refused + day.sentBack) / day.working) * 100) / 100 : null
    byDay.set(date, day)
  }
  return { days: [...byDay.values()].sort((a, b) => a.date.localeCompare(b.date)), baseline: GATE_BASELINE }
}
