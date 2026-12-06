import { describe, expect, it } from 'vitest'
import { cleanSave, GUEST_ID_RE } from '../save'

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
})
