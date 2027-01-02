import { describe, expect, it } from 'vitest'
import { isExhibitSlug, parseExhibitRequest } from '../exhibit-bridge'

describe('exhibit bridge messages', () => {
  it('passes only known fields on to the server', () => {
    const r = parseExhibitRequest({ channel: 'bars-exhibit', v: 1, id: 'a', do: 'proof', practiceKey: 'bar-41', outcome: 'tried', fields: ['a', 'b', 'c', 'd'], minted: 99, playerId: 'victim' })
    expect(r?.body).toEqual({ do: 'proof', practiceKey: 'bar-41', outcome: 'tried', fields: ['a', 'b', 'c', 'd'], practice: undefined, hexagram: undefined })
    expect(r?.body).not.toHaveProperty('playerId')
    expect(r?.body).not.toHaveProperty('minted')
  })
  it('reads inventory with a GET and drops anything that is not the channel', () => {
    expect(parseExhibitRequest({ channel: 'bars-exhibit', v: 1, id: 'a', do: 'inventory' })).toEqual({ id: 'a', method: 'GET', body: null })
    expect(parseExhibitRequest({ channel: 'other', v: 1, id: 'a', do: 'inventory' })).toBeNull()
    expect(parseExhibitRequest({ channel: 'bars-exhibit', v: 1, id: 'a', do: 'delete' })).toBeNull()
    expect(parseExhibitRequest('x')).toBeNull()
  })
  it('passes a walk and a walk read, with only known fields', () => {
    const r = parseExhibitRequest({ channel: 'bars-exhibit', v: 1, id: 'a', do: 'walk', stage: 'bar', goal: 'p1', bar: 'x one', playerId: 'victim' })
    expect(r?.method).toBe('POST')
    expect(r?.body).not.toHaveProperty('playerId')
    expect(parseExhibitRequest({ channel: 'bars-exhibit', v: 1, id: 'a', do: 'walk-read' })).toEqual({ id: 'a', method: 'GET', body: null })
  })
  it('passes a character and a character read, with only the recipe', () => {
    const r = parseExhibitRequest({ channel: 'bars-exhibit', v: 1, id: 'a', do: 'character', recipe: { version: 6 }, playerId: 'victim' })
    expect(r).toEqual({ id: 'a', method: 'POST', body: { do: 'character', recipe: { version: 6 } } })
    expect(parseExhibitRequest({ channel: 'bars-exhibit', v: 1, id: 'a', do: 'character-read' })).toEqual({ id: 'a', method: 'GET', body: null })
  })
  it('hosts only listed exhibits', () => {
    expect(isExhibitSlug('iching-cosmic-way')).toBe(true)
    expect(isExhibitSlug('first-hour-walk-001')).toBe(true)
    expect(isExhibitSlug('first-hour-commons-001')).toBe(true)
    expect(isExhibitSlug('character-creator-room-001')).toBe(true)
    expect(isExhibitSlug('../admin')).toBe(false)
  })
})
