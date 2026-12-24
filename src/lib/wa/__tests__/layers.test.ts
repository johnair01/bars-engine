import { describe, expect, it } from 'vitest'
import path from 'node:path'
import sharp from 'sharp'
import {
  composeWokaLayers,
  defaultLayerSelection,
  layerIdsForSelection,
  layerTexturesForIds,
  loadWokaLayerCatalog,
  WOKA_LAYER_ORDER,
} from '../layers'
import {
  avatarConfigForLayers,
  avatarConfigForTexture,
  loadWokaCatalog,
  resolveWokaLayersForPlayer,
  wokaListFromCatalog,
  STARTER_LOOKS,
  resolveRequestedCharacter,
  resolvePlayerLook,
} from '../woka'
import { isSectPart, loadPlayerLayerCatalog } from '../layer-catalog'

const layers = loadWokaLayerCatalog()
const presets = loadWokaCatalog()

describe('woka layer catalog', () => {
  it('ships every part with 96-wide sheets', async () => {
    expect(layers.order).toEqual([...WOKA_LAYER_ORDER])
    expect(layers.parts.clothes.length).toBeGreaterThanOrEqual(40)
    for (const part of WOKA_LAYER_ORDER) {
      expect(layers.parts[part].length).toBeGreaterThan(0)
      for (const texture of layers.parts[part]) {
        const meta = await sharp(`public${texture.path}`).metadata()
        expect(meta.width, texture.id).toBe(96)
        // stock sheets are 96x128 (fh=32); sorceress and sect part art is 96x256 (fh=64)
        expect([128, 256], texture.id).toContain(meta.height)
      }
    }
  })

  it('offers only the Heaven sect parts in the steps, so every mix lines up', () => {
    const list = wokaListFromCatalog(presets, 'https://bars.test', layers)
    // Wendell, 2026-11-28: the sect appearance "follows the woka steps", and "we can totally lose the sorceress Argyran".
    expect(Object.keys(list)).toEqual(['woka', 'body', 'hair', 'clothes', 'hat', 'accessory'])
    for (const part of ['body', 'hair', 'clothes', 'hat', 'accessory'] as const) {
      expect(list[part]!.collections.map((collection) => collection.name)).toEqual([`Heaven sect · ${part}`])
      for (const texture of list[part]!.collections[0].textures) {
        expect(texture.url, texture.id).toContain('/wa/woka/sect-parts/')
      }
    }
    expect(list.body.required).toBe(true)
  })

  it('offers the two sect starter looks instead of the 40 preset sheets', () => {
    const list = wokaListFromCatalog(presets, 'https://bars.test', layers, 64)
    const textures = list.woka.collections[0].textures
    expect(textures.map((texture) => texture.id)).toEqual(['wa:look:sect-disciple-female', 'wa:look:sect-disciple-male'])
    expect(textures[1].url).toBe(
      'https://bars.test/api/woka/compose?body=wa%3Abody%3Asect-male-skin3&hair=wa%3Ahair%3Asect-topknot-black' +
        '&clothes=wa%3Aclothes%3Asect-robe-argyra&fh=64',
    )
    for (const look of STARTER_LOOKS) expect(layerTexturesForIds(layers, [...look.layerIds]), look.id).not.toBeNull()
  })

  it('reads a guest pick of a starter look back as its parts', () => {
    const r = resolveRequestedCharacter(presets, layers, ['wa:look:sect-disciple-female'])
    expect(r.valid).toBe(true)
    expect(r.textures.map((t) => t.id)).toEqual([...STARTER_LOOKS[0].layerIds])
  })

  it('opens the retired Argyran sorceress as the sect parts that replaced it', () => {
    const guest = resolveRequestedCharacter(presets, layers, ['wa:look:argyran-sorceress'])
    expect(guest.valid).toBe(true)
    expect(guest.textures.map((t) => t.id)).toEqual([...STARTER_LOOKS[1].layerIds])

    const saved = JSON.stringify({
      waLayers: ['wa:body:masculine-tan', 'wa:hair:topknot-auburn', 'wa:clothes:argyra:ceremonial', 'wa:accessory:bold-heart-sorceress'],
    })
    expect(resolveWokaLayersForPlayer(layers, saved)?.map((texture) => texture.id)).toEqual([
      'wa:body:sect-male-skin3',
      'wa:hair:sect-topknot-rust',
      'wa:clothes:sect-robe-argyra',
    ])
    expect(WOKA_LAYER_ORDER.some((part) => layers.parts[part].some((t) => t.path.includes('/woka/sorceress/')))).toBe(false)
  })

  it('seeds clothes, hat, and sash from nation x archetype', () => {
    const selection = defaultLayerSelection(layers, 'lamenth', 'truth-seer')
    expect(selection.body?.id).toBe('wa:body:warm')
    expect(selection.clothes?.id).toBe('wa:clothes:lamenth:truth-seer')
    expect(selection.hat?.id).toBe('wa:hat:lamenth')
    expect(selection.accessory?.id).toBe('wa:accessory:truth-seer')
  })

  it('orders a selection and rejects duplicate parts or a missing body', () => {
    const ids = [
      'wa:accessory:bold-heart',
      'wa:body:warm',
      'wa:clothes:argyra:bold-heart',
    ]
    expect(layerTexturesForIds(layers, ids)?.map((texture) => texture.part)).toEqual([
      'body',
      'clothes',
      'accessory',
    ])
    expect(layerTexturesForIds(layers, ['wa:body:warm', 'wa:body:light'])).toBeNull()
    expect(layerTexturesForIds(layers, ['wa:clothes:argyra:bold-heart'])).toBeNull()
  })

  it('flattens a selection to a 96x128 PNG', async () => {
    const selection = defaultLayerSelection(layers, 'argyra', 'bold-heart')
    const png = await composeWokaLayers(layers, layerIdsForSelection(selection))
    expect(png).not.toBeNull()
    const meta = await sharp(png!).metadata()
    expect(meta.width).toBe(96)
    expect(meta.height).toBe(128)
    expect(meta.format).toBe('png')
  })
})

