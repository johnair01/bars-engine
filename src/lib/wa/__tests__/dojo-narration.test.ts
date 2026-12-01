import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// Runs public/wa/calrunian-dojo/dojo.js against a stub of the WorkAdventure scripting API, to check the narration rule
// of board look calrunia-voice-look-3: one panel at a time, five seconds of reading before another line cuts in, each line once.
const SRC = readFileSync(join(process.cwd(), 'public/wa/calrunian-dojo/dojo.js'), 'utf8')

function setup(saved: Record<string, string> = {}) {
  const enters: Record<string, () => void> = {}
  const leaves: Record<string, () => void> = {}
  const shown: { id: string; text: string; at: number }[] = []
  const state: Record<string, string> = { ...saved }
  const sub = (reg: Record<string, () => void>) => (name: string) => ({ subscribe: (f: () => void) => { reg[name] = f } })
  const WA = {
    onInit: () => Promise.resolve(),
    ui: { registerMenuCommand: () => {}, banner: { openBanner: (b: { id: string; text: string }) => { shown.push({ id: b.id, text: b.text, at: Date.now() }) }, closeBanner: () => Promise.resolve() } },
    nav: { goToRoom: () => {} },
    room: { showLayer: () => {}, area: { onEnter: sub(enters), onLeave: sub(leaves) } },
    player: { state: Object.assign(state, { saveVariable: (k: string, v: string) => { state[k] = v; return Promise.resolve() } }), userRoomToken: null },
  }
  new Function('WA', 'localStorage', 'fetch', SRC)(WA, { getItem: () => null, setItem: () => {} }, () => Promise.reject(new Error('offline')))
  return { enters, leaves, shown, state }
}

describe('dojo narration', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })

  it('plays lantern, then the stone line after five seconds, then Yun after the stone line has had its five', async () => {
    const d = setup(); await vi.advanceTimersByTimeAsync(0)
    d.enters['Lantern']()
    expect(d.shown.map((s) => s.id)).toEqual(['fh-lantern'])
    await vi.advanceTimersByTimeAsync(2000)
    d.enters['Centre stone'](); d.enters['Master Yun']()   // from the south the stone zone is met before Yun's circle
    expect(d.shown.length).toBe(1)                       // lantern line has not had its five seconds
    await vi.advanceTimersByTimeAsync(3100)
    expect(d.shown.map((s) => s.id)).toEqual(['fh-lantern', 'fh-stone'])
    await vi.advanceTimersByTimeAsync(4700)
    expect(d.shown.length).toBe(2)
    await vi.advanceTimersByTimeAsync(300)
    expect(d.shown.map((s) => s.id)).toEqual(['fh-lantern', 'fh-stone', 'fh-yun'])
  })

  it('stone line plays first when entered before Yun and holds five seconds', async () => {
    const d = setup(); await vi.advanceTimersByTimeAsync(0)
    d.enters['Centre stone'](); d.enters['Master Yun']()
    expect(d.shown.map((s) => s.id)).toEqual(['fh-stone'])
    await vi.advanceTimersByTimeAsync(4900)
    expect(d.shown.length).toBe(1)
    await vi.advanceTimersByTimeAsync(200)
    expect(d.shown.map((s) => s.id)).toEqual(['fh-stone', 'fh-yun'])
  })

  it('drops a waiting line when its zone is left, and plays it on the next pass', async () => {
    const d = setup(); await vi.advanceTimersByTimeAsync(0)
    d.enters['Lantern'](); await vi.advanceTimersByTimeAsync(1000)
    d.enters['Centre stone'](); d.leaves['Centre stone']()
    await vi.advanceTimersByTimeAsync(6000)
    expect(d.shown.map((s) => s.id)).toEqual(['fh-lantern'])
    d.enters['Centre stone']()
    expect(d.shown.map((s) => s.id)).toEqual(['fh-lantern', 'fh-stone'])
  })

  it('plays each line once, and keeps them told across visits', async () => {
    const d = setup(); await vi.advanceTimersByTimeAsync(0)
    d.enters['Lantern'](); await vi.advanceTimersByTimeAsync(6000)
    d.leaves['Lantern'](); d.enters['Lantern']()
    expect(d.shown.length).toBe(1)
    expect(d.state['fh_told']).toBe('lantern')
    const again = setup({ fh_told: 'banners,lantern,stone' }); await vi.advanceTimersByTimeAsync(0)
    again.enters['Lantern'](); again.enters['Centre stone'](); again.enters['Waymark']()
    expect(again.shown.length).toBe(0)
  })

  it('banner line plays on the wall only when no banner is lit and Yun was not met', async () => {
    const d = setup(); await vi.advanceTimersByTimeAsync(0)
    d.enters['Waymark']()
    expect(d.shown[0].text).toContain('Six banners hang along the north wall')
    const lit = setup({ fh_lit: '3' }); await vi.advanceTimersByTimeAsync(0)
    lit.enters['Waymark']()
    expect(lit.shown.length).toBe(0)
    const yun = setup(); await vi.advanceTimersByTimeAsync(0)
    yun.enters['Master Yun'](); yun.leaves['Master Yun'](); await vi.advanceTimersByTimeAsync(6000)
    yun.enters['Waymark']()
    expect(yun.shown.map((s) => s.id)).toEqual(['fh-yun'])
  })
})
