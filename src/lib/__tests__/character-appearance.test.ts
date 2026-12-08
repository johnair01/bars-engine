import { describe, expect, it } from 'vitest'
import { appearanceBody, characterBodies, createAppearance, parseAppearance } from '../character-appearance'

describe('shared 3D appearance recipe', () => {
  it('round trips the exact shape consumed by the creator across the eight Patreon bodies', () => {
    expect(characterBodies).toHaveLength(8)
    for (const body of characterBodies) {
      const recipe = createAppearance(body, 'Jun & Sol')
      recipe.controls.height = -37
      recipe.controls.shoulders = 100
      recipe.controls.depth = 12
      const result = parseAppearance(JSON.parse(JSON.stringify(recipe)))
      expect(result).toEqual(recipe)
      expect(appearanceBody(result!)).toBe(body)
    }
  })

  it('rejects unknown revisions, arbitrary URLs and invalid sliders', () => {
    const recipe = createAppearance(characterBodies[0])
    expect(parseAppearance({ ...recipe, version: 9, compiler: 'other' })).toBeNull()
    expect(parseAppearance({ ...recipe, source: { ...recipe.source, sha256: '0'.repeat(64) } })).toBeNull()
    expect(parseAppearance({ ...recipe, source: { ...recipe.source, file: 'https://example.com/body.glb' } })).toBeNull()
    for (const width of [101, -101, NaN, 0.5, '10']) {
      expect(parseAppearance({ ...recipe, controls: { ...recipe.controls, width } })).toBeNull()
    }
    expect(parseAppearance({ ...recipe, controls: { ...recipe.controls, bonus: 1 } })).toBeNull()
  })
})
