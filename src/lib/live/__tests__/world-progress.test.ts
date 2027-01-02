import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('@/lib/db', () => ({ db: {} }))
vi.mock('../store', () => ({ readLiveFile: async () => null }))

import { SAVE_KEY_MAX_AGE, signSaveKey, verifySaveKey, withSaveKey } from '../world-progress'
import { returnScript } from '../gift-page'

beforeEach(() => vi.stubEnv('PLAYER_SESSION_SECRET', 'x'.repeat(40)))
afterEach(() => vi.unstubAllEnvs())

describe('the save key', () => {
  it('opens one world for one player', () => {
    const k = signSaveKey('player-1', 'gift-world')
    expect(verifySaveKey(k, 'gift-world')).toBe('player-1')
    expect(verifySaveKey(k, 'other-world')).toBeNull()
  })
  it('refuses a key that was changed, has run out, or is not a key', () => {
    const k = signSaveKey('player-1', 'gift-world', 1000)!
    expect(verifySaveKey(k, 'gift-world', 1000 + SAVE_KEY_MAX_AGE)).toBeNull()
    const p = k.split('.'); p[1] = Buffer.from('player-2').toString('base64url')
    expect(verifySaveKey(p.join('.'), 'gift-world', 1001)).toBeNull()
    for (const bad of [undefined, null, 5, '', 'a.b.c.d.e']) expect(verifySaveKey(bad, 'gift-world')).toBeNull()
  })
  it('makes no key on a server with no secret, and leaves the link as it was', () => {
    for (const n of ['PLAYER_SESSION_SECRET', 'MCP_OAUTH_SECRET', 'COUNCIL_MENU_TOKEN']) vi.stubEnv(n, '')
    expect(withSaveKey('/live/w/index.html', 'p', 'w')).toBe('/live/w/index.html')
  })
  it('travels in the fragment, where the kept answer key joins it', () => {
    const to = withSaveKey('/live/w/candidate/index.html', 'p', 'w')
    const body = returnScript(to).replace(/<\/?script>/g, ''), went: string[] = []
    const mem = { getItem: () => null, setItem: () => {} }
    new Function('location', 'sessionStorage', 'localStorage', body)({ pathname: '/steward/claim/w', hash: '#k=abcdefghijklmnopqrstuvwxyz', replace: (u: string) => went.push(u) }, mem, mem)
    expect(went).toEqual([`${to}&k=abcdefghijklmnopqrstuvwxyz`])
  })
})
