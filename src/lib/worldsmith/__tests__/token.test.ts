import { beforeEach, describe, expect, it } from 'vitest'
import { signWorldsmithKey, verifyWorldsmithKey } from '../token'

describe('worldsmith submit key', () => {
  beforeEach(() => { process.env.COUNCIL_MENU_TOKEN = 'a-long-enough-test-secret'; delete process.env.PLAYER_SESSION_SECRET; delete process.env.MCP_OAUTH_SECRET })
  it('round-trips the player id', () => expect(verifyWorldsmithKey(signWorldsmithKey('p-1'))).toBe('p-1'))
  it('refuses an expired key', () => expect(verifyWorldsmithKey(signWorldsmithKey('p-1', 10, 1000), 2000)).toBeNull())
  it('refuses an altered key', () => {
    const k = signWorldsmithKey('p-1'), [v, , e, s] = k.split('.')
    expect(verifyWorldsmithKey([v, Buffer.from('p-2').toString('base64url'), e, s].join('.'))).toBeNull()
  })
  it('is not a session cookie and a session cookie is not a key', () => {
    expect(verifyWorldsmithKey('s1.cC0x.99999999999.abc')).toBeNull()
    expect(signWorldsmithKey('p-1').startsWith('ws1.')).toBe(true)
  })
  it('fails closed with no secret', () => {
    const k = signWorldsmithKey('p-1'); delete process.env.COUNCIL_MENU_TOKEN
    expect(verifyWorldsmithKey(k)).toBeNull()
    expect(() => signWorldsmithKey('p-1')).toThrow()
  })
})
