import { describe, expect, it } from 'vitest'
import { advanceQuest, bounceReason, breakdownTicket, classifyBounce, isBounce } from '../bounce'

const line = (why: string) => `auto-held: claimed 3 times and released without a result (last: ${why}). Lift the hold or steer it from the board.`

// Reasons copied from the 31 auto-held tickets on the live board, 2026-12-12 (worker text, clipped by the board at 160 chars).
const REAL: [string, string][] = [
  ['needs an image model; no GEMINI_API_KEY in the Claude lane session (attempt 3). Route to the image lane or ChatGPT hando', 'needs-image'],
  ["Needs new face/hair art (his words: FLAME faces 'creepy, can't ship'; hair iffy). Claude lane has no image model and the", 'needs-image'],
  ['blocked: bars #1059, #1062, #1307, #1308 are all still open (not shipped); retry after the daily ship', 'waits-on-ship'],
  ['stale-wait: bars-engine #1336 still open (ship-next, not on main); /hearth-claim does not exist on main yet', 'waits-on-ship'],
  ['asked first per ticket: board row hoe-forge-sign-q-1; build waits on his answer', 'waits-on-his-answer'],
  ['needs a real phone (or Remote Control on his device); the cloud lane only has headless swiftshader, so no fps or hand-fl', 'his-step'],
  ['Needs admin and visitor sign-in on hosted production plus Impeccable look; worker has no sign-in. #1333 and #1341 are me', 'his-step'],
  ['needs his step: a Drive credential for the box must be provisioned by him (project environment secret); no session can c', 'his-step'],
  ['blocked: cloud lane cannot read the Li Deyin video (YouTube bot wall, bilibili 403); follow-up row wpn-strikes-fan-still', 'his-step'],
  ['box-only: /opt/wa-src (pusher patch on branch wa-tall-companions) and the headless guest are not in a Claude cloud conta', 'box-only'],
  ["stale/premature: vg-round1-look-1 answered A (works) with no marks and no note; his 'ready as drafted N/9; village V, pl", 'stale'],
  ['Most already landed: council #1688 #1691 #1694 #1696 #1697 #1698 and bars #1297/#1298 are merged (#1690 closed unmerged', 'stale'],
  ['too large for one tick: 8 items, several need his phone or concept art (Mara body, door); needs splitting into tickets', 'too-large'],
  ['Too large for an hourly Sonnet tick: six Tripo heads, head-contract seating (council #1722 still draft, not in main), Bl', 'too-large'],
  ['Stopped, attempt 3: the ticket has no repo, no files a lane may change, no done line and no goal (ticket_check lacks all', 'no-contract'],
  ['Inputs not locatable from the Claude lane: library-before-lock-inventory-001, Workshop 004 catalog.json and the Living A', 'missing-input'],
  ['blocked on source gaps: First Feast 001A/B exists nowhere in repo or store (ticket cmxgcc4cl010f2oeh4x3c0x4o) and the Pr', 'missing-input'],
  ['blocked by two unmet prerequisites: swingcheck5 fits only the two-handed guandao, and ready ticket cmxfivh1v00qu2oeh5cdo', 'prerequisite'],
  ['session ended with 1', 'session-ended'],
  ['attempt 3: phone3.js reaches 140-227k tris but draws stay 150-225 (budget 75) and flat-LOD far pieces show cream patches', 'other'],
]

describe('the line a stopped ticket carries since 2026-12-30', () => {
  it('is read like the older one', () => {
    const now = line('needs a real phone').replace('released without a result', 'released with no move logged')
    expect(bounceReason(now)).toBe('needs a real phone')
    expect(classifyBounce(now)).toEqual(classifyBounce(line('needs a real phone')))
  })
})

