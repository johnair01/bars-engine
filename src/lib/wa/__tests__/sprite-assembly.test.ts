/**
 * Vesper, the acceptance case of .specify/specs/wa-sprite-character-link: a male sect body, black topknot hair,
 * the Argyran travel cloak and a bound book, composed from the parts the catalog already holds.
 */
import { readFile } from 'node:fs/promises'
import { describe, expect, it } from 'vitest'
import {
  SPRITE_SHEET,
  composeSprite,
  listSpriteParts,
  readSpritePart,
  resolveSpriteSelection,
  spriteCatalog,
  spritePartFile,
} from '@/lib/wa/sprite-assembly'

const VESPER = {
  body: 'male-skin3',
  hair: 'topknot-black',
  clothes: 'cloak-argyra',
  accessory: 'book',
}

function catalog() {
  const loaded = spriteCatalog()
  if ('error' in loaded) throw new Error(loaded.error)
  return loaded.catalog
}

describe('sprite assembly', () => {
  it('lists the Heaven sect parts a player can pick', () => {
    const listed = listSpriteParts({ limit: 500 })
    if ('error' in listed) throw new Error(listed.error)
    expect(listed.parts.length).toBeGreaterThan(0)
    expect(listed.parts.every((part) => part.retained)).toBe(true)
    expect(listed.parts.every((part) => part.path.includes('/woka/sect-parts/'))).toBe(true)
    expect(listed.sheet).toEqual({
      width: 96,
      frames: 3,
      facings: 4,
      frameWidth: 32,
      frameHeight: 64,
    })
    expect(listed.counts.body).toBe(12)
  })

  it('names Vesper\'s parts in plain words, by path and by id', () => {
    const resolved = resolveSpriteSelection(catalog(), VESPER)
    if ('error' in resolved) throw new Error(resolved.error)
    expect(resolved.parts.map((part) => part.id)).toEqual([
      'wa:body:sect-male-skin3',
      'wa:hair:sect-topknot-black',
      'wa:clothes:sect-cloak-argyra',
      'wa:accessory:sect-book',
    ])
    expect(resolved.parts.every((part) => part.retained)).toBe(true)
  })

  it('swaps a retired id for the part that replaced it', () => {
    const resolved = resolveSpriteSelection(catalog(), {
      body: 'wa:body:sect-male-skin3',
      hair: 'wa:hair:topknot-black',
    })
    if ('error' in resolved) throw new Error(resolved.error)
    const hair = resolved.parts.find((part) => part.layer === 'hair')
    expect(hair?.id).toBe('wa:hair:sect-topknot-black')
    expect(hair?.replaced).toBe('wa:hair:sect-topknot-black')
  })

  it('refuses a mix with no body, and a name that holds more than one part', () => {
    expect(resolveSpriteSelection(catalog(), { hair: 'topknot-black' })).toHaveProperty('error')
    const ambiguous = resolveSpriteSelection(catalog(), { body: 'male-skin3', clothes: 'argyra' })
    expect('error' in ambiguous && ambiguous.error).toContain('names 4 parts')
  })

  it('composes Vesper into a tall 96x256 and a stock 96x128 sheet, twelve frames each', async () => {
    const composed = await composeSprite({ parts: VESPER })
    if ('error' in composed) throw new Error(composed.error)

    expect(composed.ok).toBe(true)
    expect(composed.published).toBe(false)
    expect(composed.sheets.map((sheet) => [sheet.sheet, sheet.width, sheet.height, sheet.frames])).toEqual([
      ['tall', SPRITE_SHEET.width, 256, 12],
      ['stock', SPRITE_SHEET.width, 128, 12],
    ])
    for (const sheet of composed.sheets) {
      expect(sheet.frameBounds).toHaveLength(12)
      expect(sheet.frameBounds.every((frame) => frame.opaque > 0)).toBe(true)
      expect(sheet.sha256).toMatch(/^[0-9a-f]{64}$/)
      expect(sheet.png.subarray(1, 4).toString()).toBe('PNG')
    }
    expect(composed.checks.filter((check) => check.level === 'fail').every((check) => check.ok)).toBe(true)
  })

  it('keeps the recipe and every source asset hash', async () => {
    const composed = await composeSprite({ parts: VESPER, sheet: 'tall' })
    if ('error' in composed) throw new Error(composed.error)
    expect(composed.recipe.ids).toEqual([
      'wa:body:sect-male-skin3',
      'wa:hair:sect-topknot-black',
      'wa:clothes:sect-cloak-argyra',
      'wa:accessory:sect-book',
    ])
    for (const part of composed.parts) {
      const bytes = await readFile(spritePartFile({ path: part.path }))
      expect(part.sha256).toMatch(/^[0-9a-f]{64}$/)
      expect(part.bytes).toBe(bytes.length)
    }
  })

  it('composes one selection twice into the same sheet', async () => {
    const once = await composeSprite({ parts: VESPER, sheet: 'tall' })
    const twice = await composeSprite({ parts: VESPER, sheet: 'tall' })
    if ('error' in once || 'error' in twice) throw new Error('the compositor refused Vesper')
    expect(once.sheets[0].sha256).toBe(twice.sheets[0].sha256)
  })

  it('answers one part as its own bytes, and refuses a name that holds nothing', async () => {
    const part = await readSpritePart({ path: '/wa/woka/sect-parts/hair/topknot-black.png' })
    if ('error' in part) throw new Error(part.error)
    expect(part.id).toBe('wa:hair:sect-topknot-black')
    expect(part.png.subarray(1, 4).toString()).toBe('PNG')
    expect(part.retained).toBe(true)

    const wrong = await readSpritePart({ id: 'wa:hair:sect-no-such-part' })
    expect('error' in wrong).toBe(true)
  })

  it('refuses to compose a layer the catalog has no part for', async () => {
    const composed = await composeSprite({ parts: { body: 'male-skin3', eyes: 'no-such-eyes' } })
    expect('error' in composed).toBe(true)
  })
})
