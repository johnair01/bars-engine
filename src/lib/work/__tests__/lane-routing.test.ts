/**
 * Lane routing semantics (spec .specify/specs/lane-routing-semantics, 2026-12-03): preferred lanes overflow as before,
 * required lanes never do, the kind of work can be named outright, and every ticket keeps why it went where it went.
 */
import { describe, expect, it, vi } from 'vitest'
import { pushTicket, setLaneDry, steerTicket, RouteRequestError } from '../queue'
import { checkRouteRequest, routeLane, ticketKind, waitAge, type RouteRecord } from '../lanes'
import { postChatTicket } from '../chat-ticket'

type T = Record<string, unknown>
function fakeDb(tickets: T[], lanes: { lane: string; dry: boolean; dryUntil: Date | null }[] = []) {
  return {
    workLane: {
      findMany: vi.fn(async () => lanes.filter(l => l.dry)),
      upsert: vi.fn(async ({ create }: { create: { lane: string; dry: boolean; dryUntil: Date | null } }) => {
        const i = lanes.findIndex(l => l.lane === create.lane); if (i >= 0) lanes[i] = create; else lanes.push(create)
      }),
    },
    workTicket: {
      findUnique: vi.fn(async ({ where }: { where: { id?: string; sourceKey?: string } }) =>
        tickets.find(t => (where.id && t.id === where.id) || (where.sourceKey && t.sourceKey === where.sourceKey)) ?? null),
      findMany: vi.fn(async ({ where }: { where: { lane: string; state: string } }) =>
        tickets.filter(t => t.lane === where.lane && t.state === where.state)),
      groupBy: vi.fn(async () => {
        const tally = new Map<string, number>()
        for (const t of tickets) if (t.state === 'ready' || t.state === 'claimed') tally.set(t.lane as string, (tally.get(t.lane as string) ?? 0) + 1)
        return [...tally].map(([lane, n]) => ({ lane, _count: { _all: n } }))
      }),
      create: vi.fn(async ({ data }: { data: T }) => { const t = { id: 'n' + tickets.length, state: 'ready', ...data }; tickets.push(t); return t }),
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: T }) => {
        const t = tickets.find(x => x.id === where.id)!; Object.assign(t, data); return t }),
      updateMany: vi.fn(async () => ({ count: 0 })),
    },
  } as never
}
const full = (lane: string, n: number) => Array.from({ length: n }, (_, i) => ({ id: `${lane}-${i}`, lane, state: 'claimed', sourceKey: `${lane}-${i}` }))
const dryLane = (lane: string) => ({ lane, dry: true, dryUntil: null })
const routeOfT = (t: unknown) => ((t as { basis: { route: RouteRecord } }).basis.route)
const plain = { sourceKey: 'k', title: 'Add a retry button to the harbour page', brief: 'Wire the button.',
  basis: { rows: [] as string[], answer: '', label: '', steer: '', savedAt: '' }, lanes: ['claude'] as ('claude')[] }

describe('preferred lanes (the default, unchanged for existing clients)', () => {
  it('still overflows a build to the shortest lit deck when Claude is at the ceiling, and says so', async () => {
    const t = (await pushTicket(fakeDb(full('claude', 20)), plain)).ticket
    expect(t.lane).toBe('deepai')
    expect(routeOfT(t)).toMatchObject({ requested: ['claude'], mode: 'prefer', kind: 'build', kindSource: 'inferred', effective: 'deepai', reason: 'ceiling' })
  })
  it('keeps the old leniency: an unknown lane is dropped and no lanes means Claude', () => {
    expect(checkRouteRequest({ lanes: ['codex', 'claude'] }, 't', 'b')).toMatchObject({ ok: true, lanes: ['claude'], mode: 'prefer' })
    expect(checkRouteRequest({}, 't', 'b')).toMatchObject({ ok: true, lanes: ['claude'], mode: 'prefer' })
  })
  it('records the fallback when no lane is lit at all', async () => {
    const t = (await pushTicket(fakeDb([], [dryLane('claude'), dryLane('deepai'), dryLane('freebuff'), dryLane('zo'), dryLane('calrunian')]), plain)).ticket
    expect(t.lane).toBe('claude')
    expect(routeOfT(t).reason).toBe('fallback')
  })
})

