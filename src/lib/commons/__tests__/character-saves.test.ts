import { describe, expect, it } from 'vitest'
import { checkCharacter, cleanLook, readCharacter, saveCharacter } from '../character-saves'
import type { Tx } from '@/lib/economy/bar-mint'

type Row = Record<string, unknown>
function world() {
    const claims: Row[] = [], assets: Row[] = []
    let n = 0
    const claimOf = (w: { playerId_proofKey: { playerId: string; proofKey: string } }) => claims.find((c) => c.playerId === w.playerId_proofKey.playerId && c.proofKey === w.playerId_proofKey.proofKey)
    const tx = {
        proofClaim: {
            createMany: async ({ data }: { data: Row[] }) => { let count = 0; for (const d of data) { if (claims.some((c) => c.playerId === d.playerId && c.proofKey === d.proofKey)) continue; claims.push({ assetId: null, ...d }); count++ } return { count } },
            findUnique: async ({ where }: { where: never }) => claimOf(where) ?? null,
            update: async ({ where, data }: { where: never; data: Row }) => Object.assign(claimOf(where)!, data),
        },
        asset: {
            create: async ({ data }: { data: Row }) => (assets.push({ ...data, id: `a${++n}` }), { id: `a${n}` }),
            findFirst: async ({ where }: { where: Row }) => assets.find((a) => Object.entries(where).every(([k, v]) => a[k] === v)) ?? null,
            update: async ({ where, data }: { where: { id: string }; data: Row }) => Object.assign(assets.find((a) => a.id === where.id)!, data),
        },
    } as unknown as Tx
    return { tx, claims, assets }
}
const recipe = {
    version: 6, body: { index: 4, key: 'sect-woman-c', door: 'sect-woman-c', sha256: 'a'.repeat(64) },
    head: { mode: 'composer', look: { v: 1, t: 2, eye: 6, hair: 18, jw: 0.4, sk: [181, 116, 74] }, note: 'dropped' },
    stance: 'sturdy', footwear: 'leather-boot', skin: '6', identity: { name: ' Mira ', nation: '', archetype: '' }, physique: { width: 60, height: 500 },
    intent: { why: 'Anxiety', hope: 'Excitement', came: [{ id: 'anxiety', element: 'metal', state: 'dissatisfied' }], leave: [] }, playerId: 'victim',
}

describe('character save', () => {
    it('keeps the shaped face and drops what it does not know', () => {
        const r = checkCharacter(recipe)
        expect(r).toMatchObject({ body: { index: 4 }, head: { mode: 'composer', look: { eye: 6, hair: 18, jw: 0.4, sk: [181, 116, 74] } }, stance: 'sturdy', identity: { name: 'Mira' }, physique: { width: 60, height: 0 } })
        expect(JSON.stringify(r)).not.toContain('victim')
        expect(JSON.stringify(r)).not.toContain('dropped')
    })
    it('keeps a Training Wrap body with every slider its drawn face starts from', () => {
        const look = { v: 1, t: 6, tone: 3, deep: 0.3, warm: -0.5, hair: 8, h: 1, jw: 0.45, jc: -0.79, cf: 0.509, by: -0.069, es: 0.25, et: -0.036, sk: [122, 70, 48] }
        expect(checkCharacter({ ...recipe, body: { index: 17, key: 'a2-curvy', door: 'a2-curvy', sha256: 'b'.repeat(64) }, head: { mode: 'composer', look } })).toMatchObject({ body: { index: 17, key: 'a2-curvy' }, head: { mode: 'composer', look } })
    })
    it('refuses an old recipe or one with no body', () => {
        expect(checkCharacter({ ...recipe, version: 3 })).toMatchObject({ status: 400 })
        expect(checkCharacter({ ...recipe, body: {} })).toMatchObject({ status: 400 })
        expect(checkCharacter(null)).toMatchObject({ status: 400 })
    })
    it('drops look values that are not small numbers', () => {
        expect(cleanLook({ jw: 1, bad: Infinity, hug: 1e9, s: 'x', 'a b': 1, sk: [1, 2], eye: 3 })).toEqual({ jw: 1, eye: 3 })
    })
    it('holds one character per player, replaced on the next save, and brings it back', async () => {
        const w = world()
        expect(await readCharacter(w.tx, 'p1')).toBeNull()
        expect(await saveCharacter(w.tx, 'p1', { recipe })).toMatchObject({ ok: true, created: true })
        expect(await saveCharacter(w.tx, 'p1', { recipe: { ...recipe, stance: 'slight' } })).toMatchObject({ ok: true, created: false })
        expect(w.assets).toHaveLength(1)
        expect(w.assets[0]).toMatchObject({ type: 'commons_character', ownerId: 'p1' })
        expect(await readCharacter(w.tx, 'p1')).toMatchObject({ stance: 'slight', head: { look: { eye: 6 } } })
        expect(await readCharacter(w.tx, 'p2')).toBeNull()
    })
})
