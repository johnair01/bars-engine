import { describe, expect, it } from 'vitest'
import { isPublicCampaignEntryReturnTo } from '@/lib/safe-return-to'
import { createCharacterHref, creatorLoginHref, envReturnPath, invitationsFor, isSafeReturn, signInHref } from '@/lib/live/handshake'

describe('live handshake invitations', () => {
  it('visitor gets sign in and create character, both returning to the same environment', () => {
    const inv = invitationsFor({ state: 'visitor', environment: 'steven-portal' })
    expect(inv.map(i => i.kind)).toEqual(['sign-in', 'create-character'])
    expect(inv[0].href).toBe('/login?returnTo=%2Fworldsmith%2Fsteven-portal')
    expect(inv[1].href).toBe('/character-creator?returnTo=%2Fworldsmith%2Fsteven-portal')
  })
  it('signed in without a character gets only create character', () => {
    expect(invitationsFor({ state: 'signed-in-no-character', environment: 'steven-portal' }).map(i => i.kind)).toEqual(['create-character'])
  })
  it('character and admin get no invitation; no context gets none', () => {
    expect(invitationsFor({ state: 'character', environment: 'steven-portal' })).toEqual([])
    expect(invitationsFor({ state: 'admin', environment: 'steven-portal' })).toEqual([])
    expect(invitationsFor(null)).toEqual([])
  })
  it('an invalid environment id yields no path and no invitation', () => {
    expect(envReturnPath('../x')).toBeNull()
    expect(invitationsFor({ state: 'visitor', environment: '../x' })).toEqual([])
  })
})

describe('return target safety', () => {
  it('accepts same-site paths and refuses off-site tricks', () => {
    expect(isSafeReturn('/worldsmith/steven-portal')).toBe(true)
    for (const bad of ['//evil.com', '/\\evil.com', 'https://evil.com', '/a\nb', undefined, 42]) expect(isSafeReturn(bad)).toBe(false)
  })
  it('creator login keeps the return target through sign in, and drops an unsafe one', () => {
    const href = creatorLoginHref('/worldsmith/steven-portal')
    expect(href).toBe(signInHref('/character-creator?returnTo=%2Fworldsmith%2Fsteven-portal'))
    expect(new URL(href, 'http://x').searchParams.get('returnTo')).toBe('/character-creator?returnTo=%2Fworldsmith%2Fsteven-portal')
    expect(creatorLoginHref('//evil.com')).toBe(signInHref('/character-creator'))
    expect(creatorLoginHref(null)).toBe(signInHref('/character-creator'))
    expect(createCharacterHref('/worldsmith/x')).toContain('returnTo=')
  })
})

describe('post-login return', () => {
  it('lets a login return to the environment wrapper and the creator instead of the onboarding detour', () => {
    expect(isPublicCampaignEntryReturnTo('/worldsmith/steven-portal')).toBe(true)
    expect(isPublicCampaignEntryReturnTo('/character-creator?returnTo=%2Fworldsmith%2Fsteven-portal')).toBe(true)
    expect(isPublicCampaignEntryReturnTo('/worldsmith/../admin')).toBe(false)
    expect(isPublicCampaignEntryReturnTo('//evil.com')).toBe(false)
  })
})