describe('layer persistence', () => {
  it('writes waLayers and derives identity from the clothes layer', () => {
    const ids = [
      'wa:body:deep',
      'wa:eyes:amber',
      'wa:hair:auburn',
      'wa:clothes:virelune:still-point',
      'wa:hat:none',
      'wa:accessory:still-point',
    ]
    const config = avatarConfigForLayers(
      layers,
      ids,
      JSON.stringify({ nationKey: 'argyra', archetypeKey: 'bold-heart', domainKey: 'leadership' }),
    )
    expect(config).toBeTruthy()
    const parsed = JSON.parse(config!)
    expect(parsed.waLayers).toEqual(ids)
    expect(parsed.nationKey).toBe('argyra')
    expect(parsed.archetypeKey).toBe('bold-heart')
    expect(parsed.domainKey).toBe('leadership')
    expect(parsed.waWokaId).toBeUndefined()
    expect(resolveWokaLayersForPlayer(layers, config)?.map((texture) => texture.id)).toEqual(ids)
  })

  it('composes sect clothes with the variant cut for the body presentation', async () => {
    const femaleIds = ['wa:body:sect-female-skin3', 'wa:clothes:sect-robe-argyra']
    const maleIds = ['wa:body:sect-male-skin3', 'wa:clothes:sect-robe-argyra']
    const female = layerTexturesForIds(layers, femaleIds)
    const male = layerTexturesForIds(layers, maleIds)
    expect(female).toBeTruthy()
    expect(male).toBeTruthy()
    // The ids stay the shared sheet's — the variant resolves on the path only.
    expect(female!.find((t) => t.part === 'clothes')!.id).toBe('wa:clothes:sect-robe-argyra')
    expect(male!.find((t) => t.part === 'clothes')!.id).toBe('wa:clothes:sect-robe-argyra')
    expect(female!.find((t) => t.part === 'clothes')!.path).toBe('/wa/woka/sect-parts/clothes/robe-argyra-f.png')
    expect(male!.find((t) => t.part === 'clothes')!.path).toBe('/wa/woka/sect-parts/clothes/robe-argyra-m.png')
    // Variant files exist and keep the sheet contract.
    for (const p of ['/wa/woka/sect-parts/clothes/robe-argyra-f.png', '/wa/woka/sect-parts/clothes/robe-argyra-m.png']) {
      const meta = await sharp(path.join(process.cwd(), 'public', p.replace(/^\//, ''))).metadata()
      expect(meta.width, p).toBe(96)
      expect(meta.height, p).toBe(256)
    }
    // A body without a presentation keeps the shared sheet.
    const plain = layerTexturesForIds(layers, ['wa:body:deep', 'wa:clothes:virelune:still-point'])
    expect(plain!.find((t) => t.part === 'clothes')!.path).toBe('/wa/woka/layers/clothes/virelune-still-point.png')
  })

  it('saves a look for a player with no nation or archetype, without inventing a sheet', () => {
    const ids = ['wa:body:sect-male-skin3', 'wa:clothes:sect-robe-argyra']
    const config = avatarConfigForLayers(layers, ids, null)
    expect(config).toBeTruthy()
    const parsed = JSON.parse(config!)
    expect(parsed.waLayers).toEqual(ids)
    expect(parsed.nationKey).toBeUndefined()
    expect(parsed.archetypeKey).toBeUndefined()
    expect(resolveWokaLayersForPlayer(layers, config)?.map((texture) => texture.id)).toEqual(ids)
  })

  it('a preset clears waLayers and keeps the default identity clean', () => {
    const config = avatarConfigForTexture(
      presets,
      'wa:argyra:bold-heart',
      JSON.stringify({ nationKey: 'argyra', archetypeKey: 'bold-heart', waLayers: ['wa:body:warm'] }),
    )
    expect(config).toBeTruthy()
    const parsed = JSON.parse(config!)
    expect(parsed.waWokaId).toBeUndefined()
    expect(parsed.waLayers).toBeUndefined()
    expect(parsed.nationKey).toBe('argyra')
    expect(parsed.archetypeKey).toBe('bold-heart')
  })
})


describe('no player is drawn as the old monk', () => {
  const player = loadPlayerLayerCatalog()

  it('lists only sect parts for a player to pick', () => {
    for (const part of WOKA_LAYER_ORDER) {
      expect(player.parts[part].every(isSectPart), part).toBe(true)
    }
    expect(player.parts.body.length).toBe(12)
  })

  it('opens an old monk look, or a nation x archetype sheet, as a sect disciple in the nation robe', () => {
    const oldLayers = JSON.stringify({ nationKey: 'lamenth', archetypeKey: 'still-point', waLayers: ['wa:body:warm', 'wa:clothes:lamenth:still-point'] })
    const presetOnly = JSON.stringify({ nationKey: 'lamenth', archetypeKey: 'still-point', genderKey: 'female' })
    for (const config of [oldLayers, presetOnly]) {
      const look = resolvePlayerLook(layers, config)!
      expect(look.every(isSectPart), config).toBe(true)
      expect(look.map((t) => t.id)).toContain('wa:clothes:sect-robe-lamenth')
    }
    expect(resolvePlayerLook(layers, presetOnly)![0].id).toBe('wa:body:sect-female-skin3')
    expect(resolvePlayerLook(layers, oldLayers)![0].id).toBe('wa:body:sect-male-skin3')
  })

  it('keeps a saved sect look and sends a player with nothing saved to the picker', () => {
    const saved = ['wa:body:sect-male-skin4', 'wa:hair:sect-crop-black', 'wa:clothes:sect-robe-pyrakanth']
    expect(resolvePlayerLook(layers, JSON.stringify({ waLayers: saved }))!.map((t) => t.id)).toEqual(saved)
    expect(resolvePlayerLook(layers, null)).toBeNull()
    expect(resolvePlayerLook(layers, '{}')).toBeNull()
  })

  it('opens a guest\'s old monk parts or preset id as the male starter', () => {
    for (const ids of [['wa:body:warm', 'wa:clothes:argyra:bold-heart'], ['wa:argyra:bold-heart']]) {
      const r = resolveRequestedCharacter(presets, layers, ids)
      expect(r.valid, ids.join()).toBe(true)
      expect(r.textures.map((t) => t.id)).toEqual([...STARTER_LOOKS[1].layerIds])
    }
  })
})
