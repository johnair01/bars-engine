import { describe, expect, it } from 'vitest'
import { resolveMapForPlayUri } from '../map'

describe('wa map resolution', () => {
  it('translates the dojo room URL to the map-storage WAM', () => {
    const details = resolveMapForPlayUri(
      'https://world.masteringallyship.com/_/global/world.masteringallyship.com/~/calrunian-dojo/calrunian-dojo.wam',
      false,
    )
    expect(details.wamUrl).toBe(
      'https://world.masteringallyship.com/map-storage/calrunian-dojo/calrunian-dojo.wam',
    )
    expect(details.mapUrl).toBeUndefined()
    expect(details.roomName).toBe('calrunian dojo')
  })

  it('translates a .tmj room URL to a map URL', () => {
    const details = resolveMapForPlayUri(
      'https://world.masteringallyship.com/_/global/world.masteringallyship.com/~/heaven-sect/heaven-sect-court.tmj',
      true,
    )
    expect(details.mapUrl).toBe(
      'https://world.masteringallyship.com/map-storage/heaven-sect/heaven-sect-court.tmj',
    )
    expect(details.editable).toBe(true)
  })

  it('falls back to the court WAM', () => {
    const details = resolveMapForPlayUri('https://world.masteringallyship.com/', false)
    expect(details.wamUrl).toContain('/heaven-sect/heaven-sect-court.wam')
  })
})

describe('guest walk-in switches', () => {
  const dojo =
    'https://world.masteringallyship.com/_/global/world.masteringallyship.com/~/calrunian-dojo/calrunian-dojo.wam'

  it('sends a guest a fixed name, no camera page and no tour', () => {
    const details = resolveMapForPlayUri(dojo, false, true)
    expect(details.provideDefaultWokaName).toBe('fix-plus-random-numbers')
    expect(details.defaultWokaName).toBe('Guest')
    expect(details.skipCameraPage).toBe(true)
    expect(details.metadata).toEqual({ enableTutorial: false })
  })

  it('sends a signed-in player none of them', () => {
    const details = resolveMapForPlayUri(dojo, false)
    expect(details.provideDefaultWokaName).toBeUndefined()
    expect(details.skipCameraPage).toBeUndefined()
    expect(details.metadata).toBeUndefined()
  })
})
