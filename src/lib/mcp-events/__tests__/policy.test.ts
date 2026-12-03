import { describe, expect, it } from 'vitest'
import {
  argumentFault, backoffMs, callbackUrlFault, filtersFrom, isPublicIp, MAX_BACKOFF_MS, MAX_PAYLOAD_BYTES, payloadBytes,
  secretFault, subscriptionFault,
} from '../policy'

describe('callback URL policy', () => {
  it('takes a public https callback', () => {
    expect(callbackUrlFault('https://receiver.example.com/mcp-events/cb_1')).toBeNull()
  })

  it('refuses http, credentials, local names and private or link-local addresses', () => {
    expect(callbackUrlFault('http://receiver.example.com/hook')).toMatch(/https/)
    expect(callbackUrlFault('https://user:pass@receiver.example.com/hook')).toMatch(/credentials/)
    expect(callbackUrlFault('https://localhost/hook')).toMatch(/not a public host/)
    expect(callbackUrlFault('https://board.internal/hook')).toMatch(/not a public host/)
    expect(callbackUrlFault('https://169.254.169.254/latest/meta-data')).toMatch(/not a public address/)
    expect(callbackUrlFault('https://10.0.0.7/hook')).toMatch(/not a public address/)
    expect(callbackUrlFault('https://192.168.1.10/hook')).toMatch(/not a public address/)
    expect(callbackUrlFault('https://[::1]/hook')).toMatch(/not a public address/)
    expect(callbackUrlFault('')).toMatch(/delivery.url/)
    expect(callbackUrlFault('not a url')).toMatch(/not a URL/)
  })

  it('classifies addresses the way the SSRF check does', () => {
    expect(isPublicIp('8.8.8.8')).toBe(true)
    expect(isPublicIp('172.32.0.1')).toBe(true)
    expect(isPublicIp('172.16.0.1')).toBe(false)
    expect(isPublicIp('127.0.0.1')).toBe(false)
    expect(isPublicIp('100.64.0.1')).toBe(false)
    expect(isPublicIp('fd00::1')).toBe(false)
    expect(isPublicIp('2001:4860:4860::8888')).toBe(true)
    expect(isPublicIp('::ffff:127.0.0.1')).toBe(false)
  })
})

describe('secret policy', () => {
  it('needs whsec_ plus 24 to 64 base64 bytes', () => {
    expect(secretFault('whsec_MfK3y9b2Q0dC8x0m8h3jK7p2wq5v1n4z')).toBeNull()
    expect(secretFault('MfK3y9b2Q0dC8x0m8h3jK7p2wq5v1n4z')).toMatch(/whsec_/)
    expect(secretFault('whsec_c2hvcnQ=')).toMatch(/needs 24 to 64/)
  })
})

describe('subscription policy', () => {
  const delivery = { mode: 'webhook', url: 'https://receiver.example.com/hook', secret: 'whsec_MfK3y9b2Q0dC8x0m8h3jK7p2wq5v1n4z' }

  it('refuses an unknown event name', () => {
    expect(subscriptionFault({ name: 'council.ticket.unknown', delivery })).toMatch(/No event named/)
  })

  it('refuses poll and stream instead of leaving them to time out', () => {
    expect(subscriptionFault({ name: 'council.ticket.ready', delivery: { ...delivery, mode: 'poll' } }))
      .toMatch(/webhook only/)
    expect(subscriptionFault({ name: 'council.ticket.ready', delivery: { ...delivery, mode: 'stream' } }))
      .toMatch(/webhook only/)
  })

  it('takes a well-formed webhook subscription', () => {
    expect(subscriptionFault({ name: 'council.ticket.ready', delivery })).toBeNull()
  })

  it('requires an exact completion filter', () => {
    expect(argumentFault('council.ticket.done', {})).toMatch(/exact ticketId/)
    expect(argumentFault('council.ticket.done', { ticketId: 'cmx_test' })).toBeNull()
    expect(argumentFault('council.ticket.done', { ticketId: '*' })).toMatch(/Invalid ticketId/)
    expect(argumentFault('council.ticket.ready', { unexpected: true })).toMatch(/Unknown filter/)
  })

  it('reads lane filters and drops noise', () => {
    expect(filtersFrom({ lanes: ['calrunian', '', 7, 'claude'] })).toEqual({ lanes: ['calrunian', 'claude'] })
    expect(filtersFrom(null)).toEqual({ lanes: [] })
  })
})

describe('retry and size policy', () => {
  it('backs off from 30 seconds and stops at an hour', () => {
    expect(backoffMs(1)).toBe(30_000)
    expect(backoffMs(2)).toBe(60_000)
    expect(backoffMs(3)).toBe(120_000)
    expect(backoffMs(20)).toBe(MAX_BACKOFF_MS)
  })

  it('measures the exact body it caps at 256 KiB', () => {
    expect(payloadBytes({ a: 'é' })).toBe(Buffer.byteLength('{"a":"é"}', 'utf8'))
    expect(payloadBytes({ big: 'x'.repeat(MAX_PAYLOAD_BYTES) })).toBeGreaterThan(MAX_PAYLOAD_BYTES)
  })
})
