import { describe, expect, it } from 'vitest'
import { checkWalk, cleanFacts, readWalk, saveWalk } from '../walk-saves'
import type { Tx } from '@/lib/economy/bar-mint'

type Row = Record<string, unknown>
/** Just the models the walk save touches: claims, BARs and assets. */
function world() {
    const claims: Row[] = [], bars: Row[] = [], assets: Row[] = [], coins: Row[] = []
    let n = 0
    const match = (r: Row, w: Row) => Object.entries(w).every(([k, v]) => r[k] === v)
    const claimOf = (w: { playerId_proofKey: { playerId: string; proofKey: string } }) => claims.find((c) => c.playerId === w.playerId_proofKey.playerId && c.proofKey === w.playerId_proofKey.proofKey)
    const tx = {
        proofClaim: {
            createMany: async ({ data }: { data: Row[] }) => { let count = 0; for (const d of data) { if (claims.some((c) => c.playerId === d.playerId && c.proofKey === d.proofKey)) continue; claims.push({ id: `c${++n}`, barId: null, assetId: null, ...d }); count++ } return { count } },
            findUnique: async ({ where }: { where: never }) => claimOf(where) ?? null,
            update: async ({ where, data }: { where: never; data: Row }) => Object.assign(claimOf(where)!, data),
        },
        customBar: {
            create: async ({ data }: { data: Row }) => (bars.push({ ...data, id: `bar${++n}` }), { id: `bar${n}` }),
            update: async ({ where, data }: { where: { id: string }; data: Row }) => Object.assign(bars.find((b) => b.id === where.id)!, data),
        },
        vibulon: { createMany: async ({ data }: { data: Row[] }) => { coins.push(...data); return { count: data.length } }, findMany: async () => [] },
        vibulonMark: { createMany: async ({ data }: { data: Row[] }) => ({ count: data.length }) },
        vibulonEvent: { create: async ({ data }: { data: Row }) => data },
        asset: {
            create: async ({ data }: { data: Row }) => (assets.push({ ...data, id: `a${++n}` }), { id: `a${n}`, metadataJson: data.metadataJson }),
            findFirst: async ({ where }: { where: Row }) => assets.find((a) => match(a, where)) ?? null,
            update: async ({ where, data }: { where: { id: string }; data: Row }) => Object.assign(assets.find((a) => a.id === where.id)!, data),
        },
    } as unknown as Tx
    return { tx, claims, bars, assets, coins }
}
const base = { goal: 'p1', bar: 'Finish the offer I keep putting off' }

describe('first-hour walk save', () => {
    it('refuses a walk with no answer, no goal or an unknown stage', () => {
        expect(checkWalk({ stage: 'bar', goal: 'p1', bar: ' ' })).toMatchObject({ status: 400 })
        expect(checkWalk({ stage: 'bar', goal: 'zz', bar: 'abc' })).toMatchObject({ status: 400 })
        expect(checkWalk({ stage: 'flying', ...base })).toMatchObject({ status: 400 })
        expect(checkWalk({ stage: 'tended', ...base })).toMatchObject({ error: expect.stringContaining('Tending') })
        expect(checkWalk({ stage: 'made', ...base, tend: 'x one', asset: { title: 'A' } })).toMatchObject({ error: expect.stringContaining('shape') })
    })
    it('saves the answer as one private BAR and mints nothing', async () => {
        const w = world()
        const r = await saveWalk(w.tx, 'p1', { stage: 'bar', ...base })
        expect(r).toMatchObject({ ok: true, created: true, minted: 0, assetId: null })
        expect(w.bars).toHaveLength(1)
        expect(w.bars[0]).toMatchObject({ creatorId: 'p1', visibility: 'private', reward: 0 })
    })
    it('mints for finished campaign quests and their milestone once, and never for the walk alone', async () => {
        const w = world()
        expect(await saveWalk(w.tx, 'p1', { stage: 'bar', ...base, facts: { 'done.q-clear': 1 } })).toMatchObject({ ok: true, minted: 2 })
        expect(await saveWalk(w.tx, 'p1', { stage: 'bar', ...base, facts: { 'done.q-clear': 1 } })).toMatchObject({ ok: true, minted: 0 })
        expect(w.coins).toHaveLength(2)
    })
    it('keeps flat facts for every quest, drops anything else, and only adds to them', async () => {
        expect(cleanFacts({ 'done.q-clear': 1, polarity: 'downward', bad: { a: 1 }, 'x y': 1, t: true, list: [1] })).toEqual({ 'done.q-clear': 1, polarity: 'downward', t: 1 })
        const w = world()
        await saveWalk(w.tx, 'p1', { stage: 'bar', ...base, facts: { 'done.q-clear': 1, polarity: 'downward' } })
        const next = await saveWalk(w.tx, 'p1', { stage: 'bar', ...base, facts: { 'done.q-record': 1, polarity: 'recovering' } })
        expect(next).toMatchObject({ ok: true, walk: { facts: { 'done.q-clear': 1, 'done.q-record': 1, polarity: 'recovering' } } })
        expect((await readWalk(w.tx, 'p1'))?.facts).toMatchObject({ 'done.q-clear': 1, polarity: 'recovering' })
    })
    it('moves forward only, and the same save twice changes nothing', async () => {
        const w = world()
        await saveWalk(w.tx, 'p1', { stage: 'bar', ...base })
        await saveWalk(w.tx, 'p1', { stage: 'tended', ...base, tend: 'Open the doc' })
        const back = await saveWalk(w.tx, 'p1', { stage: 'planted', ...base, bar: 'a different answer' })
        expect(back).toMatchObject({ ok: true, created: false, walk: { stage: 'tended', bar: base.bar, tend: 'Open the doc' } })
        expect(w.bars).toHaveLength(1)
    })
    it('makes the asset once, linked to the BAR', async () => {
        const w = world()
        const input = { stage: 'made', ...base, tend: 'Open the doc', asset: { title: 'The Unfinished Lantern', form: 'lantern' } }
        const a = await saveWalk(w.tx, 'p1', input)
        const b = await saveWalk(w.tx, 'p1', { ...input, stage: 'finished', changed: 'It felt lighter' })
        expect(a).toMatchObject({ ok: true, assetId: expect.any(String) })
        expect(b).toMatchObject({ ok: true, assetId: (a as { assetId: string }).assetId, walk: { stage: 'finished', changed: 'It felt lighter' } })
        const made = w.assets.filter((x) => x.type === 'crafted_asset')
        expect(made).toHaveLength(1)
        expect(made[0]).toMatchObject({ ownerId: 'p1', customBarId: (a as { barId: string }).barId })
    })
    it('reads a walk back for its own player only', async () => {
        const w = world()
        expect(await readWalk(w.tx, 'p1')).toBeNull()
        await saveWalk(w.tx, 'p1', { stage: 'ripe', ...base, tend: 'Open the doc' })
        expect(await readWalk(w.tx, 'p1')).toMatchObject({ stage: 'ripe', bar: base.bar, tend: 'Open the doc' })
        expect(await readWalk(w.tx, 'p2')).toBeNull()
    })
})
