import { describe, it, expect } from 'vitest'
import { capacityOf } from './capacity'
describe('capacity evidence', () => {
  const now = new Date('2026-12-10T12:00:00Z')
  const evidence = (availability: string, expiresAt = '2026-12-10T13:00:00Z', source = 'manual') => JSON.stringify({availability, expiresAt, source})
  it('accepts fresh positive evidence', () => expect(capacityOf(true,evidence('available'),now)).toBe('available'))
  it('expires evidence at boundary', () => expect(capacityOf(true,evidence('available',now.toISOString()),now)).toBe('unknown'))
  it('dry wins', () => expect(capacityOf(false,evidence('available'),now)).toBe('exhausted'))
  it('rejects malformed and missing evidence', () => { for(const raw of [null,'bad',evidence('available','bad'),evidence('available',undefined,'other')]) expect(capacityOf(true,raw,now)).toBe('unknown') })
  it('preserves negative evidence', () => { for(const state of ['draining','offline','exhausted']) expect(capacityOf(true,evidence(state),now)).toBe(state) })
})
