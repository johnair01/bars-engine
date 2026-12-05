import { describe, expect, it } from 'vitest'
import { assessLane, parseHost, preflight, type LaneInput } from '../worker-health'

const now = new Date('2026-12-05T12:00:00Z')
const GB = 1024 ** 3
const host = (o: Record<string, unknown> = {}) => `host: ${JSON.stringify({ diskFreeBytes: 50 * GB, inodesFree: 1e6, memFreeBytes: 4 * GB, ...o })}`
const lane = (o: Partial<LaneInput> = {}): LaneInput => ({ lane: 'claude', lit: true, deck: 2, held: 1, beatAt: '2026-12-05T11:55:00Z', beatNote: host(), ...o })
const h = (o: Partial<LaneInput> = {}) => assessLane(lane(o), now)

describe('worker health', () => {
  it('reads a healthy lane', () => expect(h().verdict).toBe('healthy'))
  it('disk full', () => expect(h({ beatNote: host({ diskFreeBytes: 0 }) }).reasons).toContain('disk-full'))
  it('inode full', () => expect(h({ beatNote: host({ inodesFree: 3 }) }).reasons).toContain('inodes-full'))
  it('stale heartbeat is stale, not healthy', () => {
    const r = h({ beatAt: '2026-12-05T09:00:00Z' })
    expect(r.verdict).toBe('stale'); expect(r.reasons).toContain('heartbeat-stale')
  })
  it('no heartbeat is unknown', () => expect(h({ beatAt: null, beatNote: null }).verdict).toBe('unknown'))
  it('a calrunian lane that reports no host is unknown', () => expect(h({ lane: 'calrunian', beatNote: 'ok' }).reasons).toContain('capacity-unknown'))
  it('missing inode figure is unknown, never healthy', () => expect(h({ beatNote: 'host: {"diskFreeBytes":99999999999}' }).verdict).toBe('unknown'))
  it('occupied worker', () => expect(h({ held: 8 }).reasons).toContain('occupied'))
  it('provider exhausted', () => expect(h({ beatNote: host({ providerExhausted: true }) }).verdict).toBe('degraded'))
  it('dark lane is unavailable', () => expect(h({ lit: false }).verdict).toBe('unavailable'))
  it('drops anything but numbers and the one flag', () => {
    expect(parseHost('host: {"diskFreeBytes":5,"token":"sk-secret","logs":"x"}')).toEqual({ diskFreeBytes: 5 })
    expect(parseHost('host: nope')).toBeNull()
  })
  it('dispatches to a healthy lane', () => {
    const p = preflight({ lane: 'claude', lanes: ['claude'] }, [h()])
    expect(p.action).toBe('dispatch'); expect(p.ok).toBe(true)
  })
  it('offers a healthy equivalent alternative and moves nothing', () => {
    const full = h({ lane: 'calrunian', beatNote: host({ diskFreeBytes: 0 }) })
    const p = preflight({ lane: 'calrunian', lanes: ['calrunian'], equivalent: ['claude'] }, [full, h()])
    expect(p.action).toBe('offer-alternative'); expect(p.alternatives).toEqual(['claude']); expect(p.ok).toBe(false)
  })
  it('holds with no alternative', () => {
    const full = h({ lane: 'calrunian', beatNote: host({ diskFreeBytes: 0 }) })
    expect(preflight({ lane: 'calrunian', lanes: ['calrunian'] }, [full, h()]).action).toBe('hold')
  })
  it('never crosses a boundary the caller did not name, and never offers freebuff', () => {
    const full = h({ lane: 'calrunian', beatNote: host({ diskFreeBytes: 0 }) })
    expect(preflight({ lane: 'calrunian', lanes: ['calrunian'], equivalent: ['freebuff'] }, [full, h({ lane: 'freebuff' })]).alternatives).toEqual([])
  })
  it('recovers once storage is restored', () => {
    const bad = preflight({ lane: 'calrunian', lanes: ['calrunian'] }, [h({ lane: 'calrunian', beatNote: host({ diskFreeBytes: 0 }) })])
    const good = preflight({ lane: 'calrunian', lanes: ['calrunian'] }, [h({ lane: 'calrunian' })])
    expect(bad.ok).toBe(false); expect(good.ok).toBe(true)
  })
  it('caps remediation at two bounded attempts', () => {
    expect(preflight({ lane: 'x', lanes: ['x'], attempts: 5 }, []).remediationAttempts).toEqual({ used: 2, max: 2 })
  })
  it('holds duplicate claims by never changing state: preflight is pure', () => {
    const hs = [h()]; const a = preflight({ lane: 'claude', lanes: ['claude'] }, hs); const b = preflight({ lane: 'claude', lanes: ['claude'] }, hs)
    expect(a).toEqual(b)
  })
})
