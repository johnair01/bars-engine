import { describe, expect, it } from 'vitest'
import { readSharedShelf } from '../shared-count'

describe('readSharedShelf', () => {
  it('carries the pot total beside the jars', async () => {
    const v = await readSharedShelf(() => 60, () => 3)
    expect(v.pot).toBe(3)
    expect(v.jars.full).toBe(2)
  })
  it('counts zero when the pot read fails or is malformed', async () => {
    expect((await readSharedShelf(() => null, async () => { throw new Error('db') })).pot).toBe(0)
    expect((await readSharedShelf(() => 0, () => -4)).pot).toBe(0)
    expect((await readSharedShelf(() => 0, () => NaN)).pot).toBe(0)
  })
})
