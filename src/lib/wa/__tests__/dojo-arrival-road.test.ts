// The founder road quest opens on the Calrunian Dojo's arrival road (look fdp-road-quest-look-2, answer A).
// Loads the real dojo.js into a mock WorkAdventure and enters the map's own "Arrival road" area.
import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'

const DIR = path.join(process.cwd(), 'public/wa/calrunian-dojo')
const tmj = JSON.parse(fs.readFileSync(path.join(DIR, 'calrunian-dojo.tmj'), 'utf8'))
const AREAS: { name: string; x: number; y: number; width: number; height: number }[] =
  tmj.layers.find((l: { name: string }) => l.name === 'areas').objects
const CODE = fs.readFileSync(path.join(DIR, 'dojo.js'), 'utf8')

function world(openCoWebSite?: (u: string, a?: boolean) => void) {
  const enter: Record<string, (() => void)[]> = {}
  const WA = {
    onInit: () => Promise.resolve(),
    ui: { registerMenuCommand: () => {}, banner: { openBanner: () => {}, closeBanner: () => Promise.resolve() } },
    room: {
      showLayer: () => {},
      area: {
        onEnter: (n: string) => ({ subscribe: (f: () => void) => (enter[n] ||= []).push(f) }),
        onLeave: () => ({ subscribe: () => {} }),
      },
    },
    nav: { goToRoom: () => {}, ...(openCoWebSite ? { openCoWebSite } : {}) },
    player: { userRoomToken: undefined, state: { saveVariable: async () => {} } },
  }
  vm.runInNewContext(CODE, { WA, setTimeout, Date, String, Set, Promise, console })
  return enter
}

describe('Calrunian Dojo arrival road', () => {
  const road = AREAS.find((a) => a.name === 'Arrival road')!
  const lantern = AREAS.find((a) => a.name === 'Lantern')!

  it('is an area on the gate path, clear of the lantern lane and the spawn', () => {
    expect(road).toBeTruthy()
    expect(road.y + road.height).toBeLessThanOrEqual(lantern.y)
    expect(road.y + road.height).toBeLessThan(1088)
  })

  it('opens the founder road quest page once, inside the game, with no click', async () => {
    const calls: string[] = []
    const enter = world((u) => calls.push(u))
    await Promise.resolve()
    expect(enter['Arrival road']).toHaveLength(1)
    enter['Arrival road'][0]()
    enter['Arrival road'][0]()
    expect(calls).toEqual(['https://bars-engine.vercel.app/live/founder-road-quest/index.html'])
  })

  it('keeps the room walkable on a client with no co-website call', async () => {
    const enter = world()
    await Promise.resolve()
    expect(() => enter['Arrival road'][0]()).not.toThrow()
  })
})
