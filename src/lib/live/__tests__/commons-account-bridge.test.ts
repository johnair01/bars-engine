import { describe, expect, it } from 'vitest'
import { allowedCommonsRequest } from '@/lib/live/commons-account-bridge'

describe('Commons account bridge', () => {
  it('relays only the creation and Seed Keeper operations', () => {
    expect(allowedCommonsRequest('POST', '/api/creations/quest-seed')).toBe(true)
    expect(allowedCommonsRequest('GET', '/api/creations')).toBe(true)
    expect(allowedCommonsRequest('GET', '/api/creations/owned-bars')).toBe(true)
    expect(allowedCommonsRequest('POST', '/api/creations/owned-bars')).toBe(false)
    expect(allowedCommonsRequest('GET', '/api/creations/owned-bars?playerId=other')).toBe(false)
    expect(allowedCommonsRequest('GET', '/api/creations/insight-grants')).toBe(true)
    expect(allowedCommonsRequest('POST', '/api/creations/insight-grants', { scope: 'satchel-read', action: 'accept', id: 'grant-1', includePrivatePhotos: false })).toBe(true)
    expect(allowedCommonsRequest('POST', '/api/creations/insight-grants', { scope: 'satchel-read', action: 'grant', id: 'grant-1', includePrivatePhotos: false })).toBe(false)
    expect(allowedCommonsRequest('POST', '/api/creations/insight-grants', { scope: 'satchel-read', action: 'accept', id: 'grant-1', includePrivatePhotos: false, creatorId: 'other' })).toBe(false)
    expect(allowedCommonsRequest('DELETE', '/api/creations/insight-grants')).toBe(false)
    expect(allowedCommonsRequest('GET', '/api/assets/private-photo?id=photo-'+'a'.repeat(64))).toBe(true)
    expect(allowedCommonsRequest('GET', '/api/assets/private-photo?id=photo-'+'a'.repeat(64)+'&foreign=1')).toBe(false)
    expect(allowedCommonsRequest('POST', '/api/creations/quest-seed/play')).toBe(true)
    expect(allowedCommonsRequest('GET', '/api/creations/quest-seed/play?seedId=commons-seed-'+'a'.repeat(32))).toBe(true)
    expect(allowedCommonsRequest('GET', '/api/creations/quest-seed/play?seedId=commons-seed-'+'a'.repeat(32)+'&steal=id')).toBe(false)
    expect(allowedCommonsRequest('POST', '/api/creations/quest-seed/play?seedId=commons-seed-'+'a'.repeat(32))).toBe(false)
    expect(allowedCommonsRequest('GET', '/api/creations/quest-seed/play')).toBe(false)
    expect(allowedCommonsRequest('PATCH', '/api/creations/creation-'+'a'.repeat(32))).toBe(true)
    expect(allowedCommonsRequest('DELETE', '/api/creations')).toBe(false)
    expect(allowedCommonsRequest('POST', '/api/mcp')).toBe(false)
    expect(allowedCommonsRequest('PATCH', '/api/creations/../../admin')).toBe(false)
    expect(allowedCommonsRequest('GET', 'https://example.com')).toBe(false)
  })
})
