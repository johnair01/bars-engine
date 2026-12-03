/**
 * Standard Webhooks signing, the scheme ChatGPT's webhook receivers verify.
 *
 * The signed content is `${webhook-id}.${webhook-timestamp}.${body}` with the exact body bytes, HMAC-SHA256 keyed
 * by the base64 part of the `whsec_` secret, and a `v1,<base64>` signature. Each attempt carries a fresh timestamp
 * and a fresh signature over the same event id, so a receiver can bound replay by the timestamp.
 */
import { createHmac, timingSafeEqual } from 'node:crypto'
import { SECRET_PREFIX } from './policy'

export type SignedDelivery = {
  id: string
  timestamp: string
  signature: string
}

export function signingKey(secret: string): Buffer {
  if (!secret.startsWith(SECRET_PREFIX)) throw new Error(`A webhook secret must start with ${SECRET_PREFIX}`)
  return Buffer.from(secret.slice(SECRET_PREFIX.length), 'base64')
}

export function signedContent(id: string, timestamp: string, body: string): string {
  return `${id}.${timestamp}.${body}`
}

/** Pure: sign one delivery. `timestamp` may be given for a test; otherwise it is now, in Unix seconds. */
export function signDelivery(input: {
  id: string
  body: string
  secret: string
  timestamp?: string
  now?: Date
}): SignedDelivery {
  const timestamp = input.timestamp ?? Math.floor((input.now ?? new Date()).getTime() / 1000).toString()
  const content = signedContent(input.id, timestamp, input.body)
  const signature = createHmac('sha256', signingKey(input.secret)).update(content, 'utf8').digest('base64')
  return { id: input.id, timestamp, signature: `v1,${signature}` }
}

/**
 * Verify a delivery the way a receiver does. Kept here so the delivery test proves the sender and a verifier
 * agree on the bytes, rather than trusting the sender to check itself.
 */
export function verifyDelivery(input: {
  id: string
  body: string
  secret: string
  timestamp: string
  signature: string
  now?: Date
  toleranceSec?: number
}): boolean {
  const tolerance = input.toleranceSec ?? 5 * 60
  const now = Math.floor((input.now ?? new Date()).getTime() / 1000)
  const sent = Number(input.timestamp)
  if (!Number.isFinite(sent) || Math.abs(now - sent) > tolerance) return false
  const expected = signDelivery({ id: input.id, body: input.body, secret: input.secret, timestamp: input.timestamp })
  const given = input.signature.split(' ').find((part) => part.startsWith('v1,')) ?? ''
  const a = Buffer.from(given)
  const b = Buffer.from(expected.signature)
  return a.length === b.length && timingSafeEqual(a, b)
}
