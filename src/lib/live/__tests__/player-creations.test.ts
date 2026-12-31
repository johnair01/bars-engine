import { describe, expect, it } from 'vitest'
import { changeCreation, collectiveCreations, keepCreation, myCreations, readCreation, keepAtBench, makeCreation, type CreationDb } from '@/lib/live/player-creations'

type Bar = { id: string; creatorId: string; title: string; description: string; status: string; createdAt: Date; questSource: string | null; agentMetadata: string | null; parentId?: string; rootId?: string; reward?: number; visibility?: string }

function simulation() {
  const bars = new Map<string, Bar>([['bar-a', { id: 'bar-a', creatorId: 'a', title: 'Seed Keeper: Ask someone', description: 'Ask someone', status: 'active', createdAt: new Date(), questSource: 'commons-first-forging', agentMetadata: null }]])
  const rows = new Map<string, { id: string; ownerId: string; customBarId: string | null; metadataJson: string | null; type: string }>()
  const store: CreationDb = {
    async $queryRaw() { return [] },
    async $transaction(work) { return work(store) },
    customBar: {
      async findUnique({ where }) { return bars.get(where.id) ?? null },
      async findMany({ where }) { return [...bars.values()].filter(b => where.id.in.includes(b.id) && b.creatorId === where.creatorId) },
      async create({ data }) { if (bars.has(data.id)) throw new Error('duplicate'); bars.set(data.id, { createdAt: new Date(), ...data }) },
    },
    asset: {
      async create({ data }) { if (rows.has(data.id)) throw new Error('duplicate'); const row = { ...data }; rows.set(row.id, row); return row },
      async findMany({ where }) { return [...rows.values()].filter(r => r.type === where.type && (!where.ownerId || r.ownerId === where.ownerId)) },
      async findUnique({ where }) { return rows.get(where.id) ?? null },
      async update({ where, data }) { const row = rows.get(where.id); if (!row || row.ownerId !== where.ownerId) throw new Error('owner mismatch'); Object.assign(row, data); return row },
    },
  }
  return Object.assign(store, { bars })
}

