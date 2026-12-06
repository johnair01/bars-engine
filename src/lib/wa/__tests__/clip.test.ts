import { describe, it, expect } from 'vitest'
import { clip } from '../clip'

describe('clip', () => {
  it('returns short text whole', () => expect(clip('from my public', 40)).toBe('from my public'))
  it('cuts at a word boundary with an ellipsis', () => {
    expect(clip('I keep putting off the post about my publishing plan', 28)).toBe('I keep putting off the post…')
  })
  it('never ends mid-word when a boundary exists', () => {
    const out = clip('from my publishing plan and more', 14)
    expect(out).toBe('from my…')
  })
  it('hard-cuts one very long word', () => expect(clip('x'.repeat(50), 10)).toBe('x'.repeat(10) + '…'))
})
