import { describe, expect, it, vi } from 'vitest'

/**
 * The walk: one ticket played from claim to close through all five moves, where every step is taken from what the engine
 * answers and nothing else (ticket cmy23g2tg0qtc9o99q9cgmjzn, done line one). The agent never picks a move or a tool:
 * - the move comes from next_move's rule module answer (`next`), and must equal the claim's own `nextStage`, so the claim
 *   and the move records answer one state;
 * - the tools come from `callsFor` (the BAR, then the record), and each tool must exist in the published catalog;
 * - the fields come from `needs`, filled by `fill` below, which only reads the needs lines;
 * - the claim moves through the transition its stage names: work_advance, or work_finish at Show Up;
 * - after each advance the server's practice witness binds the two, so next_move's workFrame answers `matched`.
 * The fake store below is the one loop.test.ts uses for the claim tables.
 */
vi.mock('server-only', () => ({}))

import { advanceLoopWork, beginLoopWork, finishLoopWork, type LoopDeps, type LoopWho } from '@/lib/work/loop'
import { callsFor, practiceWitnessFor, withPracticeWitness, type SignedSave } from '@/lib/mcp/loop-tools'
import { boardTools } from '@/lib/mcp/tool-catalog'
import { ledgerEntry, projectWorkFrame, type LedgerWitness } from '@/lib/board/move-log'
import { checkMove, MOVE_RULES_VERSION, nextMove, ROOT_FRAME, withReceipt, type MoveRecord, type NextMove } from '@/lib/board/move-rules'

const NOW = new Date('2026-12-27T20:30:00Z')
type Row = Record<string, any>

