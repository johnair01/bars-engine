import { existsSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { WOKA_LAYER_ORDER, isSectPart, loadWokaLayerCatalog, type WokaLayerPart } from '../layer-catalog'
import {
  avatarConfigForLayers,
  avatarConfigForTexture,
  findTexture,
  isPlayableLook,
  isSectLook,
  loadWokaCatalog,
  requestedTextureIds,
  resolveRequestedWoka,
  resolveWokaForPlayer,
  textureId,
  wokaDetail,
  wokaListFromCatalog,
  type WokaCatalog,
} from '../woka'

const catalog: WokaCatalog = {
  version: 1,
  collection: 'Calrunia',
  textures: [
    {
      id: textureId('argyra', 'bold-heart'),
      name: 'Argyra · Bold Heart',
      path: '/wa/woka/sheets/argyra/bold-heart.png',
      nationKey: 'argyra',
      archetypeKey: 'bold-heart',
      genderKey: 'default',
    },
    {
      id: textureId('lamenth', 'still-point'),
      name: 'Lamenth · Still Point',
      path: '/wa/woka/sheets/lamenth/still-point.png',
      nationKey: 'lamenth',
      archetypeKey: 'still-point',
      genderKey: 'default',
    },
  ],
}

describe('wa woka catalog', () => {
  it('builds the shape WorkAdventure validates', () => {
    const list = wokaListFromCatalog(catalog, 'https://bars.test')
    expect(list.woka.required).toBe(true)
    expect(list.woka.collections[0].name).toBe('Calrunia')
    expect(list.woka.collections[0].textures[0].url).toBe(
      'https://bars.test/wa/woka/sheets/argyra/bold-heart.png',
    )
  })

  it('resolves the stored avatar config to the same texture', () => {
    const look = resolveWokaForPlayer(catalog, JSON.stringify({ nationKey: 'lamenth', archetypeKey: 'still-point' }))
    expect(look?.id).toBe(textureId('lamenth', 'still-point'))
    expect(wokaDetail(look!, 'https://bars.test').url).toBe(
      'https://bars.test/wa/woka/sheets/lamenth/still-point.png',
    )
  })

  it('returns null for a player who has not chosen', () => {
    expect(resolveWokaForPlayer(catalog, null)).toBeNull()
    expect(resolveWokaForPlayer(catalog, '{"nationKey":"meridia","archetypeKey":"truth-seer"}')).toBeNull()
  })

  it('turns a WorkAdventure texture id back into bars-engine avatar config', () => {
    const saved = avatarConfigForTexture(
      catalog,
      textureId('argyra', 'bold-heart'),
      JSON.stringify({ nationKey: 'lamenth', archetypeKey: 'still-point', domainKey: 'leadership', genderKey: 'neutral' }),
    )
    expect(saved).toBeTruthy()
    expect(JSON.parse(saved!)).toEqual({
      nationKey: 'argyra',
      archetypeKey: 'bold-heart',
      variant: 'default',
      genderKey: 'default',
      domainKey: 'leadership',
    })
  })

  it('refuses an unknown texture instead of writing it', () => {
    expect(avatarConfigForTexture(catalog, 'wa:nobody:nothing')).toBeNull()
  })

  it('echoes only catalog textures an anonymous client already chose', () => {
    const looks = resolveRequestedWoka(catalog, [
      textureId('lamenth', 'still-point'),
      'wa:nobody:nothing',
      textureId('lamenth', 'still-point'),
    ])
    expect(looks.map((texture) => texture.id)).toEqual([textureId('lamenth', 'still-point')])
  })

  it('reads both query shapes WorkAdventure and proxies send', () => {
    const bracket = new URLSearchParams({ 'characterTextureIds[]': textureId('argyra', 'bold-heart') })
    const repeated = new URLSearchParams([
      ['characterTextureIds', textureId('argyra', 'bold-heart')],
      ['characterTextureIds', textureId('lamenth', 'still-point')],
    ])
    expect(requestedTextureIds(bracket)).toEqual([textureId('argyra', 'bold-heart')])
    expect(requestedTextureIds(repeated)).toEqual([
      textureId('argyra', 'bold-heart'),
      textureId('lamenth', 'still-point'),
    ])
  })

  it('splits comma-separated ids and drops blanks', () => {
    const params = new URLSearchParams({
      characterTextureIds: `${textureId('argyra', 'bold-heart')}, , ${textureId('argyra', 'bold-heart')}`,
    })
    expect(requestedTextureIds(params)).toEqual([textureId('argyra', 'bold-heart')])
  })
})

const sectCatalog: WokaCatalog = {
  ...catalog,
  textures: [
    ...catalog.textures,
    {
      id: 'wa:sect:shaman',
      name: 'Shaman Elder',
      path: '/wa/woka/sheets/sect/shaman.png',
      nationKey: 'sect',
      archetypeKey: 'shaman',
      kind: 'npc-elder',
    },
    {
      id: 'wa:sect:d01',
      name: 'Rakivan Pyrelith',
      path: '/wa/woka/sheets/sect/d01.png',
      nationKey: 'pyrakanth',
      archetypeKey: 'disciple',
      kind: 'npc-disciple',
    },
    {
      id: 'wa:sect:guest-argyra-bold-heart',
      name: 'Guest · Argyra Bold Heart',
      path: '/wa/woka/sheets/sect/guest-argyra-bold-heart.png',
      nationKey: 'argyra',
      archetypeKey: 'bold-heart',
      kind: 'player-sample',
    },
  ],
}

describe('wa heaven sect looks', () => {
  it('keeps every whole sect look out of the picker, the Elders included', () => {
    const list = wokaListFromCatalog(sectCatalog, 'https://bars.test')
    expect(list.woka.collections.map((collection) => collection.name)).toEqual(['Calrunia'])
    expect(list.woka.collections.flatMap((collection) => collection.textures).some(isSectLook)).toBe(false)
  })

  it('lets no player pick, save or be echoed a whole sect look, guests included', () => {
    for (const id of ['wa:sect:shaman', 'wa:sect:d01', 'wa:sect:guest-argyra-bold-heart']) {
      expect(isPlayableLook(findTexture(sectCatalog, id)!)).toBe(false)
      expect(avatarConfigForTexture(sectCatalog, id, null)).toBeNull()
      expect(resolveRequestedWoka(sectCatalog, [id])).toEqual([])
      expect(resolveWokaForPlayer(sectCatalog, JSON.stringify({ waWokaId: id }))).toBeNull()
    }
  })

  it('reads the shipped sect catalog beside the main one, for NPCs', () => {
    const shipped = loadWokaCatalog()
    const sect = shipped.textures.filter(isSectLook)
    expect(sect).toHaveLength(25)
    expect(sect.every((texture) => texture.path.startsWith('/wa/woka/sheets/sect/'))).toBe(true)
    const mainOnly = loadWokaCatalog(path.join(process.cwd(), 'public', 'wa', 'woka', 'catalog.json'), null)
    expect(mainOnly.textures.some(isSectLook)).toBe(false)
  })
})

describe('wa heaven sect parts in the woka steps', () => {
  const layers = loadWokaLayerCatalog()
  const sectIds = (part: WokaLayerPart) => layers.parts[part].filter(isSectPart).map((texture) => texture.id)

  it('ships body types, hair, clothes, hats and accessories for the sect', () => {
    expect(sectIds('body')).toHaveLength(12)
    expect(sectIds('hair')).toHaveLength(25)
    expect(sectIds('clothes')).toHaveLength(20)
    // four hats, plus long hair and the braid in five colours: their tails hang over the clothes, and WorkAdventure
    // draws the hat step over the clothes but the hair step under them
    expect(sectIds('hat')).toHaveLength(14)
    expect(sectIds('hat')).toContain('wa:hat:sect-braid-rust')
    expect(sectIds('hair').some((id) => /sect-(long|braid)-/.test(id))).toBe(false)
    expect(sectIds('accessory')).toHaveLength(11)
    expect(sectIds('eyes')).toHaveLength(0)
    const all = WOKA_LAYER_ORDER.flatMap((part) => layers.parts[part])
    expect(new Set(all.map((texture) => texture.id)).size).toBe(all.length)
    for (const texture of all.filter(isSectPart)) {
      expect(existsSync(path.join(process.cwd(), 'public', texture.path))).toBe(true)
    }
    const mainOnly = loadWokaLayerCatalog(path.join(process.cwd(), 'public', 'wa', 'woka', 'layers', 'catalog.json'), null)
    expect(WOKA_LAYER_ORDER.some((part) => mainOnly.parts[part].some(isSectPart))).toBe(false)
  })

  it('offers each sect part as its own collection in its step', () => {
    const list = wokaListFromCatalog(catalog, 'https://bars.test', layers, 64)
    for (const part of ['body', 'hair', 'clothes', 'hat', 'accessory'] as const) {
      expect(list[part]?.collections.map((collection) => collection.name)).toEqual([`Heaven sect · ${part}`])
      expect(list[part]?.collections[0].textures.map((texture) => texture.id)).toEqual(sectIds(part))
    }
    expect(list.eyes).toBeUndefined()
    expect(list.body?.required).toBe(true)
    expect(list.body?.collections[0].textures[0].url).toBe(
      'https://bars.test/wa/woka/sect-parts/body/female-skin1.png?fh=64',
    )
  })

  it('saves a sect appearance as layers and leaves the character sheet alone', () => {
    const ids = [
      'wa:body:sect-male-skin4',
      'wa:hair:sect-crop-black',
      'wa:clothes:sect-robe-pyrakanth',
      'wa:hat:sect-straw-hat',
      'wa:accessory:sect-jian',
    ]
    const existing = JSON.stringify({ nationKey: 'lamenth', archetypeKey: 'still-point', waWokaId: 'wa:sect:d01' })
    const saved = JSON.parse(avatarConfigForLayers(layers, ids, existing)!)
    expect(saved).toMatchObject({ nationKey: 'lamenth', archetypeKey: 'still-point', waLayers: ids })
    expect(saved.waWokaId).toBeUndefined()

    const fresh = JSON.parse(avatarConfigForLayers(layers, ids, JSON.stringify({ archetypeKey: 'still-point' }))!)
    expect(fresh.nationKey).toBeUndefined()
    expect(fresh.waLayers).toEqual(ids)
  })
})
