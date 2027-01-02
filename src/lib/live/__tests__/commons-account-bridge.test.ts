import { describe, expect, it } from 'vitest'
import { allowedCommonsRequest, commonsReport, commonsScene, sceneCharacter } from '@/lib/live/commons-account-bridge'

describe('Commons account bridge', () => {
  it('relays only the creation and Seed Keeper operations', () => {
    expect(allowedCommonsRequest('POST', '/api/creations/quest-seed')).toBe(true)
    expect(allowedCommonsRequest('GET', '/api/creations')).toBe(true)
    expect(allowedCommonsRequest('GET', '/api/creations/owned-bars')).toBe(true)
    expect(allowedCommonsRequest('POST', '/api/creations/owned-bars')).toBe(false)
    expect(allowedCommonsRequest('GET', '/api/creations/owned-bars?playerId=other')).toBe(false)
    expect(allowedCommonsRequest('GET', '/api/creations/insight-grants')).toBe(true)
    expect(allowedCommonsRequest('POST', '/api/creations/insight-grants', { scope: 'satchel-read', action: 'accept', id: 'grant-1', includePrivatePhotos: false })).toBe(true)
    expect(allowedCommonsRequest('POST', '/api/creations/insight-grants', { scope: 'satchel-read', action: 'grant', id: 'grant-1', includePrivatePhotos: false })).toBe(false)
    expect(allowedCommonsRequest('POST', '/api/creations/insight-grants', { scope: 'satchel-read', action: 'accept', id: 'grant-1', includePrivatePhotos: false, creatorId: 'other' })).toBe(false)
    expect(allowedCommonsRequest('DELETE', '/api/creations/insight-grants')).toBe(false)
    expect(allowedCommonsRequest('GET', '/api/assets/private-photo?id=photo-'+'a'.repeat(64))).toBe(true)
    expect(allowedCommonsRequest('GET', '/api/assets/private-photo?id=photo-'+'a'.repeat(64)+'&foreign=1')).toBe(false)
    expect(allowedCommonsRequest('POST', '/api/creations/quest-seed/play')).toBe(true)
    expect(allowedCommonsRequest('GET', '/api/creations/quest-seed/play?seedId=commons-seed-'+'a'.repeat(32))).toBe(true)
    expect(allowedCommonsRequest('GET', '/api/creations/quest-seed/play?seedId=commons-seed-'+'a'.repeat(32)+'&steal=id')).toBe(false)
    expect(allowedCommonsRequest('POST', '/api/creations/quest-seed/play?seedId=commons-seed-'+'a'.repeat(32))).toBe(false)
    expect(allowedCommonsRequest('GET', '/api/creations/quest-seed/play')).toBe(false)
    expect(allowedCommonsRequest('PATCH', '/api/creations/creation-'+'a'.repeat(32))).toBe(true)
    expect(allowedCommonsRequest('GET', '/api/creations/creation-'+'a'.repeat(32))).toBe(true)
    expect(allowedCommonsRequest('GET', '/api/creations/creation-'+'a'.repeat(32)+'/more')).toBe(false)
    expect(allowedCommonsRequest('DELETE', '/api/creations/creation-'+'a'.repeat(32))).toBe(false)
    expect(allowedCommonsRequest('DELETE', '/api/creations')).toBe(false)
    expect(allowedCommonsRequest('POST', '/api/mcp')).toBe(false)
    expect(allowedCommonsRequest('PATCH', '/api/creations/../../admin')).toBe(false)
    expect(allowedCommonsRequest('GET', 'https://example.com')).toBe(false)
  })
})

it('keeps repair notes explicit and restricts reads to the four modeled targets', () => {
  const at = new Date().toISOString()
  const body = { target: 'mcp-desk', note: '  Recheck the axe ', at, lanes: ['claude'], by: 'owner', screenshot: {} }
  expect(commonsReport(body, 'https://game.test')).toEqual({ surface: 'commons-mcp-desk',
    pageTitle: 'Commons · mcp-desk', at, note: 'Recheck the axe', pageUrl: 'https://game.test/board/creations/commons' })
  expect(commonsReport({ ...body, target: 'not-a-target' }, '')).toBeNull()
  expect(commonsReport({ ...body, note: '  ' }, '')).toBeNull()
  expect(allowedCommonsRequest('GET', '/api/feedback/commons?target=mcp-desk')).toBe(true)
  expect(allowedCommonsRequest('GET', '/api/feedback/commons?target=mcp-desk&player=other')).toBe(false)
  expect(allowedCommonsRequest('POST', '/api/feedback/note')).toBe(false)
})

it('opens the everyday Commons unless the workbench trial is asked for', () => {
  const at = '/live/commons-shared-foundation-001/candidate/'
  expect(commonsScene()).toBe(at + 'first-adventure-owned-bars-boot-portal.html?native=1')
  expect(commonsScene({ playtest: true })).toBe(at + 'first-adventure-owned-bars-boot-portal.html?native=1&playtest=1')
  expect(commonsScene({ workbench: true })).toBe(at + 'workbench-commons.html?native=1')
})

it('dresses the player in the character they carry in, else the one they saved', () => {
  const at = '/live/commons-shared-foundation-001/candidate/first-adventure-owned-bars-boot-portal.html?native=1'
  const saved = { body: { door: 'a2-curvy' }, skin: '4', identity: { name: 'Ada' } }
  const carried = { char: 'a2-slender', mesh: '/live/a2-walking-bodies-001/a2-slender.glb', phys: 'hips.20~legs.-10', shoe: 'a2__boots', skin: '7', name: 'Mira', other: 'x' }
  expect(commonsScene({ character: sceneCharacter(carried, saved) })).toBe(at + '&char=a2-slender&mesh=%2Flive%2Fa2-walking-bodies-001%2Fa2-slender.glb&phys=hips.20%7Elegs.-10&shoe=a2__boots&skin=7&name=Mira')
  expect(sceneCharacter({}, saved).toString()).toBe('char=a2-curvy&name=Ada&skin=4')
  expect(sceneCharacter({}, { ...saved, skin: 'made' }).toString()).toBe('char=a2-curvy&name=Ada')
  expect(sceneCharacter({}, null).toString()).toBe('')
  // Only /live/ bodies and the creator's tones pass.
  expect(sceneCharacter({ char: 'a2-slender', mesh: 'https://elsewhere.example/x.glb', skin: '11' }, null).toString()).toBe('char=a2-slender')
  expect(sceneCharacter({ char: 'a2-slender', mesh: '/live/../x.glb' }, null).toString()).toBe('char=a2-slender')
  // Playtest and workbench keep their plain scene.
  expect(commonsScene({ playtest: true, character: sceneCharacter(carried, null) })).toBe(at + '&playtest=1')
})
