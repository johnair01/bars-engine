/**
 * A new player walks the Heaven sect court's first hour against a stand-in WorkAdventure API. The court script runs
 * as written (public/wa/heaven-sect/heaven-sect-court.js); the stand-in records banners, action messages, panels,
 * layers and saved state, and answers the script's fetches. The first-hour endpoint is answered by the real graph
 * (firstHourProgress), so the order the player is told is the order the server keeps.
 */
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { NO_SERVER_FACTS, firstHourProgress, mapFactsFrom, pathLine, type ServerFacts } from '../first-hour'

const SCRIPT = readFileSync(path.join(process.cwd(), 'public/wa/heaven-sect/heaven-sect-court.js'), 'utf8')

function world(opts: { token?: string; server?: Partial<ServerFacts> } = {}) {
  const state: Record<string, unknown> = {}
  const enter: Record<string, (() => unknown)[]> = {}
  const leave: Record<string, (() => unknown)[]> = {}
  const banners: string[] = []
  const actions: { message: string; callback: () => unknown; removed: boolean }[] = []
  const panels: string[] = []
  const layers: Record<string, boolean> = {}
  const posts: { url: string; body: unknown }[] = []
  const buttons: { id: string; label: string; callback: () => unknown }[] = []
  const listeners: ((e: { data: unknown }) => unknown)[] = []
  const server: ServerFacts = { ...NO_SERVER_FACTS, ...opts.server }
  const sub = (map: typeof enter) => (name: string) => ({ subscribe: (f: () => unknown) => { (map[name] ||= []).push(f) } })
  const WA = {
    onInit: () => Promise.resolve(),
    player: {
      userRoomToken: opts.token,
      state: Object.assign(state, {
        saveVariable: async (k: string, v: unknown) => { state[k] = v },
      }),
    },
    room: {
      showLayer: (l: string) => { layers[l] = true },
      hideLayer: (l: string) => { layers[l] = false },
      area: { onEnter: sub(enter), onLeave: sub(leave) },
    },
    ui: {
      banner: { openBanner: (b: { text: string }) => { banners.push(b.text) }, closeBanner: async () => {} },
      displayActionMessage: (a: { message: string; callback: () => unknown }) => {
        const rec = { ...a, removed: false }
        actions.push(rec)
        return { remove: () => { rec.removed = true } }
      },
      openPopup: () => ({ close: () => {} }),
      actionBar: { addButton: (b: (typeof buttons)[number]) => buttons.push(b) },
    },
    nav: { openCoWebSite: (u: string) => { panels.push(u) } },
  }
  const fetch = async (url: string, init?: { method?: string; body?: string }) => {
    const u = new URL(url)
    if (init?.method === 'POST') posts.push({ url: u.pathname, body: JSON.parse(init.body ?? '{}') })
    const ok = (j: unknown) => ({ ok: true, json: async () => j })
    if (u.pathname === '/api/wa/first-hour') {
      const p = firstHourProgress(mapFactsFrom(u.searchParams), server)
      return ok({ ...p, line: pathLine(p) })
    }
    if (u.pathname === '/api/wa/elder-quest') return ok({ offer: { title: 'Embodiment Exercise' }, accepted: false, noted: false })
    if (u.pathname === '/api/wa/quest-payout') return ok({ paid: false, reason: 'amount-unset' })
    return { ok: false, json: async () => ({}) }
  }
  const window = { addEventListener: (_t: string, f: (e: { data: unknown }) => unknown) => listeners.push(f) }
  const timers: (() => unknown)[] = []
  const setTimeout = (f: () => unknown) => { timers.push(f) }
  const run = new Function('WA', 'fetch', 'window', 'setTimeout', 'URLSearchParams', SCRIPT)
  run(WA, fetch, window, setTimeout, URLSearchParams)
  const settle = async () => { for (let i = 0; i < 20; i++) await Promise.resolve() }
  const flush = async () => { await settle(); while (timers.length) { await timers.shift()!(); await settle() } }
  const walkInto = async (area: string) => { for (const f of enter[area] ?? []) await f(); await flush() }
  const walkOut = async (area: string) => { for (const f of leave[area] ?? []) await f(); await flush() }
  const message = async (data: unknown) => { for (const f of listeners) await f({ data }); await flush() }
  const lastAction = () => actions.filter((a) => !a.removed).at(-1)
  return { state, banners, actions, panels, layers, posts, buttons, server, walkInto, walkOut, message, flush, lastAction }
}

