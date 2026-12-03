import { describe, expect, it } from 'vitest'
import { signDelivery, verifyDelivery } from '../sign'

// The expected signature was computed outside this repo (python hmac/hashlib) so the test is not the sender
// checking itself: it holds the wire format to Standard Webhooks' `v1.<base64 hmac>` over `id.timestamp.body`.
const SECRET = 'whsec_MfK3y9b2Q0dC8x0m8h3jK7p2wq5v1n4z'
const BODY = '{"eventId":"evt_test","type":"council.ticket.ready"}'

describe('standard webhooks signing', () => {
  it('matches an independently computed signature', () => {
    const signed = signDelivery({ id: 'msg_test', body: BODY, secret: SECRET, timestamp: '1700000000' })
    expect(signed.signature).toBe('v1,x9QsVYkGe16U9LV69MJPd3PMKeNj0vjuA7pG8AboBo0=')
    expect(signed.id).toBe('msg_test')
    expect(signed.timestamp).toBe('1700000000')
  })

  it('verifies what it signed, and refuses a tampered body or a stale timestamp', () => {
    const signed = signDelivery({ id: 'msg_test', body: BODY, secret: SECRET, timestamp: '1700000000' })
    const now = new Date(1_700_000_000_000)
    expect(verifyDelivery({ ...signed, body: BODY, secret: SECRET, now })).toBe(true)
    expect(verifyDelivery({ ...signed, body: `${BODY} `, secret: SECRET, now })).toBe(false)
    expect(verifyDelivery({ ...signed, body: BODY, secret: SECRET, now: new Date(1_700_000_000_000 + 10 * 60_000) })).toBe(false)
  })

  it('refuses a secret without the whsec_ prefix', () => {
    expect(() => signDelivery({ id: 'x', body: BODY, secret: 'not-a-secret' })).toThrow(/whsec_/)
  })
})
