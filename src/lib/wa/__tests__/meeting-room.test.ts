import { describe, expect, it } from 'vitest'
import { canToggleMeeting, meetingState, parseToggle } from '../meeting-room'

const now = new Date('2026-11-30T12:00:00Z')

describe('meetingState', () => {
  it('is off with no row', () => {
    expect(meetingState('founders-hall', null, now)).toMatchObject({ on: false, title: null, until: null })
  })
  it('is on while the booking has not ended', () => {
    const s = meetingState('founders-hall', { on: true, title: 'Recording', until: new Date('2026-11-30T13:00:00Z') }, now)
    expect(s).toMatchObject({ on: true, title: 'Recording', jitsiRoom: 'heaven-sect-court-founders-hall' })
  })
  it('is off once `until` has passed', () => {
    expect(meetingState('founders-hall', { on: true, title: 'x', until: new Date('2026-11-30T11:00:00Z') }, now).on).toBe(false)
  })
  it('stays on with no end time', () => {
    expect(meetingState('founders-hall', { on: true, title: null, until: null }, now).on).toBe(true)
  })
})

describe('canToggleMeeting', () => {
  it('lets an admin, not a gm or a plain player', () => {
    const p = (key?: string) => ({ id: 'p1', name: 'x', roles: key ? [{ role: { key } }] : [] })
    expect(canToggleMeeting(p('admin'))).toBe(true)
    expect(canToggleMeeting(p('gm'))).toBe(false)
    expect(canToggleMeeting(p())).toBe(false)
  })
})

describe('parseToggle', () => {
  it('needs a boolean on', () => expect(parseToggle({ on: 'yes' }).ok).toBe(false))
  it('trims the title and rounds minutes', () => {
    expect(parseToggle({ on: true, title: '  Recording ', minutes: 59.6 })).toEqual({ ok: true, on: true, title: 'Recording', minutes: 60 })
  })
  it('refuses a day and a half', () => expect(parseToggle({ on: true, minutes: 2000 }).ok).toBe(false))
})
