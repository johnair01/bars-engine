import vm from 'node:vm'
import { describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))

import { giftPage, SCRIPT } from '../gift-page'

const KEY = 'k=abcdefghijklmnopqrstuvwxyz0123456789ABCDEFG'
const WORLD = '/steward/claim/gift-world'

/** Runs the page's own script against a small stand-in page, starting on the step where the world is taken. */
function open(o: { hash?: string; store?: Map<string, string>; signedOut?: boolean; noStorage?: boolean; at?: string }) {
  const store = o.store ?? new Map<string, string>()
  const el = (extra: Record<string, unknown> = {}) => ({ dataset: {}, style: { setProperty() {}, getPropertyValue: () => '0' }, classList: { add() {}, toggle() {} }, append() {}, focus() {}, querySelector: () => null, ...extra })
  const attrs: Record<string, string> = { href: '/live/gift-world/candidate/index.html?steward=1' }
  const setup = { getAttribute: (k: string) => attrs[k], set href(v: string) { attrs.href = v } } // a spread would drop the setter
  const go = el() as ReturnType<typeof el> & { onclick?: (e: unknown) => Promise<void>; textContent?: string }
  const frame = el({ dataset: { at: o.at ?? '2', ask: 'Who?', ...(o.signedOut ? { signup: '/signup?returnTo=x' } : {}) } })
  const location = { pathname: WORLD, hash: o.hash ?? '', href: WORLD, reload() {} }
  const parts: Record<string, unknown> = { '.frame': frame, '#go': go, '#take': el({ action: WORLD }), '#setup': setup, '#root': el() }
  const storage = o.noStorage
    ? { getItem() { throw new Error('blocked') }, setItem() { throw new Error('blocked') } }
    : { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) }
  vm.runInNewContext(SCRIPT, {
    document: { querySelector: (s: string) => parts[s], querySelectorAll: (s: string) => (s === '.step' ? [el(), el(), el(), el()] : []), createElement: () => el() },
    location, sessionStorage: storage, matchMedia: () => ({ matches: true }), setTimeout: (f: () => void) => f(), performance, requestAnimationFrame: (f: (t: number) => void) => f(1e9),
    fetch: async () => ({ ok: true, json: async () => ({ landing: '/live/gift-world/candidate/index.html' }) }), URLSearchParams, FormData: class { *[Symbol.iterator]() {} },
  })
  return { store, location, setupHref: () => attrs.href, press: () => go.onclick!({ preventDefault() {} }) }
}

describe('the gift page carries the private key in its link', () => {
  it('hands the key on when the owner takes the world and walks in', async () => {
    const p = open({ hash: '#' + KEY })
    await p.press(); await p.press()
    expect(p.location.href).toBe('/live/gift-world/candidate/index.html#' + KEY)
    expect(p.setupHref()).toBe('/live/gift-world/candidate/index.html?steward=1#' + KEY)
  })

  it('still has the key after sign-up, which comes back without it', async () => {
    const before = open({ hash: '#' + KEY, signedOut: true })
    await before.press()
    expect(before.location.href).toBe('/signup?returnTo=x')
    const after = open({ store: before.store })
    await after.press(); await after.press()
    expect(after.location.href).toBe('/live/gift-world/candidate/index.html#' + KEY)
  })

  it('walks in plainly when the link has no key, or one that is not a key', async () => {
    for (const hash of ['', '#k=short', '#note=hello']) {
      const p = open({ hash })
      await p.press(); await p.press()
      expect(p.location.href).toBe('/live/gift-world/candidate/index.html')
    }
  })

  it('works where the browser blocks storage', async () => {
    const p = open({ hash: '#' + KEY, noStorage: true })
    await p.press(); await p.press()
    expect(p.location.href).toBe('/live/gift-world/candidate/index.html#' + KEY)
  })

  it('never writes a key into the page the server sends', () => {
    const html = giftPage({ from: 'A', to: 'B', open: { title: 't', body: 'b', button: 'o' }, lights: ['1', '2', '3'], ask: 'q', answer: 'a', note: 'n', kept: { title: 'k', body: 'b' } } as never,
      { action: WORLD, token: 'tok', signedInAs: null, atTake: false, signup: '/signup', login: '/login', setup: '/live/x?steward=1' })
    expect(html).toContain('id="setup"')
    expect(html).not.toMatch(/#k=[A-Za-z0-9_-]{20,}/)
  })
})
