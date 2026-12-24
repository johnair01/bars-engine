import { describe, expect, it, vi } from 'vitest'
import { blockSnapshot } from '../bottlenecks-db'
import { deliveryOf, readPull, shipNextProblems, type Pull } from '../pr-state'

vi.mock('server-only', () => ({}))

const at = '2026-12-23T00:00:00.000Z'
const pull = (p: Partial<Pull>): Pull => ({ node: 'pr:o/r#1', readAt: at, ...p })
const merged = pull({ state: 'closed', merged: true }), draft = pull({ state: 'open', draft: true })
const dropped = pull({ state: 'closed', merged: false }), unread = pull({ unread: 'GitHub answered 404' })

describe('deliveryOf', () => {
  it('delivers on a merge, blocks on an open or dropped one, and stays unknown when unread', () => {
    expect(deliveryOf([merged])).toBe('delivered')
    expect(deliveryOf([merged, dropped])).toBe('delivered')
    expect(deliveryOf([draft])).toBe('blocked')
    expect(deliveryOf([dropped])).toBe('blocked')
    expect(deliveryOf([merged, draft])).toBe('blocked')
    expect(deliveryOf([unread])).toBe('unknown')
    expect(deliveryOf([merged, unread])).toBe('unknown')
    expect(deliveryOf([])).toBe('unknown')
  })
})

describe('a done ticket in the block snapshot', () => {
  const db = {
    boardEdge: { findMany: async ({ where }: { where: { kind: string } }) =>
      where.kind === 'blocks' ? [{ fromNode: 'ticket:t1', toNode: 'ticket:t2', source: 'x' }]
        : where.kind === 'built_by' ? [{ fromNode: 'ticket:t1', toNode: 'pr:o/r#1' }] : [] },
    workTicket: { findMany: async () => [{ id: 't1', state: 'done', title: 'T' }] },
    $queryRaw: async () => [],
  } as never
  const snap = (p: Pull) => blockSnapshot([], db, async () => [p])

  it.each([['merged', merged, false, []], ['draft', draft, true, ['ticket:t1']], ['closed unmerged', dropped, true, ['ticket:t1']],
    ['unread', unread, null, ['ticket:t1']]] as const)('%s', async (_name, p, open, undelivered) => {
    const s = await snap(p)
    expect(s.open('ticket:t1')).toBe(open)
    expect(s.undelivered).toEqual(undelivered)
    expect(s.pulls[0].tickets).toEqual(['ticket:t1'])
  })
})

describe('readPull', () => {
  const answers = (body: unknown, status = 200) => (async (url: string) =>
    new Response(JSON.stringify(url.includes('check-runs') ? { check_runs: [{ status: 'completed', conclusion: 'failure' }] } : body), { status })) as typeof fetch

  it('reads state, labels and checks, and names what contradicts ship-next', async () => {
    const p = await readPull('pr:o/r#1', 't', answers({ state: 'open', draft: true, mergeable_state: 'dirty', labels: [{ name: 'ship-next' }], head: { sha: 'abc' } }))
    expect(p).toMatchObject({ state: 'open', draft: true, conflicting: true, checks: 'failing', head: 'abc' })
    expect(shipNextProblems(p)).toEqual(['draft', 'conflicting', 'failing checks'])
  })

  it('answers unread without a token or when GitHub refuses', async () => {
    expect((await readPull('pr:o/r#1', undefined)).unread).toBe('no GitHub token')
    expect((await readPull('pr:o/r#1', 't', answers({}, 404))).unread).toBe('GitHub answered 404')
  })
})
