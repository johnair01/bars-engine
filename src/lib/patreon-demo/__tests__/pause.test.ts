import { describe, it, expect } from 'vitest'
import { isPatreonDemoEntry, patreonDemoPaused } from '../pause'

describe('patreon demo pause switch', () => {
  it('is off unless the flag says on', () => {
    expect(patreonDemoPaused(undefined)).toBe(false)
    expect(patreonDemoPaused('')).toBe(false)
    expect(patreonDemoPaused('0')).toBe(false)
    expect(patreonDemoPaused('1')).toBe(true)
    expect(patreonDemoPaused(' TRUE ')).toBe(true)
  })
  it('covers the Patreon link and the demo walk only', () => {
    expect(isPatreonDemoEntry('/patreon')).toBe(true)
    expect(isPatreonDemoEntry('/live/patreon-demo/index.html')).toBe(true)
    expect(isPatreonDemoEntry('/live/patreon-demo')).toBe(true)
    expect(isPatreonDemoEntry('/patreon-resting')).toBe(false)
    expect(isPatreonDemoEntry('/live/other/index.html')).toBe(false)
  })
})
