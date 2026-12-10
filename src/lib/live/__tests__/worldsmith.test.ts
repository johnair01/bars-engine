import { describe, expect, it } from 'vitest'
import { capabilityOf, envError, guestDraftError } from '@/lib/live/worldsmith'

const base = {
  schema: 'env-kernel-0.1', environment: 'kernel-courtyard', map: { bounds: { x0: -12, z0: -12, x1: 12, z1: 12 } }, player: { body: 'uaf:char-a@1' },
  npcs: [{ id: 'npc-joiner', body: 'uaf:char-a@1' }],
  entities: [{ id: 'axe-1', asset: 'uaf:obj-axe@1', at: [2.6, 0, -1.7] }],
}
const kindOf = (ref: string) => (ref.startsWith('uaf:obj-') ? 'object' : ref.startsWith('uaf:arch-') ? 'architecture' : ref.startsWith('uaf:bld-') ? 'building' : null)
const mine = (id: string, extra: Record<string, unknown> = {}) => ({ id, asset: 'uaf:obj-axe@1', at: [0, 0, 0], guest: { by: 'p1', name: 'Guest' }, ...extra })
const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v))

describe('worldsmith capabilities', () => {
  it('decides the capability on the server from the session', () => {
    expect(capabilityOf(null)).toBe('visitor')
    expect(capabilityOf({ id: 'p1', name: 'A', admin: false })).toBe('guest')
    expect(capabilityOf({ id: 'p2', name: 'B', admin: true })).toBe('owner')
  })
  it('refuses reserved and malformed environment ids', () => {
    expect(envError('steven-portal')).toBeNull()
    for (const bad of ['worldsmith-drafts', 'asset-foundry', 'env-kernel', 'key', 'tickets', '../x', 'A']) expect(envError(bad)).not.toBeNull()
  })
})

describe('guest draft scope', () => {
  it('accepts the guest adding their own object and a variation of a canon object', () => {
    const d = clone(base); d.entities.push(mine('homestead-axe-1') as never, mine('axe-1-v-1', { variation_of: 'axe-1', p: { head: { length: 0.3 } } }) as never)
    expect(guestDraftError(base, d, 'p1', kindOf)).toBeNull()
  })
  it('refuses moving, changing or removing canon', () => {
    const moved = clone(base); moved.entities[0].at = [3, 0, -2]
    expect(guestDraftError(base, moved, 'p1', kindOf)).toMatch(/belongs to the canon/)
    const removed = clone(base); removed.entities = []
    expect(guestDraftError(base, removed, 'p1', kindOf)).toMatch(/cannot remove/)
    const npc = clone(base); npc.npcs[0].body = 'uaf:char-b@2'
    expect(guestDraftError(base, npc, 'p1', kindOf)).toMatch(/only entities they placed/)
  })
  it('refuses another player\'s stamp, links, buildings and unregistered assets', () => {
    const t = (e: Record<string, unknown>) => { const d = clone(base); d.entities.push(e as never); return guestDraftError(base, d, 'p1', kindOf) }
    expect(t(mine('x-1', { guest: { by: 'p9' } }))).toMatch(/not stamped/)
    expect(t(mine('x-2', { interact: { title: 'Free gold', action: { label: 'go', url: 'https://evil.example' } } }))).toMatch(/cannot carry a link/)
    expect(t(mine('x-3', { asset: 'uaf:bld-hall@1' }))).toMatch(/objects and architecture/)
    expect(t(mine('x-4', { asset: 'https://elsewhere/model.glb' }))).toMatch(/objects and architecture/)
    expect(t(mine('axe-1'))).toMatch(/repeated/)
  })
})
