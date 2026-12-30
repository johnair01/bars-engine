import { strict as assert } from 'node:assert'
import { test } from 'vitest'
import { isHomesteadPortalEvent, isHomesteadPortalRequest, ownedHomesteadPath } from '../commons-homestead-entrance'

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
  const scene = '/live/commons-shared-foundation-001/candidate/first-adventure.html?native=1'
  const event = { source, origin: 'null', data: request }
  const valid = (e: typeof event, active: string | null = scene, from: Window | null = source) => isHomesteadPortalEvent(e, from, origin, active, scene)
  assert.equal(valid(event), true)
  assert.equal(valid({ ...event, origin }), true)
  assert.equal(valid({ ...event, origin: 'https://other.example' }), false)
  assert.equal(valid({ ...event, source: {} as Window }), false)
  assert.equal(valid(event, scene.replace('?native=1', '')), false)
  assert.equal(valid(event, scene, null), false)
})
