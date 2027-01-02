import { describe, expect, it } from 'vitest'
import { allows, sessionContext, stateOf, type SessionContext, type SessionPlayer } from '@/lib/live/session-context'

const base: SessionPlayer = { id: 'p1', name: 'Ada', pronouns: 'she/her', roles: [] }
const withChar: SessionPlayer = { ...base, archetype: { name: 'Seer' }, nation: { name: 'Lake', element: 'water' }, avatarSpritePath: '/s.png' }
const admin: SessionPlayer = { ...withChar, roles: [{ role: { key: 'admin' } }] }
const ctx = (p: SessionPlayer | null) => sessionContext(p, 'steven-portal') as SessionContext

describe('session context states', () => {
  it('visitor: no identity, walk only', () => {
    const c = ctx(null)
    expect(c.state).toBe('visitor'); expect(c.identity).toBeNull(); expect(c.character).toBeNull()
    expect(allows(c, 'walk')).toBe(true)
    for (const op of ['draft', 'publish', 'rollback', 'read-drafts', 'capture-picture']) expect(allows(c, op)).toBe(false)
  })
  it('signed in without a character: identity, draft, no capture', () => {
    const c = ctx(base)
    expect(c.state).toBe('signed-in-no-character'); expect(c.identity?.name).toBe('Ada'); expect(c.character).toBeNull()
    expect(allows(c, 'draft')).toBe(true); expect(allows(c, 'capture-picture')).toBe(false); expect(allows(c, 'publish')).toBe(false)
  })
  it('character: descriptor and a capture grant scoped to this environment', () => {
    const c = ctx(withChar)
    expect(c.state).toBe('character')
    expect(c.character).toEqual({ archetype: 'Seer', nation: 'Lake', element: 'water', sprite: '/s.png' })
    expect(c.grants.capturePicture).toEqual({ scope: 'steven-portal' }); expect(allows(c, 'publish')).toBe(false)
  })
  it('admin comes from the roles only and holds owner grants', () => {
    const c = ctx(admin)
    expect(c.state).toBe('admin')
    for (const op of ['draft', 'publish', 'rollback', 'read-drafts', 'capture-picture']) expect(allows(c, op)).toBe(true)
    expect(stateOf({ ...withChar, name: 'admin' })).toBe('character')
  })
})

describe('denied direct writes and safe payload', () => {
  it('refuses direct writes and unknown operations in every state', () => {
    for (const p of [null, base, withChar, admin]) {
      const c = ctx(p)
      expect(c.grants.directWrite).toBe(false)
      for (const op of ['direct-write', 'put-live-file', 'store', '']) expect(allows(c, op)).toBe(false)
    }
  })
  it('never carries credentials, email or raw avatar config', () => {
    const dirty = { ...admin, email: 'a@b.c', passwordHash: 'h', avatarConfig: '{"secret":1}', playbook: 'x' } as SessionPlayer
    const s = JSON.stringify(ctx(dirty))
    for (const leak of ['a@b.c', 'passwordHash', 'secret', 'playbook', 'avatarConfig']) expect(s).not.toContain(leak)
  })
  it('refuses a malformed environment id', () => {
    expect(sessionContext(null, '../x')).toMatchObject({ ok: false })
  })
})