function fakeLoopDb(tickets: Row[], lanes: Row[] = []) {
  const sessions: Row[] = [], claims: Row[] = [], moves: Row[] = [], receipts: Row[] = []
  let sequence = 0
  const copy = (v: unknown): any => v instanceof Date ? new Date(v.getTime())
    : Array.isArray(v) ? v.map(copy)
      : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, copy(x)]))
        : v
  const pick = (row: Row, where: Row) => Object.entries(where).every(([k, v]) => row[k] === v)
  const conditions = (row: Row, where: Row) => Object.entries(where).every(([k, v]) => {
    if (k === 'sessionId' && v && typeof v === 'object' && Array.isArray(v.in)) return v.in.includes(row.sessionId)
    if (k === 'state' && v && typeof v === 'object' && Array.isArray(v.in)) return v.in.includes(row.state)
    if (v && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Date)) {
      if ('gt' in v) return row[k] instanceof Date && row[k] > v.gt
      if ('gte' in v) return row[k] instanceof Date && row[k] >= v.gte
      if ('lt' in v) return row[k] instanceof Date && row[k] < v.lt
      if ('lte' in v) return row[k] instanceof Date && row[k] <= v.lte
    }
    if (v === null) return row[k] == null
    return row[k] === v
  })
  const snapshot = () => ({ tickets: copy(tickets), sessions: copy(sessions), claims: copy(claims), moves: copy(moves), receipts: copy(receipts) })
  const restore = (s: ReturnType<typeof snapshot>) => {
    for (const [arr, saved] of [[tickets, s.tickets], [sessions, s.sessions], [claims, s.claims], [moves, s.moves], [receipts, s.receipts]] as [Row[], Row[]][]) {
      arr.length = 0
      arr.push(...saved)
    }
  }
  const db: any = {
    $transaction: async (fn: (tx: unknown) => Promise<unknown>) => {
      const snap = snapshot()
      try { return await fn(db) } catch (e) { restore(snap); throw e }
    },
    workTicket: {
      findUnique: async ({ where }: Row) => tickets.find(t => t.id === where.id) ?? null,
      findFirst: async ({ where }: Row) => tickets.find(t => pick(t, where)) ?? null,
      findMany: async ({ where }: Row) => tickets.filter(t => !where || conditions(t, where)),
      count: async ({ where }: Row) => tickets.filter(t => !where || conditions(t, where)).length,
      update: async ({ where, data }: Row) => {
        const t = tickets.find(x => x.id === where.id)!
        Object.assign(t, copy(data))
        return t
      },
      updateMany: async ({ where, data }: Row) => {
        const hit = tickets.filter(t => conditions(t, where))
        hit.forEach(t => Object.assign(t, copy(data)))
        return { count: hit.length }
      },
    },
    workLane: {
      findUnique: async ({ where }: Row) => lanes.find(l => l.lane === where.lane) ?? null,
      findMany: async () => lanes,
    },
    workLoopSession: {
      create: async ({ data }: Row) => { const row = { createdAt: NOW, updatedAt: NOW, endedAt: null, endReason: null, ticketId: null, claimId: null, leaseUntil: null, ...copy(data) }; sessions.push(row); return row },
      findUnique: async ({ where }: Row) => sessions.find(s => s.id === where.id) ?? null,
      findMany: async ({ where }: Row) => sessions.filter(s => conditions(s, where ?? {})),
      count: async ({ where }: Row) => sessions.filter(s => conditions(s, where)).length,
      update: async ({ where, data }: Row) => { const row = sessions.find(s => s.id === where.id)!; Object.assign(row, copy(data)); return row },
      updateMany: async ({ where, data }: Row) => {
        const hit = sessions.filter(s => conditions(s, where))
        hit.forEach(s => Object.assign(s, copy(data)))
        return { count: hit.length }
      },
    },
    workLoopClaim: {
      create: async ({ data }: Row) => { const row = { status: 'active', endedAt: null, endReason: null, ...copy(data) }; claims.push(row); return row },
      findUnique: async ({ where }: Row) => claims.find(c => c.id === where.id) ?? null,
      findMany: async ({ where }: Row) => claims.filter(c => conditions(c, where)),
      update: async ({ where, data }: Row) => { const row = claims.find(c => c.id === where.id)!; Object.assign(row, copy(data)); return row },
      updateMany: async ({ where, data }: Row) => {
        const hit = claims.filter(c => conditions(c, where))
        hit.forEach(c => Object.assign(c, copy(data)))
        return { count: hit.length }
      },
    },
    workLoopMove: {
      create: async ({ data }: Row) => {
        sequence += 1
        const row = { id: data.id ?? `m${sequence}`, status: 'open', exemption: null, summary: null, evidence: null, openedAt: NOW, closedAt: null, ...copy(data) }
        moves.push(row); return row
      },
      findMany: async ({ where }: Row) => moves.filter(m => conditions(m, where)).sort((a, b) => a.ordinal - b.ordinal),
      update: async ({ where, data }: Row) => { const row = moves.find(m => m.id === where.id)!; Object.assign(row, copy(data)); return row },
      updateMany: async ({ where, data }: Row) => {
        const hit = moves.filter(m => conditions(m, where))
        hit.forEach(m => Object.assign(m, copy(data)))
        return { count: hit.length }
      },
    },
    workLoopReceipt: {
      create: async ({ data }: Row) => { const row = { createdAt: NOW, ...copy(data) }; receipts.push(row); return row },
      findFirst: async ({ where, orderBy }: Row) => {
        const rows = receipts.filter(r => pick(r, where))
        return rows.sort((a, b) => orderBy?.createdAt === 'desc' ? b.createdAt - a.createdAt : a.createdAt - b.createdAt)[0] ?? null
      },
      findUnique: async ({ where }: Row) => receipts.find(r => r.id === where.id) ?? null,
    },
  }
  const deps: LoopDeps = {
    claimTicket: (async (_db: unknown, lane: string, by: string, now: Date, id?: string) => {
      const t = tickets.find(x => x.lane === lane && x.state === 'ready' && (!id || x.id === id))
      if (!t) return null
      t.state = 'claimed'; t.claimedBy = by; t.attempts += 1; t.leaseUntil = new Date(now.getTime() + 6 * 60 * 60 * 1000)
      return { ...t }
    }) as never,
    moveTicket: (async (_db: unknown, id: string, lane: string | null, move: string, result: string | null, now: Date) => {
      const t = tickets.find(x => x.id === id)!
      if (t.state !== 'claimed' || (lane && t.lane !== lane)) return { ok: false as const, status: 409, error: 'not claimed in lane' }
      if (move === 'release') {
        t.state = 'ready'; t.claimedBy = null; t.result = result; t.leaseUntil = null
        return { ok: true as const, ticket: { ...t } }
      }
      if (move !== 'done') return { ok: false as const, status: 400, error: 'test only closes and releases' }
      t.state = 'done'; t.result = result; t.doneAt = now; t.leaseUntil = null
      return { ok: true as const, ticket: { ...t } }
    }) as never,
  }
  return { db, deps, tickets, lanes, sessions, claims, moves, receipts }
}

