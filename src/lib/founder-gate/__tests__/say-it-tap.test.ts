import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

describe('the "I did the act" tap', () => {
  const src = readFileSync('src/app/ally/gate/SeedPacket.tsx', 'utf8')
  it('posts the seed and the line to /api/founder/say-it', () => {
    expect(src).toContain("fetch('/api/founder/say-it'")
    expect(src).toContain('JSON.stringify({ seed, line })')
  })
  it('shows only on the flipped back of a real seed', () => {
    expect(src).toContain('{flip && <SayItTap seed={s.domain} />}')
  })
})
