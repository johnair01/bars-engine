import { describe, expect, it } from 'vitest'
import { authorStamp, clientHost, isServerWrite } from '../author'

describe('author stamp', () => {
  it('names the OAuth player and the client host, with the label beside it', () => {
    const who = { via: 'oauth' as const, playerId: 'p1', clientId: 'https://claude.ai/oauth/mcp-oauth-client-metadata' }
    expect(authorStamp(who)).toBe('mcp:oauth:p1@claude.ai')
    expect(authorStamp(who, '  Board read 09:00 ')).toBe('mcp:oauth:p1@claude.ai by Board read 09:00')
  })
  it('names the council key when no OAuth token was used', () => {
    expect(authorStamp({ via: 'council-token' }, 'zo')).toBe('mcp:council-token by zo')
  })
  it('keeps a client id that is not a URL', () => expect(clientHost('abc')).toBe('abc'))
  it('tells a server write from his own page', () => {
    expect(isServerWrite('mcp:council-token')).toBe(true)
    expect(isServerWrite('board')).toBe(false)
    expect(isServerWrite(null)).toBe(false)
  })
})