describe('classifyBounce reads real reasons', () => {
  for (const [why, kind] of REAL) it(`${kind}: ${why.slice(0, 48)}`, () => expect(classifyBounce(line(why)).kind).toBe(kind))

  it('maps each kind to the move that fixes it', () => {
    expect(classifyBounce(line(REAL[0][0]))).toMatchObject({ move: 'split', lane: 'chatgpt' })
    expect(classifyBounce(line(REAL[9][0]))).toMatchObject({ move: 'steer', lane: 'calrunian' })
    expect(classifyBounce(line(REAL[2][0])).move).toBe('wait')
    expect(classifyBounce(line(REAL[5][0])).move).toBe('his-step')
    expect(classifyBounce(line(REAL[18][0])).move).toBe('breakdown')
  })
  it('reads the reason out of the auto-hold line, and only auto-holds are bounces', () => {
    expect(bounceReason(line('session ended with 1'))).toBe('session ended with 1')
    expect(isBounce('held', line('x'))).toBe(true)
    expect(isBounce('held', 'waiting-on-concept: c1')).toBe(false)
    expect(isBounce('ready', line('x'))).toBe(false)
  })
})

type Row = Record<string, any>
function fakeDb(seed: Row[]) {
  const tickets = [...seed]
  const db: any = { workTicket: {
    findUnique: async ({ where }: Row) => tickets.find(t => (where.id ? t.id === where.id : t.sourceKey === where.sourceKey)) ?? null,
    create: async ({ data }: Row) => { const t = { id: 'q' + (tickets.length + 1), state: 'ready', attempts: 0, result: null, ...data }; tickets.push(t); return t },
    update: async ({ where, data }: Row) => { const t = tickets.find(x => x.id === where.id)!; Object.assign(t, data); return t },
  } }
  return { db, tickets }
}
const parent = (): Row => ({ id: 'p1', sourceKey: 'p', title: 'Polish the 3D launch village after launch', brief: 'Eight items.', basis: { rows: [] },
  lane: 'claude', lanes: ['claude'], state: 'held', attempts: 3, result: line('too large for one tick: 8 items; needs splitting into tickets') })

describe('breakdown into five quests', () => {
  it('makes one ticket per basic move, the first ready and the rest held, once', async () => {
    const { db, tickets } = fakeDb([parent()])
    const r = await breakdownTicket(db, 'p1', { by: 't' })
    expect(r).toMatchObject({ ok: true, bounce: { kind: 'too-large' } })
    if (!r.ok) return
    expect(r.quests.map(q => q.move)).toEqual(['wake', 'open', 'clean', 'grow', 'show'])
    expect(r.quests.map(q => q.state)).toEqual(['ready', 'held', 'held', 'held', 'held'])
    expect(tickets[1].title).toMatch(/^Wake Up: /)
    expect(tickets[1].brief).toMatch(/Consult the Council MCP first/)
    expect(tickets[3].brief).toMatch(/cut the work into slices/)
    expect(tickets[0]).toMatchObject({ state: 'held', attempts: 0 })
    expect(tickets[0].basis.breakdown.quests).toHaveLength(5)
    await breakdownTicket(db, 'p1', { by: 't' })
    expect(tickets).toHaveLength(6)
  })
  it('readies the next quest when one is done, and closes the parent after Show Up', async () => {
    const { db, tickets } = fakeDb([parent()])
    await breakdownTicket(db, 'p1', { by: 't' })
    const [, wake, open, clean, grow, show] = tickets as any[]
    expect(await advanceQuest(db, wake)).toEqual({ readied: open.id })
    expect(open.state).toBe('ready')
    expect(clean.state).toBe('held')
    await advanceQuest(db, open); await advanceQuest(db, clean); await advanceQuest(db, grow)
    expect(show.state).toBe('ready')
    expect(await advanceQuest(db, { ...show, result: 'look posted' })).toEqual({ closedParent: 'p1' })
    expect(tickets[0].state).toBe('done')
    expect(await advanceQuest(db, { id: 'x', basis: {} })).toBeNull()
  })
})
