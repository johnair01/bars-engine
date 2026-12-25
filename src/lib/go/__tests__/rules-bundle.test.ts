import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { describe, expect, it } from 'vitest'
// @ts-expect-error a plain build script
import { bundle, OUT } from '../../../../scripts/build-go-rules.mjs'
import { play, newGame } from '../game'

describe('public/go/rules.js', () => {
  it('is what the source builds to; run npm run go:rules when this fails', async () => {
    expect(readFileSync(OUT, 'utf8')).toBe(await bundle())
  })
  it('answers a turn as the source does', async () => {
    const built = await import(/* @vite-ignore */ pathToFileURL(OUT).href)
    for (const turn of [{ move: 'place', color: 'black', turn: 1, at: 'E5' }, { move: 'place', color: 'white', turn: 1, at: 'E5' }, { move: 'place', color: 'black', turn: 1, at: 'I5' }]) {
      const a = play(newGame('g'), turn), b = built.play(built.newGame('g'), turn)
      expect(b.ok).toBe(a.ok)
      if (!a.ok) expect(b.why).toBe(a.why)
    }
  })
})