const WHO: LoopWho = { via: 'council-token' }
const T = 'cmxwalkticket01'
const SHA = '21beb1168315f999fe8f01557b7ca579de31cd052278869b0a15d2e93f816adb'
const roll = (faceId: string, grammar: string[]) => ({ die: 'd20', faceId, dieSha: SHA, method: 'mulberry32 seed 0', result: { grammar } })
const ROLLS = [roll('aligned-action-001-07', ['Poignance', 'Bliss', 'Triumph']), roll('aligned-action-001-03', ['Poignance', 'Bliss', 'Triumph'])]

/** The fields a move carries, read off the engine's `needs` lines and nothing else. */
function fill(answer: NextMove): Partial<MoveRecord> {
  const out: Record<string, unknown> = {}
  for (const need of answer.needs) {
    const key = need.split(/[\s.(]/)[0]
    if (key === 'cites') out.cites = [`ticket:${T}`]
    else if (key === 'unpacking') out.unpacking = {
      q1: { answer: 'One state for the claim and the records.', sources: [`ticket:${T}`] }, q2: [{ feeling: 'Triumph', origin: 'rolled' }],
      q3: { answer: 'Two machines.', sources: [`ticket:${T}`] }, q4: [{ feeling: 'Despair', origin: 'rolled' }],
      q5: [{ feeling: 'Triumph', logic: 'the loop carries itself', simulated: true }, { feeling: 'Despair', logic: 'nothing changes', simulated: true }],
      q6: { answer: 'A stale client.', simulated: true },
    }
    else if (key === 'rolls') out.rolls = ROLLS
    else if (key === 'block') out.block = 'the step the engine named'
    else if (key === 'card') { const m = /points to ([a-z_]+)/.exec(need); if (m) out.card = m[1] }
    else if (key === 'plot') out.plot = { domain: 'SKILLFUL_ORGANIZING', campaign: `ticket:${T}` }
    else if (key === 'options') out.options = [{ option: 'Play the move the engine names.', state: 'offered', why: 'It is the only legal one.' }]
    else if (key === 'answeredBy') out.answeredBy = { q1: { by: 'agent' }, q3: { by: 'record' } }
    else if (key === 'builds') out.builds = ['src/lib/mcp/__tests__/walk-loop.test.ts']
    else if (key === 'feedings') out.feedings = [{ face: 'architect', compost: `move-${T}-cleanup`, capability: 'The walk can name its next move.' }]
    else if (key === 'shows') out.shows = ['npx vitest run src/lib/mcp/__tests__/walk-loop.test.ts (exit 0)']
    else if (key === 'reached') { const stages = /\(([^)]*)\)/.exec(need)?.[1].split(', ') ?? []; out.reached = stages.at(-1) }
  }
  return out as Partial<MoveRecord>
}

