import { describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('../store', () => ({ readLiveFile: async () => null }))

import { KEEP_FRAGMENT, giftPage, type Gift } from '../gift-page'

// A page load: run the fragment keeper against this location and these stores, and hand back its `carry`.
function load(hash: string, session: Map<string, string>, local: Map<string, string> = new Map()) {
  const store = (m: Map<string, string>) => ({ getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v) } })
  const location = { pathname: '/steward/claim/pragya-seed-001', hash }
  return new Function('location', 'sessionStorage', 'localStorage', `${KEEP_FRAGMENT};return carry`)(location, store(session), store(local)) as (u: string) => string
}

describe('the gift page keeps the link fragment for the world', () => {
  it('puts the key from the owner link onto Walk in', () => {
    const carry = load('#k=abcdefghijklmnopqrstuvwxyz', new Map())
    expect(carry('/live/pragya-seed-001/candidate/index.html')).toBe('/live/pragya-seed-001/candidate/index.html#k=abcdefghijklmnopqrstuvwxyz')
  })

  it('still has the key after the sign-up trip brings her back with no fragment', () => {
    const session = new Map<string, string>()
    load('#k=abcdefghijklmnopqrstuvwxyz', session)
    const back = load('', session)
    expect(back('/live/pragya-seed-001/candidate/index.html?steward=1')).toBe('/live/pragya-seed-001/candidate/index.html?steward=1#k=abcdefghijklmnopqrstuvwxyz')
  })

  it('falls back to local storage when sign-up opened in a new tab', () => {
    const local = new Map<string, string>()
    load('#k=abcdefghijklmnopqrstuvwxyz', new Map(), local)
    expect(load('', new Map(), local)('/live/w/candidate/index.html')).toBe('/live/w/candidate/index.html#k=abcdefghijklmnopqrstuvwxyz')
  })

  it('leaves a link alone when the owner link had no fragment', () => {
    expect(load('', new Map())('/live/w/candidate/index.html')).toBe('/live/w/candidate/index.html')
  })

  it('carries the fragment on the Claude Code link too, and sends Walk in through carry', () => {
    const g: Gift = {
      from: 'Wendell', to: 'Pragya', open: { title: 't', body: 'b', button: 'Touch the ground' }, lights: ['a', 'b', 'c'],
      ask: 'Who made these?', answer: 'You did.', note: 'n', kept: { title: 'k', body: 'b' },
    }
    const html = giftPage(g, { action: '/a', token: 't', signedInAs: 'Pragya', atTake: false, signup: '/s', login: '/l', setup: '/live/w/candidate/index.html?steward=1' })
    expect(html).toContain('<a data-carry href="/live/w/candidate/index.html?steward=1">')
    expect(html).toContain('location.href=carry(landing)')
    expect(html).not.toMatch(/location\.href=landing/)
  })
})
