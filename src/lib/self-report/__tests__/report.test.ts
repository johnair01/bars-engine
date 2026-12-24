import { describe, expect, it } from 'vitest'
import { cleanReport, mintable, parentNode, shadowView } from '../report'

describe('self-report', () => {
  it('types the parent; a look is a board row', () => {
    expect(parentNode('bar:abc')).toBe('bar:abc')
    expect(parentNode('quest:q-1')).toBe('quest:q-1')
    expect(parentNode('look:fnl-look-2')).toBe('row:fnl-look-2')
    expect(parentNode('nope:1')).toBeNull()
    expect(parentNode('bar:')).toBeNull()
    expect(parentNode(5)).toBeNull()
  })
  it('needs a sentence, one of the five moves and a parent; ignores a date from the player', () => {
    const ok = cleanReport({ sentence: '  I   asked for help ', move: 'Open Up', parent: 'bar:x', createdAt: '2020-01-01' })
    expect(ok).toEqual({ sentence: 'I asked for help', move: 'Open Up', parent: 'bar:x' })
    expect(cleanReport({ sentence: 'x', move: 'Sleep', parent: 'bar:x' })).toBeNull()
    expect(cleanReport({ sentence: '', move: 'Wake Up', parent: 'bar:x' })).toBeNull()
    expect(cleanReport({ sentence: 'x', move: 'Wake Up' })).toBeNull()
  })
  it('caps the sentence', () => {
    expect(cleanReport({ sentence: 'a'.repeat(900), move: 'Show Up', parent: 'quest:q' })!.sentence).toHaveLength(280)
  })
  it('mints nothing without a second signal', () => {
    expect(mintable({ signalKind: null, signalRef: null })).toBe(false)
    expect(mintable({ signalKind: 'answer', signalRef: ' ' })).toBe(false)
    expect(mintable({ signalKind: 'whim', signalRef: 'x' })).toBe(false)
    expect(mintable({ signalKind: 'facilitator', signalRef: 'note-1' })).toBe(true)
  })
  it('keeps the sentence private until shared', () => {
    const r = { id: 'a', createdAt: new Date('2026-12-12T00:00:00Z'), move: 'Grow Up', parent: 'bar:x', sentence: 'secret', shared: false }
    expect(shadowView(r)).not.toHaveProperty('sentence')
    expect(shadowView({ ...r, shared: true })).toHaveProperty('sentence', 'secret')
  })
})
