import { describe, expect, it } from 'vitest'
import { loadWokaLayerCatalog } from '../layer-catalog'
import { loadWokaCatalog, resolveRequestedCharacter } from '../woka'

describe('guest starter look', () => {
  it('resolves to a valid character, so a guest skips the picker', () => {
    const result = resolveRequestedCharacter(loadWokaCatalog(), loadWokaLayerCatalog(), ['wa:look:sect-disciple-male'])
    expect(result.valid).toBe(true)
    expect(result.textures.length).toBeGreaterThan(0)
  })
})
