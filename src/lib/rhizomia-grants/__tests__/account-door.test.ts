import { describe, it, expect } from 'vitest'
import { newStore } from '../index'
import { joinWithAccount, callAsAccount, consentText, leave, liveGrantFor } from '../account-door'

const env = { RHIZOMIA_ACCOUNT_DOOR: '1', RHIZOMIA_PILOT_MEMBERS: 'm1', RHIZOMIA_PILOT_STEWARDS: 's1', RHIZOMIA_PILOT_WORKSPACE: 'w1' }
const now = 1_800_000_000
const join = (s = newStore(), id = 'm1', role: 'member' | 'steward' = 'member', e = env) =>
  ({ s, r: joinWithAccount(s, { playerId: id }, consentText(role, 'w1').digest, e, now) })

describe('account door', () => {
  it('is off without the flag', () => {
    expect(joinWithAccount(newStore(), { playerId: 'm1' }, 'x', { ...env, RHIZOMIA_ACCOUNT_DOOR: undefined }, now)).toEqual({ error: 'door_off' })
    expect(callAsAccount(newStore(), { playerId: 'm1' }, {}, now, 'bar_list')).toEqual({ ok: false, error: 'door_off' })
  })
  it('needs a signed-in account and a pilot account', () => {
    expect(joinWithAccount(newStore(), null, 'x', env, now)).toEqual({ error: 'sign_in_required' })
    expect(joinWithAccount(newStore(), { playerId: 'x9' }, 'x', env, now)).toEqual({ error: 'not_in_pilot' })
  })
  it('consent must match the exact scope shown', () => {
    expect(joinWithAccount(newStore(), { playerId: 'm1' }, 'stale', env, now)).toEqual({ error: 'consent_mismatch' })
  })
  it('joins once, binds the grant to the account, and the role comes from the pilot list', () => {
    const { s, r } = join()
    expect('grant' in r && r.grant.memberId === 'm1' && r.grant.role === 'member').toBe(true)
    expect(joinWithAccount(s, { playerId: 'm1' }, consentText('member', 'w1').digest, env, now)).toEqual({ error: 'already_joined' })
    // a member cannot ask for the steward consent
    expect(joinWithAccount(newStore(), { playerId: 'm1' }, consentText('steward', 'w1').digest, env, now)).toEqual({ error: 'consent_mismatch' })
  })
  it('one member and one steward work; member cannot use steward tools', () => {
    const { s } = join()
    join(s, 's1', 'steward')
    const made = callAsAccount(s, { playerId: 'm1' }, env, now, 'bar_create', { body: 'hi' })
    expect(made.ok).toBe(true)
    expect(callAsAccount(s, { playerId: 'm1' }, env, now, 'bar_promote', {})).toEqual({ ok: false, error: 'tool_not_granted' })
    expect(callAsAccount(s, { playerId: 's1' }, env, now, 'audit_workspace', {}).ok).toBe(true)
  })
  it('naming another member or workspace is refused', () => {
    const { s } = join()
    expect(callAsAccount(s, { playerId: 'm1' }, env, now, 'bar_list', { memberId: 's1' })).toEqual({ ok: false, error: 'cross_member' })
    expect(callAsAccount(s, { playerId: 'm1' }, env, now, 'bar_list', { workspaceId: 'w2' })).toEqual({ ok: false, error: 'cross_workspace' })
  })
  it('an account that never joined, or left, or was dropped from the pilot, is refused', () => {
    const s = newStore()
    expect(callAsAccount(s, { playerId: 'm1' }, env, now, 'bar_list')).toEqual({ ok: false, error: 'not_joined' })
    join(s)
    expect(leave(s, { playerId: 'm1' }, now + 1).ok).toBe(true)
    expect(liveGrantFor(s, 'm1', now + 2)).toBeUndefined()
    expect(callAsAccount(s, { playerId: 'm1' }, env, now + 2, 'bar_list')).toEqual({ ok: false, error: 'not_joined' })
    const t = newStore(); join(t)
    expect(callAsAccount(t, { playerId: 'm1' }, { ...env, RHIZOMIA_PILOT_MEMBERS: '' }, now, 'bar_list')).toEqual({ ok: false, error: 'not_in_pilot' })
  })
})