describe('required lanes', () => {
  const required = { ...plain, laneMode: 'require' as const }
  it('takes the required lane while it has room', async () => {
    const t = (await pushTicket(fakeDb([]), required)).ticket
    expect(t).toMatchObject({ lane: 'claude', state: 'ready', lanes: ['claude'] })
    expect(routeOfT(t)).toMatchObject({ mode: 'require', reason: 'required', effective: 'claude' })
  })
  it('waits ready in a full Claude lane instead of overflowing to DeepAI', async () => {
    const t = (await pushTicket(fakeDb(full('claude', 25)), required)).ticket
    expect(t).toMatchObject({ lane: 'claude', state: 'ready' })
    expect(routeOfT(t).reason).toBe('required-full')
  })
  it('waits ready in a dry Claude lane, even with every other lane lit and empty', async () => {
    const t = (await pushTicket(fakeDb([], [dryLane('claude')]), required)).ticket
    expect(t).toMatchObject({ lane: 'claude', state: 'ready' })
    expect(routeOfT(t).reason).toBe('required-dry')
  })
  it('is not handed on when its lane goes dry, and is still in its deck when the lamp comes back', async () => {
    const tickets: T[] = []
    const db = fakeDb(tickets)
    await pushTicket(db, required)
    const r = await setLaneDry(db, 'claude', true, 'limit', new Date('2026-12-03T10:00:00Z'))
    expect(r.moved).toBe(0)
    await setLaneDry(db, 'claude', false, null)
    expect(tickets[0]).toMatchObject({ lane: 'claude', state: 'ready' })
  })
  it('is handed on by a dry lane only to another lane it required', async () => {
    const tickets: T[] = []
    const db = fakeDb(tickets)
    await pushTicket(db, { ...required, lanes: ['claude', 'deepai'] as never })
    expect((await setLaneDry(db, 'claude', true, null)).moved).toBe(1)
    expect(tickets[0].lane).toBe('deepai')
  })
  it('routes purely: never overflows and never returns a lane outside the list', () => {
    const lit = new Set(['claude', 'deepai', 'freebuff'])
    expect(routeLane(['claude'], lit, { claude: 40, deepai: 0 }, 20, 'build', 'require')).toEqual({ lane: 'claude', reason: 'required-full' })
    expect(routeLane(['claude'], new Set(), {}, 20, 'build', 'require')).toEqual({ lane: 'claude', reason: 'required-dry' })
    expect(routeLane(['claude', 'deepai'], lit, { claude: 40 }, 20, 'build', 'require')).toEqual({ lane: 'deepai', reason: 'required' })
    expect(routeLane(['claude', 'deepai'], lit, { claude: 40 }, 20, 'design', 'require')).toEqual({ lane: 'claude', reason: 'required-full' })
  })
})

describe('the kind of work', () => {
  it('takes an explicit design kind over the title, and keeps it out of DeepAI under overflow', async () => {
    const t = (await pushTicket(fakeDb(full('claude', 20)), { ...plain, kind: 'design' })).ticket
    expect(t.lane).toBe('claude')
    expect(routeOfT(t)).toMatchObject({ kind: 'design', kindSource: 'explicit', reason: 'ceiling' })
  })
  it('takes an explicit build kind over a design-sounding title', async () => {
    const t = (await pushTicket(fakeDb(full('claude', 20)), { ...plain, title: 'Design question — wire it', kind: 'build' })).ticket
    expect(t.lane).toBe('deepai')
  })
  it('reads review and audit titles as design', () => {
    expect(ticketKind('Worlding Review 001 — Pipeline Inheritance')).toBe('design')
    expect(ticketKind('Audit the lane router')).toBe('design')
    expect(ticketKind('Add a retry button to the harbour page')).toBe('build')
  })
})