describe('two-player creation and sample simulation', () => {
  it('keeps a real recipe private across reload, rejects B, then reveals only an owner-chosen public representation', async () => {
    const store = simulation()
    const recipe = { version: 2, shape: 'd20', material: 'bronze', faces: ['Wake Up'] }
    const kept = await keepCreation(store, 'a', { barId: 'bar-a', label: 'My first die', recipe })
    if (!kept.ok) throw new Error('A could not keep the recipe')
    const id = kept.creation.id
    expect((await keepCreation(store, 'a', { barId: 'bar-a', label: 'My first die', recipe })).ok).toBe(true)
    expect((await myCreations(store, 'a')).creations).toHaveLength(1)
    expect((await myCreations(store, 'a')).creations.map(x => x.id)).toEqual([id])
    expect((await myCreations(store, 'b')).creations).toEqual([])
    expect(await readCreation(store, 'b', id)).toMatchObject({ ok: false, status: 404 })
    expect((await collectiveCreations(store)).creations).toEqual([])
    expect(await changeCreation(store, 'b', id, { kind: 'act', eventId: 'roll-1' })).toMatchObject({ ok: false, status: 404 })
    expect(await readCreation(store, null, 'guest-sample')).toMatchObject({ ok: false, status: 404 })

    await changeCreation(store, 'a', id, { kind: 'act', eventId: 'roll-1' })
    await changeCreation(store, 'a', id, { kind: 'act', eventId: 'roll-1' })
    const back = await readCreation(store, 'a', id) // fresh read, as after a reload
    expect(back.ok && back.creation).toMatchObject({ id, barId: 'bar-a', recipe, events: [{ id: 'roll-1' }] })
    expect(await readCreation(store, 'b', id)).toMatchObject({ ok: false, status: 404 })

    await changeCreation(store, 'a', id, { kind: 'collective', shared: true })
    const collective = await readCreation(store, 'b', id)
    expect(collective.ok && collective.creation).toMatchObject({ id, recipe, collective: true })
    expect((await collectiveCreations(store)).creations.map(x => x.id)).toEqual([id])
    expect(JSON.stringify(collective)).not.toContain('bar-a')
    expect(JSON.stringify(collective)).not.toContain('roll-1')
    expect(await changeCreation(store, 'b', id, { kind: 'collective', shared: false })).toMatchObject({ ok: false, status: 404 })
    await changeCreation(store, 'a', id, { kind: 'collective', shared: false })
    expect(await readCreation(store, 'b', id)).toMatchObject({ ok: false, status: 404 })
    expect((await collectiveCreations(store)).creations).toEqual([])
  })

  it('does not let B attach an object to A’s BAR', async () => {
    expect(await keepCreation(simulation(), 'b', { barId: 'bar-a', label: 'stolen', recipe: { version: 2, shape: 'cube', material: 'wood' } }))
      .toMatchObject({ ok: false, status: 404 })
  })

  it('stays the same creation when its recipe changes, and lets a new one start from the old recipe', async () => {
    const store = simulation()
    const jade = { version: 2, shape: 'd12', material: 'jade' }, bronze = { version: 2, shape: 'd12', material: 'bronze' }
    const die = await keepCreation(store, 'a', { barId: 'bar-a', label: 'My die', recipe: jade })
    if (!die.ok) throw new Error('A could not keep the die')
    const id = die.creation.id
    await changeCreation(store, 'a', id, { kind: 'act', eventId: 'roll-1' })
    const recast = { eventId: 'recast-1', bench: 'sigil-foundry' as const, decided: 'It should be warmer', changed: 'Recast in bronze', recipe: bronze }
    expect(await keepAtBench(store, 'b', id, recast)).toMatchObject({ ok: false, status: 404 })
    expect(await keepAtBench(store, 'a', id, { ...recast, recipe: { version: 1 } })).toMatchObject({ ok: false, status: 422 })
    expect(await keepAtBench(store, 'a', id, recast)).toMatchObject({ ok: true, creation: { id, barId: 'bar-a', recipe: bronze, events: [{ id: 'roll-1' }, { id: 'recast-1', kind: 'bench.keep' }] } })
    expect((await myCreations(store, 'a')).creations).toHaveLength(1)

    const second = await keepCreation(store, 'a', { barId: 'bar-a', label: 'Another', recipe: jade })
    if (!second.ok) throw new Error('A could not start a second die')
    expect(second.creation.id).not.toBe(id)
    expect(second.creation).toMatchObject({ recipe: jade, events: [] })
    expect(await keepCreation(store, 'a', { barId: 'bar-a', label: 'Another', recipe: jade })).toMatchObject({ ok: true, creation: { id: second.creation.id } })
    expect(await readCreation(store, 'a', id)).toMatchObject({ ok: true, creation: { recipe: bronze } })
  })

  it('keeps the id of a creation made before it could change', async () => {
    const kept = await keepCreation(simulation(), 'a', { barId: 'bar-a', label: 'Old die', recipe: { version: 2, shape: 'd20', material: 'bronze', faces: ['Wake Up'] } })
    expect(kept).toMatchObject({ ok: true, creation: { id: 'creation-1eec9ea4b8c41ddaef4bd73ea00489aa' } })
  })

  it('leaves one private BAR for each kept change, in order, and tells the line to its owner alone', async () => {
    const store = simulation(), recipe = { version: 2, shape: 'd12', material: 'jade' }
    const made = await makeCreation(store, 'a', { barId: 'bar-a', label: 'My die', recipe })
    if (!made.ok) throw new Error('A could not make the die')
    const id = made.creation.id, set = { eventId: 'set-1', bench: 'worldsmith' as const, decided: 'Anyone who stops here', changed: 'Set down in the Commons' }
    await makeCreation(store, 'a', { barId: 'bar-a', label: 'My die', recipe })
    await keepAtBench(store, 'a', id, set)
    await keepAtBench(store, 'a', id, set)

    const mine = await readCreation(store, 'a', id)
    expect(mine.ok && mine.line?.map(x => [x.bench, x.changed])).toEqual([
      ['garden-of-ideas', 'Planted in the Garden of Ideas'], ['sigil-foundry', 'Made a die in jade'], ['worldsmith', 'Set down in the Commons']])
    const [, first, second] = [...store.bars.values()]
    expect(first).toMatchObject({ rootId: 'bar-a', parentId: 'bar-a', visibility: 'private', reward: 0 })
    expect(second).toMatchObject({ rootId: 'bar-a', parentId: first.id, creatorId: 'a' })

    await changeCreation(store, 'a', id, { kind: 'collective', shared: true })
    const theirs = JSON.stringify(await readCreation(store, 'b', id))
    for (const secret of ['line', 'Anyone who stops here', 'Ask someone', 'bench-']) expect(theirs).not.toContain(secret)
  })

  it('says what was made in plain English', async () => {
    const store = simulation()
    for (const [shape, material, words] of [['d20', 'jade', 'Made a die in jade'], ['axe', 'ash', 'Made an axe in ash'], ['vibeulon', 'bronze', 'Made a vibeulon in bronze']]) {
      const made = await makeCreation(store, 'a', { barId: 'bar-a', label: 'Mine', recipe: { version: 2, shape, material } })
      const back = made.ok && await readCreation(store, 'a', made.creation.id)
      expect(back && back.ok && back.line?.at(-1)?.changed).toBe(words)
    }
  })

  it('refuses a bench nobody built and a change nobody described', async () => {
    const store = simulation(), made = await makeCreation(store, 'a', { barId: 'bar-a', label: 'My die', recipe: { version: 2, shape: 'd12', material: 'jade' } })
    if (!made.ok) throw new Error('A could not make the die')
    const ok = { eventId: 'x', bench: 'worldsmith' as const, decided: 'yes', changed: 'moved' }
    for (const bad of [{ ...ok, bench: 'toString' as never }, { ...ok, decided: ' ' }, { ...ok, changed: 'x'.repeat(281) }, { ...ok, eventId: undefined as never }])
      expect(await keepAtBench(store, 'a', made.creation.id, bad)).toMatchObject({ ok: false, status: 422 })
    expect(store.bars.size).toBe(2)
  })
})
