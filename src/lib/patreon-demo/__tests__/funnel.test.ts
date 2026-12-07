import { describe, expect, it } from 'vitest'
import { buildFunnel, FUNNEL_STEPS, hashGuest, isStepKey, startOfPacificDay } from '../funnel'

describe('patreon demo funnel', () => {
  it('names the seven steps in walk order', () => {
    expect(FUNNEL_STEPS.map((s) => s.key)).toEqual(['opened', 'body', 'named', 'planted', 'tended', 'chapter1', 'contribute'])
  })
  it('accepts only known step keys', () => {
    expect(isStepKey('planted')).toBe(true)
    expect(isStepKey('__proto__')).toBe(false)
    expect(isStepKey(3)).toBe(false)
  })
  it('hashes the code one way and the same each time', () => {
    expect(hashGuest('k3m9x2p7qa4c')).toBe(hashGuest('k3m9x2p7qa4c'))
    expect(hashGuest('k3m9x2p7qa4c')).not.toContain('k3m9')
    expect(hashGuest('k3m9x2p7qa4c')).not.toBe(hashGuest('k3m9x2p7qa4d'))
  })
  it('turns counts into percentages and treats missing steps as zero', () => {
    const f = buildFunnel({ opened: 2 }, { opened: 10, body: 5, named: 2 })
    expect(f[0]).toMatchObject({ total: 10, today: 2, pctOfOpened: 100, pctOfPrev: null })
    expect(f[1]).toMatchObject({ total: 5, pctOfOpened: 50, pctOfPrev: 50 })
    expect(f[2]).toMatchObject({ total: 2, pctOfOpened: 20, pctOfPrev: 40 })
    expect(f[6]).toMatchObject({ total: 0, pctOfOpened: 0, pctOfPrev: 0 })
  })
  it('does not divide by zero when nobody opened', () => {
    expect(buildFunnel({}, {}).every((r) => r.pctOfOpened === 0)).toBe(true)
  })
  it('finds the start of the Pacific day', () => {
    // 2026-12-06 21:52 UTC is 13:52 PST, so the day began at 08:00 UTC.
    expect(startOfPacificDay(new Date('2026-12-06T21:52:00Z')).toISOString()).toBe('2026-12-06T08:00:00.000Z')
    // 2026-12-06 05:00 UTC is still 21:00 PST on the 5th.
    expect(startOfPacificDay(new Date('2026-12-06T05:00:00Z')).toISOString()).toBe('2026-12-05T08:00:00.000Z')
  })
})
