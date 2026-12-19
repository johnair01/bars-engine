import { describe, it, expect } from 'vitest'
import { createHash } from 'node:crypto'
import { capabilityView, grantRefusal } from '../capability-view'
import { kaggleGrant } from '../kaggle-mcp'

const who = { via: 'oauth', scope: 'council', playerId: 'owner', clientId: 'client' }
const env = { KAGGLE_MCP_ENABLED: '1', KAGGLE_API_TOKEN: 'secret-token', KAGGLE_MCP_PLAYER_ID: 'owner',
  KAGGLE_MCP_CLIENT_SHA256: createHash('sha256').update('client').digest('hex'), KAGGLE_MCP_ALLOWED_TOOLS: 'a_read, b_write' }

describe('capability view', () => {
  it('marks an enabled, discovered operation authorized and never mastered', () => {
    const v = capabilityView(who, ['a_read', 'c_other'], env)
    expect(v.find(o => o.operation === 'a_read')).toMatchObject({ discovered: true, authorized: true, mastered: false, refusal: null })
    expect(v.every(o => o.mastered === false)).toBe(true)
  })
  it('names the reason an operation is refused', () => {
    const v = capabilityView(who, ['a_read', 'c_other'], env)
    expect(v.find(o => o.operation === 'c_other')).toMatchObject({ discovered: true, authorized: false, refusal: 'operation_not_enabled' })
    expect(v.find(o => o.operation === 'b_write')).toMatchObject({ discovered: false, authorized: false, refusal: 'operation_not_discovered' })
  })
  it('without discovery, enabled operations are authorized but undiscovered', () => {
    expect(capabilityView(who, null, env).find(o => o.operation === 'b_write')).toMatchObject({ discovered: false, authorized: true })
  })
  it('makes the steward player the steward through any client (every lane signed in as the admin)', () => {
    for (const clientId of ['https://claude.ai/oauth/mcp-oauth-client-metadata', 'chatgpt-client', 'claude-code', 'other']) {
      expect(grantRefusal({ ...who, clientId }, env)).toBeNull()
      expect(kaggleGrant({ ...who, clientId }, env as unknown as NodeJS.ProcessEnv)).toBe(true)
    }
    const { KAGGLE_MCP_CLIENT_SHA256: _, ...noClientList } = env
    expect(grantRefusal(who, noClientList)).toBeNull()
  })
  it('keeps refusing anyone who is not the steward player, and the read-only grant', () => {
    expect(grantRefusal({ ...who, playerId: 'guest' }, env)).toBe('player_not_steward')
    expect(grantRefusal({ via: 'oauth', scope: 'council', clientId: 'client' }, env)).toBe('identity_missing')
    expect(grantRefusal({ via: 'lane-token' }, env)).toBe('not_oauth')
    expect(grantRefusal({ ...who, scope: 'council:read' }, env)).toBe('wrong_scope')
    const { KAGGLE_MCP_PLAYER_ID: _, ...noSteward } = env
    expect(grantRefusal(who, noSteward)).toBe('player_not_steward')
    expect(grantRefusal(who, { ...noSteward, BOX_EXECUTION_PLAYER_ID: 'owner' })).toBeNull()
  })
  it('refuses everything for a principal without a grant, with the first failing reason', () => {
    expect(grantRefusal({ ...who, playerId: 'someone-else' }, env)).toBe('player_not_steward')
    expect(grantRefusal({ ...who, scope: 'read' }, env)).toBe('wrong_scope')
    expect(grantRefusal({ via: 'council-token' }, env)).toBe('not_oauth')
    expect(grantRefusal(who, { ...env, KAGGLE_MCP_ENABLED: '0' })).toBe('integration_disabled')
    expect(capabilityView({ via: 'council-token' }, null, env).every(o => !o.authorized && o.refusal === 'not_oauth')).toBe(true)
  })
  it('agrees with the real gate, and leaks no credential', () => {
    for (const w of [who, { ...who, clientId: 'x' }, { ...who, playerId: 'y' }, { via: 'x' }]) {
      expect(grantRefusal(w, env) === null).toBe(kaggleGrant(w, env as unknown as NodeJS.ProcessEnv))
    }
    expect(JSON.stringify(capabilityView(who, ['a_read'], env))).not.toContain('secret-token')
  })
  it('reads the runtime profile over the env list when one is given', () => {
    const v = capabilityView(who, ['a_read', 'z_live'], env, ['z_live'])
    expect(v.find(o => o.operation === 'z_live')).toMatchObject({ authorized: true, refusal: null })
    expect(v.find(o => o.operation === 'a_read')).toMatchObject({ authorized: false, refusal: 'operation_not_enabled' })
    expect(capabilityView(who, null, env, []).length).toBe(0)
  })
})
