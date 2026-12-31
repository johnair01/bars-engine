import { strict as assert } from 'node:assert'
import { test } from 'vitest'
import { commonsAdventureScenePath, isHomesteadPortalEvent, isHomesteadPortalRequest, ownedHomesteadPath } from '../commons-homestead-entrance'

const request = { kind: 'commons-homestead-enter-v1', portal: 'homestead-portal' }
test('navigation request is exact, cannot select URL or plot', () => {
  assert.equal(ownedHomesteadPath, '/board/homestead')
  assert.equal(isHomesteadPortalRequest(request), true)
  for (const invalid of [null, {}, { ...request, portal: 'homestead-desk' }, { ...request, portal: 'npc-lamp' }, { ...request, url: '/evil' }, { ...request, plot: 9 }, { ...request, kind: 'commons-account-request-v1' }]) {
    assert.equal(isHomesteadPortalRequest(invalid), false)
  }
})

test('opaque sandbox is accepted only from the exact native frame, foreign frames never navigate', () => {
  const source = {} as Window
  const origin = 'https://candidate.example'
  const scene = '/live/commons-shared-foundation-001/candidate/first-adventure-owned-bars-boot-portal.html?native=1'
  const event = { source, origin: 'null', data: request }
  const valid = (e: typeof event, active: string | null = scene, from: Window | null = source) => isHomesteadPortalEvent(e, from, origin, active, scene)
  assert.equal(valid(event), true)
  assert.equal(valid({ ...event, origin }), true)
  assert.equal(valid({ ...event, origin: 'https://other.example' }), false)
  assert.equal(valid({ ...event, source: {} as Window }), false)
  assert.equal(valid(event, scene.replace('?native=1', '')), false)
  assert.equal(valid(event, scene, null), false)
})

test('the native playtest frame navigates only for its exact fixed scene', () => {
  const source = {} as Window
  const origin = 'https://candidate.example'
  const normal = commonsAdventureScenePath()
  const playtest = commonsAdventureScenePath(true)
  assert.equal(normal, '/live/commons-shared-foundation-001/candidate/first-adventure-owned-bars-boot-portal.html?native=1')
  assert.equal(playtest, normal + '&playtest=1')
  const event = { source, origin: 'null', data: request }
  assert.equal(isHomesteadPortalEvent(event, source, origin, playtest, playtest), true)
  assert.equal(isHomesteadPortalEvent(event, source, origin, playtest, normal), false)
  assert.equal(isHomesteadPortalEvent(event, source, origin, normal, playtest), false)
  assert.equal(isHomesteadPortalEvent(event, source, origin, playtest + '&target=evil', playtest), false)
})