describe('invalid routing requests are refused, never guessed', () => {
  const bad = (input: Record<string, unknown>) => checkRouteRequest(input, 'Build a thing', 'b')
  it('names what is wrong', () => {
    expect(bad({ laneMode: 'must' })).toMatchObject({ ok: false, error: expect.stringMatching(/laneMode/) })
    expect(bad({ kind: 'art' })).toMatchObject({ ok: false, error: expect.stringMatching(/kind/) })
    expect(bad({ laneMode: 'require', lanes: ['codex'] })).toMatchObject({ ok: false, error: expect.stringMatching(/unknown lane/) })
    expect(bad({ laneMode: 'require', lanes: [] })).toMatchObject({ ok: false })
    expect(bad({ laneMode: 'require' })).toMatchObject({ ok: false })
    expect(bad({ laneMode: 'require', lanes: ['deepai'], kind: 'design' })).toMatchObject({ ok: false, error: expect.stringMatching(/may not enter/) })
    expect(bad({ laneMode: 'require', lanes: ['claude', 'freebuff'] })).toMatchObject({ ok: false, error: expect.stringMatching(/alone/) })
  })
  it('throws from pushTicket rather than writing a ticket', async () => {
    const tickets: T[] = []
    await expect(pushTicket(fakeDb(tickets), { ...plain, laneMode: 'require', lanes: ['deepai'] as never, kind: 'picture' })).rejects.toBeInstanceOf(RouteRequestError)
    expect(tickets).toHaveLength(0)
  })
  it('refuses through post_ticket with the reason', async () => {
    const r = await postChatTicket(fakeDb([]), { title: 't', brief: 'b', ruling: 'r', source: 's', laneMode: 'always' })
    expect(r).toMatchObject({ ok: false, error: expect.stringMatching(/laneMode/) })
  })
  it('the special lanes keep their rules: zo, calrunian and freebuff alone, never as overflow', () => {
    expect(checkRouteRequest({ laneMode: 'require', lanes: ['zo'] }, 't', 'b')).toMatchObject({ ok: true, lanes: ['zo'] })
    expect(checkRouteRequest({ laneMode: 'require', lanes: ['claude', 'calrunian'] }, 't', 'b')).toMatchObject({ ok: false })
    const lit = new Set(['claude', 'freebuff', 'deepai', 'calrunian', 'zo'])
    expect(routeLane(['claude'], lit, { claude: 30, deepai: 25, freebuff: 0, zo: 0, calrunian: 0 })?.lane).toBe('deepai')
    expect(routeLane(['calrunian'], lit, { calrunian: 30 }, 20, 'build', 'require')).toEqual({ lane: 'calrunian', reason: 'required-full' })
  })
})

