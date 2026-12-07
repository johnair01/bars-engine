import { describe, expect, it } from 'vitest'
import { providerPrincipal, providerReadGrant, providerTool, providerTools } from './provider-access'

const alice = { via: 'oauth', playerId: 'owner', clientId: 'lane-a', scope: 'council' }
const bob = { ...alice, clientId: 'lane-b', scope: 'council:read' }
const shared = { via: 'council-token' }
const env = { TRIPO_READ_ENABLED: '1', TRIPO_READ_PRINCIPALS: [providerPrincipal(alice), providerPrincipal(bob)].join(',') }

describe('shared provider read-only boundary', () => {
  it('defaults disabled', () => expect(providerReadGrant(alice, {})).toBe(false))
  it('rejects shared token', () => expect(providerReadGrant(shared, env)).toBe(false))
  it('distinguishes client principals', () => expect(providerPrincipal(alice)).not.toBe(providerPrincipal(bob)))
  it('allows explicitly granted principals in both scopes', () => {
    expect(providerReadGrant(alice, env)).toBe(true)
    expect(providerReadGrant(bob, env)).toBe(true)
  })
  it('rejects unknown principals and malformed allowlist', () => {
    expect(providerReadGrant({ ...alice, clientId: 'other' }, env)).toBe(false)
    expect(providerReadGrant(alice, { ...env, TRIPO_READ_PRINCIPALS: env.TRIPO_READ_PRINCIPALS + ',bad' })).toBe(false)
  })
  it('rejects missing identity and unknown scope', () => {
    expect(providerPrincipal({ ...alice, clientId: '' })).toBeNull()
    expect(providerPrincipal({ ...alice, scope: 'unknown' })).toBeNull()
  })
  it('returns honest disconnected state for each granted principal', () => {
    const result = providerTool(alice, 'tripo_capabilities', {}, env)
    expect(result).toEqual(providerTool(bob, 'tripo_capabilities', {}, env))
    expect(result).toEqual({ provider: 'tripo-studio', connection: 'authorization_required', discovery: 'not_attempted', capabilities: [], manufacturingEnabled: false, creditsConsumed: 0 })
  })
  it('denies direct calls by unauthorized callers', () => expect(() => providerTool(shared, 'tripo_capabilities', {}, env)).toThrow())
  it('denies arbitrary operations and caller-controlled arguments', () => {
    expect(() => providerTool(alice, 'tripo_manufacture', {}, env)).toThrow()
    expect(() => providerTool(alice, 'tripo_capabilities', { token: 'untrusted' }, env)).toThrow()
  })
  it('exposes only a read-only descriptor', () => expect(providerTools.map(x => [x.name, x.annotations.readOnlyHint])).toEqual([['tripo_capabilities', true]]))
})
