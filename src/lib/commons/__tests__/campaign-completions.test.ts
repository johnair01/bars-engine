import { describe, expect, it } from 'vitest'
import { awardCompletions, completionsFrom, COMPLETION_COINS } from '../campaign-completions'
import type { Tx } from '@/lib/economy/bar-mint'

type Row = Record<string, unknown>
function world() {
    const claims: Row[] = [], coins: Row[] = [], events: Row[] = [], marks: Row[] = []
    const claimOf = (w: { playerId_proofKey: { playerId: string; proofKey: string } }) => claims.find((c) => c.playerId === w.playerId_proofKey.playerId && c.proofKey === w.playerId_proofKey.proofKey)
    const tx = {
        proofClaim: {
            createMany: async ({ data }: { data: Row[] }) => { let count = 0; for (const d of data) { if (!claims.some((c) => c.playerId === d.playerId && c.proofKey === d.proofKey)) { claims.push({ ...d }); count++ } } return { count } },
            update: async ({ where, data }: { where: never; data: Row }) => Object.assign(claimOf(where)!, data),
        },
        vibulon: { createMany: async ({ data }: { data: Row[] }) => { coins.push(...data); return { count: data.length } }, findMany: async () => [] },
        vibulonMark: { createMany: async ({ data }: { data: Row[] }) => { marks.push(...data); return { count: data.length } } },
        vibulonEvent: { create: async ({ data }: { data: Row }) => { events.push(data); return data } },
    } as unknown as Tx
    return { tx, claims, coins, events }
}

describe('campaign completions', () => {
    it('counts nothing for practice: no finished quest, no completion', () => {
        expect(completionsFrom({ 'started.q-clear': 1, polarity: 'upward' })).toEqual([])
        expect(completionsFrom(undefined)).toEqual([])
    })
    it('names each finished quest and the milestone it serves once', () => {
        const c = completionsFrom({ 'done.q-clear': 1, 'done.q-bell': 1, 'done.q-beam': 1, 'done.nope': 1 })
        expect(c.filter((x) => x.kind === 'quest').map((x) => x.id).sort()).toEqual(['q-beam', 'q-bell', 'q-clear'])
        expect(c.filter((x) => x.kind === 'milestone').map((x) => x.id).sort()).toEqual(['cleanUp', 'showUp'])
    })
    it('pays each completion once, with the walk BAR as evidence, however often the walk is saved', async () => {
        const w = world(), facts = { 'done.q-clear': 1, 'done.q-bell': 1 }
        const first = await awardCompletions(w.tx, 'p1', 'bar1', facts)
        expect(first).toBe(3 * COMPLETION_COINS) // two quests and the one milestone they share
        expect(await awardCompletions(w.tx, 'p1', 'bar1', facts)).toBe(0)
        expect(await awardCompletions(w.tx, 'p1', 'bar1', { ...facts, 'done.q-beam': 1 })).toBe(2 * COMPLETION_COINS) // a new quest and its milestone
        expect(w.claims.every((c) => c.barId === 'bar1' && c.kind === 'campaign_completion' && c.coinCount === COMPLETION_COINS)).toBe(true)
        expect(w.claims.map((c) => c.proofKey)).toContain('complete:first-hour:milestone:cleanUp')
        expect(w.events).toHaveLength(5)
    })
    it('pays another player separately', async () => {
        const w = world()
        await awardCompletions(w.tx, 'p1', 'b1', { 'done.q-clear': 1 })
        expect(await awardCompletions(w.tx, 'p2', 'b2', { 'done.q-clear': 1 })).toBe(2 * COMPLETION_COINS)
    })
})