describe('steering', () => {
  const ticket = (over: T = {}) => [{ id: 'a', state: 'ready', lane: 'claude', lanes: ['claude'], title: 'Add a retry button', brief: 'b',
    basis: { rows: [], route: { requested: ['claude'], mode: 'require', kind: 'design', kindSource: 'explicit', effective: 'claude', reason: 'required', at: '' } }, ...over }]
  it('refuses a design or picture ticket into DeepAI', async () => {
    const tickets = ticket()
    const r = await steerTicket(fakeDb(tickets), 'a', 'deepai', 'owner')
    expect(r).toMatchObject({ ok: false, status: 409 })
    expect(tickets[0].lane).toBe('claude')
  })
  it('his own steer may cross the bar when it carries the override, and the ticket records that he did', async () => {
    const tickets = ticket()
    const r = await steerTicket(fakeDb(tickets), 'a', 'deepai', 'owner', new Date('2026-12-05T01:00:00Z'), { override: true })
    expect(r.ok).toBe(true)
    expect(tickets[0].lane).toBe('deepai')
    expect((tickets[0].basis as unknown as { steered: unknown }).steered).toMatchObject({ to: 'deepai', by: 'owner', crossedBar: { kind: 'design', lane: 'deepai' } })
  })
  it('an override on a steer that crosses no bar writes no crossing', async () => {
    const tickets = ticket()
    await steerTicket(fakeDb(tickets), 'a', 'calrunian', 'owner', new Date(), { override: true })
    expect((tickets[0].basis as unknown as { steered: Record<string, unknown> }).steered.crossedBar).toBeUndefined()
  })
  it('a ready ticket is flagged once it has waited 24 hours', () => {
    const now = new Date('2026-12-05T12:00:00Z')
    expect(waitAge({ state: 'ready', createdAt: '2026-12-04T13:00:00Z' }, now)).toEqual({ hours: 23, flagged: false })
    expect(waitAge({ state: 'ready', createdAt: '2026-12-04T12:00:00Z' }, now)).toEqual({ hours: 24, flagged: true })
    expect(waitAge({ state: 'claimed', createdAt: '2026-12-01T12:00:00Z' }, now)).toBeNull()
  })
  it('a steer is the documented way past a required list: the ticket then requires the new lane alone', async () => {
    const tickets = ticket()
    const r = await steerTicket(fakeDb(tickets), 'a', 'calrunian', 'owner')
    expect(r.ok).toBe(true)
    expect(tickets[0]).toMatchObject({ lane: 'calrunian', lanes: ['calrunian'] })
    expect(routeOfT(tickets[0])).toMatchObject({ mode: 'require', effective: 'calrunian', reason: 'steered' })
  })
  it('a preferred ticket keeps its other lanes after the steer, without the ones its kind may not enter', async () => {
    const tickets = ticket({ lanes: ['claude', 'deepai'], basis: { rows: ['some-row'] } })
    await steerTicket(fakeDb(tickets), 'a', 'calrunian', 'owner')
    expect(tickets[0].lanes).toEqual(['calrunian', 'claude'])
  })
  it('a dry lane does not hand a design ticket into DeepAI', async () => {
    const tickets: T[] = [{ id: 'a', lane: 'claude', state: 'ready', lanes: ['claude', 'deepai'], title: 'Which option for the clearing?', brief: '', basis: { rows: [] } }]
    expect((await setLaneDry(fakeDb(tickets), 'claude', true, null)).moved).toBe(0)
    expect(tickets[0].lane).toBe('claude')
  })
})

describe('regression fixture: Worlding Review 001 (cmx6wjowz01pdi0pd7qezm0v2)', () => {
  // Posted 2026-12-03 with lanes [claude]; Claude was at the ceiling, the title heuristic read it as a build, and the
  // overflow pool sent it to DeepAI. Dreamsmith 001 and Image-to-Sculpt 001 failed in DeepAI the same way.
  const worlding = { ...plain, sourceKey: 'chat/worlding', title: 'Worlding Review 001 — Pipeline Inheritance',
    brief: 'Audit how the worlding pipeline inherits the ontology priors and write the design review.' }
  const busy = () => [...full('claude', 24)]
  it('as it was posted (no mode, no kind), it now reads as design and stays in Claude', async () => {
    const t = (await pushTicket(fakeDb(busy()), worlding)).ticket
    expect(t.lane).toBe('claude')
    expect(routeOfT(t)).toMatchObject({ requested: ['claude'], kind: 'design', kindSource: 'inferred', reason: 'ceiling' })
  })
  it('posted with required Claude and an explicit design kind, it waits in Claude and says why', async () => {
    const t = (await pushTicket(fakeDb(busy()), { ...worlding, laneMode: 'require', kind: 'design' })).ticket
    expect(t).toMatchObject({ lane: 'claude', state: 'ready' })
    expect(routeOfT(t)).toMatchObject({ mode: 'require', kind: 'design', kindSource: 'explicit', reason: 'required-full' })
  })
  it('a plain-titled build that required Claude no longer lands in DeepAI (Dreamsmith 001)', async () => {
    const t = (await pushTicket(fakeDb(busy()), { ...plain, title: 'P0 — Dreamsmith 001 executable cultivation grammar', laneMode: 'require' })).ticket
    expect(t.lane).toBe('claude')
  })
})
