import { describe, expect, it } from 'vitest'
import { fakeDb } from '@/lib/economy/__tests__/fake-db'
import { checkProof, PROOF_COIN_COUNT, readInventory, saveItem, saveProof } from '../player-saves'
import type { Tx } from '@/lib/economy/bar-mint'

type Claim = { id: string; playerId: string; proofKey: string; kind: string; barId: string | null; assetId: string | null; coinCount: number; createdAt: Date }

/** The economy fake plus the three models the Commons saves also touch. */
function world() {
    const base = fakeDb()
    const claims: Claim[] = []
    const bars: Array<{ id: string; creatorId: string; title: string; description: string; visibility: string; rootId?: string }> = []
    const assets: Array<{ id: string; type: string; ownerId: string; customBarId: string | null; metadataJson: string | null; createdAt: Date; url: string }> = []
    let n = 0
    const key = (w: { playerId_proofKey: { playerId: string; proofKey: string } }) => claims.find((c) => c.playerId === w.playerId_proofKey.playerId && c.proofKey === w.playerId_proofKey.proofKey)
    const tx = {
        ...(base.tx as object),
        proofClaim: {
            createMany: async ({ data }: { data: Array<Partial<Claim>> }) => {
                let count = 0
                for (const d of data) {
                    if (claims.some((c) => c.playerId === d.playerId && c.proofKey === d.proofKey)) continue
                    claims.push({ id: `c${++n}`, barId: null, assetId: null, coinCount: 0, createdAt: new Date(1000 + n), ...d } as Claim)
                    count++
                }
                return { count }
            },
            findUnique: async ({ where }: { where: { playerId_proofKey: { playerId: string; proofKey: string } } }) => key(where) ?? null,
            findFirst: async ({ where }: { where: Partial<Claim> }) => claims.find((c) => Object.entries(where).every(([k, v]) => (c as never)[k] === v)) ?? null,
            findMany: async ({ where }: { where: Partial<Claim> }) => claims.filter((c) => Object.entries(where).every(([k, v]) => (c as never)[k] === v)),
            update: async ({ where, data }: { where: { playerId_proofKey: { playerId: string; proofKey: string } }; data: Partial<Claim> }) => Object.assign(key(where)!, data),
        },
        customBar: {
            create: async ({ data }: { data: (typeof bars)[number] }) => (bars.push({ ...data, id: `bar${++n}` }), { id: `bar${n}` }),
            update: async ({ where, data }: { where: { id: string }; data: { rootId: string } }) => Object.assign(bars.find((b) => b.id === where.id)!, data),
            findMany: async ({ where }: { where: { id: { in: string[] } } }) => bars.filter((b) => where.id.in.includes(b.id)),
        },
        asset: {
            create: async ({ data }: { data: (typeof assets)[number] }) => (assets.push({ ...data, id: `a${++n}`, createdAt: new Date(2000 + n) }), { id: `a${n}` }),
            findMany: async ({ where }: { where: { ownerId: string } }) => assets.filter((a) => a.ownerId === where.ownerId),
        },
    } as unknown as Tx
    return { tx, claims, bars, assets, vibulons: base.vibulons, marks: base.marks, events: base.events }
}

const FOUR = ['I said no', 'a friend', 'it was quiet', 'it worked']
const proof = { practiceKey: 'bar-41', outcome: 'tried', fields: FOUR, practice: 'The Inner No', hexagram: 41 }

