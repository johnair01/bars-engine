import { describe, expect, it } from 'vitest'
import { changeCreation, collectiveCreations, keepCreation, myCreations, readCreation, type CreationStore } from '@/lib/live/player-creations'

function simulation() {
  const rows = new Map<string, { id: string; ownerId: string; customBarId: string | null; metadataJson: string | null; type: string }>()
  const store: CreationStore = {
    customBar: { async findUnique({ where }) { return where.id === 'bar-a' ? { id: 'bar-a', creatorId: 'a' } : null } },
    asset: {
      async create({ data }) { if (rows.has(data.id)) throw new Error('duplicate'); const row = { ...data }; rows.set(row.id, row); return row },
      async findMany({ where }) { return [...rows.values()].filter(r => r.type === where.type && (!where.ownerId || r.ownerId === where.ownerId)) },
      async findUnique({ where }) { return rows.get(where.id) ?? null },
      async update({ where, data }) { const row = rows.get(where.id); if (!row || row.ownerId !== where.ownerId) throw new Error('owner mismatch'); Object.assign(row, data); return row },
    },
  }
  return store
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
})
