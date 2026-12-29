import { createSign, generateKeyPairSync } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { AUDIENCE, ISSUER, shipQueueRefusal } from '../github-oidc'
import { shipQueueCallRefusal } from '../ship-queue-caller'

const pair = generateKeyPairSync('rsa', { modulusLength: 2048 })
const keys = async () => [{ ...pair.publicKey.export({ format: 'jwk' }), kid: 'k1' }]
const good = {
  iss: ISSUER, aud: AUDIENCE, exp: Date.now() / 1000 + 300, repository: 'johnair01/bars-engine', ref: 'refs/heads/main',
  workflow_ref: 'johnair01/bars-engine/.github/workflows/steward-queue.yml@refs/heads/main', event_name: 'schedule',
}
const part = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url')
function token(claims: object = {}, header: object = { alg: 'RS256', kid: 'k1' }, key = pair.privateKey) {
  const unsigned = `${part(header)}.${part({ ...good, ...claims })}`
  return `${unsigned}.${createSign('RSA-SHA256').update(unsigned).sign(key, 'base64url')}`
}

describe('the ship queue signs in with GitHub and copies no secret', () => {
  it('lets the hourly run on main in', async () => {
    expect(await shipQueueRefusal(token(), keys)).toBeNull()
    expect(await shipQueueRefusal(token({ event_name: 'workflow_dispatch' }), keys)).toBeNull()
  })

  it.each([
    ['another repo', { repository: 'someone/bars-engine' }, 'wrong repository'],
    ['another branch', { ref: 'refs/heads/feature' }, 'wrong branch'],
    ['another workflow', { workflow_ref: 'johnair01/bars-engine/.github/workflows/other.yml@refs/heads/main' }, 'wrong workflow'],
    ['a pull request run', { event_name: 'pull_request' }, 'wrong event'],
    ['another audience', { aud: 'https://example.com' }, 'wrong audience'],
    ['another issuer', { iss: 'https://example.com' }, 'wrong issuer'],
    ['an old token', { exp: 1 }, 'expired'],
  ])('refuses %s', async (_name, claims, why) => {
    expect(await shipQueueRefusal(token(claims), keys)).toBe(why)
  })

  it('refuses a token GitHub did not sign', async () => {
    const other = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey
    expect(await shipQueueRefusal(token({}, undefined, other), keys)).toBe('bad signature')
    expect(await shipQueueRefusal(token({}, { alg: 'none', kid: 'k1' }), keys)).toBe('wrong algorithm')
    expect(await shipQueueRefusal('x', keys)).toBe('not a signed token')
  })

  it('may read tickets and file only its own', () => {
    const post = { title: 'Read ship batch 6', brief: 'b', done: 'd', repo: 'johnair01/bars-engine', ruling: 'r', goal: 'career-q1', source: 'scripts/ship-queue.py', by: 'ship-queue' }
    expect(shipQueueCallRefusal('read_ticket', { id: 'x' })).toBeNull()
    expect(shipQueueCallRefusal('post_ticket', post)).toBeNull()
    expect(shipQueueCallRefusal('post_ticket', { ...post, title: 'Delete everything' })).toBe('not a ship queue ticket title')
    expect(shipQueueCallRefusal('post_ticket', { ...post, build: 'x' })).toBe('a ship ticket carries no other fields')
    expect(shipQueueCallRefusal('answer_row', {})).not.toBeNull()
  })
})
