import { afterEach, describe, expect, it, vi } from 'vitest'
import { privatePlayAuthConfigured } from '@/lib/mcp-oauth'

describe('private play signing isolation', () => {
  afterEach(() => vi.unstubAllEnvs())
  it('fails closed on shared, missing, short, and session-fallback keys', () => {
    const shared = 'shared-council-token-example-32-characters'
    const independent = 'independent-oauth-key-example-32-characters'
    vi.stubEnv('COUNCIL_MENU_TOKEN', shared)
    vi.stubEnv('PLAYER_SESSION_SECRET', '')
    vi.stubEnv('MCP_OAUTH_SECRET', '')
    expect(privatePlayAuthConfigured()).toBe(false)
    vi.stubEnv('MCP_OAUTH_SECRET', shared)
    expect(privatePlayAuthConfigured()).toBe(false)
    vi.stubEnv('MCP_OAUTH_SECRET', 'short')
    expect(privatePlayAuthConfigured()).toBe(false)
    vi.stubEnv('MCP_OAUTH_SECRET', independent)
    expect(privatePlayAuthConfigured()).toBe(true)
    vi.stubEnv('PLAYER_SESSION_SECRET', shared)
    expect(privatePlayAuthConfigured()).toBe(false)
  })
})