describe('the walk: a ticket played only from what the engine names', () => {
  it('claims, plays Wake Up through Show Up and closes, with the claim and the records in one state', async () => {
    const { db, deps, tickets, claims, moves, receipts } = fakeLoopDb([{
      id: T, title: 'Walk', brief: 'Walk the loop.', basis: { rows: ['r1'] }, lane: 'claude', lanes: ['claude'],
      state: 'ready', claimedBy: null, leaseUntil: null, attempts: 0, result: null }])
    const published = new Map(boardTools().map((t) => [t.name, t.inputSchema?.properties ?? {}]))
    const saves: SignedSave[] = []
    const ledger = () => saves.map((s) => ledgerEntry(s.data)!)
    const witnesses = (): LedgerWitness[] => saves.map((s) => ({ docId: s.docId, saveId: s.saveId, record: ledgerEntry(s.data)! }))

    const begun = await beginLoopWork(db, { ticketId: T, by: 'walk-chat', who: WHO, now: NOW }, deps)
    if (!begun.ok) throw new Error(begun.error)
    const fence = { sessionKey: begun.sessionKey, claimId: begun.claim.id, fencingToken: begun.claim.fencingToken, who: WHO }
    let stage: string = begun.nextStage
    const played: string[] = []

    for (let turn = 0; turn < 10 && tickets[0].state !== 'done'; turn++) {
      const answer = nextMove(ledger(), ROOT_FRAME)
      expect(answer.next, `turn ${turn}: the records and the claim answer one state`).toBe(stage)
      const calls = callsFor(T, answer)
      expect(calls.map((c) => c.tool)).toEqual(['create_custom_bar', 'log_move'])
      for (const c of calls) for (const arg of Object.keys(c.args)) expect(published.get(c.tool), `${c.tool}.${arg}`).toHaveProperty(arg)

      // The record is the named log_move call's arguments plus what `needs` asks, checked by the one rule module.
      // log_move fills in who gave each answer the record already shows (withReceipt) before it checks the record.
      const record = withReceipt({ ...(calls[1].args as unknown as MoveRecord), ...fill(answer) } as MoveRecord, { actor: 'agent' })
      const verdict = checkMove(ledger(), record, { actor: 'agent' })
      expect(verdict.ok ? [] : verdict.reasons, `turn ${turn}: ${answer.next}`).toEqual([])
      const n = saves.length + 1
      saves.push({ docId: `move-${T}-${answer.next.toLowerCase()}-2026-12-27-${n}`, saveId: `save-${n}`,
        data: { provenance: { rules: MOVE_RULES_VERSION, ticket: T, record, claimId: begun.claim.id } } })
      played.push(answer.next)

      if (stage === 'showUp') {
        const done = await finishLoopWork(db, { ...fence, summary: 'Walked the loop.', evidence: { check: { command: 'npx vitest run', exit: 0 } }, now: NOW }, deps)
        if (!done.ok) throw new Error(done.error)
        break
      }
      const witness = practiceWitnessFor(T, begun.claim.id, stage as never, saves)
      expect(witness, `turn ${turn}: the server finds the signed record`).not.toBeNull()
      const advanced = await advanceLoopWork(db, { ...fence, summary: `played ${stage}`, evidence: withPracticeWitness(undefined, witness), now: NOW })
      if (!advanced.ok) throw new Error(advanced.error)
      const receipt = receipts.at(-1)!
      const native = moves.find((m) => m.id === receipt.moveId)!
      const frame = projectWorkFrame(T, ROOT_FRAME, witnesses(), receipt as never, native as never, claims[0] as never)
      expect(frame, `turn ${turn}: next_move sees the claim's move`).toMatchObject({ status: 'matched', authority: 'none', completedMove: stage, nativeNextAtReceipt: advanced.nextStage })
      stage = advanced.nextStage
    }

    expect(played).toEqual(['wakeUp', 'openUp', 'cleanUp', 'growUp', 'showUp'])
    expect(tickets[0].state).toBe('done')
    expect(nextMove(ledger(), ROOT_FRAME).next).toBe('returned')
    expect(moves.map((m) => [m.move, m.status])).toEqual([['wakeUp', 'done'], ['openUp', 'done'], ['cleanUp', 'done'], ['growUp', 'done'], ['showUp', 'done']])
  })

  it('refuses a move the engine did not name, before anything is written', () => {
    const verdict = checkMove([], { move: 'growUp', builds: ['x'] } as MoveRecord, { actor: 'agent' })
    expect(verdict.ok).toBe(false)
  })
})
