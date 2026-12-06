import { describe, expect, it } from 'vitest'
import { assessLane, parseHost, preflight, type LaneInput } from '../worker-health'

const now = new Date('2026-12-05T12:00:00Z')
const GB = 1024 ** 3
const host = (o: Record<string, unknown> = {}) => `host: ${JSON.stringify({ diskFreeBytes: 50 * GB, inodesFree: 1e6, memFreeBytes: 4 * GB, measuredAt: '2026-12-05T11:58:00Z', ...o })}`
const lane = (o: Partial<LaneInput> = {}): LaneInput => ({ lane: 'claude', lit: true, deck: 2, held: 1, beatAt: '2026-12-05T11:55:00Z', beatNote: host(), ...o })
const yes = () => true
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
  it('missing inode figure is unknown, never healthy', () => expect(h({ beatNote: 'host: {"diskFreeBytes":99999999999,"measuredAt":"2026-12-05T11:58:00Z"}' }).verdict).toBe('unknown'))
  it('occupied worker', () => expect(h({ held: 8 }).reasons).toContain('occupied'))
  it('provider exhausted', () => expect(h({ beatNote: host({ providerExhausted: true }) }).verdict).toBe('degraded'))
  it('dark lane is unavailable', () => expect(h({ lit: false }).verdict).toBe('unavailable'))
  it('drops anything but numbers and the one flag', () => {
    expect(parseHost('host: {"diskFreeBytes":5,"token":"sk-secret","logs":"x"}')).toEqual({ diskFreeBytes: 5 })
    expect(parseHost('host: nope')).toBeNull()
  })
  it('dispatches to a healthy lane', () => {
    const p = preflight({ lane: 'claude', lanes: ['claude'] }, [h()], yes)
    expect(p.action).toBe('dispatch'); expect(p.ok).toBe(true)
  })
  it('offers a healthy equivalent alternative and moves nothing', () => {
    const full = h({ lane: 'calrunian', beatNote: host({ diskFreeBytes: 0 }) })
    const p = preflight({ lane: 'calrunian', lanes: ['calrunian'], equivalent: ['claude'] }, [full, h()], yes)
    expect(p.action).toBe('offer-alternative'); expect(p.alternatives).toEqual(['claude']); expect(p.ok).toBe(false)
  })
  it('holds with no alternative', () => {
    const full = h({ lane: 'calrunian', beatNote: host({ diskFreeBytes: 0 }) })
    expect(preflight({ lane: 'calrunian', lanes: ['calrunian'] }, [full, h()], yes).action).toBe('hold')
  })
  it('never crosses a boundary the caller did not name, and never offers freebuff', () => {
    const full = h({ lane: 'calrunian', beatNote: host({ diskFreeBytes: 0 }) })
    expect(preflight({ lane: 'calrunian', lanes: ['calrunian'], equivalent: ['freebuff'] }, [full, h({ lane: 'freebuff' })], yes).alternatives).toEqual([])
  })
  it('recovers once storage is restored', () => {
    const bad = preflight({ lane: 'calrunian', lanes: ['calrunian'] }, [h({ lane: 'calrunian', beatNote: host({ diskFreeBytes: 0 }) })], yes)
    const good = preflight({ lane: 'calrunian', lanes: ['calrunian'] }, [h({ lane: 'calrunian' })], yes)
    expect(bad.ok).toBe(false); expect(good.ok).toBe(true)
  })
  it('caps remediation at two bounded attempts', () => {
    expect(preflight({ lane: 'x', lanes: ['x'], attempts: 5 }, []).remediationAttempts).toEqual({ used: 2, max: 2 })
  })
  it('holds duplicate claims by never changing state: preflight is pure', () => {
    const hs = [h()]; const a = preflight({ lane: 'claude', lanes: ['claude'] }, hs, yes); const b = preflight({ lane: 'claude', lanes: ['claude'] }, hs, yes)
    expect(a).toEqual(b)
  })

  it('future heartbeat is rejected, not clamped fresh', () => expect(h({ beatAt: '2026-12-05T13:00:00Z' }).reasons).toContain('heartbeat-future'))
  it('invalid heartbeat date is rejected', () => expect(h({ beatAt: 'nope' }).reasons).toContain('heartbeat-invalid'))
  it('fresh heartbeat does not hide a stale measurement', () => {
    const r = h({ beatNote: host({ measuredAt: '2026-12-05T08:00:00Z' }) })
    expect(r.reasons).toContain('measurement-stale'); expect(r.verdict).toBe('stale')
  })
  it('future / invalid / missing measurement timestamps are rejected', () => {
    expect(h({ beatNote: host({ measuredAt: '2026-12-05T13:00:00Z' }) }).reasons).toContain('measurement-future')
    expect(h({ beatNote: host({ measuredAt: 'x' }) }).reasons).toContain('measurement-invalid')
    expect(h({ beatNote: host({ measuredAt: undefined }) }).reasons).toContain('measurement-missing')
  })
  it('missing memory figure is unknown; cgroup headroom below floor is memory-low', () => {
    expect(h({ beatNote: host({ memFreeBytes: undefined }) }).verdict).toBe('unknown')
    expect(h({ beatNote: host({ cgroupMemAvailBytes: 1024 }) }).reasons).toContain('memory-low')
  })
  it('saturated queue blocks dispatch', () => {
    const p = preflight({ lane: 'claude', lanes: ['claude'] }, [h({ deck: 500, held: 0 })], yes)
    expect(p.ok).toBe(false); expect(p.rejections).toContain('queue-over-ceiling')
  })
  it('unknown trusted authority blocks dispatch and alternatives', () => {
    expect(preflight({ lane: 'claude', lanes: ['claude'] }, [h()]).rejections).toContain('authority-unknown')
    const full = h({ lane: 'calrunian', beatNote: host({ diskFreeBytes: 0 }) })
    const p = preflight({ lane: 'calrunian', lanes: ['calrunian'], equivalent: ['claude'] }, [full, h()], l => l === 'calrunian')
    expect(p.alternatives).toEqual([])
  })
  it('task-specific need beyond measured capacity is rejected', () => {
    const p = preflight({ lane: 'claude', lanes: ['claude'], needDiskBytes: 60 * GB }, [h()], yes)
    expect(p.rejections).toContain('task-needs-exceed-capacity'); expect(p.ok).toBe(false)
    expect(preflight({ lane: 'claude', lanes: ['claude'], needDiskBytes: 10 * GB }, [h()], yes).ok).toBe(true)
  })
  it('parseHost keeps only a safe scope and timestamps', () => {
    expect(parseHost('host: {"scope":"a b;rm","measuredAt":"2026-12-05T11:58:00Z","diskFreeBytes":1}')).toEqual({ measuredAt: '2026-12-05T11:58:00Z', diskFreeBytes: 1 })
  })
})