describe('Commons proof save', () => {
    it('saves a tried proof as one private BAR and mints three coins once', async () => {
        const w = world()
        const r = await saveProof(w.tx, 'p1', proof)
        expect(r).toMatchObject({ ok: true, duplicate: false, minted: PROOF_COIN_COUNT })
        expect(w.bars).toHaveLength(1)
        expect(w.bars[0]).toMatchObject({ creatorId: 'p1', visibility: 'private', rootId: w.bars[0].id })
        expect(w.vibulons).toHaveLength(3)
        expect(w.vibulons[0]).toMatchObject({ ownerId: 'p1', originSource: 'practice_proof', originId: w.bars[0].id })
        expect(w.marks).toHaveLength(3)
        expect(w.events[0]).toMatchObject({ amount: 3, source: 'practice_proof', questId: w.bars[0].id })
    })

    it('the same proof never mints twice, and a second player mints for their own', async () => {
        const w = world()
        await saveProof(w.tx, 'p1', proof)
        const again = await saveProof(w.tx, 'p1', { ...proof, fields: ['changed', 'a', 'b', 'c'] })
        expect(again).toMatchObject({ ok: true, duplicate: true, minted: 0 })
        expect(w.vibulons).toHaveLength(3)
        expect(w.bars).toHaveLength(1)
        await saveProof(w.tx, 'p2', proof)
        expect(w.vibulons).toHaveLength(6)
    })

    it('refuses what is not a proof: partial, missing fields, bad key', () => {
        expect(checkProof({ ...proof, outcome: 'partial' })).toMatchObject({ status: 400 })
        expect(checkProof({ ...proof, outcome: 'not_now' })).toMatchObject({ status: 400 })
        expect(checkProof({ ...proof, fields: ['a', 'b', 'c', '  '] })).toMatchObject({ status: 400 })
        expect(checkProof({ ...proof, fields: ['a', 'b', 'c'] })).toMatchObject({ status: 400 })
        expect(checkProof({ ...proof, practiceKey: 'bar-65' })).toMatchObject({ status: 400 })
        expect(checkProof({ ...proof, practiceKey: '../x' })).toMatchObject({ status: 400 })
    })

    it('does not trust the page for the coin count', async () => {
        const w = world()
        await saveProof(w.tx, 'p1', { ...proof, minted: 99, count: 99 } as never)
        expect(w.vibulons).toHaveLength(3)
    })
})

describe('Commons crafted item save', () => {
    it('links a talisman to the proved BAR, mints no coins, and saves once', async () => {
        const w = world()
        const p = (await saveProof(w.tx, 'p1', proof)) as { barId: string }
        const coins = w.vibulons.length
        const r = await saveItem(w.tx, 'p1', { kind: 'talisman', title: 'Inner No stone', sourceBarId: p.barId, workshop: 'forge' })
        expect(r).toMatchObject({ ok: true, duplicate: false })
        expect(w.assets[0]).toMatchObject({ type: 'talisman', ownerId: 'p1', customBarId: p.barId })
        expect(w.vibulons).toHaveLength(coins)
        expect(await saveItem(w.tx, 'p1', { kind: 'talisman', title: 'inner no stone', sourceBarId: p.barId })).toMatchObject({ duplicate: true })
        expect(w.assets).toHaveLength(1)
    })

    it('refuses a source BAR the player did not prove, and unknown kinds', async () => {
        const w = world()
        const p = (await saveProof(w.tx, 'p1', proof)) as { barId: string }
        expect(await saveItem(w.tx, 'p2', { kind: 'talisman', title: 'Stolen', sourceBarId: p.barId })).toMatchObject({ status: 403 })
        expect(await saveItem(w.tx, 'p1', { kind: 'talisman', title: 'Nope', sourceBarId: 'made-up' })).toMatchObject({ status: 403 })
        expect(await saveItem(w.tx, 'p1', { kind: 'sword', title: 'x', sourceBarId: p.barId })).toMatchObject({ status: 400 })
        expect(await saveItem(w.tx, 'p1', { kind: 'talisman', title: ' ', sourceBarId: p.barId })).toMatchObject({ status: 400 })
    })
})

describe('Commons inventory read', () => {
    it('lists titles, items and the spendable balance, never a proof sentence', async () => {
        const w = world()
        const p = (await saveProof(w.tx, 'p1', proof)) as { barId: string }
        await saveItem(w.tx, 'p1', { kind: 'talisman', title: 'Inner No stone', sourceBarId: p.barId })
        const inv = await readInventory(w.tx, 'p1')
        expect(inv.vibeulons).toBe(3)
        expect(inv.bars).toHaveLength(1)
        expect(inv.items[0]).toMatchObject({ kind: 'talisman', title: 'Inner No stone', sourceBarId: p.barId })
        expect(JSON.stringify(inv)).not.toContain('I said no')
    })
})