describe('the first hour in the Heaven sect court, walked by a new player', () => {
  it('arrives, is told the next step, and can open the path panel', async () => {
    const w = world({ token: 'jwt' })
    await w.flush()
    expect(w.banners.at(-1)).toMatch(/^Next: Hear Master Yun\. .*Your path/)
    expect(w.buttons.map((b) => b.label)).toEqual(['Your path'])
    w.buttons[0].callback()
    expect(w.panels.at(-1)).toMatch(/^https:\/\/bars-engine\.vercel\.app\/wa\/first-hour\?waToken=jwt$/)
    expect(w.layers['quest-elder-shaman']).toBe(true)
  })

  it('walks the whole loop: Yun, a banner, the Elder, the note, the garden, the board', async () => {
    const w = world({ token: 'jwt' })
    await w.flush()

    await w.walkInto('Master Yun')
    expect(w.state.fh_met_yun).toBe('1')
    expect(w.banners.some((b) => b.startsWith('Master Yun:'))).toBe(true)
    w.lastAction()!.callback()
    expect(w.panels.at(-1)).toContain('/wa/guide?yun=1&waToken=jwt&guide=yun')
    await w.walkOut('Master Yun')

    await w.walkInto('Stance 3')
    expect(w.state.fh_lit).toBe('3')
    expect(w.posts).toContainEqual({ url: '/api/wa/quest-payout', body: { questId: 'first-light', userRoomToken: 'jwt' } })
    expect(w.state.fh_light_paid).toBeUndefined() // no amount set: nothing kept, it pays on a later visit
    expect(w.banners.at(-1)).toMatch(/^Next: Take the Shaman Elder’s quest\./)

    await w.walkInto('Elder Quest')
    expect(w.lastAction()!.message).toMatch(/Embodiment Exercise waits with the Shaman Elder/)
    w.lastAction()!.callback()
    expect(w.panels.at(-1)).toContain('/wa/elder-quest?yun=1&lit=1&waToken=jwt')
    await w.message({ source: 'ebq-panel', type: 'accepted' })
    expect(w.state.ebq_accepted).toBe('1')
    expect(w.layers['quest-elder-shaman']).toBe(false)
    expect(w.banners.at(-1)).toMatch(/^Next: Do the exercise and write what changed\./)

    w.server.signedIn = true
    w.server.elderNoted = true
    await w.message({ source: 'ebq-panel', type: 'noted', paid: 0 })
    expect(w.banners).toContain('Kept. Your line is a BAR in your hand now. The garden can plant it.')
    expect(w.banners.at(-1)).toMatch(/^Next: Plant a BAR in the Community Garden\./)

    await w.walkInto('Community Garden')
    w.lastAction()!.callback()
    expect(w.panels.at(-1)).toContain('guide=garden')
    w.server.planted = true
    await w.message({ source: 'wa-guide', type: 'plant' })
    expect(w.banners.at(-1)).toMatch(/^Next: Take today’s quest from the community board\./)

    await w.walkInto('Mission Board')
    w.lastAction()!.callback()
    expect(w.panels.at(-1)).toContain('guide=board')
    w.server.boardQuest = true
    await w.message({ source: 'wa-guide', type: 'quest' })
    expect(w.banners.at(-1)).toMatch(/^You have walked the first loop\./)
  })

  it('a returning player who already accepted sees no mark and is asked what changed', async () => {
    const w = world({ token: 'jwt' })
    w.state.ebq_accepted = '1'
    await w.flush()
    expect(w.layers['quest-elder-shaman']).toBe(false)
    await w.walkInto('Elder Quest')
    expect(w.lastAction()!.message).toMatch(/tell the Shaman Elder what changed/)
  })

  it('a guest walks the same path; nothing is paid and nothing breaks', async () => {
    const w = world()
    await w.flush()
    await w.walkInto('Stance 1')
    expect(w.posts.filter((p) => p.url === '/api/wa/quest-payout')).toHaveLength(0)
    expect(w.banners.at(-1)).toMatch(/^Next: Take the Shaman Elder’s quest\./)
  })
})
