import path from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  avatarConfigForTexture,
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
  it('lists the sect as its own collection and keeps it out of the preset one', () => {
    const list = wokaListFromCatalog(sectCatalog, 'https://bars.test')
    expect(list.woka.collections.map((collection) => collection.name)).toEqual(['Calrunia', 'Heaven sect'])
    expect(list.woka.collections[0].textures.some(isSectLook)).toBe(false)
    expect(list.woka.collections[1].textures.map((texture) => texture.id)).toEqual([
      'wa:sect:d01',
      'wa:sect:guest-argyra-bold-heart',
    ])
  })

  it('points the tall picker at the 64 px sheets', () => {
    const list = wokaListFromCatalog(sectCatalog, 'https://bars.test', undefined, 64)
    expect(list.woka.collections[1].textures[0].url).toBe(
      'https://bars.test/wa/woka/sheets-tall/sect/d01.png?fh=64',
    )
  })

  it('saves a sect look without touching the character sheet', () => {
    const existing = JSON.stringify({
      nationKey: 'lamenth',
      archetypeKey: 'still-point',
      domainKey: 'leadership',
      waLayers: ['wa:body:masculine-tan'],
    })
    const saved = JSON.parse(avatarConfigForTexture(sectCatalog, 'wa:sect:d01', existing)!)
    expect(saved).toEqual({
      nationKey: 'lamenth',
      archetypeKey: 'still-point',
      domainKey: 'leadership',
      waWokaId: 'wa:sect:d01',
    })
    expect(resolveWokaForPlayer(sectCatalog, JSON.stringify(saved))?.id).toBe('wa:sect:d01')
  })

  it('keeps the Elders away from every player, guests included', () => {
    expect(isPlayableLook({ id: 'wa:sect:shaman', kind: 'npc-elder' })).toBe(false)
    const list = wokaListFromCatalog(sectCatalog, 'https://bars.test')
    expect(list.woka.collections.flatMap((collection) => collection.textures).some((t) => t.id === 'wa:sect:shaman')).toBe(
      false,
    )
    expect(avatarConfigForTexture(sectCatalog, 'wa:sect:shaman', null)).toBeNull()
    expect(resolveRequestedWoka(sectCatalog, ['wa:sect:shaman'])).toEqual([])
    expect(resolveWokaForPlayer(sectCatalog, JSON.stringify({ waWokaId: 'wa:sect:shaman' }))).toBeNull()
  })

  it('reads the shipped sect catalog beside the main one', () => {
    const shipped = loadWokaCatalog()
    const sect = shipped.textures.filter(isSectLook)
    expect(sect).toHaveLength(25)
    expect(sect.every((texture) => texture.path.startsWith('/wa/woka/sheets/sect/'))).toBe(true)
    const mainOnly = loadWokaCatalog(path.join(process.cwd(), 'public', 'wa', 'woka', 'catalog.json'), null)
    expect(mainOnly.textures.some(isSectLook)).toBe(false)
  })
})
