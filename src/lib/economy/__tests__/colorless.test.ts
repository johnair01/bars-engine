import { describe, expect, it } from 'vitest'
import { fakeDb } from './fake-db'
import { givesColorlessVibulon, mintColorlessVibulon } from '../colorless'

describe('colorless vibeulons at birth for agent and system BARs (NPG-12)', () => {
    it('gives an agent-made BAR exactly one colorless vibeulon linked to it', async () => {
        const { tx, vibulons, events, marks } = fakeDb()
        const id = await mintColorlessVibulon(tx, {
            barId: 'bar-agent-1',
            title: 'An agent-made BAR',
            ownerId: 'player-1',
            agent: 'claude/test-thread',
        })
        expect(id).toBe('v1')
        expect(vibulons).toHaveLength(1)
        expect(vibulons[0]).toMatchObject({
            id,
            ownerId: 'player-1',
            originSource: 'custom_bar',
            originId: 'bar-agent-1',
            originTitle: 'An agent-made BAR',
            energy: null,
        })
        expect(events).toHaveLength(0)
        expect(marks).toHaveLength(1)
        expect(marks[0]).toMatchObject({ vibulonId: id, act: 'minted', playerId: 'player-1', barId: 'bar-agent-1', place: 'colorless' })
    })

    it('gives a hand-made BAR no vibeulon', async () => {
        const { tx, vibulons, marks } = fakeDb()
        const id = await mintColorlessVibulon(tx, {
            barId: 'bar-hand-1',
            title: 'A hand-made BAR',
            ownerId: 'player-1',
        })
        expect(id).toBeNull()
        expect(vibulons).toHaveLength(0)
        expect(marks).toHaveLength(0)
        expect(givesColorlessVibulon({})).toBe(false)
    })

    it('gives a system-made BAR one colorless vibeulon', async () => {
        const { tx, vibulons } = fakeDb()
        const id = await mintColorlessVibulon(tx, {
            barId: 'bar-system-1',
            title: 'A system-made BAR',
            ownerId: 'test-admin',
            system: true,
        })
        expect(id).toBe('v1')
        expect(vibulons).toHaveLength(1)
        expect(vibulons[0]).toMatchObject({
            ownerId: 'test-admin',
            originSource: 'custom_bar',
            originId: 'bar-system-1',
            originTitle: 'A system-made BAR',
            energy: null,
        })
    })
})
