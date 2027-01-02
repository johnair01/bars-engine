import { describe, expect, it } from 'vitest'
import { CREATOR, VILLAGE, entryFor } from '../entry'

const creatorBack = (to: string) => `${CREATOR}?${new URLSearchParams({ return: to })}`

describe('entryFor: the creator comes before the village', () => {
  it('sends a guest at /commons to the creator, walking back out to /commons', () => {
    expect(entryFor({ signedIn: false, hasCharacter: false, query: {}, door: 'commons' })).toBe(creatorBack('/commons'))
  })
  it('sends a guest who just made a character to sign in, then back to the Commons', () => {
    expect(entryFor({ signedIn: false, hasCharacter: false, query: { char: 'sect-woman-b' }, door: 'commons' })).toBe('/login?returnTo=%2Fcommons')
  })
  it('sends a signed-in player with no character to the creator from either door', () => {
    expect(entryFor({ signedIn: true, hasCharacter: false, query: {}, door: 'commons' })).toBe(creatorBack('/commons'))
    expect(entryFor({ signedIn: true, hasCharacter: false, query: {}, door: 'village' })).toBe(creatorBack(VILLAGE))
  })
  it('lets a player straight out of the creator in before the save lands, carrying the character', () => {
    const go = entryFor({ signedIn: true, hasCharacter: false, query: { char: 'a2-slender', name: 'Mei', skin: 'warm', evil: 'x' }, door: 'commons' })
    expect(go).toBe(`${VILLAGE}?char=a2-slender&name=Mei&skin=warm`)
    expect(entryFor({ signedIn: true, hasCharacter: false, query: { char: 'a2-slender' }, door: 'village' })).toBeNull()
  })
  it('sends a returning player from /commons into the village, and lets the village draw', () => {
    expect(entryFor({ signedIn: true, hasCharacter: true, query: {}, door: 'commons' })).toBe(VILLAGE)
    expect(entryFor({ signedIn: true, hasCharacter: true, query: {}, door: 'village' })).toBeNull()
  })
})
