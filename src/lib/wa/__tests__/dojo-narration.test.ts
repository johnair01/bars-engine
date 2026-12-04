// The Calrunian Dojo's three place lines under one banner slot (look calrunia-voice-look-3, answer A).
// Loads the real public/wa/calrunian-dojo/dojo.js into a mock WorkAdventure and walks a player over the map's own areas.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'

const DIR = path.join(process.cwd(), 'public/wa/calrunian-dojo')
const tmj = JSON.parse(fs.readFileSync(path.join(DIR, 'calrunian-dojo.tmj'), 'utf8'))
const AREAS: { name: string; x: number; y: number; width: number; height: number }[] =
  tmj.layers.find((l: { name: string }) => l.name === 'areas').objects
const CODE = fs.readFileSync(path.join(DIR, 'dojo.js'), 'utf8')

type Step = { x: number; y: number } | { pause: number }
const spawn = { x: 688, y: 1088 }
const LANTERN = 'The lantern beside the gate path'
const STONE = 'Yun swept around the centre stone'
const BANNERS = 'Six banners hang along the north wall'

function world(told = '') {
  const subs: Record<string, { enter: (() => void)[]; leave: (() => void)[] }> = {}
  const sub = (n: string) => (subs[n] ||= { enter: [], leave: [] })
  const shown: { t: number; id: string; text: string }[] = []
  let closeCalls = 0
  const state: Record<string, string> = { fh_told: told }
  const WA = {
    onInit: () => Promise.resolve(),
    ui: {
      registerMenuCommand: () => {},
      banner: {
        openBanner: (b: { id: string; text: string }) => shown.push({ t: Date.now(), id: b.id, text: b.text }),
        closeBanner: () => { closeCalls++; return Promise.resolve() },
      },
    },
    room: {
      showLayer: () => {},
      area: {
        onEnter: (n: string) => ({ subscribe: (f: () => void) => sub(n).enter.push(f) }),
        onLeave: (n: string) => ({ subscribe: (f: () => void) => sub(n).leave.push(f) }),
      },
    },
    nav: { goToRoom: () => {} },
    player: {
      userRoomToken: undefined,
      state: new Proxy(state, { get: (t, k) => (k === 'saveVariable' ? async (key: string, v: string) => { t[key] = v } : t[k as string]) }),
    },
  }
  vm.runInNewContext(CODE, { WA, setTimeout, Date, String, Set, Promise, console })
  return { subs, shown, state, closeCalls: () => closeCalls }
}

async function walk(w: ReturnType<typeof world>, route: Step[], speed: number) {
  await Promise.resolve()
  let pos = route[0] as { x: number; y: number }
  let prev = new Set<string>()
  const DT = 50
  for (const step of route.slice(1)) {
    if ('pause' in step) { for (let t = 0; t < step.pause; t += DT) { await tick(w, pos, prev, DT); prev = here(pos) } continue }
    for (;;) {
      const dx = step.x - pos.x, dy = step.y - pos.y, d = Math.hypot(dx, dy), s = (speed * DT) / 1000
      pos = d <= s ? { x: step.x, y: step.y } : { x: pos.x + (dx / d) * s, y: pos.y + (dy / d) * s }
      await tick(w, pos, prev, DT); prev = here(pos)
      if (d <= s) break
    }
  }
  await vi.advanceTimersByTimeAsync(1)
  return w.shown.map((s) => s.id)
}
const here = (p: { x: number; y: number }) =>
  new Set(AREAS.filter((a) => p.x >= a.x && p.x < a.x + a.width && p.y >= a.y && p.y < a.y + a.height).map((a) => a.name))
async function tick(w: ReturnType<typeof world>, pos: { x: number; y: number }, prev: Set<string>, dt: number) {
  const now = here(pos)
  for (const n of now) if (!prev.has(n)) (w.subs[n]?.enter || []).forEach((f) => f())
  for (const n of prev) if (!now.has(n)) (w.subs[n]?.leave || []).forEach((f) => f())
  await vi.advanceTimersByTimeAsync(dt)
}

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(0) })
afterEach(() => { vi.useRealTimers() })

