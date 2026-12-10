import { describe, expect, it } from 'vitest'
import { cleanSave, GUEST_ID_RE, MAX_STR } from '../save'

describe('patreon demo save', () => {
  it('accepts a 12-character code without look-alike letters', () => {
    expect(GUEST_ID_RE.test('k3m9x2p7qa4c')).toBe(true)
    expect(GUEST_ID_RE.test('k3m9x2p7qa4')).toBe(false)
    expect(GUEST_ID_RE.test('k3m9x2p7qa4l')).toBe(false)
    expect(GUEST_ID_RE.test('../../etc/pw')).toBe(false)
  })
  it('keeps the known fields and drops the rest', () => {
    const s = cleanSave({ name: 'Ana', body: 'tripo-female', quest: true, planted: false, route: 9, goal: 2, tok: 'abc=', evil: 'x' })
    expect(s).toEqual({ name: 'Ana', body: 'tripo-female', bar: '', quest: true, planted: false, route: 4, goal: 2, tok: 'abc=' })
  })
  it('refuses non-saves, empty saves and tokens with odd characters', () => {
    expect(cleanSave(null)).toBeNull()
    expect(cleanSave([])).toBeNull()
    expect(cleanSave({ quest: true })).toBeNull()
    expect(cleanSave({ name: 'A', tok: '<script>' })).toBeNull()
  })
  it('keeps the village-homestead world token when sent, and only then', () => {
    expect(cleanSave({ name: 'Ana', body: 'sect-woman-b', vh: 'eyJ2IjoxfQ' })).toMatchObject({ name: 'Ana', vh: 'eyJ2IjoxfQ' })
    expect(cleanSave({ name: 'Ana' })).not.toHaveProperty('vh')
    expect(cleanSave({ vh: 'eyJ2IjoxfQ' })).toMatchObject({ vh: 'eyJ2IjoxfQ' })
  })
  it('refuses a world token with odd characters and cuts one that is too long', () => {
    expect(cleanSave({ name: 'A', vh: '<script>' })).toBeNull()
    expect(cleanSave({ name: 'A', vh: 'a+b' })).toBeNull()
    expect(cleanSave({ name: 'A', vh: 'a'.repeat(MAX_STR + 50) })!.vh).toHaveLength(MAX_STR)
  })
  it('keeps a recipe BAR from the first hearth when sent, cut to 280 characters, and only then', () => {
    expect(cleanSave({ name: 'Ana', rbar: 'Recipe BAR: a middling cedar hall' })).toMatchObject({ rbar: 'Recipe BAR: a middling cedar hall' })
    expect(cleanSave({ name: 'Ana' })).not.toHaveProperty('rbar')
    expect(cleanSave({ rbar: 'x'.repeat(400) })!.rbar).toHaveLength(280)
  })
})
