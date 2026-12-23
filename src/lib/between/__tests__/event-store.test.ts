// @ts-nocheck -- replays a plain JS module (the Manifestation rules, copied into fixtures/) whose results are unions
import { describe, expect, it } from 'vitest'
import { appendEvent, cleanEvent, loadEvents } from '../event-store'
import * as M from './fixtures/between-manifest.js'
import * as hearth from '../../../../public/foundry/first-hearth/hearth.js'
import * as ledger from '../../../../public/foundry/first-tree/ledger.js'

// fixtures/between-manifest.js is a copy of the live page's manifest.js (sha 6dbbac32…b60, 2026-12-04, "Twining on Manifestation").
const deps = { hearth, ledger }

/** A db with one BetweenEvent table in memory, keyed (gardenId, seq) the way the real one is. */
function fakeDb() {
  const rows: any[] = []
  const db = {
    betweenEvent: {
      count: async ({ where }: any) => rows.filter(r => r.gardenId === where.gardenId).length,
      findMany: async ({ where }: any) => rows.filter(r => r.gardenId === where.gardenId).sort((a, b) => a.seq - b.seq),
      create: async ({ data }: any) => {
        if (rows.some(r => r.gardenId === data.gardenId && r.seq === data.seq)) throw Object.assign(new Error('unique'), { code: 'P2002' })
        rows.push(JSON.parse(JSON.stringify(data)))
      },
    },
  } as any
  return { db, rows }
}

async function save(db: any, garden: string, events: any[], by = 'real-player-1') {
  for (const e of events) { const r = await appendEvent(db, garden, by, e); if (!r.ok) throw new Error(e.kind + ': ' + r.line) }
}

describe('the Between event store', () => {
  it('two devices that reload the stored list replay the same world as the one that played it', async () => {
    const { db } = fakeDb()
    const played = M.twineRun(deps)
    await save(db, 'g1', played)
    const phone = await loadEvents(db, 'g1'), laptop = await loadEvents(db, 'g1')
    expect(phone).toEqual(played)
    const world = JSON.stringify(M.replay(deps, played))
    expect(JSON.stringify(M.replay(deps, phone))).toBe(world)
    expect(JSON.stringify(M.replay(deps, laptop))).toBe(world)
    // a hall stands, the withdrawn plan is kept in the history, and every step replays the same on both
    const w = M.replay(deps, phone)
    expect(Object.keys(w.structures).length).toBe(1)
    expect(Object.values(w.quests).some((q: any) => q.withdrawn)).toBe(true)
    for (let n = 0; n <= played.length; n++) expect(JSON.stringify(M.replay(deps, laptop, n))).toBe(JSON.stringify(M.replay(deps, played, n)))
  })

  it('also holds the first test run (stand-in quest) exactly', async () => {
    const { db } = fakeDb()
    const played = M.testRun(deps)
    await save(db, 'g1', played)
    expect(JSON.stringify(M.replay(deps, await loadEvents(db, 'g1')))).toBe(JSON.stringify(M.replay(deps, played)))
  })

  it('keeps each Between’s list apart', async () => {
    const { db } = fakeDb()
    await save(db, 'g1', M.twineRun(deps))
    await save(db, 'g2', M.begin())
    expect((await loadEvents(db, 'g2')).length).toBe(1)
    expect((await loadEvents(db, 'g1')).length).toBe(M.twineRun(deps).length)
  })

  it('refuses a second device that races for the same place, and writes nothing', async () => {
    const { db, rows } = fakeDb()
    await save(db, 'g1', M.begin())
    const a = M.act(deps, M.begin(), { kind: 'twine', by: M.PLAYERS.a.id })
    const b = M.act(deps, M.begin(), { kind: 'twine', by: M.PLAYERS.b.id })
    expect((await appendEvent(db, 'g1', 'p-a', a.events[1])).ok).toBe(true)
    const lost = await appendEvent(db, 'g1', 'p-b', b.events[1])
    expect(lost).toMatchObject({ ok: false, why: 'conflict', have: 2 })
    expect(rows.length).toBe(2)
    // the loser reads again, replays, and then acts on what is really there
    const again = await loadEvents(db, 'g1')
    expect(M.replay(deps, again).open.quest.twining.proposedBy).toBe(M.PLAYERS.a.id)
  })

  it('treats a unique-key clash from the database as the same lost race', async () => {
    const { db } = fakeDb()
    await save(db, 'g1', M.begin())
    const racing = { betweenEvent: { ...db.betweenEvent, count: async () => 1 } } as any
    await db.betweenEvent.create({ data: { gardenId: 'g1', seq: 1, kind: 'twined', byId: 'x', data: {} } })
    expect(await appendEvent(racing, 'g1', 'p', { seq: 1, kind: 'quest-yes' })).toMatchObject({ ok: false, why: 'conflict' })
  })

  it('refuses a gap, a repeat, a late begin, an unknown kind and a long event', async () => {
    const { db, rows } = fakeDb()
    expect(await appendEvent(db, 'g1', 'p', { seq: 0, kind: 'twined' })).toMatchObject({ ok: false, why: 'invalid' })
    await save(db, 'g1', M.begin())
    expect(await appendEvent(db, 'g1', 'p', { seq: 3, kind: 'twined' })).toMatchObject({ ok: false, why: 'conflict', have: 1 })
    expect(await appendEvent(db, 'g1', 'p', { seq: 0, kind: 'begin' })).toMatchObject({ ok: false, why: 'conflict' })
    expect(await appendEvent(db, 'g1', 'p', { seq: 1, kind: 'begin' })).toMatchObject({ ok: false, why: 'invalid' })
    expect(await appendEvent(db, 'g1', 'p', { seq: 1, kind: 'mint-coins' })).toMatchObject({ ok: false, why: 'invalid' })
    expect(await appendEvent(db, 'g1', 'p', { seq: 1, kind: 'laid', pad: 'x'.repeat(9000) })).toMatchObject({ ok: false, why: 'invalid' })
    expect(cleanEvent('nope').ok).toBe(false)
    expect(cleanEvent({ seq: -1, kind: 'begin' }).ok).toBe(false)
    expect(rows.length).toBe(1)
  })

  it('stores what the page sends and no private note: the fixtures’ private words never appear', async () => {
    const { db, rows } = fakeDb()
    await save(db, 'g1', M.twineRun(deps))
    const all = JSON.stringify(rows)
    for (const note of Object.values(M.PRIVATE_FIXTURE)) expect(all).not.toContain(note as string)
  })
})