describe('dojo narration rule', () => {
  it('the map carries the two new zones', () => {
    const names = AREAS.map((a) => a.name)
    expect(names).toContain('Lantern')
    expect(names).toContain('Centre stone')
    const ids = (AREAS as unknown as { id: number }[]).map((a) => a.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('a straight walk reads the lantern line, then the stone line after five seconds', async () => {
    const w = world()
    const ids = await walk(w, [spawn, { x: 704, y: 1000 }, { x: 704, y: 620 }, { x: 704, y: 420 }, { x: 704, y: 300 }, { x: 784, y: 230 }, { pause: 2000 }], 150)
    expect(ids.slice(0, 2)).toEqual(['cal-lantern', 'cal-stone'])
    expect(w.shown[1].t - w.shown[0].t).toBeGreaterThanOrEqual(5000)
    expect(w.shown[0].text).toContain(LANTERN)
    expect(w.shown[1].text).toContain(STONE)
  })

  it('never cuts a line before five seconds, on any walk', async () => {
    for (const speed of [150, 300]) {
      const w = world()
      await walk(w, [spawn, { x: 704, y: 620 }, { x: 704, y: 400 }, { pause: 7000 }, { x: 704, y: 320 }, { pause: 12000 }, { x: 784, y: 230 }, { pause: 8000 }], speed)
      for (let i = 1; i < w.shown.length; i++) expect(w.shown[i].t - w.shown[i - 1].t).toBeGreaterThanOrEqual(5000)
    }
  })

  it('stopping on the stone reads the stone line, then Yun speaks', async () => {
    const w = world()
    const ids = await walk(w, [spawn, { x: 704, y: 620 }, { x: 704, y: 400 }, { pause: 7000 }, { x: 704, y: 320 }, { pause: 12000 }], 150)
    expect(ids.slice(0, 3)).toEqual(['cal-lantern', 'cal-stone', 'fh-yun'])
  })

  it('a wall walk between banners 1 and 2 reads the banner line once the lantern line ends', async () => {
    const w = world()
    const ids = await walk(w, [spawn, { x: 704, y: 620 }, { x: 480, y: 480 }, { x: 480, y: 262 }, { pause: 1500 }, { x: 480, y: 240 }, { pause: 4000 }], 150)
    expect(ids).toEqual(['cal-lantern', 'cal-banners'])
    expect(w.shown[1].text).toContain(BANNERS)
  })

  it('a sprint past the stone drops the stone line, and it plays on the next pass', async () => {
    const w = world()
    const ids = await walk(w, [spawn, { x: 704, y: 620 }, { x: 704, y: 200 }], 300)
    expect(ids).toEqual(['cal-lantern'])
    expect(w.state.fh_told).toBe('cal-lantern')
    const again = await walk(w, [{ x: 704, y: 700 }, { x: 704, y: 400 }, { pause: 3000 }], 150)
    expect(again).toContain('cal-stone')
  })

  it('a return visit with all three lines told hears only Yun', async () => {
    const w = world('cal-lantern,cal-stone,cal-banners')
    const ids = await walk(w, [spawn, { x: 704, y: 620 }, { x: 704, y: 320 }, { pause: 3000 }], 150)
    expect(ids).toEqual(['fh-yun'])
  })

  it('leaving Yun closes his line, and no other line', async () => {
    const w = world('cal-lantern,cal-stone,cal-banners')
    await walk(w, [{ x: 704, y: 700 }, { x: 704, y: 320 }, { pause: 3000 }, { x: 704, y: 500 }], 150)
    expect(w.closeCalls()).toBe(1)
    const w2 = world()
    await walk(w2, [spawn, { x: 704, y: 700 }], 150)       // the lantern line runs out its own time after the player leaves the zone
    expect(w2.closeCalls()).toBe(0)
  })
})
